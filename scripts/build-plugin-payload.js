'use strict';

/**
 * Packages the app-managed KYROlll SOUL plug-in that ships inside KYROlll.
 *
 * macOS payload — built from the real JUCE plug-in in `plugin/`:
 *   KYROlll SOUL.component  AUv2 (KYROlll manufacturer, KYROlll SOUL product)
 *   KYROlll SOUL.vst3       VST3 module with the plug-in's own moduleinfo.json
 * Both bundles are universal Mach-O and ad-hoc signed so arm64 hosts load them.
 *
 * Windows payload — the same `plugin/` sources compiled with MSVC into a VST3
 * bundle for x86_64, produced on Windows (locally or by the
 * build-windows-vst3 workflow). There is no stand-in binary: if the Windows
 * archive for the catalog version is missing, the Windows download is left out
 * of the catalog entirely instead of shipping a module shell.
 *
 * Usage:
 *   npm run plugin:package           # package the payloads this host can build
 *   node scripts/build-plugin-payload.js --windows   # on Windows, VST3 only
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { buildPlugin, catalogVersion } = require('./build-juce-plugin');

const ROOT = path.join(__dirname, '..');
const catalogPath = path.join(ROOT, 'catalog.json');
const fallbackCatalogPath = path.join(ROOT, 'resources', 'catalog.fallback.json');
const outDir = path.join(ROOT, 'resources', 'plugins');
const demoDir = path.join(ROOT, 'resources', 'demo');
const reportPath = path.join(ROOT, 'build', 'plugin', 'windows-payload.json');

const IS_WINDOWS = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';

/** A compiled JUCE VST3 is several megabytes; anything this small is a stub. */
const MIN_COMPILED_VST3_BYTES = 1024 * 1024;

/**
 * Plugin packages are versioned files in the repository. The catalog points
 * at the raw GitHub URL so an already-installed KYROlll MANAGER can download
 * a newly published plug-in without waiting for an app update. The bundled
 * app:// archive stays as the offline fallback.
 */
const REPOSITORY_RAW_BASE =
  'https://raw.githubusercontent.com/KYROllll/KYROlll-MANAGER/main/resources/plugins/';

const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));

function run(command, args, options = {}) {
  execFileSync(command, args, { stdio: 'inherit', ...options });
}

function vst3ModuleInfo(plugin) {
  return {
    Name: plugin.name,
    Version: plugin.version,
    BundleId: `${plugin.identifier}.vst3`,
    'Factory Info': {
      Vendor: 'KYROlll',
      URL: 'https://kyrolll.store',
      'E-Mail': 'support@kyrolll.store',
      Flags: 'kNoFlags',
    },
    Classes: [
      {
        // The class id JUCE assigns this plug-in; keep it identical to the
        // macOS moduleinfo.json so hosts agree on both platforms.
        CID: 'ABCDEF019182FAEB4B59524F4B736F75',
        Category: 'Audio Module Class',
        Name: plugin.name,
        Vendor: 'KYROlll',
        Version: plugin.version,
        SDKVersion: 'VST 3.8.0',
        'Sub Categories': ['Fx'],
        'Class Flags': 0,
        Cardinality: 2147483647,
      },
    ],
  };
}

function writeModuleInfo(bundle, plugin) {
  const resources = path.join(bundle, 'Contents', 'Resources');
  fs.mkdirSync(resources, { recursive: true });
  fs.writeFileSync(
    path.join(resources, 'moduleinfo.json'),
    `${JSON.stringify(vst3ModuleInfo(plugin), null, 2)}\n`,
    'utf8'
  );
}

function signBundle(bundle) {
  // Ad-hoc signature: required for arm64 to load the bundle at all.
  run('codesign', ['--force', '--deep', '--sign', '-', '--timestamp=none', bundle]);
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function buildMacPackage(plugin, built) {
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), `kyrolll-${plugin.id}-mac-`));
  try {
    // Copy the compiled bundles exactly as the plug-in build leaves them, then
    // re-sign in place: `ditto` keeps bundle layout, code and metadata intact.
    run('ditto', [built.au, path.join(staging, `${plugin.name}.component`)]);
    run('ditto', [built.vst3, path.join(staging, `${plugin.name}.vst3`)]);

    const au = path.join(staging, `${plugin.name}.component`);
    const vst3 = path.join(staging, `${plugin.name}.vst3`);

    const auVersion = execFileSync('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', path.join(au, 'Contents', 'Info.plist')], {
      encoding: 'utf8',
    }).trim();
    if (auVersion !== plugin.version) throw new Error(`AU version ${auVersion} does not match catalog ${plugin.version}`);

    signBundle(au);
    signBundle(vst3);

    fs.mkdirSync(outDir, { recursive: true });
    const archive = path.join(outDir, `${plugin.id}-${plugin.version}-mac.zip`);
    fs.rmSync(archive, { force: true });
    run('ditto', ['-c', '-k', '--norsrc', staging, archive]);
    return archive;
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

/** Zip a staged folder on Windows without adding any third-party dependency. */
function zipDirectory(staging, archive, entryName) {
  fs.rmSync(archive, { force: true });
  const quote = (value) => `'${String(value).replace(/'/g, "''")}'`;
  const script = [
    `Compress-Archive -Path ${quote(path.join(staging, entryName))}`,
    `-DestinationPath ${quote(archive)}`,
    '-CompressionLevel Optimal',
    '-Force',
  ].join(' ');
  execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: 'inherit' });
}

