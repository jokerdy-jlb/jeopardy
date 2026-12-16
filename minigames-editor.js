/* The maker's forms for each minigame. A new minigame adds one entry here:
   name, blank(), fix(saved), render(stage), input(stage, el), click(stage, el), problems(stage, where) */
(function () {
  const UI = window.UI, { esc } = UI;
  const str = v => String(v == null ? '' : v);
  const num = (v, d) => (Number.isFinite(+v) && str(v).trim() !== '' ? +v : d);
  const videoId = url => {
    const s = str(url).trim();
    const m = s.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/) || s.match(/^([\w-]{11})$/);
    return m ? m[1] : '';
  };
  const field = (label, html, span) => `<div${span ? ' style="grid-column: span ' + span + '"' : ''}><label>${label}</label>${html}</div>`;
  const text = (attrs, value, max) => `<input ${attrs} value="${esc(value)}" maxlength="${max}">`;
  const number = (attrs, value, min, max) => `<input type="number" ${attrs} value="${value}" min="${min}" max="${max}" step="1">`;
  const select = (attrs, value, options) => `<select ${attrs}>${options.map(([v, l]) => `<option value="${v}" ${v === value ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  const x = (act, attrs, title) => `<button type="button" class="small ghost" data-act="${act}" ${attrs} title="${title}">✕</button>`;

  const final = {
    name: 'Final Jeopardy',
    blank: () => ({ type: 'final', cat: '', q: '', a: '' }),
    fix: s => ({ type: 'final', cat: str(s.cat), q: str(s.q), a: str(s.a) }),
    render: s => `<div class="grid2">${field('Category', text('data-f="cat"', s.cat, 40))}${field('Clue', text('data-f="q"', s.q, 600), 2)}${field('Answer', text('data-f="a"', s.a, 300))}</div>`,
    input(s, el) { s[el.dataset.f] = el.value; },
    problems: (s, where) => ({ warn: s.q.trim() ? [] : [where + ' has no clue, so it will be skipped.'], block: [] }),
  };

  /* ---------------- Guess the Song ---------------- */
  const blankSong = () => ({ url: '', answer: '', points: 200, start: 0 });
  const linkNote = url => (!url.trim() ? '' : videoId(url) ? '<span style="color:var(--good)">✔ YouTube video found</span>' : '<span style="color:var(--bad)">✘ not a YouTube video link</span>');
  const song = {
    name: 'Guess the Song',
    blank: () => ({ type: 'song', mode: 'buzz', playSecs: 20, songs: [blankSong()] }),
    fix: s => ({
      type: 'song', mode: s.mode === 'guess' ? 'guess' : 'buzz', playSecs: num(s.playSecs, 20),
      songs: (s.songs && s.songs.length ? s.songs : [blankSong()]).map(o => ({ url: str(o.url), answer: str(o.answer), points: num(o.points, 200), start: num(o.start, 0) })),
    }),
    render: s => `<div class="grid2">
        ${field('How players answer', select('data-f="mode" data-redraw', s.mode, [['buzz', 'Buzz in while it plays'], ['guess', 'Everyone types a guess after a clip']]), 2)}
        ${s.mode === 'guess' ? field('Clip length (seconds, 0 = until you stop it)', number('data-f="playSecs"', s.playSecs, 0, 600)) : ''}
      </div>
      <p class="muted">A wrong buzz costs the song’s points. Wrong typed guesses cost nothing. You judge who is right.</p>
      ${s.songs.map((o, i) => `<div class="item"><div class="grid2">
        ${field('YouTube link', text(`data-f="url" data-i="${i}" placeholder="https://youtu.be/…"`, o.url, 200) + `<small id="ln-${i}">${linkNote(o.url)}</small>`, 2)}
        ${field('Answer (shown to you)', text(`data-f="answer" data-i="${i}" placeholder="Title – artist"`, o.answer, 200), 2)}
        ${field('Points', number(`data-f="points" data-i="${i}"`, o.points, 0, 100000))}
        ${field('Start at (seconds)', number(`data-f="start" data-i="${i}"`, o.start, 0, 36000))}
      </div>${s.songs.length > 1 ? x('delSong', `data-i="${i}"`, 'Remove song') : ''}</div>`).join('')}
      <button type="button" class="ghost small" data-act="addSong">＋ Add song</button>`,
    input(s, el) {
      const f = el.dataset.f, i = el.dataset.i;
      if (i === undefined) { s[f] = f === 'playSecs' ? num(el.value, 0) : el.value; return; }
      s.songs[i][f] = f === 'url' || f === 'answer' ? el.value : num(el.value, 0);
      if (f === 'url') document.getElementById('ln-' + i).innerHTML = linkNote(el.value);
    },
    click(s, el) {
      if (el.dataset.act === 'addSong' && s.songs.length < 40) s.songs.push(blankSong());
      if (el.dataset.act === 'delSong') s.songs.splice(+el.dataset.i, 1);
    },
    problems(s, where) {
      const good = s.songs.filter(o => videoId(o.url)), bad = s.songs.filter(o => o.url.trim() && !videoId(o.url)).length;
      const warn = [];
      if (!good.length) warn.push(where + ' has no working YouTube link, so it will be skipped.');
      else if (bad) warn.push(where + ': ' + bad + ' link(s) aren’t YouTube videos and will be skipped.');
      if (good.some(o => !o.answer.trim())) warn.push(where + ' has songs without an answer written down.');
      return { warn, block: [] };
    },
  };

  /* ---------------- Fast Money ---------------- */
  const blankAnswer = () => ({ text: '', points: 0 });
  const blankQuestion = () => ({ q: '', answers: [blankAnswer(), blankAnswer(), blankAnswer(), blankAnswer()] });
  const used = q => q.answers.filter(a => a.text.trim());
  const sum = q => used(q).reduce((t, a) => t + a.points, 0);
  const isBlank = q => !q.q.trim() && !used(q).length;
  const total = q => {
    const n = sum(q);
    return isBlank(q) ? '<span class="muted">Empty: will be skipped</span>' : n === 100 ? '<span style="color:var(--good)">✔ Total 100</span>' : `<span style="color:var(--bad)">Total ${n}: must be exactly 100</span>`;
  };
  const money = {
    name: 'Fast Money',
    blank: () => ({ type: 'money', mode: 'typed', who: 'top2', seconds: 30, scoring: 'multiply', multiplier: 10, prize: 1000, questions: Array.from({ length: 5 }, blankQuestion) }),
    fix: s => ({
      type: 'money', mode: s.mode === 'host' ? 'host' : 'typed', who: s.who === 'all' ? 'all' : 'top2', seconds: num(s.seconds, 30),
      scoring: s.scoring === 'prize' ? 'prize' : 'multiply', multiplier: num(s.multiplier, 10), prize: num(s.prize, 1000),
      questions: (s.questions && s.questions.length ? s.questions : [blankQuestion()]).map(q => ({ q: str(q.q), answers: (q.answers || []).map(a => ({ text: str(a.text), points: num(a.points, 0) })) })),
    }),
    render: s => `<div class="grid2">
        ${field('Answers are entered by', select('data-f="mode"', s.mode, [['typed', 'Players, on their own device'], ['host', 'You, as they say them']]))}
        ${field('Who plays', select('data-f="who"', s.who, [['top2', 'Two highest scores'], ['all', 'All players']]))}
        ${field('Seconds per turn (0 = no limit)', number('data-f="seconds"', s.seconds, 0, 600))}
        ${field('Scoring', select('data-f="scoring" data-redraw', s.scoring, [['multiply', 'Points × multiplier added to scores'], ['prize', 'Top scorer wins a prize']]))}
        ${s.scoring === 'multiply' ? field('Multiplier ($ per point)', number('data-f="multiplier"', s.multiplier, 1, 1000)) : field('Prize ($)', number('data-f="prize"', s.prize, 0, 100000))}
      </div>
      <p class="muted">Each question’s points must add up to exactly 100.</p>
      ${s.questions.map((q, i) => `<div class="item">
        <div class="row" style="flex-wrap:nowrap">${text(`class="grow" data-f="q" data-i="${i}" placeholder="Question ${i + 1}: Name something…"`, q.q, 300)}${s.questions.length > 1 ? x('delQ', `data-i="${i}"`, 'Remove question') : ''}</div>
        ${q.answers.map((a, j) => `<div class="row ans-row">${text(`class="grow" data-f="text" data-i="${i}" data-j="${j}" placeholder="Survey answer"`, a.text, 80)}${number(`data-f="points" data-i="${i}" data-j="${j}" aria-label="Points"`, a.points, 0, 100)}${x('delA', `data-i="${i}" data-j="${j}"`, 'Remove answer')}</div>`).join('')}
        <div class="row" style="margin-top:6px"><button type="button" class="ghost small" data-act="addA" data-i="${i}" ${q.answers.length >= 12 ? 'disabled' : ''}>＋ Answer</button><b id="tot-${i}">${total(q)}</b></div>
      </div>`).join('')}
      <button type="button" class="ghost small" data-act="addQ" ${s.questions.length >= 10 ? 'disabled' : ''}>＋ Add question</button>`,
    input(s, el) {
      const f = el.dataset.f, i = el.dataset.i, j = el.dataset.j;
      if (i === undefined) { s[f] = ['seconds', 'multiplier', 'prize'].includes(f) ? num(el.value, 0) : el.value; return; }
      if (j === undefined) s.questions[i].q = el.value;
      else s.questions[i].answers[j][f] = f === 'points' ? Math.max(0, Math.round(num(el.value, 0))) : el.value;
      document.getElementById('tot-' + i).innerHTML = total(s.questions[i]);
    },
    click(s, el) {
      const { act, i, j } = el.dataset;
      if (act === 'addQ') s.questions.push(blankQuestion());
      if (act === 'delQ') s.questions.splice(+i, 1);
      if (act === 'addA') s.questions[i].answers.push(blankAnswer());
      if (act === 'delA') s.questions[i].answers.splice(+j, 1);
    },
    problems(s, where) {
      const block = [];
      s.questions.forEach((q, i) => {
        if (isBlank(q)) return;
        const at = where + ', question ' + (i + 1);
        if (!q.q.trim() || !used(q).length) block.push(at + ' needs both a question and answers.');
        else if (sum(q) !== 100) block.push(at + ': the points add up to ' + sum(q) + ', not 100.');
      });
      return { block, warn: s.questions.every(isBlank) ? [where + ' has no questions, so it will be skipped.'] : [] };
    },
  };

  window.MiniEditors = { final, song, money };
})();
