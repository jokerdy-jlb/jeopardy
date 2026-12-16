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

  /* Replace innerHTML only when it changed, keeping what the user typed in inputs */
  UI.setHTML = (el, html) => {
    if (el.__html === html) return;
    el.__html = html;
    const act = document.activeElement, saved = {};
    el.querySelectorAll('input[id],textarea[id]').forEach(i => {
      saved[i.id] = { v: i.value, changed: i.value !== i.defaultValue, f: act === i, s: i.selectionStart, e: i.selectionEnd };
    });
    el.innerHTML = html;
    for (const id in saved) {
      const i = el.querySelector('#' + id), sv = saved[id];
      if (!i) continue;
      if (sv.changed || sv.f) i.value = sv.v;
      if (sv.f) { i.focus(); try { i.setSelectionRange(sv.s, sv.e); } catch (e) { /* not text */ } }
    }
    const auto = el.querySelector('[data-autofocus]'); // a fresh answer box gets the cursor
    if (auto && !(auto.id in saved)) auto.focus();
  };

  /* Countdown bars: <i data-deadline=ms data-total=ms> */
  setInterval(() => {
    document.querySelectorAll('[data-deadline]').forEach(el => {
      const d = +el.dataset.deadline, t = +el.dataset.total || 1, left = Math.max(0, d - UI.now());
      el.style.width = (left / t) * 100 + '%';
      el.classList.toggle('low', left < t * 0.3);
    });
  }, 100);

  /* WebSocket with auto-reconnect. hello: object or function returning the handshake message. */
  UI.connect = (hello, h) => {
    let ws, closed = false, retry = 500;
    const open = () => {
      ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
      ws.onopen = () => { retry = 500; h.status && h.status(true); ws.send(JSON.stringify(typeof hello === 'function' ? hello() : hello)); };
      ws.onmessage = e => {
        const m = JSON.parse(e.data);
        if (m.t === 'state') { UI.skew = m.s.now - Date.now(); UI.theme(m.s.settings.theme); h.state && h.state(m.s); }
        else {
          if (m.t === 'err' && m.fatal) { closed = true; }
          if (m.t === 'kicked') { closed = true; }
          h[m.t] && h[m.t](m);
        }
      };
      ws.onclose = () => { if (closed) return; h.status && h.status(false); setTimeout(open, (retry = Math.min(retry * 1.6, 4000))); };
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
    const mini = UI.mini && UI.mini[s.phase];
    if (mini) mini.sfx(prev, s);
    const b = s.cur, a = prev && prev.cur;
    const sig = c => (c ? [c.c, c.r, c.state, c.buzzer, c.tried.length].join(':') : '');
    if (sig(a) !== sig(b) && b) {
      if (b.state === 'open') UI.beep(660, 0.12, 'triangle');
      else if (b.state === 'buzzed') { UI.beep(880, 0.12, 'square', 0.1); UI.beep(1175, 0.2, 'square', 0.1, 0.1); }
      else if (b.state === 'wager') { [523, 659, 784, 1047].forEach((f, i) => UI.beep(f, 0.25, 'triangle', 0.12, i * 0.12)); }
      else if (b.state === 'answer') {
        if (b.result === 'correct') { UI.beep(784, 0.15, 'triangle'); UI.beep(1047, 0.3, 'triangle', 0.12, 0.13); }
        else UI.beep(150, 0.5, 'sawtooth', 0.1);
      }
    }
    if (prev && prev.phase !== s.phase && s.phase === 'over') [523, 659, 784, 1047, 1319].forEach((f, i) => UI.beep(f, 0.3, 'triangle', 0.12, i * 0.13));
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

  UI.scores = s => {
    const cur = s.cur || s.song;
    if (!s.players.length) return '<div class="muted center">No players yet</div>';
    return '<div class="scores">' + s.players.map(p => {
      const c = ['pcard'];
      if (s.control === p.id && (s.phase === 'board' || s.phase === 'clue')) c.push('ctl');
      if (cur && cur.state === 'buzzed' && cur.buzzer === p.id) c.push('buzzed');
      if (cur && cur.tried.includes(p.id)) c.push('tried');
      if (!p.connected) c.push('off');
      return `<div class="${c.join(' ')}"><div class="nm">${esc(p.name)}</div><div class="sc ${p.score < 0 ? 'neg' : ''}">${money(p.score)}</div></div>`;
    }).join('') + '</div>';
  };

  const timer = (deadline, total) => `<div class="timer"><i data-deadline="${deadline}" data-total="${total}"></i></div>`;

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
          <div style="margin-top:1em">${s.players.map(p => `<span class="chip"><span class="dot ${p.connected ? '' : 'off'}"></span>${esc(p.name)}</span>`).join('') || '<span class="muted">Waiting for players…</span>'}</div>
        </div>`;
      }
      case 'board':
        return (s.stage.boards > 1 ? `<h2 class="logo center">${esc(s.stage.name)}</h2>` : '') + UI.board(s, opts.pick);
      case 'clue': {
        const cat = s.cats[cur.c].name, name = cur.buzzer ? esc(UI.name(s, cur.buzzer)) : '';
        let h = '<div class="clue">';
        if (cur.state === 'wager') {
          h += `<div class="meta">${esc(cat)}</div><div class="dd">DAILY DOUBLE!</div>`;
          h += `<div class="status gold">${esc(UI.name(s, s.control))} is making a wager…</div>`;
          if (host) h += `<div class="q" style="font-size:1.4rem;opacity:.85">${esc(cur.q)}</div>`;
        } else {
          h += `<div class="meta">${esc(cat)} — ${cur.dd ? 'Daily Double ' + money(cur.wager) : money(cur.v)}</div>`;
          if (cur.hidden && !host) h += '<div class="q muted">Clue hidden</div>';
          else {
            if (cur.img) h += `<img src="${esc(cur.img)}" alt="">`;
            h += `<div class="q">${esc(cur.q)}</div>`;
            if (cur.hidden) h += '<div class="muted">Hidden from players while they answer</div>';
          }
          if (cur.state === 'open') h += `<div class="status open">BUZZERS OPEN</div>${cur.deadline ? timer(cur.deadline, cur.total) : ''}`;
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
            if (f.a !== undefined) h += `<div class="ans">${esc(f.a)}</div>`;
            const order = s.players.filter(p => f.revealed[p.id]);
            h += '<div class="results">' + order.map(p => {
              const r = f.revealed[p.id], cl = r.correct === null ? '' : r.correct ? 'ok' : 'no';
              return `<div class="res ${cl}"><div><b>${esc(p.name)}</b><br><span class="muted">“${esc(r.answer || '—')}”</span></div><div style="text-align:right">wagered ${money(r.wager)}<br><b>${r.correct === null ? '…' : r.correct ? '+' + money(r.wager) : '-' + money(r.wager)}</b></div></div>`;
            }).join('') + '</div>';
          }
        }
        return h + '</div>';
      }
      case 'over': {
        const rank = [...s.players].sort((a, b) => b.score - a.score);
        const top = rank.length ? rank[0].score : 0;
        return `<div class="clue"><div class="dd">GAME OVER</div><div class="results">` + rank.map((p, i) =>
          `<div class="res ${p.score === top ? 'ok' : ''}"><span><span class="rank">${i + 1}</span> <b>${esc(p.name)}</b> ${p.score === top && top > 0 ? '🏆' : ''}</span><b>${money(p.score)}</b></div>`).join('') + '</div></div>';
      }
    }
    return UI.mini && UI.mini[s.phase] ? UI.mini[s.phase].stage(s) : '';
  };
})();
