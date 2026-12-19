'use strict';

const config = require('./config');

/**
 * Release locks let a catalog entry stay visible but disabled until a launch
 * time. Catalog times are wall-clock strings such as "2026-12-25T00:00:00"
 * interpreted in a timezone. The timezone can be overridden by
 * config.releaseTimezone / KYROLLL_RELEASE_TIMEZONE, and tests can shift the
 * clock with config.testNow / KYROLLL_TEST_NOW. A preview-only override can
 * move the unlock time to "now + N seconds" without editing the catalog.
 */

const startedAtMs = Date.now();

function normalizeTimeZone(name) {
  const candidate = typeof name === 'string' && name.trim() ? name.trim() : 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return candidate;
  } catch {
    return 'UTC';
  }
}

function parseWallClock(value) {
  const text = String(value || '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(text);
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4] || 0),
    minute: Number(match[5] || 0),
    second: Number(match[6] || 0),
  };
}

function partsInTimeZone(ms, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = Object.fromEntries(formatter.formatToParts(new Date(ms)).map((part) => [part.type, part.value]));
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

/** Convert a wall-clock time in an IANA timezone to a UTC epoch in ms. */
function wallClockToUtcMs(value, timeZone) {
  const text = String(value || '').trim();
  if (!text) return NaN;
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(text)) return Date.parse(text);
  const wall = parseWallClock(text);
  if (!wall) return NaN;
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  if (!Number.isFinite(asUtc)) return NaN;
  const tz = normalizeTimeZone(timeZone);
  const offsetAt = (ms) => {
    const parts = partsInTimeZone(ms, tz);
    const localAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second
    );
    return localAsUtc - ms;
  };
  let candidate = asUtc - offsetAt(asUtc);
  candidate = asUtc - offsetAt(candidate);
  return candidate;
}

function resolveTestBaseMs() {
  if (!config.testNow) return null;
  const text = String(config.testNow).trim();
  if (/^\d+$/.test(text)) {
    const n = Number(text);
    return Number.isFinite(n) ? n : null;
  }
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) ? parsed : null;
}

const testBaseMs = resolveTestBaseMs();
const testOffsetMs = testBaseMs != null ? testBaseMs - startedAtMs : 0;

let previewUnlockAtMs = null;

/** Move the unlock time to now + seconds. Only honored in preview mode. */
function setPreviewUnlock(seconds) {
  if (!config.previewMode) return false;
  const value = Number(seconds);
  if (!Number.isFinite(value) || value < 0) return false;
  previewUnlockAtMs = Date.now() + value * 1000;
  return true;
}

function clearPreviewUnlock() {
  previewUnlockAtMs = null;
}

function resetForTests() {
  previewUnlockAtMs = null;
}

function resolvedTimeZone(plugin) {
  if (config.releaseTimezone) return normalizeTimeZone(config.releaseTimezone);
  return normalizeTimeZone(plugin?.timezone);
}

/**
 * Return the unlock time as a real-clock epoch in ms. Renderer timers compare
 * it with Date.now(), so the test clock and preview override are folded in.
 */
function unlockAtRealMs(plugin) {
  if (!plugin || !plugin.locked) return null;
  if (previewUnlockAtMs != null) return previewUnlockAtMs;
  if (!plugin.unlockAt) return null;
  const timeZone = resolvedTimeZone(plugin);
  const wallUtcMs = wallClockToUtcMs(plugin.unlockAt, timeZone);
  if (!Number.isFinite(wallUtcMs)) return null;
  return wallUtcMs - testOffsetMs;
}

function describe(plugin) {
  if (!plugin || !plugin.locked) return null;
  const unlockAtMs = unlockAtRealMs(plugin);
  if (unlockAtMs == null) return null;
  return {
    sku: plugin.sku || null,
    unlockAt: plugin.unlockAt || null,
    timezone: resolvedTimeZone(plugin),
    unlockAtMs,
    locked: Date.now() < unlockAtMs,
    preview: previewUnlockAtMs != null,
  };
}

function isLocked(plugin) {
  const info = describe(plugin);
  return Boolean(info && info.locked);
}

function formatUnlockTime(plugin) {
  const info = describe(plugin);
  if (!info) return '';
  const when = new Date(info.unlockAtMs);
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: info.preview ? undefined : info.timezone,
    }).format(when);
  } catch {
    return when.toISOString();
  }
}

module.exports = {
  normalizeTimeZone,
  wallClockToUtcMs,
  resolvedTimeZone,
  unlockAtRealMs,
  describe,
  isLocked,
  formatUnlockTime,
  setPreviewUnlock,
  clearPreviewUnlock,
  resetForTests,
  isPreviewMode: () => Boolean(config.previewMode),
};
