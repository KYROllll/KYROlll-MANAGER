# Installing KYROlll MANAGER on macOS

The app is not notarized, so macOS may show **"KYROlll MANAGER is damaged and
can't be opened"** or **"Apple could not verify…"** after the download. This is
Gatekeeper's quarantine flag, not a damaged build.

## Fastest route: the launch button inside the installer

1. Open the DMG and drag **KYROlll MANAGER.app** onto the **Applications**
   folder.
2. Click **Open KYROlll MANAGER.app** — the black tile with the white launch
   arrow, in the same installer window. It clears the quarantine flag from the
   installed app and opens it.

The launch button only runs `xattr` on the installed app and then opens it —
nothing else on the system changes. It is not notarized either, so if macOS
blocks it on the first click, right-click it and choose **Open** once.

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
