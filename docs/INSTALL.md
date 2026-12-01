# Installing KYROlll MANAGER on macOS

The DMG is not notarized, so macOS may show **"KYROlll MANAGER is damaged and
can't be opened"** or **"Apple could not verify…"** after the download. This is
Gatekeeper's quarantine flag, not a damaged build.

## One-line Terminal command for the downloaded DMG

Paste this into **Terminal** after downloading the DMG. It removes the
quarantine flag from the installer and opens it:

```bash
xattr -dr com.apple.quarantine ~/Downloads/KYROlll-MANAGER-*.dmg && open ~/Downloads/KYROlll-MANAGER-*.dmg
```

Then drag **KYROlll MANAGER.app** onto the **Applications** folder in the
installer window.

## If the installed app is still blocked

Run this after moving the app to Applications:

```bash
xattr -dr com.apple.quarantine "/Applications/KYROlll MANAGER.app" && open "/Applications/KYROlll MANAGER.app"
```

## Notes

- The commands remove only the `com.apple.quarantine` attribute from the
  downloaded file or app; they do not disable Gatekeeper for the whole system.
- If the DMG is in another folder, replace `~/Downloads` with that path.
- Both commands are single-line and safe to copy as-is.
