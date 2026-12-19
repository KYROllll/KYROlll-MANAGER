const api = window.kyrolll;

const STEPS = [
  'Preparing download',
  'Downloading archive',
  'Extracting archive',
  'Installing plug-in bundles',
  'Updating local state',
  'Finished',
];

const SOURCE_LABELS = {
  remote: { text: 'Live catalog', className: 'live' },
  cache: { text: 'Cached catalog', className: 'cache' },
  fallback: { text: 'Built-in catalog', className: 'fallback' },
};

const STATUS_LABELS = {
  'not-installed': { text: 'Not Installed', className: '' },
  installed: { text: 'Installed', className: 'installed' },
  'update-available': { text: 'UPDATE AVAILABLE', className: 'update' },
  locked: { text: 'Locked', className: 'locked' },
};

let snapshot = null;
let activeInstall = null;
let selectedPluginId = null;
let toastTimer = null;
let refreshing = false;
let appDownload = null;
let activeCatalogView = 'catalog';
let catalogQuery = '';
let catalogFormat = 'all';
const dismissedAppUpdates = new Set();
const notifiedAppUpdates = new Set();
const notifiedPluginSync = new Set();
let pluginSyncProgress = null;
let dismissedPluginSync = null;
let countdownTimer = null;
let unlockModalPluginId = null;
const trackedLockedPlugins = new Set();
const triggeredUnlocks = new Set();

/* An app release is identified by version + explicit update number, so a
   re-released build with the same version string is still a new update. */
function appReleaseKey(update) {
  if (!update) return '';
  const version = update.latestVersion || '';
  return update.updateNumber != null ? `${version}#${update.updateNumber}` : version;
}

/* Every in-app message names the exact release it is talking about, so the
   banner, the notification toast and the download progress never disagree. */
function appReleaseLabel(update) {
  const version = update?.latestVersion || '';
  if (!version) return 'kyrolll MANAGER';
  return update.updateNumber != null
    ? `kyrolll MANAGER ${version} (update ${update.updateNumber})`
    : `kyrolll MANAGER ${version}`;
}

const $ = (selector) => document.querySelector(selector);

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/* ---------- 3D showcase ---------- */

/* The plug-in art is a physical object: pointer movement tilts the stage,
   parallaxes the artwork and slides a light sheen across the surface. The
   custom properties below are the only state; CSS owns the actual motion, so
   the card settles back with a single long easing when the pointer leaves. */
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const TILT_MAX = 6;
const tilt = { surface: null, frame: 0, x: 0, y: 0 };

function canTilt() {
  return !reducedMotion.matches;
}

function tiltSurfaceFrom(target) {
  return target instanceof Element ? target.closest('[data-tilt]') : null;
}

function writeTilt() {
  tilt.frame = 0;
  const surface = tilt.surface;
  if (!surface) return;
  const rect = surface.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const px = Math.max(-1, Math.min(1, ((tilt.x - rect.left) / rect.width) * 2 - 1));
  const py = Math.max(-1, Math.min(1, ((tilt.y - rect.top) / rect.height) * 2 - 1));
  surface.style.setProperty('--rx', `${(-py * TILT_MAX).toFixed(2)}deg`);
  surface.style.setProperty('--ry', `${(px * TILT_MAX).toFixed(2)}deg`);
  surface.style.setProperty('--px', px.toFixed(3));
  surface.style.setProperty('--py', py.toFixed(3));
  surface.style.setProperty('--mx', `${(((tilt.x - rect.left) / rect.width) * 100).toFixed(1)}%`);
  surface.style.setProperty('--my', `${(((tilt.y - rect.top) / rect.height) * 100).toFixed(1)}%`);
  surface.style.setProperty('--glow', '1');
}

function resetSurface(surface) {
  if (!surface) return;
  surface.classList.remove('is-tilting');
  surface.style.setProperty('--rx', '0deg');
  surface.style.setProperty('--ry', '0deg');
  surface.style.setProperty('--px', '0');
  surface.style.setProperty('--py', '0');
  surface.style.setProperty('--glow', '0');
}

function resetTilt() {
  if (tilt.frame) cancelAnimationFrame(tilt.frame);
  tilt.frame = 0;
  resetSurface(tilt.surface);
  tilt.surface = null;
}

function handlePointerMove(event) {
  if (!canTilt() || event.pointerType === 'touch') return;
  const surface = tiltSurfaceFrom(event.target);
  if (!surface) {
    if (tilt.surface) resetTilt();
    return;
  }
  if (tilt.surface && tilt.surface !== surface) resetSurface(tilt.surface);
  tilt.surface = surface;
  surface.classList.add('is-tilting');
  tilt.x = event.clientX;
  tilt.y = event.clientY;
  if (!tilt.frame) tilt.frame = requestAnimationFrame(writeTilt);
}

function handlePointerOut(event) {
  const surface = tilt.surface;
  if (!surface) return;
  if (!(event.target instanceof Node) || !surface.contains(event.target)) return;
  if (event.relatedTarget instanceof Node && surface.contains(event.relatedTarget)) return;
  resetTilt();
}

document.addEventListener('pointermove', handlePointerMove, { passive: true });
document.addEventListener('pointerout', handlePointerOut, { passive: true });
document.addEventListener('pointerleave', resetTilt, true);
window.addEventListener('blur', resetTilt);
if (reducedMotion.addEventListener) {
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) resetTilt();
  });
}

/* Every visible brand mention uses the authentic wordmark graphic, so the
   name never falls back to a mismatched UI typeface. */
const WORDMARK_SRC = '../assets/kyrolll-wordmark.svg';

function wordmark(modifier) {
  return `<img class="brand-wordmark-img ${modifier}" src="${WORDMARK_SRC}" alt="kyrolll" />`;
}

const WORDMARK_IMG = wordmark('brand-wordmark-img--inline');

function brandTitle(value) {
  return escapeHtml(value).replace(/kyrolll/g, WORDMARK_IMG);
}

function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatSize(bytes) {
  if (!bytes) return '';
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
}

function shortenPath(value) {
  if (!value) return '';
  return String(value).replace(/^\/Users\/[^/]+/, '~');
}

/* ---------- platform & versions ---------- */

function platformLabel() {
  return snapshot?.platform?.label || 'macOS';
}

function appInstallerFormat() {
  const platformId = snapshot?.platform?.id || 'mac';
  return platformId === 'win' ? 'EXE' : 'DMG';
}

function appUpdateButtonLabel(update) {
  if (!update?.downloadUrl) return 'View Release';
  const url = String(update.downloadUrl).toLowerCase();
  if (url.endsWith('.dmg')) return 'Download Update (DMG)';
  if (url.endsWith('.exe')) return 'Download Update (EXE)';
  if (url.endsWith('.pkg')) return 'Download Update (PKG)';
  if (url.endsWith('.appimage')) return 'Download Update (AppImage)';
  return 'Download Update';
}

function platformFormats() {
  return snapshot?.platform?.formats || ['AU', 'VST3'];
}

function formatList(formats = platformFormats()) {
  return formats.join(' & ');
}

function installSteps() {
  const formats = platformFormats();
  return STEPS.map((label, index) =>
    index === 3 ? `Installing ${formatList(formats)} bundle${formats.length > 1 ? 's' : ''}` : label
  );
}

function downloadFor(plugin) {
  return plugin?.platformDownload || plugin?.download || null;
}

function versionDelta(plugin) {
  if (!plugin) return '';
  if (plugin.status === 'update-available' && plugin.installedVersion) {
    return `v${plugin.installedVersion} → v${plugin.version}`;
  }
  return `v${plugin.version}`;
}

function isInstalled(plugin) {
  return Boolean(plugin) && plugin.status !== 'not-installed';
}

/* ---------- release lock & live countdown ---------- */

function releaseLockInfo(plugin) {
  const lock = plugin?.releaseLock;
  if (!lock || !Number.isFinite(lock.unlockAtMs)) return null;
  const remainingMs = Math.max(0, lock.unlockAtMs - Date.now());
  return { ...lock, remainingMs, locked: remainingMs > 0 };
}

function isPluginLocked(plugin) {
  return Boolean(releaseLockInfo(plugin)?.locked);
}

