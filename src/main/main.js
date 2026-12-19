'use strict';

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { app, BrowserWindow, Menu, ipcMain, shell, nativeImage, dialog, net } = require('electron');
const config = require('./config');
const catalog = require('./catalog');
const appUpdate = require('./appUpdate');
const installedState = require('./installedState');
const plugins = require('./plugins');
const pluginSync = require('./pluginSync');
const installer = require('./installer');
const releaseLock = require('./releaseLock');
const { pluginDirs, platformInfo } = require('./paths');

const isDev = process.argv.includes('--dev');
app.setName(config.appName);
app.setAppUserModelId('com.kyrolll.KYROlll');
const ROOT = path.join(__dirname, '..', '..');
let mainWindow = null;
let lastPluginSync = null;
let pluginSyncRunning = false;

async function buildSnapshot() {
  const catalogState = catalog.getState();
  const [state, bundles] = await Promise.all([installedState.read(), plugins.scan()]);
  const platform = platformInfo();
  const { views, untracked } = plugins.buildPluginViews({
    catalog: catalogState.catalog,
    state,
    bundles,
    platform: process.platform,
  });
  const lockedViews = views.map((view) => ({ ...view, releaseLock: releaseLock.describe(view) }));

  const updateState = appUpdate.getState();
  return {
    ...catalogState,
    plugins: lockedViews,
    untrackedCount: untracked.length,
    platform: {
      id: platform.id,
      key: platform.key,
      name: platform.name,
      label: platform.label,
      formats: platform.formats,
      extension: platform.extension,
      dirs: pluginDirs,
    },
    dirs: { ...pluginDirs },
    stateFile: installedState.stateFile(),
    appVersion: app.getVersion(),
    appUpdateNumber: config.appUpdateNumber,
    appUpdate: updateState.info,
    appUpdateSource: updateState.source,
    appUpdateError: updateState.error,
    releaseFeedUrl: updateState.releaseFeedUrl,
    pluginSync: lastPluginSync,
    previewMode: releaseLock.isPreviewMode(),
  };
}

/**
 * Resolve an HTTP status for an update URL without downloading it. Used to
 * tell "asset is live" from "release still publishing" (404/410) and to make
 * sure a release page exists before handing it to the browser. 0 means the
 * host could not be reached at all (offline) — callers treat that as unknown.
 */
function probeUrl(url) {
  return new Promise((resolve) => {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return resolve(0);
    let settled = false;
    let request = null;
    const finish = (status) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        request?.abort();
      } catch {
        // Already finished.
      }
      resolve(status);
    };
    const timer = setTimeout(() => finish(0), 6000);
    try {
      request = net.request({ url, method: 'HEAD', redirect: 'follow' });
    } catch {
      return finish(0);
    }
    request.on('response', (response) => {
      response.resume();
      finish(response.statusCode || 0);
    });
    request.on('error', () => finish(0));
    request.end();
  });
}

function checkAppRelease() {
  return appUpdate.check(app.getVersion(), config.appUpdateNumber, { probeInstaller: probeUrl });
}

/** Refresh the plugin catalog and the app release feed together. */
async function refreshAll() {
  await catalog.refresh();
  await checkAppRelease();
  return buildSnapshot();
}

function sendSnapshot(snapshot) {
  if (mainWindow && !mainWindow.isDestroyed() && snapshot) {
    mainWindow.webContents.send('hub:snapshot-updated', snapshot);
  }
}

async function backgroundUpdateCheck() {
  try {
    const snapshot = await refreshAll();
    sendSnapshot(snapshot);
    await autoSyncPluginsAndPublish();
  } catch {
    // Offline is expected; the renderer keeps the bundled catalog.
  }
}

/* ---------- automatic plug-in sync ---------- */

function sendPluginSyncProgress(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('hub:plugin-sync-progress', payload);
  }
}

/**
 * Bring every already-installed plug-in to the latest catalog version.
 * The pass runs after the app starts (covering an app update) and after every
 * catalog refresh (covering a newer catalog on the same app version). A
 * plug-in with no bundle on disk is never installed here.
 */
