'use strict';

/**
 * Static build/configuration checks that can run on any host without
 * packaging anything. Verifies the electron-builder Windows + macOS targets,
 * the bundled resources, and the cross-platform plug-in path logic.
 *
 * Usage: npm run verify:build
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { readPng } = require('./lib/png');

const ROOT = path.join(__dirname, '..');
const failures = [];

function check(label, condition, detail = '') {
  if (condition) {
    console.log(`  ok  ${label}`);
  } else {
    failures.push(`${label}${detail ? ` — ${detail}` : ''}`);
    console.log(`FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const build = pkg.build || {};

console.log('electron-builder targets');
check('appId is set', Boolean(build.appId));
check('productName is kyrolll MANAGER', build.productName === 'kyrolll MANAGER');
check('main entry exists', Boolean(pkg.main) && fs.existsSync(path.join(ROOT, pkg.main)), pkg.main);
check('mac target is DMG only', Array.isArray(build.mac?.target) && build.mac.target.length === 1 && build.mac.target[0] === 'dmg');
check('mac artifact names include architecture', String(build.mac?.artifactName || '').includes('${arch}'));
check('mac script builds arm64 and x64', /--arm64/.test(pkg.scripts?.['dist:mac'] || '') && /--x64/.test(pkg.scripts?.['dist:mac'] || ''));
check('Windows target is NSIS only', Array.isArray(build.win?.target) && build.win.target.length === 1 && build.win.target[0].target === 'nsis');
check('Windows targets publish x64', build.win?.target?.every((t) => !t.arch || t.arch.includes('x64')));
// CI sets GITHUB_ACTIONS, which makes electron-builder default to a GitHub
// release publish and demand GH_TOKEN. The installer is uploaded as a workflow
// artifact instead, so the script must opt out of publishing explicitly.
check('Windows build does not publish implicitly', /--publish\s+never\b/.test(pkg.scripts?.['dist:win'] || ''), pkg.scripts?.['dist:win']);
// The release workflow publishes the DMGs itself, so a CI build must never
// let electron-builder create or patch a release on its own.
check('macOS build does not publish implicitly', /--publish\s+never\b/.test(pkg.scripts?.['dist:mac'] || ''), pkg.scripts?.['dist:mac']);
// The plug-in goes into the machine-wide VST3 folder, so the manager asks for
// elevated rights when the account has them instead of failing on EPERM.
check('Windows app requests elevated rights', build.win?.requestedExecutionLevel === 'highestAvailable', build.win?.requestedExecutionLevel);
check(
  'no app ZIP targets are configured',
  !(build.mac?.target || []).includes('zip') && !(build.win?.target || []).some((t) => t.target === 'zip')
);
check('nsis allows install directory choice', build.nsis?.allowToChangeInstallationDirectory === true);
// Both the DMG and the NSIS installer take their icon from the repository, so
// the PNG has to be tracked (not just generated on a developer machine).
const macIconPath = path.join(ROOT, build.mac?.icon || 'build/icon.png');
const winIconPath = path.join(ROOT, build.win?.icon || 'build/icon.png');
check('icon exists', fs.existsSync(macIconPath), build.mac?.icon || 'build/icon.png');
check('Windows icon exists', fs.existsSync(winIconPath), build.win?.icon || 'build/icon.png');
const iconPng = fs.existsSync(macIconPath) ? readPng(macIconPath) : null;
check(
  'icon is at least 256x256',
  Boolean(iconPng) && iconPng.width >= 256 && iconPng.height >= 256,
  iconPng && `${iconPng.width}x${iconPng.height}`
);
check('DMG background configured', Boolean(build.dmg?.background));
check(
  'DMG background file exists',
  Boolean(build.dmg?.background) && fs.existsSync(path.join(ROOT, build.dmg.background)),
  build.dmg?.background
);
const commandSheetName = 'Terminal Fix & Launch.txt';
const commandSheetPath = path.join(ROOT, 'build', commandSheetName);
const legacyCommandPath = path.join(ROOT, 'build', 'Open kyrolll MANAGER.command');
const legacyBundlePath = path.join(ROOT, 'build', 'Open kyrolll MANAGER.app');
const launcherScriptPath = path.join(ROOT, 'scripts', 'build-dmg-launcher.js');
const dmgContents = build.dmg?.contents || [];
// The installer window now carries the app, the Applications link, and a clean
// Terminal command sheet (a .txt file, never a .command).
check(
  'DMG contents include the app, Applications link and command sheet',
  Array.isArray(build.dmg?.contents) &&
    dmgContents.length === 3 &&
    dmgContents.filter((item) => item.type === 'file' && !item.path).length === 1 &&
    dmgContents.some((item) => item.type === 'link' && item.path === '/Applications') &&
    dmgContents.some((item) => item.type === 'file' && path.basename(item.path || '') === commandSheetName)
);
// macOS reports a quarantined `.command` inside a downloaded DMG as damaged, so
// the installer ships a plain text sheet instead and no launcher file.
check(
  'DMG contents ship no launcher file or app bundle',
  dmgContents.every((item) => !/\.(command|app|sh)$/i.test(item.path || '')),
  dmgContents.map((item) => item.path).filter(Boolean).join(', ')
);
check('no launch command generator is left behind', !fs.existsSync(launcherScriptPath), 'scripts/build-dmg-launcher.js');
check('no launch command sits in build/', !fs.existsSync(legacyCommandPath), 'build/Open kyrolll MANAGER.command');
check('no launch app bundle sits in build/', !fs.existsSync(legacyBundlePath), 'build/Open kyrolll MANAGER.app');
// The command sheet ships as a tracked text file with LF endings and the exact
// Terminal command to unblock and launch kyrolll MANAGER.
check('DMG command sheet exists', fs.existsSync(commandSheetPath), `build/${commandSheetName}`);
const commandSheetBytes = fs.existsSync(commandSheetPath) ? fs.readFileSync(commandSheetPath) : null;
const commandSheet = commandSheetBytes ? commandSheetBytes.toString('utf8') : '';
check('DMG command sheet uses LF line endings', Boolean(commandSheet) && !commandSheet.includes('\r'));
// The sheet must carry the exact one-liner, quoted the same way users copy it.
const exactCommand =
  'xattr -dr com.apple.quarantine "/Applications/kyrolll"* && open -a "/Applications/kyrolll MANAGER.app"';
check('DMG command sheet contains the exact Terminal command', commandSheet.includes(exactCommand));
check('DMG command sheet quotes the kyrolll bundle glob', /"\/Applications\/kyrolll"\*/.test(commandSheet));
check('DMG command sheet opens the app with -a', /open -a "\/Applications\/kyrolll MANAGER\.app"/.test(commandSheet));
// The sheet is a command card, not a manual: the command sits alone on its own
// line so selecting that one line copies it byte-for-byte, and arrow cues frame
// it instead of paragraphs.
const sheetLines = commandSheet.split('\n').map((line) => line.trimEnd());
const commandLines = sheetLines.filter((line) => line.includes('xattr -dr com.apple.quarantine'));
check(
  'DMG command sheet keeps the command on one line of its own',
  commandLines.length === 1 && commandLines[0] === exactCommand,
  commandLines.join(' | ')
);
check(
  'DMG command sheet frames the command with arrow cues',
  (commandSheet.match(/▼/g) || []).length >= 2,
  `${(commandSheet.match(/▼/g) || []).length} arrow(s)`
);
check('DMG command sheet says to copy the command', /▼\s*COPY THE COMMAND/.test(commandSheet));
check(
  'DMG command sheet says to paste it in Terminal and press Return',
  /▼\s*PASTE IT IN TERMINAL AND PRESS RETURN/.test(commandSheet)
);
check('DMG command sheet states the outcome', /Unblocks and launches kyrolll MANAGER\./.test(commandSheet));
// The long explanation block and the numbered drag/paste steps are gone: the
// window art already shows the drag, and the sheet only carries the command.
check(
  'DMG command sheet drops the long explanation block',
  !/Gatekeeper's quarantine flag/i.test(commandSheet) && !/^\s*\d+\.\s+/m.test(commandSheet)
);
check(
  'DMG command sheet is a short command-only card',
  sheetLines.filter((line) => line.trim()).length <= 8 &&
    sheetLines.filter((line) => line.trim() && !/^[─▼]/.test(line.trim())).length <= 3,
  `${sheetLines.filter((line) => line.trim()).length} line(s)`
);
check('DMG command sheet does not reference kyrolll.store', !/kyrolll\.store/.test(commandSheet));
check('DMG command sheet does not reference INSTALL.md', !/INSTALL\.md/.test(commandSheet));

