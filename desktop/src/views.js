'use strict';
// Pezzi comuni (righe dei brani, caroselli, menu) e le schermate Home, Cerca, artista/album/playlist.
// Stessa struttura dell'app per iPhone (HomeView, SearchView, BrowsePageView, SectionView).
(() => {
  const S = A.store;
  const P = A.player;
  const esc = A.esc;
  const I = A.icon;

  A.api = (method, ...args) => {
    if (!window.armonia) return Promise.reject(new Error('Motore non disponibile'));
    return window.armonia.yt(method, ...args);
  };
  const errText = A.errText;

  // MARK: - Registro degli elementi mostrati (collega l'HTML ai dati)

  const REG = new Map();
  let regN = 0;
  const reg = (it) => { const k = 'k' + (++regN); REG.set(k, it); return k; };
  const item = (el) => el && REG.get(el.dataset.k);
  A.reg = reg;
  A.item = item;
  A.resetRegistry = () => { if (REG.size > 4000) REG.clear(); };

  // MARK: - Indirizzi interni

  const titleHints = new Map();
  A.browseHash = (t) => {
    if (t.title) titleHints.set(t.browseId, t.title);
    return '#/browse/' + encodeURIComponent(t.browseId) + (t.params ? '/' + encodeURIComponent(t.params) : '');
  };
  A.titleHint = (id) => titleHints.get(id) || '';
  const artistLink = (t) => (t.artistId
    ? `<a data-go="${A.browseHash({ browseId: t.artistId, title: t.artist })}">${esc(t.artist)}</a>`
    : esc(t.artist || ''));
  A.artistLink = artistLink;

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
  A.loadPage = loadPage;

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
  A.collectionTracks = collectionTracks;

  async function playCollection(c, shuffle = false) {
    try {
      const list = await collectionTracks(c);
      if (!list.length) { A.toast('Questa raccolta non contiene brani riproducibili', true); return; }
      const ctx = A.browseHash(c);
      if (shuffle) P.playShuffled(list, ctx); else P.play(list, 0, ctx);
    } catch (e) { A.toast(errText(e), true); }
  }

  // MARK: - Menu (come i menu contestuali di iOS)

  function playlistSubmenu(tracks) {
    return () => [
      { label: 'Nuova playlist', icon: 'plus', action: async () => {
        const name = await A.prompt('Nuova playlist', tracks.length === 1 ? tracks[0].title : 'La mia playlist', 'Crea');
        if (name) { S.createPlaylist(name, tracks); A.toast(`Creata ${name}`); }
      } },
      ...(S.data.playlists.length ? ['sep'] : []),
      ...S.data.playlists.map((p) => ({ label: p.name, icon: 'noteList', action: () => S.addToPlaylist(p.id, tracks) })),
    ];
  }

  A.trackMenu = (t, x, y, extra = []) => {
    const D = A.downloads;
    const items = [
      { label: 'Riproduci dopo', icon: 'insertNext', action: () => P.playNext(t) },
      { label: 'Aggiungi in coda', icon: 'addQueue', action: () => P.addToQueue(t) },
    ];
    if (!P.isPodcast(t) && !P.isLocal(t)) items.push({ label: 'Avvia radio', icon: 'radio', action: () => P.startRadio(t) });
    items.push('sep',
      { label: S.isLiked(t.id) ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti', icon: S.isLiked(t.id) ? 'heartFill' : 'heart', action: () => S.toggleLike(t) },
      { label: 'Aggiungi a playlist', icon: 'noteList', submenu: playlistSubmenu([t]) });
    if (t.artistId || t.albumId) items.push('sep');
    if (t.artistId) items.push({ label: 'Vai all\'artista', icon: 'person', action: () => A.go(A.browseHash({ browseId: t.artistId, title: t.artist })) });
    if (t.albumId) items.push({ label: 'Vai all\'album', icon: 'album', action: () => A.go(A.browseHash({ browseId: t.albumId, title: t.album })) });
    items.push('sep');
    if (P.isLocal(t)) items.push({ label: 'Elimina file', icon: 'trash', danger: true, action: () => S.removeLocal(t) });
    else if (S.downloadOf(t.id)) items.push({ label: 'Rimuovi download', icon: 'trash', danger: true, action: () => S.removeDownload(t) });
    else if (D && D.isQueued(t)) items.push({ label: 'Annulla download', icon: 'xCircle', action: () => D.cancel(t) });
    else if (D) items.push({ label: P.isPodcast(t) ? 'Scarica episodio' : 'Scarica', icon: 'download', action: () => D.download([t]) });
    if (extra.length) items.push('sep', ...extra);
    A.menu(items, x, y);
  };

  A.collectionMenu = (c, x, y) => {
    const items = [
      { label: 'Riproduci', icon: 'play', action: () => playCollection(c) },
      { label: 'Casuale', icon: 'shuffle', action: () => playCollection(c, true) },
      { label: 'Aggiungi in coda', icon: 'addQueue', action: async () => {
        try { P.addAllToQueue(await collectionTracks(c), A.browseHash(c)); } catch (e) { A.toast(errText(e), true); }
      } },
    ];
    if (c.kind !== 'artist') {
      items.push('sep',
        { label: 'Salva in Libreria', icon: 'plusCircle', action: () => saveAsPlaylist(c) },
        { label: 'Scarica', icon: 'download', action: async () => { try { A.downloads.download(await collectionTracks(c)); } catch (e) { A.toast(errText(e), true); } } });
    }
    A.menu(items, x, y);
  };

  async function saveAsPlaylist(c, tracks = null) {
    try {
      const list = tracks || await collectionTracks(c);
      if (!list.length) { A.toast('Nessun brano da salvare', true); return; }
      const p = S.createPlaylist(c.title, list);
      A.toast(`Salvata nella Libreria come playlist (${list.length} brani)`);
      return p;
    } catch (e) { A.toast(errText(e), true); }
  }

  // MARK: - Righe dei brani (TrackRow di iOS)

  const subtitle = (t) => [t.artist ? artistLink(t) : '', esc(t.duration || '')].filter(Boolean).join(' · ');

  function trackRowHTML(t, i, opts) {
    const liked = S.isLiked(t.id);
    return `<div class="trk" data-i="${i}" data-id="${esc(t.id)}"${opts.draggable ? ' draggable="true"' : ''}>
      <button class="minus" data-minus title="Rimuovi">${I('minus')}</button>
      ${opts.numbered ? `<span class="num">${i + 1}</span>` : ''}
      ${opts.cover === false ? '' : A.coverHTML(t.thumbnail, '', 96)}
      <div class="meta"><div class="t">${esc(t.title)}</div><div class="s">${subtitle(t)}</div></div>
      <span class="wave"><i></i><i></i><i></i></span>
      ${liked && opts.showLike ? `<span class="heart-on">${I('heartFill')}</span>` : ''}
      ${A.dlBadge ? A.dlBadge(t) : ''}
      <button class="more" title="Altre opzioni">${I('more')}</button>
      <span class="handle">${I('handle')}</span>
    </div>`;
  }

  /**
   * Elenco di brani come le liste di iOS. Un clic riproduce, il menu ··· e il tasto destro aprono le azioni.
   * opts: context, search (clic = radio), onPlay(i), numbered, cover, editable {onMove, onDelete}, extraMenu(t, i)
   */
  function trackList(tracks, opts = {}) {
    const wrap = A.h(`<div class="list${opts.editable && !opts.editable.onMove ? ' no-move' : ''}"></div>`);
    let shown = 0;
    const render = (n) => {
      const end = Math.min(tracks.length, n);
      if (end <= shown) return;
      wrap.insertAdjacentHTML('beforeend', tracks.slice(shown, end).map((t, j) => trackRowHTML(t, shown + j, { ...opts, draggable: !!(opts.editable && opts.editable.onMove) })).join(''));
      shown = end;
      A.markRows(wrap);
    };
    render(150);
    if (tracks.length > 150) {
      const sentinel = A.h('<div style="height:1px"></div>');
      const io = new IntersectionObserver((es) => {
        if (es[0].isIntersecting) { sentinel.remove(); render(shown + 300); if (shown < tracks.length) wrap.appendChild(sentinel); else io.disconnect(); }
      }, { rootMargin: '900px' });
      wrap.appendChild(sentinel);
      io.observe(sentinel);
    }
    wrap.appendTracks = (more) => { tracks.push(...more); render(tracks.length); };

    const rowOf = (e) => e.target.closest('.trk');
    const play = (i) => {
      const t = tracks[i];
      if (P.current && P.current.id === t.id) { P.toggle(); return; }
      if (opts.onPlay) opts.onPlay(i, tracks);
      else if (opts.search) P.startRadio(t);
      else P.play(tracks, i, opts.context || null);
    };
    const menuFor = (t, i, x, y) => A.trackMenu(t, x, y, opts.extraMenu ? opts.extraMenu(t, i) : []);
    wrap.addEventListener('click', (e) => {
      const row = rowOf(e);
      if (!row || e.target.closest('a')) return;
      const i = +row.dataset.i;
      if (e.target.closest('[data-minus]')) { opts.editable && opts.editable.onDelete && opts.editable.onDelete(i, tracks[i]); return; }
      if (wrap.classList.contains('editing')) return;
      if (e.target.closest('.more')) { const r = e.target.closest('.more').getBoundingClientRect(); menuFor(tracks[i], i, r.right - 250, r.bottom + 4); return; }
      play(i);
    });
    wrap.addEventListener('contextmenu', (e) => {
      const row = rowOf(e);
      if (!row) return;
      e.preventDefault();
      wrap.querySelectorAll('.trk.sel').forEach((x) => x.classList.remove('sel'));
      row.classList.add('sel');
      menuFor(tracks[+row.dataset.i], +row.dataset.i, e.clientX, e.clientY);
    });

    // Trascinamento delle righe (Modifica nelle playlist)
    if (opts.editable && opts.editable.onMove) {
      let from = -1;
      const clear = () => wrap.querySelectorAll('.drop-before, .drop-after').forEach((r) => r.classList.remove('drop-before', 'drop-after'));
      wrap.addEventListener('dragstart', (e) => {
        const row = rowOf(e);
        if (!row || !wrap.classList.contains('editing')) { e.preventDefault(); return; }
        from = +row.dataset.i;
        row.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', String(from));
      });
      wrap.addEventListener('dragover', (e) => {
        const row = rowOf(e);
        if (from < 0 || !row) return;
        e.preventDefault();
        const r = row.getBoundingClientRect();
        clear();
        row.classList.add(e.clientY > r.top + r.height / 2 ? 'drop-after' : 'drop-before');
        const sc = wrap.closest('.scroller');
        if (sc) {
          const b = sc.getBoundingClientRect();
          if (e.clientY < b.top + 90) sc.scrollTop -= 14; else if (e.clientY > b.bottom - 120) sc.scrollTop += 14;
        }
      });
      wrap.addEventListener('drop', (e) => {
        const row = rowOf(e);
        if (from < 0 || !row) return;
        e.preventDefault();
        let to = +row.dataset.i + (row.classList.contains('drop-after') ? 1 : 0);
        if (to > from) to--;
        const f = from;
        from = -1;
        clear();
        if (to !== f) opts.editable.onMove(f, to);
      });
      wrap.addEventListener('dragend', () => { from = -1; clear(); wrap.querySelectorAll('.dragging').forEach((r) => r.classList.remove('dragging')); });
    }
    return wrap;
  }
  A.trackList = trackList;

  // MARK: - Riquadri, schede, scelte rapide

  function cardHTML(it) {
    const k = reg(it);
    const isTrack = it.type === 'track';
    const round = !isTrack && it.kind === 'artist';
    const sub = isTrack ? (it.artist || 'Brano') : (it.subtitle || '');
    const ctx = isTrack ? `data-id="${esc(it.id)}"` : `data-ctx="${esc(A.browseHash(it))}"`;
    return `<div class="card${round ? ' round' : ''}" data-k="${k}" ${ctx}>
      <div class="art">${A.coverHTML(it.thumbnail, '', 336, round ? 'artist' : '')}${round ? '' : `<button class="play glass tinted" title="Riproduci">${I('play')}</button>`}</div>
      <div class="t">${esc(it.title)}</div><div class="s">${esc(sub)}</div></div>`;
  }
  A.cardHTML = cardHTML;

  function carousel(itemsHTML) {
    const wrap = A.h(`<div class="carousel-wrap"><button class="arrow l glass interactive" hidden aria-label="Indietro">${I('chevronLeft')}</button>
      <div class="carousel">${itemsHTML}</div><button class="arrow r glass interactive" aria-label="Avanti">${I('chevronRight')}</button></div>`);
    const c = wrap.querySelector('.carousel');
    const [l, r] = wrap.querySelectorAll('.arrow');
    const sync = () => { l.hidden = c.scrollLeft < 10; r.hidden = c.scrollLeft + c.clientWidth >= c.scrollWidth - 10; };
    c.addEventListener('scroll', sync, { passive: true });
    l.onclick = () => { c.scrollLeft -= c.clientWidth * 0.8; };
    r.onclick = () => { c.scrollLeft += c.clientWidth * 0.8; };
    requestAnimationFrame(sync);
    return wrap;
  }
  A.carousel = carousel;

  function pickHTML(t) {
    return `<div class="pick" data-k="${reg(t)}" data-id="${esc(t.id)}">${A.coverHTML(t.thumbnail, '', 112)}
      <div class="meta"><div class="t">${esc(t.title)}</div><div class="s">${esc(t.artist || '')}</div></div>
      <button class="more trk-more" title="Altre opzioni" style="width:30px;height:40px;display:grid;place-items:center;color:var(--label-2);font-size:17px">${I('more')}</button></div>`;
  }

  function crowHTML(c) {
    const round = c.kind === 'artist';
    return `<div class="crow" data-k="${reg(c)}" data-ctx="${esc(A.browseHash(c))}">${A.coverHTML(c.thumbnail, '', 96, round ? 'artist' : '')}
      <div class="meta"><div class="t">${esc(c.title)}</div><div class="s">${esc(c.subtitle || '')}</div></div><span class="chev">${I('chevronRight')}</span></div>`;
  }

  /** Una sezione di risultati (SectionView di iOS): carosello, scelte rapide o elenco. */
  function sectionEl(s, opts = {}) {
    const more = s.more ? `<a class="see-all" data-go="${esc(A.browseHash({ ...s.more, title: s.more.title || s.title }))}">Vedi tutti</a>` : '';
    const el = A.h(`<section class="sec">${s.title ? `<div class="sec-head"><h2>${esc(s.title)}</h2>${more}</div>` : ''}</section>`);
    const tracks = s.items.filter((i) => i.type === 'track');
    if (s.carousel && s.rows > 1) {
      el.appendChild(A.h(`<div class="picks">${s.items.filter((i) => i.type === 'track').map(pickHTML).join('')}</div>`));
    } else if (s.carousel) {
      el.appendChild(opts.grid ? A.h(`<div class="grid">${s.items.map(cardHTML).join('')}</div>`) : carousel(s.items.map(cardHTML).join('')));
    } else if (tracks.length === s.items.length) {
      el.appendChild(trackList(s.items.slice(), { context: opts.context, search: opts.search, limit: opts.limit }));
    } else if (opts.grid) {
      el.appendChild(A.h(`<div class="grid">${s.items.map(cardHTML).join('')}</div>`));
    } else {
      // Elenco misto: i brani come righe, artisti e album come righe con freccia.
      const list = A.h('<div class="list"></div>');
      let run = [];
      const flush = () => { if (run.length) { const tl = trackList(run, { context: opts.context, search: opts.search }); list.append(...tl.childNodes); bindTracks(list, run); run = []; } };
      for (const it of s.items) {
        if (it.type === 'track') run.push(it);
        else { flush(); list.insertAdjacentHTML('beforeend', crowHTML(it)); }
      }
      flush();
      el.appendChild(list);
    }
    return el;
  }
  A.sectionEl = sectionEl;
  // Righe di brani inserite in un elenco misto: gestite dal clic generale (data-k).
  function bindTracks(list, tracks) {
    list.querySelectorAll('.trk:not([data-k])').forEach((row, j) => { row.dataset.k = reg(tracks[j]); row.classList.add('loose'); });
  }

  // Clic e menu per schede, righe di album/artisti, scelte rapide, righe sciolte (delegati sulla vista).
  A.bindItems = (root) => {
    root.addEventListener('click', (e) => {
      if (e.target.closest('a[data-go]')) return;
      const el = e.target.closest('.card, .crow, .pick, .tile, .trk.loose');
      if (!el) return;
      const it = item(el);
      if (!it) { if (el.dataset.go) A.go(el.dataset.go); return; }
      if (e.target.closest('.more')) { const r = e.target.closest('.more').getBoundingClientRect(); return it.type === 'track' ? A.trackMenu(it, r.right - 250, r.bottom + 4) : A.collectionMenu(it, r.right - 250, r.bottom + 4); }
      if (it.type === 'track') {
        if (P.current && P.current.id === it.id) { P.toggle(); return; }
        if (el.classList.contains('pick')) {
          const list = [...el.parentElement.querySelectorAll('.pick')].map(item);
          P.play(list, list.indexOf(it), 'picks');
        } else if (el.classList.contains('card')) {
          const list = [...el.parentElement.querySelectorAll('.card')].map(item).filter((x) => x && x.type === 'track');
          P.play(list, list.indexOf(it), 'cards');
        } else P.startRadio(it);
        return;
      }
      if (e.target.closest('.play')) {
        const ctx = A.browseHash(it);
        if (P.context === ctx && P.current) P.toggle(); else playCollection(it);
        return;
      }
      A.go(A.browseHash(it));
    });
    root.addEventListener('contextmenu', (e) => {
      const el = e.target.closest('.card, .crow, .pick, .trk.loose');
      const it = item(el);
      if (!it) return;
      e.preventDefault();
      if (it.type === 'track') A.trackMenu(it, e.clientX, e.clientY); else A.collectionMenu(it, e.clientX, e.clientY);
    });
  };

  // MARK: - Brano in riproduzione evidenziato ovunque

  A.markRows = (root) => {
    const cur = P.current;
    if (!cur) return;
    root.querySelectorAll(`[data-id="${CSS.escape(cur.id)}"]`).forEach((el) => {
      el.classList.add('current');
      el.classList.toggle('playing', P.playing);
    });
  };
  let markedId = null;
  A.refreshPlaying = () => {
    const cur = P.current;
    const id = cur ? cur.id : null;
    const ids = [markedId, id].filter(Boolean);
    markedId = id;
    if (ids.length) {
      document.querySelectorAll(ids.map((x) => `[data-id="${CSS.escape(x)}"]`).join(',')).forEach((el) => {
        const on = el.dataset.id === id;
        el.classList.toggle('current', on);
        el.classList.toggle('playing', on && P.playing);
        const fab = el.querySelector('.play');
        if (fab) fab.innerHTML = I(on && P.playing ? 'pause' : 'play');
      });
    }
    document.querySelectorAll('[data-ctx]').forEach((el) => {
      const on = !!cur && P.context === el.dataset.ctx;
      el.classList.toggle('current', on);
      el.querySelectorAll('.play').forEach((f) => { f.innerHTML = I(on && P.playing ? 'pause' : 'play'); });
      el.querySelectorAll('[data-act=play]').forEach((b) => { b.innerHTML = `${I(on && P.playing ? 'pause' : 'play')}<span>${on && P.playing ? 'Pausa' : 'Riproduci'}</span>`; });
    });
  };

  const loadingHTML = '<div class="loading"><div class="spinner"></div></div>';
  A.loadingHTML = loadingHTML;
  function errorView(view, title, e, retry) {
    view.innerHTML = '';
    const el = A.h(`<div class="empty">${I('xCircle')}<h2>${esc(title)}</h2><p>${esc(errText(e))}</p><button class="gbtn glass interactive"><span>Riprova</span></button></div>`);
    el.querySelector('button').onclick = retry;
    view.appendChild(el);
  }
  A.errorView = errorView;

  // Caricamento a scorrimento delle sezioni successive.
  function infinite(view, cont, onPage) {
    if (!cont) return;
    const sentinel = A.h('<div style="height:60px"></div>');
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
    }, { rootMargin: '900px' });
    io.observe(sentinel);
    view._cleanup = () => io.disconnect();
  }

  // MARK: - Home

  let homeChip = null;
  let baseChips = [];
  let homeCache = null;
  let mixes = { seeds: '', sections: [] };
  const greeting = () => {
    const h = new Date().getHours();
    return h >= 5 && h < 13 ? 'Buongiorno' : h >= 13 && h < 18 ? 'Buon pomeriggio' : 'Buonasera';
  };

  function tilesHTML() {
    const tiles = [];
    const tile = (go, art, name, k = '') => `<button class="tile glass interactive" ${go ? `data-go="${esc(go)}"` : ''} ${k}>${art}<span class="name">${esc(name)}</span></button>`;
    if (S.data.liked.length) tiles.push(tile('#/list/liked', `<span class="grad-tile">${I('heartFill')}</span>`, 'Preferiti'));
    if (S.data.downloads.length) tiles.push(tile('#/list/downloads', `<span class="grad-tile">${I('downloadFill')}</span>`, 'Scaricati'));
    for (const p of S.data.playlists.slice(0, 4)) {
      const th = p.tracks[0] && p.tracks[0].thumbnail;
      tiles.push(tile('#/list/' + p.id, th ? A.coverHTML(th, '', 120) : `<span class="grad-tile">${I('noteList')}</span>`, p.name));
    }
    for (const t of S.data.recents) {
      if (tiles.length >= 8) break;
      tiles.push(tile('', A.coverHTML(t.thumbnail, '', 120), t.title, `data-k="${reg(t)}" data-id="${esc(t.id)}"`));
    }
    return tiles.length ? `<div class="tiles">${tiles.join('')}</div>` : '';
  }

  /** "Mix per te": brani simili all'ultimo ascoltato e a un preferito (come su iPhone). */
  async function loadMixes() {
    const seeds = [];
    const r = S.data.recents.find((t) => !P.isLocal(t) && !P.isPodcast(t));
    if (r) seeds.push(r);
    const f = S.data.liked.find((t) => !P.isLocal(t) && !P.isPodcast(t) && (!seeds[0] || t.id !== seeds[0].id));
    if (f) seeds.push(f);
    const key = seeds.map((t) => t.id).join(',');
    if (!seeds.length || key === mixes.seeds) return mixes.sections;
    const out = [];
    for (const [i, seed] of seeds.entries()) {
      try {
        const list = (await A.api('radio', seed.id)).filter((t) => t.id !== seed.id).slice(0, i === 0 ? 16 : 12);
        if (list.length) out.push({ title: i === 0 ? `Perché hai ascoltato ${seed.title}` : `Simili a ${seed.title}`, items: list, more: null, carousel: true, rows: i === 0 ? 4 : 1 });
      } catch { /* mix facoltativo */ }
    }
    mixes = { seeds: key, sections: out };
    return out;
  }

  A.views = {};
  A.views.home = async (view) => {
    A.page({ title: greeting() });
    view.innerHTML = `<h1 class="large-title">${greeting()}</h1><div class="home-chips"></div><div class="home-top"></div><div class="home-mixes"></div><div class="home-feed">${loadingHTML}</div>`;
    const renderChips = () => {
      const box = view.querySelector('.home-chips');
      if (!baseChips.length) { box.innerHTML = ''; return; }
      box.innerHTML = `<div class="chips">${baseChips.map((c, i) => `<button class="chip glass interactive${c.params === homeChip ? ' tinted' : ''}" data-i="${i}"><span>${esc(c.title)}</span></button>`).join('')}</div>`;
      box.querySelector('.chips').onclick = (e) => {
        const b = e.target.closest('.chip');
        if (!b) return;
        const c = baseChips[+b.dataset.i];
        homeChip = homeChip === c.params ? null : c.params;
        A.route();
      };
    };
    renderChips();
    if (!homeChip) {
      const top = view.querySelector('.home-top');
      top.innerHTML = tilesHTML();
      if (S.data.recents.length >= 3) top.appendChild(sectionEl({ title: 'Ascoltati di recente', items: S.data.recents.slice(0, 15), more: null, carousel: true, rows: 1 }));
      loadMixes().then((secs) => {
        const box = view.querySelector('.home-mixes');
        if (!box || homeChip) return;
        box.innerHTML = '';
        for (const s of secs) box.appendChild(sectionEl(s));
        A.refreshPlaying();
      });
    }
    let feed;
    try {
      const key = homeChip || '';
      if (homeCache && homeCache.key === key && Date.now() - homeCache.at < 15 * 60 * 1000) feed = homeCache.feed;
      else { feed = await A.api('home', homeChip); homeCache = { key, feed, at: Date.now() }; }
      if (!homeChip && feed.chips && feed.chips.length) { baseChips = feed.chips.filter((c) => c.params); renderChips(); }
    } catch (e) {
      const box = view.querySelector('.home-feed');
      if (box) box.innerHTML = `<div class="empty" style="padding:40px 0">${I('xCircle')}<h2>Non riesco a caricare i consigli di YouTube Music.</h2><p>${esc(errText(e))}</p><button class="gbtn glass interactive" data-retry><span>Riprova</span></button></div>`;
      const b = view.querySelector('[data-retry]');
      if (b) b.onclick = () => { homeCache = null; A.route(); };
      return;
    }
    if (!view.isConnected) return;
    const box = view.querySelector('.home-feed');
    box.innerHTML = '';
    for (const s of feed.sections) box.appendChild(sectionEl(s));
    A.refreshPlaying();
    infinite(view, feed.continuation, (r) => {
      for (const s of r.sections) box.appendChild(sectionEl(s));
      A.refreshPlaying();
    });
  };
  A.refreshHome = () => { homeCache = null; mixes.seeds = ''; };

  // MARK: - Cerca

  A.views.search = async (view, query, mode = 'all') => {
    A.page({ title: 'Cerca' });
    view.innerHTML = `<h1 class="large-title">Cerca</h1>
      <label class="search-field big">${I('search')}<input type="text" placeholder="Brani, artisti, album" spellcheck="false" value="${esc(query || '')}" aria-label="Cerca"><button class="clear" ${query ? '' : 'hidden'} aria-label="Cancella">${I('close')}</button></label>
      <div class="suggest-slot"></div><div class="results"></div>`;
    A.bindSearchField(view.querySelector('.search-field'), view.querySelector('.suggest-slot'));
    const res = view.querySelector('.results');
    if (!query) {
      if (!query && !document.activeElement.closest('input')) setTimeout(() => { const i = view.querySelector('input'); if (i && view.isConnected) i.focus(); }, 60);
      if (S.data.searches.length) {
        res.insertAdjacentHTML('beforeend', `<section class="sec"><div class="sec-head"><h2>Ricerche recenti</h2></div><div class="chips" style="margin-bottom:0">${S.data.searches.map((q) => `<button class="chip glass interactive" data-q="${esc(q)}"><span>${esc(q)}</span></button>`).join('')}</div></section>`);
        res.querySelector('.chips').onclick = (e) => { const b = e.target.closest('[data-q]'); if (b) A.search(b.dataset.q); };
      }
      if (S.data.recents.length) {
        const sec = A.h('<section class="sec"><div class="sec-head"><h2>Ascoltati di recente</h2></div></section>');
        const recents = S.data.recents.slice(0, 15);
        sec.appendChild(trackList(recents, { context: '#/list/recents' }));
        res.appendChild(sec);
      }
      if (!S.data.recents.length && !S.data.searches.length) {
        res.innerHTML = `<div class="empty">${I('search')}<h2>Cerca la tua musica</h2><p>Tocca un brano per ascoltarlo: la coda si riempie da sola con brani simili.</p></div>`;
      }
      A.refreshPlaying();
      return;
    }
    const enc = encodeURIComponent(query);
    res.innerHTML = `<div class="chips"><button class="chip glass interactive${mode === 'all' ? ' tinted' : ''}" data-go="#/search/${enc}"><span>Tutto</span></button>
      <button class="chip glass interactive${mode === 'songs' ? ' tinted' : ''}" data-go="#/search/${enc}/songs"><span>Brani</span></button></div>${loadingHTML}`;
    S.addSearch(query);
    try {
      if (mode === 'songs') {
        const list = await A.api('searchSongs', query);
        if (!view.isConnected) return;
        res.querySelector('.loading').remove();
        if (!list.length) { res.insertAdjacentHTML('beforeend', `<div class="empty">${I('search')}<h2>Nessun risultato</h2><p>Controlla l'ortografia o prova con altre parole.</p></div>`); return; }
        res.appendChild(trackList(list, { search: true }));
        A.refreshPlaying();
        return;
      }
      let secs = await A.api('searchAll', query);
      // Se la ricerca completa non dà nulla di utile, ripiega sui soli brani (come su iPhone).
      if (!secs.some((s) => s.items.length)) {
        const songs = await A.api('searchSongs', query);
        secs = songs.length ? [{ title: 'Brani', items: songs, more: null, carousel: false, rows: 1 }] : [];
      }
      if (!view.isConnected) return;
      res.querySelector('.loading').remove();
      if (!secs.length) { res.insertAdjacentHTML('beforeend', `<div class="empty">${I('search')}<h2>Nessun risultato</h2><p>Controlla l'ortografia o prova con altre parole.</p></div>`); return; }
      for (const s of secs) {
        if (!s.items.length) continue;
        res.appendChild(sectionEl(s, { search: true }));
        // Risultato principale = artista: subito sotto i suoi brani e tutta la discografia.
        const best = s.top && s.items[0];
        if (best && best.type === 'collection' && best.kind === 'artist') {
          const holder = A.h('<div class="artist-inline"></div>');
          res.appendChild(holder);
          loadPage(best).then((page) => {
            if (!holder.isConnected) return;
            artistBody(holder, page, best, A.browseHash(best), { onlyMusic: true, prefix: ' di ' + page.title });
          }).catch(() => holder.remove());
        }
      }
      A.refreshPlaying();
    } catch (e) {
      const l = res.querySelector('.loading');
      if (l) l.outerHTML = `<div class="empty">${I('xCircle')}<h2>Ricerca non riuscita</h2><p>${esc(errText(e))}</p></div>`;
    }
  };

  /** Campo di ricerca con suggerimenti (frecce, Invio, Esc). */
  A.bindSearchField = (box, slot) => {
    const input = box.querySelector('input');
    const clear = box.querySelector('.clear');
    let timer = null, sel = -1, lastQ = '';
    const close = () => { slot.innerHTML = ''; sel = -1; };
    const show = (list, recent = false) => {
      close();
      if (!list.length || document.activeElement !== input) return;
      slot.innerHTML = `<div class="suggest glass" role="listbox">${list.map((s) => `<button role="option" data-s="${esc(s)}">${I(recent ? 'clock' : 'search')}<span>${esc(s)}</span></button>`).join('')}</div>`;
      slot.querySelector('.suggest').addEventListener('mousedown', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        e.preventDefault();
        close();
        A.search(b.dataset.s);
      });
    };
    input.addEventListener('input', () => {
      const q = input.value.trim();
      clear.hidden = !q;
      clearTimeout(timer);
      if (!q) { show(S.data.searches.slice(0, 6), true); return; }
      timer = setTimeout(async () => {
        lastQ = q;
        const list = await A.api('suggestions', q).catch(() => []);
        if (lastQ === q) show(list.slice(0, 8));
      }, 160);
    });
    input.addEventListener('blur', () => setTimeout(close, 150));
    input.addEventListener('keydown', (e) => {
      const btns = [...slot.querySelectorAll('button')];
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && btns.length) {
        e.preventDefault();
        sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length;
        btns.forEach((b, i) => b.classList.toggle('sel', i === sel));
        input.value = btns[sel].dataset.s;
      } else if (e.key === 'Enter') { close(); A.search(input.value); }
      else if (e.key === 'Escape') { close(); input.blur(); }
    });
    clear.onclick = (e) => { e.preventDefault(); input.value = ''; clear.hidden = true; input.focus(); if (A.currentRoute().startsWith('#/search/')) A.replace('#/search'); };
  };

  // MARK: - Pagina di artista, album, playlist (BrowsePageView)

  A.views.browse = async (view, browseId, params) => {
    const target = { browseId, params: params || null, title: titleHints.get(browseId) || '' };
    const ctx = A.browseHash(target);
    A.page({ title: target.title });
    view.innerHTML = loadingHTML;
    let page;
    try { page = await loadPage(target); } catch (e) { return errorView(view, 'Pagina non disponibile', e, () => { pageCache.delete(browseId + '|' + (params || '')); A.views.browse(view, browseId, params); }); }
    if (!view.isConnected) return;
    view.innerHTML = '';
    A.page({ title: page.title || target.title });
    const tracks = tracksOf(page);
    const isArtist = page.kind === 'artist';
    const cover = page.thumbnail || (tracks[0] && tracks[0].thumbnail);
    const c = { type: 'collection', browseId, params: params || null, title: page.title, subtitle: page.subtitle, thumbnail: cover, kind: page.kind };

    // Testata: copertina, titolo, Riproduci e Casuale
    const sub = [page.subtitle, page.second].filter(Boolean).join(' · ');
    const head = A.h(`<div class="phead" data-ctx="${esc(ctx)}">
      ${cover ? A.coverHTML(cover, '', 600, isArtist ? 'artist' : '') : ''}
      <h1>${esc(page.title || target.title || '')}</h1>
      ${sub ? `<div class="sub">${esc(sub)}</div>` : ''}
      ${page.description ? `<div class="desc">${esc(page.description)}</div>` : ''}
      ${tracks.length || isArtist ? `<div class="btn-row"><button class="gbtn glass interactive" data-act="play">${I('play')}<span>Riproduci</span></button><button class="gbtn glass interactive" data-act="shuffle">${I('shuffle')}<span>Casuale</span></button></div>` : ''}
      ${tracks.length && !isArtist ? `<div class="links"><button class="link-btn" data-act="save">${I('plusCircle')}Salva in Libreria</button><span data-dlall></span></div>` : ''}
    </div>`);
    view.appendChild(head);
    const desc = head.querySelector('.desc');
    if (desc) desc.onclick = () => desc.classList.toggle('open');
    head.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      if (b.dataset.act === 'play') { if (P.context === ctx && P.current) P.toggle(); else playCollection(c); }
      else if (b.dataset.act === 'shuffle') playCollection(c, true);
      else if (b.dataset.act === 'save') saveAsPlaylist(c, tracks.length && !page.continuation ? tracks : null);
    });
    const dlSlot = head.querySelector('[data-dlall]');
    if (dlSlot) A.downloadAllButton(dlSlot, () => tracks, async () => (page.continuation ? collectionTracks(c) : tracks));

    // Contenuti
    if (isArtist) artistBody(view, page, target, ctx);
    else {
      let mainList = null;
      for (const s of page.sections) {
        const allTracks = s.items.length && s.items.every((i) => i.type === 'track');
        if (allTracks && !s.carousel && !mainList) {
          const sec = A.h(`<section class="sec">${s.title && page.kind === 'other' ? `<div class="sec-head"><h2>${esc(s.title)}</h2></div>` : ''}</section>`);
          mainList = trackList(s.items.slice(), { context: ctx, numbered: page.kind === 'album', cover: page.kind !== 'album' });
          sec.appendChild(mainList);
          view.appendChild(sec);
        } else {
          view.appendChild(sectionEl(s, { context: ctx, grid: !page.subtitle && !page.thumbnail && page.sections.length === 1 }));
        }
      }
      if (!page.sections.length) view.appendChild(A.h(`<div class="empty">${I('noteList')}<h2>Nessun contenuto</h2><p>YouTube Music non ha restituito elementi per questa pagina.</p></div>`));
      infinite(view, page.continuation, (r) => {
        for (const s of r.sections) {
          const list = s.items.filter((i) => i.type === 'track');
          if (mainList && list.length === s.items.length) mainList.appendTracks(list);
          else view.appendChild(sectionEl(s, { grid: true }));
        }
        A.refreshPlaying();
      });
    }
    A.refreshPlaying();
  };

  /** "Scarica (N)" / "Download in corso…" / "Tutto scaricato" (DownloadAllButton di iOS). */
  A.downloadAllButton = (slot, getTracks, getAll = null) => {
    const D = A.downloads;
    const render = () => {
      if (!slot.isConnected) { off(); return; }
      const tracks = getTracks().filter((t) => !P.isLocal(t));
      if (!tracks.length) { slot.innerHTML = ''; return; }
      const running = tracks.some((t) => D.isQueued(t));
      const missing = tracks.filter((t) => !S.isDownloaded(t.id));
      if (running) slot.innerHTML = `<button class="link-btn" data-dl="cancel">${I('xCircle')}Download in corso…</button>`;
      else if (!missing.length) slot.innerHTML = `<span class="link-btn plain">${I('checkCircle')}Tutto scaricato</span>`;
      else slot.innerHTML = `<button class="link-btn" data-dl="go">${I('download')}Scarica (${missing.length})</button>`;
    };
    slot.onclick = async (e) => {
      const b = e.target.closest('[data-dl]');
      if (!b) return;
      const tracks = getTracks();
      if (b.dataset.dl === 'cancel') tracks.forEach((t) => D.isQueued(t) && D.cancel(t));
      else {
        try { D.download(getAll ? await getAll() : tracks); } catch (err) { A.toast(errText(err), true); }
      }
    };
    const off1 = D.on(render);
    const off2 = S.on((w) => { if (w === 'downloads') render(); });
    const off = () => { off1(); off2(); };
    render();
  };

  // MARK: - Artisti: tutti i brani e tutta la discografia

  /** Tutti gli elementi dietro un "Vedi tutti" (con le pagine successive), senza doppioni. */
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

  /** Sostituisce il carosello con l'elenco completo (es. tutti gli album), senza dover premere "Vedi tutti". */
  function expandSection(el, s) {
    fullItems(s.more).then((items) => {
      if (!el.isConnected || items.length <= s.items.length) return;
      const old = el.querySelector('.carousel-wrap, .grid, .list');
      if (!old) return;
      old.replaceWith(A.h(`<div class="grid">${items.map(cardHTML).join('')}</div>`));
      const all = el.querySelector('.see-all');
      if (all) all.remove();
      const h2 = el.querySelector('.sec-head h2');
      if (h2) h2.insertAdjacentHTML('beforeend', `<span class="count">${items.length}</span>`);
      A.refreshPlaying();
    }).catch(() => { /* resta il carosello con "Vedi tutti" */ });
  }

  /**
   * Corpo della pagina di un artista: brani popolari con "Tutti i brani" e discografia completa.
   * Con onlyMusic (nella ricerca) mostra solo brani, album e singoli; prefix aggiunge "di <artista>" ai titoli.
   */
  function artistBody(box, page, target, ctx, { onlyMusic = false, prefix = '' } = {}) {
    const artist = { type: 'collection', browseId: target.browseId, params: target.params || null, title: page.title, thumbnail: page.thumbnail, kind: 'artist' };
    for (const s of page.sections) {
      if (!s.items.length) continue;
      const allTracks = s.items.every((i) => i.type === 'track');
      if (allTracks && !s.carousel && s.rows <= 1) {
        const title = (s.title || 'Brani popolari') + prefix;
        const sec = A.h(`<section class="sec"><div class="sec-head"><h2>${esc(title)}</h2><a class="see-all" data-all>Tutti i brani</a></div></section>`);
        const first = trackList(s.items.slice(0, 5), { context: ctx });
        sec.appendChild(first);
        const btn = sec.querySelector('[data-all]');
        btn.onclick = async () => {
          btn.textContent = 'Caricamento…';
          try {
            const all = await collectionTracks(artist);
            if (!sec.isConnected) return;
            sec.querySelector('.list').replaceWith(trackList(all, { context: ctx }));
            sec.querySelector('h2').innerHTML = `${esc((s.title || 'Brani') + prefix)}<span class="count">${all.length}</span>`;
            btn.remove();
            A.refreshPlaying();
          } catch (e) { btn.textContent = 'Tutti i brani'; A.toast(errText(e), true); }
        };
        box.appendChild(sec);
        continue;
      }
      const discography = s.items.some((i) => i.type === 'collection' && i.kind === 'album');
      if (onlyMusic && !discography) continue;
      const el = sectionEl({ ...s, title: s.title ? s.title + prefix : '' });
      box.appendChild(el);
      if (discography && s.more) expandSection(el, s);
    }
    A.refreshPlaying();
  }
})();
