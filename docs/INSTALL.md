# Installing KYROlll MANAGER on macOS

The app is not notarized, so macOS may show **"KYROlll MANAGER is damaged and
can't be opened"** or **"Apple could not verify…"** after the download. This is
Gatekeeper's quarantine flag, not a damaged build.

The installer window carries just two items: **KYROlll MANAGER.app** and the
**Applications** folder, with a dotted arrow between them.

## Install

1. Drag **KYROlll MANAGER.app** onto the **Applications** folder in the
   installer window (or open the DMG and drag it there in Finder).
2. Eject the installer and open KYROlll MANAGER from **Applications**.

On the first launch macOS may refuse to open the app. That is the quarantine
flag, and the fix is one command.

## First launch blocked? One-click Terminal fix

Open **[kyrolll.store](https://kyrolll.store)** and use its one-click Terminal
installer: it clears the quarantine flag from the installed app and opens it.
Nothing else on the system changes, and Gatekeeper stays enabled.

If you would rather paste the command yourself, this is all it does:

```bash
xattr -dr com.apple.quarantine /Applications/KYROlll*
```

Then open the app again from **Applications**.

## If the downloaded DMG itself is blocked

Clear the quarantine flag from the downloaded DMG before mounting it, then open
it:

```bash
xattr -dr com.apple.quarantine ~/Downloads/KYROlll-MANAGER-*.dmg && open ~/Downloads/KYROlll-MANAGER-*.dmg
```

## Notes

- The commands above remove only the `com.apple.quarantine` attribute from the
  installed app or the downloaded file; they do not disable Gatekeeper for the
  whole system.
- The DMG ships no `.command` or launcher app. macOS reports a quarantined
  `.command` inside a downloaded DMG as damaged, so the installer sends you to
  the one-click fix at kyrolll.store instead.
- If the app still will not open, right-click **KYROlll MANAGER.app** in
  Applications and choose **Open** once.
