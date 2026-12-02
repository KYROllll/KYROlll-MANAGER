#!/usr/bin/env python3
"""Generate the custom icon for the DMG launch helper.

`build/Open KYROlll MANAGER.app` is the launch button that clears the
quarantine flag and opens the installed app. Its bundle icon is
Contents/Resources/AppIcon.icns, copied from the .icns generated here: the same
pure black rounded tile as the app icon, with a white open frame and a bold
arrow leaving through it — "open / launch", with nothing ambiguous to read.

The glyph is built from thick, rounded strokes so it stays crisp at the 32 px
size Finder uses in list views, and it reads as a matched pair with the black
flower tile of the app itself.

Output (both tracked, so CI and a fresh clone never need PIL):

  build/dmg-helper-icon.png   1024x1024
  build/dmg-helper-icon.icns  every macOS size, via a throwaway iconset

Usage: npm run icon:helper
"""
import math
import os
import subprocess
import sys
import tempfile

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUILD = os.path.join(ROOT, "build")
ICON_PNG = os.path.join(BUILD, "dmg-helper-icon.png")
ICNS = os.path.join(BUILD, "dmg-helper-icon.icns")

SIZE = 1024
RADIUS = 224  # matches the app icon's macOS-style rounding
SCALE = 4  # supersample factor for smooth strokes
WHITE = (255, 255, 255, 255)
BLACK = (0, 0, 0, 255)

# Geometry in 1024-space. The frame is a rounded container with its top-right
# quadrant left open, and one bold arrow rises out through that opening: the
# mark reads as "open / launch" at a glance and never as "edit this file".
BOX = (250, 360, 720, 800)  # left, top, right, bottom (stroke centre lines)
BOX_RADIUS = 88
BOX_STROKE = 56
OPEN_TOP_END = 500  # top edge stops here, leaving the corner open
OPEN_RIGHT_START = 596  # right edge starts here
ARROW_START = (420, 680)
ARROW_TIP = (800, 300)
ARROW_SHAFT = 64
ARROW_HEAD_LENGTH = 170
ARROW_HEAD_HALF = 118


def _quadrant(cx, cy, r, start, end, steps=32):
    """Sample a stroke centre-line corner arc, in screen coordinates."""
    return [
        (
            cx + r * math.cos(math.radians(start + (end - start) * i / steps)),
            cy + r * math.sin(math.radians(start + (end - start) * i / steps)),
        )
        for i in range(steps + 1)
    ]


def _stroke(draw, points, scale, width):
    """Stroke a polyline at `scale` with rounded caps and joints."""
    pts = [(round(x * scale), round(y * scale)) for x, y in points]
    draw.line(pts, fill=WHITE, width=int(round(width * scale)), joint="curve")
    # Fat, flat-capped segments leave square corners; a circle at each open end
    # makes the terminations round and deliberate, at every export size.
    radius = width / 2 * scale
    for x, y in (pts[0], pts[-1]):
        draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=WHITE)


def draw_glyph(draw, s):
    """Draw the glyph at scale `s` (1 = 1024-space)."""
    left, top, right, bottom = BOX
    r = BOX_RADIUS - BOX_STROKE / 2  # centre-line corner radius

    # One continuous stroke: top edge in from the opening, around the top-left
    # corner, down the left side, along the bottom, up the right side, stopping
    # short of the corner the arrow leaves through.
    path = [(OPEN_TOP_END, top), (left + r, top)]
    path += _quadrant(left + r, top + r, r, 270, 180)  # top-left
    path.append((left, bottom - r))
    path += _quadrant(left + r, bottom - r, r, 180, 90)  # bottom-left
    path.append((right - r, bottom))
    path += _quadrant(right - r, bottom - r, r, 90, 0)  # bottom-right
    path.append((right, OPEN_RIGHT_START))
    _stroke(draw, path, s, BOX_STROKE)

    # Arrow: shaft from inside the frame, out through the opening, to the head.
    dx = ARROW_TIP[0] - ARROW_START[0]
    dy = ARROW_TIP[1] - ARROW_START[1]
    length = (dx * dx + dy * dy) ** 0.5
    ux, uy = dx / length, dy / length  # unit vector along the shaft
    nx, ny = -uy, ux  # unit normal
    base_x = ARROW_TIP[0] - ux * ARROW_HEAD_LENGTH
    base_y = ARROW_TIP[1] - uy * ARROW_HEAD_LENGTH
    _stroke(draw, [ARROW_START, (base_x, base_y)], s, ARROW_SHAFT)
    draw.polygon(
        [
            (round(ARROW_TIP[0] * s), round(ARROW_TIP[1] * s)),
            (round((base_x + nx * ARROW_HEAD_HALF) * s), round((base_y + ny * ARROW_HEAD_HALF) * s)),
            (round((base_x - nx * ARROW_HEAD_HALF) * s), round((base_y - ny * ARROW_HEAD_HALF) * s)),
        ],
        fill=WHITE,
    )


def make_icon(size):
    # Render the glyph at 4x on its own canvas, then crop it to its ink and
    # centre it on the tile: no hand-tuned offsets per export size.
    big = size * SCALE
    glyph = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw_glyph(ImageDraw.Draw(glyph), big / SIZE)
    glyph = glyph.crop(glyph.getbbox())

    # Black rounded tile. The artwork fills most of the tile, the way the app
    # icon's emblem does, so the two read as a matched pair in the DMG.
    inset = int(size * 0.09)
    tile_size = size - 2 * inset
    tile = Image.new("RGBA", (tile_size, tile_size), BLACK)
    mask = Image.new("L", tile.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle(
        (0, 0, tile_size - 1, tile_size - 1),
        radius=int(tile_size * RADIUS / SIZE),
        fill=255,
    )
    tile.putalpha(mask)

    target = int(tile_size * 0.66)
    glyph.thumbnail((target, target), Image.LANCZOS)
    tile.paste(
        glyph,
        ((tile_size - glyph.size[0]) // 2, (tile_size - glyph.size[1]) // 2),
        glyph,
    )

    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(tile, (inset, inset), tile)
    return canvas


def main():
    os.makedirs(BUILD, exist_ok=True)
    icon = make_icon(SIZE)
    icon.save(ICON_PNG, "PNG")
    print(f"wrote {ICON_PNG}")

    if sys.platform != "darwin":
        print("skipped build/dmg-helper-icon.icns (iconutil is macOS-only)")
        return

    sizes = [16, 32, 64, 128, 256, 512, 1024]
    with tempfile.TemporaryDirectory(prefix="kyrolll-helper-iconset-") as tmp:
        iconset = os.path.join(tmp, "helper.iconset")
        os.makedirs(iconset)
        for s in sizes:
            make_icon(s).save(os.path.join(iconset, f"icon_{s}x{s}.png"), "PNG")
            if s <= 512:
                make_icon(s * 2).save(os.path.join(iconset, f"icon_{s}x{s}@2x.png"), "PNG")
        subprocess.run(["iconutil", "-c", "icns", iconset, "-o", ICNS], check=True)
    print(f"wrote {ICNS}")


if __name__ == "__main__":
    main()
