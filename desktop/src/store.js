'use strict';
// Libreria locale: preferiti, playlist, ascoltati di recente, brani scaricati, file importati, impostazioni.
// Salvata nel profilo dell'app su questo PC.
(() => {
  const KEY = 'armonia.library.v1';
  const SESSION_KEY = 'armonia.session.v1'; // a parte: cambia spesso e non deve riscrivere tutta la libreria
  const listeners = new Set();

  const blank = () => ({
    liked: [], playlists: [], recents: [], searches: [], downloads: [], locals: [],
    settings: { quality: 'high', downloadQuality: 'high', autoRadio: true, volume: 0.8, shuffle: false, repeat: 'off', appIcon: 'classica', speed: 1, crossfade: 0 },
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
  const slim = (t) => {
    const o = {
      type: 'track', id: t.id, title: t.title, artist: t.artist || '', album: t.album || null,
      duration: t.duration || null, thumbnail: t.thumbnail || null,
      artistId: t.artistId || null, albumId: t.albumId || null,
    };
    if (t.mediaURL) o.mediaURL = t.mediaURL;   // episodi dei podcast
    if (t.file) o.file = t.file;               // file importati
    if (t.mtime) o.mtime = t.mtime;            // brani della cartella musica
    return o;
  };
  const isUUID = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s || '');
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
  })).toUpperCase();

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
      // Stesso formato di identificativo dell'app per iPhone: le playlist si possono scambiare.
      const p = { id: uuid(), name, tracks: tracks.map(slim), created: Date.now() };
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
    /** Rimuove un brano da una lista qualsiasi (preferiti, cronologia, playlist). */
    removeFrom(key, id) {
      if (key === 'liked') { data.liked = data.liked.filter((t) => t.id !== id); changed('liked'); }
      else if (key === 'recents') { data.recents = data.recents.filter((t) => t.id !== id); changed('recents'); }
      else if (key === 'downloads') { const t = S.downloadOf(id); if (t) S.removeDownload(t); }
      else if (key === 'locals') { const t = data.locals.find((x) => x.id === id); if (t) S.removeLocal(t); }
      else { const p = S.playlist(key); if (p) { p.tracks = p.tracks.filter((t) => t.id !== id); changed('playlists'); } }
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

    // Brani scaricati (ascolto senza internet)
    isDownloaded(id) { return id && (id.startsWith('local-') || data.downloads.some((t) => t.id === id)); },
    downloadOf(id) { return data.downloads.find((t) => t.id === id) || null; },
    markDownloaded(t, file, size, label) {
      data.downloads = [{ ...slim(t), file, size, label: label || '' }, ...data.downloads.filter((x) => x.id !== t.id)];
      changed('downloads');
    },
    removeDownload(t) {
      const d = S.downloadOf(t.id);
      if (d && d.file && window.armonia && window.armonia.deleteFile) window.armonia.deleteFile(d.file);
      data.downloads = data.downloads.filter((x) => x.id !== t.id);
      changed('downloads');
    },
    removeAllDownloads() {
      for (const d of data.downloads) if (d.file && window.armonia && window.armonia.deleteFile) window.armonia.deleteFile(d.file);
      data.downloads = [];
      changed('downloads');
    },

    // File audio importati (FLAC, MP3…)
    addLocal(t) { data.locals = [slim(t), ...data.locals.filter((x) => x.id !== t.id)]; changed('locals'); },
    removeLocal(t) {
      const l = data.locals.find((x) => x.id === t.id);
      if (l && String(l.file || '').startsWith('folder/')) {
        A.toast('Questo brano è nella tua cartella musica: per toglierlo spostalo fuori dalla cartella.', true);
        return;
      }
      if (l && l.file && window.armonia && window.armonia.deleteFile) window.armonia.deleteFile(l.file);
      data.locals = data.locals.filter((x) => x.id !== t.id);
      data.liked = data.liked.filter((x) => x.id !== t.id);
      data.recents = data.recents.filter((x) => x.id !== t.id);
      data.playlists.forEach((p) => { p.tracks = p.tracks.filter((x) => x.id !== t.id); });
      changed('locals');
    },
    localOf(id) { return data.locals.find((t) => t.id === id) || null; },
    /** Brani della cartella musica: sostituisce quelli vecchi con l'elenco appena letto dal disco. */
    syncFolder(list) {
      const others = data.locals.filter((x) => !String(x.file || '').startsWith('folder/'));
      data.locals = [...others, ...list.map(slim)];
      changed('locals');
    },

    // MARK: Scambio della libreria con l'app per iPhone (stesso file JSON)

    /** Libreria nel formato dell'app per iPhone ("Esporta libreria"). */
    exportJSON() {
      const t = (x) => {
        const o = { id: x.id, title: x.title, artist: x.artist || '' };
        if (x.album) o.album = x.album;
        if (x.duration) o.duration = x.duration;
        if (x.thumbnail) o.thumbnail = x.thumbnail;
        if (x.mediaURL) o.mediaURL = x.mediaURL;
        if (x.artistId) o.artistId = x.artistId;
        if (x.albumId) o.albumId = x.albumId;
        return o;
      };
      const online = (x) => !String(x.id).startsWith('local-');
      return JSON.stringify({
        favorites: data.liked.filter(online).map(t),
        recents: data.recents.filter(online).map(t),
        playlists: data.playlists.map((p) => ({ id: isUUID(p.id) ? p.id.toUpperCase() : uuid(), name: p.name, tracks: p.tracks.filter(online).map(t) })),
        downloads: [],
        locals: [],
      }, null, 1);
    },

    /** Unisce una libreria esportata (da iPhone o da Windows). Restituisce un riepilogo. */
    importJSON(text) {
      const o = JSON.parse(text);
      const fav = o.favorites || o.liked || [];
      const ok = (x) => x && x.id && x.title && !String(x.id).startsWith('local-');   // i file importati restano sul loro dispositivo
      let liked = 0, lists = 0, songs = 0;
      const have = new Set(data.liked.map((x) => x.id));
      const fresh = fav.filter(ok).filter((x) => !have.has(x.id)).map(slim);
      data.liked = [...data.liked, ...fresh];
      liked = fresh.length;
      for (const p of o.playlists || []) {
        if (!p || !p.name) continue;
        const tracks = (p.tracks || []).filter(ok).map(slim);
        const same = data.playlists.find((x) => x.id.toUpperCase() === String(p.id || '').toUpperCase());
        if (same) {
          const ids = new Set(same.tracks.map((x) => x.id));
          const add = tracks.filter((x) => !ids.has(x.id));
          same.tracks.push(...add);
          songs += add.length;
        } else {
          data.playlists.push({ id: isUUID(p.id) ? p.id.toUpperCase() : uuid(), name: p.name, tracks, created: Date.now() });
          lists++;
          songs += tracks.length;
        }
      }
      const rec = new Set(data.recents.map((x) => x.id));
      data.recents = [...data.recents, ...(o.recents || []).filter(ok).filter((x) => !rec.has(x.id)).map(slim)].slice(0, 100);
      changed('liked');
      changed('playlists');
      return { liked, lists, songs };
    },

    // Ultima sessione di ascolto (coda e brano), per riprendere al riavvio.
    saveSession(s) {
      data.session = s;
      try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch { /* si ignora */ }
    },

    slim,
  };
  // Playlist create dalle versioni precedenti: identificativo nel formato dell'iPhone (una volta sola).
  let migrated = false;
  for (const p of data.playlists) {
    if (!isUUID(p.id)) {
      const old = p.id;
      p.id = uuid();
      try {
        const sort = localStorage.getItem('armonia.sort.' + old);
        if (sort) localStorage.setItem('armonia.sort.' + p.id, sort);
      } catch { /* si ignora */ }
      migrated = true;
    }
  }
  if (migrated) save();

  A.store = S;
})();
