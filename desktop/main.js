'use strict';
const { app, BrowserWindow, ipcMain, session, protocol, net, nativeImage, shell, Menu } = require('electron');
const path = require('path');
const yt = require('./lib/innertube');
const spotify = require('./lib/spotify');

// Le copertine passano da "art://": cache del browser e niente blocchi CORS (servono per i colori degli sfondi).
protocol.registerSchemesAsPrivileged([
  { scheme: 'art', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

let win = null;
let playing = false;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
}

app.setAppUserModelId('it.personale.armonia');

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: '#000000',
    title: 'Armonia',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#000000', symbolColor: '#b3b3b3', height: 44 },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());

  // Link esterni nel browser di sistema, mai dentro l'app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://')) e.preventDefault();
  });

  updateThumbar();
}

// Pulsanti nella miniatura della barra delle applicazioni (Windows).
function thumbIcon(name) {
  return nativeImage.createFromPath(path.join(__dirname, 'assets', 'thumbar', name + '.png'));
}

function updateThumbar() {
  if (!win || process.platform !== 'win32') return;
  win.setThumbarButtons([
    { tooltip: 'Precedente', icon: thumbIcon('prev'), click: () => send('media', 'previous') },
    { tooltip: playing ? 'Pausa' : 'Riproduci', icon: thumbIcon(playing ? 'pause' : 'play'), click: () => send('media', 'toggle') },
    { tooltip: 'Successivo', icon: thumbIcon('next'), click: () => send('media', 'next') },
  ]);
}

function send(channel, ...args) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, ...args);
}

// MARK: - Ponte con l'interfaccia (solo queste funzioni sono raggiungibili)

const YT = {
  home: (params) => yt.home(params),
  more: (cont) => yt.more(cont),
  browse: (target) => yt.browse(target),
  searchAll: (q) => yt.searchAll(q),
  searchSongs: (q) => yt.searchSongs(q),
  suggestions: (q) => yt.suggestions(q),
  radio: (id) => yt.radio(id),
  stream: (id, quality) => yt.stream(id, quality),
  spotifyLink: (link) => spotify.fetchLink(link),
};

ipcMain.handle('exportify-open', () => { spotify.openExportify(win, (r) => send('exportify', r)); });

ipcMain.handle('yt', async (_e, method, ...args) => {
  const fn = YT[method];
  if (!fn) throw new Error('Funzione non disponibile: ' + method);
  return fn(...args);
});

ipcMain.on('player-state', (_e, state) => {
  playing = !!state.playing;
  updateThumbar();
  if (win) {
    win.setTitle(state.title ? `${state.title} · ${state.artist || ''} — Armonia` : 'Armonia');
    win.setProgressBar(state.playing && state.progress >= 0 ? state.progress : -1, { mode: 'none' });
  }
});

ipcMain.handle('app-info', () => ({ version: app.getVersion(), packaged: app.isPackaged }));

// MARK: - Aggiornamenti automatici (dalle release "desktop-latest" su GitHub)

let updater = null;
function setupUpdater() {
  if (!app.isPackaged) return;
  try {
    updater = require('electron-updater').autoUpdater;
  } catch { return; }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on('checking-for-update', () => send('update', { state: 'checking' }));
  updater.on('update-available', (i) => send('update', { state: 'downloading', version: i.version }));
  updater.on('update-not-available', () => send('update', { state: 'none' }));
  updater.on('download-progress', (p) => send('update', { state: 'downloading', percent: Math.round(p.percent) }));
  updater.on('update-downloaded', (i) => send('update', { state: 'ready', version: i.version }));
  updater.on('error', (e) => send('update', { state: 'error', message: String(e && e.message || e) }));
  updater.checkForUpdates().catch(() => {});
  setInterval(() => updater.checkForUpdates().catch(() => {}), 6 * 3600e3);
}

ipcMain.handle('update-check', async () => {
  if (!updater) return { state: 'dev' };
  try { await updater.checkForUpdates(); return { state: 'checking' }; } catch (e) { return { state: 'error', message: e.message }; }
});
ipcMain.handle('update-install', () => { if (updater) updater.quitAndInstall(false, true); });

// MARK: - Avvio

app.whenReady().then(() => {
  // Copertine: art://img/<url codificato>
  protocol.handle('art', async (req) => {
    const target = decodeURIComponent(new URL(req.url).pathname.slice(1));
    if (!/^https:\/\//.test(target)) return new Response('', { status: 400 });
    const r = await net.fetch(target);
    const body = await r.arrayBuffer();
    return new Response(body, {
      status: r.status,
      headers: {
        'content-type': r.headers.get('content-type') || 'image/jpeg',
        'access-control-allow-origin': '*',
        'cache-control': 'max-age=604800',
      },
    });
  });

  // L'audio di YouTube va chiesto con lo stesso User-Agent del client che ha dato il link (parametro "c").
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://*.googlevideo.com/*'] }, (d, cb) => {
    let c = null;
    try { c = new URL(d.url).searchParams.get('c'); } catch { /* ignora */ }
    const ua = (c && yt.userAgentByClient.get(c)) || yt.userAgentByClient.get('VISIONOS');
    if (ua) d.requestHeaders['User-Agent'] = ua;
    delete d.requestHeaders.Origin;
    delete d.requestHeaders.Referer;
    cb({ requestHeaders: d.requestHeaders });
  });

  createWindow();
  setupUpdater();
  yt.loadConfig();
});

app.on('window-all-closed', () => app.quit());
