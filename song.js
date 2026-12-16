/* Plays the YouTube song for Guess the Song, kept in step with the game.
   The video sits under a cover so nobody can read its title. */
(function () {
  const UI = window.UI;
  let want = null, box = null, player = null, ready = false, loading = false, video = '', since = 0, check = null;
  const waiting = [];
  const api = (UI.song = { error: '', onError: null });

  function fail(message) { api.error = message; api.onError && api.onError(); }
  UI.whenYT = done => {
    if (window.YT && window.YT.Player) return done();
    waiting.push(done);
    if (loading) return;
    loading = true;
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => { loading = false; fail('Could not load YouTube. Check your internet connection.'); };
    window.onYouTubeIframeAPIReady = () => waiting.splice(0).forEach(f => f());
    document.head.appendChild(s);
  };
  // where the song should be right now, in seconds
  const position = () => want.start + (want.playedMs + (want.playing ? UI.now() - want.since : 0)) / 1000;

  function show(on) {
    if (box) box.classList.toggle('hidden', !on);
    document.body.classList.toggle('has-song', on);
  }
  function create() {
    box = document.createElement('div');
    box.id = 'songbox';
    box.innerHTML = '<div><div id="ytplayer"></div></div><div class="cover">🎵<span></span></div>';
    document.body.appendChild(box);
    video = want.video;
    player = new YT.Player('ytplayer', {
      width: 220, height: 200, videoId: video, host: 'https://www.youtube-nocookie.com',
      playerVars: { controls: 0, disablekb: 1, playsinline: 1, rel: 0, fs: 0, start: Math.floor(want.start) },
      events: {
        onReady: () => { ready = true; since = 0; apply(); },
        onError: () => fail('This video can’t be played here. Its owner may block playing it outside YouTube.'),
        onStateChange: e => { if (e.data === 1) { box.classList.remove('blocked'); if (!want || !want.playing) player.pauseVideo(); } },
      },
    });
  }
  function apply() {
    if (!want) { if (player && ready) player.pauseVideo(); since = 0; return show(false); }
    if (!window.YT || !window.YT.Player) return UI.whenYT(apply);
    if (!player) create();
    show(true);
    if (!ready) return;
    if (video !== want.video) { video = want.video; since = 0; api.error = ''; player.cueVideoById({ videoId: video, startSeconds: want.start }); }
    const state = player.getPlayerState();
    if (!want.playing) { since = 0; if (state === 1 || state === 3) player.pauseVideo(); box.classList.remove('blocked'); return; }
    if (since !== want.since || Math.abs((player.getCurrentTime() || 0) - position()) > 2) { since = want.since; player.seekTo(position(), true); player.playVideo(); }
    else if (state !== 1 && state !== 3) player.playVideo();
    // Phones often refuse to start sound by themselves: ask for a tap on the player
    clearTimeout(check);
    check = setTimeout(() => { if (want && want.playing && player.getPlayerState() !== 1) box.classList.add('blocked'); }, 2500);
  }

  api.update = s => {
    const next = s && s.phase === 'song' && s.song && s.song.video ? s.song : null;
    if (next && (!want || want.video !== next.video)) api.error = '';
    want = next;
    apply();
  };
})();
