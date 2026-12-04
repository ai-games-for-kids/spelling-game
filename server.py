#!/usr/bin/env python3
"""
Spelling Bee Buzzer! (K–5 Local Wi-Fi Edition) — Zero-Dependency Python 3 Server
Runs on port 3003 by default (override with the PORT environment variable).
Supports real-time Server-Sent Events (SSE), atomic buzzer arbitration,
shared picture display on TV and every player's phone, K–5 spelling word bank,
+1 point for correct spelling, -1 point for wrong spelling with open steal!
"""

import json
import mimetypes
import os
import queue
import random
import re
import socket
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

PORT = int(os.environ.get("PORT", "3003"))
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PUBLIC_DIR = os.path.join(BASE_DIR, "public")
WORDS_PATH = os.path.join(BASE_DIR, "data", "words.json")

_NET_CACHE_LOCK = threading.Lock()
_NET_CACHE = {"ip": "127.0.0.1", "hostname": "", "ts": 0.0}
_NET_CACHE_TTL = 15.0


def _detect_lan_ip():
    for iface in ("en0", "en1", "en2"):
        try:
            out = subprocess.check_output(
                ["/usr/sbin/ipconfig", "getifaddr", iface],
                stderr=subprocess.DEVNULL,
                timeout=0.8,
            ).decode("utf-8").strip()
            if out and not out.startswith("127.") and not out.startswith("169.254."):
                return out
        except Exception:
            pass
    try:
        out = subprocess.check_output(
            ["/sbin/ifconfig"],
            stderr=subprocess.DEVNULL,
            timeout=0.8,
        ).decode("utf-8")
        for line in out.splitlines():
            line = line.strip()
            if line.startswith("inet "):
                parts = line.split()
                if len(parts) >= 2:
                    ip = parts[1]
                    if not ip.startswith("127.") and not ip.startswith("169.254."):
                        return ip
    except Exception:
        pass
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.settimeout(0.5)
        s.connect(("10.255.255.255", 1))
        ip = s.getsockname()[0]
        s.close()
        if ip and not ip.startswith("127."):
            return ip
    except Exception:
        pass
    return "127.0.0.1"


def _detect_local_hostname():
    try:
        out = subprocess.check_output(
            ["/usr/sbin/scutil", "--get", "LocalHostName"],
            stderr=subprocess.DEVNULL,
            timeout=0.8,
        ).decode("utf-8").strip()
        if out:
            return f"{out}.local"
    except Exception:
        pass
    return ""


def _refresh_net_cache(force=False):
    now = time.monotonic()
    if not force and (now - _NET_CACHE["ts"]) < _NET_CACHE_TTL and _NET_CACHE["ts"] > 0:
        return _NET_CACHE["ip"], _NET_CACHE["hostname"]
    with _NET_CACHE_LOCK:
        now = time.monotonic()
        if not force and (now - _NET_CACHE["ts"]) < _NET_CACHE_TTL and _NET_CACHE["ts"] > 0:
            return _NET_CACHE["ip"], _NET_CACHE["hostname"]
        ip = _detect_lan_ip()
        hostname = _detect_local_hostname()
        _NET_CACHE["ip"] = ip
        _NET_CACHE["hostname"] = hostname
        _NET_CACHE["ts"] = now
        return ip, hostname


def get_lan_ip():
    ip, _ = _refresh_net_cache()
    return ip


def get_local_hostname():
    _, hostname = _refresh_net_cache()
    return hostname


GRADE_META = {
    "K": {"id": "K", "label": "Kindergarten", "short": "Grade K", "badge": "🌱 K", "color": "#22c55e"},
    "1": {"id": "1", "label": "1st Grade", "short": "1st Grade", "badge": "🌟 1st", "color": "#38bdf8"},
    "2": {"id": "2", "label": "2nd Grade", "short": "2nd Grade", "badge": "🚀 2nd", "color": "#a855f7"},
    "3": {"id": "3", "label": "3rd Grade", "short": "3rd Grade", "badge": "🪐 3rd", "color": "#f59e0b"},
    "4": {"id": "4", "label": "4th Grade", "short": "4th Grade", "badge": "☄️ 4th", "color": "#ec4899"},
    "5": {"id": "5", "label": "5th Grade", "short": "5th Grade", "badge": "🌌 5th", "color": "#6366f1"},
}

