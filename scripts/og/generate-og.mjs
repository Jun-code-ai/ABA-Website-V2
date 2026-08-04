/**
 * OG image generator — og.png (1200×630) at repo root.
 *
 * Renders the brand canvas in Edge headless (via playwright-core) so text
 * uses the real brand fonts — Space Grotesk (variable TTF) + Instrument
 * Serif Italic (woff2) — at 2× supersample, then downscales with sharp
 * (lanczos3) for crispness. sharp/librsvg ignores embedded fonts and Edge
 * blocks file:// subresources, so the document, fonts and render are served
 * over a local node:http server (same-origin, no CORS).
 *
 * Design: docs/BUILD-PLAN.md §2 "Dark Luxury" tokens —
 * bg #05060a, purple #6f42d0, green #65ce7c, text #f4f2ff, text-2 #a09ab8;
 * serif-italic accent inside the geometric-sans headline (high-end move);
 * portrait tile with the 3D render (assets/img/render-090812.webp).
 * Hero stats per BUILD-PLAN §4.1: H1 2026, +175.2% best month, 50/50.
 *
 * Usage: node scripts/og/generate-og.mjs [out.png]
 */
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import {createRequire} from 'node:module';

// Reuse the V1 toolchain (playwright-core + sharp) via its node_modules —
// no package.json / no new dependencies in this repo.
const require = createRequire('C:/Users/2junf/Claude - ABA - Website - V1/scripts/og/generate-og.mjs');
const {chromium} = require('playwright-core');
const sharp = require('sharp');

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const FONT_GROTESK = path.join(ROOT, 'scripts', 'og', 'SpaceGrotesk-Variable.ttf');
const FONT_SERIF = path.join(ROOT, 'scripts', 'og', 'InstrumentSerif-Italic.woff2');
const RENDER = path.join(ROOT, 'assets', 'img', 'render-090812.webp');
const OUT = process.argv[2] ?? path.join(ROOT, 'og.png');

for (const [label, file] of [
  ['Space Grotesk', FONT_GROTESK],
  ['Instrument Serif', FONT_SERIF],
  ['render', RENDER]
]) {
  if (!fs.existsSync(file)) throw new Error(`${label} not found: ${file}`);
}

