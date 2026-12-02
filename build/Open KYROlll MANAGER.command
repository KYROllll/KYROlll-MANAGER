#!/bin/bash
#
# KYROlll MANAGER — first-launch helper.
#
# Double-click this file after dragging KYROlll MANAGER onto the Applications
# folder in the installer window. It clears Apple's quarantine flag from the
# installed app and opens it. Nothing else changes: Gatekeeper stays enabled
# for the rest of the system.

set -u

APP="/Applications/KYROlll MANAGER.app"

echo "KYROlll MANAGER — first launch"
echo

if [ ! -d "$APP" ]; then
  echo "KYROlll MANAGER.app is not in /Applications yet."
  echo "Drag it onto the Applications folder in the installer window, then run this file again."
  echo
  open /Applications
  exit 1
fi

echo "Allowing KYROlll MANAGER through Gatekeeper…"
xattr -dr com.apple.quarantine /Applications/KYROlll* 2>/dev/null

echo "Opening KYROlll MANAGER…"
open "$APP"

echo
echo "Done — you can close this window."
