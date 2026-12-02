'use strict';

/**
 * Render the KYROlll MANAGER DMG background.
 *
 * The installer window is 660x520 pt: the app icon sits at (180, 180), the
 * /Applications link at (480, 180), and the bundled helper script
 * `Open KYROlll MANAGER.command` at (330, 320). This draws:
 *
 *   - a pure black plate (#000000, no gradient, no divider rule),
 *   - the authentic KYROlll wordmark (src/assets/kyrolll-wordmark.svg) at the
 *     top, so the installer uses the real brand mark rather than a look-alike
 *     system font,
 *   - a crisp white dotted arrow between the two icon slots,
 *   - two short instruction lines that point at the double-clickable helper and
 *     at the Terminal one-liner (also in docs/INSTALL.md and kyrolll.store),
 *   - the same Terminal one-liner in a centred pill, so it can be retyped
 *     without hunting for it, and
 *   - the release line at the bottom: the KYROlll wordmark plus the current
 *     version only (`v1.0.3`). The internal update generation is deliberately
 *     left out of the installer art.
 *
 * It writes:
 *   build/dmg-background.png     (660x520, 1x)
 *   build/dmg-background@2x.png  (1320x1040, Retina)
 *
 * electron-builder combines the pair into a Retina TIFF via `tiffutil`, so the
 * black plate, arrow, wordmark and Terminal line stay crisp on every display.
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
const ICON_Y = 180;
const ICON_SIZE = 128;

// Keep the artwork in step with the build: the DMG names the release it ships.
const pkg = require(path.join(ROOT, 'package.json'));
const VERSION = pkg.version;

// The helper script that ships inside the DMG (see build.dmg.contents).
const HELPER_SCRIPT = 'Open KYROlll MANAGER.command';

// The exact command from docs/INSTALL.md — one short line, copy/paste ready.
const TERMINAL_COMMAND = 'xattr -dr com.apple.quarantine /Applications/KYROlll*';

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
    position: absolute; left: 50%; top: ${px(46)};
    width: ${px(228)}; height: auto; display: block;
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
  /* One compact footer: instructions, command, release line. Everything sits
     inside the window, so nothing is clipped or needs scrolling. */
  .footer {
    position: absolute; left: 0; right: 0; bottom: ${px(16)};
    display: flex; flex-direction: column; align-items: center;
    gap: ${px(10)};
  }
  .hint {
    font-size: ${px(10)}; line-height: ${px(13)};
    letter-spacing: ${px(0.15)};
    color: #b3b3b3; white-space: nowrap;
  }
  .hint .file { color: #ffffff; font-weight: 600; }
  .command {
    display: flex; align-items: center;
    padding: ${px(7)} ${px(18)};
    border: ${px(1)} solid rgba(255, 255, 255, 0.26);
    border-radius: ${px(6)};
    background: rgba(255, 255, 255, 0.05);
  }
  .command code {
    font-family: "SF Mono", "Menlo", "Monaco", ui-monospace, monospace;
    font-size: ${px(10.5)}; line-height: ${px(16)};
    letter-spacing: 0;
    color: #ffffff; white-space: pre;
  }
  .version {
    display: flex; align-items: center; gap: ${px(8)};
    height: ${px(14)};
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
    <div class="footer">
      <div class="hint">Blocked after install? Double-click <span class="file">${escapeHtml(HELPER_SCRIPT)}</span> to clear it and open the app.</div>
      <div class="hint">Or paste the command below — it is also at kyrolll.store / docs/INSTALL.md.</div>
      <div class="command"><code>${escapeHtml(TERMINAL_COMMAND)}</code></div>
      <div class="version">
        <img src="${wordmark}" alt="KYROlll" />
        <span class="release">v${escapeHtml(VERSION)}</span>
      </div>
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
  console.log(`version ${VERSION} · helper ${HELPER_SCRIPT} · terminal command ${TERMINAL_COMMAND.length} chars`);

  app.quit();
}

main().catch((err) => {
  console.error(err);
  app.quit();
  process.exitCode = 1;
});