console.log('DMG design');
const dmgWindow = build.dmg?.window || {};
const appSlot = dmgContents.find((item) => item.type === 'file' && !item.path) || {};
const applicationsSlot = dmgContents.find((item) => item.type === 'link') || {};
const commandSheetSlot = dmgContents.find((item) => item.type === 'file' && item.path) || {};
// 660x520 keeps brand, icon row, command sheet, caption, pointer and the
// version footer inside one unscrolled Finder window, with 96 pt icons and
// enough top/bottom slack that the Finder title bar can never clip the copy.
check('DMG window is 660x520', dmgWindow.width === 660 && dmgWindow.height === 520);
// The DMG window must not have a resize affordance drifting away from the
// artwork. electron-builder accepts only fixed bounds here (`x`, `y`, `width`,
// `height`); a `resizable` key is rejected by build-config validation and the
// window size actually comes from the background image, so the lock is
// expressed as bounds pinned to that plate and asserted against it below.
const allowedWindowKeys = new Set(['x', 'y', 'width', 'height']);
const windowKeys = Object.keys(dmgWindow);
check(
  'DMG window declares only fixed-bounds options',
  windowKeys.length > 0 && windowKeys.every((key) => allowedWindowKeys.has(key)),
  windowKeys.join(', ')
);
check('DMG icon size is 96', build.dmg?.iconSize === 96);
check('DMG app icon sits at (180, 175)', appSlot.x === 180 && appSlot.y === 175);
check('DMG Applications link sits at (480, 175)', applicationsSlot.x === 480 && applicationsSlot.y === 175);
check('DMG command sheet sits at (330, 330)', commandSheetSlot.x === 330 && commandSheetSlot.y === 330, `${commandSheetSlot.x}, ${commandSheetSlot.y}`);

const backgroundPath = build.dmg?.background ? path.join(ROOT, build.dmg.background) : null;
const retinaPath = backgroundPath ? backgroundPath.replace(/\.png$/i, '@2x.png') : null;
const background = backgroundPath && fs.existsSync(backgroundPath) ? readPng(backgroundPath) : null;
const retina = retinaPath && fs.existsSync(retinaPath) ? readPng(retinaPath) : null;

