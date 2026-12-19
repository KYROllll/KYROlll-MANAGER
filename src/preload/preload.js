'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('kyrolll', {
  getSnapshot: () => ipcRenderer.invoke('hub:snapshot'),
  setPreviewUnlock: (seconds) => ipcRenderer.invoke('hub:set-preview-unlock', seconds),
  refreshCatalog: () => ipcRenderer.invoke('hub:refresh-catalog'),
  checkAppUpdate: () => ipcRenderer.invoke('hub:check-app-update'),
  install: (pluginId) => ipcRenderer.invoke('hub:install', pluginId),
  uninstall: (pluginId) => ipcRenderer.invoke('hub:uninstall', pluginId),
  cancelInstall: (runId) => ipcRenderer.invoke('hub:cancel-install', runId),
  open: (target) => ipcRenderer.invoke('hub:open', target),
  openExternal: (url) => ipcRenderer.invoke('hub:open-external', url),
  downloadAppUpdate: () => ipcRenderer.invoke('hub:download-app-update'),
  installAppUpdate: (file) => ipcRenderer.invoke('hub:install-app-update', file),
  revealFile: (file) => ipcRenderer.invoke('hub:reveal-file', file),
  onAppDownloadProgress: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('hub:app-download-progress', listener);
    return () => ipcRenderer.removeListener('hub:app-download-progress', listener);
  },
  onAppDownloadRequested: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('hub:trigger-app-download', listener);
    return () => ipcRenderer.removeListener('hub:trigger-app-download', listener);
  },
  onPluginSyncProgress: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('hub:plugin-sync-progress', listener);
    return () => ipcRenderer.removeListener('hub:plugin-sync-progress', listener);
  },
  onInstallProgress: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('hub:install-progress', listener);
    return () => ipcRenderer.removeListener('hub:install-progress', listener);
  },
  onSnapshotUpdated: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('hub:snapshot-updated', listener);
    return () => ipcRenderer.removeListener('hub:snapshot-updated', listener);
  },
});
