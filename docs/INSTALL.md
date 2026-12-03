# Installing KYROlll MANAGER on macOS

The app is not notarized, so macOS may show **"KYROlll MANAGER is damaged and
can't be opened"** or **"Apple could not verify…"** after the download. This is
Gatekeeper's quarantine flag, not a damaged build.

## Fastest route: the launch button inside the installer

1. Open the DMG and drag **KYROlll MANAGER.app** onto the **Applications**
   folder.
2. Click **Open KYROlll MANAGER.app** — the black tile the small arrow in the
   installer window points at. It clears the quarantine flag from the installed
   app and opens it.

The launch button is a small, signed universal app, so Finder can start it on
both Apple Silicon and Intel Macs. The build is still not notarized, so if
macOS blocks the first click, approve it once (right-click → **Open**, or
System Settings → **Privacy & Security** → **Open Anyway**), then click it
again.

It only runs `xattr` on the installed app and then opens it — nothing else on
the system changes, and Gatekeeper stays enabled.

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
- If the launch button reports that KYROlll MANAGER is not in Applications, drag
  the app onto the Applications folder first and click it again.