GRADE_KEYS = ["K", "1", "2", "3", "4", "5"]


def load_word_bank():
    with open(WORDS_PATH, "r", encoding="utf-8") as f:
        raw = json.load(f)
    bank = {}
    for g in GRADE_KEYS:
        items = []
        for idx, item in enumerate(raw.get(g, [])):
            word = str(item.get("word", "")).strip().upper()
            if not word:
                continue
            accept = [str(w).strip().upper() for w in item.get("accept", [word]) if str(w).strip()]
            if word not in accept:
                accept.insert(0, word)
            items.append({
                "id": f"{g}-{idx}-{word}",
                "grade": g,
                "gradeMeta": GRADE_META[g],
                "word": word,
                "wordLength": len(word),
                "accept": accept,
                "emoji": str(item.get("emoji", "⭐")),
                "category": str(item.get("category", "Object")),
                "theme": str(item.get("theme", "sunny")),
                "clue": str(item.get("clue", "")),
            })
        bank[g] = items
    return bank


WORD_BANK = load_word_bank()
WORD_COUNTS = {g: len(WORD_BANK[g]) for g in GRADE_KEYS}

STATE_LOCK = threading.RLock()
CLIENTS_LOCK = threading.Lock()
CLIENTS = set()

STATE = {
    "seq": 0,
    "phase": "LOBBY",  # LOBBY | QUESTION_OPEN | BUZZED_IN | QUESTION_RESOLVED | GAME_OVER
    "gradeMode": "1",  # K | 1 | 2 | 3 | 4 | 5 | mix
    "targetScore": 10,  # 0 = endless, or 5 / 10 / 15
    "showLetterBlanks": True,
    "showClue": False,
    "revealAnswer": False,
    "roundNumber": 0,
    "players": {},
    "activeQuestion": None,
    "buzzedPlayerId": None,
    "buzzedAt": None,
    "liveDraft": "",
    "lockedPlayerIds": [],
    "stealOpen": False,
    "lastResolution": None,
    "winnerPlayerId": None,
    "usedDecks": {},  # gradeMode -> list of remaining question dicts
    "lastWordId": None,
}


def normalize_spelling(raw_str):
    return re.sub(r"[^A-Z]", "", str(raw_str or "").strip().upper())


def draw_next_word(grade_mode):
    key = grade_mode if grade_mode in GRADE_KEYS or grade_mode == "mix" else "1"
    deck = STATE["usedDecks"].get(key)
    if not deck:
        if key == "mix":
            pool = []
            for g in GRADE_KEYS:
                pool.extend(WORD_BANK[g])
        else:
            pool = list(WORD_BANK.get(key, WORD_BANK["1"]))
        random.shuffle(pool)
        # Avoid repeating the exact same word across deck reshuffle
        if len(pool) > 1 and pool[0]["id"] == STATE.get("lastWordId"):
            pool.append(pool.pop(0))
        deck = pool
        STATE["usedDecks"][key] = deck

    item = deck.pop(0)
    STATE["lastWordId"] = item["id"]
    return dict(item)


