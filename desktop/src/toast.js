'use strict';
// Avviso "In riproduzione" mostrato in basso a destra quando cambia brano (come Spotify).
(() => {
  const card = document.getElementById('card');
  const art = document.getElementById('art');
  window.armoniaToast = (d) => {
    card.classList.remove('show');
    document.getElementById('title').textContent = d.title || '';
    document.getElementById('artist').textContent = d.artist || '';
    art.src = d.art || '';
    requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add('show')));
  };
  window.armoniaToastHide = () => card.classList.remove('show');
  card.addEventListener('click', () => window.__TAURI__.core.invoke('toast_click').catch(() => {}));
})();
