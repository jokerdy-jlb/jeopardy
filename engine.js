// Game rules and room state. Shared by the exe server (server.js) and the peer-to-peer web version.
// A connection is { local: bool, send(obj), close() }; only local connections may host.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./minigames'));
  else root.createJeopardyEngine = factory(root.createJeopardyMinigames);
})(this, function (createMinigames) {
'use strict';
return function createEngine(opts = {}) {

/* ---------- helpers ---------- */
const rooms = new Map();
const rid = () => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('');
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const str = (x, n) => String(x == null ? '' : x).slice(0, n);

function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let c;
  do { c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (rooms.has(c));
  return c;
}

const BOARD_NAMES = ['Jeopardy!', 'Double Jeopardy!', 'Triple Jeopardy!'];

function cleanCats(list, where) {
  let cats = (Array.isArray(list) ? list : []).slice(0, 6).map(c => ({
    name: str(c.name, 40),
    clues: (Array.isArray(c.clues) ? c.clues : []).slice(0, 5).map(q => ({
      v: clamp(Math.round(+q.v || 0), 0, 100000),
      q: str(q.q, 600), a: str(q.a, 300),
      img: /^https?:\/\//i.test(q.img || '') ? str(q.img, 500) : '',
      dd: !!q.dd,
    })),
  }));
  const rows = Math.min(...cats.map(c => c.clues.length));
  if (!cats.length || !rows) throw new Error(where + ' needs at least one category and one clue');
  return cats.map(c => ({ ...c, clues: c.clues.slice(0, rows) }));
}

// Older saves: one board with a separate "final", or boards that each had an "after"
function toStages(b) {
  if (!b) return [];
  if (Array.isArray(b.stages)) return b.stages;
  const rounds = Array.isArray(b.rounds) ? b.rounds : Array.isArray(b.cats) ? [{ cats: b.cats, after: { ...b.final, type: 'final' } }] : [];
  return rounds.flatMap(r => [{ ...r, type: 'board' }, ...(r.after && r.after.type === 'final' ? [r.after] : [])]);
}

// A game is a list of stages played in order: any mix of boards and minigames.
function cleanBoard(b) {
  let boards = 0;
  const stages = toStages(b).map(s => {
    if (s && MINIGAMES[s.type]) return MINIGAMES[s.type].clean(s);
    const n = boards++;
    return { type: 'board', name: str(s && s.name, 40) || BOARD_NAMES[n] || 'Round ' + (n + 1), cats: cleanCats(s && s.cats, 'Board ' + (n + 1)) };
  }).filter(Boolean);
  if (!stages.length) throw new Error('This game has nothing to play yet');
  return { title: str(b.title, 60) || 'Jeopardy!', stages };
}

const DEFAULT_SETTINGS = { buzzSecs: 10, answerSecs: 8, autoOpen: false, hideClue: false, theme: '#1c2fc4', songOnPlayers: false };
// Times are in seconds; 0 means no limit. Anything missing or blank keeps its current value.
function cleanSettings(s, prev) {
  s = s || {};
  const secs = (v, old) => {
    if (v === undefined || v === null || String(v).trim() === '' || !Number.isFinite(+v)) return old;
    const n = Math.round(+v);
    return n <= 0 ? 0 : clamp(n, 2, 120);
  };
  const flag = (v, old) => (v === undefined ? old : v === true);
  return {
    buzzSecs: secs(s.buzzSecs, prev.buzzSecs), answerSecs: secs(s.answerSecs, prev.answerSecs),
    autoOpen: flag(s.autoOpen, !!prev.autoOpen), hideClue: flag(s.hideClue, !!prev.hideClue),
    songOnPlayers: flag(s.songOnPlayers, !!prev.songOnPlayers),
    theme: /^#[0-9a-f]{6}$/i.test(s.theme) ? s.theme.toLowerCase() : prev.theme || DEFAULT_SETTINGS.theme,
  };
}

/* ---------- state views ---------- */
const stageOf = r => r.board.stages[r.stage];
const boardOf = r => (stageOf(r).type === 'board' ? stageOf(r) : { cats: [] });
const stageInfo = s => ({ type: s.type, name: s.type === 'board' ? s.name : MINIGAMES[s.type].name });
const maxClue = r => Math.max(0, ...boardOf(r).cats.flatMap(c => c.clues.map(q => q.v)));
const ddMax = (r, pid) => Math.max(5, (r.players.get(pid) || { score: 0 }).score, maxClue(r));
const finalMax = (r, pid) => Math.max(0, (r.players.get(pid) || { score: 0 }).score);

function view(room, role, pid) {
  const host = role === 'host';
  const stages = room.board.stages, board = boardOf(room), next = stages[room.stage + 1];
  const v = {
    now: Date.now(), code: room.code, title: room.board.title, phase: room.phase, role, you: pid || null,
    hostOnline: [...room.conns].some(c => c.role === 'host'),
    settings: room.settings,
    stage: {
      ...stageInfo(stageOf(room)), index: room.stage, count: stages.length,
      boards: stages.filter(x => x.type === 'board').length, next: next ? stageInfo(next) : null,
    },
    cats: board.cats.map(c => ({ name: c.name, vals: c.clues.map(q => q.v) })),
    used: [...room.used],
    control: room.control,
    players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, score: p.score, connected: !!p.conn })),
    cur: null, final: null,
  };
  if (opts.extendView) opts.extendView(v, host);
  const mini = MINIGAMES[stageOf(room).type];
  if (room.mini && mini && mini.view) mini.view(room, v, role, pid);
  if (host) v.ddKeys = board.cats.flatMap((c, ci) => c.clues.map((q, ri) => (q.dd ? ci + ',' + ri : null))).filter(Boolean);
  const cur = room.cur;
  if (cur) {
    const buzzHidden = !!room.settings.hideClue && cur.state === 'buzzed' && !cur.dd;
    const hide = !host && (cur.state === 'wager' || buzzHidden);
    v.cur = {
      c: cur.c, r: cur.r, v: cur.v, dd: cur.dd, state: cur.state, buzzer: cur.buzzer, tried: cur.tried,
      deadline: cur.deadline, total: cur.total, hidden: buzzHidden, wager: cur.wager, result: cur.result, lastWrong: cur.lastWrong,
      q: hide ? '' : cur.q, img: hide ? '' : cur.img,
      a: host || cur.state === 'answer' ? cur.a : undefined,
      maxWager: cur.dd ? ddMax(room, room.control) : 0,
    };
  }
  const f = room.final;
  if (f) {
    const showQ = room.phase !== 'final_wager';
    const revealPhase = room.phase === 'final_reveal' || room.phase === 'over';
    v.final = {
      cat: stageOf(room).cat,
      q: showQ ? stageOf(room).q : '',
      a: host || revealPhase ? stageOf(room).a : undefined,
      wagered: Object.keys(f.wagers), answered: Object.keys(f.answers),
      revealed: f.revealed,
      myMax: pid ? finalMax(room, pid) : 0,
      myWager: pid && f.wagers[pid] != null ? f.wagers[pid] : null,
      myAnswer: pid ? f.answers[pid] || '' : '',
    };
    if (host) { v.final.wagers = f.wagers; v.final.answers = f.answers; }
  }
  return v;
}