// Same-origin local server: page origin = server origin, fonts/img load clean.
const mime = {
  '/grotesk.ttf': 'font/ttf',
  '/serif.woff2': 'font/woff2',
  '/render.webp': 'image/webp'
};
const files = {
  '/grotesk.ttf': FONT_GROTESK,
  '/serif.woff2': FONT_SERIF,
  '/render.webp': RENDER
};
let pageHtml = '';
const server = http.createServer((req, res) => {
  if (req.url === '/') {
    res.writeHead(200, {'content-type': 'text/html; charset=utf-8'});
    res.end(pageHtml);
    return;
  }
  const file = files[req.url];
  if (!file) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, {'content-type': mime[req.url]});
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const {port} = server.address();
const base = `http://127.0.0.1:${port}`;

const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  @font-face {
    font-family: 'Space Grotesk';
    src: url('${base}/grotesk.ttf') format('truetype');
    font-weight: 300 700;
  }
  @font-face {
    font-family: 'Instrument Serif';
    src: url('${base}/serif.woff2') format('woff2');
    font-weight: 400;
    font-style: italic;
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: 1200px; height: 630px; overflow: hidden; }
  body {
    background: #05060a;
    font-family: 'Space Grotesk', sans-serif;
    position: relative;
    -webkit-font-smoothing: antialiased;
  }
  .glow-purple {
    position: absolute; right: -140px; top: -180px;
    width: 680px; height: 680px; border-radius: 50%;
    background: radial-gradient(circle, rgba(111,66,208,0.32) 0%, rgba(111,66,208,0.10) 45%, transparent 70%);
  }
  .glow-green {
    position: absolute; left: -160px; bottom: -200px;
    width: 600px; height: 600px; border-radius: 50%;
    background: radial-gradient(circle, rgba(101,206,124,0.09) 0%, transparent 65%);
  }
  .content {
    position: absolute; left: 64px; top: 0; height: 630px;
    display: flex; flex-direction: column; justify-content: center;
    width: 690px;
  }
  .eyebrow {
    align-self: flex-start; display: inline-flex; align-items: center; gap: 9px;
    border: 1px solid rgba(101,206,124,0.35); border-radius: 999px;
    padding: 7px 15px;
    font-size: 11px; font-weight: 500; letter-spacing: 0.2em; text-transform: uppercase;
    color: #65ce7c;
  }
  .eyebrow::before {
    content: ''; width: 6px; height: 6px; border-radius: 50%;
    background: #65ce7c; box-shadow: 0 0 8px rgba(101,206,124,0.8);
  }
  h1 {
    margin-top: 20px;
    font-family: 'Space Grotesk', sans-serif;
    font-size: 96px; font-weight: 600; letter-spacing: -0.03em; line-height: 1;
    color: #f4f2ff;
  }
  h1 .onl {
    font-family: 'Instrument Serif', serif; font-style: italic;
    font-weight: 400; letter-spacing: -0.01em;
    color: #6f42d0;
    text-shadow: 0 0 30px rgba(111,66,208,0.55);
  }
  .tagline {
    margin-top: 24px;
    font-size: 26px; font-weight: 400; line-height: 1.45;
    color: #a09ab8;
  }
  .tagline em {
    font-family: 'Instrument Serif', serif; font-style: italic;
    font-weight: 400; color: #f4f2ff;
  }
  .stats { margin-top: 32px; display: flex; gap: 14px; }
  .stat {
    border: 1px solid rgba(244,242,255,0.08);
    border-radius: 16px;
    background: rgba(255,255,255,0.03);
    padding: 14px 20px 15px;
    min-width: 200px;
  }
  .stat .label {
    font-size: 10.5px; font-weight: 500; letter-spacing: 0.18em; text-transform: uppercase;
    color: #a09ab8;
  }
  .stat .value {
    margin-top: 6px;
    font-size: 34px; font-weight: 600; letter-spacing: -0.02em; line-height: 1;
    color: #f4f2ff;
  }
  .stat .value.green { color: #65ce7c; }
  .stat .caption {
    margin-top: 5px;
    font-size: 12px; font-weight: 400; color: #a09ab8;
  }
  .tile-wrap { position: absolute; right: 28px; top: 50%; transform: translateY(-50%); }
  .tile-glow {
    position: absolute; inset: -60px; border-radius: 50%;
    background: radial-gradient(circle, rgba(111,66,208,0.38) 0%, transparent 65%);
    filter: blur(20px);
  }
  .tile {
    position: relative; width: 330px; height: 591px;
    border-radius: 28px; overflow: hidden;
    border: 1px solid rgba(244,242,255,0.12);
    box-shadow: inset 0 1px 1px rgba(255,255,255,0.10);
  }
  .tile img { width: 100%; height: 100%; object-fit: cover; display: block; }
</style>
</head>
<body>
  <div class="glow-purple"></div>
  <div class="glow-green"></div>
  <div class="content">
    <div class="eyebrow">Professional Trading Alliance</div>
    <h1>ABA<span class="onl">.onl</span></h1>
    <div class="tagline">Connecting Capital with<br>Professional Trading <em>Intelligence.</em></div>
    <div class="stats">
      <div class="stat">
        <div class="label">H1 2026</div>
        <div class="value green">+175.2%</div>
        <div class="caption">best month</div>
      </div>
      <div class="stat">
        <div class="label">Profit share</div>
        <div class="value">50 / 50</div>
        <div class="caption">capital provider / engine</div>
      </div>
    </div>
  </div>
  <div class="tile-wrap">
    <div class="tile-glow"></div>
    <div class="tile"><img src="${base}/render.webp"></div>
  </div>
</body>
</html>`;

const browser = await chromium.launch({channel: 'msedge', headless: true});
try {
  const page = await browser.newPage({
    viewport: {width: 1200, height: 630},
    deviceScaleFactor: 2
  });

  pageHtml = html;
  await page.goto(base + '/', {waitUntil: 'load'});
  await page.evaluate(() => document.fonts.ready);

  // Layout assertions — catch overflow/overlap before rendering.
  const m = await page.evaluate(() => {
    const rect = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return {x: r.x, y: r.y, w: r.width, h: r.height};
    };
    const img = document.querySelector('.tile img');
    return {
      scrollW: document.documentElement.scrollWidth,
      scrollH: document.documentElement.scrollHeight,
      h1: rect('h1'),
      tagline: rect('.tagline'),
      stats: rect('.stats'),
      tile: rect('.tile'),
      imgLoaded: img ? (img.naturalWidth > 0 && img.complete) : false,
      fonts: [...document.fonts].map((f) => `${f.family}:${f.weight}:${f.status}`)
    };
  });

  const assert = (cond, msg) => {
    if (!cond) throw new Error(`LAYOUT FAIL: ${msg}`);
  };
  assert(m.scrollW <= 1200 && m.scrollH <= 630, `canvas overflow ${m.scrollW}x${m.scrollH}`);
  assert(m.h1 && m.tagline && m.stats && m.tile, 'missing element');
  assert(m.imgLoaded, 'render image did not load');
  assert(m.h1.x + m.h1.w <= m.tile.x, `h1 overlaps tile (h1 right ${m.h1.x + m.h1.w}, tile left ${m.tile.x})`);
  assert(m.stats.y + m.stats.h <= 630, `stats below canvas (${m.stats.y + m.stats.h})`);
  assert(m.fonts.every((f) => f.includes('loaded')), `font not loaded: ${m.fonts.join(', ')}`);
  console.log('layout:', JSON.stringify(m));

  const png = await page.screenshot({type: 'png'});
  await sharp(png).resize(1200, 630, {kernel: 'lanczos3'}).png().toFile(OUT);
  console.log('wrote', OUT);
} finally {
  await browser.close();
  server.close();
}
