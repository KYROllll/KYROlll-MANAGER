# Installing KYROlll MANAGER on macOS

The app is not notarized, so macOS may show **"KYROlll MANAGER is damaged and
can't be opened"** or **"Apple could not verify…"** after the download. This is
Gatekeeper's quarantine flag, not a damaged build.

## Fastest route: the launch command inside the installer

1. Double-click **Open KYROlll MANAGER.command** — the tile the small arrow in
   the installer window points at. You do not need to drag the app anywhere
   first.
2. Terminal opens and shows each step: it copies KYROlll MANAGER into
   `/Applications` if it is not there yet, clears the quarantine flag, and
   launches the app immediately. Close the Terminal window when it says
   **Done**.

The trigger is a plain script handed to Terminal, not an app bundle, so there
is no unnotarized bundle for macOS to refuse. The first time, macOS may still
ask whether to open a file that came from the internet: choose **Open**, or
right-click the file and choose **Open**.

The script only does three things: a local copy into `/Applications`, `xattr -dr
com.apple.quarantine` on the installed app, and `open`. Nothing else on the
system changes, and Gatekeeper stays enabled.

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

- The launch command and the commands above remove only the
  `com.apple.quarantine` attribute from the installed app or the downloaded
  file; they do not disable Gatekeeper for the whole system.
- The launch command installs the app itself. If the copy is blocked, it says so
  in the Terminal window and opens the Applications folder: drag
  **KYROlll MANAGER.app** there and double-click the command again.