function pluginLockKey(plugin) {
  const lock = releaseLockInfo(plugin);
  return lock ? `${plugin.id}@${lock.unlockAtMs}` : '';
}

function formatCountdown(ms) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (value) => String(value).padStart(2, '0');
  return `${pad(days)}:${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

function lockCountdownText(lock) {
  return lock.locked ? `Unlocks in ${formatCountdown(lock.remainingMs)}` : 'Unlocked';
}

function formatLockActionLabel(lock) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(lock?.unlockAt || ''));
  if (!match) return 'Locked';
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  const day = String(date.getUTCDate());
  const month = date.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }).toUpperCase();
  return `Locked until ${day} ${month} ${match[1]}`;
}

function formatUnlockDate(lock) {
  if (!lock) return '';
  if (lock.preview) return 'Preview unlock';
  const stamp = String(lock.unlockAt || '').replace('T', ' ');
  return `${stamp}${lock.timezone ? ` (${lock.timezone})` : ''}`;
}

function lockOverlayMarkup(plugin, lock) {
  return `<div class="lock-overlay" role="status" aria-live="polite">
    <span class="lock-overlay-badge">
      <svg class="lock-overlay-icon" viewBox="0 0 10 12" aria-hidden="true" focusable="false"><path d="M2.5 5V3.6a2.5 2.5 0 0 1 5 0V5" fill="none" stroke="currentColor" stroke-width="1"/><rect x="1" y="5" width="8" height="6.2" rx=".6" fill="currentColor"/></svg>
      <span class="lock-overlay-kicker">Plugin drop // Locked</span>
      <strong class="lock-overlay-state">Locked</strong>
      <span class="lock-overlay-countdown" data-countdown-for="${escapeHtml(plugin.id)}" data-countdown-format="clock">${escapeHtml(formatCountdown(lock.remainingMs))}</span>
      <span class="lock-overlay-note">The artwork and release files appear the second the clock lands.</span>
    </span>
  </div>`;
}

function pluginImageSrc(plugin) {
  return plugin?.image || plugin?.preview || '../assets/kyrolll-soul-plugin.png';
}

function pluginPreviewMarkup(plugin, lock, options = {}) {
  const alt = options.alt || `${plugin?.name || 'Plug-in'} plug-in interface`;
  if (lock?.locked) return lockOverlayMarkup(plugin, lock);
  if (options.plain) {
    return `<img src="${escapeHtml(pluginImageSrc(plugin))}" alt="${escapeHtml(alt)}" />`;
  }
  return tiltLayers(pluginImageSrc(plugin), alt);
}

function pluginKickerLabel(plugin) {
  if (plugin?.featured) return 'Flagship plug-in';
  if (plugin?.sku) return 'Plugin drop';
  return 'Audio plug-in';
}

function pluginCategoryLabel(plugin) {
  if (plugin?.sku) return 'Plugin drop';
  return plugin?.featured ? 'Flagship' : 'Plugin';
}

function lockStrip(plugin, lock) {
  if (!lock) return '';
  return `<div class="lock-strip${lock.locked ? '' : ' is-unlocked'}">
    <span class="lock-label">${lock.locked ? 'Locked release' : 'Release unlocked'}</span>
    <span class="lock-countdown" data-countdown-for="${escapeHtml(plugin.id)}"${lock.locked ? '' : ''}>${escapeHtml(lockCountdownText(lock))}</span>
  </div>`;
}

function updateCountdownElements() {
  document.querySelectorAll('[data-countdown-for]').forEach((element) => {
    const plugin = (snapshot?.plugins || []).find((entry) => entry.id === element.dataset.countdownFor);
    const lock = releaseLockInfo(plugin);
    if (!lock) return;
    const text = element.dataset.countdownFormat === 'clock'
      ? formatCountdown(lock.remainingMs)
      : lockCountdownText(lock);
    if (element.textContent !== text) element.textContent = text;
  });
  const modalButton = $('#unlock-modal [data-action="unlock-install"]');
  if (modalButton && unlockModalPluginId) {
    const plugin = (snapshot?.plugins || []).find((entry) => entry.id === unlockModalPluginId);
    const lock = releaseLockInfo(plugin);
    if (lock && plugin && modalButton.disabled !== lock.locked) {
      renderUnlockModal();
    }
  }
}

function ensureCountdownTimer() {
  const needsTimer = (snapshot?.plugins || []).some((plugin) => {
    const lock = releaseLockInfo(plugin);
    return Boolean(lock && lock.locked);
  });
  if (needsTimer && !countdownTimer) {
    countdownTimer = setInterval(tickCountdowns, 100);
  } else if (!needsTimer && countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
}

function tickCountdowns() {
  let changed = false;
  const unlockedNow = [];
  for (const plugin of snapshot?.plugins || []) {
    const lock = releaseLockInfo(plugin);
    if (!lock) continue;
    const key = pluginLockKey(plugin);
    if (lock.locked) {
      trackedLockedPlugins.add(key);
      continue;
    }
    if (trackedLockedPlugins.has(key) && !triggeredUnlocks.has(key)) {
      triggeredUnlocks.add(key);
      unlockedNow.push(plugin);
      changed = true;
    }
  }
  if (changed) {
    render();
    for (const plugin of unlockedNow) handleAutoUnlock(plugin);
  } else {
    updateCountdownElements();
  }
  ensureCountdownTimer();
}

document.addEventListener('visibilitychange', () => {
  if (countdownTimer && document.visibilityState === 'visible') tickCountdowns();
});
window.addEventListener('focus', () => {
  if (countdownTimer) tickCountdowns();
});

function handleAutoUnlock(plugin) {
  const fresh = (snapshot?.plugins || []).find((entry) => entry.id === plugin.id) || plugin;
  const label = fresh.sku ? `${fresh.name} (${fresh.sku})` : fresh.name;
  showToast(`${label} is unlocked.`);
  openUnlockModal(fresh.id);
}

function renderUnlockModal() {
  const overlay = $('#unlock-modal');
  const content = $('#unlock-modal-content');
  if (!overlay || !content || !unlockModalPluginId) return;
  const plugin = (snapshot?.plugins || []).find((entry) => entry.id === unlockModalPluginId);
  if (!plugin) return;
  const lock = releaseLockInfo(plugin);
  const locked = Boolean(lock?.locked);
  const status = locked ? STATUS_LABELS.locked : STATUS_LABELS[plugin.status] || STATUS_LABELS['not-installed'];
  const actionDisabled = locked || !downloadFor(plugin)?.url;
  const formats = pluginFormats(plugin).map((format) => `<span class="format-pill">${escapeHtml(format)}</span>`).join('');
  content.innerHTML = `
    <div class="unlock-modal-head">
      <div class="unlock-modal-preview${locked ? ' is-locked' : ''}">
        ${pluginPreviewMarkup(plugin, lock, { plain: true, alt: `${plugin.name} plug-in interface` })}
      </div>
      <div class="unlock-modal-meta">
        <p class="eyebrow">${locked ? 'Locked release' : 'Release unlocked'}${plugin.sku ? ` <span class="eyebrow-sep">/</span> ${escapeHtml(plugin.sku)}` : ''}</p>
        <h2 id="unlock-modal-title">${brandTitle(plugin.name)}</h2>
        <p class="unlock-modal-tagline">${brandTitle(plugin.tagline || '')}</p>
        <div class="unlock-modal-status">
          <span class="status ${status.className}"><span class="status-dot"></span>${status.text}</span>
          <span class="detail-version">v${escapeHtml(plugin.version)}</span>
        </div>
        ${lock ? `<p class="unlock-modal-countdown" data-countdown-for="${escapeHtml(plugin.id)}">${escapeHtml(lockCountdownText(lock))}</p>` : ''}
      </div>
    </div>
    <div class="unlock-modal-body">
      <p class="detail-description">${brandTitle(plugin.description || '')}</p>
      <div class="spec-list">
        ${plugin.sku ? `<div class="detail-row"><span class="detail-label">Product code</span><span class="detail-value">${escapeHtml(plugin.sku)}</span></div>` : ''}
        <div class="detail-row"><span class="detail-label">Version</span><span class="detail-value">v${escapeHtml(plugin.version)}</span></div>
        <div class="detail-row"><span class="detail-label">Formats</span><span class="formats">${formats}</span></div>
        <div class="detail-row"><span class="detail-label">Status</span><span class="status ${status.className}"><span class="status-dot"></span>${status.text}</span></div>
        ${lock ? `<div class="detail-row"><span class="detail-label">Unlocks</span><span class="detail-value">${escapeHtml(formatUnlockDate(lock))}</span></div>` : ''}
        ${plugin.identifier ? `<div class="detail-row"><span class="detail-label">Identifier</span><span class="detail-value detail-value--code">${escapeHtml(plugin.identifier)}</span></div>` : ''}
      </div>
    </div>
    <div class="sheet-actions unlock-modal-actions">
      <button type="button" class="btn ghost" data-action="close-unlock-modal">Close</button>
      <button type="button" class="btn ghost" data-action="unlock-open-detail" data-plugin-id="${escapeHtml(plugin.id)}">View Release</button>
      <button type="button" class="btn primary" data-action="unlock-install" data-plugin-id="${escapeHtml(plugin.id)}" ${actionDisabled ? 'disabled' : ''}>${escapeHtml(actionLabel(plugin))}</button>
    </div>`;
}

function openUnlockModal(pluginId) {
  unlockModalPluginId = pluginId;
  renderUnlockModal();
  const overlay = $('#unlock-modal');
  if (!overlay) return;
  overlay.hidden = false;
  document.body.style.overflow = 'hidden';
  overlay.querySelector('[data-action="unlock-install"]')?.focus();
}

function closeUnlockModal() {
  const overlay = $('#unlock-modal');
  if (overlay) overlay.hidden = true;
  unlockModalPluginId = null;
  if ($('#overlay')?.hidden !== false) document.body.style.overflow = '';
}

function pluginFormats(plugin) {
  return Array.isArray(plugin?.allFormats) && plugin.allFormats.length ? plugin.allFormats : plugin?.formats || [];
}

function matchesCatalogSearch(plugin, query) {
  if (!query) return true;
  const haystack = [
    plugin.name,
    plugin.tagline,
    plugin.description,
    plugin.identifier,
    ...(plugin.releaseNotes || []),
    ...(plugin.changelog || []),
    ...pluginFormats(plugin),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(query.toLowerCase());
}

function matchesCatalogFormat(plugin, format) {
  if (format === 'all') return true;
  return pluginFormats(plugin).some((entry) => String(entry).toUpperCase() === format);
}

function visiblePlugins() {
  const plugins = snapshot?.plugins || [];
  return plugins.filter((plugin) => {
    if (activeCatalogView === 'installed' && !isInstalled(plugin)) return false;
    if (!matchesCatalogFormat(plugin, catalogFormat)) return false;
    return matchesCatalogSearch(plugin, catalogQuery);
  });
}

/* ---------- catalog ---------- */

function renderChip() {
  const chip = $('#catalog-chip');
  const source = SOURCE_LABELS[snapshot?.source] || SOURCE_LABELS.fallback;
  chip.className = `chip ${source.className}`;
  chip.innerHTML = `<i class="dot"></i> ${escapeHtml(source.text)}`;
  chip.title = snapshot?.catalogUrl
    ? `Catalog source: ${snapshot.catalogUrl}`
    : 'Using the catalog bundled with the app.';
}

function renderHero() {
  const plugins = snapshot?.plugins || [];
  const installed = plugins.filter(isInstalled).length;

  // Updates run automatically, so the hero deliberately shows no update
  // counter or "n updates ready" badge.
  $('#hero-stats').innerHTML = [
    { value: String(plugins.length).padStart(2, '0'), label: 'In catalog' },
    { value: String(installed).padStart(2, '0'), label: 'Installed' },
  ]
    .map(
      (stat) => `
        <div class="stat">
          <span class="stat-value">${escapeHtml(stat.value)}</span>
          <span class="stat-label">${escapeHtml(stat.label)}</span>
        </div>`
    )
    .join('');
}

function renderCatalogMeta() {
  const meta = $('#catalog-meta');
  if (!snapshot) {
    meta.textContent = '';
    return;
  }
  const parts = [snapshot.catalog?.channel || 'stable', `schema v${snapshot.catalog?.schemaVersion ?? 1}`];
  if (snapshot.catalog?.updatedAt) parts.push(`updated ${formatDate(snapshot.catalog.updatedAt)}`);
  meta.textContent = parts.join(' · ');
}

function renderCatalogControls() {
  const plugins = snapshot?.plugins || [];
  const installed = plugins.filter(isInstalled).length;
  const shown = visiblePlugins();
  const isInstalledView = activeCatalogView === 'installed';
  const viewTotal = isInstalledView ? installed : plugins.length;
  const filtering = Boolean(catalogQuery) || catalogFormat !== 'all';

  $('#catalog-count').textContent = String(plugins.length).padStart(2, '0');
  $('#installed-count').textContent = String(installed).padStart(2, '0');

  document.querySelectorAll('.view-tab').forEach((tab) => {
    const active = tab.dataset.view === activeCatalogView;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
  });

  const search = $('#catalog-search');
  if (search && search.value !== catalogQuery) search.value = catalogQuery;
  search?.closest('.search-field')?.classList.toggle('has-query', Boolean(catalogQuery));
  const clear = $('#search-clear');
  if (clear) clear.hidden = !catalogQuery;

  const filter = $('#format-filter');
  if (filter && filter.value !== catalogFormat) filter.value = catalogFormat;

  $('#catalog-title').textContent = isInstalledView ? 'Installed' : 'Catalog';
  $('#catalog-summary').textContent = filtering
    ? `${String(shown.length).padStart(2, '0')} of ${String(viewTotal).padStart(2, '0')} shown`
    : `${String(viewTotal).padStart(2, '0')} ${isInstalledView ? 'installed' : 'in catalog'}`;
}

function setCatalogView(view) {
  if (view !== 'catalog' && view !== 'installed') return;
  if (activeCatalogView === view) return;
  activeCatalogView = view;
  renderCatalogControls();
  renderCatalog();
}

function clearCatalogSearch({ focus = true } = {}) {
  catalogQuery = '';
  renderCatalogControls();
  renderCatalog();
  if (focus) $('#catalog-search')?.focus();
}

function resetCatalogFilters() {
  catalogQuery = '';
  catalogFormat = 'all';
  renderCatalogControls();
  renderCatalog();
}

function renderCatalogError() {
  const notice = $('#catalog-error');
  const hasUsableCatalog = (snapshot?.plugins?.length || 0) > 0;
  // A remote miss is routine when offline. Only surface a catalog error when
  // there is genuinely nothing to display.
  if (!snapshot?.error || hasUsableCatalog) {
    notice.hidden = true;
    return;
  }
  notice.hidden = false;
  notice.textContent = snapshot.error;
}

/* ---------- app update ---------- */

const INSTALLER_URL_PATTERN = /\.(dmg|pkg|exe|msi|appimage)$/i;

function isInstallerUrl(url) {
  return Boolean(url) && INSTALLER_URL_PATTERN.test(String(url).split(/[?#]/)[0]);
}

/* The installer link for this platform, kept separate from the release page. */
function appInstallerUrl(update) {
  const candidates = Array.isArray(update?.installerUrls) ? update.installerUrls : [];
  return (
    candidates.find((url) => isInstallerUrl(url)) ||
    (isInstallerUrl(update?.downloadUrl) ? update.downloadUrl : '')
  );
}

function appDownloadPercent() {
  if (!appDownload) return 0;
  if (appDownload.percent != null) return appDownload.percent;
  if (appDownload.total) return Math.round((appDownload.received / appDownload.total) * 100);
  return 0;
}

/* Button + progress line for the in-app installer download. Every state stays
   inside the branded window: an app update never hands the user to a browser,
   a blank tab or a raw GitHub page. */
function renderAppDownloadState(update) {
  const button = $('#app-update-download');
  const reveal = $('#app-update-reveal');
  const progress = $('#app-update-progress');
  if (!button || !progress) return;
  const installerUrl = appInstallerUrl(update);
  // An installer that is announced but not uploaded yet (or missing for this
  // platform) is a recheck state, not a link to a web page.
  const pending = Boolean(update) && update.downloadAvailable === false;

  const setReveal = (visible) => {
    if (!reveal) return;
    reveal.hidden = !visible;
    reveal.textContent = 'Show Installer';
    reveal.disabled = !(appDownload && appDownload.file);
  };

  if (appDownload?.status === 'running') {
    const percent = appDownloadPercent();
    const release = appReleaseLabel(update);
    button.disabled = true;
    button.textContent = percent ? `Downloading ${percent}%` : 'Downloading…';
    button.title = `Downloading ${release} inside kyrolll MANAGER…`;
    setReveal(false);
    progress.hidden = false;
    progress.textContent = appDownload.total
      ? `Downloading ${release} to your computer · ${percent}% · ${formatSize(appDownload.received)} of ${formatSize(appDownload.total)}`
      : `Downloading ${release} to your computer · ${percent}%${appDownload.received ? ` · ${formatSize(appDownload.received)}` : ''}`;
    return;
  }

  if (appDownload?.status === 'done') {
    button.disabled = false;
    button.textContent = 'Install Update';
    button.title = 'Open the downloaded installer to finish the update';
    setReveal(true);
    progress.hidden = false;
    progress.textContent = `${appReleaseLabel(update)} installer ready${appDownload.total ? ` · ${formatSize(appDownload.total)}` : ''} — click Install Update to open it.`;
    return;
  }

  if (appDownload?.status === 'error') {
    const missing = appDownload.code === 'INSTALLER_UNAVAILABLE';
    button.disabled = !missing && !installerUrl;
    button.textContent = missing ? 'Check Again' : appUpdateButtonLabel(update);
    button.title = missing
      ? 'Ask the release server whether the installer is published yet'
      : installerUrl;
    setReveal(false);
    progress.hidden = false;
    progress.textContent = appDownload.error || 'Download failed — try again.';
    return;
  }

  // The release exists but the installer asset is not uploaded yet. Do not
  // offer a button that can only produce a 404; poll again instead.
  if (pending) {
    button.disabled = false;
    button.textContent = 'Check Again';
    button.title = 'Ask the release server whether the installer is published yet';
    setReveal(false);
    progress.hidden = false;
    progress.textContent = installerUrl
      ? `The ${appReleaseLabel(update)} installer is still publishing — check again in a moment.`
      : `The ${appReleaseLabel(update)} installer for ${platformLabel()} is not published yet — check again in a moment.`;
    return;
  }

  // The installer is live and this is the branded starting point for the
  // in-app download; nothing here opens a browser.
  button.disabled = !installerUrl;
  button.textContent = appUpdateButtonLabel(update);
  button.title = installerUrl || 'No download link has been published yet.';
  setReveal(false);
  progress.hidden = false;
  progress.textContent = `${appReleaseLabel(update)} is ready to download — the ${appInstallerFormat()} installer downloads inside kyrolll MANAGER${update.size ? ` · ${formatSize(update.size)}` : ''}.`;
}

function renderAppUpdate() {
  const section = $('#app-update');
  const update = snapshot?.appUpdate;
  const releaseKey = appReleaseKey(update);
  if (!update || !update.updateAvailable || dismissedAppUpdates.has(releaseKey)) {
    section.hidden = true;
    return;
  }

  // A newer release resets any finished download from the previous version.
  if (appDownload?.version && appDownload.version !== releaseKey) appDownload = null;

  section.hidden = false;
  const rank = update.updateNumber != null ? ` · UPDATE ${update.updateNumber}` : '';
  $('#app-update-version-line').textContent = `v${update.currentVersion} → v${update.latestVersion}${rank}`;
  $('#app-update-title').innerHTML = `${wordmark('brand-wordmark-img--inline')} MANAGER ${escapeHtml(update.latestVersion)} is available.`;

  const notes = Array.isArray(update.releaseNotes) ? update.releaseNotes : [];
  const notesEl = $('#app-update-notes');
  if (notes.length) {
    notesEl.innerHTML = `<ul>${notes.map((note) => `<li>${brandTitle(note)}</li>`).join('')}</ul>`;
  } else {
    notesEl.innerHTML = `<p>Download the latest kyrolll MANAGER installer for ${escapeHtml(platformLabel())} (${escapeHtml(appInstallerFormat())}) to get the newest fixes and features.</p>`;
  }

  renderAppDownloadState(update);
}

function maybeNotifyAppUpdate() {
  const update = snapshot?.appUpdate;
  const releaseKey = appReleaseKey(update);
  if (!update || !update.updateAvailable || dismissedAppUpdates.has(releaseKey)) return;
  if (notifiedAppUpdates.has(releaseKey)) return;
  notifiedAppUpdates.add(releaseKey);
  showToast(`${appReleaseLabel(update)} is available.`);
}

/* Automatic plug-in sync feedback. The main process updates already-installed
   plug-ins after an app update or a newer catalog arrives; this banner says
   what changed, and progress lines cover an update in flight. */
function pluginSyncResultKey(result) {
  return result?.ranAt || '';
}

function renderPluginSync() {
  const section = $('#plugin-sync');
  const text = $('#plugin-sync-text');
  if (!section || !text) return;
  const result = snapshot?.pluginSync;
  const progress = pluginSyncProgress;
  const key = pluginSyncResultKey(result);
  const dismissed = Boolean(key) && dismissedPluginSync === key;
  const lines = [];

  if (progress && progress.phase === 'updating') {
    const delta =
      progress.fromVersion && progress.toVersion ? ` v${progress.fromVersion} → v${progress.toVersion}` : '';
    const percent = progress.percent != null ? ` · ${Math.round(progress.percent)}%` : '';
    const detail = progress.detail || progress.stepLabel || '';
    lines.push(`Updating ${progress.name}${delta}${percent}${detail ? ` · ${detail}` : ''}.`);
  }

  if (result && !dismissed) {
    const updated = result.updated || [];
    const failed = result.failed || [];
    if (updated.length) {
      const list = updated.map((entry) => `${entry.name} v${entry.fromVersion} → v${entry.toVersion}`).join(', ');
      const why = result.trigger === 'app-update' ? 'after the kyrolll MANAGER update' : 'from the latest catalog';
      lines.push(
        `${updated.length === 1 ? 'Plug-in' : 'Plug-ins'} automatically updated to the latest version ${why}: ${list}.`
      );
    }
    for (const entry of failed) {
      const delta = entry.fromVersion && entry.toVersion ? ` from v${entry.fromVersion} to v${entry.toVersion}` : '';
      lines.push(`Could not update ${entry.name}${delta}: ${entry.error} Use the Update button to try again.`);
    }
  }

  if (!lines.length) {
    section.hidden = true;
    return;
  }
  section.hidden = false;
  section.classList.toggle('is-warning', Boolean((result?.failed || []).length));
  text.textContent = lines.join(' ');
}

function maybeNotifyPluginSync() {
  const result = snapshot?.pluginSync;
  const key = pluginSyncResultKey(result);
  if (!key || notifiedPluginSync.has(key)) return;
  const updated = result.updated || [];
  const failed = result.failed || [];
  if (!updated.length && !failed.length) return;
  notifiedPluginSync.add(key);
  if (updated.length) {
    const count = updated.length === 1 ? updated[0].name : `${updated.length} plug-ins`;
    showToast(`${count} updated to the latest version.`);
  } else {
    showToast(`Automatic plug-in update failed: ${failed[0].name}. Use Update to try again.`);
  }
}

async function recheckAppUpdate() {
  appDownload = null;
  try {
    snapshot = await api.checkAppUpdate();
    render();
  } catch {
    showToast('Could not reach the release server — try again.');
    return;
  }

  const next = snapshot?.appUpdate;
  if (!next || !next.updateAvailable) {
    showToast('kyrolll MANAGER is up to date.');
    return;
  }
  if (!appInstallerUrl(next)) {
    showToast(`No ${appReleaseLabel(next)} installer for ${platformLabel()} is published yet.`);
    return;
  }
  if (next.downloadAvailable !== false) {
    await openAppUpdate();
    return;
  }
  showToast(`The ${appReleaseLabel(next)} installer is not published yet.`);
}

async function openAppUpdate() {
  const update = snapshot?.appUpdate;
  if (!update) return;

  if (appDownload?.status === 'done' && appDownload.file) {
    const result = await api.installAppUpdate(appDownload.file);
    if (!result?.ok) {
      showToast(result?.error || 'Could not open the installer.');
      return;
    }
    showToast(`Opening ${appReleaseLabel(update)} installer…`);
    return;
  }
  if (appDownload?.status === 'error' && appDownload.code === 'INSTALLER_UNAVAILABLE') {
    await recheckAppUpdate();
    return;
  }
  if (appDownload?.status === 'running') return;
  if (update.downloadAvailable === false && appInstallerUrl(update)) {
    await recheckAppUpdate();
    return;
  }

  // No installer for this platform yet. Stay in the branded banner with a
  // clear status — the app never opens a browser or a raw GitHub page here.
  const installerUrl = appInstallerUrl(update);
  if (!installerUrl) {
    const error = `The ${appReleaseLabel(update)} ${appInstallerFormat()} installer for ${platformLabel()} has not been published yet.`;
    appDownload = {
      status: 'error',
      code: 'INSTALLER_UNAVAILABLE',
      error,
      version: appReleaseKey(update),
    };
    renderAppDownloadState(update);
    showToast(error);
    return;
  }

  appDownload = {
    status: 'running',
    percent: 0,
    received: 0,
    total: update.size || 0,
    file: null,
    version: appReleaseKey(update),
  };
  renderAppDownloadState(update);

  const result = await api.downloadAppUpdate();
  if (!result?.ok) {
    appDownload = {
      status: 'error',
      code: result?.code,
      error: result?.error || 'Download failed.',
      version: appReleaseKey(update),
    };
    renderAppDownloadState(update);
    showToast(result?.error || 'Could not download the installer.');
    return;
  }

  appDownload = {
    status: 'done',
    percent: 100,
    received: result.size || 0,
    total: result.size || 0,
    file: result.file,
    version: appReleaseKey(update),
  };
  renderAppDownloadState(update);
  showToast(`${appReleaseLabel(update)} installer saved to Downloads.`);
}

function actionLabel(plugin) {
  if (isPluginLocked(plugin)) return formatLockActionLabel(releaseLockInfo(plugin));
  if (!downloadFor(plugin)?.url) return 'Unavailable';
  if (plugin.status === 'update-available') return 'Update';
  if (plugin.status === 'installed') return 'Reinstall';
  return 'Install';
}

function releaseNotesBlock(plugin, summary) {
  const notes = Array.isArray(plugin.releaseNotes) && plugin.releaseNotes.length ? plugin.releaseNotes : plugin.changelog;
  if (!Array.isArray(notes) || !notes.length) return '';
  return `<details class="release-notes">
         <summary>${escapeHtml(summary)}</summary>
         <ul>${notes.map((note) => `<li>${brandTitle(note)}</li>`).join('')}</ul>
       </details>`;
}

function tiltLayers(src, alt = '') {
  return `<span class="tilt-aura" aria-hidden="true"></span>
      <div class="tilt-stage">
        <div class="tilt-art"><img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" draggable="false" /></div>
        <span class="tilt-glare" aria-hidden="true"></span>
        <span class="tilt-sheen" aria-hidden="true"></span>
        <span class="tilt-edge" aria-hidden="true"></span>
        <span class="tilt-reflection" aria-hidden="true"></span>
      </div>`;
}

function renderCard(plugin) {
  const lock = releaseLockInfo(plugin);
  const locked = Boolean(lock?.locked);
  const status = locked ? STATUS_LABELS.locked : STATUS_LABELS[plugin.status] || STATUS_LABELS['not-installed'];
  const isFeatured = Boolean(plugin.featured);
  const isUpdate = plugin.status === 'update-available';
  const installed = isInstalled(plugin);
  const actionDisabled = locked || !downloadFor(plugin)?.url;
  const actionClass = isUpdate ? 'primary' : plugin.status === 'installed' ? 'ghost' : 'primary';
  const notes = releaseNotesBlock(plugin, isUpdate ? `Changelog · ${versionDelta(plugin)}` : `What's new in ${plugin.version}`);

  const formats = (plugin.formats || [])
    .map((format) => {
      const missing = plugin.status !== 'not-installed' && !(plugin.formatsInstalled || []).includes(format);
      return `<span class="format-pill${missing ? ' missing' : ''}" title="${missing ? `${format} not detected on disk` : format}">${escapeHtml(format)}</span>`;
    })
    .join('');

  const versionChip = isUpdate
    ? `<span class="version-chip update-chip" title="Installed ${escapeHtml(plugin.installedVersion || '?')} — catalog ${escapeHtml(plugin.version)}">${escapeHtml(versionDelta(plugin))}</span>`
    : `<span class="version-chip">v${escapeHtml(plugin.version)}</span>`;

  const metaBits = [
    plugin.sku || '',
    locked && lock ? `Unlocks ${formatUnlockDate(lock)}` : '',
    versionDelta(plugin),
    plugin.size ? formatSize(plugin.size) : '',
    plugin.releasedAt ? formatDate(plugin.releasedAt) : '',
    platformLabel(),
  ].filter(Boolean);

  const removeButton = installed && !locked
    ? `<button
            type="button"
            class="btn small ghost danger"
            data-action="uninstall"
            data-plugin-id="${escapeHtml(plugin.id)}"
            title="Remove installed plug-in files"
          >Remove</button>`
    : '';

  const features = Array.isArray(plugin.features) && plugin.features.length
    ? `<ul class="card-features">${plugin.features
        .map(
          (feature, index) =>
            `<li><span class="feature-index">${String(index + 1).padStart(2, '0')}</span><p>${brandTitle(feature)}</p></li>`
        )
        .join('')}</ul>`
    : '';
  const kickerFormats = formatList(pluginFormats(plugin));
  return `
    <article class="plugin-card${isFeatured ? ' featured' : ''}${isUpdate ? ' update-card' : ''}${lock ? ' locked-card' : ''}${locked ? ' is-locked' : ''}" data-action="open-detail" data-plugin-id="${escapeHtml(plugin.id)}" data-plugin="${escapeHtml(plugin.id)}" title="Open ${escapeHtml(plugin.name)} details">
      <div class="card-preview${locked ? ' is-locked' : ''}"${locked ? '' : ' data-tilt'}>
        ${pluginPreviewMarkup(plugin, lock, { alt: `${plugin.name} plug-in interface` })}
      </div>
      <p class="card-kicker">
        <span>${pluginKickerLabel(plugin)}</span>
        ${kickerFormats ? `<span class="card-kicker-sep">/</span><span>${escapeHtml(kickerFormats)}</span>` : ''}
      </p>
      <div class="card-top">
        <h3 class="plugin-name">${brandTitle(plugin.name)}</h3>
        ${versionChip}
        ${plugin.sku ? `<span class="badge sku-badge">${escapeHtml(plugin.sku)}</span>` : ''}
        ${isFeatured ? '<span class="badge">Flagship</span>' : ''}
        ${isUpdate ? '<span class="badge update-badge">Plugin update</span>' : ''}
        ${locked ? '<span class="badge locked-badge">Locked</span>' : ''}
      </div>
      ${plugin.tagline ? `<p class="tagline">${brandTitle(plugin.tagline)}</p>` : ''}
      ${plugin.description ? `<p class="description">${brandTitle(plugin.description)}</p>` : ''}
      ${features}
      ${notes}
      ${lockStrip(plugin, lock)}
      <div class="card-foot">
        <div class="formats">${formats}</div>
        <div class="card-actions">
          <span class="status ${status.className}"><span class="status-dot"></span>${status.text}</span>
          ${removeButton}
          <button
            type="button"
            class="btn ${actionClass}"
            data-action="install"
            data-plugin-id="${escapeHtml(plugin.id)}"
            ${actionDisabled ? 'disabled' : ''}
            title="${escapeHtml(metaBits.join(' · '))}"
          >${escapeHtml(actionLabel(plugin))}</button>
        </div>
      </div>
    </article>`;
}