check('DMG background is 660x520', Boolean(background) && background.width === 660 && background.height === 520, background && `${background.width}x${background.height}`);
check('DMG Retina background exists at 1320x1040', Boolean(retina) && retina.width === 1320 && retina.height === 1040, retina && `${retina.width}x${retina.height}`);
// electron-builder sizes the DMG window from the background image, so plate and
// window have to be the same rectangle: a mismatch is clipped art or a white
// band in the mounted window.
check(
  'DMG window bounds match the plate exactly',
  Boolean(background) && dmgWindow.width === background.width && dmgWindow.height === background.height,
  `${dmgWindow.width}x${dmgWindow.height} vs ${background ? `${background.width}x${background.height}` : 'no plate'}`
);

if (background) {
  const corners = [
    ['top-left', 2, 2],
    ['top-right', background.width - 3, 2],
    ['bottom-left', 2, background.height - 3],
    ['bottom-right', background.width - 3, background.height - 3],
    // Between the two icon slots: black in the current layout.
    ['centre', Math.round(background.width / 2), 100],
  ];
  const lightCorners = corners.filter(([, x, y]) => background.pixel(x, y).reduce((a, b) => a + b, 0) > 6);
  check('DMG plate is pure black around the edges and centre', lightCorners.length === 0, lightCorners.map((c) => c[0]).join(', '));

  function countPixels(x0, x1, y0, y1, threshold) {
    let count = 0;
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        if (background.pixel(x, y).reduce((a, b) => a + b, 0) >= threshold) count += 1;
      }
    }
    return count;
  }

  // A white band anywhere would show up as a bright stripe across the mounted
  // window, so no scanline may be mostly lit: the plate is black edge to edge.
  let bandRows = 0;
  for (let y = 0; y < background.height; y += 1) {
    if (countPixels(0, background.width - 1, y, y, 400) > background.width / 2) bandRows += 1;
  }
  check('DMG plate has no white bands across the window', bandRows === 0, `${bandRows} bright row(s)`);

  // The lockup is the authentic wordmark plus the tracked-out MANAGER, the same
  // mark the app draws in its own header.
  check('DMG logo draws the kyrolll wordmark', countPixels(150, 350, 44, 80, 400) > 200);
  check(
    'DMG logo spells out MANAGER beside the wordmark',
    countPixels(360, 500, 44, 80, 400) > 120,
    `${countPixels(360, 500, 44, 80, 400)} lit pixel(s)`
  );
  // The brand wordmark stands on its own: a hairline rule under it reads as an
  // unwanted gray line on the black plate. The band stops above the arrow.
  check(
    'DMG has no divider rule under the wordmark',
    countPixels(60, 600, 90, 145, 8) === 0,
    `${countPixels(60, 600, 90, 145, 8)} lit pixel(s)`
  );
  check('DMG white dotted arrow spans the icon gap', countPixels(248, 412, 160, 190, 600) > 60);
  // The command sheet slot is Finder's to fill (icon plus label), so the plate
  // must stay black around it and the caption/arrow must stop at its left edge.
  check('DMG command sheet slot is clear', countPixels(284, 376, 282, 410, 8) === 0);
  // The explanation now sits left of the command sheet, its ragged edge facing
  // the pointer arrow that ends at the sheet's tile. Four 20 pt lines fill the
  // 288-368 band, leaving the label under the tile clear.
  check('DMG caption sits left of the command sheet', countPixels(35, 232, 288, 368, 90) > 200, `${countPixels(35, 232, 288, 368, 90)} lit pixel(s)`);
  check('DMG caption names the command sheet', countPixels(35, 232, 308, 328, 90) > 60, `${countPixels(35, 232, 308, 328, 90)} lit pixel(s)`);
  check(
    'DMG caption explains the unblock step',
    countPixels(40, 235, 348, 368, 90) > 60,
    `${countPixels(40, 235, 348, 368, 90)} lit pixel(s)`
  );
  check('DMG caption fits inside the window', countPixels(0, 28, 284, 372, 8) === 0, `${countPixels(0, 28, 284, 372, 8)} lit pixel(s)`);
  // A small solid arrow runs from the caption into the sheet tile.
  check(
    'DMG pointer arrow runs from the caption to the command sheet',
    countPixels(236, 282, 326, 334, 700) > 120,
    `${countPixels(236, 282, 326, 334, 700)} lit pixel(s)`
  );
  check(
    'DMG pointer arrow tip reaches the command sheet',
    countPixels(262, 282, 324, 336, 700) > 40,
    `${countPixels(262, 282, 324, 336, 700)} lit pixel(s)`
  );
  check(
    'DMG plate stays black between the command sheet and the release line',
    countPixels(60, 600, 412, 447, 8) === 0,
    `${countPixels(60, 600, 412, 447, 8)} lit pixel(s)`
  );
  check('DMG release line is drawn at the bottom', countPixels(200, 460, 450, 468, 90) > 40, `${countPixels(200, 460, 450, 468, 90)} lit pixel(s)`);
  check('DMG release line is pure white on black', countPixels(200, 460, 450, 468, 750) > 20, `${countPixels(200, 460, 450, 468, 750)} lit pixel(s)`);
  // The footer keeps a 52 pt margin below it, wider than a Finder title bar,
  // so the last line is never clipped at the bottom edge.
  check(
    'DMG plate ends with generous clearance below the release line',
    countPixels(0, 659, 469, 519, 8) === 0,
    `${countPixels(0, 659, 469, 519, 8)} lit pixel(s)`
  );
}

