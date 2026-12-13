'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { stateDir } = require('./paths');
const plugins = require('./plugins');

/**
 * Automatic plug-in sync.
 *
 * When KYROlll MANAGER updates, or a launch/refresh finds that the catalog
 * offers a newer version of a plug-in that is already installed, the old
 * bundles are removed and the latest version is installed. Plug-ins without
 * any bundle on disk are never installed here: a deliberate uninstall stays
 * uninstalled until the user installs it again by hand.
 *
 * plugin-sync.json remembers the manager version that last ran the sync, so
 * the next launch can tell an app update from a catalog-only change. It also
 * keeps the last result for the UI.
 */

function markerFile() {
  return path.join(stateDir(), 'plugin-sync.json');
}

function emptyMarker() {
  return {
    schemaVersion: 1,
    lastAppVersion: null,
    lastRunAt: null,
    lastTrigger: null,
    lastResult: null,
  };
}

async function readMarker() {
  try {
    const raw = JSON.parse(await fs.readFile(markerFile(), 'utf8'));
    if (!raw || typeof raw !== 'object') return emptyMarker();
    return {
      schemaVersion: 1,
      lastAppVersion: typeof raw.lastAppVersion === 'string' ? raw.lastAppVersion : null,
      lastRunAt: typeof raw.lastRunAt === 'string' ? raw.lastRunAt : null,
      lastTrigger: typeof raw.lastTrigger === 'string' ? raw.lastTrigger : null,
      lastResult: raw.lastResult && typeof raw.lastResult === 'object' ? raw.lastResult : null,
    };
  } catch {
    return emptyMarker();
  }
}

async function writeMarker(marker) {
  const file = markerFile();
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(marker, null, 2) + '\n', 'utf8');
  await fs.rename(tmp, file);
}

/**
 * Decide why the sync runs. An app version that differs from the marker means
 * the manager itself was updated; the first run on a new install is a launch.
 */
function syncTrigger({ markerAppVersion, appVersion }) {
  if (!markerAppVersion) return 'launch';
  if (markerAppVersion !== appVersion) return 'app-update';
  return 'catalog-update';
}

/**
 * Pure planning step: every catalog plug-in whose bundles are already on disk
 * at an older version, and nothing else. Returns the candidates plus the full
 * views so callers can report what was skipped.
 */
function planPluginSync({ catalog, state, bundles, platform = process.platform }) {
  const { views } = plugins.buildPluginViews({ catalog, state, bundles, platform });
  const candidates = views
    .filter((view) => view.status === 'update-available' && view.installedVersion && view.version)
    .map((view) => {
      const record = (state && state.plugins && state.plugins[view.id]) || null;
      const previousBundles = [];
      const seen = new Set();
      for (const bundle of [...(record?.bundles || []), ...(view.detectedPaths || [])]) {
        if (!bundle || typeof bundle.path !== 'string') continue;
        const resolved = path.resolve(bundle.path);
        if (seen.has(resolved)) continue;
        seen.add(resolved);
        previousBundles.push({ format: bundle.format, path: resolved });
      }
      return {
        id: view.id,
        name: view.name,
        version: view.version,
        fromVersion: view.installedVersion,
        toVersion: view.version,
        record,
        previousBundles,
        detectedPaths: view.detectedPaths || [],
      };
    });

  const skipped = views
    .filter((view) => view.status === 'not-installed')
    .map((view) => ({ id: view.id, name: view.name, reason: 'not-installed' }));

  return { candidates, skipped, views };
}

/**
 * Run the planned updates one at a time. A failure is recorded and the next
 * plug-in still gets its update, so one locked bundle cannot stall the rest.
 */
async function runPluginSync({
  appVersion,
  trigger,
  catalog,
  state,
  bundles,
  platform = process.platform,
  installPlugin,
  onProgress = () => {},
}) {
  const ranAt = new Date().toISOString();
  const plan = planPluginSync({ catalog, state, bundles, platform });
  const updated = [];
  const failed = [];

  for (const candidate of plan.candidates) {
    const plugin = catalog ? catalog.plugins.find((entry) => entry.id === candidate.id) : null;
    if (!plugin) continue;
    try {
      onProgress({
        phase: 'updating',
        pluginId: candidate.id,
        name: candidate.name,
        fromVersion: candidate.fromVersion,
        toVersion: candidate.toVersion,
        percent: 0,
        stepLabel: `Updating ${candidate.name}`,
      });
      const record = await installPlugin({
        plugin,
        previousBundles: candidate.previousBundles,
        onProgress: (payload) => {
          if (!payload) return;
          onProgress({
            phase: 'updating',
            pluginId: candidate.id,
            name: candidate.name,
            fromVersion: candidate.fromVersion,
            toVersion: candidate.toVersion,
            percent: payload.percent,
            stepLabel: payload.stepLabel,
            detail: payload.detail,
            installPhase: payload.phase,
          });
        },
      });
      updated.push({
        id: candidate.id,
        name: candidate.name,
        fromVersion: candidate.fromVersion,
        toVersion: candidate.toVersion,
        bundles: record?.bundles || [],
      });
      onProgress({
        phase: 'updated',
        pluginId: candidate.id,
        name: candidate.name,
        fromVersion: candidate.fromVersion,
        toVersion: candidate.toVersion,
        percent: 100,
        stepLabel: `${candidate.name} updated`,
      });
    } catch (err) {
      failed.push({
        id: candidate.id,
        name: candidate.name,
        fromVersion: candidate.fromVersion,
        toVersion: candidate.toVersion,
        error: err?.message || 'Update failed.',
        code: err?.code || 'SYNC_FAILED',
      });
      onProgress({
        phase: 'failed',
        pluginId: candidate.id,
        name: candidate.name,
        fromVersion: candidate.fromVersion,
        toVersion: candidate.toVersion,
        error: err?.message || 'Update failed.',
      });
    }
  }

  const result = {
    trigger,
    ranAt,
    appVersion,
    checked: plan.views.filter((view) => view.status !== 'not-installed').length,
    candidates: plan.candidates.length,
    updated,
    failed,
    skipped: plan.skipped.map((entry) => entry.id),
  };

  await writeMarker({
    schemaVersion: 1,
    lastAppVersion: appVersion,
    lastRunAt: ranAt,
    lastTrigger: trigger,
    lastResult: result,
  }).catch(() => {});

  return result;
}

module.exports = {
  markerFile,
  readMarker,
  writeMarker,
  syncTrigger,
  planPluginSync,
  runPluginSync,
  emptyMarker,
};
