'use strict';
// Libreria locale: brani che ti piacciono, playlist, ascoltati di recente, impostazioni.
// Salvata nel profilo dell'app su questo PC.
(() => {
  const KEY = 'armonia.library.v1';
  const SESSION_KEY = 'armonia.session.v1'; // a parte: cambia spesso e non deve riscrivere tutta la libreria
  const listeners = new Set();

  const blank = () => ({
    liked: [], playlists: [], recents: [], searches: [],
    settings: { quality: 'high', autoRadio: true, volume: 0.8, shuffle: false, repeat: 'off', queueOpen: true, sideCompact: false },
    session: null,
  });

  let data;
  try {
    data = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || '{}'));
    data.settings = Object.assign(blank().settings, data.settings || {});
  } catch { data = blank(); }
  try {
    const sess = localStorage.getItem(SESSION_KEY);
    if (sess) data.session = JSON.parse(sess);
    else if (data.session) localStorage.setItem(SESSION_KEY, JSON.stringify(data.session)); // dalla versione precedente
  } catch { /* sessione persa: si riparte da zero */ }

  let saveTimer = null;
  const save = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(KEY, JSON.stringify({ ...data, session: undefined })); } catch { /* spazio esaurito: si ignora */ }
    }, 150);
  };
  const changed = (what) => { save(); listeners.forEach((l) => l(what)); };

  // Solo i campi che servono: niente dati superflui nel salvataggio.
  const slim = (t) => ({
    type: 'track', id: t.id, title: t.title, artist: t.artist || '', album: t.album || null,
    duration: t.duration || null, thumbnail: t.thumbnail || null,
    artistId: t.artistId || null, albumId: t.albumId || null,
  });

  const S = {
    get data() { return data; },
    get settings() { return data.settings; },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    setting(k, v) { data.settings[k] = v; changed('settings'); },

    // Brani che ti piacciono
    isLiked(id) { return data.liked.some((t) => t.id === id); },
    toggleLike(t) {
      if (S.isLiked(t.id)) { data.liked = data.liked.filter((x) => x.id !== t.id); A.toast('Rimosso da Brani che ti piacciono'); }
      else { data.liked.unshift({ ...slim(t), added: Date.now() }); A.toast('Aggiunto a Brani che ti piacciono'); }
      changed('liked');
    },

    /** Aggiunge molti brani ai preferiti in una volta (import), mantenendo l'ordine. Restituisce quanti erano nuovi. */
    likeMany(tracks) {
      const have = new Set(data.liked.map((x) => x.id));
      const fresh = [];
      for (const t of tracks) if (t && !have.has(t.id)) { have.add(t.id); fresh.push({ ...slim(t), added: Date.now() }); }
      data.liked.unshift(...fresh);
      if (fresh.length) changed('liked');
      return fresh.length;
    },

    // Ascoltati di recente
    addRecent(t) {
      data.recents = [slim(t), ...data.recents.filter((x) => x.id !== t.id)].slice(0, 100);
      changed('recents');
    },
    clearRecents() { data.recents = []; changed('recents'); },

    addSearch(q) {
      data.searches = [q, ...data.searches.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 12);
      changed('searches');
    },

    // Playlist
    playlist(id) { return data.playlists.find((p) => p.id === id); },
    createPlaylist(name, tracks = []) {
      const p = { id: 'pl-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, tracks: tracks.map(slim), created: Date.now() };
      data.playlists.unshift(p);
      changed('playlists');
      return p;
    },
    renamePlaylist(id, name) { const p = S.playlist(id); if (p) { p.name = name; changed('playlists'); } },
    deletePlaylist(id) { data.playlists = data.playlists.filter((p) => p.id !== id); changed('playlists'); },
    addToPlaylist(id, tracks) {
      const p = S.playlist(id);
      if (!p) return;
      const have = new Set(p.tracks.map((t) => t.id));
      const add = tracks.filter((t) => !have.has(t.id)).map(slim);
      p.tracks.push(...add);
      changed('playlists');
      A.toast(add.length ? `Aggiunto a ${p.name}` : `Già presente in ${p.name}`);
    },
    /** Sposta un brano nella playlist (trascinamento). */
    moveInPlaylist(id, from, to) {
      const p = S.playlist(id);
      if (!p || from === to || from < 0 || from >= p.tracks.length) return;
      const [t] = p.tracks.splice(from, 1);
      p.tracks.splice(Math.max(0, Math.min(to, p.tracks.length)), 0, t);
      changed('playlists');
    },
    /** Salva un nuovo ordine dei brani (es. "Salva come ordine della playlist"). */
    setPlaylistOrder(id, tracks) {
      const p = S.playlist(id);
      if (!p) return;
      p.tracks = tracks.map(slim);
      changed('playlists');
    },
    removeFromPlaylist(id, index) {
      const p = S.playlist(id);
      if (!p) return;
      p.tracks.splice(index, 1);
      changed('playlists');
    },

    // Ultima sessione di ascolto (coda e brano), per riprendere al riavvio.
    saveSession(s) {
      data.session = s;
      try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch { /* si ignora */ }
    },

    slim,
  };
  A.store = S;
})();
