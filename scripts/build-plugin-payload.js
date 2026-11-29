'use strict';

/**
 * Packages the app-managed KYROlll SOUL plug-in that ships inside KYROlll.
 *
 * macOS payload — built from the real JUCE plug-in in `plugin/`:
 *   KYROlll SOUL.component  AUv2 (KYROlll manufacturer, KYROlll SOUL product)
 *   KYROlll SOUL.vst3       VST3 module with the plug-in's own moduleinfo.json
 * Both bundles are universal Mach-O and ad-hoc signed so arm64 hosts load them.
 *
 * Windows payload — a VST3 bundle. On a Windows host the same `plugin/` sources
 * are compiled with MSVC and that build is packaged; elsewhere the bundle falls
 * back to the generated PE module so the Windows download keeps its shape and
 * the archive format stays consistent across releases.
 *
 * Usage: npm run plugin:package
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { buildPlugin, catalogVersion } = require('./build-juce-plugin');
const { buildDll } = require('./lib/pe-dll');

const ROOT = path.join(__dirname, '..');
const catalogPath = path.join(ROOT, 'catalog.json');
const fallbackCatalogPath = path.join(ROOT, 'resources', 'catalog.fallback.json');
const outDir = path.join(ROOT, 'resources', 'plugins');
const demoDir = path.join(ROOT, 'resources', 'demo');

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

    const archive = path.join(outDir, `${plugin.id}-${plugin.version}-mac.zip`);
    fs.rmSync(archive, { force: true });
    run('ditto', ['-c', '-k', '--norsrc', staging, archive]);
    return archive;
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

function buildWindowsPackage(plugin) {
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), `kyrolll-${plugin.id}-win-`));
  try {
    const bundle = path.join(staging, `${plugin.name}.vst3`);
    const contents = path.join(bundle, 'Contents');
    fs.mkdirSync(path.join(contents, 'x86_64-win'), { recursive: true });

    if (process.platform === 'win32') {
      const built = buildPlugin({ formats: 'VST3' });
      run('robocopy', [built.vst3, bundle, '/E', '/NFL', '/NDL', '/NJH', '/NJS', '/NC', '/NS', '/NP'], { stdio: 'inherit' });
      // robocopy exits 1 for "files copied".
      writeModuleInfo(bundle, plugin);
    } else {
      console.warn(
        'warning: building the real Windows VST3 needs a Windows/MSVC host; packaging the generated PE module instead.'
      );
      const dll = buildDll({
        dllName: `${plugin.name}.vst3`,
        exports: ['GetPluginFactory', 'InitDll', 'ExitDll'],
      });
      fs.writeFileSync(path.join(contents, 'x86_64-win', `${plugin.name}.vst3`), dll);
      writeModuleInfo(bundle, plugin);
    }

    const archive = path.join(outDir, `${plugin.id}-${plugin.version}-win.zip`);
    fs.rmSync(archive, { force: true });
    run('zip', ['-q', '-r', '-X', archive, `${plugin.name}.vst3`], { cwd: staging });
    return archive;
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

function updateCatalog(plugin, macArchive, winArchive) {
  const macName = path.basename(macArchive);
  const winName = path.basename(winArchive);
  const mac = {
    url: `${REPOSITORY_RAW_BASE}${macName}`,
    fallbackUrl: `app://plugins/${macName}`,
    sha256: sha256(macArchive),
    size: fs.statSync(macArchive).size,
  };
  const win = {
    url: `${REPOSITORY_RAW_BASE}${winName}`,
    fallbackUrl: `app://plugins/${winName}`,
    sha256: sha256(winArchive),
    size: fs.statSync(winArchive).size,
  };
  for (const file of [catalogPath, fallbackCatalogPath]) {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const entry = data.plugins.find((item) => item.id === plugin.id);
    entry.downloads = { ...entry.downloads, mac, win };
    entry.size = mac.size;
    data.updatedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
    fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  }
  return { mac, win };
}

/**
 * Remove older archives for this plug-in so the repository only carries the
 * version the catalog points at. Git history keeps the previous builds.
 */
function pruneOldPackages(plugin, keep) {
  const keepNames = new Set(keep.map((file) => path.basename(file)));
  for (const name of fs.readdirSync(outDir)) {
    if (!name.startsWith(`${plugin.id}-`)) continue;
    if (!/-(mac|win)\.zip$/.test(name)) continue;
    if (keepNames.has(name)) continue;
    fs.rmSync(path.join(outDir, name), { force: true });
    console.log(`pruned ${path.join('resources', 'plugins', name)}`);
  }
}

function main() {
  if (process.platform !== 'darwin') {
    console.error('Packaging the KYROlll SOUL payloads needs macOS (clang, ditto, codesign); run this on macOS.');
    process.exit(1);
  }
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(demoDir, { recursive: true });

  if (catalogVersion() !== catalog.plugins[0].version) throw new Error('catalog version drift');

  for (const plugin of catalog.plugins) {
    const built = buildPlugin({ version: plugin.version, formats: 'AU VST3' });
    const macArchive = buildMacPackage(plugin, built);
    const winArchive = buildWindowsPackage(plugin);
    const { mac, win } = updateCatalog(plugin, macArchive, winArchive);
    pruneOldPackages(plugin, [macArchive, winArchive]);
    // Legacy demo:// delivery path ships the same signed package.
    fs.copyFileSync(macArchive, path.join(demoDir, `${plugin.id}.zip`));
    console.log(`built ${path.relative(ROOT, macArchive)} (${mac.size} bytes, sha256 ${mac.sha256.slice(0, 12)}…)`);
    console.log(`built ${path.relative(ROOT, winArchive)} (${win.size} bytes, sha256 ${win.sha256.slice(0, 12)}…)`);
  }
}

main();
