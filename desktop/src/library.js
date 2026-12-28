'use strict';
// Libreria, liste di brani (preferiti, playlist…), Podcast, coda, impostazioni.
// Stessa struttura dell'app per iPhone (LibraryView, TrackListScreen, PodcastsView, QueueView, SettingsView).
(() => {
  const S = A.store;
  const P = A.player;
  const D = A.downloads;
  const esc = A.esc;
  const I = A.icon;

  const fmtBytes = (b) => (b >= 1e9 ? (b / 1e9).toFixed(1).replace('.', ',') + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : b >= 1e3 ? Math.round(b / 1e3) + ' KB' : (b || 0) + ' byte');
  A.fmtBytes = fmtBytes;

  // MARK: - Libreria (scheda)

  A.views.library = (view) => {
    A.page({
      title: 'Libreria',
      left: [{ icon: 'settings', title: 'Impostazioni', action: () => A.openSettings() }],
      right: [{ icon: 'plusCircle', title: 'Aggiungi', action: (btn) => plusMenu(btn) }],
    });
    const row = (go, icon, label, badge = '') => `<div class="lrow" data-go="${esc(go)}"><span class="ic">${I(icon)}</span><span class="label">${esc(label)}</span>${badge !== '' ? `<span class="badge">${badge}</span>` : ''}<span class="chev">${I('chevronRight')}</span></div>`;
    view.innerHTML = `<h1 class="large-title">Libreria</h1>
      <div class="list">
        ${row('#/list/liked', 'heartFill', 'Preferiti', S.data.liked.length)}
        ${row('#/list/downloads', 'downloadFill', 'Scaricati', S.data.downloads.length)}
        ${row('#/list/locals', 'drive', 'File importati', S.data.locals.length)}
        ${row('#/list/recents', 'clock', 'Ascoltati di recente')}
      </div>
      <div data-dlstatus></div>
      <h2 class="group-title">Playlist</h2>
      <div class="list">
        <div class="lrow action" data-new><span class="ic">${I('plus')}</span><span class="label">Nuova playlist</span></div>
        ${S.data.playlists.map((p) => row('#/list/' + p.id, 'noteList', p.name, p.tracks.length)).join('')}
      </div>`;
    view.querySelector('[data-new]').onclick = () => A.newPlaylist();
    // Clic destro su una playlist: rinomina, elimina
    view.addEventListener('contextmenu', (e) => {
      const r = e.target.closest('.lrow[data-go^="#/list/"]');
      if (!r) return;
      const p = S.playlist(r.dataset.go.slice(7));
      if (!p) return;
      e.preventDefault();
      A.menu([
        { label: 'Riproduci', icon: 'play', action: () => P.play(p.tracks, 0, '#/list/' + p.id) },
        { label: 'Casuale', icon: 'shuffle', action: () => P.playShuffled(p.tracks, '#/list/' + p.id) },
        'sep',
        { label: 'Rinomina', icon: 'edit', action: () => renamePlaylist(p) },
        { label: 'Elimina playlist', icon: 'trash', danger: true, action: () => deletePlaylist(p) },
      ], e.clientX, e.clientY);
    });
    const status = view.querySelector('[data-dlstatus]');
    const renderStatus = () => {
      if (!status.isConnected) { off(); return; }
      status.innerHTML = D.activeCount ? `<div class="status-row glass"><div class="spinner small"></div><span style="flex:1;position:relative">Download in corso: ${D.activeCount}</span><button class="link-btn" data-cancel style="position:relative">Annulla</button></div>` : '';
      const c = status.querySelector('[data-cancel]');
      if (c) c.onclick = () => D.cancelAll();
    };
    const off = D.on(renderStatus);
    renderStatus();
  };

  function plusMenu(btn) {
    const r = btn.getBoundingClientRect();
    A.menu([
      { label: 'Nuova playlist', icon: 'noteList', action: () => A.newPlaylist() },
      { label: 'Importa da Spotify', icon: 'importIc', action: () => A.openSpotifyImport() },
      { label: 'Importa file audio (FLAC, MP3…)', icon: 'waveAdd', action: () => importFiles() },
      'sep',
      { label: 'Esporta libreria (JSON)', icon: 'share', action: () => exportLibrary() },
      { label: 'Importa libreria (JSON)', icon: 'importIc', action: () => importLibrary() },
    ], r.right - 290, r.bottom + 8);
  }
  A.libraryPlusMenu = plusMenu;

  A.newPlaylist = async () => {
    const name = await A.prompt('Nuova playlist', '', 'Crea');
    if (name) { const p = S.createPlaylist(name); A.go('#/list/' + p.id); }
  };
  async function renamePlaylist(p) {
    const name = await A.prompt('Rinomina playlist', p.name, 'Salva');
    if (name) { S.renamePlaylist(p.id, name); A.route(); }
  }
  async function deletePlaylist(p) {
    if (await A.confirm(`Eliminare “${p.name}”?`, 'La playlist sarà eliminata da questo PC. I brani restano disponibili su YouTube Music.', 'Elimina')) {
      S.deletePlaylist(p.id);
      A.toast('Playlist eliminata');
      if (A.currentRoute() === '#/list/' + p.id) A.back(); else A.route();
    }
  }

  // MARK: - File audio importati

  const AUDIO_EXT = ['flac', 'mp3', 'm4a', 'aac', 'wav', 'ogg', 'opus', 'webm'];
  async function importFiles() {
    if (!window.armonia || !window.armonia.openDialog) return;
    let paths = await window.armonia.openDialog({ multiple: true, title: 'Importa file audio', filters: [{ name: 'Audio', extensions: AUDIO_EXT }] }).catch(() => null);
    if (!paths) return;
    if (!Array.isArray(paths)) paths = [paths];
    A.toast(`Importo ${paths.length} ${paths.length === 1 ? 'file' : 'file'}…`);
    const res = await window.armonia.importLocal(paths).catch((e) => { A.toast(A.errText(e), true); return []; });
    let ok = 0;
    const failed = [];
    for (const r of res) {
      if (r.error) { failed.push(r.name); continue; }
      const t = trackFromFile(r, 'local-' + r.file.split('/').pop());
      if (!t.duration) t.duration = await durationOf(r.file);
      S.addLocal(t);
      ok++;
    }
    A.toast(failed.length ? `Importati ${ok} file. Non riusciti: ${failed.join(', ')}` : `Importati ${ok} file. Li trovi in "File importati".`, !!failed.length);
    if (A.currentRoute() === '#/library' || A.currentRoute() === '#/list/locals') A.route();
  }
  A.importFiles = importFiles;

  /** Brano da un file audio: titolo, artista, album e copertina dai tag, altrimenti dal nome "Artista - Titolo". */
  function trackFromFile(r, id) {
    const parts = String(r.name || '').split(' - ');
    return {
      type: 'track', id,
      title: r.title || (parts.length > 1 ? parts.slice(1).join(' - ') : r.name),
      artist: r.artist || (parts.length > 1 ? parts[0] : 'File importato'),
      album: r.album || null,
      duration: r.duration ? A.fmt(r.duration) : null,
      thumbnail: r.cover || null,
      file: r.file,
      mtime: r.mtime || 0,
    };
  }

  // MARK: - Cartella musica: i file restano dove sono e si ricontrollano a ogni avvio

  let scanning = false;
  A.musicFolder = {
    get: () => (window.armonia && window.armonia.musicFolderGet ? window.armonia.musicFolderGet().catch(() => null) : Promise.resolve(null)),
    async choose() {
      const dir = await window.armonia.openDialog({ directory: true, title: 'Scegli la cartella con la tua musica' }).catch(() => null);
      if (!dir) return false;
      try { await window.armonia.musicFolderSet(Array.isArray(dir) ? dir[0] : dir); } catch (e) { A.toast(A.errText(e), true); return false; }
      await A.musicFolder.scan(true);
      return true;
    },
    async clear() {
      await window.armonia.musicFolderSet(null).catch(() => {});
      S.syncFolder([]);
      A.toast('Cartella musica scollegata. I file sul PC non sono stati toccati.');
    },
    async scan(verbose = false) {
      if (scanning || !window.armonia || !window.armonia.musicScan) return;
      if (!(await A.musicFolder.get())) return;
      scanning = true;
      if (verbose) A.toast('Leggo la cartella musica…');
      try {
        const old = new Map(S.data.locals.filter((x) => String(x.file || '').startsWith('folder/')).map((x) => [x.file, x]));
        const known = {};
        old.forEach((x, f) => { if (x.mtime) known[f] = x.mtime; });
        const res = await window.armonia.musicScan(known);
        const list = res.map((r) => (r.same && old.get(r.file)) || trackFromFile(r, 'local-f-' + A.sha256hex(r.file).slice(0, 16)));
        list.sort((a, b) => (a.artist || '').localeCompare(b.artist || '', 'it') || (a.album || '').localeCompare(b.album || '', 'it') || a.file.localeCompare(b.file));
        const changed = list.length !== old.size || list.some((t) => old.get(t.file) !== t);
        if (changed) S.syncFolder(list);
        if (verbose) A.toast(`Cartella musica: ${list.length} ${list.length === 1 ? 'brano' : 'brani'}. Li trovi in "File importati".`);
        if (changed && (A.currentRoute() === '#/library' || A.currentRoute() === '#/list/locals')) A.route();
      } catch (e) {
        if (verbose) A.toast(A.errText(e), true);
      } finally { scanning = false; }
    },
  };
  // All'avvio e quando si torna sulla finestra (al massimo una volta al minuto).
  let lastScan = 0;
  const autoScan = () => { if (Date.now() - lastScan > 60000) { lastScan = Date.now(); A.musicFolder.scan(false); } };
  setTimeout(autoScan, 1500);
  window.addEventListener('focus', autoScan);
  const durationOf = (file) => new Promise((resolve) => {
    const a = new Audio();
    const done = (v) => { a.removeAttribute('src'); resolve(v); };
    a.preload = 'metadata';
    a.onloadedmetadata = () => done(isFinite(a.duration) ? A.fmt(a.duration) : null);
    a.onerror = () => done(null);
    setTimeout(() => done(null), 8000);
    a.src = A.fileUrl(file);
  });

  // MARK: - Esporta e importa la libreria (stesso file dell'app per iPhone)

  async function exportLibrary() {
    const path = await window.armonia.saveDialog({ title: 'Esporta libreria', defaultPath: 'libreria.json', filters: [{ name: 'JSON', extensions: ['json'] }] }).catch(() => null);
    if (!path) return;
    try {
      await window.armonia.writeText(path, S.exportJSON());
      A.toast('Libreria esportata. Puoi aprirla anche dall\'app per iPhone.');
    } catch (e) { A.toast(A.errText(e), true); }
  }
  async function importLibrary() {
    let path = await window.armonia.openDialog({ multiple: false, title: 'Importa libreria', filters: [{ name: 'JSON', extensions: ['json'] }] }).catch(() => null);
    if (Array.isArray(path)) path = path[0];
    if (!path) return;
    try {
      const r = S.importJSON(await window.armonia.readText(path));
      A.toast(`Aggiunti ${r.liked} preferiti e ${r.lists} playlist (${r.songs} brani)`);
      A.route();
    } catch (e) { A.toast('Il file non è una libreria di Armonia: ' + A.errText(e), true); }
  }

  // MARK: - Liste di brani (TrackListScreen)

  const SORTS = [['custom', 'Personalizzato', 'handle'], ['recent', 'Aggiunti di recente', 'clock'], ['title', 'Titolo', 'edit'], ['artist', 'Artista', 'person'], ['album', 'Album', 'album'], ['duration', 'Durata', 'clock']];
  const REVERSIBLE = new Set(['title', 'artist', 'album', 'duration']);
  const sortKeyOf = (key) => 'armonia.sort.' + key;
  const getSort = (key) => {
    try {
      const s = JSON.parse(localStorage.getItem(sortKeyOf(key)));
      if (s && SORTS.some(([k]) => k === s.key)) return s;
    } catch { /* ordine predefinito */ }
    return { key: 'custom', asc: true };
  };
  const setSort = (key, s) => { try { localStorage.setItem(sortKeyOf(key), JSON.stringify(s)); } catch { /* si ignora */ } };
  const coll = new Intl.Collator('it', { sensitivity: 'base', numeric: true });
  function sortTracks(tracks, s) {
    const list = tracks.slice();
    if (s.key === 'custom') return list;
    if (s.key === 'recent') return list.reverse();
    const by = {
      title: (a, b) => coll.compare(a.title || '', b.title || ''),
      artist: (a, b) => coll.compare(a.artist || '', b.artist || '') || coll.compare(a.title || '', b.title || ''),
      album: (a, b) => (!a.album - !b.album) || coll.compare(a.album || '', b.album || '') || coll.compare(a.title || '', b.title || ''),
      duration: (a, b) => A.parseDur(a.duration) - A.parseDur(b.duration),
    }[s.key];
    list.sort(by);
    return s.asc ? list : list.reverse();
  }

  const TITLES = { liked: 'Preferiti', recents: 'Ascoltati di recente', downloads: 'Scaricati', locals: 'File importati' };
  const EMPTY = {
    downloads: 'Scarica brani, album o playlist dal menu ··· per ascoltarli senza internet.',
    locals: 'Importa i tuoi file FLAC o MP3 dal pulsante + nella Libreria, oppure collega la cartella della tua musica nelle Impostazioni.',
  };
  A.localTracks = (key) => (key === 'liked' ? S.data.liked : key === 'recents' ? S.data.recents : key === 'downloads' ? S.data.downloads : key === 'locals' ? S.data.locals : ((S.playlist(key) || {}).tracks || []));

  const listState = new Map();   // filtro e modifica per lista, finché resta aperta
  A.views.list = (view, key) => {
    const p = TITLES[key] ? null : S.playlist(key);
    if (!TITLES[key] && !p) { A.page({ title: 'Playlist' }); view.innerHTML = `<div class="empty">${I('noteList')}<h2>Playlist non trovata</h2><p>Potrebbe essere stata eliminata.</p></div>`; return; }
    const ctx = '#/list/' + key;
    const title = p ? p.name : TITLES[key];
    const st = listState.get(key) || { filter: '', editing: false, renaming: false };
    listState.set(key, st);
    const all = A.localTracks(key);
    const sort = getSort(key);
    const q = st.filter.trim().toLowerCase();
    let shown = sortTracks(all, sort);
    if (q) shown = shown.filter((t) => [t.title, t.artist, t.album].some((x) => (x || '').toLowerCase().includes(q)));

    const right = [];
    if (all.length) right.push({ text: st.editing ? 'Fine' : 'Modifica', strong: st.editing, action: () => {
      st.editing = !st.editing;
      if (st.editing && p && sort.key !== 'custom') setSort(key, { key: 'custom', asc: true });
      A.route();
    } });
    if (p && !st.editing) right.push({ icon: 'more', title: 'Altre opzioni', action: (btn) => {
      const r = btn.getBoundingClientRect();
      A.menu([
        { label: 'Rinomina', icon: 'edit', action: () => { st.renaming = true; A.route(); } },
        { label: 'Aggiungi in coda', icon: 'addQueue', action: () => P.addAllToQueue(all, ctx) },
        'sep',
        { label: 'Elimina playlist', icon: 'trash', danger: true, action: () => deletePlaylist(p) },
      ], r.right - 250, r.bottom + 8);
    } });
    if (key === 'recents' && all.length && !st.editing) right.push({ icon: 'trash', title: 'Cancella la cronologia', action: async () => {
      if (await A.confirm('Cancellare la cronologia?', 'I brani ascoltati di recente spariranno da questo elenco.', 'Cancella')) { S.clearRecents(); A.route(); }
    } });
    A.page({ title, right });

    view.innerHTML = '';
    // Titolo grande (nelle playlist si modifica toccandolo, come su iPhone)
    if (p && st.renaming) {
      const ta = A.h(`<textarea class="title-input" rows="1" maxlength="100">${esc(p.name)}</textarea>`);
      const done = (save) => {
        const v = ta.value.replace(/\n/g, ' ').trim();
        st.renaming = false;
        if (save && v) S.renamePlaylist(p.id, v);
        A.route();
      };
      ta.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); done(true); } if (e.key === 'Escape') done(false); });
      ta.addEventListener('blur', () => { if (st.renaming) done(true); });
      ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; });
      view.appendChild(ta);
      setTimeout(() => { ta.style.height = ta.scrollHeight + 'px'; ta.focus(); ta.select(); }, 20);
    } else {
      const h = A.h(`<h1 class="large-title${p ? ' editable' : ''}" ${p ? 'title="Clic per rinominare"' : ''}>${esc(title)}${p ? I('edit') : ''}</h1>`);
      if (p) h.onclick = () => { st.renaming = true; st.editing = false; A.route(); };
      view.appendChild(h);
    }

    if (all.length) {
      const top = A.h(`<div data-ctx="${esc(ctx)}">
        <div class="btn-row" style="margin-bottom:12px"><button class="gbtn glass interactive" data-act="play">${I('play')}<span>Riproduci</span></button><button class="gbtn glass interactive" data-act="shuffle">${I('shuffle')}<span>Casuale</span></button></div>
        <div class="list-tools"><button class="link-btn" data-sort>${I('sortArrows')}${esc(sort.key === 'custom' ? 'Ordina' : SORTS.find(([k]) => k === sort.key)[1] + (REVERSIBLE.has(sort.key) && !sort.asc ? ' ↓' : ''))}</button><span data-right></span></div>
        <label class="search-field">${I('search')}<input type="text" placeholder="Cerca in questa lista" value="${esc(st.filter)}" spellcheck="false"><button class="clear" ${st.filter ? '' : 'hidden'} aria-label="Cancella">${I('close')}</button></label>
      </div>`);
      view.appendChild(top);
      top.querySelector('[data-act=play]').onclick = () => { if (P.context === ctx && P.current) P.toggle(); else P.play(shown, 0, ctx); };
      top.querySelector('[data-act=shuffle]').onclick = () => P.playShuffled(shown, ctx);
      top.querySelector('[data-sort]').onclick = (e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const items = [{ title: 'Ordina per' }, ...SORTS.map(([k, label, icon]) => ({ label, icon, checked: sort.key === k, action: () => { setSort(key, { key: k, asc: true }); if (k !== 'custom') st.editing = false; A.route(); } }))];
        if (REVERSIBLE.has(sort.key)) items.push('sep', { label: sort.asc ? 'Inverti (Z→A)' : 'Inverti (A→Z)', icon: 'sortArrows', action: () => { setSort(key, { key: sort.key, asc: !sort.asc }); A.route(); } });
        if (p && sort.key !== 'custom') items.push('sep', { label: 'Salva come ordine della playlist', icon: 'checkCircle', action: () => { S.setPlaylistOrder(p.id, sortTracks(all, sort)); setSort(key, { key: 'custom', asc: true }); A.toast('Nuovo ordine salvato'); A.route(); } });
        A.menu(items, r.left, r.bottom + 6);
      };
      const rightSlot = top.querySelector('[data-right]');
      if (key === 'downloads' || key === 'locals') {
        rightSlot.className = 'muted';
        rightSlot.textContent = `${all.length} ${key === 'locals' ? 'file' : 'brani'}`;
        if (window.armonia && window.armonia.storageInfo) window.armonia.storageInfo().then((info) => { if (rightSlot.isConnected) rightSlot.textContent += ' · ' + fmtBytes(info[key]); });
      } else A.downloadAllButton(rightSlot, () => A.localTracks(key));
      const input = top.querySelector('input');
      const clear = top.querySelector('.clear');
      let timer = null;
      input.addEventListener('input', () => {
        clearTimeout(timer);
        clear.hidden = !input.value;
        timer = setTimeout(() => { st.filter = input.value; const pos = input.selectionStart; A.route(); const ni = view.querySelector('.search-field input'); if (ni) { ni.focus(); ni.setSelectionRange(pos, pos); } }, 200);
      });
      clear.onclick = (e) => { e.preventDefault(); st.filter = ''; A.route(); };
    }

    if (!all.length) {
      view.appendChild(A.h(`<div class="empty">${I('note')}<h2>Ancora vuota</h2><p>${esc(EMPTY[key] || 'Aggiungi brani dal menu ··· accanto a ogni canzone.')}</p>${key === 'locals' ? `<button class="gbtn glass interactive" data-imp><span>Importa file audio</span></button>` : ''}</div>`));
      const b = view.querySelector('[data-imp]');
      if (b) b.onclick = () => importFiles();
      return;
    }
    if (!shown.length) { view.appendChild(A.h(`<div class="empty">${I('search')}<h2>Nessun risultato per “${esc(st.filter)}”</h2><p>Controlla l'ortografia o prova con altre parole.</p></div>`)); return; }

    const list = A.trackList(shown, {
      context: ctx,
      onPlay: (i) => P.play(shown, i, ctx),
      editable: {
        onMove: p && sort.key === 'custom' && !q ? (from, to) => { S.moveInPlaylist(p.id, from, to); A.route(); } : null,
        onDelete: (_i, t) => { S.removeFrom(key, t.id); A.route(); },
      },
      extraMenu: (t) => (p ? [{ label: 'Rimuovi dalla playlist', icon: 'trash', danger: true, action: () => { S.removeFrom(key, t.id); A.route(); } }]
        : key === 'liked' || key === 'recents' ? [] : []),
    });
    if (st.editing) list.classList.add('editing');
    view.appendChild(list);
    if (st.editing && p && sort.key === 'custom') view.appendChild(A.h('<p class="muted" style="margin:14px 10px 0;font-size:13px">Trascina i brani per cambiare l\'ordine. Il pulsante rosso li toglie dalla playlist.</p>'));
    A.refreshPlaying();
  };

  // MARK: - Podcast (scheda e pagina di un podcast)

  const PC = A.podcasts;
  const shows = new Map();   // id → podcast, per aprire le pagine
  const showHash = (s) => { const id = PC.showId(s); shows.set(id, s); return '#/podcast/' + encodeURIComponent(id); };
  const dateFmt = new Intl.DateTimeFormat('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });

  const showCard = (s) => `<div class="card show-card" data-go="${esc(showHash(s))}"><div class="art">${A.coverHTML(s.artwork, '', 300)}</div><div class="t">${esc(s.title)}</div><div class="s">${esc(s.author)}</div></div>`;
  const showRow = (s, rank) => `<div class="crow" data-go="${esc(showHash(s))}">${rank ? `<span class="rank">${rank}</span>` : ''}${A.coverHTML(s.artwork, '', 120)}
    <div class="meta"><div class="t">${esc(s.title)}</div><div class="s">${esc([s.author, s.genre].filter(Boolean).join(' · '))}</div></div><span class="chev">${I('chevronRight')}</span></div>`;

  function episodeRow(ep, show, withShow) {
    const t = PC.track(ep, show);
    const k = A.reg({ t, ep, show });
    const played = PC.isPlayed(t);
    const pos = A.positions.get(t.id);
    const total = A.parseDur(ep.duration);
    let foot = '';
    if (played) foot = `${I('check')} Ascoltato`;
    else if (pos > 15 && total) foot = `<span class="bar"><i style="width:${Math.min(100, pos / total * 100)}%"></i></span> -${A.fmt(Math.max(total - pos, 0))}`;
    else if (ep.duration) foot = esc(ep.duration);
    return `<div class="ep" data-ep="${k}" data-id="${esc(t.id)}">
      ${withShow ? A.coverHTML(t.thumbnail, '', 120) : ''}
      <div class="meta">
        <div class="date">${ep.date ? dateFmt.format(ep.date) : ''}${withShow ? ' · ' + esc(show.title) : ''}</div>
        <div class="t">${esc(ep.title)}</div>
        ${ep.summary ? `<div class="sum">${esc(ep.summary)}</div>` : ''}
        <div class="foot"><span class="pp">${I(P.current && P.current.id === t.id && P.playing ? 'pause' : 'play')}</span>${foot}<span style="flex:1"></span>${A.dlBadge(t)}</div>
      </div>
      <button class="more" title="Altre opzioni">${I('more')}</button>
    </div>`;
  }

  function bindEpisodes(root) {
    root.addEventListener('click', (e) => {
      const row = e.target.closest('.ep');
      if (!row) return;
      const { t, ep, show } = A.item({ dataset: { k: row.dataset.ep } }) || {};
      if (!t) return;
      if (e.target.closest('.more')) { const r = e.target.closest('.more').getBoundingClientRect(); episodeMenu(t, r.right - 260, r.bottom + 4); return; }
      if (P.current && P.current.id === t.id) P.toggle(); else P.play([t]);
      void ep; void show;
    });
    root.addEventListener('contextmenu', (e) => {
      const row = e.target.closest('.ep');
      if (!row) return;
      e.preventDefault();
      const { t } = A.item({ dataset: { k: row.dataset.ep } }) || {};
      if (t) episodeMenu(t, e.clientX, e.clientY);
    });
  }

  function episodeMenu(t, x, y) {
    const played = PC.isPlayed(t);
    A.trackMenu(t, x, y, [{ label: played ? 'Segna come da ascoltare' : 'Segna come ascoltato', icon: played ? 'circle' : 'checkCircle', action: () => { PC.setPlayed(t, !played); A.route(); } }]);
  }

  let podResults = null, podQuery = '';
  A.views.podcasts = async (view) => {
    A.page({ title: 'Podcast' });
    view.innerHTML = `<h1 class="large-title">Podcast</h1>
      <label class="search-field big">${I('search')}<input type="text" placeholder="Cerca un podcast" spellcheck="false" value="${esc(podQuery)}"><button class="clear" ${podQuery ? '' : 'hidden'} aria-label="Cancella">${I('close')}</button></label>
      <div class="pod-body"></div>`;
    const input = view.querySelector('input');
    const clear = view.querySelector('.clear');
    input.addEventListener('keydown', async (e) => {
      if (e.key !== 'Enter') return;
      podQuery = input.value.trim();
      if (!podQuery) { podResults = null; A.route(); return; }
      podResults = 'loading';
      A.route();
      try { podResults = await PC.search(podQuery); } catch { podResults = []; }
      if (A.currentRoute() === '#/podcasts') A.route();
    });
    input.addEventListener('input', () => { clear.hidden = !input.value; if (!input.value && podResults) { podResults = null; podQuery = ''; A.route(); } });
    clear.onclick = (e) => { e.preventDefault(); podQuery = ''; podResults = null; A.route(); };
    const body = view.querySelector('.pod-body');

    if (podResults) {
      if (podResults === 'loading') { body.innerHTML = A.loadingHTML; return; }
      body.innerHTML = podResults.length ? `<div class="list">${podResults.map((s) => showRow(s)).join('')}</div>`
        : `<div class="empty">${I('mic')}<h2>Nessun podcast trovato</h2><p>Prova con altre parole.</p></div>`;
      return;
    }

    if (PC.subscriptions.length) {
      body.insertAdjacentHTML('beforeend', `<section class="sec"><div class="sec-head"><h2>I tuoi podcast</h2></div></section>`);
      body.lastElementChild.appendChild(A.carousel(PC.subscriptions.map(showCard).join('')));
      const latest = A.h(`<section class="sec"><div class="sec-head"><h2>Nuovi episodi</h2></div><div class="eps"></div></section>`);
      body.appendChild(latest);
      const fill = () => {
        const box = latest.querySelector('.eps');
        box.innerHTML = PC.latest.length ? PC.latest.slice(0, 15).map((x) => episodeRow(x.episode, x.show, true)).join('')
          : PC.loadingLatest ? A.loadingHTML : '<p class="muted" style="padding:10px">Nessun episodio</p>';
      };
      fill();
      bindEpisodes(latest);
      if (!PC.latest.length) PC.refreshLatest().then(() => { if (latest.isConnected) fill(); });
    } else {
      body.insertAdjacentHTML('beforeend', `<div class="status-row glass" style="flex-direction:column;align-items:flex-start;gap:4px;padding:16px 18px;margin-bottom:26px">
        <b style="position:relative;font-size:17px">Segui i tuoi podcast</b><span class="muted" style="position:relative">Cercali qui sopra o scegline uno dalla classifica, poi tocca "Segui": i nuovi episodi compariranno qui.</span></div>`);
    }
    const top = A.h(`<section class="sec"><div class="sec-head"><h2>Classifica Italia</h2></div><div class="list">${A.loadingHTML}</div></section>`);
    body.appendChild(top);
    try {
      const list = await PC.top();
      if (top.isConnected) top.querySelector('.list').innerHTML = list.map((s, i) => showRow(s, i + 1)).join('');
    } catch {
      if (top.isConnected) top.querySelector('.list').innerHTML = '<p class="muted" style="padding:10px">Classifica non disponibile.</p>';
    }
  };

  const hidePlayed = new Set();
  A.views.podcast = async (view, id) => {
    const show = shows.get(id) || PC.subscriptions.find((s) => PC.showId(s) === id);
    if (!show) { A.page({ title: 'Podcast' }); view.innerHTML = `<div class="empty">${I('mic')}<h2>Podcast non trovato</h2></div>`; return; }
    A.page({ title: show.title });
    view.innerHTML = A.loadingHTML;
    let feed;
    try { feed = await PC.loadFeed(show); } catch (e) { return A.errorView(view, 'Podcast non disponibile', e, () => A.route()); }
    if (!view.isConnected) return;
    const s = feed.show;
    shows.set(id, s);
    const following = PC.isSubscribed(s);
    view.innerHTML = '';
    const head = A.h(`<div class="phead">${A.coverHTML(s.artwork, '', 600)}<h1>${esc(s.title)}</h1><div class="sub">${esc(s.author || '')}</div>
      <div class="btn-row"><button class="gbtn glass interactive${following ? '' : ' tinted'}" data-act="follow">${I(following ? 'check' : 'plus')}<span>${following ? 'Segui già' : 'Segui'}</span></button>
      <button class="gbtn glass interactive" data-act="latest" ${feed.episodes.length ? '' : 'disabled'}>${I('play')}<span>Ultimo episodio</span></button></div>
      ${feed.description ? `<div class="desc">${esc(feed.description)}</div>` : ''}</div>`);
    view.appendChild(head);
    head.querySelector('[data-act=follow]').onclick = () => { PC.toggleSubscription(s); A.route(); };
    head.querySelector('[data-act=latest]').onclick = () => { if (feed.episodes[0]) P.play([PC.track(feed.episodes[0], s)]); };
    const desc = head.querySelector('.desc');
    if (desc) desc.onclick = () => desc.classList.toggle('open');
    const hide = hidePlayed.has(id);
    const eps = hide ? feed.episodes.filter((e) => !PC.isPlayed(PC.track(e, s))) : feed.episodes;
    const sec = A.h(`<section class="sec"><div class="sec-head"><h2 style="font-size:15px;color:var(--label-2);font-weight:550">${feed.episodes.length} episodi</h2><a class="see-all" data-hide>${hide ? 'Mostra tutti' : 'Nascondi ascoltati'}</a></div>
      <div class="eps">${eps.slice(0, 300).map((e) => episodeRow(e, s, false)).join('')}</div></section>`);
    sec.querySelector('[data-hide]').onclick = () => { if (hide) hidePlayed.delete(id); else hidePlayed.add(id); A.route(); };
    bindEpisodes(sec);
    view.appendChild(sec);
  };

  // MARK: - Coda (QueueView)

  A.openQueue = () => {
    const s = A.sheet({ title: 'In riproduzione', wide: true, left: { label: 'Modifica', action: () => toggleEdit() }, right: { label: 'Fine', strong: true } });
    let editing = false;
    const toggleEdit = () => { editing = !editing; s.nav.querySelector('.l button').textContent = editing ? 'Fine' : 'Modifica'; render(); };
    const render = () => {
      if (!s.isOpen()) { off(); return; }
      const keep = s.el.scrollTop;
      s.el.innerHTML = `<div class="queue-tools">
          <button class="gbtn glass interactive${S.settings.shuffle ? ' on' : ''}" data-q="shuffle">${I('shuffle')}<span>Casuale</span></button>
          <button class="gbtn glass interactive${S.settings.repeat !== 'off' ? ' on' : ''}" data-q="repeat">${I(S.settings.repeat === 'one' ? 'repeatOne' : 'repeat')}<span>${S.settings.repeat === 'one' ? 'Ripeti brano' : S.settings.repeat === 'all' ? 'Ripeti tutto' : 'Ripeti'}</span></button></div>
        <div class="form" style="margin-top:12px"><div class="frow"><span class="lbl">Radio automatica</span><button class="switch${S.settings.autoRadio ? ' on' : ''}" data-q="radio" role="switch" aria-checked="${S.settings.autoRadio}" aria-label="Radio automatica"></button></div></div>
        <div class="form-foot">Quando la coda sta per finire aggiunge brani simili. Si sospende mentre è attivo "Ripeti".</div>
        <div class="qlabel" style="margin-top:20px">Coda</div>`;
      const list = A.trackList(P.queue.slice(), {
        onPlay: (i) => P.jump(i),
        editable: { onMove: (f, t) => { P.moveQueue(f, t); }, onDelete: (i) => { if (i !== P.index) P.removeAt(i); } },
      });
      list.querySelectorAll('.trk').forEach((row, i) => { if (i < P.index) row.classList.add('qrow', 'past'); });
      if (editing) list.classList.add('editing');
      s.el.appendChild(list);
      s.el.querySelector('[data-q=shuffle]').onclick = () => P.toggleShuffle();
      s.el.querySelector('[data-q=repeat]').onclick = () => P.cycleRepeat();
      s.el.querySelector('[data-q=radio]').onclick = () => { S.setting('autoRadio', !S.settings.autoRadio); render(); };
      A.markRows(list);
      s.el.scrollTop = keep;
    };
    let sig = '';
    const off = P.on(() => {
      const n = [P.index, P.queue.length, P.current && P.current.id, S.settings.shuffle, S.settings.repeat].join('|');
      if (n !== sig) { sig = n; render(); }
    });
    render();
    // Al primo apertura la coda scorre fino al brano attuale.
    setTimeout(() => { const cur = s.el.querySelectorAll('.trk')[P.index]; if (cur && P.index > 3) s.el.scrollTop = cur.offsetTop - 220; }, 30);
  };

  // MARK: - Impostazioni (SettingsView)

  const ICONS = ['classica', 'aurora', 'tramonto', 'oceano', 'notte', 'vetro', 'vinile', 'onda', 'neon', 'carta', 'oro', 'menta'];
  const ICON_TITLES = { classica: 'Classica', aurora: 'Aurora', tramonto: 'Tramonto', oceano: 'Oceano', notte: 'Notte', vetro: 'Vetro', vinile: 'Vinile', onda: 'Onda', neon: 'Neon', carta: 'Carta', oro: 'Oro', menta: 'Menta' };
  A.applyIcon = (name) => {
    if (!window.armonia || !window.armonia.setIcon || !name || name === 'classica') return;
    window.armonia.setIcon(`icons/${name}.png`).catch(() => {});
  };

  A.openSettings = () => {
    const s = A.sheet({ title: 'Impostazioni', right: { label: 'Fine', strong: true }, wide: true });
    const seg = (key, value) => `<div class="seg" data-seg="${key}">${[['high', 'Alta'], ['normal', 'Normale'], ['low', 'Risparmio dati']].map(([k, l]) => `<button data-v="${k}" class="${value === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const render = async () => {
      const info = window.armonia && window.armonia.storageInfo ? await window.armonia.storageInfo().catch(() => ({})) : {};
      const ver = window.armonia ? (await window.armonia.appInfo()).version : '';
      const folder = await A.musicFolder.get();
      if (!s.isOpen()) return;
      const q = S.settings.quality;
      s.el.innerHTML = `
        <div class="form-head">Qualità in streaming</div>
        <div class="form"><div class="frow">${seg('quality', q)}</div></div>
        <div class="form-foot">${q === 'high' ? 'Alta: Opus tra 130 e 160 kbps a seconda del brano, il formato migliore che YouTube offre senza Premium.' : 'Normale è circa 128 kbps. Risparmio dati usa circa 48 kbps, utile con poca connessione.'}</div>
        <div class="form-head">Qualità dei download</div>
        <div class="form"><div class="frow">${seg('downloadQuality', S.settings.downloadQuality || 'high')}</div></div>
        <div class="form-foot">Vale per i brani che scarichi da ora in poi. YouTube non ha audio lossless: per FLAC o ALAC importa i tuoi file con + → Importa file audio.</div>
        <div class="form-head">Aspetto</div>
        <div class="form"><div class="frow" style="display:block"><div class="lbl" style="margin:4px 0 0">Icona dell'app</div>
          <div class="icons-grid">${ICONS.map((n) => `<button class="icon-opt${(S.settings.appIcon || 'classica') === n ? ' on' : ''}" data-icon="${n}"><img src="icons/${n}.png" alt="">${ICON_TITLES[n]}</button>`).join('')}</div></div></div>
        <div class="form-foot">Cambia l'icona della finestra e della barra delle applicazioni mentre Armonia è aperta.</div>
        <div class="form-head">Riproduzione</div>
        <div class="form"><div class="frow"><span class="lbl">Dissolvenza tra i brani</span><span class="val" data-xfv>${S.settings.crossfade ? S.settings.crossfade + ' s' : 'Spenta'}</span></div>
          <div class="frow"><input type="range" class="range" min="0" max="12" step="1" value="${S.settings.crossfade || 0}" data-xf aria-label="Dissolvenza tra i brani in secondi"></div></div>
        <div class="form-foot">Alla fine di un brano il volume scende piano e il successivo parte in dissolvenza.</div>
        <div class="form-head">Cartella musica</div>
        <div class="form">
          ${folder ? `<div class="frow"><span class="ic">${I('folder')}</span><span class="lbl" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(folder)}">${esc(folder)}</span></div>
          <div class="frow btn" data-fscan>Ricontrolla ora</div>
          <div class="frow btn" data-fpick>Cambia cartella</div>
          <div class="frow btn danger" data-fclear>Scollega cartella</div>` : `<div class="frow btn" data-fpick><span class="ic">${I('folder')}</span>Scegli la cartella della tua musica</div>`}
        </div>
        <div class="form-foot">I brani FLAC, MP3, M4A e OGG della cartella (sottocartelle comprese) compaiono in "File importati" con titolo, artista e copertina presi dal file. Restano dove sono e Armonia ricontrolla la cartella a ogni avvio.</div>
        <div class="form-head"></div>
        <div class="form"><div class="frow"><span class="lbl">Radio automatica</span><button class="switch${S.settings.autoRadio ? ' on' : ''}" data-radio role="switch" aria-checked="${S.settings.autoRadio}" aria-label="Radio automatica"></button></div></div>
        <div class="form-foot">Quando la coda sta per finire aggiunge brani simili.</div>
        <div class="form"><div class="frow"><span class="lbl">Avviso al cambio brano</span><button class="switch${S.settings.trackToast !== false ? ' on' : ''}" data-ttoast role="switch" aria-checked="${S.settings.trackToast !== false}" aria-label="Avviso al cambio brano"></button></div></div>
        <div class="form-foot">Quando Armonia è in secondo piano o ridotta a icona, in basso a destra compare per qualche secondo il brano appena partito, con la copertina.</div>
        <div class="form-head">Spazio sul PC</div>
        <div class="form">
          <div class="frow"><span class="lbl">Brani scaricati</span><span class="val">${S.data.downloads.length} · ${fmtBytes(info.downloads || 0)}</span></div>
          <div class="frow"><span class="lbl">File importati</span><span class="val">${S.data.locals.length} · ${fmtBytes(info.locals || 0)}</span></div>
          <div class="frow btn danger" data-delall aria-disabled="${!S.data.downloads.length}">Elimina tutti i download</div>
        </div>
        <div class="form-head">Libreria</div>
        <div class="form">
          <div class="frow btn" data-export><span class="ic">${I('share')}</span>Esporta libreria (JSON)</div>
          <div class="frow btn" data-import><span class="ic">${I('importIc')}</span>Importa libreria (JSON)</div>
        </div>
        <div class="form-foot">Lo stesso file funziona nell'app per iPhone: esporta da una e importa nell'altra per avere gli stessi preferiti e le stesse playlist.</div>
        <div class="form-head"></div>
        <div class="form">
          <div class="frow"><span class="lbl">Versione</span><span class="val">${esc(ver)}</span></div>
          <div class="frow btn" data-check>Cerca aggiornamenti</div>
        </div>
        <div class="form-foot" data-upd>Gli aggiornamenti si scaricano da soli e si installano alla chiusura.</div>`;
      s.el.querySelectorAll('[data-seg]').forEach((box) => {
        box.onclick = (e) => {
          const b = e.target.closest('button');
          if (!b) return;
          S.setting(box.dataset.seg, b.dataset.v);
          if (box.dataset.seg === 'quality') A.toast('La nuova qualità vale dal prossimo brano');
          render();
        };
      });
      s.el.querySelector('.icons-grid').onclick = (e) => {
        const b = e.target.closest('[data-icon]');
        if (!b) return;
        S.setting('appIcon', b.dataset.icon);
        if (b.dataset.icon === 'classica') window.armonia.setIcon('icons/classica.png').catch(() => {}); else A.applyIcon(b.dataset.icon);
        render();
      };
      const xf = s.el.querySelector('[data-xf]');
      xf.oninput = () => { S.setting('crossfade', +xf.value); s.el.querySelector('[data-xfv]').textContent = +xf.value ? xf.value + ' s' : 'Spenta'; };
      s.el.querySelectorAll('[data-fpick]').forEach((b) => { b.onclick = async () => { if (await A.musicFolder.choose()) render(); }; });
      const fs = s.el.querySelector('[data-fscan]');
      if (fs) fs.onclick = () => A.musicFolder.scan(true);
      const fc = s.el.querySelector('[data-fclear]');
      if (fc) fc.onclick = async () => { if (await A.confirm('Scollegare la cartella musica?', 'I brani spariranno da "File importati", ma i file sul PC restano dove sono.', 'Scollega')) { await A.musicFolder.clear(); render(); } };
      s.el.querySelector('[data-ttoast]').onclick = () => { S.setting('trackToast', S.settings.trackToast === false); render(); };
      s.el.querySelector('[data-radio]').onclick = () => { S.setting('autoRadio', !S.settings.autoRadio); render(); };
      s.el.querySelector('[data-delall]').onclick = async () => {
        if (await A.confirm('Eliminare tutti i download?', 'I brani resteranno nella libreria e potrai ascoltarli in streaming.', 'Elimina')) { S.removeAllDownloads(); render(); }
      };
      s.el.querySelector('[data-export]').onclick = () => exportLibrary();
      s.el.querySelector('[data-import]').onclick = () => importLibrary();
      s.el.querySelector('[data-check]').onclick = () => {
        if (!window.armonia) return;
        s.el.querySelector('[data-upd]').textContent = 'Ricerca in corso…';
        window.armonia.checkUpdates();
      };
    };
    render();
  };
})();
