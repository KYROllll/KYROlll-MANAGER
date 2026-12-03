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
check('productName is KYROlll MANAGER', build.productName === 'KYROlll MANAGER');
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
const launcherScriptPath = path.join(ROOT, 'scripts', 'build-dmg-launcher.js');
const launcherBundlePath = path.join(ROOT, 'build', 'Open KYROlll MANAGER.app');
const launcherContents = path.join(launcherBundlePath, 'Contents');
const launcherExecutablePath = path.join(launcherContents, 'MacOS', 'Open KYROlll MANAGER');
const launcherIconPath = path.join(launcherContents, 'Resources', 'AppIcon.icns');
check(
  'DMG contents place app and Applications link',
  Array.isArray(build.dmg?.contents) &&
    build.dmg.contents.some((item) => item.type === 'file') &&
    build.dmg.contents.some((item) => item.type === 'link' && item.path === '/Applications')
);
check(
  'DMG contents include the launch button app',
  (build.dmg?.contents || []).some(
    (item) => item.type === 'file' && path.basename(item.path || '') === path.basename(launcherBundlePath)
  ),
  (build.dmg?.contents || []).map((item) => item.path).filter(Boolean).join(', ')
);
// A `.command` script is a white Terminal document in Finder, and ditto drops
// the resource-fork icon it would need, so the launch trigger must be a bundle.
check(
  'DMG ships no .command helper',
  !(build.dmg?.contents || []).some((item) => /\.command$/i.test(item.path || '')) &&
    !fs.readdirSync(path.join(ROOT, 'build')).some((name) => name.endsWith('.command'))
);