function renderCatalog() {
  const grid = $('#plugin-grid');
  const plugins = visiblePlugins();
  if (!plugins.length) {
    const all = snapshot?.plugins || [];
    const installedTotal = all.filter(isInstalled).length;
    let title = 'No plugins in this catalog yet.';
    let detail = 'The catalog will fill in as soon as a release is published.';
    let action = '';
    if (activeCatalogView === 'installed' && !installedTotal) {
      title = 'No plugins installed yet.';
      detail = 'Open the catalog and install a plug-in — it will show up here with its local version.';
      action = '<button type="button" class="btn ghost" data-action="set-view" data-view="catalog">Browse Catalog</button>';
    } else if (catalogQuery || catalogFormat !== 'all') {
      title = 'No plugins match those filters.';
      detail = 'Try a different search or clear the format filter.';
      action = '<button type="button" class="btn ghost" data-action="reset-filters">Clear Filters</button>';
    }
    grid.innerHTML = `
      <div class="catalog-empty">
        <h3>${escapeHtml(title)}</h3>
        <p>${escapeHtml(detail)}</p>
        ${action}
      </div>`;
    return;
  }
  grid.innerHTML = plugins.map(renderCard).join('');
}

function openDetail(pluginId) {
  const plugin = (snapshot?.plugins || []).find((entry) => entry.id === pluginId);
  if (!plugin) return;
  resetTilt();
  selectedPluginId = pluginId;
  $('#catalog-section').hidden = true;
  $('#plugin-detail').hidden = false;
  renderDetail(pluginId);
}

