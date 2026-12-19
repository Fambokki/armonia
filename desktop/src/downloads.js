'use strict';
// Download per l'ascolto senza internet (come su iPhone): brani di YouTube Music ed episodi dei podcast.
(() => {
  const S = A.store;
  const listeners = new Set();
  const progress = new Map();   // id → 0…1
  const failures = new Map();   // id → messaggio
  const waiting = [];           // brani in attesa
  let running = 0;
  const MAX = 2;

  const emit = () => listeners.forEach((l) => l());

  const D = {
    progress, failures,
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    isQueued: (t) => progress.has(t.id),
    get activeCount() { return progress.size; },

    /** Mette in coda i brani da scaricare (salta quelli già scaricati o importati). */
    download(tracks) {
      if (!window.armonia || !window.armonia.download) { A.toast('Download non disponibili', true); return; }
      let n = 0;
      for (const t of tracks) {
        if (!t || S.isDownloaded(t.id) || progress.has(t.id)) continue;
        progress.set(t.id, 0);
        failures.delete(t.id);
        waiting.push(t);
        n++;
      }
      if (n) A.toast(n === 1 ? 'Download avviato' : `${n} brani in download`);
      emit();
      pump();
    },
    cancel(t) {
      const i = waiting.findIndex((x) => x.id === t.id);
      if (i >= 0) waiting.splice(i, 1);
      else if (window.armonia) window.armonia.cancelDownload(t.id);
      progress.delete(t.id);
      emit();
    },
    cancelAll() {
      for (const t of waiting.splice(0)) progress.delete(t.id);
      for (const id of progress.keys()) window.armonia && window.armonia.cancelDownload(id);
      progress.clear();
      emit();
    },
  };

  async function pump() {
    while (running < MAX && waiting.length) {
      const t = waiting.shift();
      running++;
      one(t).finally(() => { running--; pump(); });
    }
  }

  async function one(t) {
    try {
      let url, ext, label = '';
      if (t.mediaURL) {
        url = t.mediaURL;
        ext = (new URL(url).pathname.split('.').pop() || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'mp3';
      } else {
        const info = await A.api('stream', t.id, S.settings.downloadQuality || 'high');
        url = info.url;
        const mime = new URL(url).searchParams.get('mime') || '';
        ext = mime.includes('webm') ? 'webm' : 'm4a';
        label = info.label || '';
      }
      if (!progress.has(t.id)) return;   // annullato nel frattempo
      const saved = await window.armonia.download(t.id, url, ext);
      if (!progress.has(t.id)) { window.armonia.deleteFile(saved.file); return; }
      S.markDownloaded(t, saved.file, saved.size, label);
    } catch (e) {
      const msg = A.errText(e);
      if (msg !== 'annullato') failures.set(t.id, msg);
    } finally {
      progress.delete(t.id);
      emit();
    }
  }

  if (window.armonia && window.armonia.onDownloadProgress) {
    let raf = 0;
    window.armonia.onDownloadProgress(({ id, progress: p }) => {
      if (!progress.has(id)) return;
      progress.set(id, p);
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; emit(); });
    });
  }

  /** Icona accanto ai brani: scaricato, in download (con avanzamento), errore o file importato. */
  A.dlBadge = (t) => {
    if (progress.has(t.id)) return `<span class="dl" data-dl="${A.esc(t.id)}"><span class="ring" style="--p:${Math.round((progress.get(t.id) || 0) * 100)}"></span></span>`;
    if (String(t.id).startsWith('local-')) return `<span class="dl local" title="File importato">${A.icon('drive')}</span>`;
    if (S.downloadOf(t.id)) return `<span class="dl" title="Scaricato">${A.icon('downloadFill')}</span>`;
    if (failures.has(t.id)) return `<span class="dl err" title="${A.esc(failures.get(t.id))}">${A.icon('xCircle')}</span>`;
    return '';
  };

  A.downloads = D;
})();
