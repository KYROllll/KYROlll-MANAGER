'use strict';

/**
 * Advances the release number an installed KYROlll MANAGER compares itself to.
 *
 * `src/main/appUpdate.js` treats a higher `updateNumber` on the same version as
 * a newer build, so every published build needs its own integer. The release
 * workflow bumps it on every push to `main`: this script writes the number into
 * `package.json` (which is packaged into the app) and into both catalogs, so
 * `npm run verify:build` sees the three files agree before anything is built
 * and the publish job commits them together with the new installers.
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

  // Replace only the top-level number and keep the file's formatting; it is
  // read by humans and by electron-builder, and a rewrite would churn it.
  const stampedPkg = pkgRaw.replace(/("updateNumber"\s*:\s*)\d+/, `$1${updateNumber}`);
  if (stampedPkg !== pkgRaw) fs.writeFileSync(pkgPath, stampedPkg);

  const written = [];
  for (const relativePath of CATALOGS) {
    const absolutePath = path.join(ROOT, relativePath);
    const doc = readJson(relativePath);
    if (!doc.app) throw new Error(`${relativePath} has no app block to bump`);
    if (Number(doc.app.updateNumber) === updateNumber) continue;
    doc.app = { ...doc.app, updateNumber };
    // `updatedAt` belongs to the catalog sync in the publish job; this write is
    // local to the build until the installers are live.
    fs.writeFileSync(absolutePath, `${JSON.stringify(doc, null, 2)}\n`);
    written.push(relativePath);
  }

  setOutput('update_number', String(updateNumber));
  setOutput('previous_update_number', String(current));

  console.log(
    updateNumber === current
      ? `update number already ${updateNumber}`
      : `update number ${current} → ${updateNumber} (version ${pkg.version})`
  );
  if (written.length) console.log(`bumped ${written.join(', ')}`);
}

try {
  main();
} catch (err) {
  console.error(`update number bump failed: ${err.message || err}`);
  process.exitCode = 1;
}