// The plate is generated from a script, so assert the artwork rules there too:
// authentic wordmark, version-only footer, no divider, no Terminal one-liner.
const dmgArtworkPath = path.join(ROOT, 'scripts', 'build-dmg-background.js');
const dmgArtwork = fs.existsSync(dmgArtworkPath) ? fs.readFileSync(dmgArtworkPath, 'utf8') : '';
const installDoc = fs.existsSync(path.join(ROOT, 'docs', 'INSTALL.md'))
  ? fs.readFileSync(path.join(ROOT, 'docs', 'INSTALL.md'), 'utf8')
  : '';
check('DMG artwork script exists', Boolean(dmgArtwork));
check('DMG artwork uses the bundled kyrolll wordmark', /kyrolll-wordmark\.(svg|png)/.test(dmgArtwork));
// The installer art is customer-facing branding, so the internal update
// generation stays out of it: the footer carries the version only.
check(
  'DMG artwork keeps the update generation out of the footer',
  !/updateNumber|UPDATE_NUMBER|padStart\(4|\.serial|\.generation\b/.test(dmgArtwork)
);
check('DMG artwork takes the release version from package.json', /pkg\.version/.test(dmgArtwork));
// The plate is pure black by construction: the page, the plate and the offscreen
// capture window all paint #000000, and no rule draws a white fill.
check(
  'DMG artwork paints the plate pure black',
  /html, body\s*\{[\s\S]*?background:\s*#000000/i.test(dmgArtwork) &&
    /\.plate\s*\{[\s\S]*?background:\s*#000000/i.test(dmgArtwork) &&
    /backgroundColor:\s*'#000000'/.test(dmgArtwork)
);
check(
  'DMG artwork paints no white page or plate fill',
  !/(html, body|\.plate)\s*\{[^}]*background(-color)?:\s*(#fff\b|#ffffff\b|white\b)/i.test(dmgArtwork)
);
// The window bounds come from the plate, so the artwork has to declare the
// locked 660x520 canvas that build.dmg.window repeats in package.json.
check(
  'DMG artwork renders the locked 660x520 canvas',
  /const WIDTH = 660;/.test(dmgArtwork) && /const HEIGHT = 520;/.test(dmgArtwork)
);
check('DMG artwork draws no divider rule', !/\.rule\b/.test(dmgArtwork));
check('DMG artwork names the command sheet', dmgArtwork.includes('Terminal Fix & Launch.txt'));
check('DMG artwork names no launch command', !/Open kyrolll MANAGER\.command/.test(dmgArtwork));
// The installer header is the same lockup as the app header: wordmark plus
// tracked-out MANAGER, white on black.
check(
  'DMG artwork draws the kyrolll MANAGER lockup',
  /class="logo"/.test(dmgArtwork) && dmgArtwork.includes('MANAGER') && /font-weight:\s*700/.test(dmgArtwork)
);
check(
  'DMG artwork renders MANAGER in muted silver-gray',
  /\.manager\s*\{[\s\S]*?color:\s*#a8a8a8/i.test(dmgArtwork),
  'expected #a8a8a8'
);
const rendererStyles = fs.existsSync(path.join(ROOT, 'src', 'renderer', 'styles.css'))
  ? fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'styles.css'), 'utf8')
  : '';
const headerLockup = (rendererStyles.match(/\.brand-suffix\s*\{[^}]*\}/) || [''])[0];
check(
  'app header draws the same kyrolll MANAGER lockup',
  /font-weight:\s*700/.test(headerLockup) &&
    /letter-spacing:\s*0\.34em/.test(headerLockup) &&
    /color:\s*var\(--muted\)/.test(headerLockup) &&
    /brand-suffix">MANAGER</.test(fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8'))
);
// The command sheet holds the Terminal command, so the plate itself carries no
// xattr line and no "paste the command" wording.
check(
  'DMG artwork carries no Terminal command to copy',
  !/xattr/.test(dmgArtwork) && !/paste the command/i.test(dmgArtwork)
);
check('DMG artwork caption offers the Terminal command', /Terminal command/.test(dmgArtwork));
check('DMG artwork caption names the command sheet', /Terminal Fix & Launch\.txt/.test(dmgArtwork));
check('DMG artwork caption explains the unblock step', /Unblocks and launches kyrolll MANAGER/.test(dmgArtwork));
check('DMG artwork caption drags the app to Applications', /Drag/.test(dmgArtwork) && /Applications/.test(dmgArtwork));
check('DMG artwork caption tells users to copy/run the command', /copy\/run/.test(dmgArtwork));
check('DMG artwork caption does not reference kyrolll.store', !/kyrolll\.store/.test(dmgArtwork));
check('DMG artwork caption does not reference INSTALL.md', !/INSTALL\.md/.test(dmgArtwork));
// The explanation is only useful if it points at the command sheet: a short
// arrow from the caption into the tile does that.
check(
  'DMG artwork draws a pointer arrow from the caption to the command sheet',
  /class="pointer"/.test(dmgArtwork) && /\.pointer-head/.test(dmgArtwork) && /border-left/.test(dmgArtwork)
);
check('docs/INSTALL.md points at kyrolll.store for the one-click fix', installDoc.includes('kyrolll.store'));
check('docs/INSTALL.md no longer offers an in-DMG launcher file', !/Open kyrolll MANAGER\.command/.test(installDoc));

console.log('app release automation');
const bumpPath = path.join(ROOT, 'scripts', 'bump-app-update-number.js');
const catalogSyncPath = path.join(ROOT, 'scripts', 'sync-app-release-catalog.js');
const releaseWorkflowPath = path.join(ROOT, '.github', 'workflows', 'release.yml');
const bump = fs.existsSync(bumpPath) ? fs.readFileSync(bumpPath, 'utf8') : '';
const catalogSync = fs.existsSync(catalogSyncPath) ? fs.readFileSync(catalogSyncPath, 'utf8') : '';
const releaseWorkflow = fs.existsSync(releaseWorkflowPath) ? fs.readFileSync(releaseWorkflowPath, 'utf8') : '';
check('update number bump script exists', Boolean(bump));
check('catalog sync script exists', Boolean(catalogSync));
check('release workflow exists', Boolean(releaseWorkflow));
check('release workflow runs on pushes to main', /push:\s*\n\s*branches:\s*\n\s*-\s*main/.test(releaseWorkflow));
check('release workflow may write releases', /permissions:\s*\n\s*contents:\s*write/.test(releaseWorkflow));
// A push must ship whatever its message says: skipping runs by commit text is
// how the latest release ends up pointing at an older build.
check(
  'release workflow does not skip pushes by commit message',
  !/git commit[^\n]*\[skip ci\]/.test(releaseWorkflow) &&
    !/contains\(github\.event\.head_commit\.message/.test(releaseWorkflow)
);
// A release commit pushed by the workflow must never start another build.
check('release workflow ignores its own release commit', /github-actions\[bot\]/.test(releaseWorkflow));
// Assets are checked against the catalogs before they are committed as current,
// so a stale upload fails the run instead of being advertised.
check(
  'release workflow checks the live assets against the catalogs',
  /releases\/tags\/\$TAG/.test(releaseWorkflow) && /catalog size and checksum/.test(releaseWorkflow)
);
// Two pushes must not build and publish the same update number in parallel.
check('release workflow serialises releases', /concurrency:[\s\S]{0,80}group:\s*app-release-main/.test(releaseWorkflow));
// A hosted runner that never picks a job up must not cost the whole release.
check(
  'release workflow retries a build that never started',
  /rerun-failed-jobs/.test(releaseWorkflow) &&
    /github\.run_attempt < 3/.test(releaseWorkflow) &&
    /actions: write/.test(releaseWorkflow)
);
// A cancelled dependency skips every job that needs it, so the retry has to opt
// back in with `always()` or it never fires on the starved-runner case.
check(
  'release workflow retry outlives a cancelled build job',
  /if:\s*>?-\s*\n?\s*always\(\)\s*&&\s*github\.run_attempt < 3/.test(releaseWorkflow),
  'expected always() && github.run_attempt < 3'
);
// Every push advances the update number, so the installed app sees a newer
// build without a version bump.
check(
  'release workflow plans the next update number',
  /bump-app-update-number\.js --dry-run/.test(releaseWorkflow)
);
const stampedBuilds = (releaseWorkflow.match(/bump-app-update-number\.js --to/g) || []).length;
check('release workflow stamps the planned number into both builds', stampedBuilds >= 3, `${stampedBuilds} stamp step(s)`);
check(
  'update number bump covers package.json and both catalogs',
  /package\.json/.test(bump) && /catalog\.json/.test(bump) && /catalog\.fallback\.json/.test(bump)
);
// A half-finished bump (one file updated, the rest stale) must stop the build
// instead of publishing a number the installers do not carry.
check('update number bump requires every file to agree', /disagrees across files/.test(bump));
// The version and the update number must never drift apart again.
check('update number bump derives the version from the number', bump.includes('1.0.${updateNumber}'));

console.log('version numbering');
const { spawnSync } = require('node:child_process');
const lockDoc = fs.existsSync(path.join(ROOT, 'package-lock.json'))
  ? JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'))
  : null;
const repositoryCatalogDoc = fs.existsSync(path.join(ROOT, 'catalog.json'))
  ? JSON.parse(fs.readFileSync(path.join(ROOT, 'catalog.json'), 'utf8'))
  : null;
const fallbackCatalogDoc = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'resources', 'catalog.fallback.json'), 'utf8')
);
const updateNumber = pkg.updateNumber;
const aligned = `1.0.${updateNumber}`;
check(
  'updateNumber is a positive integer',
  Number.isInteger(updateNumber) && updateNumber > 0,
  String(updateNumber)
);
check('package.json version mirrors the update number', pkg.version === aligned, `${pkg.version} vs ${aligned}`);
check(
  'package-lock.json carries the same version',
  Boolean(lockDoc) && lockDoc.version === aligned && lockDoc.packages?.['']?.version === aligned,
  lockDoc && `${lockDoc.version} / ${lockDoc.packages?.['']?.version}`
);
check(
  'both catalogs carry the same number and version',
  Boolean(repositoryCatalogDoc) &&
    repositoryCatalogDoc.app?.updateNumber === updateNumber &&
    repositoryCatalogDoc.app?.latestVersion === aligned &&
    fallbackCatalogDoc.app?.updateNumber === updateNumber &&
    fallbackCatalogDoc.app?.latestVersion === aligned,
  `${repositoryCatalogDoc?.app?.latestVersion} / ${fallbackCatalogDoc.app?.latestVersion}`
);
// Exercise the bump itself: the next number is exactly +1...
const dryRun = spawnSync(process.execPath, [bumpPath, '--dry-run'], { cwd: ROOT, encoding: 'utf8' });
check(
  'bump dry run plans exactly the next number',
  dryRun.status === 0 && dryRun.stdout.trim() === String(updateNumber + 1),
  `${dryRun.stdout?.trim()} (status ${dryRun.status})`
);
// ...and a jump is refused before anything is written, so no gap can appear.
const numberedFiles = [
  'package.json',
  'package-lock.json',
  'catalog.json',
  path.join('resources', 'catalog.fallback.json'),
];
const digest = () =>
  numberedFiles
    .map((relativePath) => crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, relativePath))).digest('hex'))
    .join(':');
