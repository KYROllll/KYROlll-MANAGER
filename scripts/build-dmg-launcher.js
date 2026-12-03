#!/usr/bin/env node
'use strict';

/**
 * Assemble the DMG launch-button app: build/Open KYROlll MANAGER.app
 *
 * The installer ships a second, deliberately tiny app next to KYROlll MANAGER.
 * Clicking it opens a Terminal window that installs the app if it is not in
 * /Applications yet, clears Apple's quarantine flag from it, and launches it —
 * the one step Gatekeeper would otherwise block on first launch.
 *
 * It is a real `.app` bundle rather than a bare `.command` script because
 * Finder draws bare shell scripts as a generic white Terminal document, and
 * the icon can't be attached reliably: dmg-builder copies the image contents
 * with `ditto`, which drops the resource-fork icon a `.command` needs. A bundle
 * carries its artwork in Contents/Resources, so it always renders as the dark
 * KYROlll launch tile in the installer window.
 *
 * The bundle's main executable is a compiled Mach-O binary, not a shell
 * script. LaunchServices/Gatekeeper refuse to open a bundle whose executable
 * is a text script from a downloaded DMG ("The application "Open KYROlll
 * MANAGER" can't be opened."), because there is no code signature to assess.
 * A universal (arm64 + x86_64) binary can be ad-hoc signed, so one bundle works
 * in both DMGs and Finder can launch it.
 *
 * Layout written here:
 *
 *   Open KYROlll MANAGER.app/
 *     Contents/Info.plist
 *     Contents/PkgInfo
 *     Contents/MacOS/Open KYROlll MANAGER           (Mach-O universal, executable)
 *     Contents/Resources/AppIcon.icns               (build/dmg-helper-icon.icns)
 *     Contents/Resources/unblock.command            (the Terminal flow, 0755)
 *
 * The binary only finds its bundled `unblock.command` and opens it in Terminal,
 * so the work the user is asked to trust stays readable as a shell script. On a
 * host without clang (Windows, where the DMG is never packaged) the executable
 * is a bash script that runs the same `.command`, so the bundle checks still
 * run there.
 *
 * The bundle is generated on every macOS build (`npm run dmg:launcher`) and is
 * git-ignored: the icon it embeds is a tracked asset, so there is exactly one
 * copy of the artwork in the repository.
 *
 * Usage: npm run dmg:launcher
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const BUNDLE = path.join(ROOT, 'build', 'Open KYROlll MANAGER.app');
const ICON = path.join(ROOT, 'build', 'dmg-helper-icon.icns');
const EXECUTABLE_NAME = 'Open KYROlll MANAGER';
const BUNDLE_ID = 'com.kyrolll.launcher';
const APP_PATH = '/Applications/KYROlll MANAGER.app';
const UNBLOCK_NAME = 'unblock.command';

const pkg = require(path.join(ROOT, 'package.json'));
const VERSION = pkg.version;
const BUILD_NUMBER = String(pkg.updateNumber || 1);

// Non-macOS host fallback: the DMG is never packaged there, so the executable
// just hands over to the same Terminal script.
const SCRIPT = `#!/bin/bash
set -u
HERE="$(cd "$(dirname "$0")/../Resources" && pwd)"
exec /bin/bash "$HERE/${UNBLOCK_NAME}"
`;

// The user-visible half of the launch button: a Terminal window that does the
// install if needed, clears quarantine, and opens the app. Readable on purpose
// so nothing hidden happens on the customer's Mac.
const UNBLOCK = `#!/bin/bash
#
# KYROlll MANAGER — first-launch unblock.
#
# Runs inside Terminal when the "Open KYROlll MANAGER" tile in the installer is
# clicked. It installs the app if it is still only on the DMG, removes Apple's
# quarantine flag from it, and opens it. Nothing else on the system changes and
# Gatekeeper stays enabled.

set -u

APP="${APP_PATH}"
VOLUME="$(cd "$(dirname "$0")/../../.." 2>/dev/null && pwd)"
SOURCE="\$VOLUME/KYROlll MANAGER.app"

echo "KYROlll MANAGER - first launch"
echo

if [ ! -d "\$APP" ] && [ -n "\$VOLUME" ] && [ -d "\$SOURCE" ]; then
  echo "Installing KYROlll MANAGER into /Applications ..."
  if ! /usr/bin/ditto "\$SOURCE" "\$APP" 2>/dev/null; then
    /bin/cp -R "\$SOURCE" "\$APP" 2>/dev/null || true
  fi
fi

if [ ! -d "\$APP" ]; then
  echo "KYROlll MANAGER is not in /Applications yet."
  echo "Drag KYROlll MANAGER.app onto the Applications folder in the installer"
  echo "window, then click Open KYROlll MANAGER again."
  /usr/bin/osascript -e 'display alert "KYROlll MANAGER is not in Applications yet" message "Drag KYROlll MANAGER.app onto the Applications folder in the installer window, then click Open KYROlll MANAGER again." as critical' >/dev/null 2>&1
  /usr/bin/open /Applications
  exit 1
fi

echo "Clearing the quarantine flag ..."
/usr/bin/xattr -dr com.apple.quarantine /Applications/KYROlll* 2>/dev/null
/usr/bin/xattr -dr com.apple.quarantine "\$APP" 2>/dev/null

echo "Opening KYROlll MANAGER ..."
/usr/bin/open "\$APP"
status=\$?

echo
if [ "\$status" -eq 0 ]; then
  echo "Done - KYROlll MANAGER is opening. You can close this window."
else
  echo "Could not open KYROlll MANAGER (\$status)."
  echo "Open it once from /Applications with right-click > Open."
fi

exit "\$status"
`;

// The bundle executable: locate Contents/Resources/unblock.command next to
// itself and open it in Terminal, so the click lands in a visible shell rather
// than in a silent background process. Falls back to the unblock itself if the
// script is ever missing, and points at /Applications when the app is absent.
const SOURCE = `#include <errno.h>
#include <limits.h>
#include <mach-o/dyld.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

static const char *APP = "${APP_PATH}";

/* Run a helper and wait for it. Best effort: a failure here must never stop
   the launcher from trying the next step. */
