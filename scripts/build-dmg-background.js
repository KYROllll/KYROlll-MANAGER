'use strict';

/**
 * Render the KYROlll MANAGER DMG background.
 *
 * The installer window is 660x480 pt with 96 pt icons: the app sits at
 * (180, 155), the /Applications link at (480, 155), and the bundled launch
 * button `Open KYROlll MANAGER.app` at (330, 285). This draws:
 *
 *   - a pure black plate (#000000, no gradient, no divider rule),
 *   - the authentic KYROlll wordmark (src/assets/kyrolll-wordmark.svg) at the
 *     top, so the installer uses the real brand mark rather than a look-alike
 *     system font,
 *   - a crisp white dotted arrow between the two top icon slots,
 *   - one short caption under the launch button for the case where macOS
 *     blocks the first launch — no Terminal command, the button does that work,
 *   - the release line at the bottom: the KYROlll wordmark plus the current
 *     version only. The internal update generation is deliberately left out of
 *     the installer art.
 *
 * The vertical rhythm keeps Finder's icon labels clear of every text band:
 * brand (42-72), icon row (107-223 including the app label), launch button
 * (237-357 including its label), caption (388-404), release line (440-454).
 * Everything is inside the window, so nothing is clipped and the DMG never
 * needs scrolling.
 *
 * It writes:
 *   build/dmg-background.png     (660x480, 1x)
 *   build/dmg-background@2x.png  (1320x960, Retina)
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
const HEIGHT = 480;
const LEFT_X = 180;
const RIGHT_X = 480;
const ICON_Y = 155;
const ICON_SIZE = 96;
const CAPTION_Y = 388;
const VERSION_Y = 440;

// Keep the artwork in step with the build: the DMG names the release it ships.
const pkg = require(path.join(ROOT, 'package.json'));
const VERSION = pkg.version;

// The launch button that ships inside the DMG (see build.dmg.contents).
const LAUNCHER = 'Open KYROlll MANAGER.app';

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
    font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
    color: #ffffff;
  }
  .plate { position: relative; width: ${px(WIDTH)}; height: ${px(HEIGHT)}; background: #000000; }
  .wordmark {
    position: absolute; left: 50%; top: ${px(42)};
    width: ${px(200)}; height: auto; display: block;
    transform: translateX(-50%);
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
  /* Two text elements only: the caption under the launch button, and the
     release line. Both sit below Finder's icon labels, so no label can ever
     cover them. */
  .caption {
    position: absolute; left: 0; right: 0; top: ${px(CAPTION_Y)};
    text-align: center;
    font-size: ${px(11)}; line-height: ${px(16)};
    letter-spacing: ${px(0.1)};
    color: #b8b8b8; white-space: nowrap;
  }
  .caption .file { color: #ffffff; font-weight: 600; }
  .version {
    position: absolute; left: 50%; top: ${px(VERSION_Y)};
    display: flex; align-items: center; gap: ${px(8)};
    height: ${px(14)};
    transform: translateX(-50%);
  }
  .version img { display: block; width: ${px(74)}; height: auto; }
  .version .release {
    font-size: ${px(9)}; letter-spacing: ${px(1.4)};
    color: #9a9a9a; line-height: 1;
  }
</style>
</head>
<body>
  <div class="plate">
    <img class="wordmark" src="${wordmark}" alt="KYROlll" />
    <div class="arrow"></div>
    <div class="arrow-head"></div>
    <div class="caption">Blocked on first launch? Click <span class="file">${escapeHtml(LAUNCHER)}</span> — it clears it and starts the app.</div>
    <div class="version">
      <img src="${wordmark}" alt="KYROlll" />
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
  console.log(`version v${VERSION} · launch button ${LAUNCHER}`);

  app.quit();
}

main().catch((err) => {
  console.error(err);
  app.quit();
  process.exitCode = 1;
});
