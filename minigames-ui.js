/* Minigame screens: the big stage (host and TV), the player's device, and the host's buttons */
(function () {
  const UI = window.UI, { esc, money, name } = UI;
  const timer = (deadline, total) => (deadline ? `<div class="timer"><i data-deadline="${deadline}" data-total="${total}"></i></div>` : '');
  const eq = '<div class="eq"><i></i><i></i><i></i><i></i><i></i></div>';
  const btn = (cls, h, label, attrs) => `<button class="${cls}" data-h="${h}" ${attrs || ''}>${label}</button>`;
  const big = (icon, text) => `<div class="msg"><div class="dd">${icon}</div><br>${text}</div>`;

  const buzzBeep = () => { UI.beep(880, 0.12, 'square', 0.1); UI.beep(1175, 0.2, 'square', 0.1, 0.1); };
  const rightBeep = () => { UI.beep(784, 0.15, 'triangle'); UI.beep(1047, 0.3, 'triangle', 0.12, 0.13); };
  const signed = n => (n > 0 ? '+' : '') + money(n);
  const costs = n => (n ? `A wrong one costs ${money(n)}` : 'No penalty for a wrong one');
  const minus = n => (n ? ` −${money(n)}` : '');

  /* ---------------- Guess the Song ---------------- */
  const song = {
    stage(s) {
      const g = s.song, host = s.role === 'host';
      let h = `<div class="clue"><div class="meta">Guess the Song — ${g.index + 1} of ${g.count} · ${money(g.points)}</div>`;
      if (g.state === 'ready') h += '<div class="dd">🎵</div><div class="status muted">Get ready to listen…</div>';
      else if (g.state === 'listening') h += eq + `<div class="status open">${g.mode === 'buzz' ? 'BUZZ IN WHEN YOU KNOW IT' : 'Listen carefully…'}</div>` + timer(g.deadline, g.total);
      else if (g.state === 'buzzed') h += `<div class="status gold">${esc(UI.who(s, g.buzzer))} buzzed in!</div>`;
      else if (g.state === 'guessing') h += `<div class="status gold">Type your guess! (${g.answered.length} of ${s.players.length} in)</div>`;
      else {
        h += `<div class="ans">${esc(g.answer || '—')}</div>`;
        if (g.mode === 'buzz') h += g.correct.length ? `<span class="status open">✔ ${esc(name(s, g.correct[0]))} got it!</span>` : '<span class="status muted">Nobody got it</span>';
      }
      if (g.playing && g.state === 'answer') h += eq;
      if (g.mode === 'guess' && (g.state === 'answer' || (host && g.state === 'guessing'))) {
        h += '<div class="results">' + s.players.map(p => {
          const award = g.awards[p.id], text = g.guesses[p.id];
          const who = `<div><b>${esc(p.name)}</b><br><span class="muted">${text ? '“' + esc(text) + '”' : 'no guess yet'}</span></div>`;
          const cls = award > 0 ? 'ok' : award < 0 ? 'no' : '';
          if (!host) return `<div class="res ${cls}">${who}<b>${award ? signed(award) : ''}</b></div>`;
          const pick = (value, style, label) => btn('small ' + (award === value ? style : 'ghost'), 'song:award', label, `data-pid="${p.id}" data-points="${value}"`);
          return `<div class="res ${cls}">${who}<div class="award">${pick(g.points, 'good', signed(g.points))}${pick(0, 'primary', 'No points')}${pick(-g.points, 'bad', signed(-g.points))}
            <input id="aw-${g.index}-${p.id}" data-change="song:award" data-pid="${p.id}" type="number" placeholder="Other" aria-label="Other amount for ${esc(p.name)}" value="${award === undefined ? '' : award}"></div></div>`;
        }).join('') + '</div>';
      }
      if (host && g.state !== 'answer') h += `<div class="hostans"><small>Answer (host only)</small>${esc(g.answer || '(none entered)')}</div>`;
      return h + '</div>';
    },
    player(s, me) {
      const g = s.song, tried = g.tried.includes(me.id);
      const head = `<div class="qbox"><small>Guess the Song — ${g.index + 1} of ${g.count} · ${money(g.points)}</small>${s.settings.songOnPlayers ? 'Sound plays on your device' : 'Listen on the host’s stream'}</div>`;
      const tile = (cls, text, sub) => `<div class="buzz ${cls}" style="pointer-events:none">${text}${sub ? `<small>${sub}</small>` : ''}</div>`;
      if (g.state === 'answer') {
        const ok = g.correct.includes(me.id), mine = g.awards[me.id];
        if (mine) return head + `<div class="qbox" style="background:var(--panel2)"><small>Answer</small>${esc(g.answer || '—')}</div><div class="msg"><span class="status ${mine > 0 ? 'open' : 'bad'}">${mine > 0 ? '✔' : '✘'} ${signed(mine)}</span></div>`;
        return head + `<div class="qbox" style="background:var(--panel2)"><small>Answer</small>${esc(g.answer || '—')}</div><div class="msg">${ok ? `<span class="status open">✔ You got it! +${money(g.points)}</span>` : g.correct.length ? esc(g.correct.map(id => name(s, id)).join(', ')) + ' got it' : 'Nobody got it'}</div>`;
      }
      if (g.mode === 'buzz') {
        if (g.state === 'listening') return head + (tried ? tile('', 'LOCKED OUT', 'You already tried this one') : '<button class="buzz go" data-buzz>BUZZ!</button>');
        if (g.state === 'buzzed') return head + (g.buzzer === me.id ? tile('me', 'YOU’RE UP!', `Say your answer. ${costs(g.penalty)}`) : tile('them', esc(UI.who(s, g.buzzer)) + ' buzzed in'));
        return head + tile('', 'WAIT…', tried ? 'You already tried' : 'The song is about to play');
      }
      if (g.state === 'guessing') {
        const mine = g.guesses[me.id] || '';
        return head + `<div class="card"><label for="sg-${g.index}">Your guess</label><input id="sg-${g.index}" data-enter="sguess" maxlength="200" autocomplete="off" value="${esc(mine)}">
          <button class="primary" style="width:100%;margin-top:.8em" data-act="sguess">${mine ? 'Update guess' : 'Submit guess'}</button>${mine ? '<p class="center" style="color:var(--good)">✔ Submitted</p>' : ''}</div>`;
      }
      return head + big('🎵', g.state === 'listening' ? 'Listen… you’ll type your guess when it stops.' : 'The song is about to play');
    },
    controls(s, h) {
      const g = s.song, cur = s.song;
      const err = UI.song.error ? `<div class="err" style="width:100%;text-align:center">${esc(UI.song.error)}</div>` : '';
      const clip = g.mode === 'guess' ? `<label style="margin:0">Clip (s)</label><input id="cs-${g.index}" data-change="song:secs" type="number" min="0" max="600" value="${g.playSecs}" style="width:6em">` : '';
      const last = g.index + 1 >= g.count;
      if (g.state === 'ready') return err + clip + btn('primary', 'song:play', (g.playedMs ? '▶ Resume song' : '▶ Play song') + ' <kbd>Space</kbd>') + btn('ghost', 'song:reveal', 'Skip / reveal');
      if (g.state === 'listening') return err + btn('ghost', 'song:stop', g.mode === 'guess' ? '⏹ Stop and take guesses' : '⏹ Pause') + btn('ghost', 'song:reveal', 'Reveal answer');
      if (cur.state === 'buzzed') return err + btn('good', 'song:judge', '✔ Correct <kbd>Y</kbd>', 'data-correct="1"') + btn('bad', 'song:judge', `✘ Incorrect${minus(g.penalty)} <kbd>N</kbd>`, 'data-correct="0"') + btn('ghost', 'song:reveal', 'Skip / reveal');
      if (g.state === 'guessing') return err + clip + btn('ghost', 'song:play', '↻ Replay clip') + btn('primary', 'song:reveal', 'Reveal answer');
      return err + (g.playing ? btn('ghost', 'song:stop', '⏹ Stop music') : btn('ghost', 'song:play', '▶ Play it again')) +
        btn('primary', 'song:next', (last ? h.nextLabel(s, 'Continue to ') : 'Next song ▶') + ' <kbd>Space</kbd>');
    },
    sfx(a, b) {
      if (!a || !b.song || a.phase !== b.phase || a.song.state === b.song.state) return;
      if (b.song.state === 'buzzed') UI.cue('buzz', buzzBeep);
      else if (b.song.state === 'answer' && b.song.correct.length) UI.cue('correct', rightBeep);
    },
  };

  /* ---------------- Fast Money ---------------- */
  function reveal(s) {
    const m = s.money, host = s.role === 'host';
    let h = `<div class="clue fm"><div class="meta">Fast Money — results</div>`;
    if (!m.contestants.length) return h + '<div class="status muted">Nobody was available to play.</div></div>';
    h += `<div class="fmgrid" style="grid-template-columns:repeat(${m.contestants.length},minmax(130px,1fr))">`;
    h += m.contestants.map(id => `<div class="fmhead">${esc(name(s, id))}<b>${m.totals[id]} pts</b></div>`).join('');
    m.board.forEach((row, qi) => {
      h += `<div class="fmq">${esc(row.q)}</div>`;
      h += row.cells.map(c => {
        const step = c.points !== null ? 2 : c.text !== null ? 1 : 0;
        if (!host) return `<div class="fmcell s${step}"><span>${step ? esc(c.text || '—') : '• • •'}</span><b>${step === 2 ? c.points : ''}</b></div>`;
        const typed = m.answers[c.pid][qi], match = m.matches[c.pid][qi];
        const pick = step === 2 ? '' : `<select id="mm-${c.pid}-${qi}" data-match data-pid="${c.pid}" data-qi="${qi}" aria-label="Which survey answer this counts as"><option value="-1">No match (0)</option>` +
          m.questions[qi].answers.map((a, i) => `<option value="${i}" ${i === match ? 'selected' : ''}>${esc(a.text)} (${a.points})</option>`).join('') + '</select>';
        return `<div class="fmslot"><button class="fmcell s${step}" data-h="money:show" data-pid="${c.pid}" data-qi="${qi}" ${step === 2 ? 'disabled' : ''}>
          <span>${esc(typed || '—')}</span><b>${step === 2 ? c.points : step === 1 ? 'show points' : 'show answer'}</b></button>${pick}</div>`;
      }).join('');
    });
    return h + '</div></div>';
  }

  const fastMoney = {
    stage(s) {
      const m = s.money, host = s.role === 'host';
      if (m.state === 'reveal') return reveal(s);
      let h = '<div class="clue"><div class="meta">Fast Money</div>';
      if (m.state === 'intro') {
        h += '<div class="dd">FAST MONEY</div><div class="status gold">One at a time. No repeating an earlier answer!</div>' +
          (!m.done.length && m.contestants.length > 1 ? '<div class="muted">The host picks who goes first</div>' : '') + '<div>' +
          m.contestants.map(id => `<span class="chip">${m.done.includes(id) ? '✔ ' : ''}${esc(name(s, id))}</span>`).join('') + '</div>';
      } else {
        h += `<div class="status gold" style="font-size:2rem">${esc(name(s, m.current))} is answering</div><div class="muted">${m.answered} of ${m.count} answered</div>`;
        h += timer(m.deadline, m.total);
        if (host) {
          h += `<div class="q" style="font-size:1.6rem">${esc(m.question.text)}</div>`;
          if (m.dup) h += '<div class="status bad">Already said! They need a different answer.</div>';
          h += '<div class="results">' + m.questions.map((q, i) => {
            const a = m.answers[m.current][i], earlier = m.done.map(id => m.answers[id][i]).filter(Boolean);
            return `<div class="res"><div><span class="muted">${esc(q.q)}</span><br><b>${esc(a || '…')}</b>${earlier.length ? `<br><small class="muted">already said: ${esc(earlier.join(', '))}</small>` : ''}</div>` +
              (a ? btn('small ghost', 'money:reject', '✖ Repeat', `data-qi="${i}"`) : '') + '</div>';
          }).join('') + '</div>';
        }
      }
      return h + '</div>';
    },
    player(s, me) {
      const m = s.money, playing = m.contestants.includes(me.id);
      if (m.state === 'reveal') return `<div class="stage">${reveal(s)}</div>`;
      if (m.current === me.id && m.state === 'turn') {
        const q = m.question, head = `<div class="qbox"><small>Question ${q.index + 1} of ${m.count} · ${m.answered} answered</small>${esc(q.text)}</div>${timer(m.deadline, m.total)}`;
        if (m.mode === 'host') return head + big('🎤', 'Say your answer out loud. The host is typing.' + (m.dup ? '<br><span class="status bad">Already said! Try another.</span>' : ''));
        const id = `ma-${q.index}`;
        return head + `${m.dup ? '<div class="status bad center">Already said! Try another.</div>' : ''}<div class="card">
          <label for="${id}">Your answer</label><input id="${id}" data-enter="manswer" data-autofocus data-qi="${q.index}" maxlength="80" autocomplete="off">
          <div class="row" style="margin-top:.8em"><button class="primary grow" data-act="manswer">Submit</button><button class="ghost" data-act="mpass">Pass</button></div></div>`;
      }
      if (m.state === 'turn') return big('💰', `${esc(name(s, m.current))} is answering…` + (playing && !m.done.includes(me.id) ? '<br><span class="muted">You’re up later. No peeking!</span>' : ''));
      return big('💰', !playing ? 'Fast Money! Sit back and watch.' : m.done.includes(me.id) ? 'Your answers are locked in.' : 'You’re playing Fast Money!<br><span class="muted">Wait for the host to start your turn.</span>');
    },
    controls(s, h) {
      const m = s.money;
      if (m.state === 'intro') {
        const first = !m.done.length && m.contestants.length > 1;
        return (first ? '<b style="width:100%;text-align:center">Who goes first?</b>' : '') +
          m.contestants.filter(id => !m.done.includes(id)).map(id => btn('primary', 'money:turn', first ? `${esc(name(s, id))} goes first ▶` : `Start ${esc(name(s, id))}’s turn ▶`, `data-pid="${id}"`) + btn('small ghost', 'money:skip', 'skip', `data-pid="${id}"`)).join('');
      }
      if (m.state === 'turn') {
        const id = `hm-${m.current}-${m.question.index}`;
        return (m.mode === 'host' ? `<input id="${id}" data-enter="money:submit" data-autofocus maxlength="80" autocomplete="off" placeholder="Type what they said" style="width:18em">` + btn('primary', 'money:submit', 'Enter answer') : '') +
          btn('ghost', 'money:pass', 'Pass') + btn('ghost', 'money:end', 'End turn');
      }
      const prize = m.scoring === 'prize' && !m.prized && m.contestants.length ? btn('primary', 'money:prize', `🏆 Award ${money(m.prize)} to the top scorer`) : '';
      const note = m.scoring === 'multiply' ? `<span class="muted">Each point = ${money(m.multiplier)}, added when you show it</span>` : m.prized ? '<span class="muted">Prize awarded</span>' : '';
      return note + prize + btn(prize ? 'ghost' : 'primary', 'money:done', h.nextLabel(s, 'Continue to '));
    },
    sfx(a, b) {
      if (!a || !b.money || a.phase !== b.phase) return;
      if (b.money.dups > a.money.dups) UI.cue('wrong', () => UI.beep(130, 0.5, 'sawtooth', 0.15));
      const shown = x => (x.money.board ? x.money.board.reduce((n, r) => n + r.cells.filter(c => c.points !== null).length, 0) : 0);
      const sum = x => Object.values(x.money.totals).reduce((n, v) => n + v, 0);
      if (shown(b) > shown(a)) {
        if (sum(b) > sum(a)) UI.cue('correct', () => { UI.beep(988, 0.12, 'triangle'); UI.beep(1319, 0.3, 'triangle', 0.12, 0.1); });
        else UI.cue('wrong', () => UI.beep(150, 0.4, 'sawtooth', 0.1));
      }
    },
  };

  /* ---------------- Guess the Blank ---------------- */
  const pic = (image, cls) => `<img class="${cls}" alt="" data-img="${image.key}"${image.url ? ` src="${esc(image.url)}"` : ''}>`;
  const pictures = g => (g.images.length
    ? pic(g.images[g.images.length - 1], 'shot') + (g.images.length > 1 ? `<div class="shots">${g.images.slice(0, -1).map(i => pic(i, 'thumb')).join('')}</div>` : '')
    : '<div class="dd">🖼️</div>');
  const blank = {
    stage(s) {
      const g = s.blank, host = s.role === 'host';
      let h = `<div class="clue"><div class="meta">${esc(g.title)} — ${g.index + 1} of ${g.count}${g.images.length ? ` · image ${g.shot + 1} of ${g.shots}` : ''} · ${money(g.value)}</div>` + pictures(g);
      if (g.state === 'ready') h += '<div class="status muted">Get ready…</div>';
      else if (g.state === 'showing') h += g.mode === 'buzz' ? '<div class="status open">BUZZ IN WHEN YOU KNOW IT</div>' : `<div class="status gold">Type your guess! (${g.answered.length} of ${s.players.length} in)</div>`;
      else if (g.state === 'buzzed') h += `<div class="status gold">${esc(UI.who(s, g.buzzer))} buzzed in!</div>`;
      else {
        h += `<div class="ans">${esc(g.answer || '—')}</div>`;
        h += g.correct.length ? `<span class="status open">✔ ${esc(g.correct.map(id => name(s, id)).join(', '))} got it!</span>` : '<span class="status muted">Nobody got it</span>';
      }
      if (host && g.state !== 'answer') h += `<div class="hostans"><small>Answer (host only)</small>${esc(g.answer || '(none entered)')}</div>`;
      if (g.mode === 'guess' && (g.state === 'answer' || (host && g.state === 'showing'))) {
        h += '<div class="results">' + s.players.map(p => {
          const award = g.awards[p.id], text = g.guesses[p.id];
          const who = `<div><b>${esc(p.name)}</b><br><span class="muted">${text ? '“' + esc(text) + '”' : 'no guess yet'}</span></div>`;
          const cls = award > 0 ? 'ok' : award < 0 ? 'no' : '';
          if (!host) return `<div class="res ${cls}">${who}<b>${award ? signed(award) : ''}</b></div>`;
          const value = award ? Math.abs(award) : g.offer[p.id];
          const pick = (points, style, label) => btn('small ' + (award === points ? style : 'ghost'), 'blank:award', label, `data-pid="${p.id}" data-points="${points}"`);
          return `<div class="res ${cls}">${who}<div class="award">${pick(value, 'good', signed(value))}${pick(0, 'primary', 'No points')}${pick(-value, 'bad', signed(-value))}
            <input id="bw-${g.index}-${p.id}" data-change="blank:award" data-pid="${p.id}" type="number" placeholder="Other" aria-label="Other amount for ${esc(p.name)}" value="${award === undefined ? '' : award}"></div></div>`;
        }).join('') + '</div>';
      }
      return h + '</div>';
    },
    player(s, me) {
      const g = s.blank, mine = g.awards[me.id], tried = g.tried.includes(me.id);
      const head = `<div class="qbox"><small>${esc(g.title)} — ${g.index + 1} of ${g.count} · ${money(g.value)}</small>${g.images.length ? `Image ${g.shot + 1} of ${g.shots}` : 'Get ready'}</div>` +
        (g.images.length ? `<div class="center">${pictures(g)}</div>` : '');
      const tile = (cls, text, sub) => `<div class="buzz ${cls}" style="pointer-events:none">${text}${sub ? `<small>${sub}</small>` : ''}</div>`;
      const result = mine ? `<div class="msg"><span class="status ${mine > 0 ? 'open' : 'bad'}">${mine > 0 ? '✔ You got it!' : '✘'} ${signed(mine)}</span></div>` : '';
      if (g.state === 'answer') return head + `<div class="qbox" style="background:var(--panel2)"><small>Answer</small>${esc(g.answer || '—')}</div>` +
        (result || `<div class="msg">${g.correct.length ? esc(g.correct.map(id => name(s, id)).join(', ')) + ' got it' : 'Nobody got it'}</div>`);
      if (g.state === 'ready') return head + big('🖼️', 'The first image is coming…');
      if (g.mode === 'buzz') {
        if (g.state === 'buzzed') return head + (g.buzzer === me.id ? tile('me', 'YOU’RE UP!', `Say your answer. ${costs(g.penalty)}`) : tile('them', esc(UI.who(s, g.buzzer)) + ' buzzed in'));
        return head + (tried ? tile('', 'LOCKED OUT', 'Wait for the next image') : '<button class="buzz go" data-buzz>BUZZ!</button>');
      }
      if (mine > 0) return head + result;
      const id = `bg-${g.index}-${g.shot}`, sent = g.guesses[me.id];
      return head + `<div class="card">${sent ? `<p class="muted" style="margin-top:0">Your last guess: “${esc(sent)}”</p>` : ''}<label for="${id}">Your guess</label><input id="${id}" data-enter="bguess" maxlength="200" autocomplete="off">
        <button class="primary" style="width:100%;margin-top:.8em" data-act="bguess">Submit guess</button></div>`;
    },
    controls(s, h) {
      const g = s.blank, more = g.shot + 1 < g.shots;
      if (g.state === 'ready') return btn('primary', 'blank:show', '▶ Show first image <kbd>Space</kbd>') + btn('ghost', 'blank:reveal', 'Skip / reveal');
      if (g.state === 'showing') return (more ? btn('primary', 'blank:next', 'Next image ▶ <kbd>Space</kbd>') : '') + btn(more ? 'ghost' : 'primary', 'blank:reveal', 'Reveal answer');
      if (g.state === 'buzzed') return btn('good', 'blank:judge', `✔ Correct +${money(g.value)} <kbd>Y</kbd>`, 'data-correct="1"') + btn('bad', 'blank:judge', `✘ Incorrect${minus(g.penalty)} <kbd>N</kbd>`, 'data-correct="0"') + btn('ghost', 'blank:reveal', 'Skip / reveal');
      return btn('primary', 'blank:done', (g.index + 1 >= g.count ? h.nextLabel(s, 'Continue to ') : 'Next puzzle ▶') + ' <kbd>Space</kbd>');
    },
    sfx(a, b) {
      if (!a || !b.blank || a.phase !== b.phase) return;
      if (b.blank.shot > a.blank.shot) UI.beep(520, 0.15, 'triangle');
      if (a.blank.state === b.blank.state) return;
      if (b.blank.state === 'buzzed') UI.cue('buzz', buzzBeep);
      else if (b.blank.state === 'answer' && b.blank.correct.length) UI.cue('correct', rightBeep);
    },
  };

  /* ---------------- shared by the party games ---------------- */
  const chips = (s, ids) => ids.map(id => `<span class="chip">${esc(name(s, id))}</span>`).join('');
  const clock = g => (g.deadline ? timer(g.deadline, g.total) : '');

  /* ---------------- Steal Wheel ---------------- */
  const COLORS = ['#d7263d', '#1b998b', '#f46036', '#5b3fd6', '#2e86ab', '#c5a100', '#a23b72', '#3c7a3e'];
  function wheelArt(w) {
    const n = w.segments.length, step = 360 / n;
    const slices = w.segments.map((g, i) => `${COLORS[i % COLORS.length]} ${i * step}deg ${(i + 1) * step}deg`).join(',');
    const labels = w.segments.map((g, i) => `<span style="transform: rotate(${(i + 0.5) * step}deg)"><b>${esc(g.label)}</b></span>`).join('');
    // the pointer is at the top: turn until the middle of the chosen slice is under it
    const end = w.pick < 0 ? 0 : 360 * 6 - (w.pick + 0.5) * step;
    let style = `background: conic-gradient(${slices});`;
    if (w.state === 'spinning') style += `--end: ${end}deg; animation: spin ${w.spinMs}ms cubic-bezier(.15,.7,.15,1) forwards; animation-delay: -${Math.max(0, UI.now() - w.spinStart)}ms;`;
    else style += `transform: rotate(${end}deg);`;
    return `<div class="wheelbox"><div class="pointer"></div><div class="wheel" style="${style}">${labels}</div></div>`;
  }
  const wheel = {
    stage(s) {
      const w = s.wheel, who = w.spinner ? esc(name(s, w.spinner)) : '';
      let h = `<div class="clue"><div class="meta">Steal Wheel${w.turns > 1 ? ` — spin ${w.turn + 1} of ${w.turns}` : ''}</div>` + wheelArt(w);
      if (w.state === 'pick') h += '<div class="status gold">The host is choosing who spins…</div>';
      else if (w.state === 'ready') h += `<div class="status gold">${who} is up!</div>`;
      else if (w.state === 'spinning') h += `<div class="status open">${who} is spinning…</div>`;
      else if (w.state === 'choose') h += `<div class="ans">${esc(w.segments[w.pick].label)}</div><div class="status gold">${who} is choosing a target…</div>`;
      else h += `<div class="ans">${esc(w.result)}</div>${who ? `<div class="muted">${who}</div>` : ''}`;
      return h + '</div>';
    },
    player(s, me) {
      const w = s.wheel, mine = w.spinner === me.id;
      let h = `<div class="stage"><div class="clue"><div class="meta">Steal Wheel</div>${wheelArt(w)}</div></div>`;
      if (mine && w.state === 'ready') h += '<button class="buzz go" data-act="spin">SPIN!</button>';
      else if (mine && w.state === 'choose') h += `<div class="msg"><b>${esc(w.segments[w.pick].label)}</b> — pick someone!</div>` +
        s.players.filter(p => p.id !== me.id).map(p => `<button class="primary" style="padding:1em" data-act="target" data-pid="${p.id}">${esc(p.name)} (${money(p.score)})</button>`).join('');
      else if (w.state === 'done') h += `<div class="msg"><b>${esc(name(s, w.spinner))}</b>: ${esc(w.result)}</div>`;
      else if (w.state === 'pick') h += '<div class="msg">The host picks who spins…</div>';
      else h += `<div class="msg">${mine ? 'Spinning…' : esc(name(s, w.spinner)) + (w.state === 'ready' ? ' is up' : '’s turn')}</div>`;
      return h;
    },
    controls(s, h) {
      const w = s.wheel;
      const finish = style => btn(style, 'wheel:finish', h.nextLabel(s, 'Continue to '));
      if (w.state === 'pick') {
        return '<b style="width:100%;text-align:center">Who spins?</b>' + s.players.map(p =>
          btn('primary', 'wheel:choose', `${esc(p.name)} (${money(p.score)})${w.spun[p.id] ? ` · spun ${w.spun[p.id]}×` : ''}`, `data-pid="${p.id}"`)).join('') + finish('ghost');
      }
      if (w.state === 'ready') return btn('primary', 'wheel:spin', `Spin for ${esc(name(s, w.spinner))} <kbd>Space</kbd>`) + btn('ghost', 'wheel:next', w.hostPicks ? 'Pick someone else' : 'Skip');
      if (w.state === 'spinning') return '<span class="muted">Spinning…</span>';
      if (w.state === 'choose') return '<b style="width:100%;text-align:center">Pick a target (or let them choose on their phone)</b>' +
        s.players.filter(p => p.id !== w.spinner).map(p => btn('primary', 'wheel:target', `${esc(p.name)} (${money(p.score)})`, `data-pid="${p.id}"`)).join('');
      if (w.hostPicks) return btn('primary', 'wheel:next', 'Pick another spinner <kbd>Space</kbd>') + finish('ghost');
      return btn('primary', 'wheel:next', (w.turn + 1 < w.turns ? 'Next spinner ▶' : h.nextLabel(s, 'Continue to ')) + ' <kbd>Space</kbd>');
    },
    space: s => (s.wheel.state === 'ready' ? { t: 'wheel:spin' } : s.wheel.state === 'done' ? { t: 'wheel:next' } : null),
    act(s, el, send) {
      if (el.dataset.act === 'spin') send({ t: 'wheel:spin' });
      if (el.dataset.act === 'target') send({ t: 'wheel:target', pid: el.dataset.pid });
    },
    sfx(a, b) {
      if (!a || !b.wheel || a.phase !== b.phase || a.wheel.state === b.wheel.state) return;
      if (b.wheel.state === 'spinning') for (let i = 0, t = 0; i < 22; i++) { UI.beep(440 + (i % 2) * 220, 0.04, 'square', 0.06, t); t += 0.06 + i * 0.012; }
      else if (b.wheel.state === 'done') UI.cue('correct', rightBeep);
    },
  };

  /* ---------------- Bluff ---------------- */
  function bluffResults(s) {
    const b = s.bluff;
    return '<div class="results">' + b.shown.map(o => {
      const pts = o.truth ? b.truthPoints : b.foolPoints;
      const who = o.truth ? '<b style="color:var(--good)">THE TRUTH</b>' : 'Made up by ' + esc(o.authors.map(id => name(s, id)).join(', '));
      const got = o.voters.length ? (o.truth ? `${esc(o.voters.map(id => name(s, id)).join(', '))} +${money(pts)}` : `Fooled ${esc(o.voters.map(id => name(s, id)).join(', '))} +${money(pts * o.voters.length)}`) : 'Nobody picked it';
      return `<div class="res ${o.truth ? 'ok' : ''}"><div><b>${esc(o.text)}</b><br><span class="muted">${who}</span></div><div style="text-align:right">${got}</div></div>`;
    }).join('') + '</div>';
  }
  const bluff = {
    stage(s) {
      const b = s.bluff, host = s.role === 'host';
      let h = `<div class="clue"><div class="meta">Bluff — ${b.index + 1} of ${b.count}</div><div class="q">${esc(b.q)}</div>`;
      if (b.state === 'write') h += `<div class="status gold">Make up a believable answer! (${b.submitted.length} of ${s.players.length} in)</div>${clock(b)}`;
      else if (b.state === 'vote') h += `<div class="status open">Which one is true? (${b.voted.length} of ${s.players.length} voted)</div>${clock(b)}<div class="results">` +
        b.options.map(o => `<div class="res"><b>${esc(o.text)}</b></div>`).join('') + '</div>';
      else h += bluffResults(s);
      if (host && b.state !== 'reveal') h += `<div class="hostans"><small>Truth (host only)</small>${esc(b.answer)}</div>`;
      if (host && b.state === 'write') h += '<div class="muted">' + Object.entries(b.fakes).map(([id, t]) => `${esc(name(s, id))}: “${esc(t)}”`).join(' · ') + '</div>';
      return h + '</div>';
    },
    player(s, me) {
      const b = s.bluff, head = `<div class="qbox"><small>Bluff — ${b.index + 1} of ${b.count}</small>${esc(b.q)}</div>` + clock(b);
      if (b.state === 'write') {
        const id = `bf-${b.index}`;
        return head + (b.tooTrue ? '<div class="status bad center">That’s the real answer! Make something up.</div>' : '') +
          `<div class="card">${b.mine ? `<p class="muted" style="margin-top:0">Your bluff: “${esc(b.mine)}” (you can change it)</p>` : ''}<label for="${id}">Your made-up answer</label>
          <input id="${id}" data-enter="write" maxlength="80" autocomplete="off"><button class="primary" style="width:100%;margin-top:.8em" data-act="write">${b.mine ? 'Change it' : 'Submit'}</button></div>`;
      }
      if (b.state === 'vote') return head + '<div class="center">Pick the real answer</div>' + b.options.map(o =>
        `<button class="${b.myVote === o.id ? 'primary' : ''}" style="padding:1em" data-act="pick" data-id="${o.id}" ${o.own ? 'disabled' : ''}>${b.myVote === o.id ? '✔ ' : ''}${esc(o.text)}${o.own ? ' <small>(yours)</small>' : ''}</button>`).join('');
      return head + `<div class="stage">${bluffResults(s)}</div>`;
    },
    controls(s, h) {
      const b = s.bluff;
      if (b.state === 'write') return btn('primary', 'bluff:vote-now', 'Start voting ▶ <kbd>Space</kbd>');
      if (b.state === 'vote') return btn('primary', 'bluff:close', 'Close voting <kbd>Space</kbd>');
      if (b.left) return btn('primary', 'bluff:reveal', `${b.left === 1 ? 'Reveal the truth' : 'Reveal next'} <kbd>Space</kbd>`);
      return btn('primary', 'bluff:next', (b.index + 1 < b.count ? 'Next question ▶' : h.nextLabel(s, 'Continue to ')) + ' <kbd>Space</kbd>');
    },
    space: s => ({ t: s.bluff.state === 'write' ? 'bluff:vote-now' : s.bluff.state === 'vote' ? 'bluff:close' : s.bluff.left ? 'bluff:reveal' : 'bluff:next' }),
    act(s, el, send) {
      const b = s.bluff;
      if (el.dataset.act === 'write' || el.dataset.enter === 'write') {
        const box = document.getElementById('bf-' + b.index);
        if (box && box.value.trim()) { send({ t: 'bluff:write', text: box.value }); box.value = ''; box.blur(); }
      }
      if (el.dataset.act === 'pick') send({ t: 'bluff:pick', id: +el.dataset.id });
    },
    sfx(a, b) {
      if (!a || !b.bluff || a.phase !== b.phase) return;
      const count = x => (x.bluff.shown ? x.bluff.shown.length : 0);
      if (count(b) > count(a)) { const o = b.bluff.shown[count(b) - 1]; if (o.truth) UI.cue('correct', rightBeep); else UI.cue('wrong', () => UI.beep(220, 0.3, 'sawtooth', 0.1)); }
      else if (a.bluff.state !== b.bluff.state && b.bluff.state === 'vote') UI.beep(660, 0.2, 'triangle');
    },
  };

  /* ---------------- Timeline ---------------- */
  const drafts = {}; // the order a player is still arranging, per puzzle
  function arranged(s) {
    const t = s.timeline, key = [s.code, s.stage.index, t.index].join('-');
    if (!drafts[key]) drafts[key] = t.mine ? [...t.mine] : t.items.map(i => i.id);
    return drafts[key];
  }
  function places(s) { // the reveal, one place at a time
    const t = s.timeline;
    return '<div class="results">' + Array.from({ length: t.places }, (_, i) => {
      const x = t.shown[i];
      if (!x) return `<div class="res"><span><span class="rank">${i + 1}</span> <span class="muted">???</span></span></div>`;
      return `<div class="res ok"><span><span class="rank">${i + 1}</span> <b>${esc(x.text)}</b> <span class="muted">${esc(x.detail)}</span></span><span class="muted">${x.right.length ? '✔ ' + esc(x.right.map(id => name(s, id)).join(', ')) : 'nobody'}</span></div>`;
    }).join('') + '</div>';
  }
  const earnings = s => (s.timeline.shown.length === s.timeline.places
    ? '<div>' + s.players.map(p => `<span class="chip">${esc(p.name)} +${money(s.timeline.earned[p.id] || 0)}</span>`).join('') + '</div>' : '');
  const timeline = {
    stage(s) {
      const t = s.timeline, host = s.role === 'host';
      let h = `<div class="clue"><div class="meta">Timeline — ${t.index + 1} of ${t.count} · ${money(t.per)} per correct place</div><div class="q" style="font-size:1.8rem">${esc(t.title)}</div>`;
      if (t.state === 'order') {
        h += '<div>' + t.items.map(i => `<span class="chip" style="font-size:1.1rem">${esc(i.text)}</span>`).join('') + '</div>';
        h += `<div class="status gold">Put them in order! (${t.submitted.length} of ${s.players.length} locked in)</div>${clock(t)}`;
        if (host) h += `<div class="hostans"><small>Correct order (host only)</small>${t.solution.map(x => esc(x.text) + (x.detail ? ` (${esc(x.detail)})` : '')).join(' → ')}</div>`;
      } else h += places(s) + earnings(s);
      return h + '</div>';
    },
    player(s, me) {
      const t = s.timeline, head = `<div class="qbox"><small>Timeline — ${t.index + 1} of ${t.count}</small>${esc(t.title)}</div>` + clock(t);
      if (t.state !== 'order') return head + `<div class="stage">${places(s)}${earnings(s)}</div>`;
      const order = arranged(s), sent = t.mine && t.mine.join() === order.join();
      return head + order.map((id, i) => `<div class="move"><span class="rank">${i + 1}</span><b>${esc(t.items[id].text)}</b>
          <button data-act="move" data-i="${i}" data-by="-1" ${i ? '' : 'disabled'} aria-label="Move up">▲</button>
          <button data-act="move" data-i="${i}" data-by="1" ${i + 1 < order.length ? '' : 'disabled'} aria-label="Move down">▼</button></div>`).join('') +
        `<button class="primary" style="padding:1em;font-size:1.2rem" data-act="lock">${sent ? '✔ Locked in' : t.mine ? 'Update my order' : 'Lock in my order'}</button>`;
    },
    controls(s, h) {
      const t = s.timeline;
      if (t.state === 'order') return btn('primary', 'timeline:lock', 'Lock all and reveal ▶ <kbd>Space</kbd>');
      if (t.shown.length < t.places) return btn('primary', 'timeline:reveal', `Reveal place ${t.shown.length + 1} <kbd>Space</kbd>`);
      return btn('primary', 'timeline:next', (t.index + 1 < t.count ? 'Next timeline ▶' : h.nextLabel(s, 'Continue to ')) + ' <kbd>Space</kbd>');
    },
    space: s => ({ t: s.timeline.state === 'order' ? 'timeline:lock' : s.timeline.shown.length < s.timeline.places ? 'timeline:reveal' : 'timeline:next' }),
    act(s, el, send, redraw) {
      const order = arranged(s);
      if (el.dataset.act === 'move') {
        const i = +el.dataset.i, j = i + +el.dataset.by;
        [order[i], order[j]] = [order[j], order[i]];
        redraw();
      }
      if (el.dataset.act === 'lock') send({ t: 'timeline:order', order });
    },
    sfx(a, b) {
      if (!a || !b.timeline || a.phase !== b.phase) return;
      if (b.timeline.shown.length > a.timeline.shown.length) {
        if (b.timeline.shown[b.timeline.shown.length - 1].right.length) UI.cue('correct', rightBeep); else UI.cue('wrong', () => UI.beep(220, 0.3, 'sawtooth', 0.1));
      }
    },
  };

  UI.mini = { song, money: fastMoney, blank, wheel, bluff, timeline };
})();