def build_public_state():
    lan_ip = get_lan_ip()
    local_host = get_local_hostname()
    players_list = sorted(
        STATE["players"].values(),
        key=lambda p: (-p.get("score", 0), -p.get("correctCount", 0), p.get("joinedAt", 0)),
    )
    return {
        "seq": STATE["seq"],
        "phase": STATE["phase"],
        "gradeMode": STATE["gradeMode"],
        "targetScore": STATE["targetScore"],
        "showLetterBlanks": STATE["showLetterBlanks"],
        "showClue": STATE["showClue"],
        "revealAnswer": STATE["revealAnswer"],
        "roundNumber": STATE["roundNumber"],
        "players": players_list,
        "activeQuestion": STATE["activeQuestion"],
        "buzzedPlayerId": STATE["buzzedPlayerId"],
        "buzzedAt": STATE["buzzedAt"],
        "liveDraft": STATE["liveDraft"],
        "lockedPlayerIds": list(STATE["lockedPlayerIds"]),
        "stealOpen": STATE["stealOpen"],
        "lastResolution": STATE["lastResolution"],
        "winnerPlayerId": STATE["winnerPlayerId"],
        "gradeMeta": GRADE_META,
        "wordCounts": WORD_COUNTS,
        "serverInfo": {
            "ip": lan_ip,
            "hostname": local_host,
            "port": PORT,
            "playUrl": f"http://{lan_ip}:{PORT}/play",
            "hostUrl": f"http://{lan_ip}:{PORT}/host",
            "boardUrl": f"http://localhost:{PORT}/board",
            "playUrlLocal": f"http://{local_host}:{PORT}/play" if local_host else "",
            "hostUrlLocal": f"http://{local_host}:{PORT}/host" if local_host else "",
        },
    }


def broadcast(event_type, extra=None):
    with STATE_LOCK:
        STATE["seq"] += 1
        snap = build_public_state()
    payload = {"type": event_type, "state": snap}
    if extra:
        payload.update(extra)
    msg = f"data: {json.dumps(payload)}\n\n"
    with CLIENTS_LOCK:
        dead = []
        for q in CLIENTS:
            try:
                q.put_nowait(msg)
            except Exception:
                dead.append(q)
        for q in dead:
            CLIENTS.discard(q)
    return snap


def start_new_round():
    STATE["roundNumber"] += 1
    STATE["buzzedPlayerId"] = None
    STATE["buzzedAt"] = None
    STATE["liveDraft"] = ""
    STATE["lockedPlayerIds"] = []
    STATE["stealOpen"] = False
    STATE["lastResolution"] = None
    STATE["revealAnswer"] = False
    STATE["activeQuestion"] = draw_next_word(STATE["gradeMode"])
    STATE["phase"] = "QUESTION_OPEN"
    return broadcast("question_opened", {"roundNumber": STATE["roundNumber"]})


def check_spelling(question, raw_answer):
    cleaned = normalize_spelling(raw_answer)
    if not cleaned:
        return False, ""
    accepted = [normalize_spelling(w) for w in question.get("accept", [question["word"]])]
    return cleaned in accepted, cleaned


def apply_correct_answer(player, question, submitted_clean):
    was_steal = bool(STATE["stealOpen"])
    player["score"] = int(player.get("score", 0)) + 1
    player["correctCount"] = int(player.get("correctCount", 0)) + 1
    player["streak"] = int(player.get("streak", 0)) + 1

    STATE["lastResolution"] = {
        "correct": True,
        "wasSteal": was_steal,
        "pointsDelta": 1,
        "playerId": player["id"],
        "playerName": player["name"],
        "playerAvatar": player["avatar"],
        "newScore": player["score"],
        "submittedAnswer": submitted_clean or question["word"],
        "expectedWord": question["word"],
        "emoji": question["emoji"],
        "grade": question["grade"],
    }
    STATE["buzzedPlayerId"] = None
    STATE["buzzedAt"] = None
    STATE["liveDraft"] = ""
    STATE["stealOpen"] = False

    target = int(STATE.get("targetScore") or 0)
    if target > 0 and player["score"] >= target:
        STATE["winnerPlayerId"] = player["id"]
        STATE["phase"] = "GAME_OVER"
        return broadcast("game_over", {"winner": player, "resolution": STATE["lastResolution"]})

    STATE["phase"] = "QUESTION_RESOLVED"
    return broadcast("answer_correct", {"resolution": STATE["lastResolution"]})


