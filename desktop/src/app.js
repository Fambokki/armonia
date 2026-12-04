'use strict';
// Avvio dell'interfaccia: navigazione, libreria laterale, barra in alto, barra del player, scorciatoie.
(() => {
  const S = A.store;
  const P = A.player;
  const esc = A.esc;
  const I = A.icon;
  const $ = (s) => document.querySelector(s);
  const WIN_ICONS = {
    min: '<svg viewBox="0 0 10 10" width="10" height="10"><path d="M0 5h10" stroke="currentColor" stroke-width="1"/></svg>',
    max: '<svg viewBox="0 0 10 10" width="10" height="10"><rect x=".5" y=".5" width="9" height="9" fill="none" stroke="currentColor" stroke-width="1"/></svg>',
    restore: '<svg viewBox="0 0 10 10" width="10" height="10"><path d="M2.5 2.5V.5h7v7h-2M.5 2.5h7v7h-7z" fill="none" stroke="currentColor" stroke-width="1"/></svg>',
    close: '<svg viewBox="0 0 10 10" width="10" height="10"><path d="M.5.5l9 9M9.5.5l-9 9" stroke="currentColor" stroke-width="1.1"/></svg>',
  };

  // Icone fisse dell'interfaccia.
  const fixed = { '[data-nav=back]': 'back', '[data-nav=forward]': 'forward', '[data-nav=home]': 'home', '[data-settings]': 'settings',
    '[data-new-playlist]': 'plus', '[data-p=prev]': 'prev', '[data-p=next]': 'next', '[data-p=shuffle]': 'shuffle', '[data-queue]': 'queue', '[data-mark]': 'mark' };
  for (const [sel, name] of Object.entries(fixed)) document.querySelector(sel).innerHTML = I(name);
  document.querySelectorAll('[data-icon]').forEach((el) => { el.outerHTML = I(el.dataset.icon); });

  const app = $('.app');
  const scroller = $('.scroller');
  const queuePanel = $('.queue-panel');

  // MARK: - Navigazione

  const stack = [];
  let pos = -1;
  const scrolls = new Map();
  let currentHash = null;
  let renderToken = 0;

  A.go = (hash) => { if (location.hash === hash) A.route(); else location.hash = hash; };
  A.search = (q) => { q = (q || '').trim(); if (q) A.go('#/search/' + encodeURIComponent(q)); };

  window.addEventListener('hashchange', () => {
    const h = location.hash || '#/home';
    if (stack[pos - 1] === h) pos--;
    else if (stack[pos + 1] === h) pos++;
    else { stack.splice(pos + 1); stack.push(h); pos = stack.length - 1; }
    A.route(true);
  });

  A.route = async (restoreScroll = false) => {
    const hash = location.hash || '#/home';
    if (currentHash) scrolls.set(currentHash, scroller.scrollTop);
    const same = hash === currentHash;
    const keep = same ? scroller.scrollTop : 0;
    currentHash = hash;
    const parts = hash.slice(2).split('/').map((x) => { try { return decodeURIComponent(x); } catch { return x; } });
    const old = scroller.querySelector('.view');
    if (old && old._cleanup) old._cleanup();
    if (!same) A.resetRegistry();
    const view = A.h('<div class="view"></div>');
    if (old) old.replaceWith(view); else scroller.appendChild(view);
    if (!same) scroller.scrollTop = 0;
    updateChrome(parts[0]);
    const token = ++renderToken;
    try {
      switch (parts[0]) {
        case 'search': await A.views.search(view, parts[1] || '', parts[2] || 'all'); break;
        case 'browse': await A.views.browse(view, parts[1], parts[2]); break;
        case 'liked': await A.views.liked(view); break;
        case 'recents': await A.views.recents(view); break;
        case 'playlist': await A.views.playlist(view, parts[1]); break;
        default: await A.views.home(view);
      }
    } catch (e) { console.error(e); }
    if (token !== renderToken) return;
    if (same) scroller.scrollTop = keep;
    else if (restoreScroll && scrolls.has(hash)) scroller.scrollTop = scrolls.get(hash);
  };

  function updateChrome(name) {
    $('[data-nav=back]').disabled = pos <= 0;
    $('[data-nav=forward]').disabled = pos >= stack.length - 1;
    $('[data-nav=home]').classList.toggle('active', name === 'home' || !name);
    const input = $('.searchbox input');
    if (name === 'search') {
      const q = decodeURIComponent((location.hash.split('/')[2]) || '');
      if (document.activeElement !== input) input.value = q;
    }
    renderSide();
  }

  // Link interni ovunque nell'interfaccia.
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-go]');
    if (!a || e.target.closest('.play-fab, .more, .heart')) return;
    e.preventDefault();
    A.go(a.dataset.go);
  });
  A.bindItems(scroller);

  // MARK: - Barra in alto

  $('[data-nav=back]').onclick = () => history.back();
  $('[data-nav=forward]').onclick = () => history.forward();
  $('[data-nav=home]').onclick = () => A.go('#/home');
  $('[data-settings]').onclick = () => A.openSettings();
  window.addEventListener('mouseup', (e) => {
    if (e.button === 3) { e.preventDefault(); history.back(); }
    if (e.button === 4) { e.preventDefault(); history.forward(); }
  });

  // Ricerca con suggerimenti
  const box = $('.searchbox');
  const input = box.querySelector('input');
  let sugg = null, suggTimer = null, sel = -1, lastQ = '';
  const closeSugg = () => { if (sugg) { sugg.remove(); sugg = null; } sel = -1; };
  const showSugg = (list) => {
    closeSugg();
    if (!list.length || document.activeElement !== input) return;
    sugg = A.h(`<div class="suggest" role="listbox">${list.map((s) => `<button role="option" data-s="${esc(s)}">${I('search')}<span>${esc(s)}</span></button>`).join('')}</div>`);
    sugg.addEventListener('mousedown', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      e.preventDefault();
      input.value = b.dataset.s;
      closeSugg();
      A.search(b.dataset.s);
      input.blur();
    });
    box.appendChild(sugg);
  };
  input.addEventListener('input', () => {
    const q = input.value.trim();
    clearTimeout(suggTimer);
    if (!q) { closeSugg(); showSugg(S.data.searches.slice(0, 6)); return; }
    suggTimer = setTimeout(async () => {
      lastQ = q;
      const list = await A.api('suggestions', q).catch(() => []);
      if (lastQ === q) showSugg(list);
    }, 160);
  });
  input.addEventListener('focus', () => { if (!input.value.trim()) showSugg(S.data.searches.slice(0, 6)); if (!location.hash.startsWith('#/search')) A.go('#/search'); });
  input.addEventListener('blur', () => setTimeout(closeSugg, 120));
  input.addEventListener('keydown', (e) => {
    const btns = sugg ? [...sugg.querySelectorAll('button')] : [];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!btns.length) return;
      e.preventDefault();
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length;
      btns.forEach((b, i) => b.classList.toggle('sel', i === sel));
      input.value = btns[sel].dataset.s;
    } else if (e.key === 'Enter') {
      closeSugg();
      A.search(input.value);
    } else if (e.key === 'Escape') {
      closeSugg();
      input.blur();
    }
  });

  // MARK: - Libreria laterale

  let sideFilter = 'all';
  function renderSide() {
    const list = $('.side-list');
    const hash = location.hash || '#/home';
    const rows = [];
    const item = (go, coverHTML, name, meta) => `<div class="lib-item${hash === go ? ' active' : ''}${P.current && P.context === go ? ' playing' : ''}" data-go="${esc(go)}" title="${esc(name)}">
      ${coverHTML}<div style="min-width:0"><div class="name">${esc(name)}</div><div class="meta">${meta}</div></div></div>`;
    if (sideFilter !== 'mine') {
      rows.push(item('#/liked', `<div class="cover liked-tile">${I('heartFill')}</div>`, 'Brani che ti piacciono', `Playlist • ${S.data.liked.length} brani`));
      rows.push(item('#/recents', `<div class="cover recent-tile">${I('clock')}</div>`, 'Ascoltati di recente', `Cronologia • ${S.data.recents.length} brani`));
    }
    for (const p of S.data.playlists) {
      const th = p.tracks[0] && p.tracks[0].thumbnail;
      rows.push(item('#/playlist/' + p.id, A.coverHTML(th, '', 96), p.name, `Playlist • ${p.tracks.length} ${p.tracks.length === 1 ? 'brano' : 'brani'}`));
    }
    if (sideFilter === 'mine' && !S.data.playlists.length) {
      rows.push('<div class="empty" style="padding:30px 12px"><div>Non hai ancora creato playlist.</div><button class="btn-white" data-new style="height:40px;padding:0 20px">Crea playlist</button><button class="btn-outline" data-import style="margin-top:12px">Importa da Spotify</button></div>');
    }
    list.innerHTML = rows.join('');
    $('.side .chips').innerHTML = `<button class="chip${sideFilter === 'mine' ? ' on' : ''}" data-f="mine">Le mie playlist</button>`;
  }
  $('.side .chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-f]');
    if (!b) return;
    sideFilter = sideFilter === b.dataset.f ? 'all' : b.dataset.f;
    renderSide();
  });
  $('.side-list').addEventListener('click', (e) => {
    if (e.target.closest('[data-new]')) A.newPlaylist();
    if (e.target.closest('[data-import]')) A.openSpotifyImport();
  });
  $('.side-list').addEventListener('contextmenu', (e) => {
    const el = e.target.closest('.lib-item');
    if (!el) return;
    e.preventDefault();
    const go = el.dataset.go;
    const key = go === '#/liked' ? 'liked' : go === '#/recents' ? 'recents' : go.split('/')[2];
    const p = S.playlist(key);
    const items = [
      { label: 'Riproduci', icon: 'play', action: () => A.playLocal(key) },
      { label: 'Riproduci in ordine casuale', icon: 'shuffle', action: () => A.playLocal(key, true) },
    ];
    if (p) items.push('sep', { label: 'Rinomina', icon: 'edit', action: () => A.renamePlaylistAsk(p) }, { label: 'Elimina', icon: 'trash', action: () => A.deletePlaylistAsk(p) });
    A.menu(items, e.clientX, e.clientY);
  });
  $('[data-new-playlist]').onclick = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    A.menu([
      { label: 'Crea playlist', icon: 'plus', action: () => A.newPlaylist() },
      { label: 'Importa da Spotify', icon: 'addQueue', action: () => A.openSpotifyImport() },
    ], r.left, r.bottom + 6);
  };
  $('[data-compact]').onclick = () => {
    S.setting('sideCompact', !S.settings.sideCompact);
    app.classList.toggle('compact-side', S.settings.sideCompact);
  };
  app.classList.toggle('compact-side', S.settings.sideCompact);

  // MARK: - Pannello coda

  A.toggleQueue = (open = !S.settings.queueOpen) => {
    S.setting('queueOpen', open);
    app.classList.toggle('with-queue', open);
    $('[data-queue]').classList.toggle('on', open);
    if (open) A.renderQueuePanel(queuePanel);
  };
  app.classList.toggle('with-queue', S.settings.queueOpen);
  $('[data-queue]').classList.toggle('on', S.settings.queueOpen);

  // MARK: - Barra del player

  const nowEl = $('.now');
  const playBtn = $('[data-p=toggle]');
  const progBar = $('.progress .bar');
  const volBar = $('.vol .bar');
  const [elapsed, remaining] = $('.progress').querySelectorAll('span');
  let dragging = false;

  $('[data-p=prev]').onclick = () => P.prev();
  $('[data-p=next]').onclick = () => P.next();
  playBtn.onclick = () => P.toggle();
  $('[data-p=shuffle]').onclick = () => P.toggleShuffle();
  $('[data-p=repeat]').onclick = () => P.cycleRepeat();
  $('[data-queue]').onclick = () => A.toggleQueue();
  $('[data-mute]').onclick = () => P.toggleMute();

  A.slider(progBar, {
    onInput: (f) => { dragging = true; A.setBar(progBar, f); elapsed.textContent = A.fmt(f * (P.duration || 0)); },
    onCommit: (f) => { dragging = false; P.seek(f * (P.duration || 0)); },
  });
  A.slider(volBar, { onInput: (f) => { P.setVolume(f); } });

  let nowId = null;
  function renderNow() {
    const t = P.current;
    if ((t && t.id) === nowId && nowEl.childElementCount) { updateHeart(); return; }
    nowId = t && t.id;
    if (!t) { nowEl.innerHTML = ''; return; }
    nowEl.innerHTML = `${A.coverHTML(t.thumbnail, '', 120)}<div class="txt"><div class="n" title="${esc(t.title)}">${esc(t.title)}</div>
      <div class="a">${t.artistId ? `<a data-go="${esc(A.browseHash({ browseId: t.artistId, title: t.artist }))}">${esc(t.artist)}</a>` : esc(t.artist || '')}</div></div>
      <button class="heart" title="Brani che ti piacciono"></button>`;
    nowEl.querySelector('.cover').onclick = () => A.toggleQueue(true) || A.renderQueuePanel(queuePanel, 'now');
    nowEl.querySelector('.n').onclick = () => { if (P.context && P.context.startsWith('#/')) A.go(P.context); };
    nowEl.querySelector('.heart').onclick = () => S.toggleLike(P.current);
    nowEl.oncontextmenu = (e) => { e.preventDefault(); A.trackMenu(P.current, e.clientX, e.clientY); };
    updateHeart();
  }
  function updateHeart() {
    const h = nowEl.querySelector('.heart');
    if (!h || !P.current) return;
    const on = S.isLiked(P.current.id);
    h.classList.toggle('on', on);
    h.innerHTML = I(on ? 'heartFill' : 'heart');
  }

  function renderControls() {
    playBtn.innerHTML = P.loading && P.current ? '<div class="spinner"></div>' : I(P.playing ? 'pause' : 'play');
    playBtn.title = P.playing ? 'Pausa' : 'Riproduci';
    const sh = $('[data-p=shuffle]');
    sh.classList.toggle('on', S.settings.shuffle);
    sh.title = S.settings.shuffle ? 'Disattiva riproduzione casuale' : 'Attiva riproduzione casuale';
    const rp = $('[data-p=repeat]');
    rp.classList.toggle('on', S.settings.repeat !== 'off');
    rp.innerHTML = I(S.settings.repeat === 'one' ? 'repeatOne' : 'repeat');
    rp.title = { off: 'Attiva ripetizione', all: 'Ripeti un brano', one: 'Disattiva ripetizione' }[S.settings.repeat];
    const q = $('.quality');
    q.textContent = P.error ? 'Errore' : P.label || '';
    q.style.visibility = P.current && (P.label || P.error) ? 'visible' : 'hidden';
    q.title = P.error || 'Formato audio in riproduzione';
    const v = P.volume;
    $('[data-mute]').innerHTML = I(v === 0 ? 'mute' : v < 0.5 ? 'volumeLow' : 'volume');
    A.setBar(volBar, v);
  }

  function renderTime() {
    if (dragging) return;
    const d = P.duration || 0;
    const t = P.time || P.pendingSeek || 0;
    A.setBar(progBar, d ? t / d : 0);
    elapsed.textContent = A.fmt(t);
    remaining.textContent = A.fmt(d);
  }

  let lastQueueSig = '';
  P.on(() => {
    renderNow();
    renderControls();
    renderTime();
    A.refreshPlaying();
    document.querySelectorAll('.lib-item').forEach((el) => el.classList.toggle('playing', !!P.current && P.context === el.dataset.go));
    const sig = [P.index, P.queue.length, P.current && P.current.id, P.label, P.queue[P.index + 1] && P.queue[P.index + 1].id].join('|');
    if (S.settings.queueOpen && sig !== lastQueueSig) { lastQueueSig = sig; A.renderQueuePanel(queuePanel); }
  });
  P.onTime(renderTime);

  S.on((what) => {
    if (what === 'playlists') renderSide();
    if (what === 'liked') {
      renderSide();
      updateHeart();
      document.querySelectorAll('.trow[data-id]').forEach((r) => {
        const h = r.querySelector('.heart');
        const on = S.isLiked(r.dataset.id);
        if (h && h.classList.contains('on') !== on) { h.classList.toggle('on', on); h.innerHTML = I(on ? 'heartFill' : 'heart'); }
      });
      if (location.hash === '#/liked') A.route();
    }
    if (what === 'recents' && location.hash === '#/recents') A.route();
    if (what === 'settings') renderControls();
  });

  // MARK: - Scorciatoie da tastiera

  document.addEventListener('keydown', (e) => {
    const typing = e.target.closest('input, textarea, [contenteditable]');
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && (e.key === 'l' || e.key === 'k' || e.key === 'f')) { e.preventDefault(); input.focus(); input.select(); return; }
    if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); history.back(); return; }
    if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); history.forward(); return; }
    if (typing || document.querySelector('.modal-bg')) return;
    if (e.code === 'Space') { e.preventDefault(); P.toggle(); }
    else if (ctrl && e.key === 'ArrowRight') { e.preventDefault(); P.next(); }
    else if (ctrl && e.key === 'ArrowLeft') { e.preventDefault(); P.prev(); }
    else if (ctrl && e.key === 'ArrowUp') { e.preventDefault(); P.setVolume(P.volume + 0.1); }
    else if (ctrl && e.key === 'ArrowDown') { e.preventDefault(); P.setVolume(P.volume - 0.1); }
    else if (e.shiftKey && e.key === 'ArrowRight') { P.seek(P.time + 10); }
    else if (e.shiftKey && e.key === 'ArrowLeft') { P.seek(P.time - 10); }
    else if (ctrl && e.key === 's') { e.preventDefault(); P.toggleShuffle(); }
    else if (ctrl && e.key === 'r') { e.preventDefault(); P.cycleRepeat(); }
    else if (ctrl && e.key === 'n') { e.preventDefault(); A.newPlaylist(); }
    else if (ctrl && e.key === 'i') { e.preventDefault(); A.openSpotifyImport(); }
    else if (ctrl && e.key === ',') { e.preventDefault(); A.openSettings(); }
  });

  // MARK: - Aggiornamenti

  const pill = $('.update-pill');
  pill.onclick = () => window.armonia && window.armonia.installUpdate();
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
      if (u.state === 'ready') { pill.hidden = false; pill.textContent = 'Riavvia per aggiornare'; }
    });
  }

  // MARK: - Finestra (barra del titolo disegnata dall'app)

  if (A.windowControls) {
    const wc = A.windowControls;
    const maxBtn = $('[data-win=max]');
    const syncMax = async () => {
      const on = await wc.isMaximized().catch(() => false);
      maxBtn.innerHTML = on ? WIN_ICONS.restore : WIN_ICONS.max;
      maxBtn.title = on ? 'Ripristina' : 'Ingrandisci';
      app.classList.toggle('maximized', on);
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

  // MARK: - Libreria della versione precedente (solo al primo avvio)

  async function importLegacy() {
    try {
      if (localStorage.getItem('armonia.migrated')) return;
      localStorage.setItem('armonia.migrated', '1');
      if (S.data.liked.length || S.data.playlists.length || !window.armonia.legacyLibrary) return;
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
    setTimeout(() => A.toast('Brani che ti piacciono, playlist e cronologia sono stati trasferiti dalla versione precedente'), 800);
  }

  // MARK: - Avvio

  P.restore();
  renderNow();
  renderControls();
  renderTime();
  if (S.settings.queueOpen) A.renderQueuePanel(queuePanel);
  const start = location.hash || '#/home';
  stack.push(start);
  pos = 0;
  if (!location.hash) history.replaceState(null, '', '#/home');
  A.route();
})();