// The bundle is generated from tracked sources, so rebuild it here: the checks
// below then inspect exactly what the next macOS build will pack.
check('DMG launch button generator exists', fs.existsSync(launcherScriptPath), 'scripts/build-dmg-launcher.js');
if (fs.existsSync(launcherScriptPath)) {
  try {
    execFileSync(process.execPath, [launcherScriptPath], { cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'] });
  } catch (error) {
    check('DMG launch button generator runs', false, String(error.stderr || error.message).trim().split('\n')[0]);
  }
}
check('DMG launch button bundle exists', fs.existsSync(launcherBundlePath), 'build/Open KYROlll MANAGER.app');
const launcherPlist = fs.existsSync(path.join(launcherContents, 'Info.plist'))
  ? fs.readFileSync(path.join(launcherContents, 'Info.plist'), 'utf8')
  : '';
check('DMG launch button carries an Info.plist', Boolean(launcherPlist));
check(
  'DMG launch button declares an application bundle',
  /<key>CFBundlePackageType<\/key>\s*<string>APPL<\/string>/.test(launcherPlist)
);
check(
  'DMG launch button runs its own executable',
  /<key>CFBundleExecutable<\/key>\s*<string>Open KYROlll MANAGER<\/string>/.test(launcherPlist)
);
check(
  'DMG launch button uses AppIcon.icns from its Resources',
  /<key>CFBundleIconFile<\/key>\s*<string>AppIcon\.icns<\/string>/.test(launcherPlist) &&
    fs.existsSync(launcherIconPath)
);
// Finder draws the bundle icon from Resources; that is what removes the last
// white document icon from the installer window.
const launcherIcon = fs.existsSync(launcherIconPath) ? fs.readFileSync(launcherIconPath) : null;
const helperIconSource = path.join(ROOT, 'build', 'dmg-helper-icon.icns');
check(
  'DMG launch button icon is the branded .icns',
  Boolean(launcherIcon) &&
    launcherIcon.subarray(0, 4).toString('ascii') === 'icns' &&
    fs.existsSync(helperIconSource) &&
    launcherIcon.equals(fs.readFileSync(helperIconSource)),
  launcherIcon && `${launcherIcon.length} bytes`
);
// A launcher, not a window: no Dock tile, it clears quarantine and opens the app.
check(
  'DMG launch button stays out of the Dock',
  /<key>LSUIElement<\/key>\s*<true\/>/.test(launcherPlist)
);
// macOS refuses to launch a downloaded bundle whose main executable is a text
// script ("The application … can't be opened."): there is nothing Gatekeeper
// can validate. The launch button must therefore ship a real, signable binary.
const launcherBinary = fs.existsSync(launcherExecutablePath) ? fs.readFileSync(launcherExecutablePath) : null;
const machoMagics = new Set([0xcafebabe, 0xbebafeca, 0xcffaedfe, 0xfeedfacf, 0xfeedface, 0xcefaedfe]);
const launcherMagic = launcherBinary && launcherBinary.length >= 4 ? launcherBinary.readUInt32BE(0) : 0;
const launcherIsMachO = machoMagics.has(launcherMagic);
check('DMG launch button executable exists', Boolean(launcherBinary) && launcherBinary.length > 0);
if (process.platform === 'darwin') {
  check(
    'DMG launch button ships a compiled Mach-O executable',
    launcherIsMachO,
    `magic 0x${launcherMagic.toString(16)} — script bundles are blocked by Gatekeeper`
  );
}
if (launcherIsMachO && launcherBinary) {
  const launcherText = launcherBinary.toString('latin1');
  // One click must be all it takes: the tile hands the bundled script to
  // Terminal so the user watches it clear quarantine and open the app.
  check(
    'DMG launch button opens the bundled Terminal flow',
    launcherText.includes('Terminal') && launcherText.includes('unblock.command')
  );
  check('DMG launch button clears the app quarantine flag', launcherText.includes('com.apple.quarantine') && launcherText.includes('/usr/bin/xattr'));
  check(
    'DMG launch button opens the installed app',
    launcherText.includes('/usr/bin/open') && launcherText.includes('/Applications/KYROlll MANAGER.app')
  );
  if (process.platform === 'darwin') {
    // Both DMGs are built from one bundle, so the binary has to run on Apple
    // Silicon and Intel alike.
    let archs = '';
    try {
      archs = execFileSync('lipo', ['-archs', launcherExecutablePath], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      archs = '';
    }
    check('DMG launch button binary is universal (arm64 + x86_64)', /\barm64\b/.test(archs) && /\bx86_64\b/.test(archs), archs || 'lipo unavailable');
    // An unsigned or broken bundle shows the same unhelpful Finder alert, so
    // the build asserts the signature instead of shipping it blind.
    let signature = '';
    try {
      signature = execFileSync('/bin/sh', ['-c', 'codesign -dvvv "$1" 2>&1', 'codesign', launcherBundlePath], { encoding: 'utf8' });
    } catch {
      signature = '';
    }
    check('DMG launch button bundle is ad-hoc signed', /Signature=adhoc/.test(signature));
    let verified = false;
    let verifyDetail = '';
    try {
      execFileSync('codesign', ['--verify', '--strict', launcherBundlePath], { stdio: ['ignore', 'pipe', 'pipe'] });
      verified = true;
    } catch (error) {
      verifyDetail = String(error.stderr || error.message).trim().split('\n')[0];
    }
    check('DMG launch button bundle passes signature verification', verified, verifyDetail);
  }
} else if (launcherBinary) {
  const launcherFallback = launcherBinary.toString('utf8');
  check('DMG launch button fallback uses LF line endings', !launcherFallback.includes('\r\n'));
  check('DMG launch button fallback is a bash script', launcherFallback.startsWith('#!/bin/bash'));
  check('DMG launch button fallback runs the bundled Terminal flow', launcherFallback.includes('unblock.command'));
}

// The Terminal half of the launch button: readable on purpose, so assert the
// steps the installer promises are actually in the shipped script.
const unblockPath = path.join(launcherContents, 'Resources', 'unblock.command');
const unblock = fs.existsSync(unblockPath) ? fs.readFileSync(unblockPath, 'utf8') : '';
const unblockBytes = fs.existsSync(unblockPath) ? fs.readFileSync(unblockPath) : null;
check('DMG launch button ships its Terminal flow', Boolean(unblock), 'Contents/Resources/unblock.command');
check('DMG launch button Terminal flow is a bash script', unblock.startsWith('#!/bin/bash'));
// A CR would end up inside the interpreter line, and Terminal refuses to run a
// script that is not executable.
check('DMG launch button Terminal flow uses LF line endings', Boolean(unblock) && !unblock.includes('\r'));
check(
  'DMG launch button Terminal flow copies the app when it is not installed yet',
  unblock.includes('/usr/bin/ditto "$SOURCE" "$APP"') && unblock.includes('KYROlll MANAGER.app')
);
check(
  'DMG launch button Terminal flow clears the app quarantine flag',
  unblock.includes('xattr -dr com.apple.quarantine /Applications/KYROlll*') &&
    unblock.includes('/usr/bin/xattr -dr com.apple.quarantine "$APP"')
);
check('DMG launch button Terminal flow opens the app', unblock.includes('/usr/bin/open "$APP"'));
// Running the app is the whole point, so a failed copy must not leave the user
// stuck with a window that never opens anything.
check(
  'DMG launch button Terminal flow guides an install failure instead of failing silently',
  unblock.includes('not in /Applications yet') && unblock.includes('/usr/bin/open /Applications')
);
if (process.platform !== 'win32' && unblockBytes) {
  const mode = fs.statSync(unblockPath).mode;
  check('DMG launch button Terminal flow is executable', (mode & 0o111) !== 0, `mode ${(mode & 0o777).toString(8)}`);
}
// Windows has no Unix permissions in the working tree, so assert the mode the
// generator writes instead of the checked-out one.
const launcherGenerator = fs.existsSync(launcherScriptPath) ? fs.readFileSync(launcherScriptPath, 'utf8') : '';
check('DMG launch button generator marks the executable as runnable', /0o755/.test(launcherGenerator));
check(
  'DMG launch button generator writes the Terminal flow as 0755',
  /UNBLOCK_NAME\),\s*UNBLOCK,\s*0o755/.test(launcherGenerator)
);
// The launcher is compiled universal and ad-hoc signed on the build host.
check(
  'DMG launch button generator compiles a universal binary',
  /'-arch',\s*\n?\s*'arm64'/.test(launcherGenerator) && /'-arch',\s*\n?\s*'x86_64'/.test(launcherGenerator)
);
check(
  'DMG launch button generator signs and verifies the bundle',
  /codesign/.test(launcherGenerator) && /--verify/.test(launcherGenerator) && /--sign/.test(launcherGenerator)
);
check(
  'DMG launch button generator clears stale attributes before signing',
  /xattr',\s*\['-cr'/.test(launcherGenerator)
);
if (process.platform !== 'win32' && fs.existsSync(launcherExecutablePath)) {
  const mode = fs.statSync(launcherExecutablePath).mode;
  check('DMG launch button executable is executable', (mode & 0o111) !== 0, `mode ${(mode & 0o777).toString(8)}`);
}

console.log('DMG design');
const dmgWindow = build.dmg?.window || {};
const dmgContents = build.dmg?.contents || [];
const appSlot = dmgContents.find((item) => item.type === 'file') || {};
const applicationsSlot = dmgContents.find((item) => item.type === 'link') || {};
const helperSlot = dmgContents.find((item) => item.type === 'file' && item.path && item.path !== appSlot.path) || {};
// 660x540 keeps every element (brand, icon row, launch button, caption,
// version footer) inside one unscrolled Finder window, with 96 pt icons so the
// labels never reach the artwork beneath them. The extra height covers Finder's
// ~28 pt title bar, which is why the 480 pt window used to clip the footer.
check('DMG window is 660x500', dmgWindow.width === 660 && dmgWindow.height === 500);
check('DMG icon size is 96', build.dmg?.iconSize === 96);
check('DMG app icon sits at (180, 155)', appSlot.x === 180 && appSlot.y === 155);
check('DMG Applications link sits at (480, 155)', applicationsSlot.x === 480 && applicationsSlot.y === 155);
// The launch button sits below the icon row, clear of the app labels and well
// above the caption.
check('DMG launch button sits at (330, 285)', helperSlot.x === 330 && helperSlot.y === 285, `${helperSlot.x}, ${helperSlot.y}`);
// The helper is the unblock trigger, so it has to look like one: a branded
// .icns attached to the script at build time rather than a generic document.
const helperIconPath = path.join(ROOT, 'build', 'dmg-helper-icon.icns');
const helperIconPngPath = path.join(ROOT, 'build', 'dmg-helper-icon.png');
const helperIcon = fs.existsSync(helperIconPath) ? fs.readFileSync(helperIconPath) : null;
const helperIconPng = fs.existsSync(helperIconPngPath) ? readPng(helperIconPngPath) : null;
check('DMG helper icon exists', Boolean(helperIcon), 'build/dmg-helper-icon.icns');
check(
  'DMG helper icon is a real .icns bundle',
  Boolean(helperIcon) && helperIcon.subarray(0, 4).toString('ascii') === 'icns' && helperIcon.length > 10 * 1024,
  helperIcon && `${helperIcon.length} bytes`
);
check(
  'DMG helper icon carries every Retina size',
  Boolean(helperIcon) &&
    ['ic04', 'ic05', 'ic07', 'ic08', 'ic09', 'ic10', 'ic11', 'ic12', 'ic13', 'ic14'].every((type) =>
      helperIcon.includes(Buffer.from(type, 'ascii'))
    )
);
check(
  'DMG helper icon preview is 1024x1024',
  Boolean(helperIconPng) && helperIconPng.width === 1024 && helperIconPng.height === 1024,
  helperIconPng && `${helperIconPng.width}x${helperIconPng.height}`
);
const helperIconScript = fs.existsSync(path.join(ROOT, 'scripts', 'build-dmg-helper-icon.py'))
  ? fs.readFileSync(path.join(ROOT, 'scripts', 'build-dmg-helper-icon.py'), 'utf8')
  : '';
check(
  'DMG helper icon generator writes the tracked assets',
  helperIconScript.includes('dmg-helper-icon.png') && helperIconScript.includes('dmg-helper-icon.icns')
);
check(
  'DMG launch button embeds the tracked helper icon',
  launcherGenerator.includes('AppIcon.icns') && launcherGenerator.includes("path.join(ROOT, 'build', 'dmg-helper-icon.icns')")
);
check(
  'macOS build assembles the launch button before packaging',
  /^npm run dmg:launcher && electron-builder/.test(pkg.scripts?.['dist:mac'] || '')
);
check(
  'launch button assembly runs in both architecture builds',
  /^npm run dmg:launcher &&/.test(pkg.scripts?.['dist:mac:arm64'] || '') &&
    /^npm run dmg:launcher &&/.test(pkg.scripts?.['dist:mac:intel'] || '')
);
check(
  'helper icon generator is runnable from npm',
  (pkg.scripts?.['icon:helper'] || '').includes('build-dmg-helper-icon.py')
);

const backgroundPath = build.dmg?.background ? path.join(ROOT, build.dmg.background) : null;
const retinaPath = backgroundPath ? backgroundPath.replace(/\.png$/i, '@2x.png') : null;
const background = backgroundPath && fs.existsSync(backgroundPath) ? readPng(backgroundPath) : null;
const retina = retinaPath && fs.existsSync(retinaPath) ? readPng(retinaPath) : null;

check('DMG background is 660x500', Boolean(background) && background.width === 660 && background.height === 500, background && `${background.width}x${background.height}`);
check('DMG Retina background exists at 1320x1000', Boolean(retina) && retina.width === 1320 && retina.height === 1000, retina && `${retina.width}x${retina.height}`);

if (background) {
  const corners = [
    ['top-left', 2, 2],
    ['top-right', background.width - 3, 2],
    ['bottom-left', 2, background.height - 3],
    ['bottom-right', background.width - 3, background.height - 3],
    // Between the icon row and the helper slot: black in the current layout.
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

  // The lockup is the authentic wordmark plus the tracked-out MANAGER, the same
  // mark the app draws in its own header.
  check('DMG logo draws the KYROlll wordmark', countPixels(150, 350, 38, 72, 400) > 200);
  check(
    'DMG logo spells out MANAGER beside the wordmark',
    countPixels(360, 500, 38, 72, 400) > 120,
    `${countPixels(360, 500, 38, 72, 400)} lit pixel(s)`
  );
  // The brand wordmark stands on its own: a hairline rule under it reads as an
  // unwanted gray line on the black plate. The band stops above the arrow.
  check(
    'DMG has no divider rule under the wordmark',
    countPixels(60, 600, 88, 140, 8) === 0,
    `${countPixels(60, 600, 88, 140, 8)} lit pixel(s)`
  );
  // The launch button slot is Finder's to fill (icon plus label), so the plate
  // must stay black around it and the caption/arrow must stop at its left edge.
  check('DMG launch button slot is clear', countPixels(284, 400, 230, 356, 8) === 0);
  check(
    'DMG caption clears the launch button label',
    countPixels(60, 600, 338, 362, 8) === 0,
    `${countPixels(60, 600, 338, 362, 8)} lit pixel(s)`
  );
  check('DMG white dotted arrow spans the icon gap', countPixels(248, 412, 143, 167, 600) > 60);
  // The explanation now sits left of the launch button, its ragged edge facing
  // the pointer arrow that ends at the button's tile.
  check('DMG caption sits left of the launch button', countPixels(30, 234, 255, 314, 90) > 120);
  check('DMG caption names the launch button', countPixels(30, 234, 257, 276, 90) > 60);
  check(
    'DMG caption explains the unblock step',
    countPixels(30, 234, 291, 312, 90) > 60,
    `${countPixels(30, 234, 291, 312, 90)} lit pixel(s)`
  );
  // The caption is fully inside the window: nothing is clipped at the edge.
  check('DMG caption fits inside the window', countPixels(0, 28, 255, 314, 8) === 0);
  // A small solid arrow runs from the caption into the launch tile, so the
  // button is unmistakably the thing the text is talking about.
  check(
    'DMG pointer arrow runs from the caption to the launch button',
    countPixels(236, 282, 276, 294, 700) > 120,
    `${countPixels(236, 282, 276, 294, 700)} lit pixel(s)`
  );
  check(
    'DMG pointer arrow tip reaches the launch button',
    countPixels(262, 282, 278, 292, 700) > 40,
    `${countPixels(262, 282, 278, 292, 700)} lit pixel(s)`
  );
  // The Terminal one-liner is gone from the plate: the launch button does that
  // work, so the band between the caption and the version line stays black.
  check(
    'DMG plate has no Terminal command box',
    countPixels(60, 600, 406, 472, 8) === 0,
    `${countPixels(60, 600, 406, 472, 8)} lit pixel(s)`
  );
  check('DMG release line is drawn at the bottom', countPixels(200, 460, 476, 494, 90) > 40);
  check('DMG release line is pure white on black', countPixels(200, 460, 476, 494, 750) > 20);
  // The footer sits inside the content area rather than under the window edge,
  // so Finder never clips it and the DMG never needs scrolling.
  check(
    'DMG release line clears the window bottom',
    countPixels(0, 659, 495, 499, 8) === 0,
    `${countPixels(0, 659, 495, 499, 8)} lit pixel(s)`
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
check('DMG artwork uses the bundled KYROlll wordmark', /kyrolll-wordmark\.(svg|png)/.test(dmgArtwork));
// The installer art is customer-facing branding, so the internal update
// generation stays out of it: the footer carries the version only.
check(
  'DMG artwork keeps the update generation out of the footer',
  !/updateNumber|UPDATE_NUMBER|padStart\(4|\.serial|\.generation\b/.test(dmgArtwork)
);
check('DMG artwork takes the release version from package.json', /pkg\.version/.test(dmgArtwork));
check('DMG artwork draws no divider rule', !/\.rule\b/.test(dmgArtwork));
check('DMG artwork names the launch button app', dmgArtwork.includes('Open KYROlll MANAGER.app'));
// The installer header is the same lockup as the app header: wordmark plus
// tracked-out MANAGER, white on black.
check(
  'DMG artwork draws the KYROlll MANAGER lockup',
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
  'app header draws the same KYROlll MANAGER lockup',
  /font-weight:\s*700/.test(headerLockup) &&
    /letter-spacing:\s*0\.34em/.test(headerLockup) &&
    /color:\s*var\(--muted\)/.test(headerLockup) &&
    /brand-suffix">MANAGER</.test(fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8'))
);
// The launch button clears quarantine itself, so the plate carries no command
// to copy: no xattr line, no "paste the command" wording, no code pill.
check(
  'DMG artwork carries no Terminal command to copy',
  !/xattr/.test(dmgArtwork) && !/paste the command/i.test(dmgArtwork) && !/\.command\s*\{/.test(dmgArtwork)
);
check('DMG artwork caption points at the launch button', /to launch KYROlll MANAGER/.test(dmgArtwork));
check(
  'DMG artwork caption explains the unblock step',
  /Clears the first-launch block/.test(dmgArtwork)
);
// The explanation is only useful if it points at the launch button: a short
// arrow from the caption into the tile does that.
check(
  'DMG artwork draws a pointer arrow from the caption to the launch button',
  /class="pointer"/.test(dmgArtwork) && /\.pointer-head/.test(dmgArtwork) && /border-left/.test(dmgArtwork)
);
check('docs/INSTALL.md documents the launch button app', installDoc.includes('Open KYROlll MANAGER.app'));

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
// A release commit pushed by the workflow must never start another build.
check('release workflow ignores its own release commit', /\[skip ci\]/.test(releaseWorkflow) && /github-actions\[bot\]/.test(releaseWorkflow));
// Two pushes must not build and publish the same update number in parallel.
check('release workflow serialises releases', /concurrency:[\s\S]{0,80}group:\s*app-release-main/.test(releaseWorkflow));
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
const releaseRoot = 'https://github.com/KYROllll/KYROlll-MANAGER/releases/latest/download/';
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
    !isInstallerUrl('https://github.com/KYROllll/KYROlll-MANAGER/releases/latest')
);
check('KYROlll SOUL is in repository catalog', plugin?.id === 'kyrolll-soul');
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
  'https://raw.githubusercontent.com/KYROllll/KYROlll-MANAGER/main/resources/plugins/';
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

if (failures.length) {
  console.error(`\n${failures.length} build configuration check(s) failed.`);
  process.exitCode = 1;
} else {
  console.log('\nBUILD CONFIG OK');
}
