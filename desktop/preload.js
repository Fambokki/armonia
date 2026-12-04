'use strict';
// Ponte tra l'interfaccia e il motore: solo queste funzioni sono visibili alla pagina.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('armonia', {
  yt: (method, ...args) => ipcRenderer.invoke('yt', method, ...args),
  playerState: (state) => ipcRenderer.send('player-state', state),
  onMedia: (cb) => ipcRenderer.on('media', (_e, cmd) => cb(cmd)),
  onUpdate: (cb) => ipcRenderer.on('update', (_e, info) => cb(info)),
  onNewApp: (cb) => ipcRenderer.on('new-app', (_e, info) => cb(info)),
  onNewAppProgress: (cb) => ipcRenderer.on('new-app-progress', (_e, p) => cb(p)),
  installNewApp: (library) => ipcRenderer.invoke('new-app-install', library),
  checkUpdates: () => ipcRenderer.invoke('update-check'),
  installUpdate: () => ipcRenderer.invoke('update-install'),
  appInfo: () => ipcRenderer.invoke('app-info'),
  openExportify: () => ipcRenderer.invoke('exportify-open'),
  onExportify: (cb) => ipcRenderer.on('exportify', (_e, r) => cb(r)),
});
