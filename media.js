/* Sound and video attached to a Jeopardy clue, kept in step with the game.
   It lives in #clueMedia, outside the part of the page that gets redrawn. */
(function () {
  const UI = window.UI;
  const youTube = url => (/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/.exec(url || '') || [])[1];
  const bars = '<div class="eq"><i></i><i></i><i></i><i></i><i></i></div>';
  let box = null, media = null, current = '', el = null, yt = null, ytReady = false, ytSince = 0;

  const needsTap = () => box.classList.add('needs-tap');
  const position = () => (media.playedMs + (media.playing ? UI.now() - media.since : 0)) / 1000;

  function clear() {
    if (yt) { try { yt.destroy(); } catch (e) { /* already gone */ } }
    if (el) el.pause();
    yt = el = null; ytReady = false; current = ''; ytSince = 0;
    box.innerHTML = '';
    box.className = 'cluemedia hidden';
  }
  function build(src) {
    current = src;
    box.className = 'cluemedia ' + media.type;
    box.innerHTML = `<div class="frame">${media.type === 'audio' ? bars : ''}</div><button class="primary tap">▶ Tap to play</button>`;
    const frame = box.firstChild, video = youTube(src);
    if (video) {
      const holder = document.createElement('div');
      frame.appendChild(holder);
      UI.whenYT(() => {
        if (current !== src) return;
        yt = new YT.Player(holder, {
          width: 480, height: 270, videoId: video, host: 'https://www.youtube-nocookie.com',
          playerVars: { controls: 0, disablekb: 1, playsinline: 1, rel: 0, fs: 0 },
          events: {
            onReady: () => { ytReady = true; apply(); },
            onStateChange: e => { if (e.data === 1) box.classList.remove('needs-tap'); },
          },
        });
      });
    } else {
      el = document.createElement(media.type === 'video' ? 'video' : 'audio');
      el.src = src; el.preload = 'auto'; el.playsInline = true;
      el.addEventListener('loadedmetadata', apply);
      frame.appendChild(el);
    }
    box.querySelector('.tap').onclick = () => {
      if (el) el.play(); else if (ytReady) yt.playVideo();
      box.classList.remove('needs-tap');
    };
  }
  function apply() {
    if (!media) return;
    box.classList.toggle('playing', media.playing);
    const t = position();
    if (el) {
      el.muted = !!UI.mediaMuted;
      if (media.playing) {
        if (el.duration && t >= el.duration) return;
        if (el.paused || Math.abs(el.currentTime - t) > 1.5) { el.currentTime = t; el.play().catch(needsTap); }
      } else if (!el.paused) el.pause();
    } else if (ytReady) {
      if (UI.mediaMuted) yt.mute(); else yt.unMute();
      const state = yt.getPlayerState();
      if (!media.playing) { ytSince = 0; if (state === 1 || state === 3) yt.pauseVideo(); return; }
      if (ytSince === media.since && (state === 1 || state === 3 || state === 0)) return;
      ytSince = media.since;
      yt.seekTo(t, true); yt.playVideo();
      setTimeout(() => { if (media && media.playing && ytReady && yt.getPlayerState() !== 1) needsTap(); }, 2500);
    }
  }

  UI.media = {
    update(s) {
      box = box || document.getElementById('clueMedia');
      if (!box) return;
      const m = s && s.phase === 'clue' && s.cur && s.cur.media;
      const here = m && (s.role !== 'player' || s.settings.songOnPlayers);
      if (!here) { media = null; if (current) clear(); return; }
      const src = m.url || UI.images[m.key];
      if (!src) return; // still arriving
      if (src !== current) { clear(); media = m; build(src); }
      media = m;
      apply();
    },
    refresh: apply,
  };
})();
