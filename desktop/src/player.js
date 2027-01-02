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

  // Punto di ascolto degli episodi (come PlaybackPositions su iPhone).
  A.positions = {
    get: (id) => { try { return parseFloat(localStorage.getItem('armonia.pos.' + id)) || 0; } catch { return 0; } },
    set: (id, t) => { try { localStorage.setItem('armonia.pos.' + id, String(Math.floor(t))); } catch { /* si ignora */ } },
    clear: (id) => { try { localStorage.removeItem('armonia.pos.' + id); } catch { /* si ignora */ } },
  };

  const emit = () => { listeners.forEach((l) => l(P)); sendState(); saveSessionSoon(); };

  // Volume scelto dall'utente × sfumature (dissolvenza tra i brani, timer di spegnimento).
  let gain = 1;
  const applyVolume = () => { audio.volume = Math.max(0, Math.min(1, S.settings.volume * gain)); };
  applyVolume();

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
    if (!canRadio(track)) { P.play([track]); return; }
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
    if (S.settings.autoRadio && canRadio(P.current)) {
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
    S.setting('volume', Math.max(0, Math.min(1, v)));
    audio.muted = false;
    applyVolume();
    emit();
  };
  P.toggleMute = () => { audio.muted = !audio.muted; emit(); };
  Object.defineProperty(P, 'volume', { get: () => (audio.muted ? 0 : S.settings.volume) });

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
    fadeInArmed = pendingFadeIn && S.settings.crossfade > 0 && !isPodcast(t);
    pendingFadeIn = false;
    fadeInStart = 0;
    gain = fadeInArmed ? 0 : 1;
    applyVolume();
    audio.pause();
    audio.removeAttribute('src');
    P.loading = true;
    P.playing = false;
    P.error = null;
    P.label = '';
    P.pendingSeek = 0;
    S.addRecent(t);
    emit();
    const start = async (retry) => {
      const src = await sourceFor(t, retry);
      if (token !== loadToken) return;
      P.label = src.label;
      audio.src = src.url;
      audio.playbackRate = isPodcast(t) ? (S.settings.speed || 1) : 1;
      if (!seekTo && isPodcast(t)) seekTo = A.positions.get(t.id);
      if (seekTo > 0) audio.currentTime = seekTo;
      await audio.play();
    };
    try {
      try {
        await start(false);
      } catch (e) {
        // Link scaduto o rifiutato da YouTube: se ne chiede subito uno nuovo, una volta sola.
        if (token !== loadToken || !(e && e.name === 'NotSupportedError') || !canRadio(t) || S.downloadOf(t.id)) throw e;
        await start(true);
      }
      P.failures = 0;
    } catch (e) {
      if (token !== loadToken) return;
      fail(e && e.name === 'NotSupportedError'
        ? 'L\'audio di questo brano non si è caricato. Riprova tra poco o scegline un altro.'
        : A.errText(e));
    }
    if (canRadio(t) && S.settings.autoRadio && S.settings.repeat === 'off' && P.index >= P.queue.length - 2) extendWithRadio(t);
  }

  const isPodcast = (t) => !!(t && (t.mediaURL || String(t.id).startsWith('pod-')));
  const isLocal = (t) => !!(t && String(t.id).startsWith('local-'));
  const canRadio = (t) => t && !isPodcast(t) && !isLocal(t);
  P.isPodcast = isPodcast;
  P.isLocal = isLocal;

  /** Da dove prendere l'audio: file importato, brano scaricato, episodio o YouTube Music. */
  async function sourceFor(t, retry = false) {
    const fileUrl = (f) => (A.fileUrl ? A.fileUrl(f) : f);
    if (isLocal(t)) {
      const l = S.localOf(t.id) || t;
      if (!l.file) throw new Error('Il file di questo brano non c\'è più.');
      return { url: fileUrl(l.file), label: (l.file.split('.').pop() || '').toUpperCase() + ' · file importato' };
    }
    const d = S.downloadOf(t.id);
    if (d && d.file) return { url: fileUrl(d.file), label: (d.label ? d.label + ' · ' : '') + 'scaricato' };
    if (isPodcast(t)) return { url: t.mediaURL, label: 'Podcast' };
    const info = await A.api('stream', t.id, S.settings.quality, retry);
    return { url: A.mediaUrl ? A.mediaUrl(info.url) : info.url, label: info.label };
  }

  // MARK: - Podcast: salti, velocità, punto in cui si era arrivati

  P.skip = (sec) => P.seek(P.time + sec);
  P.setSpeed = (r) => {
    S.setting('speed', r);
    if (isPodcast(P.current)) audio.playbackRate = r;
    emit();
  };
  Object.defineProperty(P, 'speed', { get: () => S.settings.speed || 1 });

  /** Sposta un brano della coda (Modifica nella coda). */
  P.moveQueue = (from, to) => {
    if (from === to || from < 0 || from >= P.queue.length) return;
    const cur = P.current;
    const [t] = P.queue.splice(from, 1);
    P.queue.splice(Math.max(0, Math.min(to, P.queue.length)), 0, t);
    P.index = P.queue.indexOf(cur);
    emit();
  };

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


  // Prepara il link del brano successivo, così parte senza attese.
  function prefetch() {
    const n = P.queue[P.index + 1];
    if (n && canRadio(n) && !S.downloadOf(n.id)) A.api('stream', n.id, S.settings.quality).catch(() => {});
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

  audio.addEventListener('playing', () => {
    P.loading = false; P.playing = true;
    if (fadeInArmed) { fadeInArmed = false; fadeInStart = performance.now(); }
    emit(); prefetch();
  });
  audio.addEventListener('pause', () => { P.playing = false; emit(); });
  audio.addEventListener('waiting', () => { P.loading = true; emit(); });
  audio.addEventListener('canplay', () => { if (P.loading && !audio.paused) { P.loading = false; emit(); } });
  let lastPos = 0;
  audio.addEventListener('timeupdate', () => {
    timeListeners.forEach((l) => l(P));
    sendStateThrottled();
    // Episodi: si ricorda il punto ogni 10 secondi.
    const t = P.current;
    if (isPodcast(t) && Math.abs(audio.currentTime - lastPos) > 10) { lastPos = audio.currentTime; A.positions.set(t.id, audio.currentTime); }
  });
  audio.addEventListener('durationchange', () => timeListeners.forEach((l) => l(P)));
  audio.addEventListener('ended', () => {
    const t = P.current;
    if (isPodcast(t) && A.podcasts) A.podcasts.setPlayed(t, true);
    if (sleep.atTrackEnd) { P.setSleep(null); audio.currentTime = 0; emit(); A.toast('Timer di spegnimento: riproduzione fermata'); return; }
    if (S.settings.repeat === 'one') { audio.currentTime = 0; audio.play(); return; }
    pendingFadeIn = true;
    P.next(true);
  });
  audio.addEventListener('error', () => {
    if (!audio.src || !P.current) return;
    fail('Riproduzione interrotta: il collegamento all\'audio non è più valido. Riprova.');
  });

  // MARK: - Dissolvenza tra i brani e timer di spegnimento

  let pendingFadeIn = false, fadeInArmed = false, fadeInStart = 0;
  const sleep = { end: 0, atTrackEnd: false };

  /** Timer di spegnimento: minuti, 'track' (fine del brano) oppure null per spegnerlo. */
  P.setSleep = (v) => {
    sleep.end = typeof v === 'number' ? Date.now() + v * 60000 : 0;
    sleep.atTrackEnd = v === 'track';
    emit();
  };
  Object.defineProperty(P, 'sleep', { get: () => ({ remaining: sleep.end ? Math.max(0, (sleep.end - Date.now()) / 1000) : 0, atTrackEnd: sleep.atTrackEnd, on: !!sleep.end || sleep.atTrackEnd }) });

  setInterval(() => {
    let g = fadeInArmed ? 0 : 1;
    const fade = S.settings.crossfade || 0;
    const t = P.current;
    if (fade > 0 && t && !isPodcast(t) && P.playing) {
      const d = audio.duration;
      if (S.settings.repeat !== 'one' && !sleep.atTrackEnd && isFinite(d) && d > fade * 3) {
        const left = d - audio.currentTime;
        if (left < fade) g *= Math.max(0, left / fade);
      }
      if (fadeInStart) {
        const e = (performance.now() - fadeInStart) / 1000;
        if (e < fade) g *= e / fade; else fadeInStart = 0;
      }
    } else if (!fadeInArmed) fadeInStart = 0;
    if (sleep.end) {
      const left = (sleep.end - Date.now()) / 1000;
      if (left <= 0) {
        sleep.end = 0;
        audio.pause();
        A.toast('Timer di spegnimento: riproduzione fermata');
        emit();
      } else if (left < 8) g *= left / 8;
    }
    if (Math.abs(g - gain) > 0.001) { gain = g; applyVolume(); }
  }, 100);

  // MARK: - Sistema: tasti multimediali, controlli di Windows, barra delle applicazioni

  const artwork = (t) => {
    let art = (t && t.thumbnail) || '';
    if (art.startsWith('//')) art = 'https:' + art;
    return art ? art.replace(/=w\d+-h\d+[^&?#]*/, '=w512-h512-l90-rj') : null;
  };

  // Tasti multimediali, riquadro del volume di Windows e pulsanti della miniatura (gestiti dalla parte nativa).
  if (window.armonia) {
    window.armonia.onMedia((cmd) => {
      if (cmd === 'toggle') P.toggle();
      else if (cmd === 'play') { if (!P.playing) P.toggle(); }
      else if (cmd === 'pause') { if (P.playing) P.toggle(); }
      else if (cmd === 'next') P.next();
      else if (cmd === 'previous') P.prev();
    });
    if (window.armonia.onSeek) window.armonia.onSeek((sec) => P.seek(sec));
  }

  function sendState() {
    const t = P.current;
    if (!window.armonia) return;
    window.armonia.playerState({
      title: t ? t.title : '', artist: t ? (t.artist || '') : '', album: t && t.album ? t.album : null,
      artwork: artwork(t), playing: P.playing,
      progress: P.duration ? P.time / P.duration : -1,
      position: P.time || 0, duration: P.duration || 0,
    });
  }
  let lastSent = 0, lastSaved = 0;
  function sendStateThrottled() {
    const now = Date.now();
    if (now - lastSent > 2000) { lastSent = now; sendState(); }
    if (now - lastSaved > 15000) { lastSaved = now; saveSessionSoon(); }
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
  };

  A.player = P;
})();