def apply_wrong_answer(player, question, submitted_raw):
    player["score"] = int(player.get("score", 0)) - 1
    player["wrongCount"] = int(player.get("wrongCount", 0)) + 1
    player["streak"] = 0

    if player["id"] not in STATE["lockedPlayerIds"]:
        STATE["lockedPlayerIds"].append(player["id"])

    STATE["buzzedPlayerId"] = None
    STATE["buzzedAt"] = None
    STATE["liveDraft"] = ""

    all_ids = list(STATE["players"].keys())
    everyone_locked = len(all_ids) > 0 and all(pid in STATE["lockedPlayerIds"] for pid in all_ids)
    submitted_clean = normalize_spelling(submitted_raw) or str(submitted_raw or "(blank)")

    STATE["lastResolution"] = {
        "correct": False,
        "pointsDelta": -1,
        "playerId": player["id"],
        "playerName": player["name"],
        "playerAvatar": player["avatar"],
        "newScore": player["score"],
        "submittedAnswer": submitted_clean,
        "expectedWord": question["word"] if everyone_locked else None,
        "everyoneLocked": everyone_locked,
    }

    if everyone_locked:
        STATE["stealOpen"] = False
        STATE["phase"] = "QUESTION_RESOLVED"
    else:
        STATE["stealOpen"] = True
        STATE["phase"] = "QUESTION_OPEN"

    return broadcast("answer_wrong", {"resolution": STATE["lastResolution"]})


class ReuseThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


class RequestHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format, *args):
        pass

    def _send_json(self, status, obj):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self):
        length = int(self.headers.get("Content-Length", "0") or "0")
        if length <= 0:
            return {}
        if length > 1_000_000:
            raise ValueError("Payload too large")
        raw = self.rfile.read(length).decode("utf-8")
        return json.loads(raw) if raw.strip() else {}

    def do_GET(self):
        parsed = urlparse(self.path)
        pathname = parsed.path

        if pathname == "/api/events":
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-cache, no-transform")
            self.send_header("Connection", "keep-alive")
            self.send_header("X-Accel-Buffering", "no")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()

            client_q = queue.Queue(maxsize=64)
            with CLIENTS_LOCK:
                CLIENTS.add(client_q)
            try:
                with STATE_LOCK:
                    init_payload = json.dumps({"type": "init", "state": build_public_state()})
                self.wfile.write(f"data: {init_payload}\n\n".encode("utf-8"))
                self.wfile.flush()

                while True:
                    try:
                        msg = client_q.get(timeout=10.0)
                        self.wfile.write(msg.encode("utf-8"))
                        self.wfile.flush()
                    except queue.Empty:
                        self.wfile.write(b": keepalive\n\n")
                        self.wfile.flush()
            except Exception:
                pass
            finally:
                with CLIENTS_LOCK:
                    CLIENTS.discard(client_q)
            return

        if pathname == "/api/state":
            with STATE_LOCK:
                snap = build_public_state()
            return self._send_json(200, snap)

        # SPA routes
        file_rel = "/index.html" if pathname in ("/", "/board", "/play", "/host") else pathname
        resolved = os.path.normpath(os.path.join(PUBLIC_DIR, file_rel.lstrip("/")))
        if not resolved.startswith(PUBLIC_DIR) or not os.path.isfile(resolved):
            self.send_response(404)
            self.send_header("Content-Length", "9")
            self.end_headers()
            self.wfile.write(b"Not found")
            return

        mime, _ = mimetypes.guess_type(resolved)
        if resolved.endswith(".js"):
            mime = "application/javascript; charset=utf-8"
        elif resolved.endswith(".css"):
            mime = "text/css; charset=utf-8"
        elif resolved.endswith(".html"):
            mime = "text/html; charset=utf-8"
        elif not mime:
            mime = "application/octet-stream"

        with open(resolved, "rb") as f:
            data = f.read()
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        parsed = urlparse(self.path)
        pathname = parsed.path
        try:
            body = self._read_json()
        except Exception as exc:
            return self._send_json(400, {"error": str(exc)})

        status, resp = self._handle_post(pathname, body)
        self._send_json(status, resp)

    def _handle_post(self, pathname, body):
        with STATE_LOCK:
            if pathname == "/api/join":
                pid = str(body.get("playerId") or f"speller-{int(time.time()*1000)}-{random.randint(100,999)}")
                existing = STATE["players"].get(pid, {})
                name = str(body.get("name") or existing.get("name") or "Super Speller").strip()[:18] or "Super Speller"
                avatar = str(body.get("avatar") or existing.get("avatar") or "🐝")
                sound = str(body.get("sound") or existing.get("sound") or "quack")

                STATE["players"][pid] = {
                    "id": pid,
                    "name": name,
                    "avatar": avatar,
                    "sound": sound,
                    "score": existing.get("score", 0),
                    "correctCount": existing.get("correctCount", 0),
                    "wrongCount": existing.get("wrongCount", 0),
                    "streak": existing.get("streak", 0),
                    "joinedAt": existing.get("joinedAt", int(time.time() * 1000)),
                }
                snap = broadcast("player_joined", {"player": STATE["players"][pid]})
                return 200, {"ok": True, "player": STATE["players"][pid], "state": snap}

            if pathname == "/api/player/update":
                pid = str(body.get("playerId") or "")
                p = STATE["players"].get(pid)
                if not p:
                    return 404, {"error": "Player not found"}
                if isinstance(body.get("scoreDelta"), (int, float)):
                    p["score"] = int(p.get("score", 0) + body["scoreDelta"])
                snap = broadcast("player_updated", {"player": p})
                return 200, {"ok": True, "state": snap}

            if pathname == "/api/player/remove":
                pid = str(body.get("playerId") or "")
                STATE["players"].pop(pid, None)
                if pid in STATE["lockedPlayerIds"]:
                    STATE["lockedPlayerIds"].remove(pid)
                if STATE["buzzedPlayerId"] == pid:
                    STATE["buzzedPlayerId"] = None
                    STATE["liveDraft"] = ""
                    if STATE["phase"] == "BUZZED_IN":
                        STATE["phase"] = "QUESTION_OPEN"
                snap = broadcast("player_removed", {"removedPlayerId": pid})
                return 200, {"ok": True, "state": snap}

            if pathname == "/api/settings":
                new_grade = str(body.get("gradeMode") or "")
                grade_changed = bool(new_grade) and (new_grade in GRADE_KEYS or new_grade == "mix") and new_grade != STATE["gradeMode"]
                if new_grade in GRADE_KEYS or new_grade == "mix":
                    STATE["gradeMode"] = new_grade
                if isinstance(body.get("targetScore"), (int, float)):
                    STATE["targetScore"] = max(0, int(body["targetScore"]))
                if isinstance(body.get("showLetterBlanks"), bool):
                    STATE["showLetterBlanks"] = body["showLetterBlanks"]
                if isinstance(body.get("showClue"), bool):
                    STATE["showClue"] = body["showClue"]
                if isinstance(body.get("revealAnswer"), bool):
                    STATE["revealAnswer"] = body["revealAnswer"]

                if grade_changed and STATE["phase"] == "QUESTION_OPEN":
                    snap = start_new_round()
                else:
                    snap = broadcast("settings_updated")
                return 200, {"ok": True, "state": snap}

            if pathname == "/api/host/reveal":
                if isinstance(body.get("reveal"), bool):
                    STATE["revealAnswer"] = body["reveal"]
                else:
                    STATE["revealAnswer"] = not STATE["revealAnswer"]
                snap = broadcast("answer_revealed", {"revealAnswer": STATE["revealAnswer"]})
                return 200, {"ok": True, "state": snap}

            if pathname == "/api/game/start":
                if body.get("gradeMode") in GRADE_KEYS or body.get("gradeMode") == "mix":
                    STATE["gradeMode"] = str(body["gradeMode"])
                if isinstance(body.get("targetScore"), (int, float)):
                    STATE["targetScore"] = max(0, int(body["targetScore"]))
                if body.get("resetScores"):
                    for p in STATE["players"].values():
                        p["score"] = 0
                        p["correctCount"] = 0
                        p["wrongCount"] = 0
                        p["streak"] = 0
                    STATE["roundNumber"] = 0
                    STATE["winnerPlayerId"] = None
                    STATE["usedDecks"] = {}
                snap = start_new_round()
                return 200, {"ok": True, "state": snap}

            if pathname == "/api/game/next":
                snap = start_new_round()
                return 200, {"ok": True, "state": snap}

            if pathname == "/api/game/lobby":
                STATE["phase"] = "LOBBY"
                STATE["buzzedPlayerId"] = None
                STATE["liveDraft"] = ""
                STATE["stealOpen"] = False
                snap = broadcast("returned_to_lobby")
                return 200, {"ok": True, "state": snap}

            if pathname == "/api/buzz":
                pid = str(body.get("playerId") or "")
                player = STATE["players"].get(pid)
                if not player:
                    return 404, {"error": "Join the game first!", "state": build_public_state()}
                if STATE["phase"] != "QUESTION_OPEN":
                    return 409, {"error": "Buzzers are not open right now!", "state": build_public_state()}
                if pid in STATE["lockedPlayerIds"]:
                    return 409, {"error": "You already tried this word!", "state": build_public_state()}

                STATE["buzzedPlayerId"] = pid
                STATE["buzzedAt"] = int(time.time() * 1000)
                STATE["liveDraft"] = ""
                STATE["phase"] = "BUZZED_IN"
                snap = broadcast("player_buzzed", {"player": player})
                return 200, {"ok": True, "state": snap}

            if pathname == "/api/typing":
                pid = str(body.get("playerId") or "")
                if STATE["phase"] == "BUZZED_IN" and STATE["buzzedPlayerId"] == pid:
                    draft = normalize_spelling(body.get("draft", ""))[:20]
                    if draft != STATE["liveDraft"]:
                        STATE["liveDraft"] = draft
                        snap = broadcast("typing_updated", {"draft": draft})
                        return 200, {"ok": True, "state": snap}
                return 200, {"ok": True}

            if pathname == "/api/answer":
                pid = str(body.get("playerId") or STATE["buzzedPlayerId"] or "")
                player = STATE["players"].get(pid)
                if not player:
                    return 404, {"error": "Player not found", "state": build_public_state()}
                if STATE["phase"] != "BUZZED_IN" or STATE["buzzedPlayerId"] != pid:
                    return 409, {"error": "Not currently buzzed in!", "state": build_public_state()}
                question = STATE["activeQuestion"]
                if not question:
                    return 400, {"error": "No active picture", "state": build_public_state()}

                raw_ans = str(body.get("answer", "")).strip()
                is_correct, cleaned = check_spelling(question, raw_ans)
                if is_correct:
                    snap = apply_correct_answer(player, question, cleaned)
                else:
                    snap = apply_wrong_answer(player, question, raw_ans)
                return 200, {"ok": True, "correct": is_correct, "state": snap}

            if pathname == "/api/host/judge":
                pid = STATE["buzzedPlayerId"]
                player = STATE["players"].get(pid) if pid else None
                question = STATE["activeQuestion"]
                if not player or not question:
                    return 400, {"error": "No buzzed player to judge", "state": build_public_state()}
                if body.get("correct"):
                    snap = apply_correct_answer(player, question, question["word"])
                else:
                    snap = apply_wrong_answer(player, question, STATE["liveDraft"] or "PASS")
                return 200, {"ok": True, "state": snap}

        return 404, {"error": "Unknown endpoint"}


if __name__ == "__main__":
    httpd = None
    explicit_port = "PORT" in os.environ
    for offset in range(1 if explicit_port else 20):
        candidate = PORT + offset
        try:
            httpd = ReuseThreadingHTTPServer(("0.0.0.0", candidate), RequestHandler)
            PORT = candidate
            break
        except OSError as exc:
            if exc.errno == 48 and not explicit_port:
                continue
            raise

    ip = get_lan_ip()
    print(f"\n🐝 Spelling Bee Buzzer! (K–5 Edition) running on port {PORT}!")
    print(f"📺 TV Spelling Board : http://localhost:{PORT}/board")
    print(f"📱 Kid Phone Join    : http://{ip}:{PORT}/play")
    print(f"🎛️ Host Remote       : http://{ip}:{PORT}/host\n")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