function buildWindowsPackage(plugin) {
  if (!IS_WINDOWS) {
    throw new Error('The Windows VST3 can only be compiled on Windows; run this there or use the build-windows-vst3 workflow.');
  }

  const built = buildPlugin({ version: plugin.version, formats: 'VST3' });
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), `kyrolll-${plugin.id}-win-`));
  try {
    const bundle = path.join(staging, `${plugin.name}.vst3`);
    fs.cpSync(built.vst3, bundle, { recursive: true });
    // Prefer JUCE's own moduleinfo (real class id and SDK version); fall back to
    // the catalog metadata only when the build omitted it.
    if (!fs.existsSync(path.join(bundle, 'Contents', 'Resources', 'moduleinfo.json'))) {
      writeModuleInfo(bundle, plugin);
    }

    fs.mkdirSync(outDir, { recursive: true });
    const archive = path.join(outDir, `${plugin.id}-${plugin.version}-win.zip`);
    zipDirectory(staging, archive, `${plugin.name}.vst3`);
    return archive;
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

/** The Windows archive this repository already carries, if it is a real build. */
function existingWindowsPackage(plugin) {
  const archive = path.join(outDir, `${plugin.id}-${plugin.version}-win.zip`);
  if (!fs.existsSync(archive)) return null;
  if (fs.statSync(archive).size < MIN_COMPILED_VST3_BYTES) return null;
  return archive;
}

function downloadEntry(archive) {
  const name = path.basename(archive);
  return {
    url: `${REPOSITORY_RAW_BASE}${name}`,
    fallbackUrl: `app://plugins/${name}`,
    sha256: sha256(archive),
    size: fs.statSync(archive).size,
  };
}

/**
 * Write the catalog downloads for the payloads that actually exist. A platform
 * without a compiled archive gets no download at all, so the manager shows the
 * plug-in as unavailable instead of installing a stub.
 */
function updateCatalog(plugin, archives) {
  const downloads = {};
  if (archives.mac) downloads.mac = downloadEntry(archives.mac);
  if (archives.win) downloads.win = downloadEntry(archives.win);

  for (const file of [catalogPath, fallbackCatalogPath]) {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const entry = data.plugins.find((item) => item.id === plugin.id);
    entry.downloads = downloads;
    if (downloads.mac) entry.size = downloads.mac.size;
    data.updatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  }
  return downloads;
}

/**
 * Remove older archives for this plug-in so the repository only carries the
 * version the catalog points at. Git history keeps the previous builds.
 */
function pruneOldPackages(plugin, keep) {
  const keepNames = new Set(keep.filter(Boolean).map((file) => path.basename(file)));
  for (const name of fs.readdirSync(outDir)) {
    if (!name.startsWith(`${plugin.id}-`)) continue;
    if (!/-(mac|win)\.zip$/.test(name)) continue;
    if (keepNames.has(name)) continue;
    fs.rmSync(path.join(outDir, name), { force: true });
    console.log(`pruned ${path.join('resources', 'plugins', name)}`);
  }
}

function main() {
  if (process.argv.includes('--windows') && !IS_WINDOWS) {
    console.error('--windows packages the MSVC VST3 build and only runs on Windows; use the build-windows-vst3 workflow.');
    process.exit(1);
  }
  if (!IS_MAC && !IS_WINDOWS) {
    console.error('The KYROlll SOUL payloads build on macOS (AU + VST3) or Windows (VST3).');
    process.exit(1);
  }
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(demoDir, { recursive: true });

  if (catalogVersion() !== catalog.plugins[0].version) throw new Error('catalog version drift');

  for (const plugin of catalog.plugins) {
    const archives = { mac: null, win: null };

    if (IS_MAC) {
      const built = buildPlugin({ version: plugin.version, formats: 'AU VST3' });
      archives.mac = buildMacPackage(plugin, built);
      // A Windows archive published earlier for this exact version is reused
      // untouched; packaging on macOS never invents one.
      archives.win = existingWindowsPackage(plugin);
      if (!archives.win) {
        console.warn(
          'warning: no compiled Windows VST3 for this version; its download stays out of the catalog until build-windows-vst3 publishes it.'
        );
      }
      // Legacy demo:// delivery path ships the same signed package.
      fs.copyFileSync(archives.mac, path.join(demoDir, `${plugin.id}.zip`));
    } else {
      archives.win = buildWindowsPackage(plugin);
      const macArchive = path.join(outDir, `${plugin.id}-${plugin.version}-mac.zip`);
      archives.mac = fs.existsSync(macArchive) ? macArchive : null;
      if (!archives.mac) console.warn('warning: no macOS archive in resources/plugins; the catalog will not list one.');
    }

    const downloads = updateCatalog(plugin, archives);
    pruneOldPackages(plugin, [archives.mac, archives.win]);

    const summary = { version: plugin.version, mac: null, win: null };
    if (archives.mac) summary.mac = printPayload('mac', archives.mac, downloads.mac);
    if (archives.win) summary.win = printPayload('win', archives.win, downloads.win);

    if (IS_WINDOWS) {
      fs.mkdirSync(path.dirname(reportPath), { recursive: true });
      fs.writeFileSync(reportPath, `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
    }
  }
}

function printPayload(platform, archive, download) {
  const size = download ? download.size : fs.statSync(archive).size;
  const digest = download ? download.sha256 : sha256(archive);
  console.log(`built ${path.relative(ROOT, archive)} (${size} bytes, sha256 ${digest})`);
  console.log(`${platform} ${JSON.stringify({ size, sha256: digest })}`);
  return { file: path.relative(ROOT, archive), size, sha256: digest };
}

main();