function closeDetail() {
  resetTilt();
  selectedPluginId = null;
  $('#plugin-detail').hidden = true;
  $('#catalog-section').hidden = false;
}

function renderDetail(pluginId) {
  const plugin = (snapshot?.plugins || []).find((entry) => entry.id === pluginId);
  if (!plugin) return;
  const lock = releaseLockInfo(plugin);
  const locked = Boolean(lock?.locked);
  const status = locked ? STATUS_LABELS.locked : STATUS_LABELS[plugin.status] || STATUS_LABELS['not-installed'];
  const isUpdate = plugin.status === 'update-available';
  const installed = isInstalled(plugin);
  const actionDisabled = locked || !downloadFor(plugin)?.url;
  const actionClass = isUpdate ? 'primary' : plugin.status === 'installed' ? 'ghost' : 'primary';
  const noteList = Array.isArray(plugin.releaseNotes) && plugin.releaseNotes.length
    ? plugin.releaseNotes
    : Array.isArray(plugin.changelog)
      ? plugin.changelog
      : [];
  const notes = noteList.length
    ? `<ul class="detail-notes">${noteList.map((note) => `<li>${brandTitle(note)}</li>`).join('')}</ul>`
    : '<p class="description">No release notes for this version yet.</p>';
  const formats = (plugin.formats || [])
    .map((format) => {
      const missing = plugin.status !== 'not-installed' && !(plugin.formatsInstalled || []).includes(format);
      return `<span class="format-pill${missing ? ' missing' : ''}">${escapeHtml(format)}</span>`;
    })
    .join('');

  const detected = Array.isArray(plugin.detectedPaths) ? plugin.detectedPaths : [];
  const detectedRow = detected.length
    ? `<div class="detail-row detail-row--stack">
         <span class="detail-label">Bundles</span>
         <div class="detail-path-list">
           ${detected
             .map(
               (bundle) => `<span class="detail-path"><span class="format-pill">${escapeHtml(bundle.format)}</span><code>${escapeHtml(shortenPath(bundle.path))}</code></span>`
             )
             .join('')}
         </div>
       </div>`
    : '';
  const installedRow =
    installed && plugin.installedVersion
      ? `<div class="detail-row"><span class="detail-label">Installed</span><span class="detail-value">v${escapeHtml(plugin.installedVersion)}</span></div>`
      : '';
  const identifierRow = plugin.identifier
    ? `<div class="detail-row detail-row--stack"><span class="detail-label">Identifier</span><span class="detail-value detail-value--code">${escapeHtml(plugin.identifier)}</span></div>`
    : '';
  const changelogTitle = isUpdate ? `Release notes · ${versionDelta(plugin)}` : 'Release notes';
  const uninstallButton = installed && !locked
    ? `<button type="button" class="btn ghost danger" data-action="uninstall" data-plugin-id="${escapeHtml(plugin.id)}">Uninstall</button>`
    : '';
  const featuresBlock = Array.isArray(plugin.features) && plugin.features.length
    ? `<section class="detail-block">
         <h3 class="detail-section-title">Features</h3>
         <ul class="card-features detail-features">${plugin.features
           .map(
             (feature, index) =>
               `<li><span class="feature-index">${String(index + 1).padStart(2, '0')}</span><p>${brandTitle(feature)}</p></li>`
           )
           .join('')}</ul>
       </section>`
    : '';
  const platforms = Array.isArray(plugin.platforms) && plugin.platforms.length
    ? `<div class="detail-row"><span class="detail-label">Platforms</span><span class="formats">${plugin.platforms
        .map((platform) => `<span class="format-pill">${escapeHtml(platform)}</span>`)
        .join('')}</span></div>`
    : '';
  const kickerFormats = formatList(pluginFormats(plugin));
  $('#detail-content').innerHTML = `
    <div class="detail-head">
      <div class="detail-showcase${locked ? ' is-locked' : ''}"${locked ? '' : ' data-tilt'}>
        ${pluginPreviewMarkup(plugin, lock, { alt: `${plugin.name} plug-in interface` })}
      </div>
      <div class="detail-meta">
        <p class="eyebrow">${wordmark('brand-wordmark-img--eyebrow')} <span class="eyebrow-sep">/</span> ${escapeHtml(pluginCategoryLabel(plugin))}${kickerFormats ? ` <span class="eyebrow-sep">/</span> ${escapeHtml(kickerFormats)}` : ''}${plugin.sku ? ` <span class="eyebrow-sep">/</span> ${escapeHtml(plugin.sku)}` : ''}</p>
        <h2 class="detail-name">${brandTitle(plugin.name)}</h2>
        <p class="detail-tagline">${brandTitle(plugin.tagline || '')}</p>
        <div class="detail-head-actions">
          <span class="status ${status.className}"><span class="status-dot"></span>${status.text}</span>
          <span class="detail-version">${isUpdate ? escapeHtml(versionDelta(plugin)) : `v${escapeHtml(plugin.version)}`}</span>
          ${plugin.sku ? `<span class="badge sku-badge">${escapeHtml(plugin.sku)}</span>` : ''}
        </div>
        ${lockStrip(plugin, lock)}
      </div>
    </div>
    <div class="detail-body">
      <div class="detail-col detail-main">
        <section class="detail-block">
          <h3 class="detail-section-title">Overview</h3>
          <p class="detail-description">${brandTitle(plugin.description || 'No overview has been published for this plug-in yet.')}</p>
        </section>
        ${featuresBlock}
        <section class="detail-block">
          <h3 class="detail-section-title">${escapeHtml(changelogTitle)}</h3>
          ${notes}
        </section>
      </div>
      <aside class="detail-col detail-side" aria-label="Technical specifications and actions">
        <h3 class="detail-section-title">Technical specs</h3>
        <div class="spec-list">
          ${plugin.sku ? `<div class="detail-row"><span class="detail-label">Product code</span><span class="detail-value">${escapeHtml(plugin.sku)}</span></div>` : ''}
          <div class="detail-row"><span class="detail-label">Version</span><span class="detail-value">${isUpdate ? escapeHtml(versionDelta(plugin)) : `v${escapeHtml(plugin.version)}`}</span></div>
          ${installedRow}
          ${lock ? `<div class="detail-row"><span class="detail-label">Unlocks</span><span class="detail-value">${escapeHtml(formatUnlockDate(lock))}</span></div>` : ''}
          <div class="detail-row"><span class="detail-label">Status</span><span class="status ${status.className}"><span class="status-dot"></span>${status.text}</span></div>
          <div class="detail-row"><span class="detail-label">Formats</span><span class="formats">${formats}</span></div>
          ${platforms}
          <div class="detail-row"><span class="detail-label">Platform</span><span class="detail-value">${escapeHtml(platformLabel())}</span></div>
          ${plugin.size ? `<div class="detail-row"><span class="detail-label">Size</span><span class="detail-value">${escapeHtml(formatSize(plugin.size))}</span></div>` : ''}
          ${plugin.releasedAt ? `<div class="detail-row"><span class="detail-label">Released</span><span class="detail-value">${escapeHtml(formatDate(plugin.releasedAt))}</span></div>` : ''}
          <div class="detail-row"><span class="detail-label">Channel</span><span class="detail-value">${escapeHtml(snapshot?.catalog?.channel || 'stable')}</span></div>
          ${identifierRow}
          ${detectedRow}
        </div>
        <div class="detail-actions">
          <button type="button" class="btn ${actionClass}" data-action="install" data-plugin-id="${escapeHtml(plugin.id)}" ${actionDisabled ? 'disabled' : ''} title="${escapeHtml(locked && lock ? `Unlocks ${formatUnlockDate(lock)}` : '')}">${escapeHtml(actionLabel(plugin))}</button>
          ${uninstallButton}
        </div>
        ${installed ? '<p class="detail-note">Uninstall removes the detected bundles from your plug-in folders. Your DAW may need a rescan.</p>' : ''}
      </aside>
    </div>`;
}

