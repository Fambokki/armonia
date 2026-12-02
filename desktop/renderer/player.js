'use strict';
// Riproduzione: coda, casuale, ripeti, radio automatica, tasti multimediali, ripresa della sessione.
(() => {
  const audio = new Audio();
  audio.preload = 'auto';
  const S = A.store;
  const listeners = new Set();
  const timeListeners = new Set();

  const P = {
    queue: [],
    original: [],          // ordine originale, per quando si spegne la casuale
    index: -1,
    context: null,         // da dove arriva la coda (pagina, playlist…), per i pulsanti play delle pagine
    playing: false,
    loading: false,
    label: '',
    error: null,
    userChose: false,      // brano scelto dall'utente: se non parte non si salta da soli
    failures: 0,
    pendingSeek: 0,
    get current() { return this.queue[this.index] || null; },
    get time() { return audio.currentTime || 0; },
    get duration() { return isFinite(audio.duration) ? audio.duration : A.parseDur(this.current && this.current.duration); },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    onTime(fn) { timeListeners.add(fn); return () => timeListeners.delete(fn); },
  };

  const emit = () => { listeners.forEach((l) => l(P)); sendState(); saveSessionSoon(); };

  audio.volume = S.settings.volume;

  // MARK: - Comandi

  P.play = (tracks, start = 0, context = null) => {
    if (!tracks || !tracks.length) return;
    start = Math.max(0, Math.min(start, tracks.length - 1));
    P.original = tracks.slice();
    if (S.settings.shuffle) {
      const rest = tracks.slice();
      const first = rest.splice(start, 1)[0];
      P.queue = [first, ...shuffle(rest)];
      P.index = 0;
    } else {
      P.queue = tracks.slice();
      P.index = start;
    }
    P.context = context;
    P.userChose = true;
    P.failures = 0;
    load();
  };

  P.playShuffled = (tracks, context = null) => {
    if (!tracks.length) return;
    if (!S.settings.shuffle) S.setting('shuffle', true);
    P.play(tracks, Math.floor(Math.random() * tracks.length), context);
  };

  P.startRadio = async (track) => {
    P.play([track], 0, 'radio:' + track.id);
    try { appendFresh(await A.api('radio', track.id)); } catch { /* la radio è facoltativa */ }
  };

  P.playNext = (t) => {
    if (!P.current) return P.play([t]);
    P.queue.splice(P.index + 1, 0, t);
    if (S.settings.shuffle) {
      const j = P.original.findIndex((x) => x.id === P.current.id);
      P.original.splice(j + 1, 0, t);
    }
    A.toast('Verrà riprodotto dopo questo brano');
    emit();
  };

  P.addToQueue = (t) => {
    if (!P.current) return P.play([t]);
    P.queue.push(t);
    if (S.settings.shuffle) P.original.push(t);
    A.toast('Aggiunto alla coda');
    emit();
  };

  P.addAllToQueue = (list, context = null) => {
    if (!list || !list.length) return;
    if (!P.current) return P.play(list, 0, context);
    P.queue.push(...list);
    if (S.settings.shuffle) P.original.push(...list);
    A.toast(`${list.length} ${list.length === 1 ? 'brano aggiunto' : 'brani aggiunti'} alla coda`);
    emit();
  };

  P.toggle = () => {
    if (!P.current) return;
    if (!audio.src) { P.userChose = true; load(P.pendingSeek); return; }
    if (audio.paused) audio.play().catch(() => {}); else audio.pause();
  };

  P.next = (auto = false) => {
    if (!P.queue.length) return;
    P.userChose = !auto;
    if (!auto) P.failures = 0;
    if (P.index + 1 < P.queue.length) { P.index++; load(); return; }
    if (S.settings.repeat !== 'off') {
      if (S.settings.shuffle && P.queue.length > 1) {
        const last = P.current;
        P.queue = shuffle(P.queue);
        if (P.queue[0].id === last.id) P.queue.push(P.queue.shift());
      }
      P.index = 0;
      load();
      return;
    }
    if (S.settings.autoRadio && P.current) {
      extendWithRadio(P.current).then((added) => {
        if (added && P.index + 1 < P.queue.length) { P.index++; load(); }
        else { audio.pause(); audio.currentTime = 0; emit(); }
      });
      return;
    }
    audio.pause();
    audio.currentTime = 0;
    emit();
  };

  P.prev = () => {
    if (!P.current) return;
    if (audio.currentTime > 3 || P.index === 0) { P.seek(0); return; }
    P.index--;
    P.userChose = true;
    load();
  };

  P.jump = (i) => {
    if (i < 0 || i >= P.queue.length) return;
    P.index = i;
    P.userChose = true;
    P.failures = 0;
    load();
  };

  P.removeAt = (i) => {
    if (i === P.index || i < 0 || i >= P.queue.length) return;
    const [t] = P.queue.splice(i, 1);
    const j = P.original.findIndex((x) => x.id === t.id);
    if (j >= 0) P.original.splice(j, 1);
    if (i < P.index) P.index--;
    emit();
  };

  P.clearUpcoming = () => {
    P.queue = P.queue.slice(0, P.index + 1);
    P.original = P.queue.slice();
    emit();
  };

  P.seek = (sec) => {
    if (!audio.src) { P.pendingSeek = sec; timeListeners.forEach((l) => l(P)); return; }
    audio.currentTime = Math.max(0, Math.min(sec, P.duration || sec));
  };

  P.setVolume = (v) => {
    audio.volume = Math.max(0, Math.min(1, v));
    audio.muted = false;
    S.setting('volume', audio.volume);
    emit();
  };
  P.toggleMute = () => { audio.muted = !audio.muted; emit(); };
  Object.defineProperty(P, 'volume', { get: () => (audio.muted ? 0 : audio.volume) });

  P.toggleShuffle = () => {
    const on = !S.settings.shuffle;
    S.setting('shuffle', on);
    if (!P.current) return emit();
    const cur = P.current;
    if (on) {
      P.original = P.queue.slice();
      const rest = P.queue.filter((_, i) => i !== P.index);
      P.queue = [cur, ...shuffle(rest)];
      P.index = 0;
    } else {
      const extra = P.queue.filter((t) => !P.original.some((o) => o.id === t.id));
      P.queue = P.original.concat(extra);
      P.index = Math.max(0, P.queue.findIndex((t) => t.id === cur.id));
    }
    emit();
  };

  P.cycleRepeat = () => {
    const next = { off: 'all', all: 'one', one: 'off' }[S.settings.repeat] || 'off';
    S.setting('repeat', next);
    emit();
  };

  // MARK: - Caricamento

  let loadToken = 0;
  async function load(seekTo = 0) {
    const t = P.current;
    if (!t) return;
    const token = ++loadToken;
    audio.pause();
    audio.removeAttribute('src');
    P.loading = true;
    P.playing = false;
    P.error = null;
    P.label = '';
    P.pendingSeek = 0;
    S.addRecent(t);
    emit();
    updateMediaSession();
    try {
      const info = await A.api('stream', t.id, S.settings.quality);
      if (token !== loadToken) return;
      P.label = info.label;
      audio.src = info.url;
      if (seekTo > 0) audio.currentTime = seekTo;
      await audio.play();
      P.failures = 0;
    } catch (e) {
      if (token !== loadToken) return;
      fail(cleanError(e));
    }
    if (S.settings.autoRadio && S.settings.repeat === 'off' && P.index >= P.queue.length - 2) extendWithRadio(t);
  }

  function fail(msg) {
    P.loading = false;
    P.playing = false;
    P.error = msg;
    emit();
    if (P.userChose) { A.toast(msg, true); return; }
    // Passaggio automatico: si salta, ma non per sempre se nulla funziona.
    P.failures++;
    if (P.failures < 3 && P.index + 1 < P.queue.length) { P.index++; load(); }
    else A.toast(msg, true);
  }

  const cleanError = (e) => String((e && e.message) || e).replace(/^Error invoking remote method 'yt': (Error: )?/, '');

  // Prepara il link del brano successivo, così parte senza attese.
  function prefetch() {
    const n = P.queue[P.index + 1];
    if (n) A.api('stream', n.id, S.settings.quality).catch(() => {});
  }

  let radioBusy = false;
  async function extendWithRadio(seed) {
    if (radioBusy) return false;
    radioBusy = true;
    try { return appendFresh(await A.api('radio', seed.id)) > 0; }
    catch { return false; }
    finally { radioBusy = false; }
  }

  function appendFresh(list) {
    const have = new Set(P.queue.map((t) => t.id));
    const fresh = (list || []).filter((t) => !have.has(t.id)).slice(0, 25);
    P.queue.push(...fresh);
    if (S.settings.shuffle) P.original.push(...fresh);
    if (fresh.length) emit();
    return fresh.length;
  }

  const shuffle = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };

  // MARK: - Eventi dell'audio

  audio.addEventListener('playing', () => { P.loading = false; P.playing = true; emit(); prefetch(); });
  audio.addEventListener('pause', () => { P.playing = false; emit(); });
  audio.addEventListener('waiting', () => { P.loading = true; emit(); });
  audio.addEventListener('canplay', () => { if (P.loading && !audio.paused) { P.loading = false; emit(); } });
  audio.addEventListener('timeupdate', () => { timeListeners.forEach((l) => l(P)); sendStateThrottled(); });
  audio.addEventListener('durationchange', () => timeListeners.forEach((l) => l(P)));
  audio.addEventListener('ended', () => {
    if (S.settings.repeat === 'one') { audio.currentTime = 0; audio.play(); return; }
    P.next(true);
  });
  audio.addEventListener('error', () => {
    if (!audio.src || !P.current) return;
    fail('Riproduzione interrotta: il collegamento all\'audio non è più valido. Riprova.');
  });

  // MARK: - Sistema: tasti multimediali, controlli di Windows, barra delle applicazioni

  function updateMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const t = P.current;
    if (!t) { navigator.mediaSession.metadata = null; return; }
    let art = t.thumbnail || '';
    if (art.startsWith('//')) art = 'https:' + art;
    art = art.replace(/=w\d+-h\d+[^&?#]*/, '=w512-h512-l90-rj');
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title, artist: t.artist || '', album: t.album || '',
      artwork: art ? [{ src: art, sizes: '512x512' }] : [],
    });
  }

  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession;
    ms.setActionHandler('play', () => P.toggle());
    ms.setActionHandler('pause', () => P.toggle());
    ms.setActionHandler('previoustrack', () => P.prev());
    ms.setActionHandler('nexttrack', () => P.next());
    ms.setActionHandler('seekto', (d) => P.seek(d.seekTime));
  }

  if (window.armonia) {
    window.armonia.onMedia((cmd) => {
      if (cmd === 'toggle') P.toggle();
      else if (cmd === 'next') P.next();
      else if (cmd === 'previous') P.prev();
    });
  }

  function sendState() {
    const t = P.current;
    if (window.armonia) {
      window.armonia.playerState({
        title: t ? t.title : '', artist: t ? t.artist : '', playing: P.playing,
        progress: P.duration ? P.time / P.duration : -1,
      });
    }
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = P.playing ? 'playing' : 'paused';
  }
  let lastSent = 0;
  function sendStateThrottled() {
    const now = Date.now();
    if (now - lastSent > 2000) { lastSent = now; sendState(); saveSessionSoon(); }
  }

  // MARK: - Ripresa dell'ultima sessione

  let sessionTimer = null;
  function saveSessionSoon() {
    clearTimeout(sessionTimer);
    sessionTimer = setTimeout(() => {
      if (!P.current) return;
      const from = Math.max(0, P.index - 20);
      S.saveSession({
        queue: P.queue.slice(from, from + 200).map(S.slim),
        index: P.index - from,
        time: audio.src ? audio.currentTime : P.pendingSeek,
        context: P.context,
      });
    }, 800);
  }

  P.restore = () => {
    const s = S.data.session;
    if (!s || !s.queue || !s.queue.length) return;
    P.queue = s.queue;
    P.original = s.queue.slice();
    P.index = Math.min(s.index || 0, s.queue.length - 1);
    P.context = s.context || null;
    P.pendingSeek = s.time || 0;
    emit();
    updateMediaSession();
  };

  A.player = P;
})();
