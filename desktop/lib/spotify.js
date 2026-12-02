'use strict';
// Importazione da Spotify: link pubblico (pagina "embed") ed Exportify in una finestra dell'app.
const { BrowserWindow, session } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';

const firstValue = (obj, key) => {
  if (!obj || typeof obj !== 'object') return undefined;
  if (Object.prototype.hasOwnProperty.call(obj, key)) return obj[key];
  for (const v of Object.values(obj)) {
    const r = firstValue(v, key);
    if (r !== undefined) return r;
  }
  return undefined;
};

/** Titolo e brani di una playlist o album pubblico (Spotify ne mostra circa 100 senza accesso). */
async function fetchLink(link) {
  const m = /(playlist|album)[/:]([A-Za-z0-9]{10,})/.exec(String(link || ''));
  if (!m) throw new Error('Link non valido. Incolla il link di una playlist o di un album di Spotify.');
  let html;
  try {
    const r = await fetch(`https://open.spotify.com/embed/${m[1]}/${m[2]}`, {
      headers: { 'User-Agent': CHROME_UA, 'Accept-Language': 'it-IT,it;q=0.9' },
      signal: AbortSignal.timeout(20000),
    });
    html = await r.text();
  } catch {
    throw new Error('Spotify non risponde. Controlla la connessione e riprova.');
  }
  const unreadable = new Error('Non riesco a leggere la playlist. Se è privata rendila pubblica, oppure usa "Accedi a Spotify".');
  const s = html.indexOf('<script id="__NEXT_DATA__" type="application/json">');
  if (s < 0) throw unreadable;
  const start = html.indexOf('>', s) + 1;
  const end = html.indexOf('</script>', start);
  let json;
  try { json = JSON.parse(html.slice(start, end)); } catch { throw unreadable; }
  const entity = firstValue(json, 'entity');
  const list = entity && entity.trackList;
  if (!Array.isArray(list) || !list.length) throw unreadable;
  return {
    name: entity.name || entity.title || 'Da Spotify',
    songs: list.filter((t) => t && t.title).map((t) => ({ title: t.title, artist: t.subtitle || '' })),
    partial: list.length >= 100,
  };
}

// MARK: - Exportify

let exportWin = null;

/**
 * Apre exportify.app in una finestra dell'app. Quando l'utente preme "Export",
 * il CSV non finisce in Download ma arriva direttamente ad Armonia.
 */
function openExportify(parent, onResult) {
  if (exportWin && !exportWin.isDestroyed()) { exportWin.focus(); return; }
  const ses = session.fromPartition('persist:exportify'); // resta collegato a Spotify tra un import e l'altro
  ses.setUserAgent(CHROME_UA);

  exportWin = new BrowserWindow({
    width: 1100,
    height: 780,
    parent,
    title: 'Accedi a Spotify con Exportify',
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    webPreferences: { session: ses, contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  exportWin.setMenu(null);
  exportWin.webContents.setUserAgent(CHROME_UA);

  // I popup (es. accesso con Google) si aprono nella stessa finestra.
  exportWin.webContents.setWindowOpenHandler(({ url }) => {
    exportWin.loadURL(url);
    return { action: 'deny' };
  });

  const onDownload = (_e, item) => {
    const name = item.getFilename() || 'playlist.csv';
    const file = path.join(os.tmpdir(), `armonia-${Date.now()}-${name}`);
    item.setSavePath(file);
    item.once('done', (_ev, state) => {
      if (state !== 'completed') { onResult({ error: 'Download non riuscito. Riprova.' }); return; }
      try {
        if (/\.zip$/i.test(name)) {
          onResult({ error: 'Hai scaricato un archivio ZIP: esporta le playlist una alla volta con "Export".' });
          return;
        }
        const buf = fs.readFileSync(file);
        let text = buf.toString('utf8');
        if (text.includes('�')) text = buf.toString('latin1');
        onResult({ name: name.replace(/\.csv$/i, '').replace(/_/g, ' '), text });
        if (exportWin && !exportWin.isDestroyed()) exportWin.close();
      } catch {
        onResult({ error: 'Non riesco a leggere il file scaricato.' });
      } finally {
        fs.rm(file, { force: true }, () => {});
      }
    });
  };
  ses.on('will-download', onDownload);
  exportWin.on('closed', () => {
    ses.removeListener('will-download', onDownload);
    exportWin = null;
    onResult({ closed: true });
  });
  exportWin.loadURL('https://exportify.app/');
}

module.exports = { fetchLink, openExportify };
