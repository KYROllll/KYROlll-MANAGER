'use strict';

/**
 * Writes the real size and SHA-256 of freshly built installers into both
 * catalogs, so an installed KYROlll MANAGER can verify the download before it
 * offers **Install Update**.
 *
 * `catalog.json` is what the app refreshes from the repository and
 * `resources/catalog.fallback.json` is the copy bundled inside the app; they
 * must describe the same release, so both are written in one pass. The files
 * are only touched when a value actually changes.
 *
 * Usage:
 *   node scripts/sync-app-release-catalog.js \
 *     --mac-arm64 release/KYROlll-MANAGER-1.0.1-arm64.dmg \
 *     --mac-intel release/KYROlll-MANAGER-1.0.1-x64.dmg \
 *     --win       release/KYROlll-MANAGER-Setup-1.0.1.exe
 *
 * Env: GITHUB_OUTPUT (optional) — receives `changed` and the asset list.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const REPOSITORY = process.env.RELEASE_REPOSITORY || 'KYROllll/KYROlll-MANAGER';
const RELEASE_ROOT = `https://github.com/${REPOSITORY}/releases/latest/download/`;
const CATALOGS = ['catalog.json', path.join('resources', 'catalog.fallback.json')];

function fail(message) {
  console.error(`catalog sync failed: ${message}`);
  process.exitCode = 1;
}

function setOutput(name, value) {
  const file = process.env.GITHUB_OUTPUT;
  if (!file) return;
  fs.appendFileSync(file, `${name}=${value}\n`);
}

function parseArgs(argv) {
  const options = {};
  const keys = {
    '--mac-arm64': 'macArm64',
    '--mac-intel': 'macIntel',
    '--win': 'win',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const key = keys[argv[i]];
    if (!key) fail(`unknown argument ${argv[i]}`);
    const value = argv[i + 1];
    if (!value || value.startsWith('--')) fail(`${argv[i]} needs a file path`);
    options[key] = value;
    i += 1;
  }
  return options;
}

function sha256(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    fs.createReadStream(file)
      .on('error', reject)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')));
  });
}

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relativePath), 'utf8'));
}

async function main() {
  const files = parseArgs(process.argv.slice(2));
  if (process.exitCode) return;

  const pkg = readJson('package.json');
  const { version, updateNumber } = pkg;

  // The catalog must point at the names electron-builder actually produced,
  // otherwise <releases/latest/download/…> 404s and the banner falls back to
  // "still publishing".
  const expected = {
    macArm64: `KYROlll-MANAGER-${version}-arm64.dmg`,
    macIntel: `KYROlll-MANAGER-${version}-x64.dmg`,
    win: `KYROlll-MANAGER-Setup-${version}.exe`,
  };

  const downloads = {};
  for (const [key, name] of Object.entries(expected)) {
    const file = files[key];
    if (!file) {
      fail(`missing --${key === 'win' ? 'win' : key === 'macArm64' ? 'mac-arm64' : 'mac-intel'} <file>`);
      return;
    }
    if (!fs.existsSync(file)) {
      fail(`${file} does not exist`);
      return;
    }
    if (path.basename(file) !== name) {
      fail(`${file} is not the ${version} ${key} installer (expected ${name})`);
      return;
    }
    downloads[key] = {
      url: `${RELEASE_ROOT}${name}`,
      size: fs.statSync(file).size,
      sha256: await sha256(file),
    };
    console.log(`${key.padEnd(9)} ${name} ${downloads[key].size} bytes ${downloads[key].sha256}`);
  }

  const now = new Date();
  const releasedAt = now.toISOString().slice(0, 10);
  const changes = [];

  for (const relativePath of CATALOGS) {
    const absolutePath = path.join(ROOT, relativePath);
    const doc = readJson(relativePath);
    const app = doc.app || {};
    const versionChanged = app.latestVersion !== version;

    doc.schemaVersion = doc.schemaVersion || 2;
    doc.app = {
      ...app,
      latestVersion: version,
      updateNumber,
      // A same-version re-release keeps its original date; a new version gets
      // the day it was published.
      releasedAt: versionChanged || !app.releasedAt ? releasedAt : app.releasedAt,
      downloads,
    };

    // Compare without the timestamp first: a no-op run must not produce a
    // commit that only moves `updatedAt`.
    const current = fs.readFileSync(absolutePath, 'utf8');
    if (`${JSON.stringify(doc, null, 2)}\n` !== current) {
      doc.updatedAt = now.toISOString().replace(/\.\d{3}Z$/, 'Z');
      fs.writeFileSync(absolutePath, `${JSON.stringify(doc, null, 2)}\n`);
      changes.push(relativePath);
    }
  }

  if (changes.length) {
    console.log(`updated ${changes.join(', ')} for ${version} (update number ${updateNumber})`);
  } else {
    console.log(`${version} is already pinned in both catalogs; nothing to write.`);
  }

  setOutput('changed', String(changes.length > 0));
  setOutput('version', version);
  setOutput('tag', `v${version}`);
  setOutput('asset_names', Object.values(expected).join(','));
}

main().catch((err) => {
  fail(err.message || String(err));
});
