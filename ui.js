/* Shared client helpers: connection, rendering, sound */
(function () {
  const UI = (window.UI = { skew: 0, urls: [], muted: false });
  const esc = (UI.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const money = (UI.money = n => (n < 0 ? '-$' : '$') + Math.abs(n).toLocaleString());
  UI.now = () => Date.now() + UI.skew;
  UI.name = (s, id) => (s.players.find(p => p.id === id) || { name: '?' }).name;
  UI.$ = (sel, el) => (el || document).querySelector(sel);

  /* ---------- theme ---------- */
  UI.DEFAULT_THEME = '#1c2fc4';
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const lum = c => c.map(v => ((v /= 255) <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  UI.theme = hex => {
    const root = document.documentElement.style, black = [0, 0, 0], white = [255, 255, 255];
    let base = /^#[0-9a-f]{6}$/i.test(hex || '') ? [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) : null;
    const custom = base && hex.toLowerCase() !== UI.DEFAULT_THEME;
    if (custom) {
      // Keep text readable: pale colors are darkened, near-black is lifted a little
      while (lum(base) > 0.12) base = mix(base, black, 0.08);
      while (lum(base) < 0.015) base = mix(base, white, 0.04);
    }
    const shades = {
      bg: [black, 0.8], input: [black, 0.75], panel: [black, 0.65], panel2: [black, 0.48], line: [black, 0.25],
      cell: [black, 0], 'cell-hi': [white, 0.14], 'cell-used': [black, 0.6], 'hd-top': [white, 0.08], 'hd-bottom': [black, 0.18],
      'clue-top': [black, 0], 'clue-bottom': [black, 0.3], buzz: [black, 0.3], 'buzz-text': [white, 0.8], muted: [white, 0.6],
    };
    for (const name in shades) {
      if (custom) root.setProperty('--' + name, 'rgb(' + mix(base, ...shades[name]).join(',') + ')');
      else root.removeProperty('--' + name); // the stylesheet's original blue
    }
  };

  /* Pictures arrive in pieces; <img data-img="key"> shows one as soon as it is complete */
  UI.images = {};
  const pieces = {};
  const showImages = root => root.querySelectorAll('img[data-img]').forEach(i => { const src = UI.images[i.dataset.img]; if (src && i.getAttribute('src') !== src) i.src = src; });
  const arrived = (key, src) => { UI.images[key] = src; showImages(document); if (UI.last) { UI.look(UI.last); if (UI.song) UI.song.update(UI.last); } };
  UI.addImage = m => {
    const p = pieces[m.key] || (pieces[m.key] = { parts: [], got: 0 });
    p.parts[m.i] = m.data; p.got++;
    if (p.got < m.n) return;
    const data = p.parts.join('');
    delete pieces[m.key];
    // unpack sound and video now, so they can start the moment they're needed
    if (/^data:(audio|video)\//.test(data)) fetch(data).then(r => r.blob()).then(b => arrived(m.key, URL.createObjectURL(b)), () => arrived(m.key, data));
    else { new Image().src = data.startsWith('data:image') ? data : ''; arrived(m.key, data); }
  };
  const early = new Set(); // web pictures fetched ahead of time
  UI.preload = url => { const i = new Image(); i.src = url; early.add(i); };
  UI.have = () => Object.keys(UI.images);

  /* Browser storage with room for games full of pictures (falls back to localStorage) */
  let db;
  const open = () => db || (db = new Promise((done, fail) => {
    const r = indexedDB.open('jeopardy', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => done(r.result);
    r.onerror = () => fail(r.error);
  }));
  const run = (mode, fn) => open().then(d => new Promise((done, fail) => {
    const t = d.transaction('kv', mode), q = fn(t.objectStore('kv'));
    t.oncomplete = () => done(q.result);
    t.onerror = t.onabort = () => fail(t.error);
  }));
  UI.store = {
    get: k => run('readonly', s => s.get(k)).catch(() => { try { return JSON.parse(localStorage.getItem('kv_' + k)) || undefined; } catch (e) { return undefined; } }),
    set: (k, v) => run('readwrite', s => s.put(v, k)).catch(() => localStorage.setItem('kv_' + k, JSON.stringify(v))),
  };

  /* ---------- the game's own look and sounds ---------- */
  const FONTS = {
    clean: '"Segoe UI", Arial, sans-serif', rounded: '"Arial Rounded MT Bold", "Varela Round", "Segoe UI", sans-serif',
    serif: 'Georgia, "Times New Roman", serif', typewriter: '"Courier New", Courier, monospace', comic: '"Comic Sans MS", "Comic Neue", "Chalkboard SE", cursive',
  };
  let background = '', fontSrc = '';
  UI.sounds = {};
  UI.look = s => {
    UI.last = s;
    const l = (s && s.look) || {}, src = a => (a ? a.url || UI.images[a.key] || '' : '');
    const bg = src(l.bg), body = document.body.style, root = document.documentElement.style;
    if (bg !== background) {
      background = bg;
      body.backgroundImage = bg ? `linear-gradient(#0008, #0008), url("${bg.replace(/"/g, '%22')}")` : '';
      body.backgroundSize = bg ? 'cover' : ''; body.backgroundAttachment = bg ? 'fixed' : ''; body.backgroundPosition = bg ? 'center' : '';
    }
    let font = FONTS[l.font] || '';
    if (l.font === 'custom') {
      const file = src(l.fontFile);
      if (file && file !== fontSrc) {
        fontSrc = file;
        new FontFace('GameFont', `url("${file.replace(/"/g, '%22')}")`).load().then(f => document.fonts.add(f), () => {});
      }
      if (file) font = 'GameFont, sans-serif';
    }
    for (const name of ['--display', '--reading']) if (font) root.setProperty(name, font); else root.removeProperty(name);
    UI.sounds = Object.fromEntries(Object.entries(l.sounds || {}).map(([k, v]) => [k, src(v)]));
    UI.media && UI.media.update(s);
  };
  // Play the maker's sound for an event, or the built-in beep
  UI.cue = (event, beep) => {
    if (UI.muted) return;
    if (UI.sounds[event]) new Audio(UI.sounds[event]).play().catch(() => {});
    else beep();
  };
  UI.who = (s, id) => { const p = s.players.find(x => x.id === id) || { name: '?' }; return s.teams && p.by ? `${p.name} (${p.by})` : p.name; };
  UI.pic = (ref, cls) => (ref ? `<img class="${cls || ''}" alt="" data-img="${ref.key || ''}"${ref.url ? ` src="${esc(ref.url)}"` : ''}>` : '');

  /* Replace innerHTML only when it changed, keeping what the user typed in inputs */
  UI.setHTML = (el, html) => {
    if (el.__html === html) return;
    el.__html = html;
    const act = document.activeElement, saved = {};
    el.querySelectorAll('input[id],textarea[id]').forEach(i => {
      saved[i.id] = { v: i.value, changed: i.value !== i.defaultValue, f: act === i, s: i.selectionStart, e: i.selectionEnd };
    });
    el.innerHTML = html;
    showImages(el);
    for (const id in saved) {
      const i = el.querySelector('#' + id), sv = saved[id];
      if (!i) continue;
      if (sv.changed || sv.f) i.value = sv.v;
      if (sv.f) { i.focus(); try { i.setSelectionRange(sv.s, sv.e); } catch (e) { /* not text */ } }
    }
    const auto = el.querySelector('[data-autofocus]'); // a fresh answer box gets the cursor
    if (auto && !(auto.id in saved)) auto.focus();
  };

  /* Countdown bars: <i data-deadline=ms data-total=ms>, and numbers: <span data-count=ms> */
  setInterval(() => {
    document.querySelectorAll('[data-count]').forEach(el => { el.textContent = Math.max(0, Math.ceil((+el.dataset.count - UI.now()) / 1000)); });
    document.querySelectorAll('[data-deadline]').forEach(el => {
      const d = +el.dataset.deadline, t = +el.dataset.total || 1, left = Math.max(0, d - UI.now());
      el.style.width = (left / t) * 100 + '%';
      el.classList.toggle('low', left < t * 0.3);
    });
  }, 100);

  /* ---------- the game went away ---------- */
  UI.GIVE_UP_MS = 60000; // how long a screen keeps trying before it decides the host has gone
  // Back to the join page, which says why
  UI.leave = (why, code) => location.replace('index.html?why=' + why + (code ? '&code=' + encodeURIComponent(code) : ''));
  // Times how long a connection has been down, counting only while someone can see the page
  UI.patience = onGiveUp => {
    let since = 0;
    document.addEventListener('visibilitychange', () => { since = 0; }); // a phone back from sleep gets a fresh try
    return {
      up() { since = 0; },
      down() {
        if (document.visibilityState !== 'visible') return;
        since = since || Date.now();
        if (Date.now() - since > UI.GIVE_UP_MS) { since = 0; onGiveUp(); }
      },
    };
  };
  UI.lost = code => {
    if (UI.p2p) return UI.leave('lost', code);
    // The exe's pages come from the game itself, so there is nowhere to go: say so and keep trying
    if (UI.$('#gone')) return;
    const d = document.createElement('div');
    d.id = 'gone'; d.className = 'gone';
    d.innerHTML = '<h1 class="logo">Game closed</h1><p>Lost the connection to the host. You can close this page.</p><p class="muted">If the game comes back, this screen will too.</p>';
    document.body.appendChild(d);
  };
  UI.found = () => { const d = UI.$('#gone'); if (d) d.remove(); };

  /* WebSocket with auto-reconnect. hello: object or function returning the handshake message. */
  UI.connect = (hello, h) => {
    let ws, closed = false, retry = 500;
    const patience = UI.patience(() => h.lost && h.lost());
    const open = () => {
      ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
      ws.onopen = () => { retry = 500; patience.up(); UI.found(); h.status && h.status(true); ws.send(JSON.stringify({ ...(typeof hello === 'function' ? hello() : hello), have: UI.have() })); };
      ws.onmessage = e => {
        const m = JSON.parse(e.data);
        if (m.t === 'state') { UI.skew = m.s.now - Date.now(); UI.theme(m.s.settings.theme); UI.look(m.s); h.state && h.state(m.s); }
        else {
          if (m.t === 'img') { ws.send('{"t":"ack"}'); return UI.addImage(m); }
          if (m.t === 'preload') return UI.preload(m.url);
          if (m.t === 'err' && m.fatal) { closed = true; }
          if (m.t === 'kicked' || m.t === 'closed') { closed = true; }
          h[m.t] && h[m.t](m);
        }
      };
      ws.onclose = () => { if (closed) return; h.status && h.status(false); patience.down(); setTimeout(open, (retry = Math.min(retry * 1.6, 4000))); };
    };
    open();
    return { send: o => ws && ws.readyState === 1 && ws.send(JSON.stringify(o)), close: () => { closed = true; ws && ws.close(); } };
  };

  UI.loadInfo = () => fetch('/api/info').then(r => r.json()).then(i => { UI.urls = i.urls.length ? i.urls : [location.origin]; return UI.urls; }).catch(() => UI.urls);

  /* ---------- sound ---------- */
  let ac;
  UI.unlock = () => { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); } catch (e) { /* no audio */ } };
  addEventListener('pointerdown', UI.unlock);
  addEventListener('keydown', UI.unlock);
  UI.beep = (f, dur = 0.15, type = 'sine', vol = 0.12, delay = 0) => {
    if (!ac || UI.muted) return;
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + delay;
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
  };
  UI.sfx = (prev, s) => {
    if (s.intro !== null && s.intro >= 0 && (!prev || prev.intro !== s.intro)) { UI.beep(392, 0.18, 'triangle'); UI.beep(587, 0.3, 'triangle', 0.12, 0.12); }
    const mini = UI.mini && UI.mini[s.phase];
    if (mini) mini.sfx(prev, s);
    const b = s.cur, a = prev && prev.cur;
    const sig = c => (c ? [c.c, c.r, c.state, c.buzzer, c.tried.length].join(':') : '');
    if (b && b.countdown && !(a && a.countdown)) UI.beep(520, 0.25, 'square', 0.1);
    if (sig(a) !== sig(b) && b) {
      if (b.state === 'open') UI.beep(660, 0.12, 'triangle');
      else if (b.state === 'buzzed') UI.cue('buzz', () => { UI.beep(880, 0.12, 'square', 0.1); UI.beep(1175, 0.2, 'square', 0.1, 0.1); });
      else if (b.state === 'wager') { [523, 659, 784, 1047].forEach((f, i) => UI.beep(f, 0.25, 'triangle', 0.12, i * 0.12)); }
      else if (b.state === 'answer') {
        if (b.result === 'correct') UI.cue('correct', () => { UI.beep(784, 0.15, 'triangle'); UI.beep(1047, 0.3, 'triangle', 0.12, 0.13); });
        else UI.cue('wrong', () => UI.beep(150, 0.5, 'sawtooth', 0.1));
      }
    }
    if (prev && prev.phase !== s.phase && s.phase === 'over') UI.cue('win', () => [523, 659, 784, 1047, 1319].forEach((f, i) => UI.beep(f, 0.3, 'triangle', 0.12, i * 0.13)));
  };

  /* ---------- rendering ---------- */
  UI.board = (s, pick) => {
    const n = s.cats.length, rows = s.cats[0].vals.length;
    let h = `<div class="board ${pick ? 'pick' : ''}" style="grid-template-columns:repeat(${n},minmax(0,1fr))">`;
    s.cats.forEach(c => (h += `<div class="hd">${esc(c.name)}</div>`));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < n; c++) {
        const key = c + ',' + r, used = s.used.includes(key), dd = s.ddKeys && s.ddKeys.includes(key);
        h += `<div class="cell ${used ? 'used' : ''}" data-c="${c}" data-r="${r}">${used ? '' : money(s.cats[c].vals[r])}${dd && !used ? '<span class="ddtag">DD</span>' : ''}</div>`;
      }
    }
    return h + '</div>';
  };

  UI.introSlide = s => (s.intro < 0
    ? `<div class="clue slide"><div class="dd">${esc(s.stage.name)}</div><div class="status muted">Get ready for the categories…</div></div>`
    : `<div class="clue slide"><div class="meta">Category ${s.intro + 1} of ${s.cats.length}</div><div class="category">${esc(s.cats[s.intro].name)}</div></div>`);

  UI.scores = s => {
    const cur = s.cur || s.song || s.blank;
    if (!s.players.length) return '<div class="muted center">No players yet</div>';
    return '<div class="scores">' + s.players.map(p => {
      const c = ['pcard'];
      if (s.control === p.id && (s.phase === 'board' || s.phase === 'clue')) c.push('ctl');
      if (cur && cur.state === 'buzzed' && cur.buzzer === p.id) c.push('buzzed');
      if (cur && cur.tried.includes(p.id)) c.push('tried');
      if (!p.connected) c.push('off');
      const team = s.teams ? `<div class="mates">${s.members.filter(m => m.team === p.id).map(m => esc(m.name)).join(', ')}</div>` : '';
      return `<div class="${c.join(' ')}"><div class="nm">${esc(p.name)}</div><div class="sc ${p.score < 0 ? 'neg' : ''}">${money(p.score)}</div>${team}</div>`;
    }).join('') + '</div>';
  };

  const timer = (deadline, total) => `<div class="timer"><i data-deadline="${deadline}" data-total="${total}"></i></div>`;

  /* ---------- the end of the game: podium, awards, confetti ---------- */
  const AWARDS = {
    fast: { icon: '⚡', title: 'Fastest finger', note: n => (n / 1000).toFixed(2) + ' seconds to buzz' },
    right: { icon: '🎯', title: 'Sharpshooter', note: n => n + ' correct answer' + (n === 1 ? '' : 's') },
    streak: { icon: '🔥', title: 'Hot streak', note: n => n + ' right in a row' },
    bet: { icon: '🎲', title: 'High roller', note: n => money(n) + ' on the line' },
  };
  const CONFETTI = ['#ffcc33', '#ff4d5e', '#2ecc71', '#3aa0ff', '#ff8a3d', '#c77dff'];
  UI.ending = s => {
    const sorted = [...s.players].sort((a, b) => b.score - a.score);
    const rank = sorted.map((p, i) => 1 + sorted.findIndex(q => q.score === p.score));
    const top = sorted.length ? sorted[0].score : 0;
    const champs = sorted.filter(p => p.score === top);
    const win = top > 0 || sorted.length === 1 ? champs : [];
    const first3 = sorted.slice(0, 3).map((p, i) => ({ p, r: rank[i] }));
    // 2nd place on the left, 1st in the middle, 3rd on the right
    const order = [first3[1], first3[0], first3[2]].filter(Boolean);
    const place = r => ['', '1st', '2nd', '3rd'][r] || r + 'th';
    const names = list => list.map(p => esc(p.name)).join(' & ');
    const mates = p => (s.teams ? `<div class="mates">${s.members.filter(m => m.team === p.id).map(m => esc(m.name)).join(', ')}</div>` : '');
    const confetti = win.length ? '<div class="confetti" aria-hidden="true">' + Array.from({ length: 44 }, (_, i) =>
      `<i style="--x:${(i * 37 + 11) % 100}%;--d:${((i * 7) % 11) * 0.28}s;--t:${3.2 + (i % 5) * 0.55}s;--c:${CONFETTI[i % CONFETTI.length]};--r:${(i % 2 ? 1 : -1) * (180 + (i % 4) * 90)}deg"></i>`).join('') + '</div>' : '';
    const awards = (s.awards || []).map(a => {
      const d = AWARDS[a.id];
      return d ? `<div class="award"><span class="ic">${d.icon}</span><b>${d.title}</b><span class="who">${a.pids.map(id => esc((s.players.find(p => p.id === id) || { name: '?' }).name)).join(' & ')}</span><small>${d.note(a.n)}</small></div>` : '';
    }).join('');
    return `<div class="clue over">${confetti}<div class="dd">GAME OVER</div>` +
      (win.length ? `<div class="champ">🏆 <b>${names(win)}</b> ${win.length > 1 ? 'tie for the win!' : 'wins!'}</div>` : '') +
      `<div class="podium">` + order.map(({ p, r }) => `<div class="step r${Math.min(r, 3)}${win.includes(p) ? ' champion' : ''}"><div class="pn">${esc(p.name)}</div>${mates(p)}<div class="ps ${p.score < 0 ? 'neg' : ''}">${money(p.score)}</div><div class="block"><span>${place(r)}</span></div></div>`).join('') + '</div>' +
      (awards ? `<div class="awards">${awards}</div>` : '') +
      (sorted.length > 3 ? '<div class="results">' + sorted.slice(3).map((p, i) => `<div class="res"><span><span class="rank">${rank[i + 3]}</span> <b>${esc(p.name)}</b></span><b>${money(p.score)}</b></div>`).join('') + '</div>' : '') + '</div>';
  };

  UI.stage = (s, opts) => {
    opts = opts || {};
    const host = s.role === 'host', cur = s.cur, f = s.final;
    switch (s.phase) {
      case 'lobby': {
        const lan = (UI.urls.length ? UI.urls : [location.origin]).map(u => esc(u.replace(/^https?:\/\//, ''))).join(' &nbsp;or&nbsp; ');
        const where = s.publicUrl
          ? `<div class="muted" style="font-size:1.3rem">Join from anywhere at</div>
             <div style="font-size:clamp(1rem,2.4vw,1.7rem);font-weight:700;overflow-wrap:anywhere">${esc(s.publicUrl)}</div>`
          : `<div class="muted" style="font-size:1.3rem">Join at</div>
             <div style="font-size:clamp(1.1rem,3vw,2rem);font-weight:700">${lan}</div>`;
        return `<div class="center" style="padding:2vh 0">
          ${where}
          <div class="muted" style="font-size:1.3rem;margin-top:.6em">and enter code</div>
          <div class="big-code">${esc(s.code)}</div>
          ${s.teams
            ? `<div class="teamlist">${s.players.map(t => `<div class="card"><b>${esc(t.name)}</b><div>${s.members.filter(m => m.team === t.id).map(m => `<span class="chip"><span class="dot ${m.connected ? '' : 'off'}"></span>${esc(m.name)}</span>`).join('') || '<span class="muted">nobody yet</span>'}</div></div>`).join('')}</div>`
            : `<div style="margin-top:1em">${s.players.map(p => `<span class="chip"><span class="dot ${p.connected ? '' : 'off'}"></span>${esc(p.name)}</span>`).join('') || '<span class="muted">Waiting for players…</span>'}</div>`}
        </div>`;
      }
      case 'board':
        if (s.intro !== null) return UI.introSlide(s);
        return (s.stage.boards > 1 ? `<h2 class="logo center">${esc(s.stage.name)}</h2>` : '') + UI.board(s, opts.pick);
      case 'clue': {
        const cat = s.cats[cur.c].name, name = cur.buzzer ? esc(UI.who(s, cur.buzzer)) : '';
        let h = '<div class="clue">';
        if (cur.state === 'wager') {
          h += `<div class="meta">${esc(cat)}</div><div class="dd">DAILY DOUBLE!</div>`;
          h += `<div class="status gold">${esc(UI.name(s, s.control))} is making a wager…</div>`;
          if (host) h += `<div class="q" style="font-size:1.4rem;opacity:.85">${esc(cur.q)}</div>`;
        } else {
          h += `<div class="meta">${esc(cat)} — ${cur.dd ? 'Daily Double ' + money(cur.wager) : money(cur.v)}</div>`;
          if (cur.hidden && !host) h += '<div class="q muted">Clue hidden</div>';
          else {
            h += UI.pic(cur.img);
            h += `<div class="q">${esc(cur.q)}</div>`;
            if (cur.hidden) h += '<div class="muted">Hidden from players while they answer</div>';
          }
          if (cur.state === 'open') h += (cur.countdown ? `<div class="status bad lastcall">LAST CALL <span data-count="${cur.deadline}">5</span></div>` : '<div class="status open">BUZZERS OPEN</div>') + (cur.deadline ? timer(cur.deadline, cur.total) : '');
          else if (cur.state === 'buzzed') h += `<div class="status gold">${name} ${cur.dd ? 'answers' : 'buzzed in'}!</div>${cur.deadline ? timer(cur.deadline, cur.total) : ''}`;
          else if (cur.state === 'reading') h += `<div class="status muted">${cur.lastWrong ? 'Buzzers closed' : ''}</div>`;
        }
        if (cur.state === 'answer') {
          h += `<div class="ans">${esc(cur.a)}</div>`;
          const msg = cur.result === 'correct' ? `<span class="status open">✔ ${esc(UI.name(s, cur.buzzer))} got it!</span>`
            : cur.result === 'wrong' ? '<span class="status bad">✘ Incorrect</span>' : '<span class="status muted">Nobody got it</span>';
          h += msg;
        } else if (host && cur.a !== undefined) {
          h += `<div class="hostans"><small>Answer (host only)</small>${esc(cur.a)}</div>`;
        }
        return h + '</div>';
      }
      case 'final_wager':
      case 'final_clue':
      case 'final_reveal': {
        const nPl = s.players.length;
        let h = `<div class="clue"><div class="meta">Final Jeopardy</div><div class="dd" style="font-size:clamp(1.6rem,5vw,3.6rem)">${esc(f.cat || '—')}</div>`;
        if (s.phase === 'final_wager') h += `<div class="status gold">Players are wagering… (${f.wagered.length} of ${nPl} ready)</div>`;
        else {
          h += `<div class="q">${esc(f.q)}</div>`;
          if (s.phase === 'final_clue') h += `<div class="status gold">Write your answers… (${f.answered.length} of ${nPl} in)</div>`;
          else {
            if (f.shown) h += `<div class="ans">${esc(f.a)}</div>`;
            else if (host) h += `<div class="hostans"><small>Answer (players can’t see it yet)</small>${esc(f.a)}</div>`;
            const order = s.players.filter(p => f.revealed[p.id]);
            h += '<div class="results">' + order.map(p => {
              const r = f.revealed[p.id], cl = r.correct === null ? '' : r.correct ? 'ok' : 'no';
              return `<div class="res ${cl}"><div><b>${esc(p.name)}</b><br><span class="muted">“${esc(r.answer || '—')}”</span></div><div style="text-align:right">wagered ${money(r.wager)}<br><b>${r.correct === null ? '…' : r.correct ? '+' + money(r.wager) : '-' + money(r.wager)}</b></div></div>`;
            }).join('') + '</div>';
          }
        }
        return h + '</div>';
      }
      case 'over': return UI.ending(s);
    }
    return UI.mini && UI.mini[s.phase] ? UI.mini[s.phase].stage(s) : '';
  };
})();
