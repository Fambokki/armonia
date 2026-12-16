'use strict';
// Le schermate: Home, Cerca, pagine di artisti/album/playlist, libreria, coda e impostazioni.
(() => {
  const S = A.store;
  const P = A.player;
  const esc = A.esc;
  const I = A.icon;

  A.api = (method, ...args) => {
    if (!window.armonia) return Promise.reject(new Error('Motore non disponibile'));
    return window.armonia.yt(method, ...args);
  };

  // MARK: - Registro degli elementi mostrati (collega l'HTML ai dati)

  const REG = new Map();
  let regN = 0;
  const reg = (it) => { const k = 'k' + (++regN); REG.set(k, it); return k; };
  const item = (el) => el && REG.get(el.dataset.k);
  A.resetRegistry = () => { REG.clear(); };

  // MARK: - Indirizzi interni

  const titleHints = new Map();
  A.browseHash = (t) => {
    if (t.title) titleHints.set(t.browseId, t.title);
    return '#/browse/' + encodeURIComponent(t.browseId) + (t.params ? '/' + encodeURIComponent(t.params) : '');
  };
  const artistLink = (t) => (t.artistId
    ? `<a data-go="${A.browseHash({ browseId: t.artistId, title: t.artist })}">${esc(t.artist)}</a>`
    : esc(t.artist || ''));
  const albumLink = (t) => (t.albumId && t.album
    ? `<a data-go="${A.browseHash({ browseId: t.albumId, title: t.album })}">${esc(t.album)}</a>`
    : esc(t.album || ''));

  // Pagine già caricate: tornando indietro si riaprono subito.
  const pageCache = new Map();
  async function loadPage(target) {
    const key = target.browseId + '|' + (target.params || '');
    const hit = pageCache.get(key);
    if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.page;
    const page = await A.api('browse', target);
    pageCache.set(key, { page, at: Date.now() });
    if (pageCache.size > 40) pageCache.delete(pageCache.keys().next().value);
    return page;
  }

  const tracksOf = (page) => {
    const out = [], seen = new Set();
    for (const s of page.sections) for (const it of s.items) {
      if (it.type === 'track' && !seen.has(it.id)) { seen.add(it.id); out.push(it); }
    }
    return out;
  };

  /** Tutti i brani di una raccolta (album, playlist, artista), anche oltre i primi 100. */
  async function collectionTracks(c) {
    let page = await loadPage(c);
    if (page.kind === 'artist') {
      // "Tutti i brani" dell'artista: una playlist lunga, letta fino in fondo qui sotto.
      const songs = page.sections.find((s) => s.items.some((i) => i.type === 'track'));
      if (songs && songs.more) {
        try { const all = await loadPage(songs.more); if (tracksOf(all).length) page = all; } catch { /* si usano i brani principali */ }
      }
      if (page.kind === 'artist') return tracksOf(page);
    }
    let list = tracksOf(page);
    let cont = page.continuation;
    for (let i = 0; cont && i < 20; i++) {
      try {
        const r = await A.api('more', cont);
        const seen = new Set(list.map((t) => t.id));
        for (const s of r.sections) for (const it of s.items) if (it.type === 'track' && !seen.has(it.id)) { seen.add(it.id); list.push(it); }
        cont = r.continuation;
      } catch { break; }
    }
    if (page.thumbnail) list = list.map((t) => ({ ...t, thumbnail: t.thumbnail || page.thumbnail }));
    return list;
  }

  async function playCollection(c, shuffle = false) {
    try {
      const list = await collectionTracks(c);
      if (!list.length) { A.toast('Questa raccolta non contiene brani riproducibili', true); return; }
      const ctx = A.browseHash(c);
      if (shuffle) P.playShuffled(list, ctx); else P.play(list, 0, ctx);
    } catch (e) { A.toast(errText(e), true); }
  }

  const errText = A.errText;

  // MARK: - Menu dei brani e delle raccolte

  function playlistSubmenu(tracks) {
    return () => [
      { label: 'Nuova playlist', icon: 'plus', action: async () => {
        const name = await A.prompt('Nuova playlist', tracks.length === 1 ? tracks[0].title : 'La mia playlist', 'Crea');
        if (name) { S.createPlaylist(name, tracks); A.toast(`Creata ${name}`); }
      } },
      ...(S.data.playlists.length ? ['sep'] : []),
      ...S.data.playlists.map((p) => ({ label: p.name, action: () => S.addToPlaylist(p.id, tracks) })),
    ];
  }

  A.trackMenu = (t, x, y, extra = []) => {
    const items = [
      { label: 'Riproduci dopo', icon: 'insertNext', action: () => P.playNext(t) },
      { label: 'Aggiungi alla coda', icon: 'addQueue', action: () => P.addToQueue(t) },
      { label: 'Avvia radio del brano', icon: 'radio', action: () => P.startRadio(t) },
      'sep',
      { label: 'Aggiungi a playlist', icon: 'plus', submenu: playlistSubmenu([t]) },
      { label: S.isLiked(t.id) ? 'Rimuovi da Brani che ti piacciono' : 'Salva in Brani che ti piacciono', icon: S.isLiked(t.id) ? 'heartFill' : 'heart', action: () => S.toggleLike(t) },
    ];
    if (t.artistId || t.albumId) items.push('sep');
    if (t.artistId) items.push({ label: 'Vai all\'artista', icon: 'person', action: () => A.go(A.browseHash({ browseId: t.artistId, title: t.artist })) });
    if (t.albumId) items.push({ label: 'Vai all\'album', icon: 'album', action: () => A.go(A.browseHash({ browseId: t.albumId, title: t.album })) });
    if (extra.length) items.push('sep', ...extra);
    A.menu(items, x, y);
  };

  A.collectionMenu = (c, x, y) => {
    const items = [
      { label: 'Riproduci', icon: 'play', action: () => playCollection(c) },
      { label: 'Riproduci in ordine casuale', icon: 'shuffle', action: () => playCollection(c, true) },
      { label: 'Aggiungi alla coda', icon: 'addQueue', action: async () => {
        try { P.addAllToQueue(await collectionTracks(c), A.browseHash(c)); } catch (e) { A.toast(errText(e), true); }
      } },
    ];
    if (c.kind !== 'artist') {
      items.push('sep', { label: 'Salva come playlist', icon: 'plus', action: () => saveAsPlaylist(c) });
    }
    items.push('sep', { label: 'Apri', icon: 'forward', action: () => A.go(A.browseHash(c)) });
    A.menu(items, x, y);
  };

  async function saveAsPlaylist(c) {
    try {
      A.toast('Copia in corso…');
      const list = await collectionTracks(c);
      if (!list.length) { A.toast('Nessun brano da salvare', true); return; }
      const p = S.createPlaylist(c.title, list);
      A.toast(`Salvata nella libreria: ${p.name} (${list.length} brani)`);
    } catch (e) { A.toast(errText(e), true); }
  }

  // MARK: - Pezzi riutilizzabili

  const playIcon = (on) => I(on ? 'pause' : 'play');

  function cardHTML(it) {
    const k = reg(it);
    const kind = it.type === 'track' ? 'track' : it.kind;
    const sub = it.type === 'track' ? (it.artist || 'Brano') : (it.subtitle || '');
    return `<div class="card${kind === 'artist' ? ' artist' : ''}" data-k="${k}" ${it.type === 'track' ? `data-id="${esc(it.id)}"` : `data-ctx="${esc(A.browseHash(it))}"`}>
      <div class="card-art">${A.coverHTML(it.thumbnail, '', 320, kind)}${kind === 'artist' ? '' : `<button class="play-fab" title="Riproduci">${I('play')}</button>`}</div>
      <div class="t">${esc(it.title)}</div><div class="s">${esc(sub)}</div></div>`;
  }

  function pickHTML(t) {
    const k = reg(t);
    return `<div class="qitem pick" data-k="${k}" data-id="${esc(t.id)}">${A.coverHTML(t.thumbnail, '', 120)}
      <div style="min-width:0"><div class="n">${esc(t.title)}</div><div class="a">${esc(t.artist || '')}</div></div>
      <button class="x more" title="Altre opzioni">${I('more')}</button></div>`;
  }

  function sectionEl(s, opts = {}) {
    const allTracks = s.items.every((i) => i.type === 'track');
    const head = s.title ? `<div class="section-head"><h2${s.more ? ` class="link" data-go="${esc(A.browseHash(s.more))}"` : ''}>${esc(s.title)}</h2>${s.more ? `<a class="see-all" data-go="${esc(A.browseHash(s.more))}">Mostra tutto</a>` : ''}</div>` : '';
    const el = A.h(`<section class="section">${head}</section>`);
    if (allTracks && s.rows > 1) {
      el.appendChild(A.h(`<div class="picks">${s.items.map(pickHTML).join('')}</div>`));
    } else if (allTracks && !s.carousel) {
      el.appendChild(trackTable(s.items, { album: opts.album !== false, numbered: opts.numbered, context: opts.context, limit: opts.limit }));
    } else {
      el.appendChild(A.h(`<div class="${opts.grid ? 'grid' : 'row'}">${s.items.map(cardHTML).join('')}</div>`));
    }
    return el;
  }

  /**
   * Elenco brani in stile Spotify: numero, titolo con copertina, album, durata.
   * Doppio clic o pulsante play per ascoltare; clic destro per il menu.
   */
  function trackTable(tracks, opts = {}) {
    const { album = true, context = null, onRemove = null, cover = true, limit = 0, sort = null, onSort = null, onMove = null } = opts;
    // Intestazioni: con onSort un clic ordina per quella colonna (un secondo clic inverte).
    const th = (key, label, extra = '') => {
      if (!onSort) return `<span${extra}>${label}</span>`;
      const on = sort && sort.key === key;
      return `<span${extra}><button class="th-sort${on ? ' on' : ''}" data-sort="${key}" title="Ordina per ${key === 'duration' ? 'durata' : key === 'custom' ? 'ordine della playlist' : label.toLowerCase()}">${label}${on && key !== 'custom' ? `<i class="arrow${sort.asc ? '' : ' down'}">${I('chevron')}</i>` : ''}</button></span>`;
    };
    const wrap = A.h(`<div class="tracks${album ? '' : ' no-album'}${onMove ? ' reorder' : ''}">
      <div class="thead">${th('custom', '#', ' style="text-align:right"')}${th('title', 'Titolo')}${th('album', 'Album', ' class="c-album"')}${th('duration', I('clock'), ' style="display:flex;justify-content:flex-end;padding-right:38px"')}</div>
      <div class="tbody"></div></div>`);
    if (onSort) {
      wrap.querySelector('.thead').addEventListener('click', (e) => {
        const b = e.target.closest('[data-sort]');
        if (!b) return;
        const key = b.dataset.sort;
        onSort(key, sort && sort.key === key && key !== 'custom' ? !sort.asc : true);
      });
    }
    const body = wrap.querySelector('.tbody');
    let shown = 0;
    const rowHTML = (t, i) => `<div class="trow" data-i="${i}" data-id="${esc(t.id)}"${onMove ? ' draggable="true"' : ''}>
      <div class="c-num"><span class="idx">${i + 1}</span><span class="eq"><i></i><i></i><i></i></span><button title="Riproduci">${I('play')}</button></div>
      <div class="c-title">${cover ? A.coverHTML(t.thumbnail, '', 80) : ''}<div class="txt"><div class="n">${esc(t.title)}</div><div class="a">${artistLink(t)}</div></div></div>
      <div class="c-album">${albumLink(t)}</div>
      <div class="c-time"><button class="heart${S.isLiked(t.id) ? ' on' : ''}" title="Brani che ti piacciono">${I(S.isLiked(t.id) ? 'heartFill' : 'heart')}</button><span>${esc(t.duration || '')}</span><button class="more" title="Altre opzioni">${I('more')}</button></div>
    </div>`;
    const render = (n) => {
      const end = Math.min(tracks.length, n);
      if (end <= shown) return;
      body.insertAdjacentHTML('beforeend', tracks.slice(shown, end).map((t, j) => rowHTML(t, shown + j)).join(''));
      shown = end;
      markRows(body);
    };
    render(limit || 200);
    if (limit && tracks.length > limit) {
      const btn = A.h('<button class="see-all" style="margin:10px 16px">Mostra altro</button>');
      btn.onclick = () => { if (shown < tracks.length) { render(tracks.length); btn.textContent = 'Mostra meno'; } else { body.innerHTML = ''; shown = 0; render(limit); btn.textContent = 'Mostra altro'; } };
      wrap.appendChild(btn);
    } else if (tracks.length > 200) {
      // Gli elenchi lunghi si completano scorrendo, senza bloccare la finestra.
      const sentinel = A.h('<div style="height:1px"></div>');
      wrap.appendChild(sentinel);
      const io = new IntersectionObserver((es) => { if (es[0].isIntersecting) { render(shown + 200); if (shown >= tracks.length) io.disconnect(); } }, { rootMargin: '600px' });
      io.observe(sentinel);
    }
    wrap.append = (more) => { tracks.push(...more); render(tracks.length); };

    const rowOf = (e) => e.target.closest('.trow');
    const play = (i) => {
      const t = tracks[i];
      if (P.current && P.current.id === t.id && P.context === context) { P.toggle(); return; }
      P.play(tracks, i, context);
    };
    body.addEventListener('click', (e) => {
      const row = rowOf(e);
      if (!row || e.target.closest('a')) return;
      const i = +row.dataset.i;
      const t = tracks[i];
      if (e.target.closest('.c-num button')) return play(i);
      if (e.target.closest('.heart')) { S.toggleLike(t); return; }
      if (e.target.closest('.more')) { const r = e.target.closest('.more').getBoundingClientRect(); return openRowMenu(t, i, r.left - 200, r.bottom + 4); }
      body.querySelectorAll('.trow.sel').forEach((x) => x.classList.remove('sel'));
      row.classList.add('sel');
    });
    body.addEventListener('dblclick', (e) => { const row = rowOf(e); if (row && !e.target.closest('button,a')) play(+row.dataset.i); });
    body.addEventListener('contextmenu', (e) => {
      const row = rowOf(e);
      if (!row) return;
      e.preventDefault();
      body.querySelectorAll('.trow.sel').forEach((x) => x.classList.remove('sel'));
      row.classList.add('sel');
      openRowMenu(tracks[+row.dataset.i], +row.dataset.i, e.clientX, e.clientY);
    });
    function openRowMenu(t, i, x, y) {
      const extra = onRemove ? [{ label: 'Rimuovi da questa playlist', icon: 'trash', action: () => onRemove(i, t) }] : [];
      A.trackMenu(t, x, y, extra);
    }

    // Trascinamento delle righe per cambiare l'ordine della playlist.
    if (onMove) {
      let from = -1;
      const clear = () => body.querySelectorAll('.drop-before, .drop-after').forEach((r) => r.classList.remove('drop-before', 'drop-after'));
      body.addEventListener('dragstart', (e) => {
        const row = rowOf(e);
        if (!row) return;
        from = +row.dataset.i;
        row.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(from));
      });
      body.addEventListener('dragover', (e) => {
        const row = rowOf(e);
        if (from < 0 || !row) return;
        e.preventDefault();
        const r = row.getBoundingClientRect();
        const after = e.clientY > r.top + r.height / 2;
        clear();
        row.classList.add(after ? 'drop-after' : 'drop-before');
        // Scorre la pagina quando si trascina vicino ai bordi.
        const sc = wrap.closest('.scroller');
        if (sc) {
          const b = sc.getBoundingClientRect();
          if (e.clientY < b.top + 60) sc.scrollTop -= 14;
          else if (e.clientY > b.bottom - 60) sc.scrollTop += 14;
        }
      });
      body.addEventListener('drop', (e) => {
        const row = rowOf(e);
        if (from < 0 || !row) return;
        e.preventDefault();
        let to = +row.dataset.i + (row.classList.contains('drop-after') ? 1 : 0);
        if (to > from) to--;
        const f = from;
        from = -1;
        clear();
        if (to !== f) onMove(f, to);
      });
      body.addEventListener('dragend', () => {
        from = -1;
        clear();
        body.querySelectorAll('.dragging').forEach((r) => r.classList.remove('dragging'));
      });
    }
    return wrap;
  }
  A.trackTable = trackTable;

  // Clic e menu per schede, scorciatoie, scelte rapide (delegati sulla vista principale).
  A.bindItems = (root) => {
    root.addEventListener('click', (e) => {
      if (e.target.closest('a[data-go]')) return;
      const el = e.target.closest('.card, .quick-tile, .top-card, .pick');
      if (!el) return;
      const it = item(el);
      if (!it) { if (el.dataset.go) A.go(el.dataset.go); return; }
      const fab = e.target.closest('.play-fab');
      if (e.target.closest('.more')) { const r = e.target.closest('.more').getBoundingClientRect(); return it.type === 'track' ? A.trackMenu(it, r.left - 200, r.bottom + 4) : A.collectionMenu(it, r.left - 200, r.bottom + 4); }
      if (it.type === 'track') {
        if (P.current && P.current.id === it.id) { P.toggle(); return; }
        if (el.classList.contains('pick')) {
          const list = [...el.parentElement.querySelectorAll('.pick')].map(item);
          P.play(list, list.indexOf(it), 'picks');
        } else P.startRadio(it);
        return;
      }
      if (fab) {
        const ctx = A.browseHash(it);
        if (P.context === ctx && P.current) P.toggle(); else playCollection(it);
        return;
      }
      A.go(A.browseHash(it));
    });
    root.addEventListener('contextmenu', (e) => {
      const el = e.target.closest('.card, .quick-tile, .top-card, .pick');
      const it = item(el);
      if (!it) return;
      e.preventDefault();
      if (it.type === 'track') A.trackMenu(it, e.clientX, e.clientY); else A.collectionMenu(it, e.clientX, e.clientY);
    });
  };

  /** Segna ovunque il brano in riproduzione (righe, schede, coda, pulsanti play delle pagine). */
  // Segna il brano in riproduzione tra righe appena create.
  const markRows = (root) => {
    const cur = P.current;
    if (!cur) return;
    root.querySelectorAll(`[data-id="${CSS.escape(cur.id)}"]`).forEach((el) => {
      el.classList.add('current');
      el.classList.toggle('playing', P.playing);
      const b = el.querySelector('.c-num button');
      if (b && P.playing) { b.dataset.icon = 'pause'; b.innerHTML = I('pause'); }
    });
  };
  A.markRows = markRows;

  // Aggiorna solo gli elementi del brano precedente e di quello attuale, non tutte le righe della pagina.
  let markedId = null;
  A.refreshPlaying = () => {
    const cur = P.current;
    const id = cur ? cur.id : null;
    const ids = new Set([markedId, id].filter(Boolean));
    markedId = id;
    const sel = [...ids].map((x) => `[data-id="${CSS.escape(x)}"]`).join(',');
    if (sel) document.querySelectorAll(sel).forEach((el) => {
      const on = el.dataset.id === id;
      el.classList.toggle('current', on);
      el.classList.toggle('playing', on && P.playing);
      if (el.classList.contains('trow')) {
        const b = el.querySelector('.c-num button');
        const want = on && P.playing ? 'pause' : 'play';
        if (b && b.dataset.icon !== want) { b.dataset.icon = want; b.innerHTML = I(want); }
      }
      const fab = el.querySelector(':scope > .card-art > .play-fab');
      if (fab) fab.innerHTML = playIcon(on && P.playing);
    });
    document.querySelectorAll('[data-ctx]').forEach((el) => {
      const on = !!cur && P.context === el.dataset.ctx;
      el.classList.toggle('current', on);
      el.querySelectorAll(':scope .play-fab').forEach((f) => { f.innerHTML = playIcon(on && P.playing); });
    });
  };

  function setTint(view, url) {
    view.style.removeProperty('--tint');
    A.dominant(url).then((c) => { if (c) view.style.setProperty('--tint', c); });
  }

  const loadingHTML = '<div class="loading"><div class="spinner"></div></div>';
  function errorView(view, e, retry) {
    view.innerHTML = '';
    const el = A.h(`<div class="empty"><h2>Non è stato possibile caricare la pagina</h2><div>${esc(errText(e))}</div><button class="btn-white">Riprova</button></div>`);
    el.querySelector('button').onclick = retry;
    view.appendChild(el);
  }

  // Caricamento a scorrimento delle sezioni successive.
  function infinite(view, cont, onPage) {
    if (!cont) return;
    const sentinel = A.h(`<div class="pad" style="height:80px">${''}</div>`);
    view.appendChild(sentinel);
    let busy = false;
    const io = new IntersectionObserver(async (es) => {
      if (!es[0].isIntersecting || busy || !cont) return;
      busy = true;
      sentinel.innerHTML = loadingHTML;
      try {
        const r = await A.api('more', cont);
        cont = r.continuation;
        onPage(r, sentinel);
      } catch { cont = null; }
      sentinel.innerHTML = '';
      busy = false;
      if (!cont) { io.disconnect(); sentinel.remove(); }
    }, { rootMargin: '800px' });
    io.observe(sentinel);
    view._cleanup = () => io.disconnect();
  }

  // MARK: - Home

  let homeChip = null;
  const greeting = () => {
    const h = new Date().getHours();
    return h < 5 ? 'Buonanotte' : h < 13 ? 'Buongiorno' : h < 18 ? 'Buon pomeriggio' : 'Buonasera';
  };

  function quickTiles(feed) {
    const tiles = [];
    tiles.push(`<div class="quick-tile" data-go="#/liked" data-ctx="#/liked"><div class="cover liked-tile">${I('heartFill')}</div><div class="name">Brani che ti piacciono</div><button class="play-fab" data-local="liked" title="Riproduci">${I('play')}</button></div>`);
    if (S.data.recents.length) tiles.push(`<div class="quick-tile" data-go="#/recents" data-ctx="#/recents"><div class="cover recent-tile">${I('clock')}</div><div class="name">Ascoltati di recente</div><button class="play-fab" data-local="recents" title="Riproduci">${I('play')}</button></div>`);
    for (const p of S.data.playlists.slice(0, 4)) {
      const th = p.tracks[0] && p.tracks[0].thumbnail;
      tiles.push(`<div class="quick-tile" data-go="#/playlist/${esc(p.id)}" data-ctx="#/playlist/${esc(p.id)}">${A.coverHTML(th, '', 128)}<div class="name">${esc(p.name)}</div><button class="play-fab" data-local="${esc(p.id)}" title="Riproduci">${I('play')}</button></div>`);
    }
    // Il resto dalle proposte di YouTube Music (album e playlist).
    const extra = [];
    for (const s of feed.sections) for (const it of s.items) if (it.type === 'collection' && it.kind !== 'artist' && extra.length < 8) extra.push(it);
    for (const it of extra) {
      if (tiles.length >= 8) break;
      tiles.push(`<div class="quick-tile" data-k="${reg(it)}" data-ctx="${esc(A.browseHash(it))}">${A.coverHTML(it.thumbnail, '', 128)}<div class="name">${esc(it.title)}</div><button class="play-fab" title="Riproduci">${I('play')}</button></div>`);
    }
    return `<div class="quick">${tiles.join('')}</div>`;
  }

  A.localTracks = (key) => (key === 'liked' ? S.data.liked : key === 'recents' ? S.data.recents : ((S.playlist(key) || {}).tracks || []));
  const localHash = (key) => (key === 'liked' ? '#/liked' : key === 'recents' ? '#/recents' : '#/playlist/' + key);
  A.playLocal = (key, shuffle = false) => {
    const list = A.localTracks(key);
    if (!list.length) { A.toast('Non ci sono ancora brani qui'); return; }
    const ctx = localHash(key);
    if (P.context === ctx && P.current && !shuffle) { P.toggle(); return; }
    if (shuffle) P.playShuffled(list, ctx); else P.play(list, 0, ctx);
  };

  let homeCache = null;
  A.views = {};
  A.views.home = async (view) => {
    view.innerHTML = `<div class="backdrop"></div><div class="pad"><div class="home-chips"></div>${loadingHTML}</div>`;
    view.style.setProperty('--tint', '74, 38, 110');
    const pad = view.querySelector('.pad');
    let feed;
    try {
      const key = homeChip || '';
      if (homeCache && homeCache.key === key && Date.now() - homeCache.at < 15 * 60 * 1000) feed = homeCache.feed;
      else { feed = await A.api('home', homeChip); homeCache = { key, feed, at: Date.now() }; }
    } catch (e) { return errorView(view, e, () => A.views.home(view)); }
    if (!view.isConnected) return;

    pad.innerHTML = '';
    const chips = [{ title: 'Tutto', params: null }, ...feed.chips.filter((c) => c.params)].slice(0, 14);
    const chipBar = A.h(`<div class="home-chips">${chips.map((c, i) => `<button class="chip${(c.params || null) === homeChip ? ' on' : ''}" data-i="${i}">${esc(c.title)}</button>`).join('')}</div>`);
    chipBar.addEventListener('click', (e) => {
      const b = e.target.closest('.chip');
      if (!b) return;
      homeChip = chips[+b.dataset.i].params;
      A.views.home(view);
    });
    pad.appendChild(chipBar);
    if (!homeChip) {
      pad.appendChild(A.h(`<h1 class="greeting">${greeting()}</h1>`));
      pad.appendChild(A.h(quickTiles(feed)));
      if (S.data.recents.length >= 4) {
        pad.appendChild(sectionEl({ title: 'Ascoltati di recente', items: S.data.recents.slice(0, 12), more: null, carousel: true, rows: 1 }));
        pad.querySelector('.section:last-child .section-head h2').dataset.go = '#/recents';
        pad.querySelector('.section:last-child .section-head h2').classList.add('link');
      }
    } else {
      pad.appendChild(A.h('<div style="height:18px"></div>'));
    }
    for (const s of feed.sections) pad.appendChild(sectionEl(s));
    A.refreshPlaying();
    infinite(view, feed.continuation, (r) => {
      for (const s of r.sections) pad.appendChild(sectionEl(s));
      A.refreshPlaying();
    });
    pad.addEventListener('click', (e) => {
      const b = e.target.closest('.play-fab[data-local]');
      if (b) { e.stopPropagation(); A.playLocal(b.dataset.local); }
    }, true);
  };

  // MARK: - Cerca

  A.views.search = async (view, query, mode = 'all') => {
    view.style.setProperty('--tint', '40, 40, 48');
    view.innerHTML = '<div class="pad" style="padding-top:18px"></div>';
    const pad = view.querySelector('.pad');
    if (!query) {
      const recent = S.data.searches;
      pad.innerHTML = recent.length
        ? `<div class="section"><div class="section-head"><h2>Ricerche recenti</h2></div><div class="chips" style="padding:0">${recent.map((q) => `<button class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div></div>`
        : '<div class="empty"><h2>Cosa vuoi ascoltare?</h2><div>Cerca brani, artisti, album, playlist e podcast.</div></div>';
      pad.addEventListener('click', (e) => { const b = e.target.closest('[data-q]'); if (b) A.search(b.dataset.q); });
      return;
    }
    const enc = encodeURIComponent(query);
    pad.innerHTML = `<div class="home-chips" style="padding-top:0;margin-bottom:18px">
      <button class="chip${mode === 'all' ? ' on' : ''}" data-go="#/search/${enc}">Tutto</button>
      <button class="chip${mode === 'songs' ? ' on' : ''}" data-go="#/search/${enc}/songs">Brani</button></div>${loadingHTML}`;
    S.addSearch(query);
    try {
      if (mode === 'songs') {
        const list = await A.api('searchSongs', query);
        if (!view.isConnected) return;
        pad.querySelector('.loading').remove();
        if (!list.length) { pad.appendChild(A.h(`<div class="empty"><h2>Nessun brano trovato per “${esc(query)}”</h2><div>Controlla l'ortografia o prova con altre parole.</div></div>`)); return; }
        pad.appendChild(trackTable(list, { context: 'search:' + query }));
        return;
      }
      const secs = await A.api('searchAll', query);
      if (!view.isConnected) return;
      pad.querySelector('.loading').remove();
      if (!secs.length) { pad.appendChild(A.h(`<div class="empty"><h2>Nessun risultato per “${esc(query)}”</h2><div>Controlla l'ortografia o prova con altre parole.</div></div>`)); return; }

      const top = secs.find((s) => s.top);
      const songs = secs.find((s) => !s.top && s.items.length && s.items.every((i) => i.type === 'track'));
      if (top || songs) {
        const split = A.h('<div class="top-split"></div>');
        const best = top ? top.items[0] : songs.items[0];
        const tag = best.type === 'track' ? 'Brano' : ({ artist: 'Artista', album: 'Album', playlist: 'Playlist' }[best.kind] || 'Risultato');
        let sub = best.type === 'track' ? best.artist : best.subtitle;
        sub = (sub || '').split(' • ').filter((w) => w !== tag && !['Artist', 'Song', 'Brano'].includes(w)).join(' • ');
        split.appendChild(A.h(`<div><div class="section-head"><h2>Risultato principale</h2></div>
          <div class="top-card" data-k="${reg(best)}" ${best.type === 'track' ? `data-id="${esc(best.id)}"` : `data-ctx="${esc(A.browseHash(best))}"`}>
            ${A.coverHTML(best.thumbnail, '', 240, best.type === 'track' ? 'track' : best.kind)}
            <div class="t">${esc(best.title)}</div><div class="s"><span class="tag">${tag}</span>${sub ? ' · ' + esc(sub) : ''}</div>
            <button class="play-fab" title="Riproduci">${I('play')}</button></div></div>`));
        if (songs) {
          const col = A.h(`<div><div class="section-head"><h2 class="link" data-go="#/search/${enc}/songs">Brani</h2><a class="see-all" data-go="#/search/${enc}/songs">Mostra tutto</a></div></div>`);
          const t = trackTable(songs.items.slice(0, 4), { album: false, context: 'search:' + query });
          t.querySelector('.thead').remove();
          col.appendChild(t);
          split.appendChild(col);
        }
        pad.appendChild(split);
        // Se il risultato principale è un artista: subito sotto i suoi brani e tutta la discografia.
        if (best.type === 'collection' && best.kind === 'artist') {
          const holder = A.h('<div class="artist-inline"></div>');
          pad.appendChild(holder);
          loadPage(best).then((page) => {
            if (!holder.isConnected) return;
            artistBody(holder, page, best, A.browseHash(best), { onlyMusic: true, prefix: ' di ' + page.title });
          }).catch(() => holder.remove());
        }
      }
      for (const s of secs) {
        if (s === top || s === songs) continue;
        const items = top ? s.items.filter((i) => i !== top.items[0]) : s.items;
        if (!items.length) continue;
        const asCards = s.items.some((i) => i.type === 'collection');
        pad.appendChild(sectionEl({ ...s, items, carousel: asCards }, { context: 'search:' + query }));
      }
      // Gli altri elementi del risultato principale (es. brani dell'artista) come sezione.
      if (top && top.items.length > 1) {
        const rest = top.items.slice(1);
        pad.insertBefore(sectionEl({ title: 'In evidenza', items: rest, more: null, carousel: rest.some((i) => i.type === 'collection'), rows: 1 }), pad.children[2] || null);
      }
      A.refreshPlaying();
    } catch (e) { errorView(view, e, () => A.views.search(view, query, mode)); }
  };

  // MARK: - Pagina di artista, album, playlist, podcast

  A.views.browse = async (view, browseId, params) => {
    const target = { browseId, params: params || null, title: titleHints.get(browseId) || '' };
    const ctx = A.browseHash(target);
    view.innerHTML = `<div class="backdrop"></div>${loadingHTML}`;
    let page;
    try { page = await loadPage(target); } catch (e) { return errorView(view, e, () => A.views.browse(view, browseId, params)); }
    if (!view.isConnected) return;
    view.innerHTML = '<div class="backdrop"></div>';
    const tracks = tracksOf(page);
    const cover = page.thumbnail || (tracks[0] && tracks[0].thumbnail);
    setTint(view, cover);
    const isArtist = page.kind === 'artist';
    const hasHeader = !!(page.subtitle || page.thumbnail);

    // Intestazione
    if (isArtist && page.thumbnail) {
      view.appendChild(A.h(`<div class="hero-banner"><img alt="" src="${esc(A.art(page.thumbnail, 1200).replace(/=w1200-h1200[^&?#]*/, '=w1600-h900-p-l90-rj'))}"><div class="info">
        <div class="kind" style="font-weight:600;margin-bottom:6px">Artista</div><h1>${esc(page.title)}</h1>
        ${page.subtitle ? `<div class="sub" style="margin-top:12px;color:rgba(255,255,255,.85)">${esc(page.subtitle)}</div>` : ''}</div></div>`));
    } else if (hasHeader) {
      const words = page.subtitle.split(' • ');
      const kindLabel = isArtist ? 'Artista' : (words[0] && words[0].length < 20 && words.length > 1 ? words[0] : ({ album: 'Album', playlist: 'Playlist' }[page.kind] || ''));
      const rest = words[0] === kindLabel ? words.slice(1) : words;
      const sub = [rest.map((w, i) => (i === 0 ? `<b>${esc(w)}</b>` : esc(w))).join(' • '), esc(page.second)].filter(Boolean).join(' • ');
      view.appendChild(A.h(`<div class="hero${isArtist ? ' artist' : ''}">${A.coverHTML(cover, '', 480, isArtist ? 'artist' : '')}<div class="info">
        <div class="kind">${esc(kindLabel)}</div><h1 class="${page.title.length > 28 ? 'long' : ''}">${esc(page.title)}</h1>
        <div class="sub">${sub}</div>${page.description ? `<div class="desc">${esc(page.description)}</div>` : ''}</div></div>`));
    } else {
      view.appendChild(A.h(`<div class="pad"><h1 class="greeting" style="padding-top:28px">${esc(page.title || 'Raccolta')}</h1></div>`));
    }

    // Azioni
    if (tracks.length || isArtist) {
      const acts = A.h(`<div class="actions" data-ctx="${esc(ctx)}"><button class="play-fab big" title="Riproduci">${I('play')}</button>
        <button class="act" data-a="shuffle" title="Riproduci in ordine casuale">${I('shuffle')}</button>
        ${isArtist ? '' : `<button class="act" data-a="save" title="Salva come playlist nella tua libreria">${I('plus')}</button>`}
        <button class="act" data-a="more" title="Altre opzioni">${I('more')}</button></div>`);
      const c = { type: 'collection', browseId, params: params || null, title: page.title, subtitle: page.subtitle, thumbnail: cover, kind: page.kind };
      acts.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.classList.contains('play-fab')) { if (P.context === ctx && P.current) P.toggle(); else playCollection(c); }
        else if (b.dataset.a === 'shuffle') playCollection(c, true);
        else if (b.dataset.a === 'save') saveAsPlaylist(c);
        else if (b.dataset.a === 'more') { const r = b.getBoundingClientRect(); A.collectionMenu(c, r.left, r.bottom + 6); }
      });
      view.appendChild(acts);
    }

    // Contenuti
    const pad = A.h('<div class="pad"></div>');
    view.appendChild(pad);
    let mainTable = null;
    if (isArtist) artistBody(pad, page, target, ctx);
    for (const s of isArtist ? [] : page.sections) {
      const allTracks = s.items.every((i) => i.type === 'track');
      if (allTracks && !s.carousel && s.rows <= 1) {
        if (isArtist) {
          pad.appendChild(sectionEl({ ...s, title: s.title || 'Brani popolari' }, { album: true, context: ctx, limit: 5 }));
        } else if (!mainTable) {
          mainTable = trackTable(s.items.slice(), { album: page.kind !== 'album', cover: page.kind !== 'album', context: ctx });
          if (s.title && page.kind === 'other') pad.appendChild(A.h(`<div class="section-head"><h2>${esc(s.title)}</h2></div>`));
          pad.appendChild(mainTable);
        } else {
          pad.appendChild(sectionEl(s, { context: ctx }));
        }
      } else {
        pad.appendChild(sectionEl(s, { grid: !hasHeader && page.sections.length === 1 }));
      }
    }
    if (!page.sections.length) pad.appendChild(A.h('<div class="empty"><h2>Qui non c\'è niente da ascoltare</h2><div>Questa pagina di YouTube Music è vuota.</div></div>'));
    if (page.kind === 'album' && page.second) pad.appendChild(A.h(`<div style="color:var(--muted);font-size:13px;margin-top:20px">${esc(page.second)}</div>`));
    A.refreshPlaying();

    infinite(view, page.continuation, (r) => {
      for (const s of r.sections) {
        const list = s.items.filter((i) => i.type === 'track');
        if (mainTable && list.length === s.items.length) mainTable.append(list);
        else pad.appendChild(sectionEl(s, { grid: !hasHeader }));
      }
    });
  };

  // MARK: - Artisti: tutti i brani e tutta la discografia

  /** Tutti gli elementi dietro un "Mostra tutto" (con le pagine successive), senza doppioni. */
  async function fullItems(target) {
    const page = await loadPage(target);
    const items = page.sections.flatMap((x) => x.items);
    let cont = page.continuation;
    for (let i = 0; cont && i < 6; i++) {
      try {
        const r = await A.api('more', cont);
        items.push(...r.sections.flatMap((x) => x.items));
        cont = r.continuation;
      } catch { break; }
    }
    const seen = new Set();
    return items.filter((it) => {
      const k = it.type === 'track' ? it.id : it.browseId;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  /** Sostituisce il carosello con l'elenco completo (es. tutti gli album), senza dover premere "Mostra tutto". */
  function expandSection(el, s) {
    fullItems(s.more).then((items) => {
      if (!el.isConnected || items.length <= s.items.length) return;
      const row = el.querySelector('.row, .grid');
      if (!row) return;
      row.className = 'grid';
      row.innerHTML = items.map(cardHTML).join('');
      const all = el.querySelector('.see-all');
      if (all) all.remove();
      const h2 = el.querySelector('.section-head h2');
      if (h2) h2.insertAdjacentHTML('beforeend', ` <span class="count">${items.length}</span>`);
      A.refreshPlaying();
    }).catch(() => { /* resta il carosello con "Mostra tutto" */ });
  }

  /**
   * Corpo della pagina di un artista: brani popolari con "Tutti i brani" e discografia completa.
   * Con onlyMusic (nella ricerca) mostra solo brani, album e singoli; prefix aggiunge "di <artista>" ai titoli.
   */
  function artistBody(pad, page, target, ctx, { onlyMusic = false, prefix = '' } = {}) {
    const artist = { type: 'collection', browseId: target.browseId, params: target.params || null, title: page.title, thumbnail: page.thumbnail, kind: 'artist' };
    for (const s of page.sections) {
      if (!s.items.length) continue;
      const allTracks = s.items.every((i) => i.type === 'track');
      if (allTracks && !s.carousel && s.rows <= 1) {
        const title = (s.title || 'Brani popolari') + prefix;
        const el = sectionEl({ ...s, title, more: null }, { album: true, context: ctx, limit: 5 });
        const head = el.querySelector('.section-head');
        const btn = A.h('<a class="see-all">Tutti i brani</a>');
        head.appendChild(btn);
        btn.onclick = async () => {
          btn.textContent = 'Caricamento…';
          try {
            const all = await collectionTracks(artist);
            if (!el.isConnected) return;
            el.querySelector('.tracks').replaceWith(trackTable(all, { album: true, context: ctx }));
            head.querySelector('h2').innerHTML = `${esc((s.title || 'Brani') + prefix)} <span class="count">${all.length}</span>`;
            btn.remove();
          } catch (e) { btn.textContent = 'Tutti i brani'; A.toast(errText(e), true); }
        };
        pad.appendChild(el);
        continue;
      }
      const discography = s.items.some((i) => i.type === 'collection' && i.kind === 'album');
      if (onlyMusic && !discography) continue;
      const el = sectionEl({ ...s, title: s.title ? s.title + prefix : '' });
      pad.appendChild(el);
      if (discography && s.more) expandSection(el, s);
    }
    A.refreshPlaying();
  }

  // MARK: - Libreria locale

  function localPage(view, key) {
    const isLiked = key === 'liked', isRecents = key === 'recents';
    const p = !isLiked && !isRecents ? S.playlist(key) : null;
    if (!isLiked && !isRecents && !p) { view.innerHTML = '<div class="empty"><h2>Playlist non trovata</h2><div>Potrebbe essere stata eliminata.</div></div>'; return; }
    const tracks = A.localTracks(key);
    const ctx = localHash(key);
    const sort = getSort(key, !!p);
    const sorted = sortTracks(tracks, sort, !!p);
    const title = isLiked ? 'Brani che ti piacciono' : isRecents ? 'Ascoltati di recente' : p.name;
    const coverEl = isLiked ? `<div class="cover liked-tile">${I('heartFill')}</div>`
      : isRecents ? `<div class="cover recent-tile">${I('clock')}</div>`
      : A.coverHTML(tracks[0] && tracks[0].thumbnail, '', 480);
    const total = tracks.reduce((a, t) => a + A.parseDur(t.duration), 0);
    const mins = Math.round(total / 60);
    const len = total ? ` • ${mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`}` : '';
    view.innerHTML = '<div class="backdrop"></div>';
    view.style.setProperty('--tint', isLiked ? '120, 40, 110' : isRecents ? '45, 70, 110' : '60, 60, 70');
    if (p && tracks[0]) setTint(view, tracks[0].thumbnail);
    view.appendChild(A.h(`<div class="hero">${coverEl}<div class="info"><div class="kind">Playlist</div>
      <h1 class="${title.length > 28 ? 'long' : ''}${p ? ' editable' : ''}" ${p ? 'title="Clic per rinominare"' : ''}>${esc(title)}</h1>
      <div class="sub"><b>Tu</b> • ${tracks.length} ${tracks.length === 1 ? 'brano' : 'brani'}${len}</div></div></div>`));
    const h1 = view.querySelector('.hero h1');
    if (p) h1.onclick = () => rename(p);

    const acts = A.h(`<div class="actions" data-ctx="${esc(ctx)}">${tracks.length ? `<button class="play-fab big" title="Riproduci">${I('play')}</button><button class="act" data-a="shuffle" title="Riproduci in ordine casuale">${I('shuffle')}</button>` : ''}
      ${p || isRecents ? `<button class="act" data-a="more" title="Altre opzioni">${I('more')}</button>` : ''}
      ${tracks.length > 1 ? `<button class="sort-btn" data-a="sort" title="Ordina i brani">${esc(sortLabel(sort, key))}${I('sort')}</button>` : ''}</div>`);
    acts.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.classList.contains('play-fab')) A.playLocal(key);
      else if (b.dataset.a === 'shuffle') A.playLocal(key, true);
      else if (b.dataset.a === 'sort') {
        const r = b.getBoundingClientRect();
        const opts = (p ? SORTS : SORTS.filter((x) => x[0] !== 'custom')).map(([k, label]) => ({
          label, checked: sort.key === k, action: () => setSort(key, { key: k, asc: true }),
        }));
        if (SORTS_REVERSIBLE.has(sort.key)) {
          opts.push('sep', { label: sort.asc ? 'Ordine inverso (Z → A)' : 'Ordine normale (A → Z)', icon: 'sort', action: () => setSort(key, { key: sort.key, asc: !sort.asc }) });
        }
        if (p && sort.key !== 'custom') {
          opts.push('sep', { label: 'Salva come ordine della playlist', icon: 'check', action: () => {
            S.setPlaylistOrder(p.id, sorted);
            setSort(key, { key: 'custom', asc: true });
            A.toast('Nuovo ordine salvato');
          } });
        }
        A.menu(opts, r.right - 240, r.bottom + 6);
      }
      else if (b.dataset.a === 'more') {
        const r = b.getBoundingClientRect();
        const items = isRecents
          ? [{ label: 'Cancella la cronologia', icon: 'trash', action: () => { S.clearRecents(); A.route(); } }]
          : [{ label: 'Rinomina', icon: 'edit', action: () => rename(p) },
             { label: 'Aggiungi alla coda', icon: 'addQueue', action: () => P.addAllToQueue(tracks, ctx) },
             'sep',
             { label: 'Elimina playlist', icon: 'trash', action: () => confirmDelete(p) }];
        A.menu(items, r.left, r.bottom + 6);
      }
    });
    view.appendChild(acts);
    const pad = A.h('<div class="pad"></div>');
    view.appendChild(pad);
    if (!tracks.length) {
      const msg = isLiked ? ['I brani che ti piacciono compariranno qui', 'Salvali toccando il cuore accanto a un brano.']
        : isRecents ? ['Non hai ancora ascoltato niente', 'I brani che ascolti compariranno qui.']
        : ['Questa playlist è vuota', 'Cerca dei brani e aggiungili con il clic destro → Aggiungi a playlist.'];
      const empty = A.h(`<div class="empty" style="padding-top:30px"><h2>${msg[0]}</h2><div>${msg[1]}</div><div style="display:flex;gap:12px;justify-content:center"><button class="btn-white" data-go="#/search">Cerca brani</button>${isRecents ? '' : '<button class="btn-outline" data-import style="height:48px;margin-top:18px">Importa da Spotify</button>'}</div></div>`);
      const imp = empty.querySelector('[data-import]');
      if (imp) imp.onclick = () => A.openSpotifyImport();
      pad.appendChild(empty);
      return;
    }
    pad.appendChild(trackTable(sorted, {
      context: ctx,
      sort,
      onSort: (k, asc) => setSort(key, { key: !p && k === 'custom' ? 'recent' : k, asc }),
      onMove: p && sort.key === 'custom' ? (from, to) => { S.moveInPlaylist(p.id, from, to); A.route(); } : null,
      onRemove: p ? (_i, t) => { S.removeFromPlaylist(p.id, p.tracks.findIndex((x) => x.id === t.id)); A.route(); } : null,
    }));
    if (p && sort.key === 'custom' && tracks.length > 1) {
      pad.appendChild(A.h('<div class="hint">Trascina i brani per cambiare l\'ordine della playlist.</div>'));
    }
    A.refreshPlaying();
  }

  // MARK: - Ordinamento dei brani (playlist, preferiti, cronologia)

  const SORTS = [['custom', 'Personalizzato'], ['recent', 'Aggiunti di recente'], ['title', 'Titolo'], ['artist', 'Artista'], ['album', 'Album'], ['duration', 'Durata']];
  const SORTS_REVERSIBLE = new Set(['title', 'artist', 'album', 'duration']);
  const sortKeyOf = (key) => 'armonia.sort.' + key;

  function getSort(key, isPlaylist) {
    try {
      const s = JSON.parse(localStorage.getItem(sortKeyOf(key)));
      if (s && SORTS.some(([k]) => k === s.key) && (isPlaylist || s.key !== 'custom')) return s;
    } catch { /* ordinamento predefinito */ }
    return { key: isPlaylist ? 'custom' : 'recent', asc: true };
  }
  function setSort(key, s) {
    try { localStorage.setItem(sortKeyOf(key), JSON.stringify(s)); } catch { /* si ignora */ }
    A.route();
  }
  const sortLabel = (s, key) => {
    const name = (SORTS.find(([k]) => k === s.key) || [])[1] || 'Ordina';
    return SORTS_REVERSIBLE.has(s.key) && !s.asc ? name + ' ↓' : name;
  };

  const coll = new Intl.Collator('it', { sensitivity: 'base', numeric: true });
  function sortTracks(tracks, s, isPlaylist) {
    const list = tracks.slice();
    // Nelle playlist i brani nuovi sono in fondo; nei preferiti e nella cronologia in cima.
    if (s.key === 'custom') return list;
    if (s.key === 'recent') return isPlaylist ? list.reverse() : list;
    const by = {
      title: (a, b) => coll.compare(a.title || '', b.title || ''),
      artist: (a, b) => coll.compare(a.artist || '', b.artist || '') || coll.compare(a.title || '', b.title || ''),
      album: (a, b) => (!a.album - !b.album) || coll.compare(a.album || '', b.album || '') || coll.compare(a.title || '', b.title || ''),
      duration: (a, b) => A.parseDur(a.duration) - A.parseDur(b.duration),
    }[s.key];
    list.sort(by);
    return s.asc ? list : list.reverse();
  }

  async function rename(p) {
    const name = await A.prompt('Rinomina playlist', p.name, 'Salva');
    if (name) { S.renamePlaylist(p.id, name); A.route(); }
  }
  function confirmDelete(p) {
    A.modal(`<h2>Eliminare “${esc(p.name)}”?</h2><div style="color:var(--muted)">La playlist sarà eliminata da questo PC. I brani restano disponibili su YouTube Music.</div>
      <div class="row-btns" style="margin-top:22px"><button class="btn-text" data-x>Annulla</button><button class="btn-white" data-ok>Elimina</button></div>`, (m, close) => {
      m.querySelector('[data-x]').onclick = close;
      m.querySelector('[data-ok]').onclick = () => { close(); S.deletePlaylist(p.id); A.toast('Playlist eliminata'); A.go('#/home'); };
    });
  }
  A.renamePlaylistAsk = rename;
  A.deletePlaylistAsk = confirmDelete;
  A.newPlaylist = async () => {
    const name = await A.prompt('Nuova playlist', `La mia playlist n. ${S.data.playlists.length + 1}`, 'Crea');
    if (name) { const p = S.createPlaylist(name); A.go('#/playlist/' + p.id); }
  };

  A.views.liked = (view) => localPage(view, 'liked');
  A.views.recents = (view) => localPage(view, 'recents');
  A.views.playlist = (view, id) => localPage(view, id);

  // MARK: - Pannello destro: in riproduzione e coda

  let qpTab = 'queue';
  A.renderQueuePanel = (el, tab) => {
    if (tab) qpTab = tab;
    const t = P.current;
    el.innerHTML = `<div class="qp-head"><div class="qp-tabs">
        <button class="chip${qpTab === 'now' ? ' on' : ''}" data-tab="now">In riproduzione</button>
        <button class="chip${qpTab === 'queue' ? ' on' : ''}" data-tab="queue">Coda</button></div>
      <button class="icon-btn" data-close title="Chiudi">${I('close')}</button></div><div class="qp-body"></div>`;
    const body = el.querySelector('.qp-body');
    if (!t) {
      body.innerHTML = '<div class="empty" style="padding:40px 12px"><h2 style="font-size:18px">Niente in riproduzione</h2><div>Scegli un brano e la coda comparirà qui.</div></div>';
    } else if (qpTab === 'now') {
      body.innerHTML = `${t.thumbnail ? `<img class="np-art cover" alt="" src="${esc(A.art(t.thumbnail, 640))}">` : `<div class="np-art cover ph-tile">${I('note')}</div>`}
        <div class="np-title">${esc(t.title)}</div><div class="np-artist">${artistLink(t)}</div>
        ${t.album ? `<div class="np-card"><h3>Dall'album</h3><div class="np-artist" style="margin:0">${albumLink(t)}</div></div>` : ''}
        <div class="np-card"><h3>Prossimo in coda</h3>${P.queue[P.index + 1] ? qitem(P.queue[P.index + 1], P.index + 1) : '<div style="color:var(--muted)">Nessun altro brano in coda</div>'}</div>
        <div class="np-card"><h3>Qualità audio</h3><div style="color:var(--muted)">${esc(P.label || 'In caricamento…')}</div></div>`;
    } else {
      const up = P.queue.slice(P.index + 1, P.index + 101);
      body.innerHTML = `<div class="qlabel">In riproduzione</div>${qitem(t, P.index)}
        ${up.length ? `<div class="qlabel" style="display:flex;justify-content:space-between;align-items:center">Successivi<button class="see-all" data-clear>Svuota coda</button></div>` : ''}
        ${up.map((x, j) => qitem(x, P.index + 1 + j)).join('')}
        ${!up.length ? `<div style="color:var(--muted);padding:12px 6px">${S.settings.autoRadio ? 'Alla fine del brano continuerà la radio con brani simili.' : 'Nessun altro brano in coda.'}</div>` : ''}`;
    }
    el.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => A.renderQueuePanel(el, b.dataset.tab); });
    el.querySelector('[data-close]').onclick = () => A.toggleQueue(false);
    const clear = el.querySelector('[data-clear]');
    if (clear) clear.onclick = () => P.clearUpcoming();
    body.onclick = (e) => {
      if (e.target.closest('a')) return;
      const row = e.target.closest('.qitem');
      if (!row) return;
      const i = +row.dataset.qi;
      if (e.target.closest('.x')) { P.removeAt(i); return; }
      if (i === P.index) P.toggle(); else P.jump(i);
    };
    body.oncontextmenu = (e) => {
      const row = e.target.closest('.qitem');
      if (!row) return;
      e.preventDefault();
      const i = +row.dataset.qi;
      const extra = i !== P.index ? [{ label: 'Rimuovi dalla coda', icon: 'trash', action: () => P.removeAt(i) }] : [];
      A.trackMenu(P.queue[i], e.clientX, e.clientY, extra);
    };
    A.refreshPlaying();
  };
  const qitem = (t, i) => `<div class="qitem${i === P.index ? ' current' : ''}" data-qi="${i}">${A.coverHTML(t.thumbnail, '', 100)}
    <div style="min-width:0"><div class="n">${esc(t.title)}</div><div class="a">${esc(t.artist || '')}</div></div>
    ${i !== P.index ? `<button class="x" title="Rimuovi dalla coda">${I('close')}</button>` : '<span></span>'}</div>`;

  // MARK: - Impostazioni

  A.openSettings = async () => {
    const info = window.armonia ? await window.armonia.appInfo().catch(() => ({})) : {};
    const q = S.settings.quality;
    A.modal(`<h2>Impostazioni</h2>
      <div class="opt"><div><div>Qualità audio</div><div class="d">Alta usa Opus fino a 160 kbps. Bassa consuma meno dati.</div></div>
        <div class="seg" data-q>${[['high', 'Alta'], ['normal', 'Normale'], ['low', 'Bassa']].map(([k, l]) => `<button data-v="${k}" class="${q === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
      <div class="opt"><div><div>Radio automatica</div><div class="d">Quando la coda finisce, continua con brani simili.</div></div>
        <button class="switch${S.settings.autoRadio ? ' on' : ''}" data-radio role="switch" aria-checked="${S.settings.autoRadio}" aria-label="Radio automatica"></button></div>
      <div class="opt"><div><div>Versione ${esc(info.version || '')}</div><div class="d" data-upd>Gli aggiornamenti si scaricano da soli e si installano alla chiusura.</div></div>
        <button class="btn-outline" data-check>Cerca aggiornamenti</button></div>
      <div class="row-btns" style="margin-top:16px"><button class="btn-white" data-x>Fine</button></div>`, (m, close) => {
      m.querySelector('[data-q]').onclick = (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        S.setting('quality', b.dataset.v);
        m.querySelectorAll('[data-q] button').forEach((x) => x.classList.toggle('on', x === b));
        A.toast('La nuova qualità vale dal prossimo brano');
      };
      const sw = m.querySelector('[data-radio]');
      sw.onclick = () => { S.setting('autoRadio', !S.settings.autoRadio); sw.classList.toggle('on', S.settings.autoRadio); sw.setAttribute('aria-checked', S.settings.autoRadio); };
      m.querySelector('[data-check]').onclick = () => {
        if (!window.armonia) return;
        m.querySelector('[data-upd]').textContent = 'Ricerca in corso…';
        window.armonia.checkUpdates();
      };
      m.querySelector('[data-x]').onclick = close;
    });
  };
})();
