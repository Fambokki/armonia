'use strict';
// Strumenti comuni dell'interfaccia: creazione elementi, icone, copertine, menu, avvisi.
window.A = window.A || {};

(() => {
  const ICONS = {
    home: '<path d="M12 3.2 3 10v10.5a.5.5 0 0 0 .5.5H9v-6.5h6V21h5.5a.5.5 0 0 0 .5-.5V10l-9-6.8Z"/>',
    search: '<path d="M10.5 3a7.5 7.5 0 0 1 5.96 12.05l4.25 4.24-1.42 1.42-4.24-4.25A7.5 7.5 0 1 1 10.5 3Zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11Z"/>',
    library: '<path d="M4 3h2v18H4V3Zm5 0h2v18H9V3Zm4.7.6 1.9-.7 6.2 17.6-1.9.7-6.2-17.6Z"/>',
    plus: '<path d="M11 4h2v7h7v2h-7v7h-2v-7H4v-2h7V4Z"/>',
    heart: '<path d="M12 20.3 10.8 19C6.1 14.8 3 12 3 8.6 3 5.8 5.2 3.6 8 3.6c1.6 0 3.1.7 4 1.9a5.1 5.1 0 0 1 4-1.9c2.8 0 5 2.2 5 5 0 3.4-3.1 6.2-7.8 10.4L12 20.3Zm0-2.7c4.4-4 7-6.4 7-9 0-1.7-1.3-3-3-3-1.3 0-2.5.8-3 2h-2c-.5-1.2-1.7-2-3-2-1.7 0-3 1.3-3 3 0 2.6 2.6 5 7 9Z"/>',
    heartFill: '<path d="M12 20.3 10.8 19C6.1 14.8 3 12 3 8.6 3 5.8 5.2 3.6 8 3.6c1.6 0 3.1.7 4 1.9a5.1 5.1 0 0 1 4-1.9c2.8 0 5 2.2 5 5 0 3.4-3.1 6.2-7.8 10.4L12 20.3Z"/>',
    play: '<path d="M7 4.6v14.8a.6.6 0 0 0 .9.5l12-7.4a.6.6 0 0 0 0-1L7.9 4.1a.6.6 0 0 0-.9.5Z"/>',
    pause: '<path d="M6 4h4v16H6V4Zm8 0h4v16h-4V4Z"/>',
    prev: '<path d="M5 4h2v16H5V4Zm14.1.4a.6.6 0 0 1 .9.5v14.2a.6.6 0 0 1-.9.5L8.6 12.5a.6.6 0 0 1 0-1L19.1 4.4Z"/>',
    next: '<path d="M17 4h2v16h-2V4ZM4.9 4.4a.6.6 0 0 0-.9.5v14.2a.6.6 0 0 0 .9.5l10.5-7.1a.6.6 0 0 0 0-1L4.9 4.4Z"/>',
    shuffle: '<path d="M17 3.6 21.4 7 17 10.4V8h-1.4c-1.2 0-2.3.6-3 1.6l-1 1.5-1.2-1.7 1-1.4A5.6 5.6 0 0 1 15.6 6H17V3.6ZM2 6h2.4c1.8 0 3.5.9 4.6 2.4l3.6 5.1c.7 1 1.8 1.5 3 1.5H17v-2.4L21.4 16 17 19.4V17h-1.4a5.6 5.6 0 0 1-4.6-2.4L7.4 9.5A3.6 3.6 0 0 0 4.4 8H2V6Zm6.9 8.8 1.2 1.7-.5.7A5.6 5.6 0 0 1 5 19.6H2v-2h3c1.2 0 2.3-.6 3-1.6l.9-1.2Z"/>',
    repeat: '<path d="M7 5h10a4 4 0 0 1 4 4v3h-2V9a2 2 0 0 0-2-2H7v2.4L3.6 6 7 2.6V5Zm10 14H7a4 4 0 0 1-4-4v-3h2v3a2 2 0 0 0 2 2h10v-2.4l3.4 3.4-3.4 3.4V19Z"/>',
    repeatOne: '<path d="M7 5h10a4 4 0 0 1 4 4v3h-2V9a2 2 0 0 0-2-2H7v2.4L3.6 6 7 2.6V5Zm10 14H7a4 4 0 0 1-4-4v-3h2v3a2 2 0 0 0 2 2h10v-2.4l3.4 3.4-3.4 3.4V19ZM11 10l1.8-1H14v6h-1.8v-3.9l-1.2.7V10Z"/>',
    queue: '<path d="M3 5h12v2H3V5Zm0 6h12v2H3v-2Zm0 6h8v2H3v-2Zm14-2.5V5h4v2h-2v9.5a2.5 2.5 0 1 1-2-2.45Z"/>',
    nowplaying: '<path d="M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm1 2v14h14V5H5Zm7 2.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9Zm0 2a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z"/>',
    volume: '<path d="M11 4.6v14.8a.6.6 0 0 1-1 .4L5.6 16H3a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1h2.6L10 4.2a.6.6 0 0 1 1 .4Zm4.3 2.6a6.5 6.5 0 0 1 0 9.6l-1.4-1.4a4.5 4.5 0 0 0 0-6.8l1.4-1.4Zm2.9-2.9a10.5 10.5 0 0 1 0 15.4l-1.4-1.4a8.5 8.5 0 0 0 0-12.6l1.4-1.4Z"/>',
    volumeLow: '<path d="M11 4.6v14.8a.6.6 0 0 1-1 .4L5.6 16H3a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1h2.6L10 4.2a.6.6 0 0 1 1 .4Zm4.3 2.6a6.5 6.5 0 0 1 0 9.6l-1.4-1.4a4.5 4.5 0 0 0 0-6.8l1.4-1.4Z"/>',
    mute: '<path d="M11 4.6v14.8a.6.6 0 0 1-1 .4L5.6 16H3a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1h2.6L10 4.2a.6.6 0 0 1 1 .4Zm4.3 4.3 1.4-1.4 2.3 2.3 2.3-2.3 1.4 1.4-2.3 2.3 2.3 2.3-1.4 1.4-2.3-2.3-2.3 2.3-1.4-1.4 2.3-2.3-2.3-2.3Z"/>',
    settings: '<path d="m13.9 2 .5 2.6 1.6.7 2.2-1.5 2.7 2.7-1.5 2.2.7 1.6 2.6.5v3.8l-2.6.5-.7 1.6 1.5 2.2-2.7 2.7-2.2-1.5-1.6.7-.5 2.6h-3.8l-.5-2.6-1.6-.7-2.2 1.5-2.7-2.7 1.5-2.2-.7-1.6L2 13.9v-3.8l2.6-.5.7-1.6-1.5-2.2 2.7-2.7 2.2 1.5 1.6-.7.5-2.6h3.8ZM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"/>',
    back: '<path d="M15.5 4.5 8 12l7.5 7.5-1.4 1.4L5.2 12l8.9-8.9 1.4 1.4Z"/>',
    forward: '<path d="m8.5 4.5 7.5 7.5-7.5 7.5 1.4 1.4 8.9-8.9-8.9-8.9-1.4 1.4Z"/>',
    more: '<path d="M5 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4Zm7 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4Zm7 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z"/>',
    clock: '<path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm0 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm1 3v4.6l3.2 3.2-1.4 1.4L11 12.4V7h2Z"/>',
    note: '<path d="M10 3h11v12.5a3.5 3.5 0 1 1-2-3.16V7h-7v10.5a3.5 3.5 0 1 1-2-3.16V3Zm2 2v0h7V5h-7Z"/>',
    close: '<path d="m5.4 4 6.6 6.6L18.6 4 20 5.4 13.4 12l6.6 6.6-1.4 1.4-6.6-6.6L5.4 20 4 18.6l6.6-6.6L4 5.4 5.4 4Z"/>',
    radio: '<path d="M12 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4Zm-4.95-2.95 1.41 1.41a5 5 0 0 0 0 7.08l-1.41 1.41a7 7 0 0 1 0-9.9Zm9.9 0a7 7 0 0 1 0 9.9l-1.41-1.41a5 5 0 0 0 0-7.08l1.41-1.41ZM4.22 4.22l1.41 1.41a9 9 0 0 0 0 12.74l-1.41 1.41a11 11 0 0 1 0-15.56Zm15.56 0a11 11 0 0 1 0 15.56l-1.41-1.41a9 9 0 0 0 0-12.74l1.41-1.41Z"/>',
    insertNext: '<path d="M3 5h12v2H3V5Zm0 6h8v2H3v-2Zm0 6h8v2H3v-2Zm13-6h2v3h3v2h-3v3h-2v-3h-3v-2h3v-3Z"/>',
    addQueue: '<path d="M3 5h18v2H3V5Zm0 6h10v2H3v-2Zm0 6h10v2H3v-2Zm14-4h2v3h3v2h-3v3h-2v-3h-3v-2h3v-3Z"/>',
    person: '<path d="M12 3a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9Zm0 11c4.4 0 8 2.2 8 5v2H4v-2c0-2.8 3.6-5 8-5Z"/>',
    album: '<path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm0 6a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0 3a1 1 0 1 1 0 2 1 1 0 0 1 0-2Z"/>',
    trash: '<path d="M9 3h6l1 2h4v2H4V5h4l1-2Zm-3 6h12l-1 12H7L6 9Z"/>',
    edit: '<path d="m15.2 3.6 5.2 5.2L9.2 20H4v-5.2L15.2 3.6Zm0 2.8L6 15.6V18h2.4l9.2-9.2-2.4-2.4Z"/>',
    chevron: '<path d="m9 5 7 7-7 7-1.4-1.4 5.6-5.6-5.6-5.6L9 5Z"/>',
    expand: '<path d="M4 4h7v2H7.4l4.3 4.3-1.4 1.4L6 7.4V11H4V4Zm16 16h-7v-2h3.6l-4.3-4.3 1.4-1.4 4.3 4.3V13h2v7Z"/>',
    // Il simbolo di Armonia: nota con onde sonore.
    check: '<path d="M9.5 16.2 5.3 12l-1.4 1.4 5.6 5.6 11-11-1.4-1.4z"/>',
    sort: '<path d="M3 6h13v2H3zm0 5h9v2H3zm0 5h5v2H3zm15-8h2v9.2l2.3-2.3 1.4 1.4-4.7 4.7-4.7-4.7 1.4-1.4 2.3 2.3z"/>',
    mark: '<circle cx="9.4" cy="17.3" r="3.6"/><rect x="11.4" y="3.2" width="1.9" height="13.7" rx=".95"/><path d="M12.4 3.4c1.8.5 6.1 2 6.7 5.4.4 2.1-.7 3.9-2.2 4.9 1.2-1.9 1.1-4-.4-5.2-1.2-1-2.4-1.2-3.1-1.3Z"/><path d="M4.8 20.6a6.6 6.6 0 0 1-.4-7.2" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity=".6"/>',
  };

  A.icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ''}</svg>`;

  A.esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** Crea un elemento da HTML. Usare sempre A.esc per i testi che arrivano da YouTube. */
  A.h = (html) => {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  };

  /** Copertina alla dimensione giusta (le immagini di Google accettano la misura nell'indirizzo). */
  A.art = (url, size = 300) => {
    if (!url) return '';
    let u = url;
    if (u.startsWith('//')) u = 'https:' + u;
    u = u.replace(/=w\d+-h\d+[^&?#]*/, `=w${size}-h${size}-l90-rj`)
         .replace(/\/(?:default|mqdefault|hqdefault|sddefault)\.jpg/, '/hqdefault.jpg');
    return u;
  };
  // Solo per leggere i colori: passa dall'app, che aggiunge il permesso CORS.
  const artForCanvas = (url) => (A.canvasUrl ? A.canvasUrl(A.art(url, 60)) : A.art(url, 60));

  /** Testo leggibile di un errore arrivato dal motore (toglie il prefisso tecnico di Electron). */
  A.errText = (e) => String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

  A.coverHTML = (url, cls = '', size = 300, kind = '') => {
    const round = kind === 'artist' ? ' round-cover' : '';
    if (!url) return `<div class="cover ph-tile ${cls}${round}">${A.icon(kind === 'artist' ? 'person' : 'note')}</div>`;
    return `<img class="cover ${cls}${round}" loading="lazy" decoding="async" alt="" src="${A.esc(A.art(url, size))}">`;
  };

  A.fmt = (sec) => {
    if (!isFinite(sec) || sec < 0) return '0:00';
    sec = Math.floor(sec);
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
  };
  A.parseDur = (d) => (d ? d.split(':').reduce((a, x) => a * 60 + (parseInt(x, 10) || 0), 0) : 0);

  // MARK: - Colore dominante di una copertina (per gli sfondi)

  const colorCache = new Map();
  A.dominant = (url) => new Promise((resolve) => {
    if (!url) return resolve(null);
    if (colorCache.has(url)) return resolve(colorCache.get(url));
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 24;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(img, 0, 0, 24, 24);
        const d = g.getImageData(0, 0, 24, 24).data;
        // Media pesata sulla saturazione: i colori vivi contano più dei grigi.
        let r = 0, gg = 0, b = 0, w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]);
          const wt = 0.15 + (mx - mn) / 255 + (mx > 30 && mx < 235 ? 0.3 : 0);
          r += d[i] * wt; gg += d[i + 1] * wt; b += d[i + 2] * wt; w += wt;
        }
        let rgb = [r / w, gg / w, b / w];
        // Scurisce un po' i colori troppo chiari, così il testo bianco resta leggibile.
        const lum = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
        if (lum > 120) rgb = rgb.map((v) => v * (120 / lum));
        const out = rgb.map((v) => Math.round(v)).join(', ');
        colorCache.set(url, out);
        resolve(out);
      } catch { resolve(null); }
    };
    img.onerror = () => resolve(null);
    img.src = artForCanvas(url);
  });

  // MARK: - Avvisi

  let toastTimer = null;
  A.toast = (msg, err = false) => {
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    const t = A.h(`<div class="toast${err ? ' err' : ''}" role="status">${A.esc(msg)}</div>`);
    document.body.appendChild(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.remove(), err ? 6000 : 3000);
  };

  // MARK: - Menu contestuale

  A.closeMenus = () => document.querySelectorAll('.menu').forEach((m) => m.remove());

  /**
   * items: [{ label, icon, action, submenu: [...] } | 'sep']
   * Si apre alla posizione del mouse (o sotto un pulsante) e resta nello schermo.
   */
  A.menu = (items, x, y, level = 0) => {
    if (level === 0) A.closeMenus();
    const m = A.h('<div class="menu" role="menu"></div>');
    m.dataset.level = level;
    for (const it of items) {
      if (it === 'sep') { m.appendChild(document.createElement('hr')); continue; }
      const b = A.h(`<button role="menuitem"${it.checked ? ' class="checked" aria-checked="true"' : ''}>${it.icon ? A.icon(it.icon) : ''}<span>${A.esc(it.label)}</span>${it.checked ? `<span class="tick">${A.icon('check')}</span>` : ''}${it.submenu ? `<span class="arrow">${A.icon('chevron')}</span>` : ''}</button>`);
      if (it.submenu) {
        const open = () => {
          document.querySelectorAll(`.menu[data-level="${level + 1}"]`).forEach((s) => s.remove());
          m.querySelectorAll('button.open').forEach((o) => o.classList.remove('open'));
          b.classList.add('open');
          const r = b.getBoundingClientRect();
          const sub = A.menu(it.submenu(), r.right - 4, r.top - 4, level + 1);
          sub.classList.add('sub-menu');
        };
        b.addEventListener('mouseenter', open);
        b.addEventListener('click', (e) => { e.stopPropagation(); open(); });
      } else {
        b.addEventListener('mouseenter', () => document.querySelectorAll(`.menu[data-level="${level + 1}"]`).forEach((s) => s.remove()));
        b.addEventListener('click', (e) => { e.stopPropagation(); A.closeMenus(); it.action && it.action(); });
      }
      m.appendChild(b);
    }
    document.body.appendChild(m);
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + 'px';
    m.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + 'px';
    return m;
  };
  document.addEventListener('mousedown', (e) => { if (!e.target.closest('.menu')) A.closeMenus(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') A.closeMenus(); });
  window.addEventListener('blur', () => A.closeMenus());

  // MARK: - Finestre

  A.modal = (html, onMount) => {
    const bg = A.h(`<div class="modal-bg"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`);
    const close = () => bg.remove();
    bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
    bg.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    document.body.appendChild(bg);
    onMount && onMount(bg.querySelector('.modal'), close);
    return close;
  };

  A.prompt = (title, value, action, placeholder = '') => new Promise((resolve) => {
    A.modal(`<h2>${A.esc(title)}</h2>
      <div class="field"><input type="text" maxlength="100" placeholder="${A.esc(placeholder)}" value="${A.esc(value)}"></div>
      <div class="row-btns"><button class="btn-text" data-x>Annulla</button><button class="btn-white" data-ok>${A.esc(action)}</button></div>`, (m, close) => {
      const input = m.querySelector('input');
      const ok = () => { const v = input.value.trim(); if (!v) return; close(); resolve(v); };
      m.querySelector('[data-ok]').onclick = ok;
      m.querySelector('[data-x]').onclick = () => { close(); resolve(null); };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); });
      setTimeout(() => { input.focus(); input.select(); }, 30);
    });
  });

  // MARK: - Barre trascinabili (avanzamento e volume)

  A.slider = (el, { onInput, onCommit }) => {
    const pos = (e) => {
      const r = el.getBoundingClientRect();
      return Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    };
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      el.classList.add('drag');
      onInput(pos(e));
      const move = (ev) => onInput(pos(ev));
      const up = (ev) => {
        el.classList.remove('drag');
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        onCommit && onCommit(pos(ev));
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
    });
  };
  A.setBar = (el, f) => {
    const p = Math.min(1, Math.max(0, f || 0)) * 100;
    el.querySelector('.fill').style.width = p + '%';
    el.querySelector('.knob').style.left = p + '%';
  };
})();
