'use strict';
// Avvio: schede con la propria navigazione (come su iPhone), barra in alto, mini player,
// player a tutto schermo, scorciatoie, finestra, aggiornamenti.
(() => {
  const S = A.store;
  const P = A.player;
  const I = A.icon;
  const esc = A.esc;
  const $ = (s) => document.querySelector(s);

  const WIN_ICONS = {
    min: '<svg viewBox="0 0 10 10" width="10" height="10"><path d="M0 5h10" stroke="currentColor" stroke-width="1"/></svg>',
    max: '<svg viewBox="0 0 10 10" width="10" height="10"><rect x=".5" y=".5" width="9" height="9" fill="none" stroke="currentColor" stroke-width="1"/></svg>',
    restore: '<svg viewBox="0 0 10 10" width="10" height="10"><path d="M2.5 2.5V.5h7v7h-2M.5 2.5h7v7h-7z" fill="none" stroke="currentColor" stroke-width="1"/></svg>',
    close: '<svg viewBox="0 0 10 10" width="10" height="10"><path d="M.5.5l9 9M9.5.5l-9 9" stroke="currentColor" stroke-width="1.1"/></svg>',
  };
  document.querySelectorAll('[data-icon]').forEach((el) => { el.outerHTML = I(el.dataset.icon); });

  const scroller = $('.scroller');
  const topbar = $('.topbar');

  // MARK: - Navigazione: ogni scheda ha la sua pila di pagine

  const ROOTS = { home: '#/home', podcast: '#/podcasts', library: '#/library', search: '#/search' };
  const stacks = { home: [ROOTS.home], podcast: [ROOTS.podcast], library: [ROOTS.library], search: [ROOTS.search] };
  let tab = 'home';
  const scrolls = new Map();
  let token = 0;

  const top = () => stacks[tab][stacks[tab].length - 1];
  A.currentRoute = top;
  const legacy = (r) => r.replace(/^#\/liked$/, '#/list/liked').replace(/^#\/recents$/, '#/list/recents').replace(/^#\/playlist\//, '#/list/');
  const keyOf = () => tab + ':' + stacks[tab].length + ':' + top();

  A.go = (route) => {
    route = legacy(route);
    if (route === top()) { A.route(); return; }
    scrolls.set(keyOf(), scroller.scrollTop);
    if (route.startsWith('#/search') && top().startsWith('#/search')) stacks[tab][stacks[tab].length - 1] = route;
    else stacks[tab].push(route);
    render(false);
  };
  A.replace = (route) => { stacks[tab][stacks[tab].length - 1] = legacy(route); render(false); };
  A.back = () => {
    if (stacks[tab].length <= 1) return;
    scrolls.delete(keyOf());
    stacks[tab].pop();
    render(true);
  };
  A.tab = (name) => {
    if (!stacks[name]) return;
    if (name === tab) {
      // Tocco sulla scheda già aperta: torna all'inizio (come su iPhone).
      if (stacks[tab].length > 1) { stacks[tab] = [stacks[tab][0]]; render(false); }
      else scroller.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    scrolls.set(keyOf(), scroller.scrollTop);
    tab = name;
    render(true);
  };
  A.search = (q) => {
    q = (q || '').trim();
    if (!q) return;
    if (tab !== 'search') { scrolls.set(keyOf(), scroller.scrollTop); tab = 'search'; }
    stacks.search = ['#/search/' + encodeURIComponent(q)];
    render(false);
  };
  A.route = () => render(true, true);

  async function render(restore, same = false) {
    const route = top();
    const keep = scroller.scrollTop;
    const t = ++token;
    document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    const parts = route.slice(2).split('/').map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
    const old = scroller.querySelector('.view');
    if (old && old._cleanup) old._cleanup();
    A.closeMenus();
    A.resetRegistry();
    const view = A.h('<div class="view"></div>');
    old.replaceWith(view);
    if (!same) scroller.scrollTop = 0;
    pageOpts = null;
    try {
      switch (parts[0]) {
        case 'search': await A.views.search(view, parts[1] || '', parts[2] || 'all'); break;
        case 'browse': await A.views.browse(view, parts[1], parts[2]); break;
        case 'list': await A.views.list(view, parts[1]); break;
        case 'library': await A.views.library(view); break;
        case 'podcasts': await A.views.podcasts(view); break;
        case 'podcast': await A.views.podcast(view, parts[1]); break;
        default: await A.views.home(view);
      }
    } catch (e) { console.error(e); }
    if (t !== token) return;
    if (same) scroller.scrollTop = keep;
    else if (restore && scrolls.has(keyOf())) scroller.scrollTop = scrolls.get(keyOf());
    syncTopbar();
  }

  // MARK: - Barra in alto (pulsanti di vetro, titolo piccolo quando si scorre)

  let pageOpts = null;
  /** Le pagine dichiarano titolo e pulsanti: { title, left: [...], right: [...] } con { icon | text, title, action(btn) }. */
  A.page = (opts) => {
    pageOpts = opts;
    const left = topbar.querySelector('.left');
    const right = topbar.querySelector('.right');
    left.innerHTML = '';
    right.innerHTML = '';
    if (stacks[tab].length > 1) {
      const b = A.h(`<button class="circle-btn glass interactive" title="Indietro (Alt+←)" aria-label="Indietro">${I('chevronLeft')}</button>`);
      b.onclick = () => A.back();
      left.appendChild(b);
    }
    const make = (it) => {
      const b = A.h(`<button class="circle-btn glass interactive${it.text ? ' text' : ''}" title="${esc(it.title || it.text || '')}" aria-label="${esc(it.title || it.text || '')}">${it.text ? `<span style="position:relative;${it.strong ? 'color:var(--tint)' : ''}">${esc(it.text)}</span>` : I(it.icon)}</button>`);
      b.onclick = () => it.action(b);
      return b;
    };
    (opts.left || []).forEach((it) => left.appendChild(make(it)));
    (opts.right || []).forEach((it) => right.appendChild(make(it)));
    if (updateReady) right.prepend(updatePill());
    topbar.querySelector('.inline-title').textContent = opts.title || '';
  };
  const syncTopbar = () => topbar.classList.toggle('scrolled', scroller.scrollTop > 46);
  scroller.addEventListener('scroll', syncTopbar, { passive: true });

  // Link interni ovunque nell'interfaccia.
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-go]');
    if (!a || e.target.closest('.play, .more')) return;
    if (a.closest('.np')) closePlayer();
    e.preventDefault();
    A.go(a.dataset.go);
  });
  A.bindItems(scroller);
  document.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => A.tab(b.dataset.tab); });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 3) { e.preventDefault(); A.back(); }
  });

  // MARK: - Mini player (sopra la barra delle schede)

  const mini = $('.mini');
  const miniToggle = mini.querySelector('[data-mini=toggle]');
  const miniNext = mini.querySelector('[data-mini=next]');
  const miniLine = mini.querySelector('.line i');
  mini.addEventListener('click', (e) => {
    if (e.target.closest('[data-mini=toggle]')) { P.toggle(); return; }
    if (e.target.closest('[data-mini=next]')) { if (P.isPodcast(P.current)) P.skip(30); else P.next(); return; }
    openPlayer();
  });
  mini.addEventListener('contextmenu', (e) => { e.preventDefault(); if (P.current) A.trackMenu(P.current, e.clientX, e.clientY - 300); });

  let miniId = null;
  function renderMini() {
    const t = P.current;
    mini.hidden = !t;
    if (!t) return;
    if (t.id !== miniId) {
      miniId = t.id;
      mini.querySelector('img').src = A.art(t.thumbnail, 120) || 'data:,';
      mini.querySelector('.t').textContent = t.title;
      mini.querySelector('.s').textContent = t.artist || '';
    }
    miniToggle.innerHTML = P.loading ? '<div class="spinner small"></div>' : I(P.playing ? 'pause' : 'play');
    miniNext.innerHTML = I(P.isPodcast(t) ? 'fwd30' : 'next');
  }

  // MARK: - Player a tutto schermo (NowPlayingView)

  const np = $('.np');
  const npArt = np.querySelector('.art');
  const npBg = np.querySelector('.bg img');
  const seek = np.querySelector('.seek');
  const vol = np.querySelector('.vol');
  const [tNow, tLeft] = np.querySelectorAll('.times span');
  let scrub = null;

  const openPlayer = () => {
    if (!P.current) return;
    np.classList.add('open');
    np.setAttribute('aria-hidden', 'false');
    renderPlayer(true);
  };
  const closePlayer = () => {
    np.classList.remove('open');
    np.style.transform = '';
    np.setAttribute('aria-hidden', 'true');
  };
  A.openPlayer = openPlayer;
  A.closePlayer = closePlayer;

  np.querySelector('[data-np=close]').innerHTML = I('chevronDown');
  np.addEventListener('click', (e) => {
    const b = e.target.closest('[data-np]');
    if (!b) return;
    const t = P.current;
    switch (b.dataset.np) {
      case 'close': closePlayer(); break;
      case 'toggle': P.toggle(); break;
      case 'prev': if (P.isPodcast(t)) P.skip(-15); else P.prev(); break;
      case 'next': if (P.isPodcast(t)) P.skip(30); else P.next(); break;
      case 'shuffle': P.toggleShuffle(); break;
      case 'repeat': P.cycleRepeat(); break;
      case 'like': if (t) S.toggleLike(t); break;
      case 'mute': P.toggleMute(); break;
      case 'queue': A.openQueue(); break;
      case 'lyrics': toggleLyrics(); break;
      case 'sleep': {
        const r = b.getBoundingClientRect();
        const cur = P.sleep;
        const items = [];
        if (cur.on) items.push({ label: 'Spegni il timer', danger: true, action: () => P.setSleep(null) });
        items.push({ label: 'Alla fine del brano', checked: cur.atTrackEnd, action: () => P.setSleep('track') });
        for (const m of [5, 10, 15, 30, 45, 60, 90]) items.push({ label: m < 60 ? `${m} minuti` : m === 60 ? '1 ora' : '1 ora e 30', action: () => P.setSleep(m) });
        A.menu(items, r.left - 60, r.top - (items.length * 36 + 24));
        break;
      }
      case 'speed': {
        const r = b.getBoundingClientRect();
        A.menu([0.75, 1, 1.25, 1.5, 1.75, 2].map((v) => ({ label: String(v).replace('.', ',') + '×', checked: Math.abs(P.speed - v) < 0.01, action: () => P.setSpeed(v) })), r.left, r.top - 290);
        break;
      }
    }
  });

  A.slider(seek, {
    onInput: (f) => { scrub = f * (P.duration || 0); renderTime(); },
    onCommit: (f) => { P.seek(f * (P.duration || 0)); scrub = null; },
  });
  A.slider(vol, { onInput: (f) => P.setVolume(f) });

  // Trascinando verso il basso il player scende con il mouse; oltre una soglia si chiude (come su iPhone).
  (() => {
    let y0 = null, dy = 0, t0 = 0;
    np.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button, .seek, .vol, a, .controls')) return;
      y0 = e.clientY; dy = 0; t0 = performance.now();
      np.setPointerCapture(e.pointerId);
    });
    np.addEventListener('pointermove', (e) => {
      if (y0 == null) return;
      dy = Math.max(0, e.clientY - y0);
      if (dy > 6) { np.classList.add('dragging'); np.style.transform = `translateY(${dy}px)`; }
    });
    const end = () => {
      if (y0 == null) return;
      const fast = dy / Math.max(1, performance.now() - t0) > 0.8;
      np.classList.remove('dragging');
      y0 = null;
      if (dy > 160 || (fast && dy > 40)) closePlayer(); else np.style.transform = '';
    };
    np.addEventListener('pointerup', end);
    np.addEventListener('pointercancel', end);
  })();

  // MARK: - Testo del brano (LRCLIB), al posto della copertina

  const lyr = np.querySelector('.lyrics');
  let lyricsOn = (() => { try { return localStorage.getItem('armonia.lyrics') === '1'; } catch { return false; } })();
  let lyrId = null, lyrData = null, lyrCur = -1, lyrUserScroll = 0;

  function toggleLyrics() {
    lyricsOn = !lyricsOn;
    try { localStorage.setItem('armonia.lyrics', lyricsOn ? '1' : '0'); } catch { /* si ignora */ }
    renderPlayer(true);
  }
  A.toggleLyrics = toggleLyrics;

  const lyrMsg = (icon, title, sub, retry) => {
    lyr.className = 'lyrics';
    lyr.innerHTML = `<div class="msg"><span class="ic">${I(icon)}</span><b>${esc(title)}</b><span>${esc(sub)}</span>${retry ? '<button data-retry>Riprova</button>' : ''}</div>`;
  };

  async function loadLyrics(t) {
    lyrId = t.id; lyrData = null; lyrCur = -1;
    lyr.className = 'lyrics';
    lyr.innerHTML = '<div class="msg"><div class="spinner"></div></div>';
    try {
      const l = await A.lyrics(t, P.duration);
      if (lyrId !== t.id) return;
      lyrData = l;
      if (!l) return lyrMsg('quote', 'Testo non disponibile', 'LRCLIB non ha il testo di questo brano.');
      if (l.instrumental) return lyrMsg('note', 'Brano strumentale', 'Questo brano non ha testo.');
      lyr.className = 'lyrics' + (l.synced ? '' : ' plain');
      lyr.innerHTML = l.lines.map((x, i) => `<p class="ln" data-i="${i}">${esc(x.text) || '♪'}</p>`).join('');
      lyr.scrollTop = 0;
      syncLyrics(true);
    } catch {
      if (lyrId !== t.id) return;
      lyrId = null;
      lyrMsg('quote', 'Testo non caricato', 'Controlla la connessione.', true);
    }
  }

  lyr.addEventListener('click', (e) => {
    if (e.target.closest('[data-retry]')) { if (P.current) loadLyrics(P.current); return; }
    const ln = e.target.closest('.ln');
    if (!ln || !lyrData || !lyrData.synced) return;
    const x = lyrData.lines[+ln.dataset.i];
    if (x && x.time != null) { P.seek(x.time); lyrUserScroll = 0; }
  });
  // Se l'utente scorre a mano, per qualche secondo il testo non torna da solo alla riga attuale.
  lyr.addEventListener('wheel', () => { lyrUserScroll = performance.now(); }, { passive: true });

  function syncLyrics(jump = false) {
    if (!lyricsOn || lyr.hidden || !lyrData || !lyrData.synced) return;
    const t = (P.time || 0) + 0.25;
    let i = -1;
    for (let k = 0; k < lyrData.lines.length; k++) { if (lyrData.lines[k].time <= t) i = k; else break; }
    if (i === lyrCur && !jump) return;
    const prev = lyr.querySelector('.ln.on');
    if (prev) prev.classList.remove('on');
    lyrCur = i;
    const el = i >= 0 ? lyr.children[i] : null;
    if (el) el.classList.add('on');
    if (performance.now() - lyrUserScroll < 4000) return;
    const top = el ? el.offsetTop - lyr.clientHeight * 0.3 : 0;
    lyr.scrollTo({ top: Math.max(0, top), behavior: jump ? 'auto' : 'smooth' });
  }

  function renderSleep() {
    const b = np.querySelector('[data-np=sleep]');
    const sl = P.sleep;
    b.classList.toggle('on', sl.on);
    b.querySelector('.left').textContent = sl.remaining ? A.fmt(Math.ceil(sl.remaining)) : '';
  }
  np.querySelector('[data-np=sleep] .ic').innerHTML = I('moon');
  setInterval(() => { if (np.classList.contains('open') && P.sleep.remaining) renderSleep(); }, 1000);

  // Avviso "In riproduzione" (come Spotify) quando cambia brano e Armonia non è in primo piano.
  let toastId;
  P.on(() => {
    const t = P.current;
    const id = t ? t.id : null;
    if (id === toastId) return;
    const first = toastId === undefined;
    toastId = id;
    if (first || !t || S.settings.trackToast === false || !window.armonia || !window.armonia.toast) return;
    if (document.hasFocus() && !document.hidden) return;
    window.armonia.toast({ title: t.title || '', artist: t.artist || '', art: t.thumbnail ? A.art(t.thumbnail, 120) : null }).catch(() => {});
  });

  let npId = null;
  function renderPlayer(force = false) {
    const t = P.current;
    if (!t) { closePlayer(); return; }
    if (!np.classList.contains('open') && !force) return;
    if (t.id !== npId) {
      npId = t.id;
      npArt.src = A.art(t.thumbnail, 1000) || 'data:,';
      npBg.src = A.art(t.thumbnail, 200) || 'data:,';
      np.querySelector('.info .t').textContent = t.title;
      np.querySelector('.info .s').innerHTML = A.artistLink(t);
    }
    np.classList.toggle('paused', !P.playing && !P.loading);
    const liked = S.isLiked(t.id);
    const heart = np.querySelector('[data-np=like]');
    heart.innerHTML = I(liked ? 'heartFill' : 'heart');
    heart.classList.toggle('on', liked);
    const pod = P.isPodcast(t);
    np.querySelector('[data-np=toggle]').innerHTML = P.loading ? '<div class="spinner"></div>' : `<span style="position:relative;display:grid">${I(P.playing ? 'pause' : 'play')}</span>`;
    np.querySelector('[data-np=prev]').innerHTML = pod ? `${I('back15')}<small>15</small>` : I('prev');
    np.querySelector('[data-np=next]').innerHTML = pod ? `${I('fwd30')}<small>30</small>` : I('next');
    const sh = np.querySelector('[data-np=shuffle]');
    const rp = np.querySelector('[data-np=repeat]');
    sh.style.visibility = rp.style.visibility = pod ? 'hidden' : 'visible';
    sh.innerHTML = I('shuffle');
    sh.classList.toggle('on', S.settings.shuffle);
    rp.innerHTML = I(S.settings.repeat === 'one' ? 'repeatOne' : 'repeat');
    rp.classList.toggle('on', S.settings.repeat !== 'off');
    const q = np.querySelector('.quality');
    q.hidden = !P.label;
    q.querySelector('span').textContent = P.label || '';
    const err = np.querySelector('.err');
    err.hidden = !P.error;
    err.textContent = P.error || '';
    const speed = np.querySelector('[data-np=speed]');
    speed.hidden = !pod;
    speed.querySelector('span').textContent = String(P.speed).replace('.', ',') + '×';
    np.querySelector('[data-np=queue]').innerHTML = I('queue');
    const showLyr = lyricsOn && !pod;
    const lb = np.querySelector('[data-np=lyrics]');
    lb.hidden = pod;
    lb.innerHTML = I(showLyr ? 'quoteFill' : 'quote');
    lb.classList.toggle('on', showLyr);
    npArt.hidden = showLyr;
    lyr.hidden = !showLyr;
    if (showLyr && lyrId !== t.id) loadLyrics(t);
    renderSleep();
    const v = P.volume;
    np.querySelector('[data-np=mute]').innerHTML = I(v === 0 ? 'mute' : v < 0.5 ? 'volumeLow' : 'volume');
    A.setBar(vol, v);
    renderTime();
  }

  function renderTime() {
    const d = P.duration || 0;
    const t = scrub != null ? scrub : (P.time || P.pendingSeek || 0);
    const f = d ? Math.min(1, t / d) : 0;
    miniLine.style.width = f * 100 + '%';
    if (!np.classList.contains('open')) return;
    seek.querySelector('.fill').style.width = f * 100 + '%';
    tNow.textContent = A.fmt(t);
    tLeft.textContent = d ? '-' + A.fmt(d - t) : ((P.current && P.current.duration) || '');
    syncLyrics();
  }

  P.on(() => {
    renderMini();
    renderPlayer();
    A.refreshPlaying();
  });
  P.onTime(renderTime);

  S.on((what) => {
    if (what === 'liked') {
      renderPlayer();
      if (top() === '#/list/liked' || top() === '#/library' || top() === '#/home') A.route();
    }
    if (what === 'settings') renderPlayer();
    if ((what === 'downloads' || what === 'locals') && (top().startsWith('#/list/') || top() === '#/library')) A.route();
    if (what === 'playlists' && top() === '#/library') A.route();
  });
  // Avanzamento dei download nelle righe senza ridisegnare la pagina.
  A.downloads.on(() => {
    document.querySelectorAll('.trk[data-id], .ep[data-id]').forEach((row) => {
      const dl = row.querySelector('.dl');
      const html = A.dlBadge({ id: row.dataset.id });
      if (dl && dl.outerHTML === html) return;
      if (dl) dl.outerHTML = html || '<span></span>';
      else if (html) { const more = row.querySelector('.more'); if (more) more.insertAdjacentHTML('beforebegin', html); }
    });
  });

  // MARK: - Scorciatoie da tastiera

  document.addEventListener('keydown', (e) => {
    const typing = e.target.closest('input, textarea, [contenteditable]');
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && (e.key === 'k' || e.key === 'f' || e.key === 'l')) { e.preventDefault(); A.tab('search'); setTimeout(() => { const i = document.querySelector('.view .search-field input'); if (i) { i.focus(); i.select(); } }, 50); return; }
    if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); A.back(); return; }
    if (e.key === 'Escape' && np.classList.contains('open') && !document.querySelector('.sheet-bg, .menu')) { closePlayer(); return; }
    if (typing || document.querySelector('.sheet-bg')) return;
    if (e.code === 'Space') { e.preventDefault(); P.toggle(); }
    else if (ctrl && e.key === 'ArrowRight') { e.preventDefault(); P.next(); }
    else if (ctrl && e.key === 'ArrowLeft') { e.preventDefault(); P.prev(); }
    else if (ctrl && e.key === 'ArrowUp') { e.preventDefault(); P.setVolume(P.volume + 0.1); }
    else if (ctrl && e.key === 'ArrowDown') { e.preventDefault(); P.setVolume(P.volume - 0.1); }
    else if (e.shiftKey && e.key === 'ArrowRight') P.seek(P.time + 10);
    else if (e.shiftKey && e.key === 'ArrowLeft') P.seek(P.time - 10);
    else if (ctrl && e.key === 's') { e.preventDefault(); P.toggleShuffle(); }
    else if (ctrl && e.key === 'r') { e.preventDefault(); P.cycleRepeat(); }
    else if (ctrl && e.key === 'n') { e.preventDefault(); A.newPlaylist(); }
    else if (ctrl && e.key === 'i') { e.preventDefault(); A.openSpotifyImport(); }
    else if (ctrl && e.key === ',') { e.preventDefault(); A.openSettings(); }
    else if (ctrl && e.key === '1') { e.preventDefault(); A.tab('home'); }
    else if (ctrl && e.key === '2') { e.preventDefault(); A.tab('podcast'); }
    else if (ctrl && e.key === '3') { e.preventDefault(); A.tab('library'); }
    else if (!ctrl && (e.key === 'l' || e.key === 'L') && np.classList.contains('open')) toggleLyrics();
    else if (e.key === 'Enter' && P.current && !np.classList.contains('open') && e.target === document.body) openPlayer();
  });

  // MARK: - Finestra (barra del titolo disegnata dall'app)

  if (A.windowControls) {
    const wc = A.windowControls;
    const maxBtn = $('[data-win=max]');
    const syncMax = async () => {
      const on = await wc.isMaximized().catch(() => false);
      maxBtn.innerHTML = on ? WIN_ICONS.restore : WIN_ICONS.max;
      maxBtn.title = on ? 'Ripristina' : 'Ingrandisci';
    };
    $('[data-win=min]').innerHTML = WIN_ICONS.min;
    $('[data-win=close]').innerHTML = WIN_ICONS.close;
    $('[data-win=min]').onclick = () => wc.minimize();
    maxBtn.onclick = () => wc.toggleMaximize();
    $('[data-win=close]').onclick = () => wc.close();
    wc.onResize(syncMax);
    syncMax();
  } else {
    $('.win-controls').remove();
  }

  // Niente menu del browser (Indietro, Ricarica…) fuori dai campi di testo.
  document.addEventListener('contextmenu', (e) => {
    if (!e.defaultPrevented && !e.target.closest('input, textarea')) e.preventDefault();
  });
  // Niente ricarica o zoom del browser.
  document.addEventListener('keydown', (e) => {
    if (e.key === 'F5' || (e.ctrlKey && ['+', '-', '=', '0', 'p', 'u', 'g'].includes(e.key.toLowerCase())) || (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'r')) e.preventDefault();
  });
  document.addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });

  // MARK: - Aggiornamenti

  let updateReady = null;
  const updatePill = () => {
    const b = A.h(`<button class="update-pill glass tinted interactive"><span>Riavvia per aggiornare</span></button>`);
    b.onclick = () => window.armonia && window.armonia.installUpdate();
    return b;
  };
  if (window.armonia) {
    window.armonia.onUpdate((u) => {
      const label = document.querySelector('[data-upd]');
      const msg = {
        checking: 'Ricerca in corso…',
        downloading: `Download della versione ${u.version || 'nuova'}… ${u.percent ? Math.round(u.percent) + '%' : ''}`,
        none: 'Hai già l\'ultima versione.',
        ready: `Versione ${u.version || 'nuova'} pronta: riavvia per installarla.`,
        error: 'Non è stato possibile controllare gli aggiornamenti. Riprova più tardi.',
      }[u.state];
      if (label && msg) label.textContent = msg;
      if (u.state === 'ready' && !updateReady) {
        updateReady = u.version || true;
        topbar.querySelector('.right').prepend(updatePill());
      }
    });
  }

  // MARK: - Libreria della versione precedente (solo al primo avvio)

  async function importLegacy() {
    try {
      if (localStorage.getItem('armonia.migrated')) return;
      localStorage.setItem('armonia.migrated', '1');
      if (S.data.liked.length || S.data.playlists.length || !window.armonia || !window.armonia.legacyLibrary) return;
      const old = await window.armonia.legacyLibrary();
      if (!old || !old.library) return;
      localStorage.setItem('armonia.library.v1', old.library);
      if (old.session) localStorage.setItem('armonia.session.v1', old.session);
      localStorage.setItem('armonia.migratedToast', '1');
      location.reload();
    } catch { /* si parte con una libreria vuota */ }
  }
  importLegacy();
  if (localStorage.getItem('armonia.migratedToast')) {
    localStorage.removeItem('armonia.migratedToast');
    setTimeout(() => A.toast('Preferiti, playlist e cronologia sono stati trasferiti dalla versione precedente'), 800);
  }

  // MARK: - Avvio

  A.applyIcon(S.settings.appIcon);
  P.restore();
  renderMini();
  render(false);
})();