static int run(char *const argv[]) {
  pid_t pid = fork();
  if (pid == 0) {
    execv(argv[0], argv);
    _exit(127);
  }
  if (pid < 0) return -1;
  int status = 0;
  while (waitpid(pid, &status, 0) < 0) {
    if (errno != EINTR) return -1;
  }
  return status;
}

/* Contents/Resources/unblock.command beside this executable. */
static int bundled_script(char *out, size_t size) {
  char exec_path[PATH_MAX];
  uint32_t exec_size = (uint32_t)sizeof exec_path;
  if (_NSGetExecutablePath(exec_path, &exec_size) != 0) return -1;

  char resolved[PATH_MAX];
  if (realpath(exec_path, resolved) == NULL) return -1;

  /* .../Open KYROlll MANAGER.app/Contents/MacOS/Open KYROlll MANAGER */
  for (int i = 0; i < 3; i++) {
    char *slash = strrchr(resolved, '/');
    if (slash == NULL) return -1;
    *slash = '\\0';
  }

  int written = snprintf(out, size, "%s/Contents/Resources/${UNBLOCK_NAME}", resolved);
  return (written > 0 && (size_t)written < size) ? 0 : -1;
}

int main(void) {
  char script[PATH_MAX];
  if (bundled_script(script, sizeof script) == 0 && access(script, X_OK) == 0) {
    char *const openTerminal[] = { "/usr/bin/open", "-a", "Terminal", script, NULL };
    if (run(openTerminal) == 0) return 0;
  }

  /* No Terminal to hand over to: do the same work silently. */
  struct stat st;
  if (stat(APP, &st) != 0 || !S_ISDIR(st.st_mode)) {
    char *const alert[] = {
      "/usr/bin/osascript",
      "-e",
      "display alert \\"KYROlll MANAGER is not in Applications yet\\" message \\"Drag KYROlll MANAGER.app onto the Applications folder in the installer window, then click Open KYROlll MANAGER again.\\" as critical",
      NULL,
    };
    run(alert);
    char *const openApplications[] = { "/usr/bin/open", "/Applications", NULL };
    run(openApplications);
    return 1;
  }

  char *const clearQuarantine[] = {
    "/usr/bin/xattr", "-dr", "com.apple.quarantine", (char *)APP, NULL,
  };
  run(clearQuarantine);

  char *const openApp[] = { "/usr/bin/open", (char *)APP, NULL };
  return run(openApp) == 0 ? 0 : 1;
}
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
  <key>CFBundleSignature</key>
  <string>????</string>
  <key>CFBundleShortVersionString</key>
  <string>${escapeXml(VERSION)}</string>
  <key>CFBundleVersion</key>
  <string>${escapeXml(BUILD_NUMBER)}</string>
  <key>CFBundleSupportedPlatforms</key>
  <array>
    <string>MacOSX</string>
  </array>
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

