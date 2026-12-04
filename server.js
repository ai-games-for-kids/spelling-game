#!/usr/bin/env node
/**
 * Spelling Bee Buzzer! (K–5 Local Wi-Fi Edition) — Zero-Dependency Node.js Server
 * Runs on port 3003 by default (override with the PORT environment variable).
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');

const PORT = parseInt(process.env.PORT || '3003', 10);
const PUBLIC_DIR = path.join(__dirname, 'public');
const WORDS_PATH = path.join(__dirname, 'data', 'words.json');

let netCache = { ip: '127.0.0.1', hostname: '', ts: 0 };
const NET_CACHE_TTL_MS = 15000;

function detectLanIp() {
  for (const iface of ['en0', 'en1', 'en2']) {
    try {
      const ip = execSync(`/usr/sbin/ipconfig getifaddr ${iface}`, { timeout: 800, stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim();
      if (ip && !ip.startsWith('127.') && !ip.startsWith('169.254.')) return ip;
    } catch {}
  }
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal && !iface.address.startsWith('169.254.')) {
        return iface.address;
      }
    }
  }
  return '127.0.0.1';
}

function detectLocalHostname() {
  try {
    const name = execSync('/usr/sbin/scutil --get LocalHostName', { timeout: 800, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
    if (name) return `${name}.local`;
  } catch {}
  return '';
}

function refreshNetCache(force = false) {
  const now = Date.now();
  if (!force && netCache.ts > 0 && now - netCache.ts < NET_CACHE_TTL_MS) return netCache;
  netCache = { ip: detectLanIp(), hostname: detectLocalHostname(), ts: now };
  return netCache;
}

const getLanIp = () => refreshNetCache().ip;
const getLocalHostname = () => refreshNetCache().hostname;

const GRADE_META = {
  K: { id: 'K', label: 'Kindergarten', short: 'Grade K', badge: '🌱 K', color: '#22c55e' },
  '1': { id: '1', label: '1st Grade', short: '1st Grade', badge: '🌟 1st', color: '#38bdf8' },
  '2': { id: '2', label: '2nd Grade', short: '2nd Grade', badge: '🚀 2nd', color: '#a855f7' },
  '3': { id: '3', label: '3rd Grade', short: '3rd Grade', badge: '🪐 3rd', color: '#f59e0b' },
  '4': { id: '4', label: '4th Grade', short: '4th Grade', badge: '☄️ 4th', color: '#ec4899' },
  '5': { id: '5', label: '5th Grade', short: '5th Grade', badge: '🌌 5th', color: '#6366f1' }
};
const GRADE_KEYS = ['K', '1', '2', '3', '4', '5'];

function loadWordBank() {
  const raw = JSON.parse(fs.readFileSync(WORDS_PATH, 'utf8'));
  const bank = {};
  for (const g of GRADE_KEYS) {
    bank[g] = (raw[g] || [])
      .map((item, idx) => {
        const word = String(item.word || '').trim().toUpperCase();
        if (!word) return null;
        const accept = (item.accept || [word]).map(w => String(w || '').trim().toUpperCase()).filter(Boolean);
        if (!accept.includes(word)) accept.unshift(word);
        return {
          id: `${g}-${idx}-${word}`,
          grade: g,
          gradeMeta: GRADE_META[g],
          word,
          wordLength: word.length,
          accept,
          emoji: String(item.emoji || '⭐'),
          category: String(item.category || 'Object'),
          theme: String(item.theme || 'sunny'),
          clue: String(item.clue || '')
        };
      })
      .filter(Boolean);
  }
  return bank;
}

const WORD_BANK = loadWordBank();
const WORD_COUNTS = Object.fromEntries(GRADE_KEYS.map(g => [g, WORD_BANK[g].length]));

const state = {
  seq: 0,
  phase: 'LOBBY',
  gradeMode: '1',
  targetScore: 10,
  showLetterBlanks: true,
  showClue: false,
  revealAnswer: false,
  roundNumber: 0,
  players: {},
  activeQuestion: null,
  buzzedPlayerId: null,
  buzzedAt: null,
  liveDraft: '',
  lockedPlayerIds: [],
  stealOpen: false,
  lastResolution: null,
  winnerPlayerId: null,
  usedDecks: {},
  lastWordId: null,
  clients: new Set()
};

function normalizeSpelling(rawStr) {
  return String(rawStr || '').trim().toUpperCase().replace(/[^A-Z]/g, '');
}

function drawNextWord(gradeMode) {
  const key = GRADE_KEYS.includes(gradeMode) || gradeMode === 'mix' ? gradeMode : '1';
  let deck = state.usedDecks[key];
  if (!deck || deck.length === 0) {
    const pool = key === 'mix' ? GRADE_KEYS.flatMap(g => WORD_BANK[g]) : [...(WORD_BANK[key] || WORD_BANK['1'])];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    if (pool.length > 1 && pool[0].id === state.lastWordId) {
      pool.push(pool.shift());
    }
    deck = pool;
    state.usedDecks[key] = deck;
  }
  const item = deck.shift();
  state.lastWordId = item.id;
  return { ...item };
}

function buildPublicState() {
  const lanIp = getLanIp();
  const localHost = getLocalHostname();
  const players = Object.values(state.players).sort(
    (a, b) => (b.score - a.score) || (b.correctCount - a.correctCount) || (a.joinedAt - b.joinedAt)
  );
  return {
    seq: state.seq,
    phase: state.phase,
    gradeMode: state.gradeMode,
    targetScore: state.targetScore,
    showLetterBlanks: state.showLetterBlanks,
    showClue: state.showClue,
    revealAnswer: state.revealAnswer,
    roundNumber: state.roundNumber,
    players,
    activeQuestion: state.activeQuestion,
    buzzedPlayerId: state.buzzedPlayerId,
    buzzedAt: state.buzzedAt,
    liveDraft: state.liveDraft,
    lockedPlayerIds: [...state.lockedPlayerIds],
    stealOpen: state.stealOpen,
    lastResolution: state.lastResolution,
    winnerPlayerId: state.winnerPlayerId,
    gradeMeta: GRADE_META,
    wordCounts: WORD_COUNTS,
    serverInfo: {
      ip: lanIp,
      hostname: localHost,
      port: PORT,
      playUrl: `http://${lanIp}:${PORT}/play`,
      hostUrl: `http://${lanIp}:${PORT}/host`,
      boardUrl: `http://localhost:${PORT}/board`,
      playUrlLocal: localHost ? `http://${localHost}:${PORT}/play` : '',
      hostUrlLocal: localHost ? `http://${localHost}:${PORT}/host` : ''
    }
  };
}

function broadcast(eventType, extra = {}) {
  state.seq += 1;
  const snap = buildPublicState();
  const msg = `data: ${JSON.stringify({ type: eventType, state: snap, ...extra })}\n\n`;
  for (const res of state.clients) {
    try {
      res.write(msg);
    } catch {
      state.clients.delete(res);
    }
  }
  return snap;
}

function startNewRound() {
  state.roundNumber += 1;
  state.buzzedPlayerId = null;
  state.buzzedAt = null;
  state.liveDraft = '';
  state.lockedPlayerIds = [];
  state.stealOpen = false;
  state.lastResolution = null;
  state.revealAnswer = false;
  state.activeQuestion = drawNextWord(state.gradeMode);
  state.phase = 'QUESTION_OPEN';
  return broadcast('question_opened', { roundNumber: state.roundNumber });
}

function checkSpelling(question, rawAnswer) {
  const cleaned = normalizeSpelling(rawAnswer);
  if (!cleaned) return { isCorrect: false, cleaned: '' };
  const accepted = (question.accept || [question.word]).map(normalizeSpelling);
  return { isCorrect: accepted.includes(cleaned), cleaned };
}

function applyCorrectAnswer(player, question, submittedClean) {
  const wasSteal = Boolean(state.stealOpen);
  player.score = (player.score || 0) + 1;
  player.correctCount = (player.correctCount || 0) + 1;
  player.streak = (player.streak || 0) + 1;

  state.lastResolution = {
    correct: true,
    wasSteal,
    pointsDelta: 1,
    playerId: player.id,
    playerName: player.name,
    playerAvatar: player.avatar,
    newScore: player.score,
    submittedAnswer: submittedClean || question.word,
    expectedWord: question.word,
    emoji: question.emoji,
    grade: question.grade
  };
  state.buzzedPlayerId = null;
  state.buzzedAt = null;
  state.liveDraft = '';
  state.stealOpen = false;

  if (state.targetScore > 0 && player.score >= state.targetScore) {
    state.winnerPlayerId = player.id;
    state.phase = 'GAME_OVER';
    return broadcast('game_over', { winner: player, resolution: state.lastResolution });
  }
  state.phase = 'QUESTION_RESOLVED';
  return broadcast('answer_correct', { resolution: state.lastResolution });
}

function applyWrongAnswer(player, question, submittedRaw) {
  player.score = (player.score || 0) - 1;
  player.wrongCount = (player.wrongCount || 0) + 1;
  player.streak = 0;

  if (!state.lockedPlayerIds.includes(player.id)) {
    state.lockedPlayerIds.push(player.id);
  }
  state.buzzedPlayerId = null;
  state.buzzedAt = null;
  state.liveDraft = '';

  const allIds = Object.keys(state.players);
  const everyoneLocked = allIds.length > 0 && allIds.every(id => state.lockedPlayerIds.includes(id));
  const submittedClean = normalizeSpelling(submittedRaw) || String(submittedRaw || '(blank)');

  state.lastResolution = {
    correct: false,
    pointsDelta: -1,
    playerId: player.id,
    playerName: player.name,
    playerAvatar: player.avatar,
    newScore: player.score,
    submittedAnswer: submittedClean,
    expectedWord: everyoneLocked ? question.word : null,
    everyoneLocked
  };

  if (everyoneLocked) {
    state.stealOpen = false;
    state.phase = 'QUESTION_RESOLVED';
  } else {
    state.stealOpen = true;
    state.phase = 'QUESTION_OPEN';
  }
  return broadcast('answer_wrong', { resolution: state.lastResolution });
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > 1e6) req.destroy();
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  if (pathname === '/api/events' && req.method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'Access-Control-Allow-Origin': '*'
    });
    res.write(`data: ${JSON.stringify({ type: 'init', state: buildPublicState() })}\n\n`);
    state.clients.add(res);
    const keepalive = setInterval(() => {
      try { res.write(': keepalive\n\n'); } catch { clearInterval(keepalive); state.clients.delete(res); }
    }, 10000);
    const cleanup = () => { clearInterval(keepalive); state.clients.delete(res); };
    req.on('close', cleanup);
    req.on('error', cleanup);
    res.on('error', cleanup);
    return;
  }

  if (pathname === '/api/state' && req.method === 'GET') {
    return sendJson(res, 200, buildPublicState());
  }

  if (req.method === 'POST') {
    let body;
    try {
      body = await parseJsonBody(req);
    } catch (err) {
      return sendJson(res, 400, { error: err.message });
    }

    if (pathname === '/api/join') {
      const id = String(body.playerId || `speller-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`);
      const existing = state.players[id] || {};
      const name = String(body.name || existing.name || 'Super Speller').trim().slice(0, 18) || 'Super Speller';
      const avatar = String(body.avatar || existing.avatar || '🐝');
      const sound = String(body.sound || existing.sound || 'quack');
      state.players[id] = {
        id,
        name,
        avatar,
        sound,
        score: existing.score || 0,
        correctCount: existing.correctCount || 0,
        wrongCount: existing.wrongCount || 0,
        streak: existing.streak || 0,
        joinedAt: existing.joinedAt || Date.now()
      };
      const snap = broadcast('player_joined', { player: state.players[id] });
      return sendJson(res, 200, { ok: true, player: state.players[id], state: snap });
    }

    if (pathname === '/api/player/update') {
      const p = state.players[body.playerId];
      if (!p) return sendJson(res, 404, { error: 'Player not found' });
      if (typeof body.scoreDelta === 'number') p.score = Math.trunc((p.score || 0) + body.scoreDelta);
      const snap = broadcast('player_updated', { player: p });
      return sendJson(res, 200, { ok: true, state: snap });
    }

    if (pathname === '/api/player/remove') {
      const pid = String(body.playerId || '');
      delete state.players[pid];
      state.lockedPlayerIds = state.lockedPlayerIds.filter(id => id !== pid);
      if (state.buzzedPlayerId === pid) {
        state.buzzedPlayerId = null;
        state.liveDraft = '';
        if (state.phase === 'BUZZED_IN') state.phase = 'QUESTION_OPEN';
      }
      const snap = broadcast('player_removed', { removedPlayerId: pid });
      return sendJson(res, 200, { ok: true, state: snap });
    }

    if (pathname === '/api/settings') {
      const newGrade = String(body.gradeMode || '');
      const gradeChanged = Boolean(newGrade) && (GRADE_KEYS.includes(newGrade) || newGrade === 'mix') && newGrade !== state.gradeMode;
      if (GRADE_KEYS.includes(newGrade) || newGrade === 'mix') state.gradeMode = newGrade;
      if (typeof body.targetScore === 'number') state.targetScore = Math.max(0, Math.trunc(body.targetScore));
      if (typeof body.showLetterBlanks === 'boolean') state.showLetterBlanks = body.showLetterBlanks;
      if (typeof body.showClue === 'boolean') state.showClue = body.showClue;
      if (typeof body.revealAnswer === 'boolean') state.revealAnswer = body.revealAnswer;
      const snap = gradeChanged && state.phase === 'QUESTION_OPEN' ? startNewRound() : broadcast('settings_updated');
      return sendJson(res, 200, { ok: true, state: snap });
    }

    if (pathname === '/api/host/reveal') {
      state.revealAnswer = typeof body.reveal === 'boolean' ? body.reveal : !state.revealAnswer;
      const snap = broadcast('answer_revealed', { revealAnswer: state.revealAnswer });
      return sendJson(res, 200, { ok: true, state: snap });
    }

    if (pathname === '/api/game/start') {
      if (GRADE_KEYS.includes(body.gradeMode) || body.gradeMode === 'mix') state.gradeMode = String(body.gradeMode);
      if (typeof body.targetScore === 'number') state.targetScore = Math.max(0, Math.trunc(body.targetScore));
      if (body.resetScores) {
        for (const p of Object.values(state.players)) {
          p.score = 0;
          p.correctCount = 0;
          p.wrongCount = 0;
          p.streak = 0;
        }
        state.roundNumber = 0;
        state.winnerPlayerId = null;
        state.usedDecks = {};
      }
      const snap = startNewRound();
      return sendJson(res, 200, { ok: true, state: snap });
    }

    if (pathname === '/api/game/next') {
      const snap = startNewRound();
      return sendJson(res, 200, { ok: true, state: snap });
    }

    if (pathname === '/api/game/lobby') {
      state.phase = 'LOBBY';
      state.buzzedPlayerId = null;
      state.liveDraft = '';
      state.stealOpen = false;
      const snap = broadcast('returned_to_lobby');
      return sendJson(res, 200, { ok: true, state: snap });
    }

    if (pathname === '/api/buzz') {
      const pid = String(body.playerId || '');
      const player = state.players[pid];
      if (!player) return sendJson(res, 404, { error: 'Join the game first!', state: buildPublicState() });
      if (state.phase !== 'QUESTION_OPEN') return sendJson(res, 409, { error: 'Buzzers are not open right now!', state: buildPublicState() });
      if (state.lockedPlayerIds.includes(pid)) return sendJson(res, 409, { error: 'You already tried this word!', state: buildPublicState() });
      state.buzzedPlayerId = pid;
      state.buzzedAt = Date.now();
      state.liveDraft = '';
      state.phase = 'BUZZED_IN';
      const snap = broadcast('player_buzzed', { player });
      return sendJson(res, 200, { ok: true, state: snap });
    }

    if (pathname === '/api/typing') {
      const pid = String(body.playerId || '');
      if (state.phase === 'BUZZED_IN' && state.buzzedPlayerId === pid) {
        const draft = normalizeSpelling(body.draft || '').slice(0, 20);
        if (draft !== state.liveDraft) {
          state.liveDraft = draft;
          const snap = broadcast('typing_updated', { draft });
          return sendJson(res, 200, { ok: true, state: snap });
        }
      }
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/answer') {
      const pid = String(body.playerId || state.buzzedPlayerId || '');
      const player = state.players[pid];
      if (!player) return sendJson(res, 404, { error: 'Player not found', state: buildPublicState() });
      if (state.phase !== 'BUZZED_IN' || state.buzzedPlayerId !== pid) {
        return sendJson(res, 409, { error: 'Not currently buzzed in!', state: buildPublicState() });
      }
      if (!state.activeQuestion) return sendJson(res, 400, { error: 'No active picture', state: buildPublicState() });
      const rawAnswer = String(body.answer ?? '').trim();
      const { isCorrect, cleaned } = checkSpelling(state.activeQuestion, rawAnswer);
      const snap = isCorrect
        ? applyCorrectAnswer(player, state.activeQuestion, cleaned)
        : applyWrongAnswer(player, state.activeQuestion, rawAnswer);
      return sendJson(res, 200, { ok: true, correct: isCorrect, state: snap });
    }

    if (pathname === '/api/host/judge') {
      const player = state.players[state.buzzedPlayerId];
      if (!player || !state.activeQuestion) return sendJson(res, 400, { error: 'No buzzed player to judge' });
      const snap = body.correct
        ? applyCorrectAnswer(player, state.activeQuestion, state.activeQuestion.word)
        : applyWrongAnswer(player, state.activeQuestion, state.liveDraft || 'PASS');
      return sendJson(res, 200, { ok: true, state: snap });
    }

    return sendJson(res, 404, { error: 'Unknown endpoint' });
  }

  const filePath = ['/', '/board', '/play', '/host'].includes(pathname) ? '/index.html' : pathname;
  const resolved = path.normalize(path.join(PUBLIC_DIR, filePath));
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(resolved).pipe(res);
  } else {
    res.writeHead(404);
    res.end('Not found');
  }
});

server.listen(PORT, '0.0.0.0', () => {
  const ip = getLanIp();
  console.log(`\n🐝 Spelling Bee Buzzer! (K–5 Edition) running on port ${PORT}!`);
  console.log(`📺 TV Spelling Board : http://localhost:${PORT}/board`);
  console.log(`📱 Kid Phone Join    : http://${ip}:${PORT}/play`);
  console.log(`🎛️ Host Remote       : http://${ip}:${PORT}/host\n`);
});
