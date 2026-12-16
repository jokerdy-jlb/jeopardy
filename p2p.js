/* Peer-to-peer transport for the static website version.
   The host's browser tab runs the game; players connect to it directly with WebRTC (PeerJS).
   Replaces UI.connect so the pages work the same as with the exe server. */
(function () {
  const UI = window.UI;
  const PREFIX = 'jpdy1-';          // namespace on the shared signaling service
  const SAVE = 'jp_room';           // host's saved game, so a refresh doesn't lose it
  const PING_MS = 4000, DEAD_MS = 20000;
  const base = () => location.origin + location.pathname.replace(/\/[^/]*$/, '');
  // Servers come from relay.js. ?relay=1 forces the relay, to test one after adding it.
  const peerOptions = () => ({
    config: { iceServers: window.JP_ICE, iceTransportPolicy: new URLSearchParams(location.search).has('relay') ? 'relay' : 'all' },
  });

  UI.p2p = true;
  UI.loadInfo = () => Promise.resolve((UI.urls = [base()]));
  UI.connect = (hello, h) => {
    const first = typeof hello === 'function' ? hello() : hello;
    return first.t.startsWith('host:') ? hostConnect(hello, h) : joinConnect(hello, h);
  };

  function dispatch(m, h) {
    if (m.t === 'img') return UI.addImage(m);
    if (m.t === 'preload') return UI.preload(m.url);
    if (m.t === 'state') { UI.skew = m.s.now - Date.now(); UI.theme(m.s.settings.theme); UI.look(m.s); h.state && h.state(m.s); }
    else h[m.t] && h[m.t](m);
  }

  /* ---------- host: runs the game and accepts players ---------- */
  function hostConnect(hello, h) {
    let peer = null, code = null, closed = false, ending = false, sweeper = null, boardSaved = null;
    const remotes = new Set();
    const engine = createJeopardyEngine({
      extendView(v, host) { v.publicUrl = base(); if (host) v.tunnel = { status: 'p2p' }; },
      onChange(room) {
        // The game itself (with its pictures) is stored once; only the small changing state each time
        const { board, ...state } = engine.snapshot(room.code);
        try { localStorage.setItem(SAVE, JSON.stringify(state)); } catch (e) { /* storage full */ }
        if (boardSaved !== room.code) { boardSaved = room.code; UI.store.set('roomBoard', { code: room.code, board }).catch(() => { boardSaved = null; }); }
      },
    });
    // The host page itself: a local connection, delivered in-page
    const me = {
      local: true,
      send(o) {
        const copy = JSON.stringify(o);
        queueMicrotask(() => {
          if (closed) return;
          const m = JSON.parse(copy);
          if (m.t === 'hello') { code = m.code; listen(); }
          if (m.t === 'err' && m.fatal) closed = true;
          dispatch(m, h);
          if (m.t === 'img' && !closed) engine.message(me, { t: 'ack' });
        });
      },
      close() {},
    };

    function listen() {
      if (closed) return;
      const p = (peer = new Peer(PREFIX + code, peerOptions()));
      p.on('open', () => h.status && h.status(true));
      p.on('connection', accept);
      // Lost the signaling service: players already connected keep playing
      p.on('disconnected', () => setTimeout(() => { if (!closed && !p.destroyed) p.reconnect(); }, 2000));
      p.on('error', e => {
        if (closed || p !== peer) return;
        if (e.type === 'unavailable-id') {
          p.destroy();
          const saved = engine.snapshot(code);
          boardSaved = null;
          if (saved && !saved.players.length) { code = engine.recode(code); listen(); } // someone else has this code
          else setTimeout(listen, 3000);   // our own old page is still registered; wait for it to expire
        } else if (p.disconnected || p.destroyed) {
          h.status && h.status(false);
          setTimeout(() => { if (closed || p !== peer) return; p.destroy(); listen(); }, 3000);
        }
      });
    }

    function accept(dc) {
      const conn = {
        local: false, dc, seen: Date.now(),
        send: o => { if (dc.open) dc.send(o); },
        close: () => setTimeout(() => dc.close(), 500), // let the last message go out first
      };
      const gone = () => { if (remotes.delete(conn)) engine.close(conn); };
      dc.on('open', () => remotes.add(conn));
      dc.on('data', m => {
        conn.seen = Date.now();
        if (!m || typeof m.t !== 'string') return;
        if (m.t === 'ping') return conn.send({ t: 'pong' });
        engine.message(conn, m);
      });
      dc.on('close', gone);
      dc.on('error', gone);
    }

    // Closed tabs and dropped phones don't always say goodbye
    sweeper = setInterval(() => {
      for (const c of remotes) if (Date.now() - c.seen > DEAD_MS) { remotes.delete(c); engine.close(c); c.dc.close(); }
    }, 5000);

    const warn = e => { e.preventDefault(); e.returnValue = ''; };
    addEventListener('beforeunload', warn);

    queueMicrotask(async () => {
      const msg = typeof hello === 'function' ? hello() : hello;
      if (msg.t === 'host:resume') {
        try {
          const d = JSON.parse(localStorage.getItem(SAVE));
          if (d && d.code === msg.code) {
            if (!d.board) { const kept = await UI.store.get('roomBoard'); if (kept && kept.code === d.code) d.board = kept.board; }
            if (d.board) engine.restore(d);
          }
        } catch (e) { /* nothing saved */ }
      }
      if (!closed) engine.message(me, msg);
    });

    return {
      send: o => { if (closed) return; if (o.t === 'host:end') ending = true; engine.message(me, o); },
      close() {
        closed = true;
        clearInterval(sweeper);
        removeEventListener('beforeunload', warn);
        const p = peer;
        if (p) setTimeout(() => p.destroy(), ending ? 1000 : 0); // let the goodbyes go out first
      },
    };
  }

  /* ---------- player or TV display: connects to the host ---------- */
  function joinConnect(hello, h) {
    let peer = null, dc = null, closed = false, joined = false, attempt = 0, failures = 0, seen = 0, retryTimer = null, openTimer = null;
    const getHello = () => (typeof hello === 'function' ? hello() : hello);
    const patience = UI.patience(() => h.lost && h.lost());

    function drop() {
      attempt++;
      clearTimeout(openTimer); clearTimeout(retryTimer);
      if (peer) peer.destroy();
      peer = dc = null;
    }
    function retry(delay) {
      if (closed) return;
      drop();
      h.status && h.status(false);
      if (joined || getHello().token) patience.down(); // only someone who was in the game can lose it
      retryTimer = setTimeout(open, delay || 2000);
    }
    function fatal(text) {
      closed = true; drop();
      h.err && h.err({ t: 'err', m: text, fatal: true });
    }
    function trouble() {
      if (!joined && ++failures === 2 && h.err) h.err({ t: 'err', m: 'Having trouble connecting. Your network may be blocking it. Still trying…' });
      retry();
    }

    function open() {
      const id = ++attempt, msg = getHello(), code = String(msg.code || '').toUpperCase();
      const current = () => !closed && id === attempt;
      peer = new Peer(peerOptions());
      openTimer = setTimeout(() => { if (current()) trouble(); }, 15000);
      peer.on('open', () => {
        if (!current()) return;
        dc = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
        dc.on('open', () => { if (!current()) return; clearTimeout(openTimer); seen = Date.now(); patience.up(); h.status && h.status(true); dc.send({ ...getHello(), have: UI.have() }); });
        dc.on('data', m => {
          if (!current()) return;
          seen = Date.now();
          if (m.t === 'pong') return;
          if (m.t === 'img') dc.send({ t: 'ack' });
          if (m.t === 'hello') joined = true;
          if (m.t === 'kicked' || m.t === 'closed' || (m.t === 'err' && m.fatal)) { closed = true; dispatch(m, h); return void setTimeout(drop, 200); }
          dispatch(m, h);
        });
        dc.on('close', () => { if (current()) retry(); });
      });
      peer.on('error', e => {
        if (!current()) return;
        if (e.type === 'peer-unavailable') {
          // A returning player waits for the host to come back; a new one is told the code is wrong
          if (!joined && !msg.token) return fatal('Game not found. Check the code, and that the host has the game open.');
          return retry(3000);
        }
        trouble();
      });
    }

    function alive() {
      if (closed || !dc || !dc.open) return;
      if (Date.now() - seen > DEAD_MS) return retry(500);
      dc.send({ t: 'ping' });
    }
    const pinger = setInterval(alive, PING_MS);
    // Phones pause background tabs (e.g. while looking at Discord): check as soon as they return
    const onShow = () => {
      if (document.visibilityState !== 'visible' || closed) return;
      if (!dc || !dc.open || Date.now() - seen > DEAD_MS) retry(300); else alive();
    };
    document.addEventListener('visibilitychange', onShow);

    open();
    return {
      send: o => { if (dc && dc.open) dc.send(o); },
      close() { closed = true; clearInterval(pinger); document.removeEventListener('visibilitychange', onShow); drop(); },
    };
  }
})();
