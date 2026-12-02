#!/usr/bin/env python3
"""Generate the custom icon for the DMG launch helper.

`build/Open KYROlll MANAGER.command` is the double-clickable trigger that
clears the quarantine flag and opens the installed app. Finder would otherwise
draw it as a generic Terminal document, which reads like "edit this file" in the
installer window. This renders a matching KYROlll tile instead: the same pure
black rounded square as the app icon, with a white arrow breaking out of a
window outline — a release/launch trigger at a glance.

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

# Geometry in 1024-space. The window outline sits low-left with its top-right
# corner left open, and the arrow leaves through that opening, so the mark reads
# as "open / release" rather than "edit this file".
BOX = (256, 384, 768, 810)  # left, top, right, bottom
BOX_RADIUS = 104
BOX_STROKE = 50
CORNER_GAP = 170  # length of the opening along the top and right edges
ARROW_START = (352, 700)
ARROW_TIP = (812, 268)
ARROW_SHAFT = 64
ARROW_HEAD_LENGTH = 190
ARROW_HEAD_HALF = 128


def _quadrant(cx, cy, r, start, end, steps=24):
    """Sample a stroke centre-line corner arc, in screen coordinates."""
    return [
        (
            cx + r * math.cos(math.radians(start + (end - start) * i / steps)),
            cy + r * math.sin(math.radians(start + (end - start) * i / steps)),
        )
        for i in range(steps + 1)
    ]


def _stroke(draw, points, scale, width):
    """Stroke a polyline at `scale` with flat ends and rounded joints."""
    pts = [(round(x * scale), round(y * scale)) for x, y in points]
    draw.line(pts, fill=WHITE, width=int(round(width * scale)), joint="curve")


def draw_glyph(draw, s):
    """Draw the glyph at scale `s` (1 = 1024-space)."""
    left, top, right, bottom = BOX
    w = BOX_STROKE
    half = w / 2            # stroke centre line
    r = BOX_RADIUS - half   # centre-line corner radius
    x0, x1 = left + half, right - half
    y0, y1 = top + half, bottom - half
    open_x = right - BOX_RADIUS - CORNER_GAP   # top edge stops here
    open_y = top + BOX_RADIUS + CORNER_GAP     # right edge starts here

    # Window outline with the top-right corner open, drawn as two strokes so
    # the opening is a real end rather than a painted-over gap.
    _stroke(draw, [(x0 + r, y0), (open_x, y0)], s, w)
    path = [(x1, open_y)]
    path += _quadrant(x1 - r, y1 - r, r, 0, 90)      # bottom-right
    path += _quadrant(x0 + r, y1 - r, r, 90, 180)    # bottom-left
    path += _quadrant(x0 + r, y0 + r, r, 180, 270)   # top-left
    path.append((x0 + r, y0))
    _stroke(draw, path, s, w)

    # Arrow: shaft from inside the window, out through the opening, to the head.
    dx = ARROW_TIP[0] - ARROW_START[0]
    dy = ARROW_TIP[1] - ARROW_START[1]
    length = (dx * dx + dy * dy) ** 0.5
    ux, uy = dx / length, dy / length   # unit vector along the shaft
    nx, ny = -uy, ux                    # unit normal
    base_x = ARROW_TIP[0] - ux * ARROW_HEAD_LENGTH
    base_y = ARROW_TIP[1] - uy * ARROW_HEAD_LENGTH
    _stroke(draw, [(ARROW_START[0], ARROW_START[1]), (base_x, base_y)], s, ARROW_SHAFT)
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