async function autoSyncPlugins() {
  if (!config.autoPluginSync || pluginSyncRunning) return null;
  if (installer.isBusy()) return null;
  pluginSyncRunning = true;
  try {
    const marker = await pluginSync.readMarker();
    const trigger = pluginSync.syncTrigger({
      markerAppVersion: marker.lastAppVersion,
      appVersion: app.getVersion(),
    });
    const [state, bundles] = await Promise.all([installedState.read(), plugins.scan()]);
    const result = await pluginSync.runPluginSync({
      appVersion: app.getVersion(),
      trigger,
      catalog: catalog.getState().catalog,
      state,
      bundles,
      platform: process.platform,
      installPlugin: ({ plugin, previousBundles, onProgress }) =>
        installer.runInstall({ plugin, previousBundles, onProgress }),
      onProgress: sendPluginSyncProgress,
    });
    lastPluginSync = result;
    return result;
  } catch (err) {
    lastPluginSync = {
      trigger: 'error',
      ranAt: new Date().toISOString(),
      appVersion: app.getVersion(),
      checked: 0,
      candidates: 0,
      updated: [],
      failed: [{ id: null, name: 'Plugin sync', error: err.message || 'Automatic update failed.' }],
      skipped: [],
    };
    return lastPluginSync;
  } finally {
    pluginSyncRunning = false;
  }
}

/** Run the sync and push a fresh snapshot so the UI shows the result. */
async function autoSyncPluginsAndPublish() {
  const result = await autoSyncPlugins();
  if (result) {
    sendSnapshot(await buildSnapshot());
    if (result.failed?.length) {
      sendPluginSyncProgress({ phase: 'failed', name: 'Plugin sync', error: result.failed[0].error });
    }
  }
  return result;
}

/* ---------- in-app installer download ---------- */

const INSTALLER_URL = /\.(dmg|pkg|exe|msi|appimage)$/i;
const UPDATE_RECHECK_MS = 6 * 60 * 60 * 1000;
let updateTimer = null;

function installerFileName(url) {
  try {
    const name = decodeURIComponent(path.basename(new URL(url).pathname));
    const safe = name.replace(/[^a-z0-9._-]/gi, '-');
    if (INSTALLER_URL.test(safe)) return safe;
  } catch {
    // fall through to a sensible default
  }
  return `kyrolll-MANAGER-${app.getVersion()}${process.platform === 'win32' ? '.exe' : '.dmg'}`;
}

function uniqueDownloadPath(dir, name) {
  const extension = path.extname(name);
  const base = path.basename(name, extension);
  let candidate = path.join(dir, name);
  for (let index = 2; fs.existsSync(candidate); index += 1) {
    candidate = path.join(dir, `${base}-${index}${extension}`);
  }
  return candidate;
}

/** Stream the published installer to the Downloads folder with progress. */
function streamToFile(url, destination, onProgress) {
  return new Promise((resolve, reject) => {
    const request = net.request({ url, method: 'GET', redirect: 'follow' });
    const writer = fs.createWriteStream(destination);
    let received = 0;
    let total = 0;
    let settled = false;
    let inactivity = null;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(inactivity);
      writer.destroy();
      request.abort();
      reject(err);
    };

    const resetInactivity = () => {
      clearTimeout(inactivity);
      inactivity = setTimeout(
        () => fail(new Error('Download stalled — no data received for 45 seconds.')),
        45000
      );
    };

    writer.on('error', fail);
    writer.on('finish', () => {
      if (settled) return;
      settled = true;
      clearTimeout(inactivity);
      resolve({ received, total });
    });

    request.on('response', (response) => {
      if (response.statusCode < 200 || response.statusCode >= 300) {
        response.resume();
        fail(new Error(`Server responded with HTTP ${response.statusCode} for the installer download.`));
        return;
      }
      const lengthHeader = response.headers['content-length'];
      total = parseInt(Array.isArray(lengthHeader) ? lengthHeader[0] : lengthHeader, 10) || 0;
      resetInactivity();
      response.on('data', (chunk) => {
        received += chunk.length;
        writer.write(chunk);
        resetInactivity();
        onProgress(received, total);
      });
      response.on('end', () => {
        clearTimeout(inactivity);
        writer.end();
      });
      response.on('error', fail);
    });

    request.on('error', fail);
    resetInactivity();
    request.end();
  });
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function installerMissingMessage(version) {
  return `The kyrolll MANAGER ${version || 'update'} installer hasn't been published yet. It will download here as soon as the release finishes publishing.`;
}

