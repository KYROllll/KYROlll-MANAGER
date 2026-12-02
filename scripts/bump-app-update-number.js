'use strict';

/**
 * Advances the release number an installed KYROlll MANAGER compares itself to.
 *
 * The app version is derived from the update number: update 3 is version
 * `1.0.3`, update 4 is `1.0.4`, and so on. `src/main/appUpdate.js` compares
 * both, so a new update number always ships a new version string and a new
 * release tag. The release workflow bumps it on every push to `main`: this
 * script writes the number and version into `package.json` (packaged into the
 * app), `package-lock.json` and both catalogs, so `npm run verify:build` sees
 * the files agree before anything is built and the publish job commits them
 * together with the new installers.
 *
 * Usage:
 *   node scripts/bump-app-update-number.js --dry-run   # print the next number
 *   node scripts/bump-app-update-number.js             # current number + 1
 *   node scripts/bump-app-update-number.js --to 7      # exact number (CI)
 *
 * Env: GITHUB_OUTPUT (optional) — receives `update_number` and
 *      `previous_update_number`.
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const CATALOGS = ['catalog.json', path.join('resources', 'catalog.fallback.json')];
const LOCKFILE = 'package-lock.json';

/** The published app version always mirrors the update number: 3 → 1.0.3. */
function alignedVersion(updateNumber) {
  return `1.0.${updateNumber}`;
}

function setOutput(name, value) {
  const file = process.env.GITHUB_OUTPUT;
  if (!file) return;
  fs.appendFileSync(file, `${name}=${value}\n`);
}

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relativePath), 'utf8'));
}

function toUpdateNumber(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : 0;
}

function parseArgs(argv) {
  const options = { dryRun: false, to: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      options.dryRun = true;
      continue;
    }
    if (arg === '--to') {
      const value = Number(argv[i + 1]);
      if (!Number.isInteger(value) || value < 1) throw new Error('--to needs a positive integer');
      options.to = value;
      i += 1;
      continue;
    }
    throw new Error(`unknown argument ${arg}`);
  }
  return options;
}

const pkgPath = path.join(ROOT, 'package.json');
const pkgRaw = fs.readFileSync(pkgPath, 'utf8');
const pkg = JSON.parse(pkgRaw);

// A push that only bumped the catalogs (or a hand-edited package.json) must
// still move forward: take the highest number any of the three files carries.
const current = Math.max(
  toUpdateNumber(pkg.updateNumber),
  ...CATALOGS.map((relativePath) => toUpdateNumber(readJson(relativePath).app?.updateNumber)),
  0
);

function main() {
  const options = parseArgs(process.argv.slice(2));
  const updateNumber = options.to === null ? current + 1 : options.to;

  if (updateNumber < current) {
    throw new Error(`update number ${updateNumber} is older than the published ${current}`);
  }

  if (options.dryRun) {
    // The workflow captures stdout, so nothing else may be printed here.
    process.stdout.write(`${updateNumber}\n`);
    return;
  }

  const version = alignedVersion(updateNumber);

  // Replace only the top-level number and version, keeping the file's
  // formatting; it is read by humans and by electron-builder, and a rewrite
  // would churn it.
  const stampedPkg = pkgRaw
    .replace(/("version"\s*:\s*")[^"]+(")/, `$1${version}$2`)
    .replace(/("updateNumber"\s*:\s*)\d+/, `$1${updateNumber}`);
  if (stampedPkg !== pkgRaw) fs.writeFileSync(pkgPath, stampedPkg);

  const written = [];
  for (const relativePath of CATALOGS) {
    const absolutePath = path.join(ROOT, relativePath);
    const doc = readJson(relativePath);
    if (!doc.app) throw new Error(`${relativePath} has no app block to bump`);
    const app = { ...doc.app, latestVersion: version, updateNumber };
    if (JSON.stringify(app) === JSON.stringify(doc.app)) continue;
    doc.app = app;
    // `updatedAt` belongs to the catalog sync in the publish job; this write is
    // local to the build until the installers are live.
    fs.writeFileSync(absolutePath, `${JSON.stringify(doc, null, 2)}\n`);
    written.push(relativePath);
  }

  const lockPath = path.join(ROOT, LOCKFILE);
  if (fs.existsSync(lockPath)) {
    const lock = readJson(LOCKFILE);
    const rootPackage = lock.packages && lock.packages[''];
    if (lock.version !== version || (rootPackage && rootPackage.version !== version)) {
      lock.version = version;
      if (rootPackage) rootPackage.version = version;
      fs.writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
      written.push(LOCKFILE);
    }
  }

  setOutput('update_number', String(updateNumber));
  setOutput('previous_update_number', String(current));

  console.log(
    updateNumber === current
      ? `update number already ${updateNumber} (version ${version})`
      : `update number ${current} → ${updateNumber} (version ${pkg.version} → ${version})`
  );
  if (written.length) console.log(`bumped ${written.join(', ')}`);
}

try {
  main();
} catch (err) {
  console.error(`update number bump failed: ${err.message || err}`);
  process.exitCode = 1;
}