function renderFooter() {
  if (!snapshot) return;
  $('#app-version').innerHTML = `<img class="brand-logo-img--footer" src="../assets/kyrolll-manager-logo.png" alt="kyrolll MANAGER" />${snapshot.appVersion ? ` <span class="footer-version">${escapeHtml(snapshot.appVersion)}</span>` : ''}`;
  $('#platform-label').textContent = `Built for ${platformLabel()}`;
}

function render() {
  resetTilt();
  if (snapshot?.platform?.id) document.body.dataset.platform = snapshot.platform.id;
  renderChip();
  renderHero();
  renderCatalogMeta();
  renderCatalogControls();
  renderCatalogError();
  renderAppUpdate();
  renderPluginSync();
  renderCatalog();
  renderFooter();
  if (selectedPluginId) renderDetail(selectedPluginId);
  maybeNotifyAppUpdate();
  maybeNotifyPluginSync();
  for (const plugin of snapshot?.plugins || []) {
    const lock = releaseLockInfo(plugin);
    if (lock?.locked) trackedLockedPlugins.add(pluginLockKey(plugin));
  }
  updateCountdownElements();
  ensureCountdownTimer();
  if (unlockModalPluginId) renderUnlockModal();
}

/* ---------- install sheet ---------- */

function sheetIntent() {
  if (!activeInstall) return 'Installing';
  if (activeInstall.plugin.status === 'update-available') return 'Updating';
  if (activeInstall.plugin.status === 'installed') return 'Reinstalling';
  return 'Installing';
}

