# Publishing KYROlll MANAGER updates

KYROlll MANAGER has two independent update paths:

| What | Source of truth | Checked by |
| --- | --- | --- |
| **KYROlll SOUL plug-in** | `catalog.json` (`plugins[]`) | catalog refresh on launch, every 6 hours, or the refresh button |
| **KYROlll MANAGER app** | GitHub `releases/latest` (plus the catalog `app` block as a fallback) | release-feed check on launch, every 6 hours, or the refresh button |

Both paths surface an in-app banner/card and let the user finish the update
without leaving KYROlll MANAGER.

---

## 1. Publish a higher plug-in version

The current catalog ships **KYROlll SOUL 1.4.2**. To publish, for example,
1.5.0:

```bash
npm run plugin:release -- 1.5.0
npm run verify:payload
git add catalog.json resources/catalog.fallback.json resources/plugins resources/demo
git commit -m "Publish KYROlll SOUL 1.5.0"
git push origin main
```

`npm run plugin:release -- 1.5.0`:

1. bumps `plugins[0].version` in both `catalog.json` and
   `resources/catalog.fallback.json`,
2. compiles the plug-in from `plugin/` (JUCE 8.0.15: the DSP in `plugin/src/core`,
   the processor and faceplate in `plugin/src/plugin` + `plugin/src/ui`) as a
   universal AU + VST3 and packages them as
   `resources/plugins/kyrolll-soul-1.5.0-mac.zip`,
3. refreshes the macOS download's `size` and `sha256`,
4. points `url` at the versioned package on `raw.githubusercontent.com` and
   keeps `fallbackUrl` at the copy bundled inside the app,
5. refreshes `resources/demo/kyrolll-soul.zip` for offline installs.

