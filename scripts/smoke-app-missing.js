'use strict';

/**
 * App update with an unpublished installer.
 *
 * The catalog advertises a newer release whose asset URLs return 404 (the
 * release is still uploading). The app must:
 *   - keep the download in-app,
 *   - show a clear "still publishing" state instead of a download button,
 *   - never hand an installer URL (or a missing release page) to the browser.
 *
 * Usage: npm run smoke:app-missing
 */

const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const root = path.join(os.tmpdir(), 'kyrolll-app-missing-smoke');
const stateDir = path.join(root, 'state');
const downloadsDir = path.join(root, 'downloads');
const auDir = path.join(root, 'au');
const vstDir = path.join(root, 'vst3');
const catalogPath = path.join(root, 'catalog.json');

fs.rmSync(root, { recursive: true, force: true });
for (const dir of [stateDir, downloadsDir, auDir, vstDir]) fs.mkdirSync(dir, { recursive: true });

const releaseVersion = '999.0.0';
const missingName = `KYROlll-MANAGER-${releaseVersion}-arm64.dmg`;
let origin = '';

const server = http.createServer((_req, res) => {
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('not found');
});

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

server.listen(0, '127.0.0.1', () => {
  origin = `http://127.0.0.1:${server.address().port}`;

  fs.writeFileSync(
    catalogPath,
    JSON.stringify(
      {
        schemaVersion: 2,
        channel: 'stable',
        app: {
          latestVersion: releaseVersion,
          updateNumber: 3,
          releasedAt: '2026-12-01',
          releaseNotes: ['Installer publishing smoke note'],
          downloads: {
            macArm64: { url: `${origin}/${missingName}` },
            macIntel: { url: `${origin}/${missingName}` },
            win: { url: `${origin}/KYROlll-MANAGER-Setup-${releaseVersion}.exe` },
          },
          downloadPage: `${origin}/releases/latest`,
        },
        plugins: [
          {
            id: 'kyrolll-soul',
            name: 'KYROlll SOUL',
            version: '1.4.2',
            formats: ['AU', 'VST3'],
            identifier: 'store.kyrolll.soul',
            downloads: { mac: { url: 'demo://kyrolll-soul' }, win: { url: 'demo://kyrolll-soul' } },
            order: 1,
          },
        ],
      },
      null,
      2
    ),
    'utf8'
  );

  process.env.KYROLLL_STATE_DIR = stateDir;
  process.env.KYROLLL_COMPONENTS_DIR = auDir;
  process.env.KYROLLL_VST3_DIR = vstDir;
  process.env.KYROLLL_CATALOG_URL = `file://${catalogPath}`;
  process.env.KYROLLL_RELEASE_FEED_URL = 'off';

  // Patch the shared shell object before main destructures it, so any attempt
  // to push the user to a browser is observable (and fails the test).
  const electron = require('electron');
  const opened = [];
  electron.shell.openExternal = async (url) => {
    opened.push(url);
  };

  const { app } = electron;
  app.setPath('userData', stateDir);
  app.setPath('downloads', downloadsDir);

  require('../src/main/main');

  app.on('browser-window-created', (_event, win) => {
    win.webContents.once('did-finish-load', async () => {
      try {
        const readState = () =>
          win.webContents.executeJavaScript(`(() => {
            const text = (sel) => document.querySelector(sel)?.textContent?.trim() || '';
            return {
              visible: !document.querySelector('#app-update').hidden,
              versions: text('#app-update-version-line'),
              button: text('#app-update-download'),
              disabled: document.querySelector('#app-update-download').disabled,
              progress: text('#app-update-progress'),
              progressHidden: document.querySelector('#app-update-progress').hidden,
              toast: text('#toast'),
              toastHidden: document.querySelector('#toast').hidden,
            };
          })()`);

        let state = null;
        for (let attempt = 0; attempt < 100; attempt += 1) {
          state = await readState();
          if (state.visible && state.button === 'Check Again') break;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }

        console.log('missing-installer state', JSON.stringify(state));
        assert(state.visible, 'App update banner should still announce the release');
        assert(state.versions.includes(releaseVersion), `Unexpected version line: ${state.versions}`);
        assert(state.button === 'Check Again', `Expected a recheck action, got "${state.button}"`);
        assert(!state.disabled, 'The recheck action should be available');
        assert(!state.progressHidden, 'The update status line should be visible');
        assert(/still publishing/i.test(state.progress), `Unexpected status line: ${state.progress}`);

        const snapshot = await win.webContents.executeJavaScript('window.kyrolll.getSnapshot()');
        assert(snapshot.appUpdate?.downloadAvailable === false, 'Installer should be marked unavailable');
        assert(snapshot.appUpdate?.downloadUrl?.endsWith('.dmg'), 'Installer URL should be kept for the retry');

        await win.webContents.executeJavaScript("document.querySelector('#app-update-download').click()");

        for (let attempt = 0; attempt < 60; attempt += 1) {
          state = await readState();
          if (!state.toastHidden && /not published yet/i.test(state.toast)) break;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }

        console.log('recheck state', JSON.stringify(state));
        assert(!state.toastHidden && /not published yet/i.test(state.toast), `Unexpected toast: ${state.toast}`);
        assert(opened.length === 0, `No browser page should open, got ${JSON.stringify(opened)}`);
        assert(fs.readdirSync(downloadsDir).length === 0, 'No file should be written for a missing installer');
        console.log('SMOKE APP MISSING OK');
      } catch (err) {
        console.error('SMOKE APP MISSING FAIL:', err.stack || err.message);
        process.exitCode = 1;
      } finally {
        server.close();
        app.quit();
      }
    });
  });
});