function push(room) {
  room.lastActive = Date.now();
  for (const c of room.conns) c.send({ t: 'state', s: view(room, c.role, c.pid) });
  if (opts.onChange) opts.onChange(room);
}

/* ---------- game logic ---------- */
function reveal(room, result) {
  const cur = room.cur;
  clearTimeout(room.timer);
  cur.state = 'answer'; cur.result = result; cur.deadline = 0;
  room.used.add(cur.c + ',' + cur.r);
}

// With a limit of 0 there is no deadline: the host decides when time is up
function startClock(cur, secs) {
  cur.total = secs * 1000;
  cur.deadline = secs ? Date.now() + cur.total : 0;
}

function openBuzz(room) {
  const cur = room.cur;
  clearTimeout(room.timer);
  cur.state = 'open'; cur.buzzer = null;
  startClock(cur, room.settings.buzzSecs);
  if (!cur.deadline) return;
  room.timer = setTimeout(() => {
    if (room.cur && room.cur.state === 'open') { reveal(room, 'none'); push(room); }
  }, cur.total + 50);
}

function doBuzz(room, pid) {
  const cur = room.cur;
  if (!cur || cur.state !== 'open' || cur.tried.includes(pid) || !room.players.has(pid)) return;
  clearTimeout(room.timer);
  cur.state = 'buzzed'; cur.buzzer = pid;
  startClock(cur, room.settings.answerSecs);
}