/** Stream the installer inside the app, trying each published mirror in turn. */
async function downloadAppUpdate(sender) {
  const update = appUpdate.getState().info;
  if (!update || !update.updateAvailable) {
    return { ok: false, code: 'NO_UPDATE', error: 'kyrolll MANAGER is already up to date.' };
  }

  const candidates = (
    Array.isArray(update.installerUrls) && update.installerUrls.length
      ? update.installerUrls
      : [update.downloadUrl]
  ).filter((url) => appUpdate.isInstallerUrl(url) && /^https?:\/\//i.test(url));

  if (!candidates.length) {
    return { ok: false, code: 'INSTALLER_UNAVAILABLE', error: installerMissingMessage(update.latestVersion) };
  }

  const send = (payload) => {
    if (sender && !sender.isDestroyed()) sender.send('hub:app-download-progress', payload);
  };

  const downloads = app.getPath('downloads');
  await fs.promises.mkdir(downloads, { recursive: true }).catch(() => {});

  let lastError = null;
  let lastStatus = null;

  for (const url of candidates) {
    const primary = url === candidates[0];
    const file = uniqueDownloadPath(downloads, installerFileName(url));

    send({ phase: 'downloading', percent: 0, received: 0, total: update.size || 0, file });
    try {
      await streamToFile(url, file, (bytes, total) => {
        send({
          phase: 'downloading',
          percent: total ? Math.round((bytes / total) * 100) : null,
          received: bytes,
          total: total || update.size || 0,
          file,
        });
      });

      const stats = await fs.promises.stat(file);
      // Size and checksum describe the primary asset; a mirror may lay the
      // bytes out differently, so only enforce them for the primary URL.
      if (primary && update.size && stats.size !== update.size) {
        throw new Error(`Downloaded installer is ${stats.size} bytes but the release lists ${update.size}.`);
      }
      if (primary && update.sha256) {
        const digest = await sha256File(file);
        if (digest !== update.sha256) throw new Error('Installer checksum mismatch — the download was incomplete.');
      }

      send({ phase: 'done', percent: 100, received: stats.size, total: stats.size, file });
      return { ok: true, file, size: stats.size, version: update.latestVersion };
    } catch (err) {
      lastError = err;
      const match = /HTTP (\d{3})/.exec(err.message || '');
      if (match) lastStatus = Number(match[1]);
      await fs.promises.rm(file, { force: true }).catch(() => {});
    }
  }

  // A 404/410/403 means the catalog points at a release asset that has not
  // been uploaded yet. Say so plainly instead of sending the user to a page
  // that does not exist.
  const unavailable = lastStatus === 404 || lastStatus === 410 || lastStatus === 403;
  const code = unavailable ? 'INSTALLER_UNAVAILABLE' : 'APP_DOWNLOAD_FAILED';
  const error = unavailable ? installerMissingMessage(update.latestVersion) : lastError?.message || 'Download failed.';
  send({ phase: 'error', code, error });
  return { ok: false, code, error };
}

function registerIpc() {
  ipcMain.handle('hub:snapshot', () => buildSnapshot());

  ipcMain.handle('hub:set-preview-unlock', (_event, seconds) => {
    if (!releaseLock.setPreviewUnlock(seconds)) {
      return { ok: false, code: 'PREVIEW_ONLY', error: 'Preview unlock is only available in dev/preview mode.' };
    }
    return { ok: true };
  });

  ipcMain.handle('hub:refresh-catalog', async () => {
    await refreshAll();
    // A newer catalog also updates already-installed plug-ins.
    await autoSyncPlugins();
    return buildSnapshot();
  });

  ipcMain.handle('hub:install', async (event, pluginId) => {
    const plugin = catalog.findPlugin(pluginId);
    if (!plugin) return { ok: false, code: 'UNKNOWN_PLUGIN', error: 'That plugin is not in the current catalog.' };
    if (releaseLock.isLocked(plugin)) {
      return {
        ok: false,
        code: 'RELEASE_LOCKED',
        error: `${plugin.name} unlocks ${releaseLock.formatUnlockTime(plugin)}.`,
      };
    }

    const sender = event.sender;
    try {
      const record = await installer.runInstall({
        plugin,
        onProgress: (payload) => {
          if (!sender.isDestroyed()) sender.send('hub:install-progress', payload);
        },
      });
      return { ok: true, record };
    } catch (err) {
      return {
        ok: false,
        code: err.code || 'INSTALL_FAILED',
        error: err.message || 'Installation failed.',
        cancelled: err.code === 'CANCELLED',
      };
    }
  });

  ipcMain.handle('hub:uninstall', async (_event, pluginId) => {
    const plugin = catalog.findPlugin(pluginId);
    const state = await installedState.read();
    const bundles = await plugins.scan();
    const { views } = plugins.buildPluginViews({
      catalog: catalog.getState().catalog,
      state,
      bundles,
      platform: process.platform,
    });
    const view = views.find((entry) => entry.id === pluginId);
    const record = state.plugins[pluginId] || null;

    if (!record && !view?.detectedPaths?.length) {
      return { ok: false, code: 'NOT_INSTALLED', error: 'That plugin is not installed.' };
    }

    const displayName = plugin?.name || view?.name || pluginId;
    const count = new Set([
      ...(record?.bundles || []).map((bundle) => bundle.path),
      ...(view?.detectedPaths || []).map((bundle) => bundle.path),
    ]).size;

    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      buttons: ['Cancel', 'Remove'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
      title: 'Remove plug-in',
      message: `Remove ${displayName}?`,
      detail: `${count || 'All'} installed plug-in ${count === 1 ? 'bundle' : 'bundles'} will be deleted from your ${platformInfo().label} plug-in folder${pluginDirs.AU && pluginDirs.VST3 ? 's' : ''}. Your DAW may need a rescan.`,
    });
    if (response !== 1) return { ok: false, cancelled: true };

    try {
      const result = await installer.uninstallPlugin({
        pluginId,
        plugin,
        record,
        detectedPaths: view?.detectedPaths || [],
      });
      return { ok: true, ...result };
    } catch (err) {
      return { ok: false, code: err.code || 'UNINSTALL_FAILED', error: err.message || 'Uninstall failed.' };
    }
  });

  ipcMain.handle('hub:cancel-install', (_event, runId) => ({ cancelled: installer.cancel(runId) }));

  ipcMain.handle('hub:check-app-update', async () => {
    await checkAppRelease();
    return buildSnapshot();
  });

  ipcMain.handle('hub:download-app-update', async (event) => downloadAppUpdate(event.sender));

  ipcMain.handle('hub:install-app-update', async (_event, file) => {
    if (typeof file !== 'string' || !path.isAbsolute(file)) {
      return { ok: false, code: 'INVALID_FILE', error: 'That installer path is not valid.' };
    }
    const downloads = path.resolve(app.getPath('downloads'));
    const target = path.resolve(file);
    if (!target.startsWith(`${downloads}${path.sep}`)) {
      return { ok: false, code: 'OUTSIDE_DOWNLOADS', error: 'Only installers in your Downloads folder can be opened.' };
    }
    if (!INSTALLER_URL.test(target)) {
      return { ok: false, code: 'NOT_INSTALLER', error: 'That file is not a kyrolll installer.' };
    }
    if (!fs.existsSync(target)) {
      return { ok: false, code: 'MISSING_FILE', error: 'The downloaded installer is no longer on disk. Download it again.' };
    }
    const openError = await shell.openPath(target);
    if (openError) return { ok: false, code: 'OPEN_FAILED', error: openError };
    return { ok: true };
  });

  ipcMain.handle('hub:reveal-file', async (_event, file) => {
    if (typeof file !== 'string' || !path.isAbsolute(file) || !fs.existsSync(file)) {
      return { ok: false, error: 'That file is no longer available.' };
    }
    shell.showItemInFolder(file);
    return { ok: true };
  });

  ipcMain.handle('hub:open', async (_event, target) => {
    if (target === 'AU' || target === 'VST3') {
      const dir = pluginDirs[target];
      if (!dir) return { ok: false, error: `${target} is not available on ${platformInfo().label}.` };
      await fs.promises.mkdir(dir, { recursive: true }).catch(() => {});
      await shell.openPath(dir);
      return { ok: true };
    }
    if (target === 'state') {
      shell.showItemInFolder(installedState.stateFile());
      return { ok: true };
    }
    return { ok: false, error: 'Unknown target.' };
  });

  ipcMain.handle('hub:open-external', async (_event, url) => {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return { ok: false };
    await shell.openExternal(url);
    return { ok: true };
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    title: config.appName,
    width: 1180,
    height: 780,
    minWidth: 940,
    minHeight: 640,
    show: false,
    backgroundColor: '#0b0b0b',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 22, y: 24 } } : {}),
    icon: path.join(ROOT, 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.setTitle(config.appName);
  const previewQuery = config.previewUnlockCli != null ? { previewUnlock: config.previewUnlockCli } : undefined;
  mainWindow.loadFile(path.join(ROOT, 'src', 'renderer', 'index.html'), previewQuery ? { query: previewQuery } : undefined);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('file://')) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    }
  });

  if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

