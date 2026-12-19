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
// A whole number from a saved game; blank or nonsense gives the fallback
const whole = (v, lo, hi, fallback) => (v !== null && v !== undefined && String(v).trim() !== '' && Number.isFinite(+v) ? clamp(Math.round(+v), lo, hi) : fallback);

function newCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let c;
  do { c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join(''); } while (rooms.has(c));
  return c;
}

const FONTS = ['classic', 'clean', 'rounded', 'serif', 'typewriter', 'comic', 'custom'];
const SOUNDS = ['buzz', 'correct', 'wrong', 'win'];

// A web link, or an uploaded file of one of these kinds that isn't too big
function asset(value, kinds, max) {
  const s = String(value || '');
  if (/^https?:\/\//i.test(s)) return s.slice(0, 500);
  const head = /^data:([a-z]+)\/[\w.+-]+;base64,/.exec(s);
  return head && kinds.includes(head[1]) && s.length <= max && /^[A-Za-z0-9+/=]*$/.test(s.slice(head[0].length)) ? s : '';
}
const cleanMedia = m => {
  const src = m ? asset(m.src, ['audio', 'video'], 7500000) : '';
  return src ? { type: m.type === 'video' ? 'video' : 'audio', src } : null;
};
function cleanRules(r) {
  r = r || {};
  const teams = [...new Set((Array.isArray(r.teams) ? r.teams : []).map(t => str(t, 20).trim()).filter(Boolean))].slice(0, 8);
  return { startScore: whole(r.startScore, 0, 1000000, 0), negative: r.negative !== false, playersPick: !!r.playersPick, teams: teams.length > 1 ? teams : [] };
}
function cleanLook(l) {
  l = l || {};
  const sounds = {};
  for (const k of SOUNDS) sounds[k] = asset(l.sounds && l.sounds[k], ['audio'], 1500000);
  return { bg: asset(l.bg, ['image'], 900000), font: FONTS.includes(l.font) ? l.font : 'classic', fontFile: asset(l.fontFile, ['font'], 2000000), sounds };
}

function cleanCats(list, where) {
  let cats = (Array.isArray(list) ? list : []).slice(0, 6).map(c => ({
    name: str(c.name, 40),
    clues: (Array.isArray(c.clues) ? c.clues : []).slice(0, 5).map(q => ({
      v: clamp(Math.round(+q.v || 0), 0, 100000),
      q: str(q.q, 600), a: str(q.a, 300),
      img: asset(q.img, ['image'], 600000), media: cleanMedia(q.media),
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
    return {
      type: 'board', name: str(s && s.name, 40) || 'Round ' + (n + 1), cats: cleanCats(s && s.cats, 'Board ' + (n + 1)),
      penalty: whole(s.penalty, 0, 200, 100), ddMin: whole(s.ddMin, 0, 100000, 5), ddFloor: whole(s.ddFloor, 0, 1000000, null), // null: top clue value
    };
  }).filter(Boolean);
  if (!stages.length) throw new Error('This game has nothing to play yet');
  return { title: str(b.title, 60) || 'My Game', stages, rules: cleanRules(b.rules), look: cleanLook(b.look) };
}

const DEFAULT_SETTINGS = { buzzSecs: 10, answerSecs: 8, autoOpen: false, hideClue: false, theme: '#1c2fc4', songOnPlayers: false, lastCallSecs: 5 };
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
    lastCallSecs: whole(s.lastCallSecs, 1, 120, prev.lastCallSecs || 5),
    theme: /^#[0-9a-f]{6}$/i.test(s.theme) ? s.theme.toLowerCase() : prev.theme || DEFAULT_SETTINGS.theme,
  };
}

/* ---------- scores, teams, media ---------- */
const rulesOf = r => r.board.rules || {};
const teamMode = r => (rulesOf(r).teams || []).length > 1;
// Every score change in play goes through here. Returns what was really applied.
function addScore(room, p, amount) {
  if (!p) return 0;
  const before = p.score;
  p.score += amount;
  if (rulesOf(room).negative === false) p.score = Math.max(Math.min(before, 0), p.score);
  return p.score - before;
}
// What each player did, for the awards at the end
const statOf = (room, pid) => ((room.stats = room.stats || {})[pid] = room.stats[pid] || { right: 0, wrong: 0, streak: 0, best: 0, fast: null, bet: 0 });
function tally(room, pid, right, wager) {
  if (!room.players.has(pid)) return;
  const st = statOf(room, pid);
  if (right) { st.right++; st.streak++; st.best = Math.max(st.best, st.streak); } else { st.wrong++; st.streak = 0; }
  if (wager) st.bet = Math.max(st.bet, wager);
}
// Who gets which award. Players who tie share it; nothing is awarded in a game with a single player.
function awardsOf(room) {
  if (room.players.size < 2) return [];
  const rows = [...room.players.keys()].map(id => ({ id, ...statOf(room, id) }));
  const out = [];
  const give = (id, n, list) => { if (list.length) out.push({ id, n, pids: list.map(r => r.id) }); };
  const best = (id, floor, score, pool) => {
    const ok = (pool || rows).filter(r => score(r) >= floor);
    const top = Math.max(...ok.map(score));
    give(id, top, ok.filter(r => score(r) === top));
  };
  const quick = rows.filter(r => r.fast !== null);
  if (quick.length) { const t = Math.min(...quick.map(r => r.fast)); give('fast', t, quick.filter(r => r.fast === t)); }
  const right = rows.filter(r => r.right >= 1), most = Math.max(0, ...right.map(r => r.right));
  const sharp = right.filter(r => r.right === most), fewest = Math.min(...sharp.map(r => r.wrong));
  give('right', most, sharp.filter(r => r.wrong === fewest));
  best('streak', 3, r => r.best);
  best('bet', 1, r => r.bet);
  return out;
}
// A team counts as connected while any of its people are
function refreshTeams(room) {
  for (const t of room.players.values()) {
    const here = [...room.members.values()].find(x => x.team === t.id && x.conn);
    t.conn = here ? here.conn : null;
  }
}
const buzzerOf = r => (r.mini ? r.mini.buzzer : r.cur && r.cur.buzzer);
// Sound or video attached to a clue: playing flag plus how far it has got
function playMedia(cur) { if (cur && cur.media && !cur.media.playing) { cur.media.playing = true; cur.media.since = Date.now(); } }
function pauseMedia(cur) {
  const m = cur && cur.media;
  if (m && m.playing) { m.playedMs += Date.now() - m.since; m.playing = false; }
}
// Files uploaded into the game are sent once and then referred to by key
const ref = (key, src) => (!src ? null : src.startsWith('data:') ? { key } : { url: src });
const clueKey = (r, part) => [r.code, 'c', r.stage, r.cur.c, r.cur.r, part].join('-');
function lookRefs(room) {
  const look = room.board.look || {}, key = name => room.code + '-look-' + name;
  return {
    bg: ref(key('bg'), look.bg), font: look.font || 'classic', fontFile: ref(key('font'), look.fontFile),
    sounds: Object.fromEntries(SOUNDS.map(n => [n, ref(key(n), look.sounds && look.sounds[n])])),
  };
}
// Keys of the files on screen right now
function onScreen(room) {
  const keys = new Set(), cur = room.cur;
  if (cur && cur.state !== 'wager') { keys.add(clueKey(room, 'img')); if (cur.media) keys.add(clueKey(room, 'media')); }
  const mini = room.mini && MINIGAMES[room.phase];
  if (mini && mini.assets) mini.assets(room).forEach(a => keys.add(a.key));
  return keys;
}

/* ---------- state views ---------- */
const stageOf = r => r.board.stages[r.stage];
const boardOf = r => (stageOf(r).type === 'board' ? stageOf(r) : { cats: [] });
const stageInfo = s => ({ type: s.type, name: s.type === 'board' ? s.name : MINIGAMES[s.type].label ? MINIGAMES[s.type].label(s) : MINIGAMES[s.type].name });
const maxClue = r => Math.max(0, ...boardOf(r).cats.flatMap(c => c.clues.map(q => q.v)));
const scoreOf = (r, pid) => (r.players.get(pid) || { score: 0 }).score;
const ddMin = r => boardOf(r).ddMin ?? 5;
const ddMax = (r, pid) => Math.max(ddMin(r), scoreOf(r, pid), boardOf(r).ddFloor ?? maxClue(r));
const finalMax = (r, pid) => Math.max(0, scoreOf(r, pid), stageOf(r).floor || 0);
const penaltyOf = (r, value) => Math.round((value * (boardOf(r).penalty ?? 100)) / 100);

function view(room, role, pid, conn) {
  const host = role === 'host';
  const stages = room.board.stages, board = boardOf(room), next = stages[room.stage + 1];
  const v = {
    now: Date.now(), code: room.code, title: room.board.title, phase: room.phase, role, you: pid || null,
    hostOnline: [...room.conns].some(c => c.role === 'host'), test: !!room.test,
    settings: room.settings,
    stage: {
      ...stageInfo(stageOf(room)), index: room.stage, count: stages.length,
      boards: stages.filter(x => x.type === 'board').length, next: next ? stageInfo(next) : null,
    },
    cats: board.cats.map(c => ({ name: c.name, vals: c.clues.map(q => q.v) })),
    used: [...room.used],
    control: room.control,
    players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, score: p.score, connected: !!p.conn, by: p.by })),
    cur: null, final: null, intro: room.phase === 'board' && room.intro !== null && room.intro !== undefined ? room.intro : null,
    rules: { playersPick: !!rulesOf(room).playersPick }, look: lookRefs(room),
  };
  if (teamMode(room)) {
    v.teams = true;
    v.members = [...room.members.values()].map(x => ({ id: x.id, name: x.name, team: x.team, connected: !!x.conn }));
    if (conn && conn.member) v.me = v.members.find(x => x.id === conn.member) || null;
  }
  if (opts.extendView) opts.extendView(v, host);
  if (conn) v.load = loaded(conn);
  if (host) {
    const who = c => (c.role === 'display' ? 'TV display' : (c.member ? room.members.get(c.member) : room.players.get(c.pid) || {}).name);
    v.loading = [...room.conns].filter(c => c.role !== 'host' && loaded(c) < 100).map(c => ({ name: who(c), pct: loaded(c) }));
  }
  const mini = MINIGAMES[stageOf(room).type];
  if (room.mini && mini && mini.view) mini.view(room, v, role, pid);
  if (room.phase === 'over') v.awards = awardsOf(room);
  if (host) { const u = undoStacks.get(room); v.undo = u && u.length ? u[u.length - 1].t : null; }
  if (host) v.ddKeys = board.cats.flatMap((c, ci) => c.clues.map((q, ri) => (q.dd ? ci + ',' + ri : null))).filter(Boolean);
  const cur = room.cur;
  if (cur) {
    const buzzHidden = !!room.settings.hideClue && cur.state === 'buzzed' && !cur.dd;
    const hide = !host && (cur.state === 'wager' || buzzHidden);
    v.cur = {
      c: cur.c, r: cur.r, v: cur.v, dd: cur.dd, state: cur.state, buzzer: cur.buzzer, tried: cur.tried,
      deadline: cur.deadline, total: cur.total, countdown: cur.state === 'open' && !!cur.countdown, hidden: buzzHidden, wager: cur.wager, result: cur.result, lastWrong: cur.lastWrong,
      q: hide ? '' : cur.q, img: hide ? null : ref(clueKey(room, 'img'), cur.img),
      media: hide || !cur.media ? null : { type: cur.media.type, ...ref(clueKey(room, 'media'), cur.media.src), playing: cur.media.playing, since: cur.media.since, playedMs: cur.media.playedMs },
      a: host || cur.state === 'answer' ? cur.a : undefined,
      maxWager: cur.dd ? ddMax(room, room.control) : 0,
      minWager: cur.dd ? ddMin(room) : 0,
      penalty: cur.dd ? cur.wager : penaltyOf(room, cur.v),
    };
  }
  const f = room.final;
  if (f) {
    const showQ = room.phase !== 'final_wager';
    v.final = {
      cat: stageOf(room).cat,
      q: showQ ? stageOf(room).q : '',
      a: host || f.showAnswer ? stageOf(room).a : undefined,
      shown: !!f.showAnswer,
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

/* ---------- pre-loading ----------
   Every uploaded file is sent to each device as soon as it connects, long before it is needed.
   Only a few pieces are in flight at once, so game messages are never stuck behind a big file. */
const PIECE = 16000, WINDOW = 16;
const manifests = new WeakMap(); // kept outside the room so it isn't saved with it
function manifest(room) {
  const known = manifests.get(room);
  if (known && known.code === room.code) return known.items;
  const items = [], seen = new Set();
  const add = (key, src, media) => {
    if (!src) return;
    if (src.startsWith('data:')) items.push({ key, data: src, media });
    else if (!media && !seen.has(src)) { seen.add(src); items.push({ key: src, url: src }); } // web pictures are fetched early too
  };
  const look = room.board.look || {}, lookKey = name => room.code + '-look-' + name;
  add(lookKey('bg'), look.bg); add(lookKey('font'), look.fontFile);
  for (const n of SOUNDS) if (look.sounds && (look.sounds[n] || '').startsWith('data:')) add(lookKey(n), look.sounds[n]);
  room.board.stages.forEach((s, si) => {
    if (s.type === 'board') {
      s.cats.forEach((cat, c) => cat.clues.forEach((q, r) => {
        add([room.code, 'c', si, c, r, 'img'].join('-'), q.img);
        if (q.media) add([room.code, 'c', si, c, r, 'media'].join('-'), q.media.src, true);
      }));
    } else if (MINIGAMES[s.type].files) MINIGAMES[s.type].files(room, s, si, add);
  });
  manifests.set(room, { code: room.code, items });
  return items;
}
// Queue whatever this device still needs; anything on screen right now jumps the line
function feed(room, c, urgent) {
  if (!c.has) c.has = new Set();
  if (!c.queue) { c.queue = []; c.inflight = 0; c.total = 0; c.sent = 0; }
  for (const item of manifest(room)) {
    // sound and video only go to phones when they are meant to play them; the TV never plays the songs
    if (c.has.has(item.key) || (item.media && c.role === 'player' && !room.settings.songOnPlayers) || (item.media === 'song' && c.role === 'display')) continue;
    c.has.add(item.key);
    c.queue.push({ item, at: 0 });
    if (item.data) c.total += item.data.length;
  }
  if (urgent.size) c.queue.sort((a, b) => urgent.has(b.item.key) - urgent.has(a.item.key));
  pump(c);
}
function pump(c) {
  while (c.queue.length && c.inflight < WINDOW) {
    const job = c.queue[0], { key, data, url } = job.item;
    if (url) { c.send({ t: 'preload', url }); c.queue.shift(); continue; }
    const n = Math.ceil(data.length / PIECE), piece = data.slice(job.at * PIECE, (job.at + 1) * PIECE);
    c.inflight++; c.sent += piece.length;
    const i = job.at++;
    if (job.at >= n) c.queue.shift();
    c.send({ t: 'img', key, i, n, data: piece });
  }
}
// How much of the game a device has, 0 to 100
const loaded = c => (!c.queue || (!c.queue.length && !c.inflight) || !c.total ? 100 : Math.min(99, Math.floor((c.sent / c.total) * 100)));
function sendState(room, c) { c.send({ t: 'state', s: view(room, c.role, c.pid, c) }); }
function acknowledged(c) {
  const room = c.room;
  if (!room || !c.queue) return;
  c.inflight = Math.max(0, c.inflight - 1);
  pump(c);
  // tell the host (and that device) about progress now and then, not for every piece
  const now = loaded(c), step = now === 100 ? 100 : Math.floor(now / 10);
  if (step === c.reported) return;
  c.reported = step;
  for (const other of room.conns) if (other === c || other.role === 'host') sendState(room, other);
}

function push(room) {
  if (rooms.get(room.code) !== room) return; // closed: a late timer has nothing to update
  room.lastActive = Date.now();
  const urgent = onScreen(room);
  // queue for everyone first, so the host's view already knows who is still loading
  for (const c of room.conns) feed(room, c, urgent);
  for (const c of room.conns) sendState(room, c);
  if (opts.onChange) opts.onChange(room);
  if (room.test) scheduleBots(room);
}

/* ---------- game logic ---------- */
function reveal(room, result) {
  const cur = room.cur;
  clearTimeout(room.timer);
  cur.state = 'answer'; cur.result = result; cur.deadline = 0;
  pauseMedia(cur);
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
  cur.state = 'open'; cur.buzzer = null; cur.countdown = false; cur.openedAt = Date.now();
  playMedia(cur);
  startClock(cur, room.settings.buzzSecs);
  if (cur.deadline) revealAtDeadline(room);
}

function revealAtDeadline(room) {
  clearTimeout(room.timer);
  room.timer = setTimeout(() => {
    if (room.cur && room.cur.state === 'open') { const step = stepOf(room, 'timeout'); reveal(room, 'none'); keep(room, step); push(room); }
  }, Math.max(0, room.cur.deadline - Date.now()) + 50);
}

function doBuzz(room, pid, forThem) {
  const cur = room.cur;
  if (!cur || cur.state !== 'open' || cur.tried.includes(pid) || !room.players.has(pid)) return;
  clearTimeout(room.timer);
  if (!forThem && cur.openedAt) { const st = statOf(room, pid), ms = Math.max(0, Date.now() - cur.openedAt); if (st.fast === null || ms < st.fast) st.fast = ms; }
  cur.state = 'buzzed'; cur.buzzer = pid;
  pauseMedia(cur);
  startClock(cur, room.settings.answerSecs);
}

function pickClue(room, c, r) {
  if (room.phase !== 'board') return;
  const cat = boardOf(room).cats[c], q = cat && cat.clues[r];
  if (!q || room.used.has(c + ',' + r)) return;
  room.intro = null;
  room.cur = { c, r, v: q.v, q: q.q, a: q.a, img: q.img, dd: q.dd, state: q.dd ? 'wager' : 'reading', buzzer: null, tried: [], deadline: 0, wager: 0, result: null, lastWrong: null,
    media: q.media ? { ...q.media, playing: false, playedMs: 0, since: 0 } : null };
  if (q.dd && !room.control) { const ps = [...room.players.values()]; if (ps.length) room.control = ps[0].id; }
  room.phase = 'clue';
  if (!q.dd) playMedia(room.cur);
  if (room.settings.autoOpen && !q.dd) openBuzz(room);
}
function placeWager(room, amount, pid) {
  const cur = room.cur;
  cur.wager = clamp(amount, ddMin(room), ddMax(room, room.control));
  cur.state = 'buzzed'; cur.buzzer = pid;
  playMedia(cur);
  startClock(cur, room.settings.answerSecs);
}

/* ---------- moving through the game ---------- */
// Every kind of minigame. A new one goes here: start() sets room.phase,
// and it calls nextStage() when it is over.
const MINIGAMES = {
  ...createMinigames({ clamp, str, push, nextStage, addScore, asset, step: room => { const s = stepOf(room, 'timeout'); return () => keep(room, s); } }),
  final: {
    name: 'Final Jeopardy',
    clean: s => (str(s.q, 600).trim() ? { type: 'final', cat: str(s.cat, 40), q: str(s.q, 600), a: str(s.a, 300), floor: whole(s.floor, 0, 1000000, 0) } : null),
    start(room) {
      room.phase = 'final_wager';
      room.final = { wagers: {}, answers: {}, revealed: {}, showAnswer: false };
      for (const p of room.players.values()) if (finalMax(room, p.id) === 0) room.final.wagers[p.id] = 0;
    },
  },
};
function enterStage(room) {
  clearTimeout(room.timer);
  room.cur = null; room.final = null; room.mini = null; room.used.clear();
  const stage = stageOf(room);
  room.intro = stage.type === 'board' ? -1 : null; // every new board starts covered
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

/* ---------- undo ----------
   Before every host action that changes the game, the game is remembered. Undo puts the last
   one back: scores, clues, minigame progress and the clock. The people in the room stay as they are. */
const undoStacks = new WeakMap(); // kept outside the room so it isn't saved with it
const UNDO_LIMIT = 40, NO_UNDO = /^(settings|kick|kickMember|moveMember|media:)/;
const gameState = room => ({
  phase: room.phase, stage: room.stage, control: room.control, intro: room.intro, used: [...room.used],
  cur: room.cur, final: room.final, mini: room.mini, stats: room.stats,
  scores: Object.fromEntries([...room.players.values()].map(p => [p.id, p.score])),
});
// A copy that shares the (possibly huge) uploaded files instead of duplicating them
function dup(v) {
  if (Array.isArray(v)) return v.map(dup);
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = dup(v[k]); return o; }
  return v;
}
const fingerprint = room => JSON.stringify(gameState(room), (k, v) => (typeof v === 'string' && v.length > 200 ? v.length + v.slice(0, 40) : v));
function undo(room) {
  const stack = undoStacks.get(room), s = stack && stack.pop();
  if (!s) return;
  const g = s.state, now = Date.now();
  clearTimeout(room.timer);
  Object.assign(room, { phase: g.phase, stage: g.stage, intro: g.intro, used: new Set(g.used), cur: g.cur, final: g.final, mini: g.mini, stats: g.stats });
  room.control = room.players.has(g.control) ? g.control : room.players.has(room.control) ? room.control : null;
  for (const [pid, score] of Object.entries(g.scores)) { const p = room.players.get(pid); if (p) p.score = score; }
  // a clock that ran out in the meantime starts over, so undoing doesn't instantly end the clue again
  for (const t of [room.cur, room.mini]) if (t && t.deadline && t.deadline < now && t.total) t.deadline = now + t.total;
  if (room.mini && MINIGAMES[room.phase].restore) MINIGAMES[room.phase].restore(room);
  if (room.cur && room.cur.state === 'open' && room.cur.deadline) revealAtDeadline(room);
  push(room);
}
const stepOf = (room, t) => ({ state: dup(gameState(room)), print: fingerprint(room), t });
function keep(room, step) { // something changed, so it can be taken back
  if (fingerprint(room) === step.print) return;
  const stack = undoStacks.get(room) || [];
  stack.push(step);
  if (stack.length > UNDO_LIMIT) stack.shift();
  undoStacks.set(room, stack);
}
function hostMsg(room, m) {
  if (m.t === 'undo') return undo(room);
  const step = NO_UNDO.test(m.t) ? null : stepOf(room, m.t);
  hostAct(room, m);
  if (step) keep(room, step);
  push(room);
}
function hostAct(room, m) {
  const cur = room.cur;
  if (opts.onHostMessage && opts.onHostMessage(m)) return;
  if (room.mini && m.t.startsWith(room.phase + ':')) { MINIGAMES[room.phase].host(room, m); return; }
  switch (m.t) {
    case 'start':
      if (room.phase !== 'lobby') return;
      enterStage(room);
      if (!room.control) {
        const all = [...room.players.values()], here = all.filter(p => p.conn), ps = here.length ? here : all;
        if (ps.length) room.control = ps[Math.floor(Math.random() * ps.length)].id;
      }
      break;
    case 'pick': pickClue(room, +m.c, +m.r); break;
    case 'intro:next': // title card, then one category at a time, then the board
      if (room.phase !== 'board' || room.intro === null) return;
      room.intro = room.intro + 1 < boardOf(room).cats.length ? room.intro + 1 : null;
      break;
    case 'intro:back': if (room.phase !== 'board' || room.intro === null) return; room.intro = Math.max(-1, room.intro - 1); break;
    case 'intro:skip': if (room.phase !== 'board') return; room.intro = null; break;
    case 'media:play': if (cur && cur.media && cur.state !== 'wager') { if (m.restart) { cur.media.playing = false; cur.media.playedMs = 0; } playMedia(cur); } break;
    case 'media:pause': pauseMedia(cur); break;
    case 'open': if (cur && cur.state === 'reading' && !cur.dd) openBuzz(room); break;
    case 'moveMember': {
      const x = room.members.get(m.mid), teams = [...room.players.keys()];
      if (!x || !teamMode(room)) return;
      x.team = teams[(teams.indexOf(x.team) + 1) % teams.length];
      if (x.conn) x.conn.pid = x.team;
      refreshTeams(room);
      break;
    }
    case 'kickMember': {
      const x = room.members.get(m.mid);
      if (!x) return;
      if (x.conn) { x.conn.send({ t: 'kicked' }); x.conn.close(); }
      room.members.delete(m.mid);
      refreshTeams(room);
      break;
    }
    case 'lock': if (cur && cur.state === 'open') { clearTimeout(room.timer); cur.state = 'reading'; cur.deadline = 0; cur.countdown = false; } break;
    case 'countdown':
      if (!cur || cur.state !== 'open' || cur.countdown) return;
      cur.countdown = true;
      startClock(cur, room.settings.lastCallSecs || 5);
      revealAtDeadline(room);
      break;
    case 'buzzFor': if (cur && cur.state === 'open') doBuzz(room, m.pid, true); break;
    case 'wager': {
      if (!cur || cur.state !== 'wager') return;
      placeWager(room, Math.round(+m.amount || 0), room.players.has(room.control) ? room.control : null);
      break;
    }
    case 'judge': {
      if (!cur || cur.state !== 'buzzed') return;
      const p = room.players.get(cur.buzzer);
      const amt = cur.dd ? cur.wager : cur.v;
      if (p) tally(room, p.id, !!m.correct, cur.dd ? cur.wager : 0);
      if (m.correct) {
        if (p) { addScore(room, p, amt); room.control = p.id; }
        reveal(room, 'correct');
      } else {
        addScore(room, p, -(cur.dd ? cur.wager : penaltyOf(room, cur.v)));
        cur.lastWrong = cur.buzzer;
        if (cur.buzzer) cur.tried.push(cur.buzzer);
        const left = [...room.players.values()].filter(x => x.conn && !cur.tried.includes(x.id));
        if (!cur.dd && left.length) openBuzz(room); else reveal(room, cur.dd ? 'wrong' : 'none');
      }
      break;
    }
    case 'reveal': if (cur && cur.state !== 'answer') reveal(room, 'none'); break;
    case 'next': if (cur && cur.state === 'answer') { room.cur = null; room.phase = 'board'; } break;
    case 'adjust': { const p = room.players.get(m.pid); if (p) p.score += clamp(Math.round(+m.delta || 0), -1e9, 1e9); break; }
    case 'setControl': if (room.players.has(m.pid)) room.control = m.pid; break;
    case 'kick': {
      const p = !teamMode(room) && room.players.get(m.pid);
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
    case 'finalAnswer': if (room.phase === 'final_reveal') room.final.showAnswer = true; break;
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
      tally(room, p.id, rv.correct, rv.wager);
      addScore(room, p, m.correct ? rv.wager : -rv.wager);
      break;
    }
    case 'end': if (room.phase.startsWith('final')) nextStage(room); break;
    case 'restart': {
      clearTimeout(room.timer);
      room.used.clear(); room.cur = null; room.final = null; room.mini = null; room.phase = 'lobby'; room.stage = 0; room.stats = {};
      for (const p of room.players.values()) p.score = rulesOf(room).startScore || 0;
      break;
    }
    default: return;
  }
}

function playerMsg(room, conn, m) {
  const pid = conn.pid, cur = room.cur, person = conn.member && room.members.get(conn.member);
  if (m.t === 'team') { // switch teams before the game starts
    if (!person || room.phase !== 'lobby' || !room.players.has(m.team)) return;
    person.team = conn.pid = m.team;
    refreshTeams(room);
    return push(room);
  }
  // remember which teammate hit the buzzer
  const before = buzzerOf(room);
  const note = () => { if (person && buzzerOf(room) === pid && before !== pid) room.players.get(pid).by = person.name; };
  if (room.mini) { MINIGAMES[room.phase].player(room, pid, m); note(); return push(room); }
  switch (m.t) {
    case 'buzz': doBuzz(room, pid); note(); break;
    case 'pick':
      if (!rulesOf(room).playersPick || pid !== room.control || room.intro !== null) return;
      pickClue(room, +m.c, +m.r);
      break;
    case 'wager': {
      const amt = Math.round(+m.amount);
      if (!Number.isFinite(amt)) return;
      if (cur && cur.state === 'wager' && room.phase === 'clue' && pid === room.control) {
        placeWager(room, amt, pid);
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

/* ---------- test games ----------
   Placeholder players who behave like people, so the maker can rehearse a game alone. */
const botConn = { send() {}, close() {} };
const botTimers = new WeakMap(); // kept outside the room so it isn't saved with it
const pickOne = list => list[Math.floor(Math.random() * list.length)];
function addBots(room) {
  const start = rulesOf(room).startScore || 0;
  if (teamMode(room)) {
    const teams = [...room.players.keys()];
    for (let i = 0; i < Math.max(4, teams.length); i++) room.members.set('bot' + (i + 1), { id: 'bot' + (i + 1), name: 'Player ' + (i + 1), team: teams[i % teams.length], token: null, bot: true, conn: botConn });
    refreshTeams(room);
  } else {
    for (let i = 1; i <= 3; i++) room.players.set('bot' + i, { id: 'bot' + i, name: 'Player ' + i, score: start, token: null, bot: true, conn: botConn });
  }
}
// The next thing a placeholder would do, if anything: [delay, competitor id, message]
function botMove(room) {
  const m = room.mini, cur = room.cur;
  const bots = teamMode(room)
    ? [...new Set([...room.members.values()].filter(x => x.bot).map(x => x.team))]
    : [...room.players.values()].filter(p => p.bot).map(p => p.id);
  const waiting = done => bots.find(id => done[id] === undefined);
  const next = (delay, id, msg) => (id === undefined || id === null ? null : [delay, id, msg]);
  const buzzer = tried => pickOne(bots.filter(id => !tried.includes(id)));
  if (room.phase === 'clue' && cur) {
    if (cur.state === 'open') return next(4000, buzzer(cur.tried), { t: 'buzz' });
    if (cur.state === 'wager' && bots.includes(room.control)) return next(1500, room.control, { t: 'wager', amount: ddMin(room) + Math.round(Math.random() * (ddMax(room, room.control) - ddMin(room))) });
  }
  if (room.phase === 'final_wager') { const id = waiting(room.final.wagers); return next(900, id, { t: 'wager', amount: Math.round(Math.random() * finalMax(room, id)) }); }
  if (room.phase === 'final_clue') return next(1200, waiting(room.final.answers), { t: 'answer', text: 'What is a test answer?' });
  if (!m) return null;
  const stage = stageOf(room);
  if (room.phase === 'song') {
    if (stage.mode === 'buzz' && m.state === 'listening') return next(5000, buzzer(m.tried), { t: 'buzz' });
    if (m.state === 'guessing') return next(1200, waiting(m.guesses), { t: 'song:guess', text: 'A test guess' });
  }
  if (room.phase === 'blank' && m.state === 'showing') {
    if (stage.mode === 'buzz') return next(6000, buzzer(m.tried), { t: 'buzz' });
    return next(1500, waiting(m.guesses), { t: 'blank:guess', text: 'A test guess' });
  }
  if (room.phase === 'money' && m.state === 'turn' && stage.mode === 'typed' && bots.includes(m.current) && m.queue.length) {
    const survey = stage.questions[m.queue[0]].answers;
    return next(1500, m.current, { t: 'money:answer', qi: m.queue[0], text: Math.random() < 0.7 ? pickOne(survey).text : 'Test answer ' + Math.ceil(Math.random() * 99) });
  }
  if (room.phase === 'wheel' && bots.includes(m.spinner)) {
    if (m.state === 'ready') return next(2500, m.spinner, { t: 'wheel:spin' });
    if (m.state === 'choose') return next(2000, m.spinner, { t: 'wheel:target', pid: pickOne([...room.players.keys()].filter(id => id !== m.spinner)) });
  }
  if (room.phase === 'bluff') {
    if (m.state === 'write') { const id = waiting(m.fakes); return next(1500, id, { t: 'bluff:write', text: 'Placeholder bluff ' + (bots.indexOf(id) + 1) }); }
    if (m.state === 'vote') {
      const id = waiting(m.votes);
      const choice = pickOne(m.options.filter(o => !o.authors.includes(id)));
      return next(1500, id, { t: 'bluff:pick', id: choice && choice.id });
    }
  }
  if (room.phase === 'feud' && m.state === 'faceoff' && !m.buzzer) return next(2500, pickOne(m.pair.filter(id => bots.includes(id))), { t: 'buzz' });
  if (room.phase === 'ladder') {
    const q = stage.questions[m.i], open = [0, 1, 2, 3].filter(i => !m.hidden.includes(i));
    const guess = () => (Math.random() < 0.6 && open.includes(q.correct) ? q.correct : pickOne(open));
    if (m.state === 'question' && bots.includes(m.contestant)) return m.selected < 0 ? next(3000, m.contestant, { t: 'ladder:select', qi: guess() }) : next(2000, m.contestant, { t: 'ladder:lock' });
    if (m.state === 'audience') return next(1500, bots.find(id => id !== m.contestant && m.audience.votes[id] === undefined), { t: 'ladder:vote', qi: guess() });
    if (m.state === 'friend' && bots.includes(m.friend.pid)) return next(2000, m.friend.pid, { t: 'ladder:vote', qi: guess() });
  }
  if (room.phase === 'timeline' && m.state === 'order') {
    const order = m.mix.map((x, i) => i).sort(() => Math.random() - 0.5);
    return next(2000, waiting(m.answers), { t: 'timeline:order', order });
  }
  return null;
}
function scheduleBots(room) {
  clearTimeout(botTimers.get(room));
  const move = botMove(room);
  if (!move) return;
  const [delay, id, msg] = move;
  botTimers.set(room, setTimeout(() => {
    if (rooms.get(room.code) !== room) return;
    const member = teamMode(room) ? [...room.members.values()].find(x => x.bot && x.team === id) : null;
    playerMsg(room, { pid: id, member: member && member.id, role: 'player' }, msg);
  }, delay));
}

/* ---------- connections ---------- */
function onMessage(conn, m) {
  if (!m || typeof m.t !== 'string') return;
  if (conn.ended) return;
  if (m.t === 'ack') return acknowledged(conn); // a piece of a file arrived
  if (!conn.room) {
    // Handshake messages
    if (m.t.startsWith('host:') && !conn.local) {
      return conn.send({ t: 'err', m: 'Games can only be hosted on the computer running Showrun.', fatal: true });
    }
    if (m.t === 'host:create') {
      let board;
      try { board = cleanBoard(m.board); } catch (e) { return conn.send({ t: 'err', m: e.message }); }
      const room = {
        code: newCode(), hostToken: rid(), board, settings: cleanSettings(m.settings, DEFAULT_SETTINGS),
        players: new Map(), members: new Map(), used: new Set(), stage: 0, phase: 'lobby', control: null, cur: null, final: null, mini: null, stats: {},
        conns: new Set(), timer: null, lastActive: Date.now(),
      };
      board.rules.teams.forEach((name, i) => room.players.set('team' + i, { id: 'team' + i, name, score: board.rules.startScore, token: null, conn: null }));
      if (m.test) { room.test = true; addBots(room); }
      rooms.set(room.code, room);
      attach(room, conn, 'host');
      conn.send({ t: 'hello', role: 'host', code: room.code, token: room.hostToken });
      return push(room);
    }
    const room = rooms.get(String(m.code || '').toUpperCase().trim());
    if (!room) return conn.send({ t: 'err', m: 'Game not found. Check the code.', fatal: true });
    if (m.t === 'host:resume') {
      if (m.token !== room.hostToken) return conn.send({ t: 'err', m: 'Not your game.', fatal: true });
      attach(room, conn, 'host', null, m.have);
      conn.send({ t: 'hello', role: 'host', code: room.code, token: room.hostToken });
      return push(room);
    }
    if (m.t === 'host:end') { // "Discard" on a game left running
      if (m.token === room.hostToken) endRoom(room);
      return;
    }
    if (m.t === 'display') {
      attach(room, conn, 'display', null, m.have);
      conn.send({ t: 'hello', role: 'display', code: room.code });
      return push(room);
    }
    if (m.t === 'join' && teamMode(room)) {
      // Everyone joins a team; the team is the "player" that buzzes and scores
      let x = [...room.members.values()].find(y => y.token === m.token);
      if (x) {
        if (x.conn && x.conn !== conn) { x.conn.pid = null; x.conn.member = null; x.conn.close(); room.conns.delete(x.conn); }
      } else {
        const name = str(m.name, 20).trim();
        if (!name) return conn.send({ t: 'err', m: 'Enter a name.' });
        if ([...room.members.values()].some(y => y.name.toLowerCase() === name.toLowerCase())) return conn.send({ t: 'err', m: 'That name is taken.' });
        if (room.members.size >= 40) return conn.send({ t: 'err', m: 'Game is full.' });
        const size = id => [...room.members.values()].filter(y => y.team === id).length;
        const team = [...room.players.keys()].reduce((a, b) => (size(b) < size(a) ? b : a));
        x = { id: rid().slice(0, 6), name, token: rid(), team, conn: null };
        room.members.set(x.id, x);
      }
      x.conn = conn;
      conn.member = x.id;
      attach(room, conn, 'player', x.team, m.have);
      refreshTeams(room);
      if (!room.control && room.phase !== 'lobby') room.control = x.team;
      conn.send({ t: 'hello', role: 'player', code: room.code, pid: x.team, token: x.token });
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
        p = { id: rid().slice(0, 6), name, token: rid(), score: rulesOf(room).startScore || 0, conn: null };
        room.players.set(p.id, p);
        if (!room.control && room.phase !== 'lobby') room.control = p.id;
      }
      p.conn = conn;
      attach(room, conn, 'player', p.id, m.have);
      conn.send({ t: 'hello', role: 'player', code: room.code, pid: p.id, token: p.token });
      return push(room);
    }
    return;
  }

  const room = conn.room;
  if (conn.role === 'host' && m.t === 'host:end') endRoom(room);
  else if (conn.role === 'host') hostMsg(room, m);
  else if (conn.role === 'player') playerMsg(room, conn, m);
}

// The host closed the game: tell every other screen, then forget the room
function endRoom(room) {
  clearTimeout(room.timer); clearTimeout(botTimers.get(room));
  rooms.delete(room.code);
  for (const c of room.conns) {
    if (c.role === 'host') continue;
    c.room = null; c.ended = true;
    c.send({ t: 'closed' }); c.close();
  }
  room.conns.clear();
  if (opts.onEnd) opts.onEnd();
}

function attach(room, conn, role, pid, have) {
  conn.room = room; conn.role = role; conn.pid = pid || null;
  if (Array.isArray(have)) conn.has = new Set(have.filter(k => typeof k === 'string').slice(0, 2000));
  room.conns.add(conn);
}

function onClose(conn) {
  const room = conn.room;
  if (!room) return;
  room.conns.delete(conn);
  if (conn.role === 'player' && conn.member) {
    const x = room.members.get(conn.member);
    if (x && x.conn === conn) x.conn = null;
    refreshTeams(room);
  } else if (conn.role === 'player' && conn.pid) {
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
  const { conns, timer, players, members, used, ...rest } = r;
  const plain = map => [...map.values()].map(({ conn, ...p }) => p);
  return { ...rest, used: [...used], players: plain(players), members: plain(members) };
}
function restore(data) {
  if (!data || !data.code || rooms.has(data.code)) return;
  const load = list => new Map((list || []).map(p => [p.id, { ...p, conn: null }]));
  const room = { ...data, used: new Set(data.used), players: load(data.players), members: load(data.members), conns: new Set(), timer: null };
  if (!room.board.stages) { // saved by an older version
    room.board = cleanBoard(room.board);
    room.stage = String(room.phase).startsWith('final') ? Math.min(1, room.board.stages.length - 1) : 0;
  }
  room.stage = room.stage || 0;
  room.stats = room.stats || {};
  if (room.test) { // placeholders come back with the game
    for (const x of [...room.players.values(), ...room.members.values()]) if (x.bot) x.conn = botConn;
    if (teamMode(room)) refreshTeams(room);
  }
  rooms.set(room.code, room);
  if (room.mini && MINIGAMES[room.phase].restore) MINIGAMES[room.phase].restore(room);
  const cur = room.cur;
  if (cur && cur.state === 'open' && cur.deadline) revealAtDeadline(room);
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