/* ---------- moving through the game ---------- */
// Every kind of minigame. A new one goes here: start() sets room.phase,
// and it calls nextStage() when it is over.
const MINIGAMES = {
  ...createMinigames({ clamp, str, push, nextStage }),
  final: {
    name: 'Final Jeopardy',
    clean: s => (str(s.q, 600).trim() ? { type: 'final', cat: str(s.cat, 40), q: str(s.q, 600), a: str(s.a, 300) } : null),
    start(room) {
      room.phase = 'final_wager';
      room.final = { wagers: {}, answers: {}, revealed: {} };
      for (const p of room.players.values()) if (p.score <= 0) room.final.wagers[p.id] = 0;
    },
  },
};
function enterStage(room) {
  clearTimeout(room.timer);
  room.cur = null; room.final = null; room.mini = null; room.used.clear();
  const stage = stageOf(room);
  if (stage.type === 'board') room.phase = 'board'; else MINIGAMES[stage.type].start(room);
}
function nextStage(room) {
  if (room.stage + 1 >= room.board.stages.length) { room.cur = null; room.final = null; room.mini = null; room.phase = 'over'; return; }
  room.stage++;
  enterStage(room);
  // As on the show, whoever is furthest behind picks first on a new board
  const ps = [...room.players.values()].filter(p => p.conn);
  if (room.phase === 'board' && ps.length) room.control = ps.reduce((low, p) => (p.score < low.score ? p : low)).id;
}

function hostMsg(room, m) {
  const cur = room.cur;
  if (opts.onHostMessage && opts.onHostMessage(m)) return;
  if (room.mini && m.t.startsWith(room.phase + ':')) { MINIGAMES[room.phase].host(room, m); return push(room); }
  switch (m.t) {
    case 'start':
      if (room.phase !== 'lobby') return;
      enterStage(room);
      if (!room.control) { const ps = [...room.players.values()]; if (ps.length) room.control = ps[Math.floor(Math.random() * ps.length)].id; }
      break;
    case 'pick': {
      if (room.phase !== 'board') return;
      const c = +m.c, r = +m.r, cat = boardOf(room).cats[c], q = cat && cat.clues[r];
      if (!q || room.used.has(c + ',' + r)) return;
      room.cur = { c, r, v: q.v, q: q.q, a: q.a, img: q.img, dd: q.dd, state: q.dd ? 'wager' : 'reading', buzzer: null, tried: [], deadline: 0, wager: 0, result: null, lastWrong: null };
      if (q.dd && !room.control) { const ps = [...room.players.values()]; if (ps.length) room.control = ps[0].id; }
      room.phase = 'clue';
      if (room.settings.autoOpen && !q.dd) openBuzz(room);
      break;
    }
    case 'open': if (cur && cur.state === 'reading' && !cur.dd) openBuzz(room); break;
    case 'lock': if (cur && cur.state === 'open') { clearTimeout(room.timer); cur.state = 'reading'; cur.deadline = 0; } break;
    case 'buzzFor': if (cur && cur.state === 'open') doBuzz(room, m.pid); break;
    case 'wager': {
      if (!cur || cur.state !== 'wager') return;
      const p = room.players.get(room.control);
      cur.wager = clamp(Math.round(+m.amount || 0), 5, ddMax(room, room.control));
      cur.state = 'buzzed'; cur.buzzer = p ? p.id : null;
      startClock(cur, room.settings.answerSecs);
      break;
    }
    case 'judge': {
      if (!cur || cur.state !== 'buzzed') return;
      const p = room.players.get(cur.buzzer);
      const amt = cur.dd ? cur.wager : cur.v;
      if (m.correct) {
        if (p) { p.score += amt; room.control = p.id; }
        reveal(room, 'correct');
      } else {
        if (p) p.score -= amt;
        cur.lastWrong = cur.buzzer;
        if (cur.buzzer) cur.tried.push(cur.buzzer);
        const left = [...room.players.values()].filter(x => x.conn && !cur.tried.includes(x.id));
        if (!cur.dd && left.length) openBuzz(room); else reveal(room, cur.dd ? 'wrong' : 'none');
      }
      break;
    }
    case 'reveal': if (cur && cur.state !== 'answer') reveal(room, 'none'); break;
    case 'next': if (cur && cur.state === 'answer') { room.cur = null; room.phase = 'board'; } break;
    case 'adjust': { const p = room.players.get(m.pid); if (p) p.score += clamp(Math.round(+m.delta || 0), -100000, 100000); break; }
    case 'setControl': if (room.players.has(m.pid)) room.control = m.pid; break;
    case 'kick': {
      const p = room.players.get(m.pid);
      if (p) { if (p.conn) { p.conn.send({ t: 'kicked' }); p.conn.close(); } room.players.delete(m.pid); if (room.control === m.pid) room.control = null;
        if (room.mini && MINIGAMES[room.phase].kicked) MINIGAMES[room.phase].kicked(room, m.pid); }
      break;
    }
    case 'settings':
      room.settings = cleanSettings(m, room.settings);
      break;
    case 'advance':
      if (room.phase !== 'board') return;
      nextStage(room);
      break;
    case 'finalClue':
      if (room.phase !== 'final_wager') return;
      for (const p of room.players.values()) if (room.final.wagers[p.id] == null) room.final.wagers[p.id] = 0;
      room.phase = 'final_clue';
      break;
    case 'finalReveal': if (room.phase === 'final_clue') room.phase = 'final_reveal'; break;
    case 'finalShow': {
      if (room.phase !== 'final_reveal' || !room.players.has(m.pid)) return;
      const f = room.final;
      f.revealed[m.pid] = f.revealed[m.pid] || { wager: f.wagers[m.pid] || 0, answer: f.answers[m.pid] || '', correct: null };
      break;
    }
    case 'finalJudge': {
      const f = room.final, rv = f && f.revealed[m.pid], p = room.players.get(m.pid);
      if (!rv || rv.correct !== null || !p) return;
      rv.correct = !!m.correct;
      p.score += m.correct ? rv.wager : -rv.wager;
      break;
    }
    case 'end': if (room.phase.startsWith('final')) nextStage(room); break;
    case 'restart': {
      clearTimeout(room.timer);
      room.used.clear(); room.cur = null; room.final = null; room.mini = null; room.phase = 'lobby'; room.stage = 0;
      for (const p of room.players.values()) p.score = 0;
      break;
    }
    default: return;
  }
  push(room);
}

