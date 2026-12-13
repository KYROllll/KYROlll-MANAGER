'use strict';

/**
 * Render the KYROlll MANAGER DMG background.
 *
 * The installer window is 660x520 pt with 96 pt icons: the app sits at
 * (180, 175) and the /Applications link at (480, 175), with the in-DMG
 * Terminal command sheet (Terminal Fix & Launch.txt) at (330, 330). No
 * launcher file ships in the DMG: a quarantined `.command` is what Gatekeeper
 * reports as damaged, so the first-launch fix lives inside the DMG itself.
 *
 * The plate IS the window bounds. electron-builder takes the DMG window size
 * from the background image, so this 660x520 canvas is the locked window: the
 * same pixels are the artwork and the frame, which is why every non-content
 * area below has to stay pure #000000 — a white band in the artwork is a white
 * band in the mounted window.
 *
 * This draws:
 *
 *   - a pure black plate (#000000, no gradient, no divider rule),
 *   - the authentic KYROlll MANAGER lockup at the top: the real KYROlll
 *     wordmark (src/assets/kyrolll-wordmark.svg) plus the tracked-out MANAGER
 *     set in the app's mono face, matching the app header one-to-one,
 *   - a crisp white dotted arrow between the two icon slots,
 *   - three short caption lines left of the command sheet: drag the app into
 *     Applications, open the in-DMG Terminal command sheet (pointed to by the
 *     arrow), and copy/run its Terminal command to clear the Gatekeeper block
 *     and launch KYROlll MANAGER,
 *   - the release line at the bottom: the KYROlll wordmark plus the current
 *     version only. The internal update generation is deliberately left out of
 *     the installer art.
 *
 * The vertical rhythm keeps Finder's icon labels clear of every text band and
 * leaves the title bar's height of slack at both the top and the bottom: logo
 * (46-77), icon row (127-253 including the app label), command sheet/caption
 * (282-408), release line (452-468) and a 52 pt bottom margin. That way no
 * copy or edge is clipped whether Finder anchors the plate at the top or the
 * bottom of the content view.
 *
 * It writes:
 *   build/dmg-background.png     (660x520, 1x)
 *   build/dmg-background@2x.png  (1320x1040, Retina)
 *
 * electron-builder combines the pair into a Retina TIFF via `tiffutil`, so the
 * black plate, arrow and wordmark stay crisp on every display.
 */

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

const ROOT = path.resolve(__dirname, '..');
const WORDMARK_SVG = path.join(ROOT, 'src', 'assets', 'kyrolll-wordmark.svg');
const WORDMARK_PNG = path.join(ROOT, 'src', 'assets', 'kyrolll-wordmark.png');
const OUT = path.join(ROOT, 'build', 'dmg-background.png');

const WIDTH = 660;
const HEIGHT = 520;
const LEFT_X = 180;
const RIGHT_X = 480;
const ICON_Y = 175;
const ICON_SIZE = 96;
const LOGO_Y = 46;
const LAUNCH_X = 330;
const LAUNCH_Y = 330;
const LAUNCH_SIZE = 96;
// The explanation sits left of the command sheet, right-aligned so its ragged
// edge faces the arrow, and the arrow points straight into the sheet tile.
const CAPTION_TOP = 288;
const CAPTION_RIGHT = 232;
const CAPTION_WIDTH = 190;
const ARROW_START = 238;
const ARROW_END = 267;
const ARROW_HEAD = 280;
const VERSION_Y = 452;

// Keep the artwork in step with the build: the DMG names the release it ships.
const pkg = require(path.join(ROOT, 'package.json'));
const VERSION = pkg.version;

// The command sheet that ships inside the DMG (see build.dmg.contents).
const LAUNCHER = 'Terminal Fix & Launch.txt';

// In-DMG instruction copy: drag the app to Applications, open the sheet, and
// copy/run its Terminal command to clear the Gatekeeper block and launch.
// Unblocks and launches KYROlll MANAGER.