function renderSheet() {
  if (!activeInstall) return;
  const { plugin, status, percent, stepIndex, detail, error, result } = activeInstall;
  const sheet = $('.sheet');
  sheet.className = `sheet ${status === 'running' ? 'running' : status}`;

  $('#sheet-eyebrow').textContent = status === 'success' ? 'Complete' : status === 'error' ? 'Failed' : sheetIntent();
  $('#sheet-title').innerHTML = brandTitle(plugin.name);
  const versionLine =
    status === 'running' && plugin.installedVersion && plugin.installedVersion !== plugin.version
      ? `v${plugin.installedVersion} → v${plugin.version}`
      : `v${plugin.version}`;
  $('#sheet-sub').textContent = `${versionLine} · ${plugin.formats.join(' + ')} · ${platformLabel()}`;

  const steps = installSteps();
  $('#progress-fill').style.width = `${status === 'success' ? 100 : percent}%`;
  $('#progress-percent').textContent = `${status === 'success' ? 100 : Math.round(percent)}%`;
  $('#progress-detail').textContent = detail || '';

  $('#step-list').innerHTML = steps.map((label, index) => {
    let stateClass = '';
    let dot = '';
    if (status === 'success' || index < stepIndex) {
      stateClass = 'is-done';
      dot = '✓';
    } else if (index === stepIndex) {
      stateClass = status === 'error' ? 'is-error' : 'is-active';
      dot = status === 'error' ? '!' : '';
    }
    const stepDetail =
      activeInstall.stepDetails[index] ||
      (status === 'success' && index === steps.length - 1 ? 'Ready to use' : '');
    return `
      <li class="step ${stateClass}">
        <span class="step-dot"><span>${dot}</span></span>
        <span class="step-label">${escapeHtml(label)}</span>
        <span class="step-detail">${escapeHtml(stepDetail)}</span>
      </li>`;
  }).join('');

  const resultEl = $('#sheet-result');
  if (status === 'success') {
    const bundles = (activeInstall.result && activeInstall.result.bundles) || [];
    const bundleList = bundles.length
      ? `<ul class="sheet-paths">${bundles
          .map(
            (bundle) =>
              `<li><span class="sheet-path-format">${escapeHtml(bundle.format)}</span><code>${escapeHtml(shortenPath(bundle.path))}</code></li>`
          )
          .join('')}</ul>`
      : '';
    resultEl.hidden = false;
    resultEl.className = 'sheet-result success';
    resultEl.innerHTML = `
      <h3>You're up to date.</h3>
      <p><strong>${brandTitle(plugin.name)} ${escapeHtml(plugin.version)}</strong> was placed in your ${escapeHtml(platformLabel())} plug-in folder${(plugin.formats || []).length > 1 ? 's' : ''}:</p>
      ${bundleList}
      <p>Rescan plug-ins in your DAW — or restart it — to see the new version.</p>`;
  } else if (status === 'error') {
    resultEl.hidden = false;
    resultEl.className = 'sheet-result error';
    resultEl.innerHTML = `
      <h3>Installation failed</h3>
      <p>${escapeHtml(error || 'Something went wrong.')}</p>
      <p>Check your connection and try again — nothing was left half-installed.</p>`;
  } else {
    resultEl.hidden = true;
    resultEl.innerHTML = '';
  }

  const secondary = $('#sheet-secondary');
  const primary = $('#sheet-primary');
  if (status === 'running') {
    secondary.textContent = 'Cancel';
    secondary.dataset.action = 'cancel-install';
    primary.hidden = true;
  } else if (status === 'error') {
    secondary.textContent = 'Close';
    secondary.dataset.action = 'close-sheet';
    primary.hidden = false;
    primary.textContent = 'Retry';
    primary.dataset.action = 'retry-install';
  } else {
    secondary.textContent = 'Done';
    secondary.dataset.action = 'close-sheet';
    primary.hidden = true;
  }
  primary.dataset.action = status === 'error' ? 'retry-install' : 'close-sheet';
}