function playerMsg(room, conn, m) {
  const pid = conn.pid, cur = room.cur;
  if (room.mini) { MINIGAMES[room.phase].player(room, pid, m); return push(room); }
  switch (m.t) {
    case 'buzz': doBuzz(room, pid); break;
    case 'wager': {
      const amt = Math.round(+m.amount);
      if (!Number.isFinite(amt)) return;
      if (cur && cur.state === 'wager' && room.phase === 'clue' && pid === room.control) {
        cur.wager = clamp(amt, 5, ddMax(room, pid));
        cur.state = 'buzzed'; cur.buzzer = pid;
        startClock(cur, room.settings.answerSecs);
      } else if (room.phase === 'final_wager' && room.final.wagers[pid] == null) {
        room.final.wagers[pid] = clamp(amt, 0, finalMax(room, pid));
      } else return;
      break;
    }
    case 'answer':
      if (room.phase !== 'final_clue') return;
      room.final.answers[pid] = str(m.text, 200);
      break;
    default: return;
  }
  push(room);
}

/* ---------- connections ---------- */
function onMessage(conn, m) {
  if (!m || typeof m.t !== 'string') return;
  if (!conn.room) {
    // Handshake messages
    if (m.t.startsWith('host:') && !conn.local) {
      return conn.send({ t: 'err', m: 'Games can only be hosted on the computer running Jeopardy.', fatal: true });
    }
    if (m.t === 'host:create') {
      let board;
      try { board = cleanBoard(m.board); } catch (e) { return conn.send({ t: 'err', m: e.message }); }
      const room = {
        code: newCode(), hostToken: rid(), board, settings: cleanSettings(m.settings, DEFAULT_SETTINGS),
        players: new Map(), used: new Set(), stage: 0, phase: 'lobby', control: null, cur: null, final: null, mini: null,
        conns: new Set(), timer: null, lastActive: Date.now(),
      };
      rooms.set(room.code, room);
      attach(room, conn, 'host');
      conn.send({ t: 'hello', role: 'host', code: room.code, token: room.hostToken });
      return push(room);
    }
    const room = rooms.get(String(m.code || '').toUpperCase().trim());
    if (!room) return conn.send({ t: 'err', m: 'Game not found. Check the code.', fatal: true });
    if (m.t === 'host:resume') {
      if (m.token !== room.hostToken) return conn.send({ t: 'err', m: 'Not your game.', fatal: true });
      attach(room, conn, 'host');
      conn.send({ t: 'hello', role: 'host', code: room.code, token: room.hostToken });
      return push(room);
    }
    if (m.t === 'display') {
      attach(room, conn, 'display');
      conn.send({ t: 'hello', role: 'display', code: room.code });
      return push(room);
    }
    if (m.t === 'join') {
      let p = [...room.players.values()].find(x => x.token && x.token === m.token);
      if (p) {
        if (p.conn && p.conn !== conn) { p.conn.pid = null; p.conn.close(); room.conns.delete(p.conn); }
      } else {
        const name = str(m.name, 20).trim();
        if (!name) return conn.send({ t: 'err', m: 'Enter a name.' });
        if ([...room.players.values()].some(x => x.name.toLowerCase() === name.toLowerCase())) return conn.send({ t: 'err', m: 'That name is taken.' });
        if (room.players.size >= 30) return conn.send({ t: 'err', m: 'Game is full.' });
        p = { id: rid().slice(0, 6), name, token: rid(), score: 0, conn: null };
        room.players.set(p.id, p);
        if (!room.control && room.phase !== 'lobby') room.control = p.id;
      }
      p.conn = conn;
      attach(room, conn, 'player', p.id);
      conn.send({ t: 'hello', role: 'player', code: room.code, pid: p.id, token: p.token });
      return push(room);
    }
    return;
  }

  const room = conn.room;
  if (conn.role === 'host') hostMsg(room, m);
  else if (conn.role === 'player') playerMsg(room, conn, m);
}

