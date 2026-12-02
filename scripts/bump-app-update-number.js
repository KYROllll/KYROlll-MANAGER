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
 * Numbering is strictly sequential — there are no skipped versions. Every file
 * must already carry the same number and version, and the only accepted moves
 * are "stay" (`--to` the current number) or "+1". A jump is refused before
 * anything is written, so a gap can never be created by a bad `--to`, a
 * hand-edited catalog or a half-finished repair.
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

/**
 * Read the number and version from every file that carries them and refuse to
 * continue unless they all agree. A disagreement means a half-finished edit,
 * and bumping on top of it would publish a version the installers do not carry.
 */
function readState() {
  const pkg = readJson('package.json');
  const lock = fs.existsSync(path.join(ROOT, LOCKFILE)) ? readJson(LOCKFILE) : null;
  const catalogs = CATALOGS.map((relativePath) => ({ relativePath, doc: readJson(relativePath) }));

  // The update number lives in package.json and both catalogs; the version
  // additionally lives in the lockfile (top level and workspace root).
  const numbers = [
    { file: 'package.json', value: toUpdateNumber(pkg.updateNumber) },
    ...catalogs.map(({ relativePath, doc }) => ({
      file: relativePath,
      value: toUpdateNumber(doc.app?.updateNumber),
    })),
  ];
  if (new Set(numbers.map((entry) => entry.value)).size !== 1 || numbers[0].value === 0) {
    throw new Error(
      `update number disagrees across files — ${numbers
        .map((entry) => `${entry.file}: ${entry.value || '(none)'}`)
        .join(', ')}`
    );
  }

  const current = numbers[0].value;
  const expected = alignedVersion(current);
  const versions = [
    { file: 'package.json', value: String(pkg.version || '') },
    ...(lock
      ? [
          { file: LOCKFILE, value: String(lock.version || '') },
          { file: `${LOCKFILE} (packages root)`, value: String(lock.packages?.['']?.version || '') },
        ]
      : []),
    ...catalogs.map(({ relativePath, doc }) => ({
      file: relativePath,
      value: String(doc.app?.latestVersion || ''),
    })),
  ];
  const drifted = versions.filter((entry) => entry.value !== expected);
  if (drifted.length) {
    throw new Error(
      `version must be ${expected} for update ${current} — ${drifted
        .map((entry) => `${entry.file}: ${entry.value || '(none)'}`)
        .join(', ')}`
    );
  }

  return { pkg, catalogs, current, version: expected };
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const { pkg, catalogs, current, version: currentVersion } = readState();

  const next = current + 1;
  const requested = options.to === null ? next : options.to;

  // No skipped versions: a release may re-publish the current number or move on
  // by exactly one, never further and never backwards.
  if (requested !== current && requested !== next) {
    throw new Error(
      `update number must stay at ${current} or move to ${next} (no skipped versions); got ${requested}`
    );
  }

  if (options.dryRun) {
    // The workflow captures stdout, so nothing else may be printed here.
    process.stdout.write(`${requested}\n`);
    return;
  }

  const version = alignedVersion(requested);
  const pkgRaw = fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8');

  // Replace only the top-level number and version, keeping the file's
  // formatting; it is read by humans and by electron-builder, and a rewrite
  // would churn it.
  const stampedPkg = pkgRaw
    .replace(/(\"version\"\s*:\s*\")[^\"]+(\")/, `$1${version}$2`)
    .replace(/(\"updateNumber\"\s*:\s*)\d+/, `$1${requested}`);
  if (stampedPkg !== pkgRaw) fs.writeFileSync(path.join(ROOT, 'package.json'), stampedPkg);

  const written = [];
  for (const { relativePath, doc } of catalogs) {
    if (!doc.app) throw new Error(`${relativePath} has no app block to bump`);
    const app = { ...doc.app, latestVersion: version, updateNumber: requested };
    if (JSON.stringify(app) === JSON.stringify(doc.app)) continue;
    doc.app = app;
    // `updatedAt` belongs to the catalog sync in the publish job; this write is
    // local to the build until the installers are live.
    fs.writeFileSync(path.join(ROOT, relativePath), `${JSON.stringify(doc, null, 2)}\n`);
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

  setOutput('update_number', String(requested));
  setOutput('previous_update_number', String(current));

  console.log(
    requested === current
      ? `update number already ${requested} (version ${version})`
      : `update number ${current} → ${requested} (version ${currentVersion} → ${version})`
  );
  if (written.length) console.log(`bumped ${written.join(', ')}`);
}

try {
  main();
} catch (err) {
  console.error(`update number bump failed: ${err.message || err}`);
  process.exitCode = 1;
}