function updateSheetProgress(payload) {
  if (!activeInstall || activeInstall.status !== 'running') return;
  activeInstall.runId = payload.runId;
  activeInstall.percent = payload.percent;
  activeInstall.stepIndex = payload.stepIndex;
  if (payload.detail) {
    activeInstall.detail = payload.detail;
    activeInstall.stepDetails[payload.stepIndex] = payload.detail;
  }
  renderSheet();
}

function openSheet() {
  $('#overlay').hidden = false;
  document.body.style.overflow = 'hidden';
}

function closeSheet() {
  $('#overlay').hidden = true;
  document.body.style.overflow = '';
  activeInstall = null;
}

function startInstall(pluginId) {
  const plugin = (snapshot?.plugins || []).find((entry) => entry.id === pluginId);
  if (!plugin) return;

  activeInstall = {
    plugin,
    attempt: 1,
    runId: null,
    status: 'running',
    percent: 0,
    stepIndex: 0,
    detail: 'Starting',
    stepDetails: {},
    error: null,
    result: null,
  };
  openSheet();
  renderSheet();
  runInstallAttempt();
}

async function runInstallAttempt() {
  const attempt = activeInstall.attempt;
  const pluginId = activeInstall.plugin.id;
  const result = await api.install(pluginId);
  if (!activeInstall || activeInstall.plugin.id !== pluginId || activeInstall.attempt !== attempt) return;

  if (result.ok) {
    activeInstall.status = 'success';
    activeInstall.result = result.record;
    activeInstall.percent = 100;
    activeInstall.stepIndex = STEPS.length;
    renderSheet();
    refreshSnapshot({ quiet: true });
    return;
  }

  if (result.cancelled) {
    closeSheet();
    showToast('Installation cancelled.');
    return;
  }

  activeInstall.status = 'error';
  activeInstall.error = result.error;
  activeInstall.stepIndex = Math.max(0, Math.min(activeInstall.stepIndex, STEPS.length - 1));
  renderSheet();
}