A new version has no Windows archive yet, so `downloads.win` stays absent and
the manager shows the plug-in as unavailable on Windows. Run the
[Windows VST3 workflow](#3-build-the-windows-vst3-github-actions) after pushing;
it compiles the MSVC build, adds `resources/plugins/kyrolll-soul-1.5.0-win.zip`
and writes the Windows `url`, `size` and `sha256` — no placeholders.

The plug-in build needs macOS with the Command Line Tools (AU + VST3). CMake and
Ninja are installed into `build/plugin/tools` when they are missing, and JUCE
8.0.15 is cloned into `build/plugin/JUCE` (or reuse a checkout with
`KYRO_SOUL_JUCE_PATH=/path/to/JUCE`). The separate DSP suite runs with
`node scripts/build-juce-plugin.js --test`.

---

## 3. Build the Windows VST3 (GitHub Actions)

`.github/workflows/build-windows-vst3.yml` is the only place a Windows plug-in
binary is produced: JUCE 8 has no MinGW support and the VST3 must be linked
against the MSVC runtime, so it cannot be cross-compiled from macOS.

What the workflow does on `windows-latest`:

1. enters the x64 MSVC developer environment, installs CMake and Ninja and
   caches the pinned JUCE 8.0.15 checkout,
2. runs `node scripts/build-juce-plugin.js --test` (VST3 x64 + the DSP suite),
3. runs `node scripts/build-plugin-payload.js --windows`, which compiles the
   bundle into `resources/plugins/kyrolll-soul-<version>-win.zip` and prints the
   exact size and SHA-256 (also written to `build/plugin/windows-payload.json`),
4. runs `npm run verify:payload`, which parses the PE32+ module and its export
   table (`GetPluginFactory`, `InitDll`, `ExitDll`) and rejects any stub,
5. uploads `kyrolll-soul-<version>-win` as a workflow artifact and writes the
   size/checksum to the run summary,
6. with **Publish** on, commits the archive plus the updated `catalog.json`,
   `resources/catalog.fallback.json` to `main`,
7. optionally attaches the archive to an existing release tag.

To publish a Windows build: **Actions → Build Windows VST3 → Run workflow**.
`publish` and `build_manager` default to on; leave `release_tag` empty unless
the release already exists. The job also builds the KYROlll MANAGER NSIS
installer (`npm run dist:win`) and uploads it as
`kyrolll-manager-windows-installer` for release attachment.

```bash
# Same flow by hand, from an x64 Developer PowerShell on Windows:
node scripts/build-juce-plugin.js --test
node scripts/build-plugin-payload.js --windows
node scripts/verify-plugin-payload.js
```

### The Windows manager

`npm run dist:win` builds the x64 NSIS installer
(`release/KYROlll-MANAGER-Setup-<version>.exe`). Plug-ins go to the standard
machine-wide VST3 folder, `C:\Program Files\Common Files\VST3` (or
`%KYROLLL_VST3_DIR%`), which needs administrator rights; `package.json` sets
`win.requestedExecutionLevel` to `highestAvailable` so an admin account can
write there. On Windows the manager only offers formats the platform can load
(VST3) and reports a plug-in as unavailable when the catalog has no Windows
archive for that version.

### What the user sees

An app with 1.4.0 installed shows **UPDATE AVAILABLE** and
`v1.4.0 → v1.5.0` on the SOUL card. Clicking **Update** opens the install
sheet and visibly runs:

1. **Downloading archive** — real byte progress (`12.6 MB of 13.2 MB`, …),
   checksum and size verification.
2. **Extracting archive** — per-entry progress and a final
   `Extracted 18 files · 35.4 MB`.
3. **Installing AU & VST3 bundles** — `Placed KYROlll SOUL.component · AU`,
   `Placed KYROlll SOUL.vst3 · VST3`.
4. **Updating local state** — writes `installed.json`.
5. **Finished** — the sheet lists the exact OS destinations, e.g.
   `~/Library/Audio/Plug-Ins/Components/KYROlll SOUL.component`.

The old bundles are staged and swapped with a backup, so a failed update never
leaves a half-written plug-in behind. No staging/backup folders remain after a
successful run.

### Why the remote URL matters

The installed app may predate the new plug-in version, so its bundled
`app://plugins/…` archive is the old version. The catalog therefore uses a
versioned HTTPS URL as the primary source. Any installed KYROlll MANAGER can
download it and verify the SHA-256 checksum. The bundled `app://` archive is
used as an offline fallback when the HTTPS source is unavailable.

### Verify locally

```bash
npm run verify:payload       # real .component/.vst3/PE layouts, resources, versions
npm run smoke:plugin-update  # isolated 1.3.0 → 1.4.0 install + clean uninstall
npm run smoke:plugin-remote  # HTTP package download with byte progress
npm run smoke:live-update    # real OS folders: 1.3.0 → catalog version (opt-in)
```

`smoke:live-update` uses the real
`~/Library/Audio/Plug-Ins/{Components,VST3}` folders and the real
`installed.json`. It is intentionally **not** part of `npm test`.

---

## 2. Publish a higher app version

The app version and the update number move together: update `N` is version
`1.0.N`, so update 3 is `1.0.3`, update 4 is `1.0.4`, and so on. That pair is
written to `package.json`, `package-lock.json`, `catalog.json` and
`resources/catalog.fallback.json` in one step, and the release tag is
always `v1.0.N`.

An installed build compares the version first and the `updateNumber` as a
tie-breaker (`src/main/appUpdate.js`). Keeping them aligned means the in-app
banner, the release tag and the installer filenames can never name different
releases. The release feed is
`https://api.github.com/repos/KYROllll/KYROlll-MANAGER/releases/latest`.

Numbering is **strictly sequential**: a release may re-publish the current
number or move on by exactly one, never further. `scripts/bump-app-update-number.js`
refuses a jump (and refuses to run at all when `package.json`, the lockfile and
the two catalogs disagree), and `release.yml` refuses to plan or publish a
number more than one ahead of `main`. Gaps like `1.0.1 → 1.0.3` cannot be
created by a bad `--to`, a hand-edited catalog or a half-finished repair.

**Every push to `main` publishes a new build.** `.github/workflows/release.yml`
bumps the update number, builds, uploads and updates the catalogs for you, so
there is no number to bump by hand and no release-page text to read: the app
notices the higher number on its next check and offers the update.

1. Ship the change:

   ```bash
   npm run verify:build && npm test && npm run smoke:ui
   git add -A
   git commit -m "Describe the change"
   git push origin main
   ```

   If the commit carries a version with no release yet (for example this
   numbering repair), the workflow publishes exactly that version and number
   instead of skipping ahead, so its assets and catalogs match.

   Every push builds, whatever the commit message says. A skip marker such as
   `[skip ci]` makes GitHub drop the whole run, which leaves the latest release
   serving the previous build, so do not use one. The workflow does not either:
   its own metadata commit is pushed with the job's `GITHUB_TOKEN`, which does
   not start a run, and the plan job ignores bot pushes.

2. The workflow takes it from there:

   - **Plan** pins the current head of `main`. If the committed version
     (`1.0.<updateNumber>`) has no `v<version>` release yet, it publishes that
     number; otherwise it runs `node scripts/bump-app-update-number.js --dry-run`,
     which requires `package.json` and both catalogs to agree and adds exactly
     one. The planned version is derived as `1.0.<n>`, and a number more than
     one ahead of `main` aborts the run instead of skipping a version.
   - **macOS** / **Windows** check out that exact commit and stamp the planned
     number with `node scripts/bump-app-update-number.js --to <n>`, which only
     accepts the current number or the next one, so the packaged app carries
     both the number and its matching version. Then
     `npm run verify:build` and `npm run dist:mac` / `npm run dist:win` produce
     `KYROlll-MANAGER-1.0.<n>-arm64.dmg` (Apple Silicon),
     `KYROlll-MANAGER-1.0.<n>-x64.dmg` (Intel) and
     `KYROlll-MANAGER-Setup-1.0.<n>.exe`.
   - **Publish** uploads the three installers to the `v<version>` release
     (replacing the assets when the tag exists), hashes them, and writes their
     real `size` and `sha256` into `catalog.json` and
     `resources/catalog.fallback.json` (`node scripts/sync-app-release-catalog.js`).
     Before that commit it reads the release back and fails if any installer is
     missing or its size/checksum differs from the catalogs, so a stale upload
     cannot be published. It then commits `package.json`, both catalogs and the
     redrawn DMG plate as **one** commit.
   - That single commit is what raises the number the app sees, so the catalogs
     and the assets can never disagree — nothing is committed before the
     installers are live, and a failed run leaves both at the previous number.
   - The release description stays at two lines on purpose; the update is
     announced inside the app.
   - Runs are serialised (`concurrency: app-release-main`), so two quick pushes
     publish two numbers instead of racing, and the workflow's own metadata
     commit cannot start another build.
   - If a runner never picks a job up (the hosted macOS pool does this now and
     then), a final **retry** job re-runs the unfinished jobs once, so one bad
     runner does not leave the release on the previous build. The number guards
     still stop it from publishing twice.

   Only `npm run verify:build` runs on the runners; the Electron smoke suites
   (`npm test`, `npm run smoke:ui`) need a desktop session, so run them before
   pushing.

3. To publish an already-built installer set by hand (offline, or to repair a
   release), use the same scripts the workflow calls:

   ```bash
   node scripts/bump-app-update-number.js   # 3 → 4, version 1.0.3 → 1.0.4, in package.json + lock + both catalogs
   npm run dmg:background                   # the DMG plate names the new version
   npm run dist:all
   node scripts/sync-app-release-catalog.js \
     --mac-arm64 release/KYROlll-MANAGER-1.0.4-arm64.dmg \
     --mac-intel release/KYROlll-MANAGER-1.0.4-x64.dmg \
     --win       release/KYROlll-MANAGER-Setup-1.0.4.exe
   gh release upload v1.0.4 release/*.dmg release/*.exe --clobber
   git add package.json package-lock.json catalog.json resources/catalog.fallback.json build
   git commit -m "Publish KYROlll MANAGER 1.0.4 update 4"
   git push origin main
   ```

   The push is treated like any other: the workflow plans `1.0.5` from it, so a
   repair is followed by a normal release instead of a silently skipped run.

   The catalog holds the app metadata the app falls back on offline. The app
   prefers the GitHub release feed when it is newer than the catalog, so the
   release is enough on its own; the catalog copy keeps offline starts and
   mirrored hosts working.

### What the user sees

On the next check, KYROlll MANAGER shows the app-update banner with the exact
release it found — `v1.0.3 → v1.0.4 · UPDATE 4` — the title
`KYROlll MANAGER 1.0.4 is available`, and the release notes. The detection
message and every download-progress line repeat `KYROlll MANAGER 1.0.4
(update 4)`, so the version and update number are always in sync. Clicking
**Download Update (DMG)**
streams the installer inside the app with a percentage and MB counter, then
verifies its size/checksum. The primary button becomes **Install Update**
(opens the downloaded installer) and a **Show Installer** action reveals it in
Finder.

### Publishing order

Upload the installers to the GitHub release **before** the catalog advertises
the new version. On every check the app sends a `HEAD` request to the
platform's installer URL:

- `2xx` — the banner offers **Download Update**, streamed in-app.
- `404`/`410` — the release is still publishing. The banner says so and offers
  **Check Again** instead of a button that would fail.
- no response (offline) — the app still tries the download on click and reports
  any failure in the banner.

App updates never leave the app. Installer bytes are streamed into the branded
update banner and saved to Downloads; no installer URL, release page or raw
GitHub link is ever handed to the browser. A release without an installer for
the host platform, or one whose asset is still uploading, keeps the banner (and
its **Check Again** action) on screen instead of opening a blank tab. If a
download entry carries `fallbackUrl`, the app tries that mirror before giving
up.

`size` and `sha256` are optional for app installers, but recommended: when they
are present the downloaded file is verified before **Install Update** appears.
Never copy the previous version's checksum onto a new asset — leave both fields
out until the new installer is uploaded.

### Verify locally

```bash
npm run smoke:app-release   # GitHub releases/latest-shaped feed + in-app download
npm run smoke:app-download  # catalog-driven app update + in-app download
npm run smoke:ui            # banner, plug-in update card, platform labels
```

`smoke:app-release` serves a `releases/latest` payload with `tag_name`,
`assets[].browser_download_url` and release notes, and proves that the feed
version wins over the older catalog version and that the installer lands in
the downloads folder.

---

## Payload layout

The macOS packages are the compiled plug-in itself — every byte comes from
`plugin/`, and nothing is generated or filled in after the build.

macOS (`kyrolll-soul-<version>-mac.zip`):

```
KYROlll SOUL.component/Contents/MacOS/KYROlll SOUL          universal Mach-O (arm64 + x86_64)
KYROlll SOUL.component/Contents/Info.plist                  KYROlll: KYROlll SOUL · aufx · Ksou · KYRO
KYROlll SOUL.vst3/Contents/MacOS/KYROlll SOUL                universal Mach-O
KYROlll SOUL.vst3/Contents/Resources/moduleinfo.json        written by the plug-in build
```

The AU name is `KYROlll: KYROlll SOUL` because hosts split it at the colon:
Logic Pro shows a **KYROlll** folder containing **KYROlll SOUL**. The
4-character codes (`KYRO`, `Ksou`) never change, so existing sessions,
the Logic scan cache and `auval -v aufx Ksou KYRO` keep working.

Windows (`kyrolll-soul-<version>-win.zip`), produced by the workflow or by
`npm run plugin:package` on a Windows host:

```
KYROlll SOUL.vst3/Contents/x86_64-win/KYROlll SOUL.vst3     compiled PE32+ x64 module
  exports: GetPluginFactory, InitDll, ExitDll
KYROlll SOUL.vst3/Contents/Resources/moduleinfo.json        written by the plug-in build
```

The compiled module is several megabytes. `npm run verify:payload` reads the PE
headers and export directory itself, so the same checks run on macOS and
Windows, and a tiny module shell fails the build. When no Windows archive exists
for the catalog version, the catalog has no `downloads.win` entry and the
verifier states that the payload is not published yet instead of accepting a
stand-in.

`npm run verify:payload` checks the PE header and exports, both Mach-O
architectures, the AU component codes and version, the exported AU factory and
the VST3 module metadata on every run.
