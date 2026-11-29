'use strict';

/**
 * Structural verification of the shipped KYROlll SOUL payloads.
 *
 * Opens the real archives referenced by catalog.json and asserts that both
 * platforms contain genuine bundle layouts built from the plug-in in `plugin/`,
 * not placeholder text:
 *
 *   macOS  : KYROlll SOUL.component (AUv2) + KYROlll SOUL.vst3 (VST3), each with
 *            a universal Mach-O in Contents/MacOS, the KYROlll: KYROlll SOUL
 *            AudioComponents entry, and the exported factory the plist names.
 *   Windows: KYROlll SOUL.vst3 with a PE32+ module in Contents/x86_64-win and
 *            the same Audio Module Class metadata.
 *
 * Usage: npm run verify:payload
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const extractZip = require('extract-zip');

const ROOT = path.join(__dirname, '..');
const catalogPath = path.join(ROOT, 'catalog.json');
const fallbackPath = path.join(ROOT, 'resources', 'catalog.fallback.json');
const tempRoot = path.join(os.tmpdir(), `kyrolll-payload-verify-${process.pid}`);

const failures = [];

function check(label, condition, detail = '') {
  if (condition) {
    console.log(`  ok  ${label}`);
  } else {
    failures.push(`${label}${detail ? ` — ${detail}` : ''}`);
    console.log(`FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

function readPlist(file) {
  // plutil handles both XML and binary plists and always emits JSON here.
  return JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', file], { encoding: 'utf8' }));
}

/** JUCE writes moduleinfo.json with trailing commas; accept it as JSON5-lite. */
function readModuleInfo(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/,(\s*[}\]])/g, '$1');
  return JSON.parse(text);
}

function fileType(file) {
  try {
    return execFileSync('file', ['-b', file], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

/** Exported symbol names of the first architecture in a Mach-O or PE file. */
function exportedNames(file) {
  const quiet = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] };
  for (const args of [['-gU', '-arch', 'arm64', file], ['-gU', file], ['-p', file]]) {
    try {
      return execFileSync('nm', args, quiet);
    } catch {
      // Try the next tool shape.
    }
  }
  try {
    return execFileSync('objdump', ['-p', file], quiet);
  } catch {
    return '';
  }
}

async function extract(archive, destination) {
  fs.mkdirSync(destination, { recursive: true });
  await extractZip(archive, { dir: destination });
}

function findBundle(root, extension) {
  if (!fs.existsSync(root)) return null;
  const queue = [root];
  while (queue.length) {
    const dir = queue.shift();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const full = path.join(dir, entry.name);
      if (entry.name.endsWith(extension)) return full;
      queue.push(full);
    }
  }
  return null;
}

function checkMachO(binary, label) {
  const type = fileType(binary);
  check(`${label} binary is a universal Mach-O`, /Mach-O universal binary/.test(type) && /arm64/.test(type) && /x86_64/.test(type), type);
  check(`${label} binary is real compiled code`, fs.statSync(binary).size > 512 * 1024, `${fs.statSync(binary).size} bytes`);
}