function retryInstall() {
  if (!activeInstall) return;
  activeInstall.attempt += 1;
  activeInstall.status = 'running';
  activeInstall.percent = 0;
  activeInstall.stepIndex = 0;
  activeInstall.detail = 'Starting';
  activeInstall.stepDetails = {};
  activeInstall.error = null;
  renderSheet();
  runInstallAttempt();
}

function cancelInstall() {
  if (!activeInstall) return;
  api.cancelInstall(activeInstall.runId);
  $('#progress-detail').textContent = 'Cancelling…';
}

/* ---------- data & feedback ---------- */

function showToast(message) {
  const toast = $('#toast');
  // Messages can include the product or plug-in name; keep brand mentions as
  // the authentic wordmark and escape all other text before injecting.
  toast.innerHTML = brandTitle(message);
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 3200);
}

async function refreshSnapshot() {
  snapshot = await api.getSnapshot();
  render();
}

async function handleRefresh({ silent = false } = {}) {
  if (refreshing) return;
  if (!snapshot?.catalogUrl && !snapshot?.releaseFeedUrl) {
    if (!silent) showToast('The built-in catalog is current.');
    return;
  }
  const button = $('#refresh-btn');
  refreshing = true;
  button.disabled = true;
  button.classList.add('spinning');
  try {
    snapshot = await api.refreshCatalog();
    render();
    if (!silent) showToast(snapshot.error ? 'Live catalog unavailable — using the local copy.' : 'Catalog and app releases are up to date.');
  } catch (err) {
    if (!silent) showToast('Live catalog unavailable — using the local copy.');
  } finally {
    refreshing = false;
    button.disabled = false;
    button.classList.remove('spinning');
  }
}

async function removePlugin(pluginId) {
  if (activeInstall) return;
  try {
    const result = await api.uninstall(pluginId);
    if (!result.ok) {
      if (!result.cancelled) showToast(result.error || 'Could not remove the plug-in.');
      return;
    }
    const name = result.plugin || 'Plug-in';
    const count = (result.removed || []).length;
    showToast(`${name} removed${count ? ` · ${count} bundle${count === 1 ? '' : 's'} deleted` : ''}.`);
    await refreshSnapshot();
  } catch (err) {
    showToast('Could not remove the plug-in.');
  }
}

document.addEventListener('click', (event) => {
  const trigger = event.target.closest('[data-action]');
  if (!trigger) {
    if (event.target.id === 'overlay' && activeInstall?.status !== 'running') closeSheet();
    if (event.target.id === 'unlock-modal') closeUnlockModal();
    return;
  }
  if (trigger.matches(':disabled') || trigger.getAttribute('aria-disabled') === 'true') return;
  // Keep nested details/buttons from accidentally opening a catalog card.
  if (trigger.dataset.action === 'open-detail' && event.target.closest('.release-notes, button, a, input, textarea, select')) return;
  const action = trigger.dataset.action;
  switch (action) {
    case 'open-detail':
      openDetail(trigger.dataset.pluginId);
      break;
    case 'back-to-catalog':
      closeDetail();
      break;
    case 'set-view':
      setCatalogView(trigger.dataset.view);
      break;
    case 'clear-search':
      clearCatalogSearch();
      break;
    case 'reset-filters':
      resetCatalogFilters();
      break;
    case 'install':
      startInstall(trigger.dataset.pluginId);
      break;
    case 'close-unlock-modal':
      closeUnlockModal();
      break;
    case 'unlock-open-detail':
      closeUnlockModal();
      openDetail(trigger.dataset.pluginId);
      break;
    case 'unlock-install':
      closeUnlockModal();
      startInstall(trigger.dataset.pluginId);
      break;
    case 'uninstall':
      removePlugin(trigger.dataset.pluginId);
      break;
    case 'download-app-update':
      openAppUpdate();
      break;
    case 'reveal-app-installer':
      if (appDownload?.file) api.revealFile(appDownload.file);
      break;
    case 'dismiss-app-update':
      if (snapshot?.appUpdate?.latestVersion) dismissedAppUpdates.add(appReleaseKey(snapshot.appUpdate));
      renderAppUpdate();
      break;
    case 'dismiss-plugin-sync':
      dismissedPluginSync = pluginSyncResultKey(snapshot?.pluginSync);
      renderPluginSync();
      break;
    case 'refresh':
      handleRefresh();
      break;
    case 'cancel-install':
      cancelInstall();
      break;
    case 'retry-install':
      retryInstall();
      break;
    case 'close-sheet':
      closeSheet();
      break;
    default:
      break;
  }
});

/* ---------- catalog controls ---------- */

function isTypingTarget(target) {
  return target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
}

const catalogSearch = $('#catalog-search');
catalogSearch?.addEventListener('input', () => {
  catalogQuery = catalogSearch.value;
  renderCatalogControls();
  renderCatalog();
});

$('#format-filter')?.addEventListener('change', (event) => {
  catalogFormat = event.target.value;
  renderCatalogControls();
  renderCatalog();
});

document.addEventListener('keydown', (event) => {
  const search = $('#catalog-search');
  if (event.key === '/' && !isTypingTarget(event.target) && !event.metaKey && !event.ctrlKey && !event.altKey) {
    if (search && !$('#catalog-section').hidden) {
      event.preventDefault();
      search.focus();
      search.select();
    }
    return;
  }

  if (event.key === 'Escape' && event.target === search) {
    if (catalogQuery) {
      event.preventDefault();
      clearCatalogSearch();
    } else {
      search.blur();
    }
    return;
  }

  if (event.key === 'Escape' && unlockModalPluginId) {
    event.preventDefault();
    closeUnlockModal();
    return;
  }

  if (event.key !== 'Escape' || !activeInstall) return;
  if (activeInstall.status === 'running') cancelInstall();
  else closeSheet();
});

api.onInstallProgress(updateSheetProgress);

api.onPluginSyncProgress((payload) => {
  if (!payload) return;
  pluginSyncProgress = payload.phase === 'updating' ? payload : null;
  renderPluginSync();
});

api.onSnapshotUpdated((next) => {
  if (!next) return;
  snapshot = next;
  pluginSyncProgress = null;
  render();
});

api.onAppDownloadRequested(() => {
  if (snapshot?.appUpdate?.updateAvailable) openAppUpdate();
});

api.onAppDownloadProgress((payload) => {
  if (!appDownload || appDownload.status !== 'running' || !payload) return;
  if (payload.phase === 'error') {
    appDownload = { status: 'error', error: payload.error || 'Download failed.', version: appDownload.version };
  } else {
    if (payload.percent != null) appDownload.percent = payload.percent;
    if (payload.received != null) appDownload.received = payload.received;
    if (payload.total) appDownload.total = payload.total;
    if (payload.file) appDownload.file = payload.file;
    if (payload.phase === 'done') {
      appDownload.status = 'done';
      appDownload.percent = 100;
    }
  }
  renderAppDownloadState(snapshot?.appUpdate);
});

function previewUnlockFromQuery() {
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('previewUnlock') ?? params.get('devUnlock');
    if (raw == null || raw === '') return null;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 ? value : null;
  } catch {
    return null;
  }
}

(async function boot() {
  // First paint uses the bundled/cached catalog; a configured remote check
  // arrives moments later through hub:snapshot-updated.
  snapshot = await api.getSnapshot();
  const previewSeconds = previewUnlockFromQuery();
  if (previewSeconds != null) {
    if (snapshot?.previewMode) {
      const result = await api.setPreviewUnlock(previewSeconds);
      if (result?.ok) snapshot = await api.getSnapshot();
    } else {
      showToast('Preview unlock needs dev/preview mode.');
    }
  }
  render();
})();
