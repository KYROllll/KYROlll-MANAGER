# Installing KYROlll MANAGER on macOS

The app is not notarized, so macOS may show **"KYROlll MANAGER is damaged and
can't be opened"** or **"Apple could not verify…"** after the download. This is
Gatekeeper's quarantine flag, not a damaged build.

## One-line Terminal command for the installed app

Drag **KYROlll MANAGER.app** onto the **Applications** folder in the installer
window. If macOS then blocks it, paste this into **Terminal** and press Return:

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

- The commands remove only the `com.apple.quarantine` attribute from the
  installed app or the downloaded file; they do not disable Gatekeeper for the
  whole system.
- If the app lives somewhere else, replace `/Applications` with that path.
- Both commands are single-line and safe to copy as-is.