function clang() {
  if (process.platform !== 'darwin') return null;
  const candidates = ['/usr/bin/clang', '/usr/bin/xcrun'];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    try {
      const found = execFileSync(candidate, candidate.endsWith('xcrun') ? ['--find', 'clang'] : ['--version'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim().split('\n')[0];
      if (candidate.endsWith('xcrun')) return found || 'clang';
      return candidate;
    } catch {
      // try the next candidate
    }
  }
  return null;
}

function compileExecutable(target) {
  const compiler = clang();
  if (!compiler) return false;
  const source = path.join(os.tmpdir(), `kyrolll-dmg-launcher-${process.pid}.x.c`);
  fs.writeFileSync(source, SOURCE);
  try {
    execFileSync(
      compiler,
      [
        '-O2',
        '-Wall',
        '-Wextra',
        '-arch',
        'arm64',
        '-arch',
        'x86_64',
        '-mmacosx-version-min=11.0',
        '-o',
        target,
        source,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
    fs.chmodSync(target, 0o755);
    return true;
  } finally {
    fs.rmSync(source, { force: true });
  }
}

function sign() {
  if (process.platform !== 'darwin') return;
  // A stale attribute would be sealed into the signature and then invalidate it
  // as soon as the bundle is copied into the DMG.
  try {
    execFileSync('/usr/bin/xattr', ['-cr', BUNDLE], { stdio: ['ignore', 'ignore', 'ignore'] });
  } catch {
    // no attributes to clear
  }
  try {
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', '--identifier', BUNDLE_ID, BUNDLE], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    // A signature that does not verify is worse than none: Finder refuses to
    // open it with an unhelpful "can't be opened" alert. Fail the build here.
    execFileSync('/usr/bin/codesign', ['--verify', '--strict', '--verbose=2', BUNDLE], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    console.log('dmg launcher: ad-hoc signed and verified');
  } catch (error) {
    throw new Error(`ad-hoc signing failed — ${String(error.stderr || error.message).trim()}`);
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
  // LF endings and 0755: Terminal refuses a script it cannot execute, and a CR
  // would end up in the interpreter line after the shebang.
  write(path.join(BUNDLE, 'Contents', 'Resources', UNBLOCK_NAME), UNBLOCK, 0o755);

  const executable = path.join(BUNDLE, 'Contents', 'MacOS', EXECUTABLE_NAME);
  fs.mkdirSync(path.dirname(executable), { recursive: true });
  let native = false;
  try {
    native = compileExecutable(executable);
  } catch (error) {
    throw new Error(`compiling the launch button failed — ${String(error.stderr || error.message).trim()}`);
  }
  if (!native) {
    // Non-macOS host: the DMG is never packaged here, so a script stands in.
    write(executable, SCRIPT, 0o755);
  }

  sign();
  console.log(`wrote ${path.relative(ROOT, BUNDLE)} (v${VERSION}, ${native ? 'universal binary' : 'script fallback'})`);
}

try {
  main();
} catch (error) {
  console.error(`dmg launcher: ${error.message}`);
  process.exitCode = 1;
}
