#!/usr/bin/env node
'use strict';

/**
 * Assemble the DMG launch trigger: build/Open KYROlll MANAGER.command
 *
 * The installer ships one extra file next to KYROlll MANAGER. Double-clicking
 * it opens a Terminal window that installs the app if it is not in
 * /Applications yet, clears Apple's quarantine flag from it, and launches it —
 * the one step Gatekeeper would otherwise block on first launch.
 *
 * It is a plain `.command` script, not a `.app` bundle. Finder hands the file
 * straight to Terminal, so macOS never assesses a bundle signature: an
 * unnotarized launch bundle is exactly what macOS refuses to open with
 * `"Open KYROlll MANAGER" Not Opened`. A shell script has no signature to fail.
 *
 * The generator writes it with mode 0755 and LF line endings, because Terminal
 * will not run a script it cannot execute, and a CR would end up inside the
 * shebang line.
 *
 * The file is generated on every macOS build (`npm run dmg:launcher`) and is
 * git-ignored; the old launch bundle is deleted here so a stale copy can never
 * be packed into a DMG.
 *
 * Usage: npm run dmg:launcher
 */

const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const BUILD = path.join(ROOT, 'build');
const COMMAND_NAME = 'Open KYROlll MANAGER.command';
const COMMAND_PATH = path.join(BUILD, COMMAND_NAME);
const LEGACY_BUNDLE = path.join(BUILD, 'Open KYROlll MANAGER.app');
const APP_NAME = 'KYROlll MANAGER.app';
const APP_PATH = `/Applications/${APP_NAME}`;

// The whole user-visible installer flow, readable on purpose so nothing hidden
// happens on the customer's Mac. It sits at the root of the mounted installer
// volume, so the app it installs is the folder next to it.
const COMMAND = `#!/bin/bash
#
# KYROlll MANAGER — install and launch.
#
# Double-click this file in the installer window. It installs KYROlll MANAGER
# into /Applications if it is not there yet, clears Apple's quarantine flag from
# it, and opens it. Nothing else on the system changes and Gatekeeper stays
# enabled.

set -u

APP="${APP_PATH}"
NAME="${APP_NAME}"
HERE="$(cd "$(dirname "$0")" && pwd)"
SOURCE="$HERE/$NAME"

echo "KYROlll MANAGER"
echo "Installing and launching — this takes a few seconds."
echo

# 1. Install. ditto keeps the bundle exactly as it was built; cp -R is the
#    fallback on a file system that refuses a copy.
if [ ! -d "$APP" ]; then
  if [ -d "$SOURCE" ]; then
    echo "Copying $NAME into /Applications ..."
    /usr/bin/ditto "$SOURCE" "$APP" 2>/dev/null || /bin/cp -R "$SOURCE" "$APP" 2>/dev/null || true
  fi
fi

if [ ! -d "$APP" ]; then
  echo "Could not copy $NAME into /Applications."
  echo "Drag $NAME onto the Applications folder in the installer window,"
  echo "then double-click this command again."
  /usr/bin/osascript -e 'display alert "KYROlll MANAGER is not in Applications yet" message "Drag KYROlll MANAGER.app onto the Applications folder in the installer window, then double-click Open KYROlll MANAGER.command again." as critical' >/dev/null 2>&1 || true
  /usr/bin/open /Applications
  exit 1
fi

# 2. Clear the quarantine flag so macOS does not block the app on first launch.
echo "Clearing the quarantine flag ..."
/usr/bin/xattr -dr com.apple.quarantine /Applications/KYROlll* 2>/dev/null || true
/usr/bin/xattr -dr com.apple.quarantine "$APP" 2>/dev/null || true

# 3. Launch straight into the app.
echo "Opening KYROlll MANAGER ..."
if /usr/bin/open "$APP"; then
  echo
  echo "Done — KYROlll MANAGER is opening. You can close this window."
else
  echo
  echo "Could not open KYROlll MANAGER."
  echo "Open it once from /Applications with right-click > Open."
  exit 1
fi
`;

function main() {
  // A launch bundle from an older build would still be picked up by the DMG
  // contents, and macOS refuses to open it. Drop it whenever this runs.
  fs.rmSync(LEGACY_BUNDLE, { recursive: true, force: true });

  fs.mkdirSync(BUILD, { recursive: true });
  // LF endings and 0755: Terminal refuses a script it cannot execute.
  fs.writeFileSync(COMMAND_PATH, COMMAND, { mode: 0o755 });
  fs.chmodSync(COMMAND_PATH, 0o755);

  if (fs.readFileSync(COMMAND_PATH, 'utf8').includes('\r')) {
    throw new Error(`${COMMAND_NAME} must use LF line endings`);
  }

  console.log(`wrote ${path.relative(ROOT, COMMAND_PATH)} (0755)`);
}

try {
  main();
} catch (error) {
  console.error(`dmg launcher: ${error.message}`);
  process.exitCode = 1;
}