const beforeSkip = digest();
const skip = spawnSync(process.execPath, [bumpPath, '--to', String(updateNumber + 2)], { cwd: ROOT, encoding: 'utf8' });
check(
  'bump refuses a skipped version',
  skip.status !== 0 && /no skipped versions/.test(skip.stderr || ''),
  `status ${skip.status}`
);
check('refused bump leaves every file untouched', digest() === beforeSkip);
// The workflow applies the same rule on both ends of a run.
check(
  'release workflow refuses to plan a skipped number',
  /numbers move one step at a time/.test(releaseWorkflow)
);
check(
  'release workflow refuses to publish a skipped number',
  /a version would be skipped/.test(releaseWorkflow)
);
check(
  'release workflow derives the planned version from the update number',
  releaseWorkflow.includes('version="1.0.$update_number"')
);
check(
  'release workflow builds both platforms',
  /run: npm run dist:mac\b/.test(releaseWorkflow) && /run: npm run dist:win\b/.test(releaseWorkflow)
);
check(
  'release workflow replaces the release installers',
  /gh release upload[\s\S]{0,120}--clobber/.test(releaseWorkflow)
);
check('release workflow pins the catalog checksums', /scripts\/sync-app-release-catalog\.js/.test(releaseWorkflow));
check(
  'release workflow commits the bumped number with the catalogs',
  /git add package\.json catalog\.json resources\/catalog\.fallback\.json/.test(releaseWorkflow)
);
// The bump also stamps package-lock.json. Leaving it unstaged makes the
// rebase onto main fail with "cannot rebase: You have unstaged changes".
check(
  'release workflow commits the bumped lockfile version',
  /git add[^\n]*package-lock\.json/.test(releaseWorkflow)
);
// A run that waited in the queue must not overwrite a newer build's assets.
check(
  'release workflow refuses to republish an older number',
  /origin\/main:package\.json/.test(releaseWorkflow)
);
// Two runs can plan the same number when one starts late, so a run whose
// number main already carries (with its tag live) must stop before uploading:
// clobbering those assets leaves the catalogs describing the other build.
check(
  'release workflow refuses to republish a number that is already live',
  /Refusing to republish update \$UPDATE_NUMBER/.test(releaseWorkflow)
);
check(
  'catalog sync writes both catalogs',
  /catalog\.json/.test(catalogSync) && /catalog\.fallback\.json/.test(catalogSync)
);
check('fallback catalog exists', fs.existsSync(path.join(ROOT, 'resources', 'catalog.fallback.json')));
check('app-managed plug-in package directory exists', fs.existsSync(path.join(ROOT, 'resources', 'plugins')));