function attach(room, conn, role, pid) {
  conn.room = room; conn.role = role; conn.pid = pid || null;
  room.conns.add(conn);
}

function onClose(conn) {
  const room = conn.room;
  if (!room) return;
  room.conns.delete(conn);
  if (conn.role === 'player' && conn.pid) {
    const p = room.players.get(conn.pid);
    if (p && p.conn === conn) p.conn = null;
  }
  push(room);
}

function sweep() {
  const now = Date.now();
  for (const [code, r] of rooms) if (now - r.lastActive > 12 * 3600e3 && !r.conns.size) rooms.delete(code);
}

/* ---------- save / restore, so a host page can be refreshed mid-game ---------- */
function snapshot(code) {
  const r = rooms.get(code);
  if (!r) return null;
  const { conns, timer, players, used, ...rest } = r;
  return { ...rest, used: [...used], players: [...players.values()].map(({ conn, ...p }) => p) };
}
function restore(data) {
  if (!data || !data.code || rooms.has(data.code)) return;
  const room = { ...data, used: new Set(data.used), players: new Map(data.players.map(p => [p.id, { ...p, conn: null }])), conns: new Set(), timer: null };
  if (!room.board.stages) { // saved by an older version
    room.board = cleanBoard(room.board);
    room.stage = String(room.phase).startsWith('final') ? Math.min(1, room.board.stages.length - 1) : 0;
  }
  room.stage = room.stage || 0;
  rooms.set(room.code, room);
  if (room.mini && MINIGAMES[room.phase].restore) MINIGAMES[room.phase].restore(room);
  const cur = room.cur;
  if (cur && cur.state === 'open' && cur.deadline) {
    room.timer = setTimeout(() => { if (room.cur && room.cur.state === 'open') { reveal(room, 'none'); push(room); } }, Math.max(0, cur.deadline - Date.now()) + 50);
  }
}
// Move a room to another code (used when a code is already taken on the signaling service)
function recode(code) {
  const r = rooms.get(code);
  if (!r) return code;
  rooms.delete(code);
  r.code = newCode();
  rooms.set(r.code, r);
  push(r);
  return r.code;
}

return {
  message: onMessage,
  close: onClose,
  pushAll: () => { for (const r of rooms.values()) push(r); },
  sweep, snapshot, restore, recode,
};

};
});
