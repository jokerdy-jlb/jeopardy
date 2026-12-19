// Rules for the minigames. engine.js loads this and calls, for the stage being played:
//   clean(stage)  check a stage from a saved game; return null to skip it
//   start(room)   set room.phase (the stage type) and room.mini
//   host / player handle messages named "<type>:something"
//   view          add what this viewer may see
//   restore, kicked (optional)
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.createJeopardyMinigames = factory();
})(this, function () {
'use strict';
return function createMinigames({ clamp, str, push, nextStage, addScore, asset, step }) {
  const int = (v, lo, hi, dflt) => (v !== null && v !== undefined && Number.isFinite(+v) && String(v).trim() !== '' ? clamp(Math.round(+v), lo, hi) : dflt);
  const stageOf = room => room.board.stages[room.stage];
  const connected = room => [...room.players.values()].filter(p => p.conn);
  const lose = (stage, value) => Math.round((value * (stage.penalty ?? 100)) / 100);
  // Run fn after ms, if the game is still on the same stage
  function after(room, ms, fn) {
    clearTimeout(room.timer);
    room.timer = setTimeout(() => { const done = step ? step(room) : null; fn(); if (done) done(); push(room); }, ms); // the host can undo what a clock did
  }

  /* ---------------- Guess the Song ---------------- */
  const videoId = url => {
    const s = String(url || '').trim();
    const m = s.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/) || s.match(/^([\w-]{11})$/);
    return m ? m[1] : '';
  };
  const songKey = (room, si, i) => [room.code, 'song', si, i].join('-');
  const freshSong = () => ({ state: 'ready', playing: false, playedMs: 0, since: 0, buzzer: null, tried: [], guesses: {}, awards: {}, applied: {}, correct: [], deadline: 0, total: 0, result: null });

  function halt(room) { // stop the music, remembering where it got to
    const m = room.mini;
    clearTimeout(room.timer);
    if (m.playing) m.playedMs += Date.now() - m.since;
    m.playing = false; m.deadline = 0;
  }
  function play(room) {
    const m = room.mini, stage = stageOf(room);
    m.playing = true; m.since = Date.now();
    if (m.state === 'answer') return; // just listening again
    m.state = 'listening';
    if (stage.mode !== 'guess' || !m.playSecs) return; // plays until a buzz, or until the host stops it
    m.total = m.playSecs * 1000;
    const left = m.total - m.playedMs > 0 ? m.total - m.playedMs : m.total;
    m.deadline = Date.now() + left;
    after(room, left, () => { halt(room); m.state = 'guessing'; });
  }

  const song = {
    name: 'Guess the Song',
    clean(s) {
      const songs = (Array.isArray(s.songs) ? s.songs : []).slice(0, 40).map(x => ({
        // each song is a YouTube video or an uploaded sound file
        video: x.source === 'file' ? '' : videoId(x.url), file: x.source === 'file' ? asset(x.file, ['audio'], 14000000) : '',
        source: x.source === 'file' ? 'file' : 'youtube', url: str(x.url, 200), answer: str(x.answer, 200),
        points: int(x.points, 0, 100000, 200), start: int(x.start, 0, 36000, 0),
      })).filter(x => x.video || x.file);
      return songs.length ? { type: 'song', mode: s.mode === 'guess' ? 'guess' : 'buzz', playSecs: int(s.playSecs, 0, 600, 20), penalty: int(s.penalty, 0, 200, 100), songs } : null;
    },
    start(room) {
      room.phase = 'song';
      room.mini = { i: 0, playSecs: stageOf(room).playSecs, ...freshSong() };
    },
    host(room, msg) {
      const m = room.mini, stage = stageOf(room), item = stage.songs[m.i];
      switch (msg.t) {
        case 'song:play':
          if (m.playing || !['ready', 'guessing', 'answer'].includes(m.state)) return;
          if (m.state !== 'ready') m.playedMs = 0; // replay from the start of the clip
          play(room);
          break;
        case 'song:stop':
          if (!m.playing) return;
          halt(room);
          if (m.state === 'listening') m.state = stage.mode === 'guess' ? 'guessing' : 'ready';
          break;
        case 'song:judge': {
          if (m.state !== 'buzzed') return;
          const p = room.players.get(m.buzzer);
          if (msg.correct) {
            if (p) { addScore(room, p, item.points); m.correct.push(p.id); room.control = p.id; }
            m.state = 'answer'; m.result = 'correct';
          } else {
            addScore(room, p, -lose(stage, item.points));
            if (m.buzzer) m.tried.push(m.buzzer);
            if (connected(room).some(x => !m.tried.includes(x.id))) { m.buzzer = null; play(room); }
            else { m.state = 'answer'; m.result = 'none'; }
          }
          break;
        }
        case 'song:award': { // typed guesses: the host picks what each one is worth, plus or minus
          const p = room.players.get(msg.pid);
          if (!p || stage.mode !== 'guess' || !['guessing', 'answer'].includes(m.state)) return;
          const amount = int(msg.points, -100000, 100000, null);
          if (amount === null) return;
          addScore(room, p, -(m.applied[p.id] || 0)); // changing your mind replaces the earlier call
          m.applied[p.id] = addScore(room, p, amount);
          m.awards[p.id] = amount;
          m.correct = Object.keys(m.awards).filter(id => m.awards[id] > 0);
          if (m.state === 'answer') m.result = m.correct.length ? 'correct' : 'none';
          break;
        }
        case 'song:reveal':
          halt(room);
          m.state = 'answer'; m.result = m.correct.length ? 'correct' : 'none';
          break;
        case 'song:next':
          if (m.state !== 'answer') return;
          halt(room);
          if (m.i + 1 < stage.songs.length) Object.assign(m, freshSong(), { i: m.i + 1 });
          else nextStage(room);
          break;
        case 'song:secs': m.playSecs = int(msg.secs, 0, 600, m.playSecs); break;
      }
    },
    player(room, pid, msg) {
      const m = room.mini, mode = stageOf(room).mode;
      if (msg.t === 'buzz' && mode === 'buzz' && m.state === 'listening' && !m.tried.includes(pid)) {
        halt(room);
        m.state = 'buzzed'; m.buzzer = pid;
      } else if (msg.t === 'song:guess' && m.state === 'guessing') {
        m.guesses[pid] = str(msg.text, 200);
      }
    },
    files(room, stage, si, add) {
      stage.songs.forEach((x, i) => x.file && add(songKey(room, si, i), x.file, 'song'));
    },
    assets(room) {
      const item = stageOf(room).songs[room.mini.i];
      return item.file ? [{ key: songKey(room, room.stage, room.mini.i) }] : [];
    },
    view(room, v, role, pid) {
      const m = room.mini, stage = stageOf(room), item = stage.songs[m.i], host = role === 'host', open = host || m.state === 'answer';
      // The song is only sent to devices that have to play it
      const hears = host || (role === 'player' && room.settings.songOnPlayers);
      v.song = {
        index: m.i, count: stage.songs.length, mode: stage.mode, points: item.points, penalty: lose(stage, item.points), state: m.state,
        playing: m.playing, playedMs: m.playedMs, since: m.since, start: item.start, playSecs: m.playSecs, deadline: m.deadline, total: m.total,
        buzzer: m.buzzer, tried: m.tried, result: m.result,
        video: hears && item.video ? item.video : undefined,
        file: hears && item.file ? { key: songKey(room, room.stage, m.i) } : undefined,
        answer: open ? item.answer : undefined,
        answered: Object.keys(m.guesses),
        guesses: open ? m.guesses : pid && m.guesses[pid] != null ? { [pid]: m.guesses[pid] } : {},
        correct: open ? m.correct : [],
        awards: open ? m.awards : {},
      };
    },
    restore(room) {
      const m = room.mini;
      if (m.state === 'listening' && m.deadline) after(room, Math.max(0, m.deadline - Date.now()), () => { halt(room); m.state = 'guessing'; });
    },
  };

  /* ---------------- Fast Money ---------------- */
  // Loose text comparison: case, punctuation, "a/an/the" and a plural "s" don't matter
  const norm = t => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().replace(/^(a|an|the)\s+/, '').replace(/\s+/g, ' ').replace(/s$/, '');
  const autoMatch = (question, text) => (norm(text) ? question.answers.findIndex(a => norm(a.text) === norm(text)) : -1);
  const pointsFor = (stage, m, pid, q) => (m.matches[pid][q] >= 0 ? stage.questions[q].answers[m.matches[pid][q]].points : 0);
  const blankRow = (m, stage, pid) => {
    m.answers[pid] = stage.questions.map(() => '');
    m.matches[pid] = stage.questions.map(() => -1);
    m.shown[pid] = stage.questions.map(() => 0); // 0 hidden, 1 answer shown, 2 points shown
  };

  function endTurn(room) {
    const m = room.mini;
    clearTimeout(room.timer);
    if (m.current) m.done.push(m.current);
    m.current = null; m.queue = []; m.deadline = 0; m.dupQ = -1;
    m.state = m.contestants.every(id => m.done.includes(id)) ? 'reveal' : 'intro';
    if (m.state === 'reveal') m.contestants = [...m.done]; // results read in the order they played
  }
  function giveAnswer(room, raw) {
    const m = room.mini, stage = stageOf(room), q = m.queue[0], text = str(raw, 80).trim();
    if (!text || q === undefined) return;
    const idx = autoMatch(stage.questions[q], text);
    // No repeating what an earlier player said
    const taken = m.done.some(id => (norm(m.answers[id][q]) && norm(m.answers[id][q]) === norm(text)) || (idx >= 0 && m.matches[id][q] === idx));
    if (taken) { m.dups++; m.dupQ = q; return; }
    m.answers[m.current][q] = text; m.matches[m.current][q] = idx;
    m.dupQ = -1; m.queue.shift();
    if (!m.queue.length) endTurn(room);
  }

  const money = {
    name: 'Fast Money',
    clean(s) {
      const questions = (Array.isArray(s.questions) ? s.questions : []).slice(0, 10).map(q => ({
        q: str(q.q, 300).trim(),
        answers: (Array.isArray(q.answers) ? q.answers : []).slice(0, 12)
          .map(a => ({ text: str(a.text, 80).trim(), points: int(a.points, 0, 100, 0) })).filter(a => a.text),
      })).filter(q => q.q || q.answers.length);
      questions.forEach((q, i) => {
        const where = 'Fast Money question ' + (i + 1);
        if (!q.q || !q.answers.length) throw new Error(where + ' needs both a question and answers');
        const sum = q.answers.reduce((t, a) => t + a.points, 0);
        if (sum !== 100) throw new Error(`${where}: the points add up to ${sum}, not 100`);
      });
      if (!questions.length) return null;
      return {
        type: 'money', questions, mode: s.mode === 'host' ? 'host' : 'typed', who: s.who === 'all' ? 'all' : 'top2',
        seconds: int(s.seconds, 0, 600, 30), scoring: s.scoring === 'prize' ? 'prize' : 'multiply',
        multiplier: int(s.multiplier, 1, 1000, 10), prize: int(s.prize, 0, 100000, 1000),
      };
    },
    start(room) {
      const stage = stageOf(room), ranked = connected(room).sort((a, b) => b.score - a.score);
      const contestants = (stage.who === 'top2' ? ranked.slice(0, 2) : ranked).map(p => p.id); // the host picks the order
      room.phase = 'money';
      room.mini = { state: contestants.length ? 'intro' : 'reveal', contestants, done: [], current: null, queue: [], answers: {}, matches: {}, shown: {}, deadline: 0, total: 0, dups: 0, dupQ: -1, prized: false };
      contestants.forEach(id => blankRow(room.mini, stage, id));
    },
    host(room, msg) {
      const m = room.mini, stage = stageOf(room);
      const cell = () => (m.state === 'reveal' && m.contestants.includes(msg.pid) && stage.questions[msg.qi] ? msg : null);
      switch (msg.t) {
        case 'money:turn': {
          if (m.state !== 'intro' || !m.contestants.includes(msg.pid) || m.done.includes(msg.pid)) return;
          m.state = 'turn'; m.current = msg.pid; m.queue = stage.questions.map((q, i) => i);
          m.total = stage.seconds * 1000; m.deadline = stage.seconds ? Date.now() + m.total : 0;
          clearTimeout(room.timer);
          if (stage.seconds) after(room, m.total, () => endTurn(room));
          break;
        }
        case 'money:skip': if (m.state === 'intro' && m.contestants.includes(msg.pid) && !m.done.includes(msg.pid)) { m.current = msg.pid; endTurn(room); } break;
        case 'money:answer': if (m.state === 'turn') giveAnswer(room, msg.text); break;
        case 'money:pass': if (m.state === 'turn') m.queue.push(m.queue.shift()); break;
        case 'money:reject': { // host heard a repeat that the text check missed
          const q = +msg.qi;
          if (m.state !== 'turn' || !m.answers[m.current][q]) return;
          m.answers[m.current][q] = ''; m.matches[m.current][q] = -1;
          m.queue.unshift(q); m.dups++; m.dupQ = q;
          break;
        }
        case 'money:end': if (m.state === 'turn') endTurn(room); break;
        case 'money:match': {
          const c = cell();
          if (!c || m.shown[c.pid][c.qi] === 2) return;
          const n = +msg.match;
          m.matches[c.pid][c.qi] = stage.questions[c.qi].answers[n] ? n : -1;
          break;
        }
        case 'money:show': { // first click shows the answer, second its points
          const c = cell();
          if (!c || m.shown[c.pid][c.qi] >= 2) return;
          const step = ++m.shown[c.pid][c.qi], p = room.players.get(c.pid);
          if (step === 2 && stage.scoring === 'multiply') addScore(room, p, pointsFor(stage, m, c.pid, c.qi) * stage.multiplier);
          break;
        }
        case 'money:prize': {
          if (m.state !== 'reveal' || stage.scoring !== 'prize' || m.prized) return;
          const totals = m.contestants.map(id => [id, stage.questions.reduce((t, q, i) => t + pointsFor(stage, m, id, i), 0)]);
          const best = Math.max(0, ...totals.map(t => t[1]));
          for (const [id, t] of totals) if (best > 0 && t === best) addScore(room, room.players.get(id), stage.prize); // ties each win
          m.prized = true;
          m.contestants.forEach(id => (m.shown[id] = m.shown[id].map(() => 2)));
          break;
        }
        case 'money:done': if (m.state === 'reveal') nextStage(room); break;
      }
    },
    player(room, pid, msg) {
      const m = room.mini;
      if (m.state !== 'turn' || pid !== m.current || stageOf(room).mode !== 'typed') return;
      // qi guards against a double tap answering the next question too
      if (msg.t === 'money:answer' && msg.qi === m.queue[0]) giveAnswer(room, msg.text);
      else if (msg.t === 'money:pass' && msg.qi === m.queue[0]) m.queue.push(m.queue.shift());
    },
    view(room, v, role, pid) {
      const m = room.mini, stage = stageOf(room), host = role === 'host';
      const answering = m.state === 'turn' && (host || pid === m.current);
      const totals = {};
      m.contestants.forEach(id => (totals[id] = stage.questions.reduce((t, q, i) => t + (m.shown[id][i] === 2 ? pointsFor(stage, m, id, i) : 0), 0)));
      v.money = {
        state: m.state, mode: stage.mode, scoring: stage.scoring, multiplier: stage.multiplier, prize: stage.prize, prized: m.prized,
        count: stage.questions.length, contestants: m.contestants, done: m.done, current: m.current, deadline: m.deadline, total: m.total,
        dups: m.dups, totals,
        answered: m.state === 'turn' ? stage.questions.length - m.queue.length : 0,
        // Only the player on the spot (and the host) sees the question
        question: answering ? { index: m.queue[0], text: stage.questions[m.queue[0]].q } : null,
        dup: answering && m.dupQ === m.queue[0],
        mine: pid && m.answers[pid] ? m.answers[pid] : null,
      };
      if (m.state === 'reveal') {
        v.money.board = stage.questions.map((q, i) => ({
          q: q.q,
          cells: m.contestants.map(id => ({ pid: id, text: m.shown[id][i] >= 1 ? m.answers[id][i] : null, points: m.shown[id][i] === 2 ? pointsFor(stage, m, id, i) : null })),
        }));
      }
      if (host) Object.assign(v.money, { questions: stage.questions, answers: m.answers, matches: m.matches, shown: m.shown });
    },
    restore(room) {
      const m = room.mini;
      if (m.state === 'turn' && m.deadline) after(room, Math.max(0, m.deadline - Date.now()), () => endTurn(room));
    },
    kicked(room, pid) {
      const m = room.mini;
      m.contestants = m.contestants.filter(id => id !== pid);
      m.done = m.done.filter(id => id !== pid);
      if (m.current === pid) { m.current = null; endTurn(room); }
      else if (m.state === 'intro' && m.contestants.every(id => m.done.includes(id))) m.state = 'reveal';
    },
  };

  /* ---------------- Guess the Blank ---------------- */
  const picture = src => {
    const s = String(src || '');
    if (/^https?:\/\//i.test(s)) return s.slice(0, 500);
    return s.length <= 600000 && /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(s) ? s : '';
  };
  const freshPuzzle = () => ({ state: 'ready', shot: 0, buzzer: null, tried: [], guesses: {}, guessShot: {}, awards: {}, applied: {} });
  // Each new image is worth evenly less than the one before
  const worth = (puzzle, shot) => {
    if (puzzle.values && puzzle.values[shot] !== null && puzzle.values[shot] !== undefined) return puzzle.values[shot]; // set by the maker
    const n = puzzle.images.length, v = (puzzle.points * (n - shot)) / n;
    return puzzle.points >= 100 ? Math.round(v / 10) * 10 : Math.round(v);
  };
  const winners = m => Object.keys(m.awards).filter(id => m.awards[id] > 0);
  const keyFor = (room, shot) => [room.code, room.stage, room.mini.i, shot].join('-');

  const blank = {
    name: 'Guess the Blank',
    label: s => 'Guess the ' + (s.subject || 'Blank'),
    clean(s) {
      const puzzles = (Array.isArray(s.puzzles) ? s.puzzles : []).slice(0, 20).map(p => {
        const kept = (Array.isArray(p.images) ? p.images : []).slice(0, 10)
          .map((src, i) => ({ src: picture(src), value: int((p.values || [])[i], 0, 100000, null) })).filter(x => x.src);
        return { answer: str(p.answer, 200), points: int(p.points, 0, 100000, 600), images: kept.map(x => x.src), values: kept.map(x => x.value) };
      }).filter(p => p.images.length);
      return puzzles.length ? { type: 'blank', subject: str(s.subject, 30).trim(), mode: s.mode === 'guess' ? 'guess' : 'buzz', penalty: int(s.penalty, 0, 200, 100), puzzles } : null;
    },
    start(room) {
      room.phase = 'blank';
      room.mini = { i: 0, ...freshPuzzle() };
    },
    host(room, msg) {
      const m = room.mini, stage = stageOf(room), puzzle = stage.puzzles[m.i];
      switch (msg.t) {
        case 'blank:show': if (m.state === 'ready') m.state = 'showing'; break;
        case 'blank:next': // the next, more obvious image; everyone gets another go
          if (m.state !== 'showing' || m.shot + 1 >= puzzle.images.length) return;
          m.shot++; m.tried = []; m.buzzer = null;
          break;
        case 'blank:judge': {
          if (m.state !== 'buzzed') return;
          const p = room.players.get(m.buzzer), value = worth(puzzle, m.shot);
          if (msg.correct) {
            if (p) { addScore(room, p, value); m.awards[p.id] = value; room.control = p.id; }
            m.state = 'answer';
          } else {
            addScore(room, p, -lose(stage, value));
            m.tried.push(m.buzzer); m.buzzer = null; m.state = 'showing';
          }
          break;
        }
        case 'blank:award': { // typed guesses: the host decides what each one is worth
          const p = room.players.get(msg.pid);
          if (!p || stage.mode !== 'guess' || !['showing', 'answer'].includes(m.state)) return;
          const amount = int(msg.points, -100000, 100000, null);
          if (amount === null) return;
          addScore(room, p, -(m.applied[p.id] || 0));
          m.applied[p.id] = addScore(room, p, amount);
          m.awards[p.id] = amount;
          break;
        }
        case 'blank:reveal': m.state = 'answer'; break;
        case 'blank:done':
          if (m.state !== 'answer') return;
          if (m.i + 1 < stage.puzzles.length) Object.assign(m, freshPuzzle(), { i: m.i + 1 });
          else nextStage(room);
          break;
      }
    },
    player(room, pid, msg) {
      const m = room.mini, mode = stageOf(room).mode;
      if (m.state !== 'showing') return;
      if (msg.t === 'buzz' && mode === 'buzz' && !m.tried.includes(pid)) { m.state = 'buzzed'; m.buzzer = pid; }
      else if (msg.t === 'blank:guess' && mode === 'guess' && !(m.awards[pid] > 0) && str(msg.text, 200).trim()) {
        m.guesses[pid] = str(msg.text, 200).trim(); m.guessShot[pid] = m.shot;
      }
    },
    files(room, stage, si, add) {
      stage.puzzles.forEach((p, i) => p.images.forEach((src, shot) => add([room.code, si, i, shot].join('-'), src)));
    },
    // the pictures on screen now
    assets(room) {
      const m = room.mini, puzzle = stageOf(room).puzzles[m.i];
      if (m.state === 'ready') return [];
      return puzzle.images.slice(0, m.shot + 1).map((data, i) => ({ key: keyFor(room, i), data })).filter(a => a.data.startsWith('data:'));
    },
    view(room, v, role, pid) {
      const m = room.mini, stage = stageOf(room), puzzle = stage.puzzles[m.i], host = role === 'host', open = host || m.state === 'answer';
      const only = obj => (pid && obj[pid] !== undefined ? { [pid]: obj[pid] } : {});
      v.blank = {
        index: m.i, count: stage.puzzles.length, title: blank.label(stage), mode: stage.mode,
        state: m.state, shot: m.shot, shots: puzzle.images.length, value: worth(puzzle, m.shot), penalty: lose(stage, worth(puzzle, m.shot)),
        buzzer: m.buzzer, tried: m.tried,
        images: m.state === 'ready' ? [] : puzzle.images.slice(0, m.shot + 1).map((src, i) => ({ key: keyFor(room, i), url: src.startsWith('data:') ? undefined : src })),
        answer: open ? puzzle.answer : undefined,
        answered: Object.keys(m.guesses),
        guesses: open ? m.guesses : only(m.guesses),
        awards: open ? m.awards : only(m.awards),
        correct: open ? winners(m) : [],
      };
      if (host) v.blank.offer = Object.fromEntries([...room.players.keys()].map(id => [id, worth(puzzle, m.guessShot[id] ?? m.shot)]));
    },
  };

  /* ---------------- shared by the party games ---------------- */
  const everyoneIn = (room, have) => { const here = connected(room); return here.length > 0 && here.every(p => have[p.id] !== undefined); };
  const shuffle = list => { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } return list; };
  // Count down to fn, or wait for the host when secs is 0
  function countdown(room, secs, fn) {
    const m = room.mini;
    clearTimeout(room.timer);
    m.total = secs * 1000; m.deadline = secs ? Date.now() + m.total : 0;
    if (secs) after(room, m.total, fn);
  }
  const stopClock = room => { clearTimeout(room.timer); room.mini.deadline = 0; };

  /* ---------------- Steal Wheel ---------------- */
  const EFFECTS = ['gain', 'lose', 'double', 'half', 'steal', 'swap', 'nothing'];
  const SPIN_MS = 4500;
  const effectLabel = (e, n) => ({ gain: '+$' + n, lose: '-$' + n, double: 'Double', half: 'Halve', steal: 'Steal $' + n, swap: 'Swap', nothing: 'Nothing' })[e];

  function settle(room, targetId) { // apply what the wheel landed on
    const m = room.mini, seg = stageOf(room).segments[m.pick], me = room.players.get(m.spinner), other = room.players.get(targetId);
    let text = seg.label;
    if (me) {
      if (seg.effect === 'gain') addScore(room, me, seg.amount);
      else if (seg.effect === 'lose') addScore(room, me, -seg.amount);
      else if (seg.effect === 'double') { if (me.score > 0) addScore(room, me, me.score); }
      else if (seg.effect === 'half') { if (me.score > 0) addScore(room, me, -Math.floor(me.score / 2)); }
      else if (seg.effect === 'steal' && other) { const taken = -addScore(room, other, -seg.amount); addScore(room, me, taken); text = 'Stole $' + taken + ' from ' + other.name; }
      else if (seg.effect === 'swap' && other) { const mine = me.score, theirs = other.score; addScore(room, me, theirs - mine); addScore(room, other, mine - theirs); text = 'Swapped scores with ' + other.name; }
      else if (seg.effect === 'steal' || seg.effect === 'swap') text = 'Nobody to pick on!';
    }
    m.state = 'done'; m.result = text;
  }
  function landed(room) {
    const m = room.mini, seg = stageOf(room).segments[m.pick];
    const others = [...room.players.keys()].filter(id => id !== m.spinner);
    if ((seg.effect === 'steal' || seg.effect === 'swap') && others.length) m.state = 'choose';
    else settle(room);
  }
  function spin(room) {
    const m = room.mini;
    if (m.state !== 'ready') return;
    m.spun[m.spinner] = (m.spun[m.spinner] || 0) + 1;
    m.state = 'spinning'; m.pick = Math.floor(Math.random() * stageOf(room).segments.length); m.spinStart = Date.now();
    after(room, SPIN_MS, () => landed(room));
  }
  function nextSpinner(room) {
    const m = room.mini;
    stopClock(room);
    if (stageOf(room).who === 'host') return void Object.assign(m, { state: 'pick', spinner: null, pick: -1, result: '' });
    m.turn++;
    while (m.turn < m.order.length && !room.players.has(m.order[m.turn])) m.turn++;
    if (m.turn >= m.order.length) return nextStage(room);
    Object.assign(m, { state: 'ready', spinner: m.order[m.turn], pick: -1, result: '' });
  }
  const wheel = {
    name: 'Steal Wheel',
    clean(s) {
      const segments = (Array.isArray(s.segments) ? s.segments : []).slice(0, 12).filter(g => EFFECTS.includes(g.effect)).map(g => {
        const amount = int(g.amount, 0, 1000000, 200);
        return { effect: g.effect, amount, label: str(g.label, 24).trim() || effectLabel(g.effect, amount) };
      });
      return segments.length > 1 ? { type: 'wheel', who: ['last', 'host'].includes(s.who) ? s.who : 'all', segments } : null;
    },
    start(room) {
      const ranked = connected(room).sort((a, b) => a.score - b.score); // furthest behind spins first
      const order = (stageOf(room).who === 'last' ? ranked.slice(0, 1) : ranked).map(p => p.id);
      room.phase = 'wheel';
      room.mini = { state: order.length ? 'ready' : 'done', order, turn: 0, spinner: order[0] || null, pick: -1, spinStart: 0, result: order.length ? '' : 'Nobody to spin', spun: {} };
      if (stageOf(room).who === 'host') Object.assign(room.mini, { state: 'pick', order: [], spinner: null, result: '' });
    },
    host(room, msg) {
      const m = room.mini, hostPicks = stageOf(room).who === 'host';
      if (msg.t === 'wheel:choose') {
        if (hostPicks && (m.state === 'pick' || m.state === 'done') && room.players.has(msg.pid)) Object.assign(m, { state: 'ready', spinner: msg.pid, pick: -1, result: '' });
      } else if (msg.t === 'wheel:finish') { if (hostPicks && (m.state === 'pick' || m.state === 'done')) nextStage(room); }
      else if (msg.t === 'wheel:spin') spin(room);
      else if (msg.t === 'wheel:target' && m.state === 'choose' && room.players.has(msg.pid) && msg.pid !== m.spinner) settle(room, msg.pid);
      else if (msg.t === 'wheel:next' && (m.state === 'done' || m.state === 'ready')) nextSpinner(room);
    },
    player(room, pid, msg) {
      const m = room.mini;
      if (pid !== m.spinner) return;
      if (msg.t === 'wheel:spin') spin(room);
      else if (msg.t === 'wheel:target' && m.state === 'choose' && room.players.has(msg.pid) && msg.pid !== pid) settle(room, msg.pid);
    },
    view(room, v) {
      const m = room.mini;
      v.wheel = {
        state: m.state, segments: stageOf(room).segments, spinner: m.spinner, hostPicks: stageOf(room).who === 'host', spun: m.spun, turn: m.turn, turns: m.order.length,
        pick: m.state === 'ready' ? -1 : m.pick, spinStart: m.spinStart, spinMs: SPIN_MS, result: m.state === 'done' ? m.result : '',
      };
    },
    restore(room) { const m = room.mini; if (m.state === 'spinning') after(room, Math.max(0, m.spinStart + SPIN_MS - Date.now()), () => landed(room)); },
    kicked(room, pid) { if (room.mini.spinner === pid) nextSpinner(room); },
  };

  /* ---------------- Bluff ---------------- */
  const freshBluff = () => ({ state: 'write', fakes: {}, votes: {}, options: [], shown: 0, truthful: {}, deadline: 0, total: 0 });
  function openWriting(room) {
    countdown(room, stageOf(room).writeSecs, () => openVoting(room));
  }
  function openVoting(room) {
    const m = room.mini, item = stageOf(room).questions[m.i];
    if (m.state !== 'write') return;
    // the same fake from two players becomes one option that pays them both
    const byText = new Map();
    for (const [pid, text] of Object.entries(m.fakes)) {
      const k = norm(text) || text;
      if (!byText.has(k)) byText.set(k, { text, authors: [], truth: false });
      byText.get(k).authors.push(pid);
    }
    m.options = shuffle([...byText.values(), { text: item.a, authors: [], truth: true }]).map((o, id) => ({ ...o, id }));
    m.state = 'vote';
    countdown(room, stageOf(room).voteSecs, () => openReveal(room));
  }
  function openReveal(room) {
    const m = room.mini;
    if (m.state !== 'vote') return;
    stopClock(room);
    m.state = 'reveal'; m.shown = 0;
  }
  const votersOf = (m, id) => Object.keys(m.votes).filter(pid => m.votes[pid] === id);
  const revealOrder = m => [...m.options].sort((a, b) => a.truth - b.truth || votersOf(m, a.id).length - votersOf(m, b.id).length); // the truth comes last
  const bluff = {
    name: 'Bluff',
    clean(s) {
      const questions = (Array.isArray(s.questions) ? s.questions : []).slice(0, 30).map(q => ({ q: str(q.q, 300).trim(), a: str(q.a, 80).trim() })).filter(q => q.q && q.a);
      return questions.length ? {
        type: 'bluff', questions, truthPoints: int(s.truthPoints, 0, 100000, 500), foolPoints: int(s.foolPoints, 0, 100000, 250),
        writeSecs: int(s.writeSecs, 0, 600, 60), voteSecs: int(s.voteSecs, 0, 600, 30),
      } : null;
    },
    start(room) { room.phase = 'bluff'; room.mini = { i: 0, ...freshBluff() }; openWriting(room); },
    host(room, msg) {
      const m = room.mini, stage = stageOf(room);
      if (msg.t === 'bluff:vote-now') openVoting(room);
      else if (msg.t === 'bluff:close') openReveal(room);
      else if (msg.t === 'bluff:reveal' && m.state === 'reveal' && m.shown < m.options.length) {
        const o = revealOrder(m)[m.shown++];
        for (const pid of votersOf(m, o.id)) {
          if (o.truth) addScore(room, room.players.get(pid), stage.truthPoints);
          else for (const author of o.authors) addScore(room, room.players.get(author), stage.foolPoints);
        }
      } else if (msg.t === 'bluff:next' && m.state === 'reveal' && m.shown >= m.options.length) {
        if (m.i + 1 < stage.questions.length) { Object.assign(m, freshBluff(), { i: m.i + 1 }); openWriting(room); }
        else nextStage(room);
      }
    },
    player(room, pid, msg) {
      const m = room.mini, item = stageOf(room).questions[m.i];
      if (msg.t === 'bluff:write' && m.state === 'write') {
        const text = str(msg.text, 80).trim();
        if (!text) return;
        if (norm(text) === norm(item.a)) { m.truthful[pid] = (m.truthful[pid] || 0) + 1; return; }
        delete m.truthful[pid];
        m.fakes[pid] = text;
        if (everyoneIn(room, m.fakes)) openVoting(room);
      } else if (msg.t === 'bluff:pick' && m.state === 'vote') {
        const o = m.options[+msg.id];
        if (!o || o.authors.includes(pid)) return;
        m.votes[pid] = o.id;
        if (everyoneIn(room, m.votes)) openReveal(room);
      }
    },
    view(room, v, role, pid) {
      const m = room.mini, stage = stageOf(room), item = stage.questions[m.i], host = role === 'host';
      const b = v.bluff = {
        state: m.state, index: m.i, count: stage.questions.length, q: item.q, truthPoints: stage.truthPoints, foolPoints: stage.foolPoints,
        deadline: m.deadline, total: m.total, submitted: Object.keys(m.fakes), voted: Object.keys(m.votes),
        mine: pid ? m.fakes[pid] || '' : '', tooTrue: !!(pid && m.truthful[pid]), myVote: pid && m.votes[pid] !== undefined ? m.votes[pid] : null,
      };
      if (m.state === 'vote') b.options = m.options.map(o => ({ id: o.id, text: o.text, own: !!pid && o.authors.includes(pid) }));
      if (m.state === 'reveal') {
        b.left = m.options.length - m.shown;
        b.shown = revealOrder(m).slice(0, m.shown).map(o => ({ text: o.text, truth: o.truth, authors: o.authors, voters: votersOf(m, o.id) }));
      }
      if (host) { b.answer = item.a; b.fakes = m.fakes; }
    },
    restore(room) {
      const m = room.mini;
      if (m.deadline) after(room, Math.max(0, m.deadline - Date.now()), () => (m.state === 'write' ? openVoting(room) : openReveal(room)));
    },
  };

  /* ---------------- Timeline ---------------- */
  function freshOrder(puzzle) {
    const items = shuffle(puzzle.items.map((x, i) => i));
    if (items.length > 1 && items.every((x, i) => x === i)) items.reverse(); // never start already solved
    return { state: 'order', mix: items, answers: {}, shown: 0, earned: {}, deadline: 0, total: 0 };
  }
  function lockOrders(room) {
    const m = room.mini;
    if (m.state !== 'order') return;
    stopClock(room);
    m.state = 'reveal'; m.shown = 0;
  }
  // ids are positions in the shuffled list, so they give nothing away
  const rightId = (m, place) => m.mix.indexOf(place);
  const placedRight = (m, place) => Object.keys(m.answers).filter(pid => m.answers[pid][place] === rightId(m, place));
  const timeline = {
    name: 'Timeline',
    clean(s) {
      const puzzles = (Array.isArray(s.puzzles) ? s.puzzles : []).slice(0, 20).map(p => ({
        title: str(p.title, 200).trim() || 'Put these in order',
        items: (Array.isArray(p.items) ? p.items : []).slice(0, 8).map(x => ({ text: str(x.text, 80).trim(), detail: str(x.detail, 40).trim() })).filter(x => x.text),
      })).filter(p => p.items.length > 1);
      return puzzles.length ? { type: 'timeline', puzzles, per: int(s.per, 0, 100000, 200), bonus: int(s.bonus, 0, 100000, 200), seconds: int(s.seconds, 0, 600, 60) } : null;
    },
    start(room) {
      const stage = stageOf(room);
      room.phase = 'timeline';
      room.mini = { i: 0, ...freshOrder(stage.puzzles[0]) };
      countdown(room, stage.seconds, () => lockOrders(room));
    },
    host(room, msg) {
      const m = room.mini, stage = stageOf(room), puzzle = stage.puzzles[m.i];
      if (msg.t === 'timeline:lock') lockOrders(room);
      else if (msg.t === 'timeline:reveal' && m.state === 'reveal' && m.shown < puzzle.items.length) {
        const place = m.shown++;
        const award = (pid, n) => { m.earned[pid] = (m.earned[pid] || 0) + addScore(room, room.players.get(pid), n); };
        placedRight(m, place).forEach(pid => award(pid, stage.per));
        if (m.shown === puzzle.items.length) {
          Object.keys(m.answers).filter(pid => puzzle.items.every((x, i) => m.answers[pid][i] === rightId(m, i))).forEach(pid => award(pid, stage.bonus));
        }
      } else if (msg.t === 'timeline:next' && m.state === 'reveal' && m.shown >= puzzle.items.length) {
        if (m.i + 1 < stage.puzzles.length) {
          Object.assign(m, freshOrder(stage.puzzles[m.i + 1]), { i: m.i + 1 });
          countdown(room, stage.seconds, () => lockOrders(room));
        } else nextStage(room);
      }
    },
    player(room, pid, msg) {
      const m = room.mini, n = m.mix.length;
      if (msg.t !== 'timeline:order' || m.state !== 'order' || !Array.isArray(msg.order)) return;
      const order = msg.order.map(Number);
      if (order.length !== n || new Set(order).size !== n || !order.every(x => Number.isInteger(x) && x >= 0 && x < n)) return;
      m.answers[pid] = order;
      if (everyoneIn(room, m.answers)) lockOrders(room);
    },
    view(room, v, role, pid) {
      const m = room.mini, stage = stageOf(room), puzzle = stage.puzzles[m.i], host = role === 'host';
      v.timeline = {
        state: m.state, index: m.i, count: stage.puzzles.length, title: puzzle.title, per: stage.per, bonus: stage.bonus,
        deadline: m.deadline, total: m.total, submitted: Object.keys(m.answers),
        items: m.mix.map((original, id) => ({ id, text: puzzle.items[original].text })),
        mine: pid ? m.answers[pid] || null : null,
        places: puzzle.items.length,
        shown: m.state === 'reveal' ? puzzle.items.slice(0, m.shown).map((x, i) => ({ text: x.text, detail: x.detail, right: placedRight(m, i) })) : [],
        earned: m.earned,
      };
      if (host) v.timeline.solution = puzzle.items;
    },
    restore(room) { const m = room.mini; if (m.state === 'order' && m.deadline) after(room, Math.max(0, m.deadline - Date.now()), () => lockOrders(room)); },
  };

  /* ---------------- Survey Showdown (a family-feud style board) ----------------
     Two sides face off, the winner plays the survey board, three strikes hand the round to a steal.
     Every answer is spoken; the host taps the survey answer it matches. */
  const sides = room => [...room.players.keys()];
  const freshRound = (room, i) => {
    const ids = sides(room), n = ids.length, stage = stageOf(room);
    const pair = n === 2 ? ids.slice() : n > 2 ? [ids[(2 * i) % n], ids[(2 * i + 1) % n]] : [];
    return {
      state: n >= 3 ? 'pick' : n === 2 ? 'faceoff' : 'play', pair, buzzer: null, turn: null, faceAns: {},
      flip: stage.questions[i].answers.map(() => 0), bank: 0, strikes: 0, control: n === 1 ? ids[0] : null, stealer: null, winner: null, award: 0,
    };
  };
  const rival = (m, id) => m.pair.find(x => x !== id) || null;
  function flipAnswer(room, idx) { // a survey answer was found: it goes on the board and into the bank
    const m = room.mini, q = stageOf(room).questions[m.i];
    if (idx < 0 || idx >= q.answers.length || m.flip[idx]) return false;
    m.flip[idx] = 1; m.bank += q.answers[idx].points;
    return true;
  }
  function endRound(room, winner) {
    const m = room.mini, stage = stageOf(room), q = stage.questions[m.i];
    m.state = 'done'; m.winner = winner; m.award = winner ? m.bank * q.mult * stage.scale : 0;
    if (winner) addScore(room, room.players.get(winner), m.award);
  }
  function takeControl(room, id) {
    const m = room.mini;
    m.control = id; m.turn = null;
    if (m.flip.every(Boolean)) return endRound(room, id);
    m.state = stageOf(room).passOrPlay ? 'choice' : 'play';
  }
  function faceOffAnswer(room, idx) {
    const m = room.mini, who = m.turn;
    if (!who) return;
    const got = flipAnswer(room, idx) ? idx : -1, rank = x => (x >= 0 ? x : Infinity);
    m.faceAns[who] = got;
    if (Object.keys(m.faceAns).length === 1) {
      if (got === 0) return takeControl(room, who); // the top answer wins it outright
      m.turn = rival(m, who);
      return;
    }
    const mine = rank(got), theirs = rank(m.faceAns[rival(m, who)]);
    if (mine < theirs) takeControl(room, who);
    else if (theirs < mine) takeControl(room, rival(m, who));
    else { m.state = 'tie'; m.turn = null; }
  }
  const feud = {
    name: 'Survey Showdown',
    label: s => s.name || 'Survey Showdown',
    clean(s) {
      const questions = (Array.isArray(s.questions) ? s.questions : []).slice(0, 20).map(q => ({
        q: str(q.q, 300).trim(), mult: int(q.mult, 1, 5, 1),
        // ranked by points, so the biggest answer is number one
        answers: (Array.isArray(q.answers) ? q.answers : []).slice(0, 8).map((a, i) => ({ text: str(a.text, 80).trim(), points: int(a.points, 0, 1000, 0), i }))
          .filter(a => a.text).sort((a, b) => b.points - a.points || a.i - b.i).map(({ text, points }) => ({ text, points })),
      })).filter(q => q.q && q.answers.length);
      return questions.length ? { type: 'feud', name: str(s.name, 40).trim(), scale: int(s.scale, 0, 100000, 1), strikes: int(s.strikes, 1, 6, 3), passOrPlay: s.passOrPlay !== false, questions } : null;
    },
    start(room) {
      room.phase = 'feud';
      room.mini = { i: 0, ...freshRound(room, 0) };
    },
    host(room, msg) {
      const m = room.mini, stage = stageOf(room), q = stage.questions[m.i], idx = int(msg.qi, -1, q.answers.length - 1, -1);
      switch (msg.t) {
        case 'feud:togglepair': {
          if (m.state !== 'pick' || !room.players.has(msg.pid)) return;
          m.pair = m.pair.includes(msg.pid) ? m.pair.filter(x => x !== msg.pid) : [...m.pair, msg.pid].slice(-2);
          break;
        }
        case 'feud:go': if (m.state === 'pick' && m.pair.length === 2) m.state = 'faceoff'; break;
        case 'feud:buzzfor': if (m.state === 'faceoff' && !m.buzzer && m.pair.includes(msg.pid)) { m.buzzer = msg.pid; m.turn = msg.pid; } break;
        case 'feud:match':
          if (m.state === 'faceoff') faceOffAnswer(room, idx);
          else if (m.state === 'play') {
            if (!flipAnswer(room, idx)) return;
            if (m.flip.every(Boolean)) endRound(room, m.control);
          } else if (m.state === 'steal') {
            if (idx >= 0 && flipAnswer(room, idx)) endRound(room, m.stealer); else endRound(room, m.control);
          }
          break;
        case 'feud:strike':
          if (m.state === 'faceoff') faceOffAnswer(room, -1);
          else if (m.state === 'play') {
            m.strikes++;
            if (m.strikes >= stage.strikes) {
              const rival1 = rival(m, m.control);
              if (rival1) { m.state = 'steal'; m.stealer = rival1; } else endRound(room, null);
            }
          } else if (m.state === 'steal') endRound(room, m.control);
          break;
        case 'feud:control': if (m.state === 'tie' && m.pair.includes(msg.pid)) takeControl(room, msg.pid); break;
        case 'feud:play': if (m.state === 'choice') m.state = 'play'; break;
        case 'feud:pass': if (m.state === 'choice') { m.control = rival(m, m.control) || m.control; m.state = 'play'; } break;
        case 'feud:reveal': if (m.state === 'done') m.flip = m.flip.map(f => f || 2); break;
        case 'feud:next':
          if (m.state !== 'done') return;
          if (m.i + 1 < stage.questions.length) Object.assign(m, freshRound(room, m.i + 1), { i: m.i + 1 });
          else nextStage(room);
          break;
      }
    },
    player(room, pid, msg) {
      const m = room.mini;
      if (msg.t === 'buzz' && m.state === 'faceoff' && !m.buzzer && m.pair.includes(pid)) { m.buzzer = pid; m.turn = pid; }
    },
    kicked(room, pid) {
      const m = room.mini;
      if (m.pair.includes(pid) || m.control === pid || m.stealer === pid || m.winner === pid) Object.assign(m, freshRound(room, m.i));
    },
    view(room, v, role) {
      const m = room.mini, stage = stageOf(room), q = stage.questions[m.i], host = role === 'host';
      v.feud = {
        index: m.i, count: stage.questions.length, name: stage.name, mult: q.mult, scale: stage.scale, maxStrikes: stage.strikes, passOrPlay: stage.passOrPlay,
        state: m.state, pair: m.pair, buzzer: m.buzzer, turn: m.turn, control: m.control, stealer: m.stealer, strikes: m.strikes, bank: m.bank,
        winner: m.winner, award: m.award, faceAns: m.faceAns, q: m.state === 'pick' && !host ? '' : q.q,
        board: q.answers.map((a, i) => ({ flip: m.flip[i], text: host || m.flip[i] ? a.text : null, points: host || m.flip[i] ? a.points : null })),
      };
    },
  };

  /* ---------------- Money Ladder (a climb-the-prizes quiz board) ----------------
     One player sits in the hot seat and climbs a ladder of multiple choice questions.
     Lifelines: 50:50, ask the audience (the other players vote), phone a friend (one of them). */
  const LIFE_MS = { audience: 20000, friend: 30000 };
  const audienceOf = room => connected(room).filter(p => p.id !== room.mini.contestant);
  const climbed = (stage, upTo) => (upTo > 0 ? stage.questions[upTo - 1].prize : 0);         // walking away
  const safety = (stage, upTo) => { for (let j = upTo - 1; j >= 0; j--) if (stage.questions[j].safe) return stage.questions[j].prize; return 0; }; // a wrong answer
  function ladderClock(room) {
    const m = room.mini, secs = stageOf(room).seconds;
    clearTimeout(room.timer);
    m.total = secs * 1000; m.deadline = secs ? Date.now() + m.total : 0;
    if (secs) after(room, m.total, () => timeUp(room));
  }
  function ask(room) { // the next question
    const m = room.mini;
    Object.assign(m, { state: 'question', selected: -1, hidden: [], result: null, poll: null, advice: null });
    ladderClock(room);
  }
  function judge(room, timedOut) {
    const m = room.mini, q = stageOf(room).questions[m.i];
    clearTimeout(room.timer); m.deadline = 0;
    m.result = timedOut ? 'timeout' : m.selected === q.correct ? 'right' : 'wrong';
    m.state = 'revealed';
  }
  function timeUp(room) {
    const m = room.mini;
    if (m.state === 'question') judge(room, m.selected < 0);
  }
  function finish(room, amount, how) {
    const m = room.mini;
    clearTimeout(room.timer); m.deadline = 0;
    m.state = 'over'; m.prize = amount; m.how = how;
    addScore(room, room.players.get(m.contestant), amount);
  }
  function simulatedPoll(room) { // nobody to ask: a believable crowd that is right more often on easy questions
    const m = room.mini, stage = stageOf(room), q = stage.questions[m.i], ease = 1 - m.i / Math.max(1, stage.questions.length);
    const w = [0, 1, 2, 3].map(i => (m.hidden.includes(i) ? 0 : i === q.correct ? 35 + 50 * ease + Math.random() * 10 : 5 + Math.random() * 25));
    const sum = w.reduce((a, b) => a + b, 0), pct = w.map(x => Math.round((100 * x) / sum));
    pct[q.correct] += 100 - pct.reduce((a, b) => a + b, 0);
    return pct;
  }
  function closePoll(room) {
    const m = room.mini, votes = Object.values(m.audience.votes), counts = [0, 0, 0, 0];
    votes.forEach(v => counts[v]++);
    m.poll = votes.length ? { pct: counts.map(c => Math.round((100 * c) / votes.length)), votes: votes.length, simulated: false } : { pct: simulatedPoll(room), votes: 0, simulated: true };
    m.audience = null; m.used.audience = true;
    ask2(room);
  }
  function closeCall(room) {
    const m = room.mini;
    m.advice = { pid: m.friend.pid, pick: m.friend.pick };
    m.friend = null; m.used.friend = true;
    ask2(room);
  }
  function ask2(room) { room.mini.state = 'question'; ladderClock(room); } // back to the question after a lifeline
  function useLifeline(room, kind) {
    const m = room.mini, stage = stageOf(room), q = stage.questions[m.i];
    if (m.state !== 'question' || !stage.lifelines[kind] || m.used[kind]) return;
    if (kind === 'fifty') {
      const wrong = [0, 1, 2, 3].filter(x => x !== q.correct && !m.hidden.includes(x));
      m.hidden = [...m.hidden, ...shuffle(wrong).slice(0, 2)];
      if (m.hidden.includes(m.selected)) m.selected = -1;
      m.used.fifty = true;
    } else if (kind === 'audience') {
      clearTimeout(room.timer); m.deadline = 0;
      if (!audienceOf(room).length) { m.audience = { votes: {} }; return closePoll(room); }
      m.state = 'audience'; m.audience = { votes: {}, deadline: Date.now() + LIFE_MS.audience, total: LIFE_MS.audience };
      after(room, LIFE_MS.audience, () => closePoll(room));
    } else if (kind === 'friend') {
      if (!audienceOf(room).length) return;
      clearTimeout(room.timer); m.deadline = 0;
      m.state = 'friend_pick';
    }
  }
  function callFriend(room, pid) {
    const m = room.mini;
    if (m.state !== 'friend_pick' || pid === m.contestant || !room.players.has(pid)) return;
    m.state = 'friend'; m.friend = { pid, pick: -1, deadline: Date.now() + LIFE_MS.friend, total: LIFE_MS.friend };
    after(room, LIFE_MS.friend, () => closeCall(room));
  }
  const ladder = {
    name: 'Money Ladder',
    label: s => s.name || 'Money Ladder',
    clean(s) {
      const questions = (Array.isArray(s.questions) ? s.questions : []).slice(0, 30).map(q => ({
        q: str(q.q, 300).trim(), options: [0, 1, 2, 3].map(i => str((q.options || [])[i], 100).trim()),
        correct: int(q.correct, 0, 3, 0), prize: int(q.prize, 0, 1e9, 0), safe: !!q.safe,
      })).filter(q => q.q && q.options.every(Boolean));
      const life = s.lifelines || {};
      return questions.length ? {
        type: 'ladder', name: str(s.name, 40).trim(), seconds: int(s.seconds, 0, 300, 0), walk: s.walk !== false,
        lifelines: { fifty: life.fifty !== false, audience: life.audience !== false, friend: life.friend !== false }, questions,
      } : null;
    },
    start(room) {
      room.phase = 'ladder';
      room.mini = { state: 'pick', contestant: null, i: 0, selected: -1, hidden: [], used: {}, result: null, poll: null, advice: null, audience: null, friend: null, prize: 0, how: '', deadline: 0, total: 0 };
      if (room.players.size === 1) { room.mini.contestant = [...room.players.keys()][0]; ask(room); }
    },
    host(room, msg) {
      const m = room.mini, stage = stageOf(room);
      switch (msg.t) {
        case 'ladder:start': if (m.state === 'pick' && room.players.has(msg.pid)) { m.contestant = msg.pid; ask(room); } break;
        case 'ladder:next':
          if (m.state !== 'revealed') return;
          if (m.result !== 'right') finish(room, safety(stage, m.i), 'lost');
          else if (m.i + 1 >= stage.questions.length) finish(room, stage.questions[m.i].prize, 'won');
          else { m.i++; ask(room); }
          break;
        case 'ladder:reveal': if (m.state === 'locked') judge(room); break;
        case 'ladder:close': if (m.state === 'audience') closePoll(room); else if (m.state === 'friend') closeCall(room); break;
        case 'ladder:friendpick': callFriend(room, msg.pid); break;
        case 'ladder:done': if (m.state === 'over') nextStage(room); break;
        case 'ladder:fifty': case 'ladder:audience': case 'ladder:friend': useLifeline(room, msg.t.slice(7)); break; // the host can use one for them
        default: ladder.act(room, msg);
      }
    },
    // what the player in the hot seat (or the host for them) can do
    act(room, msg) {
      const m = room.mini, stage = stageOf(room);
      switch (msg.t) {
        case 'ladder:select': {
          const qi = int(msg.qi, 0, 3, -1);
          if (m.state === 'question' && qi >= 0 && !m.hidden.includes(qi)) m.selected = qi;
          break;
        }
        case 'ladder:lock': if (m.state === 'question' && m.selected >= 0) { clearTimeout(room.timer); m.deadline = 0; m.state = 'locked'; } break;
        case 'ladder:walk': if (m.state === 'question' && stage.walk) finish(room, climbed(stage, m.i), 'walked'); break;
        case 'ladder:life': useLifeline(room, msg.kind); break;
      }
    },
    player(room, pid, msg) {
      const m = room.mini;
      if (pid === m.contestant) {
        if (msg.t === 'ladder:friendpick') callFriend(room, msg.pid);
        else ladder.act(room, msg);
      }
      if (msg.t === 'ladder:vote') {
        const qi = int(msg.qi, 0, 3, -1);
        if (qi < 0 || m.hidden.includes(qi)) return;
        if (m.state === 'audience' && pid !== m.contestant) {
          m.audience.votes[pid] = qi;
          if (audienceOf(room).every(p => m.audience.votes[p.id] !== undefined)) closePoll(room);
        } else if (m.state === 'friend' && m.friend.pid === pid) { m.friend.pick = qi; closeCall(room); }
      }
    },
    kicked(room, pid) {
      const m = room.mini, stage = stageOf(room);
      if (pid === m.contestant && m.state !== 'over' && m.state !== 'pick') finish(room, climbed(stage, m.i), 'left');
      else if (pid === m.contestant && m.state === 'pick') m.contestant = null;
      else if (m.state === 'friend' && m.friend && m.friend.pid === pid) closeCall(room);
      else if (m.state === 'audience' && m.audience) { delete m.audience.votes[pid]; if (audienceOf(room).every(p => m.audience.votes[p.id] !== undefined)) closePoll(room); }
    },
    restore(room) {
      const m = room.mini, left = d => Math.max(0, d - Date.now());
      if (m.state === 'question' && m.deadline) after(room, left(m.deadline), () => timeUp(room));
      else if (m.state === 'audience' && m.audience) after(room, left(m.audience.deadline), () => closePoll(room));
      else if (m.state === 'friend' && m.friend) after(room, left(m.friend.deadline), () => closeCall(room));
    },
    view(room, v, role, pid) {
      const m = room.mini, stage = stageOf(room), q = stage.questions[m.i], host = role === 'host';
      const showQ = m.state !== 'pick' && m.state !== 'over';
      const others = audienceOf(room);
      v.ladder = {
        state: m.state, contestant: m.contestant, index: m.i, count: stage.questions.length, name: stage.name, walk: stage.walk, seconds: stage.seconds,
        lifelines: stage.lifelines, used: m.used, prize: q.prize, safe: q.safe,
        steps: stage.questions.map(x => ({ prize: x.prize, safe: x.safe })),
        walkPrize: climbed(stage, m.i), fallPrize: safety(stage, m.i),
        q: showQ ? q.q : '', options: showQ ? q.options : [], hidden: m.hidden, selected: m.selected, result: m.result,
        correct: host || m.state === 'revealed' ? q.correct : undefined,
        poll: m.poll, advice: m.advice, deadline: m.deadline, total: m.total,
        audience: m.audience ? { deadline: m.audience.deadline, total: m.audience.total, voted: Object.keys(m.audience.votes).length, of: others.length } : null,
        friend: m.friend ? { pid: m.friend.pid, deadline: m.friend.deadline, total: m.friend.total } : null,
        myVote: pid && m.audience ? (m.audience.votes[pid] ?? null) : null,
        canCall: others.length > 0, how: m.how, won: m.prize,
      };
    },
  };

  return { song, money, blank, wheel, bluff, timeline, feud, ladder };
};
});