console.log('cross-platform paths');
const { pluginDirsFor, platformInfo } = require('../src/main/paths');
const winPaths = pluginDirsFor('win32');
const macPaths = pluginDirsFor('darwin');
const expectedWinVst3 = path.win32.join(
  process.env.CommonProgramFiles || process.env['CommonProgramFiles(x86)'] || 'C:\\Program Files\\Common Files',
  'VST3'
);
check('Windows exposes only VST3', platformInfo('win32').formats.join(',') === 'VST3');
check('macOS exposes AU + VST3', platformInfo('darwin').formats.join(',') === 'AU,VST3');
check('Windows VST3 path', winPaths.VST3 === expectedWinVst3, winPaths.VST3);
check('Windows has no AU path', winPaths.AU === undefined);
check('macOS AU path intact', /Library[\\/]Audio[\\/]Plug-Ins[\\/]Components$/.test(macPaths.AU || ''), macPaths.AU);
check('macOS VST3 path intact', /Library[\\/]Audio[\\/]Plug-Ins[\\/]VST3$/.test(macPaths.VST3 || ''), macPaths.VST3);

console.log('catalog schema');
const catalog = require('../src/main/catalog');
const { compareVersions } = require('../src/main/plugins');
const raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'resources', 'catalog.fallback.json'), 'utf8'));
const normalized = catalog.normalizeCatalog(raw);
const repositoryCatalogPath = path.join(ROOT, 'catalog.json');
const repositoryRaw = fs.existsSync(repositoryCatalogPath)
  ? JSON.parse(fs.readFileSync(repositoryCatalogPath, 'utf8'))
  : null;
