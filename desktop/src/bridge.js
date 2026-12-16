'use strict';
// Collegamento tra l'interfaccia e la parte nativa di Armonia (Tauri).
// Espone window.armonia con le stesse funzioni usate dal resto dell'interfaccia.
window.A = window.A || {};

(() => {
  const T = window.__TAURI__;
  const native = window.__ARMONIA__ || {};
  const invoke = (cmd, args) => T.core.invoke(cmd, args);
  const on = (event, cb) => { T.event.listen(event, (e) => cb(e.payload)); };

  A.native = true;

  /** Richiesta di rete fatta dalla parte nativa (permette User-Agent e Origin di YouTube). */
  A.net = async (url, { method = 'GET', headers = {}, body, timeout } = {}) => {
    let r;
    try {
      r = await invoke('http', { req: { url, method, headers, body, timeout } });
    } catch (e) {
      const err = new Error(String(e));
      err.name = String(e) === 'timeout' ? 'TimeoutError' : 'NetworkError';
      throw err;
    }
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      text: async () => r.body,
      json: async () => JSON.parse(r.body),
    };
  };

  /** Indirizzi del protocollo interno per audio e copertine (aggiunge gli User-Agent giusti e il CORS). */
  A.mediaUrl = (u) => `${native.media}/a?u=${encodeURIComponent(u)}`;
  A.canvasUrl = (u) => `${native.media}/i?u=${encodeURIComponent(u)}`;

  window.armonia = {
    yt: (method, ...args) => {
      const fn = A.yt && A.yt[method];
      return fn ? fn(...args) : Promise.reject(new Error('Funzione non disponibile: ' + method));
    },
    playerState: (state) => { invoke('player_state', { state }).catch(() => {}); },
    onMedia: (cb) => on('media', cb),
    onSeek: (cb) => on('media-seek', cb),
    onUpdate: (cb) => on('update', cb),
    checkUpdates: () => invoke('update_check'),
    installUpdate: () => invoke('update_install'),
    appInfo: async () => ({ version: native.version }),
    openExportify: () => invoke('exportify_open'),
    onExportify: (cb) => on('exportify', cb),
    legacyLibrary: () => invoke('legacy_library'),
    openExternal: (url) => invoke('plugin:opener|open_url', { url }),
  };

  // Pulsanti della finestra (la barra del titolo è disegnata dall'app).
  const win = T.window.getCurrentWindow();
  A.windowControls = {
    minimize: () => win.minimize(),
    toggleMaximize: () => win.toggleMaximize(),
    close: () => win.close(),
    isMaximized: () => win.isMaximized(),
    onResize: (cb) => win.onResized(cb),
  };
})();
