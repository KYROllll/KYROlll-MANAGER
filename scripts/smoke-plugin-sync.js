'use strict';

/**
 * Automatic plug-in sync smoke test.
 *
 * Covers the post-update flow end to end with real bundle folders:
 *   - an app version change auto-updates an installed plug-in,
 *   - old-version bundles with a different file name are removed,
 *   - a newer catalog on the same app version also auto-updates,
 *   - a plug-in the user uninstalled is never reinstalled.
 *
 * Usage: npm run smoke:plugin-sync
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const root = path.join(os.tmpdir(), 'kyrolll-plugin-sync-smoke');
const stateDir = path.join(root, 'state');
const auDir = path.join(root, 'au');
const vstDir = path.join(root, 'vst3');
const archiveDir = path.join(root, 'archives');
const catalogPath = path.join(root, 'catalog.json');

fs.rmSync(root, { recursive: true, force: true });
for (const dir of [stateDir, auDir, vstDir, archiveDir]) fs.mkdirSync(dir, { recursive: true });

process.env.KYROLLL_STATE_DIR = stateDir;
process.env.KYROLLL_COMPONENTS_DIR = auDir;
process.env.KYROLLL_VST3_DIR = vstDir;
process.env.KYROLLL_CATALOG_URL = `file://${catalogPath}`;
process.env.KYROLLL_RELEASE_FEED_URL = 'off';

function plist({ name, identifier, version }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>${identifier}</string>
  <key>CFBundleName</key><string>${name}</string>
  <key>CFBundleShortVersionString</key><string>${version}</string>
  <key>CFBundleVersion</key><string>${version}</string>
</dict>
</plist>
`;
}

/** Build a structurally real SOUL package for one version. */
function buildArchive(version) {
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'kyrolll-sync-bundles-'));
  try {
    for (const [extension, format] of [
      ['component', 'AU'],
      ['vst3', 'VST3'],
    ]) {
      const bundle = path.join(staging, `kyrolll SOUL.${extension}`);
      const contents = path.join(bundle, 'Contents');
      fs.mkdirSync(path.join(contents, 'MacOS'), { recursive: true });
      fs.writeFileSync(
        path.join(contents, 'Info.plist'),
        plist({ name: 'kyrolll SOUL', identifier: `store.kyrolll.soul.${format.toLowerCase()}`, version }),
        'utf8'
      );
      fs.writeFileSync(path.join(contents, 'MacOS', 'kyrolll SOUL'), `kyrolll SOUL ${version}\n`, { mode: 0o755 });
    }
    const archive = path.join(archiveDir, `kyrolll-soul-${version}-mac.zip`);
    execFileSync('ditto', ['-c', '-k', '--norsrc', staging, archive], { stdio: 'inherit' });
    return archive;
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

const archives = {};
function archiveFor(version) {
  if (!archives[version]) archives[version] = buildArchive(version);
  return archives[version];
}

function writeCatalog({ soulVersion, hazeVersion = '1.0.0' }) {
  const soulArchive = archiveFor(soulVersion);
  const soulSize = fs.statSync(soulArchive).size;
  const download = (file) => ({
    url: `file://${file}`,
    sha256: sha256(file),
    size: fs.statSync(file).size,
  });
  fs.writeFileSync(
    catalogPath,
    JSON.stringify(
      {
        schemaVersion: 2,
        channel: 'stable',
        app: { latestVersion: '1.0.20', updateNumber: 20, releaseNotes: ['App 1.0.20'] },
        plugins: [
          {
            id: 'kyrolll-soul',
            name: 'kyrolll SOUL',
            version: soulVersion,
            tagline: 'Analog soul, tape-worn and alive.',
            description: 'Automatic sync fixture.',
            identifier: 'store.kyrolll.soul',
            formats: ['AU', 'VST3'],
            size: soulSize,
            downloads: { mac: download(soulArchive), win: download(soulArchive) },
            releaseNotes: [`SOUL ${soulVersion} notes`],
            order: 1,
          },
          {
            id: 'kyrolll-haze',
            name: 'kyrolll HAZE',
            version: hazeVersion,
            tagline: 'Never installed on this machine.',
            description: 'Must stay uninstalled.',
            identifier: 'store.kyrolll.haze',
            formats: ['AU', 'VST3'],
            downloads: { mac: download(soulArchive), win: download(soulArchive) },
            releaseNotes: [`HAZE ${hazeVersion} notes`],
            order: 2,
          },
        ],
      },
      null,
      2
    ),
    'utf8'
  );
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function leftovers(dir) {
  return fs.readdirSync(dir).filter((entry) => /\.(staging|backup)-/.test(entry));
}

const { app } = require('electron');

app.whenReady().then(async () => {
  try {
    if (process.platform !== 'darwin') {
      console.log('SMOKE PLUGIN SYNC SKIPPED (macOS bundles only)');
      return;
    }

    const catalog = require('../src/main/catalog');
    const installer = require('../src/main/installer');
    const installedState = require('../src/main/installedState');
    const plugins = require('../src/main/plugins');
    const pluginSync = require('../src/main/pluginSync');

    // Marker rules: launch, app update and catalog-only change.
    assert(pluginSync.syncTrigger({ markerAppVersion: null, appVersion: '1.0.20' }) === 'launch', 'First run should be a launch');
    assert(
      pluginSync.syncTrigger({ markerAppVersion: '1.0.19', appVersion: '1.0.20' }) === 'app-update',
      'A changed app version should be an app update'
    );
    assert(
      pluginSync.syncTrigger({ markerAppVersion: '1.0.20', appVersion: '1.0.20' }) === 'catalog-update',
      'The same app version should be a catalog update'
    );

    // Start at 1.3.0 and install it like a user would.
    writeCatalog({ soulVersion: '1.3.0' });
    await catalog.init();
    await catalog.refresh();
    const oldPlugin = catalog.findPlugin('kyrolll-soul');
    assert(oldPlugin?.version === '1.3.0', `Expected catalog 1.3.0, got ${oldPlugin?.version}`);
    await installer.runInstall({ plugin: oldPlugin, onProgress: () => {} });

    // A stale bundle from an even older build with a different file name.
    const legacy = path.join(auDir, 'kyrolll SOUL Legacy.component');
    fs.cpSync(path.join(auDir, 'kyrolll SOUL.component'), legacy, { recursive: true });
    fs.writeFileSync(
      path.join(legacy, 'Contents', 'Info.plist'),
      plist({ name: 'kyrolll SOUL Legacy', identifier: 'store.kyrolll.soul.legacy', version: '1.2.0' }),
      'utf8'
    );

    // Publish 1.4.0 and pretend the manager itself just updated.
    writeCatalog({ soulVersion: '1.4.0' });
    await catalog.refresh();
    let state = await installedState.read();
    let bundles = await plugins.scan();
    const plan = pluginSync.planPluginSync({ catalog: catalog.getState().catalog, state, bundles });
    assert(plan.candidates.length === 1, `Expected 1 sync candidate, got ${plan.candidates.length}`);
    assert(plan.candidates[0].id === 'kyrolll-soul', `Wrong candidate: ${plan.candidates[0].id}`);
    assert(plan.candidates[0].fromVersion === '1.3.0', `Wrong fromVersion: ${plan.candidates[0].fromVersion}`);
    assert(plan.candidates[0].toVersion === '1.4.0', `Wrong toVersion: ${plan.candidates[0].toVersion}`);
    assert(
      plan.skipped.some((entry) => entry.id === 'kyrolll-haze' && entry.reason === 'not-installed'),
      'The never-installed plug-in should be skipped'
    );

    const progress = [];
    const first = await pluginSync.runPluginSync({
      appVersion: '1.0.20',
      trigger: 'app-update',
      catalog: catalog.getState().catalog,
      state,
      bundles,
      installPlugin: ({ plugin, previousBundles, onProgress }) =>
        installer.runInstall({ plugin, previousBundles, onProgress }),
      onProgress: (payload) => progress.push(payload),
    });

    assert(first.trigger === 'app-update', `Expected app-update trigger, got ${first.trigger}`);
    assert(first.updated.length === 1, `Expected 1 auto update, got ${first.updated.length}`);
    assert(first.updated[0].fromVersion === '1.3.0' && first.updated[0].toVersion === '1.4.0', 'Wrong update delta');
    assert(first.failed.length === 0, `Unexpected failures: ${JSON.stringify(first.failed)}`);
    assert(progress.some((entry) => entry.phase === 'updating'), 'Progress should report the running update');
    assert(progress.some((entry) => entry.phase === 'updated'), 'Progress should report the finished update');

    const marker = await pluginSync.readMarker();
    assert(marker.lastAppVersion === '1.0.20', `Marker app version wrong: ${marker.lastAppVersion}`);
    assert(marker.lastTrigger === 'app-update', `Marker trigger wrong: ${marker.lastTrigger}`);
    assert(marker.lastResult?.updated?.length === 1, 'Marker should keep the last result');

    state = await installedState.read();
    bundles = await plugins.scan();
    let views = plugins.buildPluginViews({ catalog: catalog.getState().catalog, state, bundles }).views;
    const soulView = views.find((view) => view.id === 'kyrolll-soul');
    const hazeView = views.find((view) => view.id === 'kyrolll-haze');
    assert(!fs.existsSync(legacy), 'The stale old-version bundle should be removed');
    assert(bundles.filter((bundle) => /soul/i.test(bundle.name)).length === 2, `Expected 2 SOUL bundles, got ${bundles.length}`);
    assert(soulView.installedVersion === '1.4.0', `SOUL should be 1.4.0, got ${soulView.installedVersion}`);
    assert(soulView.status === 'installed', `SOUL status should be installed, got ${soulView.status}`);
    assert(hazeView.status === 'not-installed', 'HAZE must stay uninstalled');
    assert(!fs.existsSync(path.join(auDir, 'kyrolll HAZE.component')), 'HAZE bundle must not be created');
    assert(leftovers(auDir).length === 0 && leftovers(vstDir).length === 0, 'Staging/backup folders were left behind');
    console.log('app update auto-updated SOUL 1.3.0 → 1.4.0 and removed the stale bundle');

    // Same app version, newer catalog: still updates.
    writeCatalog({ soulVersion: '1.5.0' });
    await catalog.refresh();
    state = await installedState.read();
    bundles = await plugins.scan();
    const second = await pluginSync.runPluginSync({
      appVersion: '1.0.20',
      trigger: pluginSync.syncTrigger({ markerAppVersion: marker.lastAppVersion, appVersion: '1.0.20' }),
      catalog: catalog.getState().catalog,
      state,
      bundles,
      installPlugin: ({ plugin, previousBundles, onProgress }) =>
        installer.runInstall({ plugin, previousBundles, onProgress }),
    });
    assert(second.trigger === 'catalog-update', `Expected catalog-update trigger, got ${second.trigger}`);
    assert(second.updated.length === 1, `Expected 1 catalog update, got ${second.updated.length}`);
    state = await installedState.read();
    bundles = await plugins.scan();
    views = plugins.buildPluginViews({ catalog: catalog.getState().catalog, state, bundles }).views;
    assert(views.find((view) => view.id === 'kyrolll-soul').installedVersion === '1.5.0', 'SOUL should be 1.5.0');
    console.log('catalog-only update auto-updated SOUL to 1.5.0');

    // Deliberate uninstall stays uninstalled even with a newer catalog.
    const soulViewBefore = views.find((view) => view.id === 'kyrolll-soul');
    await installer.uninstallPlugin({
      pluginId: 'kyrolll-soul',
      plugin: catalog.findPlugin('kyrolll-soul'),
      record: state.plugins['kyrolll-soul'],
      detectedPaths: soulViewBefore.detectedPaths,
    });
    writeCatalog({ soulVersion: '1.6.0' });
    await catalog.refresh();
    state = await installedState.read();
    bundles = await plugins.scan();
    const third = await pluginSync.runPluginSync({
      appVersion: '1.0.20',
      trigger: 'catalog-update',
      catalog: catalog.getState().catalog,
      state,
      bundles,
      installPlugin: ({ plugin, previousBundles, onProgress }) =>
        installer.runInstall({ plugin, previousBundles, onProgress }),
    });
    assert(third.updated.length === 0, `A removed plug-in must not be reinstalled: ${JSON.stringify(third.updated)}`);
    assert(third.skipped.includes('kyrolll-soul'), 'Removed SOUL should be reported as skipped');
    bundles = await plugins.scan();
    views = plugins.buildPluginViews({ catalog: catalog.getState().catalog, state, bundles }).views;
    assert(views.find((view) => view.id === 'kyrolll-soul').status === 'not-installed', 'SOUL must stay uninstalled');
    assert(!fs.existsSync(path.join(auDir, 'kyrolll SOUL.component')), 'AU bundle must not come back');
    assert(!fs.existsSync(path.join(vstDir, 'kyrolll SOUL.vst3')), 'VST3 bundle must not come back');
    console.log('intentionally uninstalled SOUL stayed uninstalled');

    console.log('SMOKE PLUGIN SYNC OK');
  } catch (err) {
    console.error('SMOKE PLUGIN SYNC FAIL:', err.stack || err.message);
    process.exitCode = 1;
  } finally {
    app.quit();
  }
});
