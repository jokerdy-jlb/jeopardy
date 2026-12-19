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
  const penaltyField = (label, s) => field(label, number('data-f="penalty"', s.penalty, 0, 200));
  const x = (act, attrs, title) => `<button type="button" class="small ghost" data-act="${act}" ${attrs} title="${title}">✕</button>`;

  const final = {
    name: 'Final Jeopardy',
    blank: () => ({ type: 'final', cat: '', q: '', a: '', floor: 0 }),
    fix: s => ({ type: 'final', cat: str(s.cat), q: str(s.q), a: str(s.a), floor: num(s.floor, 0) }),
    render: s => `<div class="grid2">${field('Category', text('data-f="cat"', s.cat, 40))}${field('Clue', text('data-f="q"', s.q, 600), 2)}${field('Answer', text('data-f="a"', s.a, 300))}${field('Anyone may wager up to ($), even with less', number('data-f="floor"', s.floor, 0, 1000000), 2)}</div>`,
    input(s, el) { s[el.dataset.f] = el.dataset.f === 'floor' ? num(el.value, 0) : el.value; },
    problems: (s, where) => ({ warn: s.q.trim() ? [] : [where + ' has no clue, so it will be skipped.'], block: [] }),
  };

  /* ---------------- Guess the Song ---------------- */
  const blankSong = () => ({ source: 'youtube', url: '', file: '', fileName: '', answer: '', points: 200, start: 0 });
  const SOUND_TYPES = { mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', weba: 'audio/webm', webm: 'audio/webm' };
  const megabytes = chars => (chars * 0.75 / 1e6).toFixed(1) + ' MB';
  const ready = o => (o.source === 'file' ? !!o.file : !!videoId(o.url));
  // Reads a sound file into the game, after checking this browser can actually play it
  async function readSound(file) {
    const ext = file.name.split('.').pop().toLowerCase();
    // Windows calls some .ogg files "video" or "application", so go by the extension then
    const type = file.type.startsWith('audio/') ? file.type : SOUND_TYPES[ext];
    if (!type) throw new Error('That is not a sound file. Try an MP3.');
    if (file.size > 10e6) throw new Error('That file is too big (limit 10 MB).');
    const data = await new Promise((done, fail) => {
      const r = new FileReader();
      r.onload = () => done('data:' + type + ';base64,' + String(r.result).split(',')[1]);
      r.onerror = () => fail(new Error('Could not read that file.'));
      r.readAsDataURL(file);
    });
    await new Promise((done, fail) => {
      const a = new Audio();
      a.onloadedmetadata = done;
      a.onerror = () => fail(new Error('This browser can’t play that file. Try an MP3.'));
      setTimeout(done, 8000);
      a.src = data;
    });
    return data;
  }
  // "Test" in the maker: one song at a time, from its start point
  let preview = null, previewSrc = '';
  UI.stopPreview = () => { if (preview) preview.pause(); preview = null; previewSrc = ''; };
  function togglePreview(o, i) {
    const same = previewSrc === o.file;
    UI.stopPreview();
    if (same) return;
    preview = new Audio(o.file); previewSrc = o.file;
    preview.currentTime = o.start;
    preview.onended = () => { UI.stopPreview(); const b = document.querySelector('[data-act="testSong"][data-i="' + i + '"]'); if (b) b.textContent = '▶ Test'; };
    preview.play().catch(() => {});
  }
  const fileBox = (o, i) => `<div class="row"><label class="btn upload">⬆ ${o.file ? 'Change' : 'Upload'}<input type="file" accept="audio/*,.mp3,.ogg,.oga,.opus,.wav,.m4a,.aac,.flac" data-song="${i}" class="hidden"></label>
    ${o.file ? `<button type="button" class="small ghost" data-act="testSong" data-i="${i}">${previewSrc === o.file ? '⏹ Stop' : '▶ Test'}</button><span class="note">${esc(o.fileName || 'Uploaded sound')} (${megabytes(o.file.length)})</span>` : '<span class="note">MP3, OGG, WAV or M4A, up to 10 MB. MP3 plays on every device.</span>'}</div>`;
  const linkNote = url => (!url.trim() ? '' : videoId(url) ? '<span style="color:var(--good)">✔ YouTube video found</span>' : '<span style="color:var(--bad)">✘ not a YouTube video link</span>');
  const song = {
    name: 'Guess the Song',
    blank: () => ({ type: 'song', mode: 'buzz', playSecs: 20, penalty: 100, songs: [blankSong()] }),
    fix: s => ({
      type: 'song', mode: s.mode === 'guess' ? 'guess' : 'buzz', playSecs: num(s.playSecs, 20), penalty: num(s.penalty, 100),
      songs: (s.songs && s.songs.length ? s.songs : [blankSong()]).map(o => ({ source: o.source === 'file' ? 'file' : 'youtube', url: str(o.url), file: str(o.file), fileName: str(o.fileName), answer: str(o.answer), points: num(o.points, 200), start: num(o.start, 0) })),
    }),
    render: s => `<div class="grid2">
        ${field('How players answer', select('data-f="mode" data-redraw', s.mode, [['buzz', 'Buzz in while it plays'], ['guess', 'Everyone types a guess after a clip']]), 2)}
        ${s.mode === 'guess' ? field('Clip length (seconds, 0 = until you stop it)', number('data-f="playSecs"', s.playSecs, 0, 600)) : penaltyField('Wrong buzz costs (% of points)', s)}
      </div>
      <p class="muted">You judge who is right. With typed guesses you also choose what each one is worth.</p>
      ${s.songs.map((o, i) => `<div class="item"><div class="grid2">
        ${field('Song from', select(`data-f="source" data-i="${i}" data-redraw`, o.source, [['youtube', 'YouTube video'], ['file', 'Sound file (no ads)']]), 2)}
        ${o.source === 'file' ? field('Sound file', fileBox(o, i), 2) : field('YouTube link', text(`data-f="url" data-i="${i}" placeholder="https://youtu.be/…"`, o.url, 200) + `<small id="ln-${i}">${linkNote(o.url)}</small>`, 2)}
        ${field('Answer (shown to you)', text(`data-f="answer" data-i="${i}" placeholder="Title – artist"`, o.answer, 200), 2)}
        ${field('Points', number(`data-f="points" data-i="${i}"`, o.points, 0, 100000))}
        ${field('Start at (seconds)', number(`data-f="start" data-i="${i}"`, o.start, 0, 36000))}
      </div>${s.songs.length > 1 ? x('delSong', `data-i="${i}"`, 'Remove song') : ''}</div>`).join('')}
      <button type="button" class="ghost small" data-act="addSong">＋ Add song</button>`,
    input(s, el) {
      const f = el.dataset.f, i = el.dataset.i;
      if (i === undefined) { s[f] = f === 'playSecs' || f === 'penalty' ? num(el.value, 0) : el.value; return; }
      s.songs[i][f] = f === 'url' || f === 'answer' || f === 'source' ? el.value : num(el.value, 0);
      if (f === 'source') UI.stopPreview();
      if (f === 'url') document.getElementById('ln-' + i).innerHTML = linkNote(el.value);
    },
    click(s, el) {
      if (el.dataset.act === 'addSong' && s.songs.length < 40) s.songs.push(blankSong());
      if (el.dataset.act === 'delSong') { UI.stopPreview(); s.songs.splice(+el.dataset.i, 1); }
      if (el.dataset.act === 'testSong') togglePreview(s.songs[+el.dataset.i], +el.dataset.i);
    },
    async change(s, input) {
      const o = s.songs[+input.dataset.song], f = input.files[0];
      if (!o || !f) return;
      UI.stopPreview();
      o.file = await readSound(f); o.fileName = f.name.slice(0, 100);
    },
    problems(s, where) {
      const good = s.songs.filter(ready), bad = s.songs.filter(o => o.source !== 'file' && o.url.trim() && !videoId(o.url)).length;
      const empty = s.songs.filter(o => o.source === 'file' && !o.file).length;
      const warn = [], block = [];
      if (!good.length) warn.push(where + ' has no YouTube link or sound file, so it will be skipped.');
      else if (bad) warn.push(where + ': ' + bad + ' link(s) aren’t YouTube videos and will be skipped.');
      if (good.length && empty) warn.push(where + ': ' + empty + ' song(s) have no sound file and will be skipped.');
      if (good.some(o => !o.answer.trim())) warn.push(where + ' has songs without an answer written down.');
      if (s.songs.reduce((n, o) => n + (o.source === 'file' ? o.file.length : 0), 0) > 100e6) block.push(where + ' has more than 75 MB of sound files. Use shorter clips.');
      return { warn, block };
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

  /* ---------------- Guess the Blank ---------------- */
  const blankPuzzle = () => ({ answer: '', points: 600, images: [], values: [] });
  // shrink an uploaded picture so games stay small enough to save and send
  const shrink = (file, longest = 960, limit = 200000) => new Promise((done, fail) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let side = longest, quality = 0.82, data;
      do {
        const k = Math.min(1, side / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
        const g = c.getContext('2d');
        g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        data = c.toDataURL('image/jpeg', quality);
        side *= 0.85; quality -= 0.05;
      } while (data.length > limit && side > 200);
      done(data);
    };
    img.onerror = () => { URL.revokeObjectURL(url); fail(new Error(file.name + ' isn’t a picture this browser can read')); };
    img.src = url;
  });
  const goodImage = src => /^(https?:\/\/|data:image\/)/i.test(src);
  const even = (p, j) => { const v = (p.points * (p.images.length - j)) / p.images.length; return p.points >= 100 ? Math.round(v / 10) * 10 : Math.round(v); };
  const valueBox = (p, i, j) => `<input type="number" min="0" step="1" data-f="value" data-i="${i}" data-j="${j}" value="${p.values[j] ?? ''}" placeholder="${even(p, j)}" aria-label="Points for picture ${j + 1}" title="Leave empty for the automatic value">`;

  const blank = {
    name: 'Guess the Blank',
    label: s => 'Guess the ' + (s.subject.trim() || 'Blank'),
    blank: () => ({ type: 'blank', subject: '', mode: 'buzz', penalty: 100, puzzles: [blankPuzzle()] }),
    fix: s => ({
      type: 'blank', subject: str(s.subject), mode: s.mode === 'guess' ? 'guess' : 'buzz', penalty: num(s.penalty, 100),
      puzzles: (s.puzzles && s.puzzles.length ? s.puzzles : [blankPuzzle()]).map(p => {
        const kept = (p.images || []).map((src, j) => ({ src: str(src), value: num((p.values || [])[j], null) })).filter(o => goodImage(o.src));
        return { answer: str(p.answer), points: num(p.points, 600), images: kept.map(o => o.src), values: kept.map(o => o.value) };
      }),
    }),
    render: s => `<div class="grid2">
        ${field('Guess the…', text('data-f="subject" placeholder="Game, Movie, Place"', s.subject, 30))}
        ${field('How players answer', select('data-f="mode" data-redraw', s.mode, [['buzz', 'Buzz in and say it'], ['guess', 'Everyone types a guess']]), 2)}
        ${s.mode === 'buzz' ? penaltyField('Wrong buzz costs (% of points)', s) : ''}
      </div>
      <p class="muted">Order the pictures from hardest to most obvious. Points drop evenly by default; type in the box under a picture to set your own.</p>
      ${s.puzzles.map((p, i) => `<div class="item">
        <div class="grid2">
          ${field('Answer', text(`data-f="answer" data-i="${i}"`, p.answer, 200), 2)}
          ${field('Points for the first picture', number(`data-f="points" data-i="${i}"`, p.points, 0, 100000))}
        </div>
        <div class="pics">${p.images.map((src, j) => `<figure><img src="${esc(src)}" alt="Picture ${j + 1}"><figcaption>${j + 1} · $${valueBox(p, i, j)}<br>
          <button type="button" class="small ghost" data-act="imgLeft" data-i="${i}" data-j="${j}" title="Show earlier" ${j ? '' : 'disabled'}>◀</button>
          <button type="button" class="small ghost" data-act="imgRight" data-i="${i}" data-j="${j}" title="Show later" ${j + 1 < p.images.length ? '' : 'disabled'}>▶</button>
          ${x('imgDel', `data-i="${i}" data-j="${j}"`, 'Remove picture')}</figcaption></figure>`).join('')}</div>
        <div class="row">
          <label class="btn upload">＋ Upload pictures<input type="file" accept="image/*" multiple data-up="${i}" class="hidden"></label>
          <input class="grow" data-link placeholder="…or paste a picture link (https://…)" style="min-width:12em">
          <button type="button" class="ghost small" data-act="addLink" data-i="${i}">Add link</button>
          ${p.values.some(v => v !== null) ? `<button type="button" class="ghost small" data-act="evenP" data-i="${i}">Reset to even drop</button>` : ''}
          ${s.puzzles.length > 1 ? `<button type="button" class="ghost small" data-act="delP" data-i="${i}">Remove puzzle</button>` : ''}
        </div>
      </div>`).join('')}
      <button type="button" class="ghost small" data-act="addP" ${s.puzzles.length >= 20 ? 'disabled' : ''}>＋ Add puzzle</button>`,
    input(s, el) {
      const f = el.dataset.f, i = el.dataset.i;
      if (i === undefined) { s[f] = f === 'penalty' ? num(el.value, 0) : el.value; return; }
      const p = s.puzzles[i];
      if (f === 'value') { p.values[el.dataset.j] = num(el.value, null); return; }
      p[f] = f === 'points' ? num(el.value, 0) : el.value;
      if (f === 'points') el.closest('.item').querySelectorAll('[data-f=value]').forEach((box, j) => (box.placeholder = even(p, j)));
    },
    click(s, el) {
      const { act } = el.dataset, i = +el.dataset.i, j = +el.dataset.j, p = s.puzzles[i];
      if (act === 'addP') s.puzzles.push(blankPuzzle());
      if (act === 'delP') s.puzzles.splice(i, 1);
      // a picture's own value travels with it
      const move = (from, to) => [p.images, p.values].forEach(list => list.splice(to, 0, ...list.splice(from, 1)));
      if (act === 'imgDel') [p.images, p.values].forEach(list => list.splice(j, 1));
      if (act === 'imgLeft') move(j, j - 1);
      if (act === 'imgRight') move(j, j + 1);
      if (act === 'evenP') p.values = p.images.map(() => null);
      if (act === 'addLink') {
        const link = el.parentElement.querySelector('[data-link]').value.trim();
        if (/^https?:\/\//i.test(link) && p.images.length < 10) { p.images.push(link); p.values.push(null); }
        else alert(p.images.length >= 10 ? 'Ten pictures is the most for one puzzle.' : 'Paste a link that starts with https://');
      }
    },
    async change(s, el) { // pictures chosen from the computer
      if (el.dataset.up === undefined) return;
      const p = s.puzzles[+el.dataset.up], files = [...el.files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      for (const file of files) if (p.images.length < 10) { p.images.push(await shrink(file)); p.values.push(null); }
    },
    problems(s, where) {
      const ready = s.puzzles.filter(p => p.images.length), empty = s.puzzles.length - ready.length, warn = [];
      if (!ready.length) warn.push(where + ' has no pictures, so it will be skipped.');
      else if (empty) warn.push(where + ': ' + empty + ' puzzle(s) without pictures will be skipped.');
      if (ready.some(p => !p.answer.trim())) warn.push(where + ' has puzzles without an answer written down.');
      return { warn, block: [] };
    },
  };

  /* ---------------- Steal Wheel ---------------- */
  const EFFECTS = [['gain', 'Gain points'], ['lose', 'Lose points'], ['steal', 'Steal from someone'], ['swap', 'Swap scores with someone'], ['double', 'Double your score'], ['half', 'Halve your score'], ['nothing', 'Nothing']];
  const usesAmount = e => e === 'gain' || e === 'lose' || e === 'steal';
  const seg = (effect, amount = 200) => ({ effect, amount, label: '' });
  const wheel = {
    name: 'Steal Wheel',
    blank: () => ({ type: 'wheel', who: 'all', segments: [seg('double'), seg('steal', 500), seg('gain', 300), seg('swap'), seg('lose', 200), seg('steal', 200), seg('nothing'), seg('gain', 1000)] }),
    fix: s => ({ type: 'wheel', who: s.who === 'last' || s.who === 'host' ? s.who : 'all', segments: (s.segments || []).map(g => ({ effect: str(g.effect), amount: num(g.amount, 200), label: str(g.label) })) }),
    render: s => `<div class="grid2">${field('Who spins', select('data-f="who"', s.who, [['all', 'Everyone, last place first'], ['last', 'Only last place'], ['host', 'Host decision: you pick during the game']]), 2)}</div>
      <p class="muted">Each slice of the wheel. Leave the label empty to name it automatically.</p>
      ${s.segments.map((g, i) => `<div class="row ans-row">${select(`data-f="effect" data-i="${i}" data-redraw aria-label="Effect"`, g.effect, EFFECTS)}
        ${usesAmount(g.effect) ? number(`data-f="amount" data-i="${i}" aria-label="Points"`, g.amount, 0, 1000000) : ''}
        ${text(`class="grow" data-f="label" data-i="${i}" placeholder="Label (optional)"`, g.label, 24)}${x('delSeg', `data-i="${i}"`, 'Remove slice')}</div>`).join('')}
      <button type="button" class="ghost small" data-act="addSeg" style="margin-top:8px" ${s.segments.length >= 12 ? 'disabled' : ''}>＋ Add slice</button>`,
    input(s, el) {
      const f = el.dataset.f, i = el.dataset.i;
      if (i === undefined) s[f] = el.value;
      else s.segments[i][f] = f === 'amount' ? num(el.value, 0) : el.value;
    },
    click(s, el) {
      if (el.dataset.act === 'addSeg') s.segments.push(seg('gain'));
      if (el.dataset.act === 'delSeg') s.segments.splice(+el.dataset.i, 1);
    },
    problems: (s, where) => ({ warn: s.segments.length < 2 ? [where + ' needs at least two slices, so it will be skipped.'] : [], block: [] }),
  };

  /* ---------------- Bluff ---------------- */
  const blankQ = () => ({ q: '', a: '' });
  const bluff = {
    name: 'Bluff',
    blank: () => ({ type: 'bluff', truthPoints: 500, foolPoints: 250, writeSecs: 60, voteSecs: 30, questions: [blankQ()] }),
    fix: s => ({
      type: 'bluff', truthPoints: num(s.truthPoints, 500), foolPoints: num(s.foolPoints, 250), writeSecs: num(s.writeSecs, 60), voteSecs: num(s.voteSecs, 30),
      questions: (s.questions && s.questions.length ? s.questions : [blankQ()]).map(q => ({ q: str(q.q), a: str(q.a) })),
    }),
    render: s => `<div class="grid2">
        ${field('Points for finding the truth', number('data-f="truthPoints"', s.truthPoints, 0, 100000))}
        ${field('Points per player you fool', number('data-f="foolPoints"', s.foolPoints, 0, 100000))}
        ${field('Seconds to write (0 = no limit)', number('data-f="writeSecs"', s.writeSecs, 0, 600))}
        ${field('Seconds to vote (0 = no limit)', number('data-f="voteSecs"', s.voteSecs, 0, 600))}
      </div>
      <p class="muted">Strange but true works best: players make up fake answers, then everyone hunts for the real one.</p>
      ${s.questions.map((q, i) => `<div class="row ans-row">${text(`class="grow" data-f="q" data-i="${i}" placeholder="Question ${i + 1}"`, q.q, 300)}${text(`data-f="a" data-i="${i}" placeholder="True answer" style="width:14em"`, q.a, 80)}${s.questions.length > 1 ? x('delBq', `data-i="${i}"`, 'Remove question') : ''}</div>`).join('')}
      <button type="button" class="ghost small" data-act="addBq" style="margin-top:8px">＋ Add question</button>`,
    input(s, el) {
      const f = el.dataset.f, i = el.dataset.i;
      if (i === undefined) s[f] = num(el.value, 0);
      else s.questions[i][f] = el.value;
    },
    click(s, el) {
      if (el.dataset.act === 'addBq' && s.questions.length < 30) s.questions.push(blankQ());
      if (el.dataset.act === 'delBq') s.questions.splice(+el.dataset.i, 1);
    },
    problems(s, where) {
      const good = s.questions.filter(q => q.q.trim() && q.a.trim()).length, half = s.questions.filter(q => !q.q.trim() !== !q.a.trim()).length;
      return { block: [], warn: !good ? [where + ' has no complete questions, so it will be skipped.'] : half ? [where + ': ' + half + ' question(s) missing a question or answer will be skipped.'] : [] };
    },
  };

  /* ---------------- Timeline ---------------- */
  const blankItem = () => ({ text: '', detail: '' });
  const blankLine = () => ({ title: '', items: [blankItem(), blankItem(), blankItem(), blankItem()] });
  const timeline = {
    name: 'Timeline',
    blank: () => ({ type: 'timeline', per: 200, bonus: 200, seconds: 60, puzzles: [blankLine()] }),
    fix: s => ({
      type: 'timeline', per: num(s.per, 200), bonus: num(s.bonus, 200), seconds: num(s.seconds, 60),
      puzzles: (s.puzzles && s.puzzles.length ? s.puzzles : [blankLine()]).map(p => ({ title: str(p.title), items: (p.items || []).map(o => ({ text: str(o.text), detail: str(o.detail) })) })),
    }),
    render: s => `<div class="grid2">
        ${field('Points per correct place', number('data-f="per"', s.per, 0, 100000))}
        ${field('Bonus for all correct', number('data-f="bonus"', s.bonus, 0, 100000))}
        ${field('Seconds to arrange (0 = no limit)', number('data-f="seconds"', s.seconds, 0, 600))}
      </div>
      <p class="muted">Type the items in the correct order, first to last. Players see them shuffled. The detail (a year, a number) is shown at the reveal.</p>
      ${s.puzzles.map((p, i) => `<div class="item">
        <div class="row" style="flex-wrap:nowrap">${text(`class="grow" data-f="title" data-i="${i}" placeholder="Instruction, such as: Oldest to newest"`, p.title, 200)}${s.puzzles.length > 1 ? x('delLine', `data-i="${i}"`, 'Remove timeline') : ''}</div>
        ${p.items.map((o, j) => `<div class="row ans-row"><span class="muted">${j + 1}.</span>${text(`class="grow" data-f="text" data-i="${i}" data-j="${j}" placeholder="Item"`, o.text, 80)}${text(`data-f="detail" data-i="${i}" data-j="${j}" placeholder="Detail" style="width:8em"`, o.detail, 40)}${x('delItem', `data-i="${i}" data-j="${j}"`, 'Remove item')}</div>`).join('')}
        <button type="button" class="ghost small" data-act="addItem" data-i="${i}" ${p.items.length >= 8 ? 'disabled' : ''}>＋ Add item</button></div>`).join('')}
      <button type="button" class="ghost small" data-act="addLine">＋ Add timeline</button>`,
    input(s, el) {
      const f = el.dataset.f, i = el.dataset.i, j = el.dataset.j;
      if (i === undefined) s[f] = num(el.value, 0);
      else if (j === undefined) s.puzzles[i].title = el.value;
      else s.puzzles[i].items[j][f] = el.value;
    },
    click(s, el) {
      const { act, i, j } = el.dataset;
      if (act === 'addLine' && s.puzzles.length < 20) s.puzzles.push(blankLine());
      if (act === 'delLine') s.puzzles.splice(+i, 1);
      if (act === 'addItem') s.puzzles[i].items.push(blankItem());
      if (act === 'delItem') s.puzzles[i].items.splice(+j, 1);
    },
    problems(s, where) {
      const good = s.puzzles.filter(p => p.items.filter(o => o.text.trim()).length > 1).length;
      return { block: [], warn: !good ? [where + ' needs a timeline with at least two items, so it will be skipped.'] : good < s.puzzles.length ? [where + ': timelines with fewer than two items will be skipped.'] : [] };
    },
  };

  /* ---------------- Survey Showdown (a board of its own) ---------------- */
  const blankSurvey = () => ({ q: '', mult: 1, answers: [blankAnswer(), blankAnswer(), blankAnswer(), blankAnswer(), blankAnswer()] });
  const surveyNote = q => (isBlank(q) ? '<span class="muted">Empty: will be skipped</span>' : used(q).length ? `<span class="muted">${used(q).length} answer${used(q).length === 1 ? '' : 's'} · ranked by points, biggest first</span>` : '<span style="color:var(--bad)">Add at least one answer</span>');
  const feud = {
    name: 'Survey Showdown', board: true, hint: 'Family Feud-style: face-off, play the board, steal',
    label: s => s.name.trim() || 'Survey Showdown',
    blank: () => ({ type: 'feud', name: '', scale: 1, strikes: 3, passOrPlay: true, questions: [blankSurvey()] }),
    sample: () => ({
      type: 'feud', name: 'Survey Showdown', scale: 1, strikes: 3, passOrPlay: true, questions: [
        { q: 'Name something you take to the beach', mult: 1, answers: [['Towel', 38], ['Sunscreen', 27], ['Sunglasses', 15], ['Umbrella', 10], ['Cooler', 6]].map(([text, points]) => ({ text, points })) },
        { q: 'Name a popular pizza topping', mult: 2, answers: [['Pepperoni', 45], ['Cheese', 22], ['Mushrooms', 14], ['Sausage', 9], ['Pineapple', 6]].map(([text, points]) => ({ text, points })) },
      ],
    }),
    fix: s => ({
      type: 'feud', name: str(s.name), scale: num(s.scale, 1), strikes: num(s.strikes, 3), passOrPlay: s.passOrPlay !== false,
      questions: (s.questions && s.questions.length ? s.questions : [blankSurvey()]).map(q => ({ q: str(q.q), mult: num(q.mult, 1), answers: (q.answers || []).map(a => ({ text: str(a.text), points: num(a.points, 0) })) })),
    }),
    render: s => `<div class="grid2">
        ${field('Round name (optional)', text('data-f="name" placeholder="Survey Showdown"', s.name, 40), 2)}
        ${field('Each survey point is worth ($)', number('data-f="scale"', s.scale, 0, 100000))}
        ${field('Strikes before a steal', number('data-f="strikes"', s.strikes, 1, 6))}
        ${field('After the face-off', select('data-f="passOrPlay"', s.passOrPlay ? 'yes' : 'no', [['yes', 'The winner chooses to play or pass'], ['no', 'The winner always plays']]), 2)}
      </div>
      <p class="muted">Two sides (players or teams) face off. The faster, better answer takes the board, and three strikes hand it to a steal. You tap the survey answer each spoken answer matches. With three or more sides, you pick who faces off each time.</p>
      ${s.questions.map((q, i) => `<div class="item">
        <div class="row" style="flex-wrap:nowrap">${text(`class="grow" data-f="q" data-i="${i}" placeholder="Question ${i + 1}: Name something…"`, q.q, 300)}
          ${select(`data-f="mult" data-i="${i}" aria-label="Round multiplier" style="width:8em;flex:none"`, String(q.mult), [['1', 'Single'], ['2', 'Double'], ['3', 'Triple']])}${s.questions.length > 1 ? x('delQ', `data-i="${i}"`, 'Remove question') : ''}</div>
        ${q.answers.map((a, j) => `<div class="row ans-row"><span class="muted">${j + 1}.</span>${text(`class="grow" data-f="text" data-i="${i}" data-j="${j}" placeholder="Survey answer"`, a.text, 80)}${number(`data-f="points" data-i="${i}" data-j="${j}" aria-label="Points"`, a.points, 0, 1000)}${x('delA', `data-i="${i}" data-j="${j}"`, 'Remove answer')}</div>`).join('')}
        <div class="row" style="margin-top:6px"><button type="button" class="ghost small" data-act="addA" data-i="${i}" ${q.answers.length >= 8 ? 'disabled' : ''}>＋ Answer</button><b id="sv-${i}">${surveyNote(q)}</b></div>
      </div>`).join('')}
      <button type="button" class="ghost small" data-act="addQ" ${s.questions.length >= 20 ? 'disabled' : ''}>＋ Add question</button>`,
    input(s, el) {
      const f = el.dataset.f, i = el.dataset.i, j = el.dataset.j;
      if (i === undefined) { s[f] = f === 'name' ? el.value : f === 'passOrPlay' ? el.value === 'yes' : num(el.value, 0); return; }
      const q = s.questions[i];
      if (j === undefined) q[f] = f === 'mult' ? num(el.value, 1) : el.value;
      else q.answers[j][f] = f === 'points' ? Math.max(0, Math.round(num(el.value, 0))) : el.value;
      document.getElementById('sv-' + i).innerHTML = surveyNote(q);
    },
    click(s, el) {
      const { act, i, j } = el.dataset;
      if (act === 'addQ') s.questions.push(blankSurvey());
      if (act === 'delQ') s.questions.splice(+i, 1);
      if (act === 'addA') s.questions[i].answers.push(blankAnswer());
      if (act === 'delA') s.questions[i].answers.splice(+j, 1);
    },
    problems(s, where) {
      const block = [];
      s.questions.forEach((q, i) => { if (!isBlank(q) && (!q.q.trim() || !used(q).length)) block.push(where + ', question ' + (i + 1) + ' needs both a question and at least one answer.'); });
      return { block, warn: s.questions.every(isBlank) ? [where + ' has no questions, so it will be skipped.'] : [] };
    },
  };

  /* ---------------- Money Ladder (a board of its own) ---------------- */
  const CLASSIC = [100, 200, 300, 500, 1000, 2000, 4000, 8000, 16000, 32000, 64000, 125000, 250000, 500000, 1000000], SAFE_AT = [4, 9];
  const prizeAt = n => CLASSIC[n] || CLASSIC[CLASSIC.length - 1] * Math.pow(2, n - CLASSIC.length + 1);
  const blankStep = n => ({ q: '', options: ['', '', '', ''], correct: 0, prize: prizeAt(n), safe: SAFE_AT.includes(n) });
  const stepDone = q => q.q.trim() && q.options.every(o => o.trim());
  const stepBlank = q => !q.q.trim() && q.options.every(o => !o.trim());
  const ladder = {
    name: 'Money Ladder', board: true, hint: 'Millionaire-style: climb the prizes, with lifelines',
    label: s => s.name.trim() || 'Money Ladder',
    blank: () => ({ type: 'ladder', name: '', seconds: 0, walk: true, lifelines: { fifty: true, audience: true, friend: true }, questions: Array.from({ length: 5 }, (_, n) => blankStep(n)) }),
    sample: () => ({
      type: 'ladder', name: 'Money Ladder', seconds: 0, walk: true, lifelines: { fifty: true, audience: true, friend: true }, questions: [
        ['Which planet is known as the Red Planet?', ['Venus', 'Mars', 'Jupiter', 'Saturn'], 1], ['How many continents are there?', ['Five', 'Six', 'Seven', 'Eight'], 2],
        ['What is H2O more commonly called?', ['Salt', 'Water', 'Oxygen', 'Helium'], 1], ['Which country is pizza from?', ['France', 'Spain', 'Greece', 'Italy'], 3],
        ['Who painted the Mona Lisa?', ['Van Gogh', 'Da Vinci', 'Picasso', 'Monet'], 1],
      ].map(([q, options, correct], n) => ({ q, options, correct, prize: prizeAt(n), safe: SAFE_AT.includes(n) })),
    }),
    fix: s => ({
      type: 'ladder', name: str(s.name), seconds: num(s.seconds, 0), walk: s.walk !== false,
      lifelines: { fifty: !s.lifelines || s.lifelines.fifty !== false, audience: !s.lifelines || s.lifelines.audience !== false, friend: !s.lifelines || s.lifelines.friend !== false },
      questions: (s.questions && s.questions.length ? s.questions : [blankStep(0)]).map((q, n) => ({
        q: str(q.q), options: [0, 1, 2, 3].map(k => str((q.options || [])[k])), correct: Math.min(3, Math.max(0, num(q.correct, 0))), prize: num(q.prize, prizeAt(n)), safe: !!q.safe })),
    }),
    render: s => `<div class="grid2">
        ${field('Round name (optional)', text('data-f="name" placeholder="Money Ladder"', s.name, 40))}
        ${field('Seconds per question (0 = no limit)', number('data-f="seconds"', s.seconds, 0, 300))}
      </div>
      <div class="row" style="margin:.6em 0">
        <label class="check"><input type="checkbox" data-f="life-fifty" ${s.lifelines.fifty ? 'checked' : ''}> 50:50</label>
        <label class="check"><input type="checkbox" data-f="life-audience" ${s.lifelines.audience ? 'checked' : ''}> Ask the audience</label>
        <label class="check"><input type="checkbox" data-f="life-friend" ${s.lifelines.friend ? 'checked' : ''}> Phone a friend</label>
        <label class="check"><input type="checkbox" data-f="walk" ${s.walk ? 'checked' : ''}> Walking away allowed</label>
      </div>
      <p class="muted">One player sits in the hot seat and climbs the ladder. The audience vote and the phone-a-friend call use the other players. A wrong answer drops to the last safe spot (✔), and the winnings are added to their score.</p>
      ${s.questions.map((q, i) => `<div class="item">
        <div class="row" style="flex-wrap:nowrap"><span class="muted">${i + 1}.</span>${text(`class="grow" data-f="q" data-i="${i}" placeholder="Question ${i + 1}"`, q.q, 300)}${s.questions.length > 1 ? x('delStep', `data-i="${i}"`, 'Remove question') : ''}</div>
        ${q.options.map((o, j) => `<div class="row ans-row"><label class="check" title="This is the right answer"><input type="radio" name="lc-${i}" data-f="correct" data-i="${i}" data-j="${j}" ${q.correct === j ? 'checked' : ''}> <b>${'ABCD'[j]}</b></label>${text(`class="grow" data-f="opt" data-i="${i}" data-j="${j}" placeholder="Answer ${'ABCD'[j]}"`, o, 100)}</div>`).join('')}
        <div class="row" style="margin-top:6px"><label>Prize ($)</label>${number(`data-f="prize" data-i="${i}" style="width:9em"`, q.prize, 0, 1000000000)}<label class="check"><input type="checkbox" data-f="safe" data-i="${i}" ${q.safe ? 'checked' : ''}> Safe spot</label></div>
      </div>`).join('')}
      <div class="row"><button type="button" class="ghost small" data-act="addStep" ${s.questions.length >= 30 ? 'disabled' : ''}>＋ Add question</button>
        <button type="button" class="ghost small" data-act="classic">Use the classic prizes (and safe spots)</button></div>`,
    input(s, el) {
      const f = el.dataset.f, i = el.dataset.i, j = el.dataset.j;
      if (f.startsWith('life-')) { s.lifelines[f.slice(5)] = el.checked; return; }
      if (f === 'walk') { s.walk = el.checked; return; }
      if (i === undefined) { s[f] = f === 'name' ? el.value : num(el.value, 0); return; }
      const q = s.questions[i];
      if (f === 'correct') q.correct = +j;
      else if (f === 'opt') q.options[j] = el.value;
      else if (f === 'safe') q.safe = el.checked;
      else if (f === 'prize') q.prize = Math.max(0, Math.round(num(el.value, 0)));
      else q[f] = el.value;
    },
    click(s, el) {
      const { act, i } = el.dataset;
      if (act === 'addStep') s.questions.push(blankStep(s.questions.length));
      if (act === 'delStep') s.questions.splice(+i, 1);
      if (act === 'classic') s.questions.forEach((q, n) => { q.prize = prizeAt(n); q.safe = SAFE_AT.includes(n); });
    },
    problems(s, where) {
      const ok = s.questions.filter(stepDone), half = s.questions.filter(q => !stepDone(q) && !stepBlank(q)).length, warn = [];
      if (!ok.length) warn.push(where + ' has no complete questions (each needs a question and four answers), so it will be skipped.');
      else if (half) warn.push(where + ': ' + half + ' question(s) missing a question or an answer will be skipped.');
      if (ok.some((q, n) => n && q.prize < ok[n - 1].prize)) warn.push(where + ': the prizes don’t always go up.');
      return { warn, block: [] };
    },
  };

  window.shrinkImage = shrink;
  window.MiniEditors = { final, song, money, blank, wheel, bluff, timeline, feud, ladder };
})();
