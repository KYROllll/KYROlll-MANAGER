'use strict';

/**
 * Decides whether a push to `main` actually needs a new installer build.
 *
 * The release workflow runs on every push, but building two DMGs and an NSIS
 * installer takes a long time. This script compares what is committed (the
 * version, the explicit update number and the size/SHA-256 of all three
 * installers in both catalogs) with what the matching GitHub release already
 * carries. When the release assets and the catalogs already describe the
 * current build, the workflow stops before it compiles anything — which is
 * also what keeps the catalog commit from re-triggering a release run.
 *
 * Any doubt (GitHub unreachable, release missing, asset sizes differ) returns
 * `build = true`: publishing a redundant build is safer than silently skipping
 * a release the installed app would never be offered.
 *
 * Usage: node scripts/app-release-plan.js
 * Env:   RELEASE_REPOSITORY, GITHUB_TOKEN (optional), GITHUB_OUTPUT
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const REPOSITORY = process.env.RELEASE_REPOSITORY || 'KYROllll/KYROlll-MANAGER';
const RELEASE_ROOT = `https://github.com/${REPOSITORY}/releases/latest/download/`;

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relativePath), 'utf8'));
}

function setOutput(name, value) {
  const file = process.env.GITHUB_OUTPUT;
  if (!file) return;
  fs.appendFileSync(file, `${name}=${value}\n`);
}

function isSha256(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
}

const pkg = readJson('package.json');
const catalog = readJson('catalog.json');
const fallback = readJson('resources/catalog.fallback.json');

const version = pkg.version;
const updateNumber = pkg.updateNumber;
const tag = `v${version}`;

// Artifact names come from package.json `build.mac.artifactName` and
// `build.win.artifactName`; the catalogs must point at exactly these.
const targets = [
  { key: 'macArm64', name: `KYROlll-MANAGER-${version}-arm64.dmg` },
  { key: 'macIntel', name: `KYROlll-MANAGER-${version}-x64.dmg` },
  { key: 'win', name: `KYROlll-MANAGER-Setup-${version}.exe` },
];

const reasons = [];

for (const [label, doc] of [
  ['catalog.json', catalog],
  ['resources/catalog.fallback.json', fallback],
]) {
  const app = doc.app || {};
  if (app.latestVersion !== version) {
    reasons.push(`${label} advertises ${app.latestVersion || 'no version'}, package.json is ${version}`);
  }
  if (Number(app.updateNumber) !== Number(updateNumber)) {
    reasons.push(`${label} carries update number ${app.updateNumber}, package.json is ${updateNumber}`);
  }
  for (const target of targets) {
    const download = app.downloads?.[target.key];
    if (!download || !download.url) {
      reasons.push(`${label} has no ${target.key} installer`);
      continue;
    }
    if (path.basename(String(download.url).split(/[?#]/)[0]) !== target.name) {
      reasons.push(`${label} ${target.key} url does not end in ${target.name}`);
    }
    if (!(Number(download.size) > 0)) reasons.push(`${label} ${target.key} has no size`);
    if (!isSha256(download.sha256)) reasons.push(`${label} ${target.key} has no sha256`);
    if (!String(download.url).startsWith(RELEASE_ROOT)) {
      reasons.push(`${label} ${target.key} url is not a release asset url`);
    }
  }
}

function describe(value) {
  return value === null || value === undefined || value === '' ? 'missing' : value;
}

async function releaseIsCurrent() {
  if (reasons.length) return false;

  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'KYROlll-Manager-Release',
  };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

  let response;
  try {
    response = await fetch(`https://api.github.com/repos/${REPOSITORY}/releases/tags/${tag}`, { headers });
  } catch (err) {
    reasons.push(`cannot reach the GitHub API (${err.message || err})`);
    return false;
  }

  if (response.status === 404) {
    reasons.push(`release ${tag} does not exist yet`);
    return false;
  }
  if (!response.ok) {
    reasons.push(`GitHub API answered ${response.status} for ${tag}`);
    return false;
  }

  const release = await response.json();
  if (release.draft) {
    reasons.push(`release ${tag} is still a draft`);
    return false;
  }

  const assets = new Map(
    (Array.isArray(release.assets) ? release.assets : []).map((asset) => [asset.name, asset])
  );

  for (const target of targets) {
    const expected = Number(catalog.app.downloads[target.key].size);
    const asset = assets.get(target.name);
    if (!asset) {
      reasons.push(`release ${tag} does not carry ${target.name}`);
      continue;
    }
    if (Number(asset.size) !== expected) {
      reasons.push(
        `release ${tag} ${target.name} is ${describe(asset.size)} bytes, catalog says ${expected}`
      );
    }
    const state = String(asset.state || 'uploaded');
    if (state !== 'uploaded') reasons.push(`release ${tag} ${target.name} is ${state}`);
  }

  return reasons.length === 0;
}

async function main() {
  const build = !(await releaseIsCurrent());
  const reason = reasons.length ? reasons.join('; ') : `release ${tag} already matches both catalogs`;

  setOutput('build', String(build));
  setOutput('tag', tag);
  setOutput('version', version);
  setOutput('update_number', String(updateNumber));

  console.log(
    JSON.stringify(
      { build, tag, version, updateNumber, reason },
      null,
      2
    )
  );
  console.log(build ? `RELEASE PLAN: build ${tag}` : `RELEASE PLAN: ${tag} is already published`);
}

main().catch((err) => {
  console.error(err);
  // Never block a release because the plan step broke: build instead.
  setOutput('build', 'true');
  setOutput('tag', tag);
  setOutput('version', version);
  setOutput('update_number', String(updateNumber));
  process.exitCode = 0;
});
