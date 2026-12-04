/**
 * Spelling Bee Buzzer! (K–5 Local Wi-Fi Edition) — Client Application
 * 3 synchronized views in one zero-dependency SPA:
 *  - /board : TV Spelling Arena + K–5 Grade Selector + Live Scoreboard + QR Lobby
 *  - /play  : Kid Phone — Same Picture + Giant Buzzer + Anti-Autocorrect QWERTY Keyboard
 *  - /host  : Parent / Teacher Host Remote Controller
 */
(function () {
  'use strict';

  const AVATARS = ['🐝', '🦖', '🦄', '🤖', '🦊', '🐼', '🚀', '🐸'];
  const GRADE_ORDER = ['K', '1', '2', '3', '4', '5', 'mix'];
  const GRADE_DESCRIPTIONS = {
    K: { title: '🌱 Kindergarten', desc: '3–4 letter objects (CAT, SUN, FISH, CAKE)' },
    '1': { title: '🌟 1st Grade', desc: '4–5 letter phonics (APPLE, TRAIN, WHALE)' },
    '2': { title: '🚀 2nd Grade', desc: '5–6 letter objects (BANANA, CASTLE, ROCKET)' },
    '3': { title: '🪐 3rd Grade', desc: '6–8 letter words (ELEPHANT, VOLCANO, RAINBOW)' },
    '4': { title: '☄️ 4th Grade', desc: '8–11 letter challenges (ASTRONAUT, BUTTERFLY)' },
    '5': { title: '🌌 5th Grade', desc: 'Tricky spellings (HIPPOPOTAMUS, STETHOSCOPE)' },
    mix: { title: '🎲 K–5 Mix', desc: 'Surprise mix of all Kindergarten–5th Grade objects!' }
  };

  const QWERTY_ROWS = [
    ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
    ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
    ['Z', 'X', 'C', 'V', 'B', 'N', 'M']
  ];

  function loadSavedPlayer() {
    try {
      const saved = JSON.parse(localStorage.getItem('spelling_bee_player') || 'null');
      if (saved && saved.id) return saved;
    } catch {}
    return {
      id: `speller-${Date.now()}-${Math.floor(Math.random() * 900 + 100)}`,
      name: '',
      avatar: '🐝',
      sound: 'quack',
      joined: false
    };
  }

  function savePlayer(player) {
    try {
      localStorage.setItem('spelling_bee_player', JSON.stringify(player));
    } catch {}
  }

  function detectInitialView() {
    const p = window.location.pathname.toLowerCase();
    if (p.includes('/play')) return 'play';
    if (p.includes('/host')) return 'host';
    return 'board';
  }

  const appState = {
    view: detectInitialView(),
    server: null,
    useBonjourUrl: false,
    connected: false,
    player: loadSavedPlayer(),
    playerWasOnServer: false,
    autoRejoinInFlight: false,
    editingProfile: false,
    typedWord: '',
    lastBuzzedKey: '',
    submitting: false
  };

  const rootEl = document.getElementById('app-root');
  const networkBadgeEl = document.getElementById('network-badge');
  const qrModal = document.getElementById('qr-modal');
  const modalQrContent = document.getElementById('modal-qr-content');

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg) {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  function speakWord(word) {
    if (!word || typeof window.speechSynthesis === 'undefined') {
      showToast('Speech not available on this browser');
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(String(word).toLowerCase());
      u.lang = 'en-US';
      u.rate = 0.85;
      window.speechSynthesis.speak(u);
    } catch {}
  }

  function renderQrSvg(url, size = 168) {
    if (window.QRCodeSVG && typeof window.QRCodeSVG.renderSVG === 'function') {
      try {
        return window.QRCodeSVG.renderSVG(url, { size, margin: 2 });
      } catch (err) {
        console.warn('QR render failed:', err);
      }
    }
    return `<div style="padding:16px;color:#000;font-weight:700;">${escapeHtml(url)}</div>`;
  }

  function getJoinUrls() {
    const info = appState.server?.serverInfo || {};
    const useLocal = appState.useBonjourUrl && Boolean(info.playUrlLocal);
    return {
      playUrl: useLocal ? info.playUrlLocal : (info.playUrl || `${window.location.origin}/play`),
      hostUrl: useLocal ? info.hostUrlLocal : (info.hostUrl || `${window.location.origin}/host`),
      hasLocal: Boolean(info.playUrlLocal)
    };
  }

  /* ==========================================================================
   * ILLUSTRATED PICTURE STAGE (CUSTOM SVGs + THEMED SCENERY)
   * ========================================================================== */
  const CUSTOM_OBJECT_SVGS = {
    SUBMARINE: `<svg class="picture-svg-object" viewBox="0 0 160 120" aria-label="Submarine">
      <rect x="74" y="18" width="10" height="28" rx="4" fill="#facc15" stroke="#854d0e" stroke-width="3"/>
      <rect x="74" y="14" width="24" height="9" rx="4" fill="#facc15" stroke="#854d0e" stroke-width="3"/>
      <path d="M56 44 h46 a12 12 0 0 1 12 12 v8 H44 v-8 a12 12 0 0 1 12-12z" fill="#eab308" stroke="#854d0e" stroke-width="3"/>
      <ellipse cx="82" cy="78" rx="54" ry="26" fill="#facc15" stroke="#854d0e" stroke-width="4"/>
      <path d="M18 66 L32 78 L18 90 Z" fill="#ef4444" stroke="#7f1d1d" stroke-width="3"/>
      <circle cx="62" cy="78" r="10" fill="#bae6fd" stroke="#0369a1" stroke-width="3.5"/>
      <circle cx="88" cy="78" r="10" fill="#bae6fd" stroke="#0369a1" stroke-width="3.5"/>
      <circle cx="112" cy="78" r="8" fill="#bae6fd" stroke="#0369a1" stroke-width="3.5"/>
      <circle cx="24" cy="48" r="5" fill="#e0f2fe" opacity="0.8"/>
      <circle cx="34" cy="34" r="3.5" fill="#e0f2fe" opacity="0.7"/>
    </svg>`,
    XYLOPHONE: `<svg class="picture-svg-object" viewBox="0 0 160 120" aria-label="Xylophone">
      <line x1="20" y1="44" x2="140" y2="54" stroke="#78350f" stroke-width="8" stroke-linecap="round"/>
      <line x1="20" y1="84" x2="140" y2="74" stroke="#78350f" stroke-width="8" stroke-linecap="round"/>
      <rect x="20" y="24" width="16" height="76" rx="6" fill="#ef4444" stroke="#fff" stroke-width="2"/>
      <rect x="41" y="28" width="16" height="68" rx="6" fill="#f97316" stroke="#fff" stroke-width="2"/>
      <rect x="62" y="32" width="16" height="60" rx="6" fill="#facc15" stroke="#fff" stroke-width="2"/>
      <rect x="83" y="36" width="16" height="52" rx="6" fill="#22c55e" stroke="#fff" stroke-width="2"/>
      <rect x="104" y="40" width="16" height="44" rx="6" fill="#38bdf8" stroke="#fff" stroke-width="2"/>
      <rect x="125" y="44" width="16" height="36" rx="6" fill="#a855f7" stroke="#fff" stroke-width="2"/>
      <line x1="94" y1="16" x2="132" y2="98" stroke="#fde68a" stroke-width="4" stroke-linecap="round"/>
      <circle cx="94" cy="16" r="8" fill="#ec4899" stroke="#fff" stroke-width="2"/>
    </svg>`,
    REFRIGERATOR: `<svg class="picture-svg-object" viewBox="0 0 140 150" aria-label="Refrigerator">
      <rect x="30" y="12" width="80" height="126" rx="14" fill="#e2e8f0" stroke="#475569" stroke-width="4"/>
      <line x1="32" y1="54" x2="108" y2="54" stroke="#64748b" stroke-width="3.5"/>
      <rect x="92" y="26" width="7" height="18" rx="3.5" fill="#64748b"/>
      <rect x="92" y="66" width="7" height="30" rx="3.5" fill="#64748b"/>
      <rect x="44" y="66" width="22" height="28" rx="4" fill="#38bdf8" stroke="#0284c7" stroke-width="2.5"/>
      <circle cx="55" cy="80" r="4" fill="#e0f2fe"/>
      <rect x="42" y="24" width="16" height="16" rx="3" fill="#facc15"/>
      <circle cx="68" cy="34" r="6" fill="#f43f5e"/>
    </svg>`,
    POMEGRANATE: `<svg class="picture-svg-object" viewBox="0 0 150 140" aria-label="Pomegranate">
      <path d="M62 24 L68 12 L75 20 L82 12 L88 24 Z" fill="#b91c1c" stroke="#7f1d1d" stroke-width="2.5"/>
      <circle cx="75" cy="76" r="48" fill="#dc2626" stroke="#7f1d1d" stroke-width="4"/>
      <path d="M75 38 A38 38 0 0 1 112 76 A38 38 0 0 1 75 114 Z" fill="#fef3c7"/>
      <circle cx="84" cy="60" r="5" fill="#be123c"/><circle cx="96" cy="68" r="5" fill="#e11d48"/>
      <circle cx="85" cy="74" r="5" fill="#e11d48"/><circle cx="98" cy="82" r="5" fill="#be123c"/>
      <circle cx="86" cy="90" r="5" fill="#be123c"/><circle cx="94" cy="96" r="4.5" fill="#f43f5e"/>
      <ellipse cx="52" cy="64" rx="10" ry="18" fill="#fca5a5" opacity="0.35" transform="rotate(-18 52 64)"/>
    </svg>`,
    PYRAMID: `<svg class="picture-svg-object" viewBox="0 0 170 130" aria-label="Pyramid">
      <circle cx="136" cy="28" r="14" fill="#fef08a"/>
      <polygon points="85,18 22,108 148,108" fill="#f59e0b" stroke="#92400e" stroke-width="3.5" stroke-linejoin="round"/>
      <polygon points="85,18 112,108 148,108" fill="#d97706" stroke="#92400e" stroke-width="3" stroke-linejoin="round"/>
      <line x1="66" y1="48" x2="104" y2="48" stroke="#b45309" stroke-width="2" opacity="0.55"/>
      <line x1="50" y1="72" x2="120" y2="72" stroke="#b45309" stroke-width="2" opacity="0.55"/>
      <line x1="36" y1="92" x2="134" y2="92" stroke="#b45309" stroke-width="2" opacity="0.55"/>
    </svg>`
  };

  function renderThemeScenery(theme) {
    if (theme === 'space' || theme === 'night') {
      return `<svg class="picture-scenery" viewBox="0 0 400 200" preserveAspectRatio="none">
        <circle cx="48" cy="36" r="3" fill="#fef08a" opacity="0.9"/>
        <circle cx="120" cy="24" r="2" fill="#fff" opacity="0.8"/>
        <circle cx="290" cy="30" r="3" fill="#bae6fd" opacity="0.9"/>
        <circle cx="355" cy="52" r="2.5" fill="#fef08a" opacity="0.85"/>
        <circle cx="72" cy="155" r="2" fill="#fff" opacity="0.7"/>
        <circle cx="330" cy="145" r="2.5" fill="#fff" opacity="0.75"/>
      </svg>`;
    }
    if (theme === 'ocean') {
      return `<svg class="picture-scenery" viewBox="0 0 400 200" preserveAspectRatio="none">
        <path d="M0 155 Q50 135 100 155 T200 155 T300 155 T400 155 L400 200 L0 200 Z" fill="rgba(255,255,255,0.18)"/>
        <path d="M0 172 Q50 156 100 172 T200 172 T300 172 T400 172 L400 200 L0 200 Z" fill="rgba(255,255,255,0.22)"/>
        <circle cx="52" cy="48" r="10" fill="rgba(255,255,255,0.16)"/>
        <circle cx="348" cy="64" r="14" fill="rgba(255,255,255,0.14)"/>
      </svg>`;
    }
    if (theme === 'sky' || theme === 'sunny' || theme === 'farm' || theme === 'garden') {
      return `<svg class="picture-scenery" viewBox="0 0 400 200" preserveAspectRatio="none">
        <g fill="rgba(255,255,255,0.45)">
          <circle cx="62" cy="48" r="22"/><circle cx="84" cy="42" r="26"/><circle cx="106" cy="50" r="20"/>
          <circle cx="305" cy="42" r="18"/><circle cx="326" cy="36" r="22"/><circle cx="346" cy="44" r="17"/>
        </g>
        <ellipse cx="200" cy="205" rx="230" ry="42" fill="rgba(255,255,255,0.18)"/>
      </svg>`;
    }
    return `<svg class="picture-scenery" viewBox="0 0 400 200" preserveAspectRatio="none">
      <circle cx="54" cy="44" r="28" fill="rgba(255,255,255,0.12)"/>
      <circle cx="348" cy="156" r="36" fill="rgba(255,255,255,0.12)"/>
      <circle cx="336" cy="42" r="14" fill="rgba(255,255,255,0.14)"/>
    </svg>`;
  }

  function renderLetterTiles(wordLength, lettersStr = '', mode = 'draft', targetWord = '') {
    const clean = String(lettersStr || '').toUpperCase();
    const count = Math.max(wordLength || 0, clean.length);
    const manyClass = count >= 9 ? 'many' : '';
    let html = `<div class="letter-tiles ${manyClass}">`;

    if (mode === 'reveal') {
      const target = String(targetWord || clean).toUpperCase();
      for (let i = 0; i < target.length; i++) {
        html += `<div class="letter-tile reveal">${escapeHtml(target[i])}</div>`;
      }
    } else if (mode === 'correct') {
      const target = String(targetWord || clean).toUpperCase();
      for (let i = 0; i < target.length; i++) {
        html += `<div class="letter-tile correct">${escapeHtml(target[i])}</div>`;
      }
    } else if (mode === 'compare') {
      const target = String(targetWord || '').toUpperCase();
      for (let i = 0; i < clean.length; i++) {
        const match = target[i] && clean[i] === target[i];
        html += `<div class="letter-tile ${match ? 'correct' : 'wrong'}">${escapeHtml(clean[i])}</div>`;
      }
    } else {
      for (let i = 0; i < count; i++) {
        const ch = clean[i] || '';
        html += `<div class="letter-tile ${ch ? 'filled' : ''}">${ch ? escapeHtml(ch) : ''}</div>`;
      }
    }
    html += '</div>';
    return html;
  }

  function renderPictureCard(question, opts = {}) {
    if (!question) return '';
    const compact = Boolean(opts.compact);
    const showBlanks = Boolean(opts.showBlanks);
    const showClue = Boolean(opts.showClue);
    const liveLetters = opts.liveLetters ?? '';
    const tileMode = opts.tileMode || 'draft';
    const revealWord = opts.revealWord || '';
    const theme = question.theme || 'sunny';
    const customSvg = CUSTOM_OBJECT_SVGS[question.word];
    const gradeBadge = question.gradeMeta?.badge || `Grade ${question.grade}`;

    const visualInner = customSvg
      ? customSvg
      : `<div class="picture-object" role="img" aria-label="Object to spell">${escapeHtml(question.emoji)}</div>`;

    let tilesHtml = '';
    if (tileMode === 'correct' || tileMode === 'reveal') {
      tilesHtml = renderLetterTiles(question.wordLength, revealWord || question.word, tileMode, question.word);
    } else if (showBlanks || liveLetters) {
      const targetLen = showBlanks ? question.wordLength : Math.max(liveLetters.length, 1);
      tilesHtml = renderLetterTiles(targetLen, liveLetters, 'draft');
    }

    return `
      <div class="picture-card ${compact ? 'compact' : ''}">
        <div class="picture-meta-bar">
          <span class="meta-pill">${escapeHtml(gradeBadge)}</span>
          <span class="meta-pill">🏷️ ${escapeHtml(question.category)}${showBlanks ? ` • ${question.wordLength} letters` : ''}</span>
          <button type="button" class="btn btn-ghost btn-sm" data-action="say-word" title="Hear the word pronounced">
            🔊 Say Word
          </button>
        </div>

        <div class="picture-stage theme-${escapeHtml(theme)}">
          ${renderThemeScenery(theme)}
          ${visualInner}
        </div>

        ${showClue && question.clue ? `<div class="clue-text">💡 ${escapeHtml(question.clue)}</div>` : ''}
        ${tilesHtml}
      </div>
    `;
  }

  /* ==========================================================================
   * SERVER STATE & REAL-TIME SSE
   * ========================================================================== */
  async function apiPost(endpoint, body = {}) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: ctrl ? ctrl.signal : undefined
      });
      const data = await res.json().catch(() => ({}));
      if (data && data.state) {
        applyServerState(data.state);
        render();
      }
      if (!res.ok) {
        throw new Error(data.error || `Request failed (${res.status})`);
      }
      return data;
    } catch (err) {
      if (err && err.name === 'AbortError') {
        syncStateFromServer();
        throw new Error('Connection timed out — reconnecting...');
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  let typingTimer = null;
  function sendLiveDraft(draft) {
    if (typingTimer) clearTimeout(typingTimer);
    typingTimer = setTimeout(() => {
      fetch('/api/typing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId: appState.player.id, draft })
      }).catch(() => {});
    }, 60);
  }

  function applyServerState(newState, eventType = null) {
    if (!newState) return;
    const curSeq = appState.server?.seq || 0;
    if (typeof newState.seq === 'number' && newState.seq < curSeq && eventType !== 'init') {
      return;
    }
    const prevPhase = appState.server?.phase;
    const prevBuzzed = appState.server?.buzzedPlayerId;
    appState.server = newState;
    appState.connected = true;

    // Clear local typed word whenever a new buzz-in or round starts
    const buzzKey = `${newState.roundNumber}-${newState.buzzedPlayerId || ''}-${newState.buzzedAt || ''}`;
    if (buzzKey !== appState.lastBuzzedKey) {
      appState.lastBuzzedKey = buzzKey;
      appState.typedWord = '';
      appState.submitting = false;
    }

    // Play audio effects on state events (mainly TV board, plus buzzer feedback on phones)
    if (window.SoundEngine) {
      if (eventType === 'player_buzzed' && newState.buzzedPlayerId && newState.buzzedPlayerId !== prevBuzzed) {
        const bp = (newState.players || []).find(p => p.id === newState.buzzedPlayerId);
        if (bp && (appState.view === 'board' || bp.id === appState.player.id)) {
          window.SoundEngine.playBuzzer(bp.sound || 'quack');
        }
      } else if (eventType === 'answer_correct' && prevPhase !== 'QUESTION_RESOLVED') {
        if (appState.view === 'board' || newState.lastResolution?.playerId === appState.player.id) {
          window.SoundEngine.playGameEffect('correct');
        }
      } else if (eventType === 'answer_wrong') {
        if (appState.view === 'board' || newState.lastResolution?.playerId === appState.player.id) {
          window.SoundEngine.playGameEffect('wrong');
        }
      } else if (eventType === 'game_over' && prevPhase !== 'GAME_OVER') {
        if (appState.view === 'board') {
          window.SoundEngine.playGameEffect('fanfare');
        }
      }
    }

    // Auto-rejoin only if an active /play session was already on this server (e.g. brief restart)
    const onServer = (newState.players || []).some(p => p.id === appState.player.id);
    if (onServer) {
      appState.playerWasOnServer = true;
    } else if (eventType === 'player_removed') {
      appState.playerWasOnServer = false;
      if (appState.player.joined) {
        appState.player.joined = false;
        savePlayer(appState.player);
      }
    } else if (
      appState.view === 'play' &&
      appState.playerWasOnServer &&
      appState.player.joined &&
      appState.player.name &&
      !appState.autoRejoinInFlight
    ) {
      appState.autoRejoinInFlight = true;
      fetch('/api/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerId: appState.player.id,
          name: appState.player.name,
          avatar: appState.player.avatar,
          sound: appState.player.sound
        })
      })
        .then(r => r.json().catch(() => null))
        .then(data => {
          if (data && data.state) {
            appState.server = data.state;
            render();
          }
        })
        .catch(() => {})
        .finally(() => {
          appState.autoRejoinInFlight = false;
        });
    }
  }

  let eventSource = null;
  function connectEvents() {
    if (eventSource) {
      try { eventSource.close(); } catch {}
    }
    eventSource = new EventSource('/api/events');
    eventSource.onmessage = evt => {
      try {
        const msg = JSON.parse(evt.data);
        applyServerState(msg.state, msg.type);
        render();
      } catch {}
    };
    eventSource.onerror = () => {
      appState.connected = false;
      updateNetworkBadge();
    };
  }

  async function syncStateFromServer() {
    try {
      const res = await fetch('/api/state', { cache: 'no-store' });
      const data = await res.json();
      applyServerState(data, 'init');
      render();
    } catch {}
  }

  /* ==========================================================================
   * SCOREBOARD HELPER
   * ========================================================================== */
  function renderScoreboard(s) {
    const players = s.players || [];
    if (!players.length) {
      return `<div class="muted" style="text-align:center;margin-bottom:14px;">Waiting for players to scan the QR code and join...</div>`;
    }
    const topScore = Math.max(...players.map(p => p.score || 0));
    const cards = players
      .map(p => {
        const isBuzzed = s.buzzedPlayerId === p.id;
        const isLocked = (s.lockedPlayerIds || []).includes(p.id);
        const isLeader = topScore > 0 && p.score === topScore;
        const scoreClass = p.score > 0 ? 'positive' : p.score < 0 ? 'negative' : '';
        return `
          <div class="score-card ${isBuzzed ? 'is-buzzed' : ''} ${isLocked ? 'is-locked' : ''}">
            <span class="score-avatar">${escapeHtml(p.avatar)}</span>
            <div class="score-meta">
              <div class="score-name">
                ${isLeader ? '👑 ' : ''}${escapeHtml(p.name)}
                ${p.streak >= 2 ? `<span class="score-tag">🔥${p.streak}</span>` : ''}
                ${isLocked ? `<span class="score-tag">🔒</span>` : ''}
              </div>
              <div class="score-val ${scoreClass}">${p.score > 0 ? '+' : ''}${p.score} pt${Math.abs(p.score) === 1 ? '' : 's'}</div>
            </div>
          </div>
        `;
      })
      .join('');
    return `<div class="scoreboard-strip">${cards}</div>`;
  }

  /* ==========================================================================
   * VIEW 1: TV / BIG SCREEN BOARD (/board)
   * ========================================================================== */
  function renderBoardView(s) {
    if (s.phase === 'LOBBY') {
      const { playUrl, hasLocal } = getJoinUrls();
      const players = s.players || [];
      const counts = s.wordCounts || {};

      const gradeButtons = GRADE_ORDER.map(g => {
        const info = GRADE_DESCRIPTIONS[g];
        const countText = g === 'mix'
          ? `${Object.values(counts).reduce((a, b) => a + b, 0)} objects`
          : `${counts[g] || 30} objects`;
        return `
          <button type="button" class="grade-btn ${s.gradeMode === g ? 'active' : ''}" data-action="set-grade" data-grade="${g}">
            <span class="grade-btn-title">${escapeHtml(info.title)}</span>
            <span class="grade-btn-sub">${escapeHtml(info.desc)} (${countText})</span>
          </button>
        `;
      }).join('');

      const targetOptions = [
        { val: 5, label: '5 pts' },
        { val: 10, label: '10 pts' },
        { val: 15, label: '15 pts' },
        { val: 0, label: '♾️ Endless' }
      ];

      const rosterHtml = players.length
        ? players
            .map(
              p => `
          <div class="roster-item">
            <div class="roster-player-info">
              <span class="roster-avatar">${escapeHtml(p.avatar)}</span>
              <span>${escapeHtml(p.name)}</span>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-action="remove-player" data-id="${escapeHtml(p.id)}">✖</button>
          </div>`
            )
            .join('')
        : `<div class="muted" style="text-align:center;padding:16px 0;">Scan the QR code with any phone to join!</div>`;

      return `
        <div class="hero-banner">
          <div>
            <h1>🐝 Spelling Bee Buzzer!</h1>
            <p>The <strong>same picture</strong> appears on every phone &amp; TV. Buzz in fast if you know it, then spell it on your phone!</p>
            <div class="rules-pills">
              <span class="rule-pill good">✅ Correct Spelling = +1 Point</span>
              <span class="rule-pill bad">❌ Wrong Spelling = -1 Point</span>
              <span class="rule-pill steal">🔥 Miss Opens STEAL for Everyone Else!</span>
            </div>
          </div>
          <button type="button" class="btn btn-primary btn-lg" data-action="start-game" data-reset="1">
            🐝 START SPELLING!
          </button>
        </div>

        <div class="lobby-grid">
          <section class="card">
            <h2 class="card-title">📚 Choose Spelling Grade Level (K–5)</h2>
            <div class="grade-grid">${gradeButtons}</div>

            <div class="settings-row">
              <button type="button" class="chip-toggle ${s.showLetterBlanks ? 'on' : ''}" data-action="toggle-blanks">
                ${s.showLetterBlanks ? '✅' : '⬜'} Show Letter Blanks (_ _ _)
              </button>
              <button type="button" class="chip-toggle ${s.showClue ? 'on' : ''}" data-action="toggle-clue">
                ${s.showClue ? '✅' : '⬜'} Show Word Clue
              </button>
            </div>

            <div class="settings-row">
              <span class="muted" style="font-weight:800;">🏆 Win Goal:</span>
              <div class="target-pills">
                ${targetOptions
                  .map(
                    opt => `<button type="button" class="target-pill ${s.targetScore === opt.val ? 'active' : ''}" data-action="set-target" data-target="${opt.val}">${opt.label}</button>`
                  )
                  .join('')}
              </div>
            </div>

            <div style="display:flex;gap:10px;flex-wrap:wrap;">
              <button type="button" class="btn btn-green btn-lg" data-action="start-game" data-reset="1">
                🚀 Launch New Game
              </button>
              ${s.roundNumber > 0 ? `<button type="button" class="btn btn-ghost" data-action="start-game" data-reset="0">▶️ Resume Game</button>` : ''}
            </div>
          </section>

          <section class="card">
            <h2 class="card-title">📱 Players Join on Wi-Fi (${players.length})</h2>
            <div class="qr-join-panel">
              <div class="qr-box">${renderQrSvg(playUrl, 172)}</div>
              <div class="join-url-pill">${escapeHtml(playUrl)}</div>
              ${hasLocal ? `<button type="button" class="btn btn-ghost btn-sm" data-action="toggle-bonjour">🔄 Switch to ${appState.useBonjourUrl ? 'IP Address' : '.local Name'}</button>` : ''}
            </div>
            <div class="roster-list">${rosterHtml}</div>
          </section>
        </div>
      `;
    }

    if (s.phase === 'GAME_OVER') {
      const winner = (s.players || []).find(p => p.id === s.winnerPlayerId) || (s.players || [])[0];
      return `
        ${renderScoreboard(s)}
        <div class="card" style="text-align:center;padding:36px 24px;">
          <div class="winner-trophy">🏆</div>
          <h1 style="font-size:2.3rem;margin:8px 0;">
            ${winner ? `${escapeHtml(winner.avatar)} ${escapeHtml(winner.name)} Wins!` : 'Game Over!'}
          </h1>
          <p class="muted" style="font-size:1.15rem;margin-bottom:22px;">
            Spelling Bee Champion with <strong>${winner ? winner.score : 0} points</strong>!
          </p>
          <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-lg" data-action="start-game" data-reset="1">🔁 Play Again</button>
            <button type="button" class="btn btn-ghost btn-lg" data-action="go-lobby">⚙️ Change Grade</button>
          </div>
        </div>
      `;
    }

    // Active Game Phases: QUESTION_OPEN, BUZZED_IN, QUESTION_RESOLVED
    const q = s.activeQuestion;
    const buzzedPlayer = (s.players || []).find(p => p.id === s.buzzedPlayerId);
    const res = s.lastResolution;

    let statusBanner = '';
    let tileMode = 'draft';
    let liveLetters = '';

    if (s.phase === 'QUESTION_OPEN') {
      if (s.stealOpen && res && !res.correct) {
        statusBanner = `
          <div class="steal-banner">
            ❌ ${escapeHtml(res.playerAvatar)} ${escapeHtml(res.playerName)} spelled "${escapeHtml(res.submittedAnswer)}" (-1 pt) — 🔥 STEAL IS OPEN! Buzz in now!
          </div>`;
      } else {
        statusBanner = `<div class="spotlight-banner">🔔 Buzz in on your phone if you can spell this picture!</div>`;
      }
      if (s.revealAnswer) {
        tileMode = 'reveal';
      }
    } else if (s.phase === 'BUZZED_IN' && buzzedPlayer) {
      statusBanner = `
        <div class="spotlight-banner">
          🔔 ${escapeHtml(buzzedPlayer.avatar)} ${escapeHtml(buzzedPlayer.name)} BUZZED IN! Spelling on their phone...
        </div>`;
      liveLetters = s.liveDraft || '';
    } else if (s.phase === 'QUESTION_RESOLVED' && res) {
      if (res.correct) {
        tileMode = 'correct';
        statusBanner = `
          <div class="result-banner win">
            <div style="font-size:1.55rem;font-weight:900;">
              🎉 ${escapeHtml(res.playerAvatar)} ${escapeHtml(res.playerName)} spelled it right! (+1 Point${res.wasSteal ? ' — AWESOME STEAL! 🔥' : ''})
            </div>
            <button type="button" class="btn btn-green btn-lg" data-action="next-word">➡️ Next Picture</button>
          </div>`;
      } else {
        tileMode = 'reveal';
        statusBanner = `
          <div class="result-banner miss">
            <div style="font-size:1.35rem;font-weight:900;">
              ❌ ${escapeHtml(res.playerAvatar)} ${escapeHtml(res.playerName)} spelled "${escapeHtml(res.submittedAnswer)}" (-1 pt)
            </div>
            <div style="font-size:1.05rem;">Nobody got it — here's how to spell it:</div>
            <button type="button" class="btn btn-primary btn-lg" data-action="next-word">➡️ Next Picture</button>
          </div>`;
      }
    }

    return `
      ${renderScoreboard(s)}
      <div style="display:flex;flex-direction:column;gap:14px;max-width:760px;margin:0 auto;">
        ${statusBanner}
        ${renderPictureCard(q, {
          showBlanks: s.showLetterBlanks,
          showClue: s.showClue,
          liveLetters,
          tileMode,
          revealWord: q?.word
        })}
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
          ${s.phase === 'BUZZED_IN' ? `
            <button type="button" class="btn btn-green btn-sm" data-action="host-judge" data-correct="1">✅ Mark Correct (+1)</button>
            <button type="button" class="btn btn-red btn-sm" data-action="host-judge" data-correct="0">❌ Pass / Wrong (-1 &amp; Steal)</button>
          ` : ''}
          <button type="button" class="btn btn-ghost btn-sm" data-action="toggle-reveal">${s.revealAnswer ? '🙈 Hide Answer' : '👀 Reveal Answer'}</button>
          <button type="button" class="btn btn-cyan btn-sm" data-action="next-word">⏭️ Skip / Next Picture</button>
          <button type="button" class="btn btn-ghost btn-sm" data-action="go-lobby">⚙️ Grade &amp; Setup</button>
        </div>
      </div>
    `;
  }

  /* ==========================================================================
   * VIEW 2: KID PHONE VIEW (/play) — SHARED PICTURE + BUZZER + QWERTY KEYBOARD
   * ========================================================================== */
  function renderPlayView(s) {
    const meOnServer = (s.players || []).find(p => p.id === appState.player.id);

    if (!appState.player.joined || !meOnServer || appState.editingProfile) {
      const presets = (window.SoundEngine && window.SoundEngine.BUZZER_PRESETS) || [];
      const soundList = presets.length
        ? presets.map(p => ({ id: p.id, label: `${p.emoji} ${p.label || p.name}` }))
        : [
            { id: 'quack', label: '🦆 Quack' },
            { id: 'whoopee', label: '💨 Whoopee' },
            { id: 'boing', label: '🌀 Boing' },
            { id: 'laser', label: '🔫 Laser' },
            { id: 'clown', label: '🤡 Clown' },
            { id: 'ribbit', label: '🐸 Ribbit' },
            { id: 'ufo', label: '🛸 UFO' },
            { id: 'party', label: '📯 Party' }
          ];

      return `
        <div class="card">
          <h2 class="card-title">🐝 Join Spelling Bee Buzzer!</h2>
          <form class="join-form" id="join-form">
            <div>
              <label for="player-name-input" style="display:block;font-weight:800;margin-bottom:6px;">Your Name</label>
              <input
                id="player-name-input"
                type="text"
                class="text-input"
                maxlength="18"
                placeholder="Type your name..."
                value="${escapeHtml(appState.player.name)}"
                required
              />
            </div>

            <div>
              <div style="font-weight:800;margin-bottom:6px;">Pick Your Avatar</div>
              <div class="picker-grid">
                ${AVATARS.map(
                  av => `<button type="button" class="picker-btn ${appState.player.avatar === av ? 'selected' : ''}" data-action="pick-avatar" data-avatar="${av}">${av}</button>`
                ).join('')}
              </div>
            </div>

            <div>
              <div style="font-weight:800;margin-bottom:6px;">Pick Your Silly Buzzer Sound</div>
              <div class="picker-grid">
                ${soundList
                  .map(
                    sn => `<button type="button" class="picker-btn sound-btn ${appState.player.sound === sn.id ? 'selected' : ''}" data-action="pick-sound" data-sound="${sn.id}">${escapeHtml(sn.label)}</button>`
                  )
                  .join('')}
              </div>
            </div>

            <button type="submit" class="btn btn-primary btn-lg">🐝 JOIN GAME!</button>
          </form>
        </div>
      `;
    }

    const myScore = meOnServer ? meOnServer.score : 0;
    const headerBar = `
      <div class="player-header-bar">
        <div class="player-id-badge">
          <span style="font-size:1.5rem;">${escapeHtml(appState.player.avatar)}</span>
          <span>${escapeHtml(appState.player.name)}</span>
          <button type="button" class="btn btn-ghost btn-sm" data-action="edit-profile" title="Edit Profile">✏️</button>
        </div>
        <div class="player-score-pill ${myScore < 0 ? 'negative' : ''}">
          ${myScore > 0 ? '+' : ''}${myScore} pt${Math.abs(myScore) === 1 ? '' : 's'}
        </div>
      </div>
    `;

    if (s.phase === 'LOBBY') {
      const gradeLabel = GRADE_DESCRIPTIONS[s.gradeMode]?.title || `Grade ${s.gradeMode}`;
      return `
        <div class="play-stack">
          ${headerBar}
          <div class="card" style="text-align:center;padding:28px 18px;">
            <div style="font-size:3.5rem;margin-bottom:8px;">🐝</div>
            <h2 style="margin:0 0 8px;">You're In!</h2>
            <p class="muted" style="margin:0 0 14px;">Room Grade: <strong>${escapeHtml(gradeLabel)}</strong></p>
            <p style="margin:0;font-weight:700;color:#fde68a;">Waiting for the game to start on the TV...</p>
          </div>
        </div>
      `;
    }

    if (s.phase === 'GAME_OVER') {
      const winner = (s.players || []).find(p => p.id === s.winnerPlayerId);
      const iWon = winner && winner.id === appState.player.id;
      return `
        <div class="play-stack">
          ${headerBar}
          <div class="card" style="text-align:center;padding:28px 18px;">
            <div class="winner-trophy">${iWon ? '🏆' : '🎉'}</div>
            <h2 style="margin:6px 0;">${iWon ? 'YOU WON!' : `${escapeHtml(winner?.name || 'Someone')} Won!`}</h2>
            <p class="muted">Final Score: <strong>${myScore} points</strong></p>
          </div>
        </div>
      `;
    }

    const q = s.activeQuestion;
    const isMeBuzzed = s.phase === 'BUZZED_IN' && s.buzzedPlayerId === appState.player.id;
    const isLocked = (s.lockedPlayerIds || []).includes(appState.player.id);
    const buzzedPlayer = (s.players || []).find(p => p.id === s.buzzedPlayerId);
    const res = s.lastResolution;

    // 1) IT IS MY TURN TO SPELL!
    if (isMeBuzzed && q) {
      const kbHtml = `
        <div class="spell-keyboard" id="spell-keyboard">
          ${QWERTY_ROWS.map(
            row => `<div class="kb-row">${row
              .map(ch => `<button type="button" class="kb-key" data-key="${ch}">${ch}</button>`)
              .join('')}</div>`
          ).join('')}
          <div class="kb-actions">
            <button type="button" class="kb-action-btn back" data-action="kb-back">⌫ Back</button>
            <button type="button" class="kb-action-btn clear" data-action="kb-clear">Clear</button>
            <button type="button" class="kb-action-btn submit" data-action="kb-submit" ${appState.submitting ? 'disabled' : ''}>
              ✅ SPELL IT!
            </button>
          </div>
        </div>
      `;

      return `
        <div class="play-stack">
          ${headerBar}
          <div class="spotlight-banner" style="padding:10px 12px;font-size:1rem;">
            ⚡ YOUR TURN! Spell what you see! (+1 right / -1 wrong)
          </div>
          ${renderPictureCard(q, {
            compact: true,
            showBlanks: s.showLetterBlanks,
            showClue: s.showClue,
            liveLetters: appState.typedWord,
            tileMode: 'draft'
          })}
          ${kbHtml}
        </div>
      `;
    }

    // 2) BUZZERS OPEN — SHOW SAME PICTURE + GIANT BUZZ IN BUTTON
    if (s.phase === 'QUESTION_OPEN' && q) {
      const stealBanner = s.stealOpen && res && !res.correct
        ? `<div class="steal-banner">🔥 ${escapeHtml(res.playerName)} missed (-1 pt) — STEAL IS OPEN!</div>`
        : '';

      const actionBlock = isLocked
        ? `<div class="locked-box">🔒 You already tried this word (-1 pt).<br/>Another player can steal!</div>`
        : `
          <button type="button" class="giant-buzz-btn ${s.stealOpen ? 'steal-mode' : ''}" data-action="buzz-in">
            <span>${s.stealOpen ? '🔥 BUZZ TO STEAL!' : '🐝 BUZZ IN!'}</span>
            <span class="giant-buzz-sub">Tap fast if you know how to spell it!</span>
          </button>
        `;

      return `
        <div class="play-stack">
          ${headerBar}
          ${stealBanner}
          ${renderPictureCard(q, {
            showBlanks: s.showLetterBlanks,
            showClue: s.showClue,
            tileMode: s.revealAnswer ? 'reveal' : 'draft',
            revealWord: q.word
          })}
          ${actionBlock}
        </div>
      `;
    }

    // 3) SOMEONE ELSE BUZZED IN — SHOW SAME PICTURE + WAITING
    if (s.phase === 'BUZZED_IN' && q) {
      return `
        <div class="play-stack">
          ${headerBar}
          ${renderPictureCard(q, {
            showBlanks: s.showLetterBlanks,
            showClue: s.showClue,
            liveLetters: s.liveDraft || '',
            tileMode: 'draft'
          })}
          <div class="waiting-box">
            ⏳ ${escapeHtml(buzzedPlayer?.avatar || '🐝')} <strong>${escapeHtml(buzzedPlayer?.name || 'Someone')}</strong> buzzed in and is spelling...
            <div style="font-size:0.86rem;margin-top:4px;opacity:0.85;">Stay ready — if they miss, you can STEAL!</div>
          </div>
        </div>
      `;
    }

    // 4) ROUND RESOLVED — SHOW RESULT + CORRECT SPELLING
    if (s.phase === 'QUESTION_RESOLVED' && q) {
      const iScored = res && res.correct && res.playerId === appState.player.id;
      const iMissed = res && !res.correct && res.playerId === appState.player.id;
      let bannerHtml = '';
      if (res?.correct) {
        bannerHtml = `
          <div class="result-banner win">
            <div style="font-size:1.3rem;font-weight:900;">
              ${iScored ? '🎉 YOU GOT IT! +1 POINT!' : `🎉 ${escapeHtml(res.playerAvatar)} ${escapeHtml(res.playerName)} got +1 Point!`}
            </div>
          </div>`;
      } else {
        bannerHtml = `
          <div class="result-banner miss">
            <div style="font-size:1.15rem;font-weight:900;">
              ${iMissed ? '❌ Not quite! (-1 Point)' : '⏱️ Round over — see the spelling below!'}
            </div>
          </div>`;
      }

      return `
        <div class="play-stack">
          ${headerBar}
          ${bannerHtml}
          ${renderPictureCard(q, {
            showBlanks: true,
            tileMode: res?.correct ? 'correct' : 'reveal',
            revealWord: q.word
          })}
          <button type="button" class="btn ${res?.correct ? 'btn-green' : 'btn-primary'} btn-lg" style="width:100%;" data-action="next-word">
            ➡️ Next Picture / Word
          </button>
        </div>
      `;
    }

    return `<div class="card">Loading...</div>`;
  }

  /* ==========================================================================
   * VIEW 3: HOST REMOTE (/host)
   * ========================================================================== */
  function renderHostView(s) {
    const q = s.activeQuestion;
    const buzzedPlayer = (s.players || []).find(p => p.id === s.buzzedPlayerId);

    const playerControls = (s.players || []).length
      ? (s.players || [])
          .map(
            p => `
        <div class="roster-item">
          <div class="roster-player-info">
            <span class="roster-avatar">${escapeHtml(p.avatar)}</span>
            <div>
              <div>${escapeHtml(p.name)}</div>
              <div class="muted" style="font-size:0.82rem;">Score: <strong>${p.score}</strong> • ✅ ${p.correctCount || 0} / ❌ ${p.wrongCount || 0}</div>
            </div>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn btn-green btn-sm" data-action="score-delta" data-id="${escapeHtml(p.id)}" data-delta="1">+1</button>
            <button type="button" class="btn btn-red btn-sm" data-action="score-delta" data-id="${escapeHtml(p.id)}" data-delta="-1">-1</button>
            <button type="button" class="btn btn-ghost btn-sm" data-action="remove-player" data-id="${escapeHtml(p.id)}">✖</button>
          </div>
        </div>`
          )
          .join('')
      : `<div class="muted">No players joined yet.</div>`;

    return `
      <div class="host-grid">
        <section class="card" style="display:flex;flex-direction:column;gap:14px;">
          <h2 class="card-title">🎛️ Host Control Deck</h2>

          ${q ? `
            <div class="host-answer-secret">
              <div class="muted" style="font-size:0.82rem;font-weight:800;">SECRET ANSWER (${escapeHtml(q.gradeMeta?.short || q.grade)} • ${q.wordLength} letters)</div>
              <div class="host-answer-word">${escapeHtml(q.word)}</div>
              <div style="font-size:2.4rem;">${escapeHtml(q.emoji)}</div>
              <div class="muted" style="font-size:0.88rem;margin-top:4px;">${escapeHtml(q.clue)}</div>
              <div style="margin-top:10px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap;">
                <button type="button" class="btn btn-ghost btn-sm" data-action="say-word">🔊 Pronounce</button>
                <button type="button" class="btn btn-ghost btn-sm" data-action="toggle-reveal">${s.revealAnswer ? '🙈 Hide on TV' : '👀 Reveal on TV'}</button>
              </div>
            </div>
          ` : `<div class="muted">Start the game to show the first picture!</div>`}

          ${s.phase === 'BUZZED_IN' && buzzedPlayer ? `
            <div class="spotlight-banner" style="font-size:1rem;">
              🔔 ${escapeHtml(buzzedPlayer.avatar)} ${escapeHtml(buzzedPlayer.name)} buzzed in!
              <div style="margin-top:6px;font-size:1.15rem;letter-spacing:0.1em;color:#fde047;">
                Typing: ${escapeHtml(s.liveDraft || '...')}
              </div>
              <div style="display:flex;gap:8px;justify-content:center;margin-top:10px;">
                <button type="button" class="btn btn-green btn-sm" data-action="host-judge" data-correct="1">✅ Mark Right (+1)</button>
                <button type="button" class="btn btn-red btn-sm" data-action="host-judge" data-correct="0">❌ Wrong (-1 &amp; Steal)</button>
              </div>
            </div>
          ` : ''}

          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${s.phase === 'LOBBY'
              ? `<button type="button" class="btn btn-primary" data-action="start-game" data-reset="1">🐝 Start Game</button>`
              : `<button type="button" class="btn btn-cyan" data-action="next-word">➡️ Next Picture</button>`}
            <button type="button" class="btn btn-ghost" data-action="go-lobby">🏠 Lobby</button>
            <button type="button" class="btn btn-ghost" data-action="start-game" data-reset="1">🔄 Reset Scores</button>
          </div>
        </section>

        <section class="card" style="display:flex;flex-direction:column;gap:14px;">
          <h2 class="card-title">📚 Grade &amp; Settings</h2>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${GRADE_ORDER.map(
              g => `<button type="button" class="target-pill ${s.gradeMode === g ? 'active' : ''}" data-action="set-grade" data-grade="${g}">${g === 'mix' ? '🎲 Mix' : g === 'K' ? '🌱 K' : `Grade ${g}`}</button>`
            ).join('')}
          </div>
          <div class="settings-row" style="margin:4px 0;">
            <button type="button" class="chip-toggle ${s.showLetterBlanks ? 'on' : ''}" data-action="toggle-blanks">
              ${s.showLetterBlanks ? '✅' : '⬜'} Letter Blanks
            </button>
            <button type="button" class="chip-toggle ${s.showClue ? 'on' : ''}" data-action="toggle-clue">
              ${s.showClue ? '✅' : '⬜'} Word Clue
            </button>
          </div>

          <h3 style="margin:6px 0 0;">👥 Players (${(s.players || []).length})</h3>
          <div class="roster-list">${playerControls}</div>
        </section>
      </div>
    `;
  }

  /* ==========================================================================
   * TOPBAR & MODAL SYNC
   * ========================================================================== */
  function updateNetworkBadge() {
    if (!networkBadgeEl) return;
    if (!appState.connected) {
      networkBadgeEl.textContent = 'Reconnecting...';
      return;
    }
    const info = appState.server?.serverInfo;
    const g = appState.server?.gradeMode;
    const gradeTag = g === 'mix' ? 'K–5 Mix' : g === 'K' ? 'Kindergarten' : `Grade ${g}`;
    networkBadgeEl.textContent = info ? `${gradeTag} • ${info.ip}:${info.port}` : gradeTag;
  }

  function updateNavHighlight() {
    document.body.classList.remove('view-board', 'view-play', 'view-host');
    document.body.classList.add(`view-${appState.view}`);
    document.querySelectorAll('.nav-pill').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.view === appState.view);
    });
  }

  function openQrModal() {
    const { playUrl, hostUrl } = getJoinUrls();
    modalQrContent.innerHTML = `
      <div class="card qr-join-panel">
        <h3 style="margin:0;">📱 Kid Player Phone</h3>
        <div class="qr-box">${renderQrSvg(playUrl, 180)}</div>
        <div class="join-url-pill">${escapeHtml(playUrl)}</div>
      </div>
      <div class="card qr-join-panel">
        <h3 style="margin:0;">🎛️ Parent / Host Remote</h3>
        <div class="qr-box">${renderQrSvg(hostUrl, 180)}</div>
        <div class="join-url-pill">${escapeHtml(hostUrl)}</div>
      </div>
    `;
    qrModal.showModal();
  }

  function render() {
    updateNavHighlight();
    updateNetworkBadge();
    if (!appState.server) {
      rootEl.innerHTML = `<div class="card" style="text-align:center;padding:40px;">🐝 Connecting to Spelling Bee Buzzer...</div>`;
      return;
    }
    if (appState.view === 'play') {
      rootEl.innerHTML = renderPlayView(appState.server);
    } else if (appState.view === 'host') {
      rootEl.innerHTML = renderHostView(appState.server);
    } else {
      rootEl.innerHTML = renderBoardView(appState.server);
    }
  }

  /* ==========================================================================
   * INPUT & INTERACTION HANDLERS
   * ========================================================================== */
  function handleTypeLetter(letter) {
    const s = appState.server;
    if (!s || s.phase !== 'BUZZED_IN' || s.buzzedPlayerId !== appState.player.id) return;
    const maxLen = Math.max((s.activeQuestion?.wordLength || 12) + 4, 18);
    if (appState.typedWord.length >= maxLen) return;
    appState.typedWord += letter.toUpperCase();
    sendLiveDraft(appState.typedWord);
    render();
  }

  function handleBackspace() {
    if (!appState.typedWord) return;
    appState.typedWord = appState.typedWord.slice(0, -1);
    sendLiveDraft(appState.typedWord);
    render();
  }

  function handleClear() {
    appState.typedWord = '';
    sendLiveDraft('');
    render();
  }

  async function handleSubmitSpelling() {
    if (appState.submitting) return;
    const word = appState.typedWord.trim();
    if (!word) {
      showToast('Tap some letters first!');
      return;
    }
    appState.submitting = true;
    render();
    try {
      await apiPost('/api/answer', { playerId: appState.player.id, answer: word });
    } catch (err) {
      showToast(err.message || 'Could not submit answer');
      appState.submitting = false;
      render();
    }
  }

  // Event delegation for clicks
  rootEl.addEventListener('click', async evt => {
    if (window.SoundEngine && typeof window.SoundEngine.unlock === 'function') {
      window.SoundEngine.unlock();
    }

    const keyBtn = evt.target.closest('.kb-key');
    if (keyBtn && keyBtn.dataset.key) {
      handleTypeLetter(keyBtn.dataset.key);
      return;
    }

    const btn = evt.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;

    try {
      if (action === 'set-grade') {
        await apiPost('/api/settings', { gradeMode: btn.dataset.grade });
      } else if (action === 'set-target') {
        await apiPost('/api/settings', { targetScore: Number(btn.dataset.target) });
      } else if (action === 'toggle-blanks') {
        await apiPost('/api/settings', { showLetterBlanks: !appState.server.showLetterBlanks });
      } else if (action === 'toggle-clue') {
        await apiPost('/api/settings', { showClue: !appState.server.showClue });
      } else if (action === 'toggle-reveal') {
        await apiPost('/api/host/reveal', {});
      } else if (action === 'toggle-bonjour') {
        appState.useBonjourUrl = !appState.useBonjourUrl;
        render();
      } else if (action === 'start-game') {
        await apiPost('/api/game/start', { resetScores: btn.dataset.reset === '1' });
      } else if (action === 'next-word') {
        await apiPost('/api/game/next', {});
      } else if (action === 'go-lobby') {
        await apiPost('/api/game/lobby', {});
      } else if (action === 'remove-player') {
        await apiPost('/api/player/remove', { playerId: btn.dataset.id });
      } else if (action === 'score-delta') {
        await apiPost('/api/player/update', { playerId: btn.dataset.id, scoreDelta: Number(btn.dataset.delta) });
      } else if (action === 'host-judge') {
        await apiPost('/api/host/judge', { correct: btn.dataset.correct === '1' });
      } else if (action === 'say-word') {
        speakWord(appState.server?.activeQuestion?.word);
      } else if (action === 'pick-avatar') {
        appState.player.avatar = btn.dataset.avatar;
        savePlayer(appState.player);
        render();
      } else if (action === 'pick-sound') {
        appState.player.sound = btn.dataset.sound;
        savePlayer(appState.player);
        if (window.SoundEngine) window.SoundEngine.playBuzzer(btn.dataset.sound);
        render();
      } else if (action === 'edit-profile') {
        appState.editingProfile = true;
        render();
      } else if (action === 'buzz-in') {
        await apiPost('/api/buzz', { playerId: appState.player.id });
      } else if (action === 'kb-back') {
        handleBackspace();
      } else if (action === 'kb-clear') {
        handleClear();
      } else if (action === 'kb-submit') {
        await handleSubmitSpelling();
      }
    } catch (err) {
      showToast(err.message || 'Action failed');
    }
  });

  // Join form submit
  rootEl.addEventListener('submit', async evt => {
    if (evt.target && evt.target.id === 'join-form') {
      evt.preventDefault();
      const nameInput = document.getElementById('player-name-input');
      const name = (nameInput?.value || '').trim();
      if (!name) {
        showToast('Please enter your name!');
        return;
      }
      appState.player.name = name;
      appState.player.joined = true;
      appState.editingProfile = false;
      savePlayer(appState.player);
      try {
        await apiPost('/api/join', {
          playerId: appState.player.id,
          name: appState.player.name,
          avatar: appState.player.avatar,
          sound: appState.player.sound
        });
        showToast(`Welcome, ${name}!`);
      } catch (err) {
        showToast(err.message || 'Could not join');
      }
    }
  });

  // Physical keyboard support for desktop/tablet players when buzzed in
  window.addEventListener('keydown', evt => {
    if (appState.view !== 'play') return;
    if (evt.target && (evt.target.tagName === 'INPUT' || evt.target.tagName === 'TEXTAREA')) return;
    const s = appState.server;
    if (!s) return;

    if (s.phase === 'QUESTION_OPEN' && evt.code === 'Space') {
      evt.preventDefault();
      if (!(s.lockedPlayerIds || []).includes(appState.player.id) && appState.player.joined) {
        apiPost('/api/buzz', { playerId: appState.player.id }).catch(() => {});
      }
      return;
    }

    if (s.phase === 'BUZZED_IN' && s.buzzedPlayerId === appState.player.id) {
      if (/^[a-zA-Z]$/.test(evt.key) && !evt.metaKey && !evt.ctrlKey && !evt.altKey) {
        evt.preventDefault();
        handleTypeLetter(evt.key);
      } else if (evt.key === 'Backspace') {
        evt.preventDefault();
        handleBackspace();
      } else if (evt.key === 'Enter') {
        evt.preventDefault();
        handleSubmitSpelling();
      }
    }
  });

  // Topbar controls
  document.querySelectorAll('.nav-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      const targetView = btn.dataset.view;
      appState.view = targetView;
      window.history.replaceState({}, '', `/${targetView}`);
      document.getElementById('topbar-menu-wrap')?.classList.remove('open');
      render();
    });
  });

  const menuBtn = document.getElementById('btn-topbar-menu');
  const menuWrap = document.getElementById('topbar-menu-wrap');
  if (menuBtn && menuWrap) {
    menuBtn.addEventListener('click', evt => {
      evt.stopPropagation();
      const open = menuWrap.classList.toggle('open');
      menuBtn.setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', () => {
      menuWrap.classList.remove('open');
      menuBtn.setAttribute('aria-expanded', 'false');
    });
  }

  document.getElementById('btn-lobby')?.addEventListener('click', () => {
    apiPost('/api/game/lobby', {}).catch(() => {});
  });

  document.getElementById('btn-show-qr')?.addEventListener('click', openQrModal);
  document.getElementById('btn-close-qr')?.addEventListener('click', () => qrModal.close());
  qrModal?.addEventListener('click', evt => {
    if (evt.target === qrModal) qrModal.close();
  });

  const muteBtn = document.getElementById('btn-mute');
  if (muteBtn) {
    muteBtn.addEventListener('click', () => {
      if (!window.SoundEngine) return;
      const muted = window.SoundEngine.toggleMute();
      muteBtn.textContent = muted ? '🔇 Muted' : '🔊 Sound';
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      syncStateFromServer();
    }
  });

  // Boot
  render();
  connectEvents();
  syncStateFromServer();
})();
