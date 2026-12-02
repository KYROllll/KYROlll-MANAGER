#!/usr/bin/env node
'use strict';

/**
 * Assemble the DMG launch-button app: build/Open KYROlll MANAGER.app
 *
 * The installer ships a second, deliberately tiny app next to KYROlll MANAGER.
 * Clicking it clears Apple's quarantine flag from the installed app and opens
 * it — the one step Gatekeeper would otherwise block on first launch.
 *
 * It is a real `.app` bundle rather than a `.command` script because Finder
 * draws bare shell scripts as a generic white Terminal document, and the icon
 * can't be attached reliably: dmg-builder copies the image contents with
 * `ditto`, which drops the resource-fork icon a `.command` needs. A bundle
 * carries its artwork in Contents/Resources, so it always renders as the dark
 * KYROlll launch tile in the installer window.
 *
 * Layout written here:
 *
 *   Open KYROlll MANAGER.app/
 *     Contents/Info.plist
 *     Contents/PkgInfo
 *     Contents/MacOS/Open KYROlll MANAGER   (bash, executable)
 *     Contents/Resources/AppIcon.icns       (build/dmg-helper-icon.icns)
 *
 * The bundle is generated on every macOS build (`npm run dmg:launcher`) and is
 * git-ignored: the icon it embeds is a tracked asset, so there is exactly one
 * copy of the artwork in the repository.
 *
 * Usage: npm run dmg:launcher
 */

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const BUNDLE = path.join(ROOT, 'build', 'Open KYROlll MANAGER.app');
const ICON = path.join(ROOT, 'build', 'dmg-helper-icon.icns');
const EXECUTABLE_NAME = 'Open KYROlll MANAGER';
const BUNDLE_ID = 'com.kyrolll.launcher';

const pkg = require(path.join(ROOT, 'package.json'));
const VERSION = pkg.version;
const BUILD_NUMBER = String(pkg.updateNumber || 1);

const EXECUTABLE = `#!/bin/bash
#
# KYROlll MANAGER — first-launch launcher.
#
# Click this once after dragging KYROlll MANAGER onto the Applications folder in
# the installer window. It clears Apple's quarantine flag from the installed app
# and opens it. Nothing else changes: Gatekeeper stays enabled for the rest of
# the system.

set -u

APP="/Applications/KYROlll MANAGER.app"

if [ ! -d "$APP" ]; then
  /usr/bin/osascript -e 'display alert "KYROlll MANAGER is not in Applications yet" message "Drag KYROlll MANAGER.app onto the Applications folder in the installer window, then click Open KYROlll MANAGER again." as critical'
  open /Applications
  exit 1
fi

xattr -dr com.apple.quarantine /Applications/KYROlll* 2>/dev/null
open "$APP"
`;

function escapeXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const INFO_PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>en</string>
  <key>CFBundleDisplayName</key>
  <string>Open KYROlll MANAGER</string>
  <key>CFBundleExecutable</key>
  <string>${escapeXml(EXECUTABLE_NAME)}</string>
  <key>CFBundleIconFile</key>
  <string>AppIcon.icns</string>
  <key>CFBundleIdentifier</key>
  <string>${BUNDLE_ID}</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>Open KYROlll MANAGER</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>${escapeXml(VERSION)}</string>
  <key>CFBundleVersion</key>
  <string>${escapeXml(BUILD_NUMBER)}</string>
  <key>LSMinimumSystemVersion</key>
  <string>11.0</string>
  <!-- A launcher, not a window: no Dock tile and no menu bar, it just opens the
       installed app and quits. -->
  <key>LSUIElement</key>
  <true/>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`;

function write(file, contents, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents, { mode });
  if (mode) fs.chmodSync(file, mode);
}

function sign() {
  if (process.platform !== 'darwin') return;
  try {
    execFileSync('codesign', ['--force', '--sign', '-', '--identifier', BUNDLE_ID, BUNDLE], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    console.log('dmg launcher: ad-hoc signed');
  } catch {
    // An unsigned bundle still launches; Gatekeeper's wording is just harsher.
    console.warn('dmg launcher: ad-hoc signing skipped (codesign unavailable)');
  }
}

function main() {
  if (!fs.existsSync(ICON)) {
    throw new Error(`missing ${path.relative(ROOT, ICON)} — run npm run icon:helper`);
  }
  const icon = fs.readFileSync(ICON);
  if (icon.subarray(0, 4).toString('ascii') !== 'icns') {
    throw new Error(`${path.relative(ROOT, ICON)} is not an .icns file`);
  }

  // Rebuild from scratch so a stale bundle can never ship a changed script or
  // an old version string.
  fs.rmSync(BUNDLE, { recursive: true, force: true });

  write(path.join(BUNDLE, 'Contents', 'Info.plist'), INFO_PLIST);
  write(path.join(BUNDLE, 'Contents', 'PkgInfo'), 'APPL????');
  write(path.join(BUNDLE, 'Contents', 'Resources', 'AppIcon.icns'), icon);
  write(path.join(BUNDLE, 'Contents', 'MacOS', EXECUTABLE_NAME), EXECUTABLE, 0o755);

  sign();
  console.log(`wrote ${path.relative(ROOT, BUNDLE)} (v${VERSION})`);
}

try {
  main();
} catch (error) {
  console.error(`dmg launcher: ${error.message}`);
  process.exitCode = 1;
}