const repositoryNormalized = repositoryRaw ? catalog.normalizeCatalog(repositoryRaw) : null;
check('fallback catalog normalizes', normalized.plugins.length > 0);
check(
  'fallback app has three clean targets',
  Boolean(normalized.app?.downloads.macArm64?.url) &&
    Boolean(normalized.app?.downloads.macIntel?.url) &&
    Boolean(normalized.app?.downloads.win?.url) &&
    Object.keys(normalized.app?.downloads || {}).length === 3
);
check('plugin has macOS app-managed package', Boolean(normalized.plugins[0].downloads.mac?.url));
// Windows is only exposed once the MSVC build exists; until then the catalog
// must not clone the macOS archive onto Windows or ship a module shell.
const fallbackWin = normalized.plugins[0].downloads.win;
if (fallbackWin) {
  check('fallback Windows package is a compiled archive', Number(fallbackWin.size) > 1024 * 1024, String(fallbackWin.size));
} else {
  check('fallback catalog does not clone the macOS package onto Windows', raw.plugins[0].crossPlatform === false);
}
check(
  'fallback plug-in downloads keep a bundled package fallback',
  Object.values(normalized.plugins[0].downloads || {}).every((download) => download.fallbackUrl?.startsWith('app://plugins/'))
);
check('plugin has checksum + size', Boolean(normalized.plugins[0].downloads.mac?.sha256) && normalized.plugins[0].downloads.mac.size > 0);
check('plugin changelog present', normalized.plugins[0].releaseNotes.length > 0);
check('app release metadata present', Boolean(normalized.app?.latestVersion), JSON.stringify(normalized.app));
check('version comparison detects updates', compareVersions('1.3.0', '1.2.0') > 0);

console.log('app update numbering');
const { compareAppReleases, installerCandidates, isInstallerUrl } = require('../src/main/appUpdate');
check(
  'package.json declares an explicit update number',
  Number.isInteger(pkg.updateNumber) && pkg.updateNumber > 0,
  String(pkg.updateNumber)
);
check(
  'package.json version mirrors the update number (1.0.N)',
  pkg.version === `1.0.${pkg.updateNumber}`,
  `${pkg.version} / update ${pkg.updateNumber}`
);
check(
  'package-lock.json mirrors the package version',
  JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8')).version === pkg.version
);
check(
  'fallback app release carries the installed update number',
  normalized.app?.updateNumber === pkg.updateNumber,
  String(normalized.app?.updateNumber)
);
check(
  'repository app release carries the installed update number',
  repositoryNormalized?.app?.updateNumber === pkg.updateNumber,
  String(repositoryNormalized?.app?.updateNumber)
);
check(
  'catalog app release advertises the packaged version',
  normalized.app?.latestVersion === pkg.version && repositoryNormalized?.app?.latestVersion === pkg.version,
  `${normalized.app?.latestVersion} / ${repositoryNormalized?.app?.latestVersion}`
);
check('version comparison detects 1.0.2 → 1.0.3', compareVersions('1.0.3', '1.0.2') > 0);
check(
  'app update comparison detects 1.0.2 → 1.0.3',
  compareAppReleases({ latestVersion: '1.0.3', updateNumber: 3 }, { latestVersion: '1.0.2', updateNumber: 2 }) > 0
);
check(
  'app update comparison treats a newer update number alone as an update',
  compareAppReleases({ latestVersion: '1.0.3', updateNumber: 4 }, { latestVersion: '1.0.3', updateNumber: 3 }) > 0
);
check(
  'app update comparison reports no update at 1.0.3',
  compareAppReleases({ latestVersion: '1.0.3', updateNumber: 3 }, { latestVersion: '1.0.3', updateNumber: 3 }) === 0
);

console.log('repository catalog');
const releaseRoot = 'https://github.com/KYROllll/kyrolll-MANAGER/releases/latest/download/';
const plugin = repositoryNormalized?.plugins?.[0];
check('catalog.json exists at repo root', Boolean(repositoryNormalized));
const appDownloads = repositoryNormalized?.app?.downloads || {};
check('catalog app has Apple Silicon download', Boolean(appDownloads.macArm64?.url));
check('catalog app has Intel download', Boolean(appDownloads.macIntel?.url));
check('catalog app has Windows download', Boolean(appDownloads.win?.url));
check('catalog app has exactly three downloads', Object.keys(appDownloads).length === 3, Object.keys(appDownloads).join(','));
check(
  'app downloads target repository release assets',
  Object.values(appDownloads).every((download) => download.url.startsWith(releaseRoot))
);
check(
  'app downloads are installer files, not ZIPs',
  Object.values(appDownloads).every((download) => !/\.zip$/i.test(download.url))
);
check(
  'app download resolver selects Apple Silicon',
  /arm64/i.test(catalog.appDownloadFor(appDownloads, 'darwin', 'arm64')?.url || '')
);
check(
  'app download resolver selects Intel',
  /x64/i.test(catalog.appDownloadFor(appDownloads, 'darwin', 'x64')?.url || '')
);
check(
  'app installer candidates follow the host platform',
  installerCandidates(appDownloads, 'darwin', 'arm64')[0] === appDownloads.macArm64?.url &&
    installerCandidates(appDownloads, 'darwin', 'x64')[0] === appDownloads.macIntel?.url &&
    installerCandidates(appDownloads, 'win32', 'x64')[0] === appDownloads.win?.url
);
check(
  'release pages are never treated as installers',
  !isInstallerUrl(repositoryNormalized?.app?.downloadPage) &&
    Object.values(appDownloads).every((download) => isInstallerUrl(download.url)) &&
    !isInstallerUrl('https://github.com/KYROllll/kyrolll-MANAGER/releases/latest')
);
check('kyrolll SOUL is in repository catalog', plugin?.id === 'kyrolll-soul');
const repositoryWin = plugin?.downloads.win;
check(
  'SOUL Windows download, when present, is a compiled package',
  !repositoryWin || Number(repositoryWin.size) > 1024 * 1024,
  String(repositoryWin?.size)
);
const windowsWorkflowPath = path.join(ROOT, '.github', 'workflows', 'build-windows-vst3.yml');
const windowsWorkflow = fs.existsSync(windowsWorkflowPath) ? fs.readFileSync(windowsWorkflowPath, 'utf8') : '';
check('Windows VST3 workflow exists', Boolean(windowsWorkflow));
check('Windows VST3 workflow runs on windows-latest', /runs-on:\s*windows-latest/.test(windowsWorkflow));
check('Windows VST3 workflow builds the VST3 payload', /build-plugin-payload\.js/.test(windowsWorkflow));
check('Windows VST3 workflow uploads the archive artifact', /actions\/upload-artifact/.test(windowsWorkflow));
const repositoryPackageRoot =
  'https://raw.githubusercontent.com/KYROllll/kyrolll-MANAGER/main/resources/plugins/';
