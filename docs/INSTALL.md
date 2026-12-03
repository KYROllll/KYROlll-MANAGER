# Installing KYROlll MANAGER on macOS

The app is not notarized, so macOS may show **"KYROlll MANAGER is damaged and
can't be opened"** or **"Apple could not verify…"** after the download. This is
Gatekeeper's quarantine flag, not a damaged build.

## Fastest route: the launch button inside the installer

1. Click **Open KYROlll MANAGER.app** — the black tile the small arrow in the
   installer window points at. You do not need to drag the app anywhere first.
2. A Terminal window opens and shows each step: it installs KYROlll MANAGER
   into `/Applications` if it is not there yet, clears the quarantine flag, and
   launches the app immediately. Close the Terminal window when it says
   **Done**.

The launch button is a small, signed universal app, so Finder can start it on
both Apple Silicon and Intel Macs. The build is still not notarized, so if
macOS blocks the first click of the launch button, approve it once (right-click
→ **Open**, or System Settings → **Privacy & Security** → **Open Anyway**),
then click it again.

The Terminal window runs one short script, bundled inside the launch button at
`Contents/Resources/unblock.command`: `xattr` on the installed app, then `open`.
Nothing else on the system changes, and Gatekeeper stays enabled.

## Or the one-line Terminal command

If you prefer Terminal, paste this and press Return:

```bash
xattr -dr com.apple.quarantine /Applications/KYROlll*
```

Open the app again once the command finishes.

## If the downloaded DMG itself is blocked

Run this before mounting the installer — it clears the quarantine flag from the
downloaded DMG and opens it:

```bash
xattr -dr com.apple.quarantine ~/Downloads/KYROlll-MANAGER-*.dmg && open ~/Downloads/KYROlll-MANAGER-*.dmg
```

## Notes

- The launch button and the commands remove only the `com.apple.quarantine`
  attribute from the installed app or the downloaded file; they do not disable
  Gatekeeper for the whole system.
- The launch button installs the app itself. If the copy is blocked, it says so
  in the Terminal window and opens the Applications folder: drag
  **KYROlll MANAGER.app** there and click the launch button again.