async function checkForUpdatesFromMenu() {
  const snapshot = await refreshAll();
  sendSnapshot(snapshot);
  const update = snapshot.appUpdate;
  if (!update || !update.updateAvailable) {
    await dialog.showMessageBox(mainWindow, {
      type: 'info',
      buttons: ['OK'],
      title: config.appName,
      message: `${config.appName} is up to date.`,
      detail: `You are running version ${app.getVersion()}${update?.currentUpdateNumber != null ? ` (update ${update.currentUpdateNumber})` : ''}.`,
    });
    return;
  }
  const release = `${config.appName} ${update.latestVersion}${update.updateNumber != null ? ` (update ${update.updateNumber})` : ''}`;
  const { response } = await dialog.showMessageBox(mainWindow, {
    type: 'info',
    buttons: ['Later', 'Download Update'],
    defaultId: 1,
    cancelId: 0,
    title: `${config.appName} update available`,
    message: `${release} is available.`,
    detail: `You are running ${update.currentVersion}${update.currentUpdateNumber != null ? ` (update ${update.currentUpdateNumber})` : ''}.`,
  });
  if (response !== 1) return;

  if (update.downloadAvailable === false) {
    await dialog.showMessageBox(mainWindow, {
      type: 'info',
      buttons: ['OK'],
      title: `${config.appName} update`,
      message: `${release} is still publishing.`,
      detail:
        'The installer is not on the release server yet. kyrolll MANAGER will offer the in-app download here as soon as it is available.',
    });
    return;
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
    mainWindow.webContents.send('hub:trigger-app-download');
  }
}

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    {
      label: config.appName,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { label: 'Check for Updates…', click: () => checkForUpdatesFromMenu() },
        ...(isMac
          ? [
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
            ]
          : []),
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        ...(isDev ? [{ role: 'toggleDevTools' }] : []),
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    app.setName(config.appName);
    if (process.platform === 'darwin') {
      const iconPath = path.join(ROOT, 'build', 'icon.png');
      if (fs.existsSync(iconPath)) {
        const image = nativeImage.createFromPath(iconPath);
        if (!image.isEmpty()) app.dock.setIcon(image);
      }
    }
    if (config.previewUnlockSeconds != null) releaseLock.setPreviewUnlock(config.previewUnlockSeconds);
    await catalog.init();
    // The bundled catalog is instant; only a remote release feed delays this.
    if (!config.releaseFeedUrl) await checkAppRelease();
    registerIpc();
    buildMenu();
    createWindow();

    mainWindow.webContents.once('did-finish-load', async () => {
      // First pass uses the bundled/cached catalog, so an app update with
      // installed plug-ins is handled without waiting for the network.
      await autoSyncPluginsAndPublish();
      if (config.autoCheckOnLaunch && (config.catalogUrl || config.releaseFeedUrl)) {
        backgroundUpdateCheck();
        // Keep long-running sessions current without hammering the network.
        clearInterval(updateTimer);
        updateTimer = setInterval(backgroundUpdateCheck, UPDATE_RECHECK_MS);
      }
    });

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('will-quit', () => clearInterval(updateTimer));
}