check(
  'SOUL primary downloads are versioned repository packages',
  Object.values(plugin?.downloads || {}).every(
    (download) =>
      download.url.startsWith(repositoryPackageRoot) &&
      path.basename(download.url).includes(plugin.version)
  )
);
check(
  'SOUL downloads keep an app-managed fallback',
  Object.values(plugin?.downloads || {}).every((download) => download.fallbackUrl?.startsWith('app://plugins/'))
);
check(
  'SOUL primary and fallback packages share a filename',
  Object.values(plugin?.downloads || {}).every(
    (download) => path.basename(download.url) === path.basename(download.fallbackUrl || '')
  )
);
check(
  'SOUL checksum and size fields are explicit',
  Object.values(plugin?.downloads || {}).every((download) => 'sha256' in download && 'size' in download)
);

const appManagedDownloads = Object.values(plugin?.downloads || {}).filter((download) =>
  download.fallbackUrl?.startsWith('app://plugins/')
);
const appManagedFiles = appManagedDownloads.map((download) =>
  path.join(ROOT, 'resources', 'plugins', download.fallbackUrl.replace('app://plugins/', ''))
);
check('SOUL app-managed packages are bundled', appManagedFiles.length > 0 && appManagedFiles.every((file) => fs.existsSync(file)));
check(
  'SOUL app-managed package sizes match the catalog',
  appManagedDownloads.every((download, index) => fs.statSync(appManagedFiles[index]).size === download.size)
);
check(
  'SOUL app-managed package checksums match the catalog',
  appManagedDownloads.every((download, index) =>
    crypto.createHash('sha256').update(fs.readFileSync(appManagedFiles[index])).digest('hex') === download.sha256
  )
);

console.log('kyrolll MELTDOWN release');
const meltdownRaw = raw.plugins.find((entry) => entry.id === 'kyrolll-meltdown');
const meltdownRepo = repositoryRaw?.plugins?.find((entry) => entry.id === 'kyrolll-meltdown');
check('MELTDOWN is present in both catalogs', Boolean(meltdownRaw && meltdownRepo));
check(
  'MELTDOWN stays locked until 2026-12-25T00:00:00',
  meltdownRaw?.locked === true &&
    meltdownRepo?.locked === true &&
    meltdownRaw?.unlockAt === '2026-12-25T00:00:00' &&
    meltdownRepo?.unlockAt === '2026-12-25T00:00:00'
);
check(
  'MELTDOWN timezone matches kyrolll.store',
  meltdownRaw?.timezone === 'Asia/Jerusalem' && meltdownRepo?.timezone === 'Asia/Jerusalem',
  `${meltdownRaw?.timezone} / ${meltdownRepo?.timezone}`
);
const meltdownImage = meltdownRaw?.image || '';
const meltdownImagePath = path.resolve(ROOT, 'src', 'renderer', meltdownImage);
check(
  'MELTDOWN uses the real bundled JPEG artwork',
  /kyrolll-meltdown-plugin\.jpg$/.test(meltdownImage) &&
    fs.existsSync(meltdownImagePath) &&
    fs.statSync(meltdownImagePath).size > 0,
  meltdownImagePath
);
check(
  'MELTDOWN storefront features are present',
  Array.isArray(meltdownRaw?.features) && meltdownRaw.features.length === 3
);
const meltdownDownload = meltdownRepo?.downloads?.mac;
const meltdownArchive = path.join(
  ROOT,
  'resources',
  'plugins',
  path.basename(meltdownDownload?.fallbackUrl || '')
);
check(
  'MELTDOWN app-managed package is bundled and non-empty',
  Boolean(meltdownDownload?.fallbackUrl) &&
    fs.existsSync(meltdownArchive) &&
    fs.statSync(meltdownArchive).size > 0,
  meltdownArchive
);
check(
  'MELTDOWN package size and checksum match the catalog',
  Boolean(meltdownDownload?.size) &&
    Boolean(meltdownDownload?.sha256) &&
    fs.existsSync(meltdownArchive) &&
    fs.statSync(meltdownArchive).size === meltdownDownload.size &&
    crypto.createHash('sha256').update(fs.readFileSync(meltdownArchive)).digest('hex') ===
      meltdownDownload.sha256
);

if (failures.length) {
  console.error(`\n${failures.length} build configuration check(s) failed.`);
  process.exitCode = 1;
} else {
  console.log('\nBUILD CONFIG OK');
}