/** Load the wordmark as a data URI; prefer the vector asset for crisp type. */
function wordmarkSource() {
  if (fs.existsSync(WORDMARK_SVG)) {
    const svg = fs.readFileSync(WORDMARK_SVG, 'utf8');
    return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  }
  return `data:image/png;base64,${fs.readFileSync(WORDMARK_PNG).toString('base64')}`;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function html(scale) {
  const wordmark = wordmarkSource();
  const px = (value) => `${value * scale}px`;
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body {
    width: ${px(WIDTH)}; height: ${px(HEIGHT)};
    background: #000000;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "SF Mono", Menlo, "Helvetica Neue", Arial, sans-serif;
    color: #ffffff;
  }
  .plate { position: relative; width: ${px(WIDTH)}; height: ${px(HEIGHT)}; background: #000000; }
  /* The brand lockup: KYROlll wordmark + tracked-out MANAGER in muted silver-gray
     on black, matching the brand logo. */
  .logo {
    position: absolute; left: 50%; top: ${px(LOGO_Y)};
    display: flex; align-items: center; gap: ${px(20)};
    transform: translateX(-50%);
  }
  .logo .wordmark { display: block; width: ${px(176)}; height: auto; }
  .logo .manager {
    font-family: "SF Mono", Menlo, ui-monospace, monospace;
    font-size: ${px(16)}; font-weight: 700; line-height: 1;
    letter-spacing: ${px(5.4)}; margin-right: ${px(-5.4)};
    text-transform: uppercase; color: #a8a8a8;
  }
  /* White dotted arrow, vertically centred on the two icon slots. */
  .arrow {
    position: absolute; top: ${px(ICON_Y - 2)};
    left: ${px(LEFT_X + ICON_SIZE / 2 + 20)};
    width: ${px(RIGHT_X - LEFT_X - ICON_SIZE - 40)};
    height: ${px(4)};
    background-image: linear-gradient(to right, #ffffff 55%, transparent 55%);
    background-size: ${px(16)} ${px(4)};
    background-repeat: repeat-x;
  }
  .arrow-head {
    position: absolute; top: ${px(ICON_Y - 9)};
    left: ${px(RIGHT_X - ICON_SIZE / 2 - 28)};
    width: ${px(16)}; height: ${px(16)};
    border-top: ${px(3)} solid #ffffff;
    border-right: ${px(3)} solid #ffffff;
    transform: rotate(45deg);
  }
  /* Short caption lines left of the command sheet: what to drag, the sheet's
     file name, that it holds the Terminal command, and the unblock case. Kept
     clear of the app label above and of the arrow. */
  .caption {
    position: absolute; top: ${px(CAPTION_TOP)};
    right: ${px(WIDTH - CAPTION_RIGHT)}; width: ${px(CAPTION_WIDTH)};
    text-align: right;
    font-size: ${px(11)}; line-height: ${px(20)};
    letter-spacing: ${px(0.1)};
    color: #b8b8b8; white-space: nowrap;
  }
  .caption .file { color: #ffffff; font-weight: 600; }
  .caption .line { display: block; }
  /* Small solid arrow from the caption into the command sheet: shaft plus a
     triangular head, vertically centred on the sheet tile. */
  .pointer {
    position: absolute; top: ${px(LAUNCH_Y - 2)};
    left: ${px(ARROW_START)}; width: ${px(ARROW_END - ARROW_START)};
    height: ${px(4)}; background: #ffffff; border-radius: ${px(2)};
  }
  .pointer-head {
    position: absolute; top: ${px(LAUNCH_Y - 8)};
    left: ${px(ARROW_END)};
    width: 0; height: 0;
    border-top: ${px(8)} solid transparent;
    border-bottom: ${px(8)} solid transparent;
    border-left: ${px(ARROW_HEAD - ARROW_END)} solid #ffffff;
  }
  .version {
    position: absolute; left: 50%; top: ${px(VERSION_Y)};
    display: flex; align-items: center; gap: ${px(8)};
    height: ${px(16)};
    transform: translateX(-50%);
  }
  .version img { display: block; width: ${px(74)}; height: auto; }
  .version .manager {
    font-family: "SF Mono", Menlo, ui-monospace, monospace;
    font-size: ${px(9)}; font-weight: 700; line-height: 1;
    letter-spacing: ${px(1.4)}; margin-right: ${px(-1.4)};
    text-transform: uppercase; color: #a8a8a8;
  }
  .version .release {
    font-family: "SF Mono", Menlo, ui-monospace, monospace;
    font-size: ${px(9)}; letter-spacing: ${px(1.4)};
    color: #9a9a9a; line-height: 1;
  }
</style>
</head>
<body>
  <div class="plate">
    <div class="logo">
      <img class="wordmark" src="${wordmark}" alt="KYROlll" />
      <span class="manager">MANAGER</span>
    </div>
    <div class="arrow"></div>
    <div class="arrow-head"></div>
    <div class="caption">
      <span class="line">Drag KYROlll MANAGER to Applications.</span>
      <span class="line file">${escapeHtml(LAUNCHER)}</span>
      <span class="line">Open it; copy/run its Terminal command.</span>
      <span class="line">Unblocks and launches the app.</span>
    </div>
    <div class="pointer"></div>
    <div class="pointer-head"></div>
    <div class="version">
      <img src="${wordmark}" alt="KYROlll" />
      <span class="manager">MANAGER</span>
      <span class="release">v${escapeHtml(VERSION)}</span>
    </div>
  </div>
</body>
</html>`;
}

async function capture(scale) {
  const width = WIDTH * scale;
  const height = HEIGHT * scale;
  const win = new BrowserWindow({
    width,
    height,
    show: false,
    frame: false,
    useContentSize: true,
    backgroundColor: '#000000',
    webPreferences: { offscreen: true, contextIsolation: true, nodeIntegration: false },
  });
  win.webContents.setZoomFactor(1);
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html(scale)));
  await new Promise((resolve) => setTimeout(resolve, 350));
  const image = await win.webContents.capturePage({ x: 0, y: 0, width, height });
  win.destroy();
  return image;
}

async function main() {
  await app.whenReady();

  // Render the plate at 2x CSS pixels. `capturePage` may already return a
  // higher device-pixel image on a Retina host, so normalise to the exact
  // Retina size before downscaling the 1x plate from it.
  const captured = await capture(2);
  const retina = captured.resize({ width: WIDTH * 2, height: HEIGHT * 2, quality: 'best' });
  const retinaSize = retina.getSize();
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT.replace(/\.png$/, '@2x.png'), retina.toPNG());
  console.log(`wrote build/dmg-background@2x.png (${retinaSize.width}x${retinaSize.height})`);

  const standard = retina.resize({ width: WIDTH, height: HEIGHT, quality: 'best' });
  fs.writeFileSync(OUT, standard.toPNG());
  const size = standard.getSize();
  console.log(`wrote build/dmg-background.png (${size.width}x${size.height})`);
  console.log(`version v${VERSION} · command sheet ${LAUNCHER}`);

  app.quit();
}

main().catch((err) => {
  console.error(err);
  app.quit();
  process.exitCode = 1;
});
