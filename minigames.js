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
return function createMinigames({ clamp, str, push, nextStage, addScore }) {
  const int = (v, lo, hi, dflt) => (v !== null && v !== undefined && Number.isFinite(+v) && String(v).trim() !== '' ? clamp(Math.round(+v), lo, hi) : dflt);
  const stageOf = room => room.board.stages[room.stage];
  const connected = room => [...room.players.values()].filter(p => p.conn);
  const lose = (stage, value) => Math.round((value * (stage.penalty ?? 100)) / 100);
  // Run fn after ms, if the game is still on the same stage
  function after(room, ms, fn) {
    clearTimeout(room.timer);
    room.timer = setTimeout(() => { fn(); push(room); }, ms);
  }

  /* ---------------- Guess the Song ---------------- */
  const videoId = url => {
    const s = String(url || '').trim();
    const m = s.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/) || s.match(/^([\w-]{11})$/);
    return m ? m[1] : '';
  };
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
        video: videoId(x.url), url: str(x.url, 200), answer: str(x.answer, 200),
        points: int(x.points, 0, 100000, 200), start: int(x.start, 0, 36000, 0),
      })).filter(x => x.video);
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
    view(room, v, role, pid) {
      const m = room.mini, stage = stageOf(room), item = stage.songs[m.i], host = role === 'host', open = host || m.state === 'answer';
      // The video is only sent to devices that have to play it
      const hears = host || (role === 'player' && room.settings.songOnPlayers);
      v.song = {
        index: m.i, count: stage.songs.length, mode: stage.mode, points: item.points, penalty: lose(stage, item.points), state: m.state,
        playing: m.playing, playedMs: m.playedMs, since: m.since, start: item.start, playSecs: m.playSecs, deadline: m.deadline, total: m.total,
        buzzer: m.buzzer, tried: m.tried, result: m.result,
        video: hears ? item.video : undefined,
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

  return { song, money, blank };
};
});
