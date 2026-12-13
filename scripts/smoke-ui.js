'use strict';

/**
 * Renderer smoke test.
 *
 * Boots the real KYROlll main process with a fixture catalog, then inspects the
 * rendered window: update badge + version delta + remove control, the app
 * update banner, and platform-aware footer. Exits non-zero on any mismatch.
 *
 * Usage: npm run smoke:ui
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const root = path.join(os.tmpdir(), 'kyrolll-ui-smoke');
const stateDir = path.join(root, 'state');
const auDir = path.join(root, 'au');
const vstDir = path.join(root, 'vst3');
const catalogPath = path.join(root, 'catalog.json');

fs.rmSync(root, { recursive: true, force: true });
for (const dir of [stateDir, auDir, vstDir]) fs.mkdirSync(dir, { recursive: true });

function plist(name, identifier, version) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>${identifier}</string>
<key>CFBundleName</key><string>${name}</string>
<key>CFBundleShortVersionString</key><string>${version}</string>
</dict></plist>`;
}

function makeBundle(dir, name, extension, version) {
  const bundle = path.join(dir, `${name}.${extension}`);
  fs.mkdirSync(path.join(bundle, 'Contents'), { recursive: true });
  fs.writeFileSync(path.join(bundle, 'Contents', 'Info.plist'), plist(name, `store.kyrolll.soul.${extension}`, version), 'utf8');
  return bundle;
}

const auBundle = makeBundle(auDir, 'KYROlll SOUL', 'component', '1.3.0');
const vstBundle = makeBundle(vstDir, 'KYROlll SOUL', 'vst3', '1.3.0');

fs.writeFileSync(
  path.join(stateDir, 'installed.json'),
  JSON.stringify(
    {
      schemaVersion: 1,
      plugins: {
        'kyrolll-soul': {
          version: '1.3.0',
          installedAt: new Date().toISOString(),
          sourceUrl: 'demo://kyrolll-soul',
          bundles: [
            { format: 'AU', name: 'KYROlll SOUL.component', path: auBundle },
            { format: 'VST3', name: 'KYROlll SOUL.vst3', path: vstBundle },
          ],
        },
      },
    },
    null,
    2
  ),
  'utf8'
);

fs.writeFileSync(
  catalogPath,
  JSON.stringify(
    {
      schemaVersion: 2,
      channel: 'stable',
      app: {
        latestVersion: '999.0.0',
        updateNumber: 3,
        releasedAt: '2026-11-24',
        releaseNotes: ['UI smoke app note'],
        // A non-HTTP fixture keeps the smoke offline; the installer is still
        // recognised by its extension, so the button renders normally.
        downloads: {
          mac: { url: 'demo://KYROlll-999.dmg' },
          win: { url: 'demo://KYROlll-999.exe' },
        },
        downloadPage: 'https://kyrolll.store',
      },
      plugins: [
        {
          id: 'kyrolll-soul',
          name: 'KYROlll SOUL',
          version: '1.4.0',
          tagline: 'Analog soul, tape-worn and alive.',
          description: 'UI smoke entry.',
          identifier: 'store.kyrolll.soul',
          formats: ['AU', 'VST3'],
          downloads: {
            mac: { url: 'demo://kyrolll-soul' },
            win: { url: 'demo://kyrolll-soul' },
          },
          releaseNotes: ['UI smoke changelog line'],
          order: 1,
        },
        {
          id: 'kyrolll-haze',
          name: 'KYROlll HAZE',
          version: '1.0.0',
          tagline: 'A second catalog entry for filtering.',
          description: 'UI smoke search and format fixture.',
          identifier: 'store.kyrolll.haze',
          formats: ['VST3'],
          downloads: {
            mac: { url: 'demo://kyrolll-haze' },
            win: { url: 'demo://kyrolll-haze' },
          },
          releaseNotes: ['HAZE UI smoke changelog line'],
          order: 2,
        },
      ],
    },
    null,
    2
  ),
  'utf8'
);

process.env.KYROLLL_STATE_DIR = stateDir;
process.env.KYROLLL_COMPONENTS_DIR = auDir;
process.env.KYROLLL_VST3_DIR = vstDir;
process.env.KYROLLL_CATALOG_URL = `file://${catalogPath}`;
// Keep the smoke run fully offline: the real app defaults to the live GitHub
// release feed, which must not override this fixture.
process.env.KYROLLL_RELEASE_FEED_URL = 'off';
// This fixture checks the manual Update button, so keep automatic sync off.
process.env.KYROLLL_AUTO_PLUGIN_SYNC = 'off';

const { app } = require('electron');

// Keep the smoke run independent from a real installed KYROlll instance.
app.setPath('userData', stateDir);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

// Requiring main boots the real app (window, IPC, menus).
require('../src/main/main');

app.on('browser-window-created', (_event, win) => {
  win.webContents.once('did-finish-load', async () => {
    try {
      const readState = () =>
        win.webContents.executeJavaScript(`(() => {
          const text = (sel) => document.querySelector(sel)?.textContent?.trim() || '';
          const cardNames = () => [...document.querySelectorAll('.plugin-card .plugin-name')].map((name) => name.textContent.trim());
          return {
            cards: document.querySelectorAll('.plugin-card').length,
            cardNames: cardNames(),
            updateCards: document.querySelectorAll('.plugin-card.update-card').length,
            updateBadges: document.querySelectorAll('.update-badge').length,
            delta: text('.update-chip'),
            removeButtons: document.querySelectorAll('[data-action="uninstall"]').length,
            appUpdateVisible: !document.querySelector('#app-update').hidden,
            appUpdateTitle: text('#app-update-title'),
            appUpdateVersions: text('#app-update-version-line'),
            downloadAction: document.querySelector('#app-update-download')?.textContent?.trim() || '',
            heroStats: [...document.querySelectorAll('.stat')].map((stat) => stat.textContent.replace(/\\s+/g, ' ').trim()),
            updateStatus: text('.status.update'),
            platform: document.body.dataset.platform || '',
            footer: text('#platform-label'),
            titlebarBrand: Boolean(document.querySelector('.brand-wordmark-img--header')),
            cardIndexBadges: document.querySelectorAll('.plugin-card .card-index').length,
            viewTabs: [...document.querySelectorAll('.view-tab')].map((tab) => ({
              view: tab.dataset.view,
              active: tab.classList.contains('is-active'),
              selected: tab.getAttribute('aria-selected'),
              count: tab.querySelector('.view-tab-count')?.textContent?.trim() || '',
            })),
            activeView: document.querySelector('.view-tab.is-active')?.dataset.view || '',
            catalogTitle: text('#catalog-title'),
            catalogSummary: text('#catalog-summary'),
            catalogCount: text('#catalog-count'),
            installedCount: text('#installed-count'),
            searchPresent: Boolean(document.querySelector('#catalog-search')),
            filterPresent: Boolean(document.querySelector('#format-filter')),
            tiltSurfaces: document.querySelectorAll('.plugin-card .card-preview[data-tilt]').length,
            tiltGlare: document.querySelectorAll('.plugin-card .card-preview .tilt-glare').length,
            tiltSheen: document.querySelectorAll('.plugin-card .card-preview .tilt-sheen').length,
          };
        })()`);

      let state = null;
      for (let attempt = 0; attempt < 40; attempt += 1) {
        state = await readState();
        if (state.cards > 0 && state.appUpdateVisible) break;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }

      console.log('ui state', JSON.stringify(state));
      assert(state.cards === 2, `Expected 2 plugin cards, got ${state.cards}`);
      assert(state.updateCards === 1, 'Expected the plugin card to show update state');
      assert(state.updateBadges >= 1, 'Expected an update badge');
      assert(state.delta.includes('1.3.0') && state.delta.includes('1.4.0'), `Unexpected delta: ${state.delta}`);
      assert(state.removeButtons >= 1, 'Expected a remove control for the installed plugin');
      assert(state.appUpdateVisible, 'App update banner should be visible');
      assert(state.appUpdateVersions.includes('999.0.0'), 'App update version line missing latest version');
      assert(state.appUpdateVersions.includes('UPDATE 3'), 'App update version line missing the update number');
      assert(state.downloadAction === 'Download Update (DMG)', 'App update download action missing');
      assert(
        !state.heroStats.some((stat) => /UPDATE/i.test(stat)),
        `Update count must not be shown in the hero, got ${JSON.stringify(state.heroStats)}`
      );
      assert(state.heroStats.length === 2, `Expected 2 hero stats, got ${JSON.stringify(state.heroStats)}`);
      assert(/02 In catalog/i.test(state.heroStats[0]), `Unexpected catalog count: ${state.heroStats[0]}`);
      assert(/01 Installed/i.test(state.heroStats[1]), `Unexpected installed count: ${state.heroStats[1]}`);
      assert(state.updateStatus === 'UPDATE AVAILABLE', `Unexpected plugin status: ${state.updateStatus}`);
      assert(state.platform === 'mac', `Unexpected platform: ${state.platform}`);
      assert(/^Built for Apple Silicon Mac \(M-series\)$/.test(state.footer), `Unexpected footer: ${state.footer}`);
      assert(state.titlebarBrand, 'KYROlll wordmark missing from the title bar');
      assert(state.cardIndexBadges === 0, `Plugin card must not show an index badge, found ${state.cardIndexBadges}`);

      // Catalog hierarchy: crisp tabs, live counters, search and format filter.
      assert(state.viewTabs.length === 2, `Expected 2 view tabs, got ${state.viewTabs.length}`);
      assert(state.activeView === 'catalog', `Expected the catalog tab to be active, got ${state.activeView}`);
      assert(state.viewTabs[0].count === '02', `Catalog tab count wrong: ${state.viewTabs[0].count}`);
      assert(state.viewTabs[1].count === '01', `Installed tab count wrong: ${state.viewTabs[1].count}`);
      assert(state.catalogCount === '02', `Catalog counter wrong: ${state.catalogCount}`);
      assert(state.installedCount === '01', `Installed counter wrong: ${state.installedCount}`);
      assert(state.catalogTitle === 'Catalog', `Catalog title wrong: ${state.catalogTitle}`);
      assert(/02 in catalog/i.test(state.catalogSummary), `Catalog summary wrong: ${state.catalogSummary}`);
      assert(state.searchPresent && state.filterPresent, 'Search and format filter should be present');

      // 3D showcase: cards carry layered lighting and respond to the pointer.
      assert(state.tiltSurfaces === 2, `Expected 2 tilt surfaces, got ${state.tiltSurfaces}`);
      assert(state.tiltGlare === 2 && state.tiltSheen === 2, 'Expected glare and sheen layers on every card');
      const tilt = await win.webContents.executeJavaScript(`(async () => {
        const surface = document.querySelector('.plugin-card .card-preview[data-tilt]');
        const rect = surface.getBoundingClientRect();
        const fire = (type, extra) =>
          surface.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: 'mouse', ...extra }));
        fire('pointermove', { clientX: rect.left + rect.width * 0.8, clientY: rect.top + rect.height * 0.2 });
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const engaged = {
          tilting: surface.classList.contains('is-tilting'),
          rx: surface.style.getPropertyValue('--rx'),
          ry: surface.style.getPropertyValue('--ry'),
          glow: surface.style.getPropertyValue('--glow'),
        };
        fire('pointerout', { relatedTarget: null });
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const settled = {
          tilting: surface.classList.contains('is-tilting'),
          rx: surface.style.getPropertyValue('--rx'),
          ry: surface.style.getPropertyValue('--ry'),
          glow: surface.style.getPropertyValue('--glow'),
        };
        return { engaged, settled };
      })()`);
      console.log('tilt state', JSON.stringify(tilt));
      assert(tilt.engaged.tilting, 'Pointer move should engage the 3D tilt');
      assert(tilt.engaged.rx !== '0deg' && tilt.engaged.ry !== '0deg', `Tilt rotation missing: ${JSON.stringify(tilt.engaged)}`);
      assert(tilt.engaged.glow === '1', `Sheen should light up on hover: ${JSON.stringify(tilt.engaged)}`);
      assert(!tilt.settled.tilting, 'Leaving should clear the tilt class');
      assert(
        tilt.settled.rx === '0deg' && tilt.settled.ry === '0deg' && tilt.settled.glow === '0',
        `Leaving should reset the tilt: ${JSON.stringify(tilt.settled)}`
      );

      // Search and format filtering operate on the catalog without a reload.
      const search = await win.webContents.executeJavaScript(`(async () => {
        const input = document.querySelector('#catalog-search');
        const wait = () => new Promise((resolve) => setTimeout(resolve, 120));
        input.value = 'haze';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await wait();
        const matched = {
          cards: document.querySelectorAll('.plugin-card').length,
          names: [...document.querySelectorAll('.plugin-card .plugin-name')].map((name) => name.textContent.trim()),
          summary: document.querySelector('#catalog-summary')?.textContent?.trim() || '',
          clearHidden: document.querySelector('#search-clear')?.hidden ?? true,
        };
        input.value = 'zzzz';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await wait();
        const empty = {
          cards: document.querySelectorAll('.plugin-card').length,
          title: document.querySelector('.catalog-empty h3')?.textContent?.trim() || '',
        };
        document.querySelector('[data-action="clear-search"]').click();
        await wait();
        const cleared = {
          cards: document.querySelectorAll('.plugin-card').length,
          value: input.value,
          summary: document.querySelector('#catalog-summary')?.textContent?.trim() || '',
        };
        return { matched, empty, cleared };
      })()`);
      console.log('search state', JSON.stringify(search));
      assert(search.matched.cards === 1 && search.matched.names[0].includes('HAZE'), `Search did not isolate HAZE: ${JSON.stringify(search.matched)}`);
      assert(!search.matched.clearHidden, 'Search clear control should appear while filtering');
      assert(search.empty.cards === 0 && /No plugins match/i.test(search.empty.title), `Empty search state missing: ${JSON.stringify(search.empty)}`);
      assert(search.cleared.cards === 2 && search.cleared.value === '', `Clearing search did not restore the catalog: ${JSON.stringify(search.cleared)}`);

      const filtered = await win.webContents.executeJavaScript(`(async () => {
        const select = document.querySelector('#format-filter');
        const wait = () => new Promise((resolve) => setTimeout(resolve, 120));
        select.value = 'AU';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        await wait();
        const au = [...document.querySelectorAll('.plugin-card .plugin-name')].map((name) => name.textContent.trim());
        select.value = 'VST3';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        await wait();
        const vst3 = [...document.querySelectorAll('.plugin-card .plugin-name')].map((name) => name.textContent.trim());
        select.value = 'all';
        select.dispatchEvent(new Event('change', { bubbles: true }));
        await wait();
        return { au, vst3 };
      })()`);
      console.log('format filter', JSON.stringify(filtered));
      assert(filtered.au.length === 1 && filtered.au[0].includes('SOUL'), `AU filter wrong: ${JSON.stringify(filtered.au)}`);
      assert(filtered.vst3.length === 2, `VST3 filter wrong: ${JSON.stringify(filtered.vst3)}`);

      // Installed is a real view, not a showcase banner.
      const installedView = await win.webContents.executeJavaScript(`(async () => {
        document.querySelector('[data-action="set-view"][data-view="installed"]').click();
        await new Promise((resolve) => setTimeout(resolve, 120));
        return {
          activeView: document.querySelector('.view-tab.is-active')?.dataset.view || '',
          cards: document.querySelectorAll('.plugin-card').length,
          names: [...document.querySelectorAll('.plugin-card .plugin-name')].map((name) => name.textContent.trim()),
          title: document.querySelector('#catalog-title')?.textContent?.trim() || '',
          summary: document.querySelector('#catalog-summary')?.textContent?.trim() || '',
        };
      })()`);
      console.log('installed view', JSON.stringify(installedView));
      assert(installedView.activeView === 'installed', `Installed tab did not activate: ${installedView.activeView}`);
      assert(installedView.cards === 1 && installedView.names[0].includes('SOUL'), `Installed view should only list SOUL: ${JSON.stringify(installedView)}`);
      assert(installedView.title === 'Installed', `Installed title wrong: ${installedView.title}`);
      assert(/01 installed/i.test(installedView.summary), `Installed summary wrong: ${installedView.summary}`);

      await win.webContents.executeJavaScript(
        "document.querySelector('[data-action=\"set-view\"][data-view=\"catalog\"]').click()"
      );
      await new Promise((resolve) => setTimeout(resolve, 120));

      // Detail view surfaces overview, release notes, specs and uninstall.
      const detail = await win.webContents.executeJavaScript(`(async () => {
        document.querySelector('.plugin-card[data-plugin-id="kyrolll-soul"]').click();
        await new Promise((resolve) => setTimeout(resolve, 150));
        const text = (sel) => document.querySelector(sel)?.textContent?.trim() || '';
        return {
          visible: !document.querySelector('#plugin-detail').hidden,
          catalogHidden: document.querySelector('#catalog-section').hidden,
          name: text('.detail-name'),
          overview: text('.detail-description'),
          notes: document.querySelectorAll('.detail-notes li').length,
          specs: [...document.querySelectorAll('.spec-list .detail-label')].map((label) => label.textContent.trim()),
          uninstall: document.querySelectorAll('#plugin-detail [data-action="uninstall"]').length,
          installLabel: text('#plugin-detail [data-action="install"]'),
          showcase: Boolean(document.querySelector('#plugin-detail .detail-showcase[data-tilt]')),
          showcaseGlare: Boolean(document.querySelector('#plugin-detail .detail-showcase .tilt-glare')),
          back: Boolean(document.querySelector('#plugin-detail [data-action="back-to-catalog"]')),
        };
      })()`);
      console.log('detail state', JSON.stringify(detail));
      assert(detail.visible && detail.catalogHidden, 'Detail view did not replace the catalog');
      assert(detail.name.includes('SOUL'), `Detail name wrong: ${detail.name}`);
      assert(/UI smoke entry/i.test(detail.overview), `Detail overview missing: ${detail.overview}`);
      assert(detail.notes >= 1, 'Detail view should list release notes');
      assert(detail.specs.length >= 7, `Expected technical specs, got ${JSON.stringify(detail.specs)}`);
      assert(detail.specs.includes('Identifier') && detail.specs.includes('Channel'), `Specs missing identifier/channel: ${JSON.stringify(detail.specs)}`);
      assert(detail.uninstall === 1, 'Detail view should expose a single uninstall control');
      assert(detail.installLabel === 'Update', `Detail action should say Update, got ${detail.installLabel}`);
      assert(detail.showcase && detail.showcaseGlare, 'Detail showcase should be a layered 3D surface');
      assert(detail.back, 'Detail view should offer a back-to-catalog control');

      const back = await win.webContents.executeJavaScript(`(async () => {
        document.querySelector('#plugin-detail [data-action="back-to-catalog"]').click();
        await new Promise((resolve) => setTimeout(resolve, 120));
        return {
          catalogVisible: !document.querySelector('#catalog-section').hidden,
          detailHidden: document.querySelector('#plugin-detail').hidden,
          cards: document.querySelectorAll('.plugin-card').length,
          activeView: document.querySelector('.view-tab.is-active')?.dataset.view || '',
        };
      })()`);
      console.log('back state', JSON.stringify(back));
      assert(back.catalogVisible && back.detailHidden, 'Back should restore the catalog');
      assert(back.cards === 2 && back.activeView === 'catalog', `Catalog did not restore: ${JSON.stringify(back)}`);

      console.log('SMOKE UI OK');
    } catch (err) {
      console.error('SMOKE UI FAIL:', err.stack || err.message);
      process.exitCode = 1;
    } finally {
      app.quit();
    }
  });
});