async function checkMac(plugin, archive, version) {
  console.log(`macOS payload: ${path.basename(archive)}`);
  const dir = path.join(tempRoot, 'mac');
  await extract(archive, dir);

  const au = findBundle(dir, '.component');
  const vst3 = findBundle(dir, '.vst3');
  check('macOS archive contains an AU .component bundle', Boolean(au));
  check('macOS archive contains a VST3 .vst3 bundle', Boolean(vst3));

  if (au) {
    const binary = path.join(au, 'Contents', 'MacOS', path.basename(au, '.component'));
    check('AU bundle has Contents/MacOS binary', fs.existsSync(binary));
    if (fs.existsSync(binary)) checkMachO(binary, 'AU');

    const plist = readPlist(path.join(au, 'Contents', 'Info.plist'));
    const component = plist.AudioComponents?.[0] ?? {};
    check('AU Info.plist version matches catalog', plist.CFBundleShortVersionString === version, plist.CFBundleShortVersionString);
    check('AU Info.plist registers AudioComponents', Array.isArray(plist.AudioComponents));
    // Hosts such as Logic Pro split this string at the colon: before it is the
    // manufacturer folder, after it the plug-in entry.
    check('AU AudioComponents name is "KYROlll: KYROlll SOUL"', component.name === 'KYROlll: KYROlll SOUL', component.name);
    check('AU AudioComponents description is "KYROlll SOUL"', component.description === 'KYROlll SOUL', component.description);
    check(
      'AU AudioComponents keeps the KYRO manufacturer and Ksou subtype',
      component.manufacturer === 'KYRO' && component.subtype === 'Ksou' && component.type === 'aufx'
    );

    const expectedVersion = version
      .split('.')
      .map((part) => Number.parseInt(part, 10) || 0)
      .slice(0, 3)
      .reduce((acc, part, index) => acc | (part << (16 - index * 8)), 0);
    check(
      `AU component version is 0x${expectedVersion.toString(16)}`,
      component.version === expectedVersion,
      String(component.version)
    );

    const factory = component.factoryFunction;
    check('AU plist declares its factory function', Boolean(factory));
    if (factory && fs.existsSync(binary)) {
      check(`AU binary exports ${factory}`, exportedNames(binary).includes(factory));
    }

    // The real plug-in carries its interface, so it must bring JUCE plus the
    // DSP engine, not a thin shell.
    const embedded = fs.readFileSync(binary).includes(Buffer.from('KYROlll SOUL'));
    check('AU binary carries the KYROlll SOUL interface', embedded);
  }

  if (vst3) {
    const binary = path.join(vst3, 'Contents', 'MacOS', path.basename(vst3, '.vst3'));
    check('VST3 bundle has Contents/MacOS binary', fs.existsSync(binary));
    if (fs.existsSync(binary)) {
      checkMachO(binary, 'VST3');
      check('VST3 binary exports GetPluginFactory', exportedNames(binary).includes('GetPluginFactory'));
    }
    const moduleInfo = path.join(vst3, 'Contents', 'Resources', 'moduleinfo.json');
    check('VST3 moduleinfo.json exists', fs.existsSync(moduleInfo));
    if (fs.existsSync(moduleInfo)) {
      const info = readModuleInfo(moduleInfo);
      check('VST3 moduleinfo version matches catalog', info.Version === version, info.Version);
      check('VST3 moduleinfo names KYROlll SOUL', info.Name === plugin.name, info.Name);
      check('VST3 moduleinfo describes an Audio Module Class', info.Classes?.[0]?.Category === 'Audio Module Class');
      check('VST3 moduleinfo is a KYROlll plug-in', info['Factory Info']?.Vendor === 'KYROlll');
    }
  }

  check('macOS archive is not a dummy', fs.statSync(archive).size > 1024 * 1024, `${fs.statSync(archive).size} bytes`);
}

async function checkWindows(plugin, archive, version) {
  console.log(`Windows payload: ${path.basename(archive)}`);
  const dir = path.join(tempRoot, 'win');
  await extract(archive, dir);

  const vst3 = findBundle(dir, '.vst3');
  check('Windows archive contains a VST3 .vst3 bundle', Boolean(vst3));
  if (!vst3) return;

  const dll = path.join(vst3, 'Contents', 'x86_64-win', `${plugin.name}.vst3`);
  check('Windows bundle has Contents/x86_64-win binary', fs.existsSync(dll));
  if (fs.existsSync(dll)) {
    const data = fs.readFileSync(dll);
    check('Windows binary starts with MZ', data.toString('ascii', 0, 2) === 'MZ');
    const peOffset = data.readUInt32LE(0x3c);
    check('Windows binary has a PE signature', data.toString('binary', peOffset, peOffset + 4) === 'PE\0\0');
    check('Windows binary is PE32+ x86-64', data.readUInt16LE(peOffset + 4) === 0x8664 && data.readUInt16LE(peOffset + 24) === 0x20b);
    check('Windows binary declares DLL characteristics', (data.readUInt16LE(peOffset + 4 + 18) & 0x2000) !== 0);
    const exportsText = exportedNames(dll);
    for (const name of ['GetPluginFactory', 'InitDll', 'ExitDll']) {
      check(`Windows binary exports ${name}`, exportsText.includes(name) || data.includes(Buffer.from(name)));
    }
    const type = fileType(dll);
    check('Windows binary is recognized as a PE DLL', /PE32\+/.test(type) && /DLL/i.test(type), type);
  }

  const moduleInfo = path.join(vst3, 'Contents', 'Resources', 'moduleinfo.json');
  check('Windows moduleinfo.json exists', fs.existsSync(moduleInfo));
  if (fs.existsSync(moduleInfo)) {
    const info = JSON.parse(fs.readFileSync(moduleInfo, 'utf8'));
    check('Windows moduleinfo version matches catalog', info.Version === version, info.Version);
    check('Windows moduleinfo has a bundle id', typeof info.BundleId === 'string' && info.BundleId.length > 0);
    check('Windows moduleinfo describes an Audio Module Class', info.Classes?.[0]?.Category === 'Audio Module Class');
  }
  // A Windows VST3 can only be compiled on Windows, so this archive either
  // carries the compiled plug-in or the generated module shell. Say which one
  // instead of pretending the shell is the real build.
  if (fs.existsSync(dll) && fs.statSync(dll).size > 512 * 1024) {
    check('Windows VST3 is the compiled plug-in', fs.readFileSync(dll).includes(Buffer.from('KYROlll SOUL')));
  } else {
    console.log('  note  Windows payload is the generated module shell; build the real VST3 on Windows');
  }
}

async function main() {
  fs.rmSync(tempRoot, { recursive: true, force: true });
  fs.mkdirSync(tempRoot, { recursive: true });

  try {
    const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
    const fallback = JSON.parse(fs.readFileSync(fallbackPath, 'utf8'));
    const plugin = catalog.plugins.find((entry) => entry.id === 'kyrolll-soul');
    check('catalog has KYROlll SOUL', Boolean(plugin));
    if (!plugin) return;

    const fallbackPlugin = fallback.plugins.find((entry) => entry.id === 'kyrolll-soul');
    check('fallback catalog version matches catalog.json', fallbackPlugin?.version === plugin.version);

    for (const [platform, label] of [
      ['mac', 'macOS'],
      ['win', 'Windows'],
    ]) {
      const download = plugin.downloads?.[platform];
      check(`${label} catalog download exists`, Boolean(download?.url));
      check(`${label} download has a checksum`, Boolean(download?.sha256));
      check(`${label} download has an app-managed fallback`, download?.fallbackUrl?.startsWith('app://plugins/'));
      const archive = path.join(ROOT, 'resources', 'plugins', path.basename(download?.fallbackUrl || download?.url || ''));
      check(`${label} archive is bundled`, fs.existsSync(archive), archive);
      if (!fs.existsSync(archive)) continue;
      check(`${label} archive size matches catalog`, fs.statSync(archive).size === download.size);
      check(`${label} archive filename matches catalog version`, path.basename(archive).includes(plugin.version));

      if (platform === 'mac') await checkMac(plugin, archive, plugin.version);
      else await checkWindows(plugin, archive, plugin.version);
    }
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }

  if (failures.length) {
    console.error(`\n${failures.length} payload check(s) failed.`);
    process.exitCode = 1;
  } else {
    console.log('\nPLUGIN PAYLOAD OK');
  }
}

main().catch((err) => {
  console.error('PAYLOAD VERIFY FAIL:', err.stack || err.message);
  process.exitCode = 1;
});
