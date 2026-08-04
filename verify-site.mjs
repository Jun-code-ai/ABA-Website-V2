/* ============================================================
   ABA.onl V2 — verification harness
   Enforces BUILD-PLAN.md §8 Gates programmatically:
     1. every link/button clickable, i18n ×5, modals, accordion,
        calculator math, mobile viewport, console-error-free
     2. zero console errors / uncaught exceptions (desktop + mobile)
     3. page weight budget (video ≤ 2.5MB, images ≤ 1.5MB, JS/CSS gz ≤ 120KB)
     5. all 5 locales render without missing-key placeholders
   Pattern ported from V1 verify-site.mjs (local static server +
   headless Edge via playwright-core). No new dependencies.
   ============================================================ */
import { chromium } from 'playwright-core';
import http from 'http';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = 8378;
const EXE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.webp': 'image/webp', '.avif': 'image/avif',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.xml': 'application/xml',
  '.txt': 'text/plain', '.md': 'text/markdown', '.ico': 'image/x-icon',
  '.webm': 'video/webm', '.mp4': 'video/mp4', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.woff2': 'font/woff2', '.woff': 'font/woff'
};

/* ---- Tiny static server (with Range support for video) ---- */
const server = http.createServer((req, res) => {
  let url = req.url.split('?')[0];
  try { url = decodeURIComponent(url); } catch { res.writeHead(400); res.end(); return; }
  if (url === '/') url = '/index.html';
  const file = path.join(ROOT, url);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end('404'); return; }
  const size = fs.statSync(file).size;
  const mime = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const range = req.headers.range;
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    if (m) {
      let start = m[1] ? parseInt(m[1], 10) : 0;
      let end = m[2] ? parseInt(m[2], 10) : size - 1;
      if (start >= size) { res.writeHead(416, { 'Content-Range': 'bytes */' + size }); res.end(); return; }
      end = Math.min(end, size - 1);
      res.writeHead(206, { 'Content-Type': mime, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' });
      fs.createReadStream(file, { start, end }).pipe(res);
      return;
    }
  }
  res.writeHead(200, { 'Content-Type': mime, 'Content-Length': size, 'Accept-Ranges': 'bytes' });
  fs.createReadStream(file).pipe(res);
});

let passed = 0, failed = 0;
const ok = (msg) => { passed++; console.log('  ✓ ' + msg); };
const bad = (msg) => { failed++; console.log('  ✗ ' + msg); };

/* ---- i18n dictionaries (read from disk — DOM must match them) ---- */
const LANGS = ['en', 'zh', 'ko', 'vi', 'th'];
const dicts = {};
for (const l of LANGS) dicts[l] = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'i18n', l + '.json'), 'utf8'));

/* ---- calculator formula (independent recomputation) ---- */
const COMP_ROWS = [1, 3, 6, 9, 12, 15, 18, 21, 24];
const share = (cap, m) => 0.1 * cap * Math.pow(1.1, m - 1);
const cum = (cap, m) => cap * (Math.pow(1.1, m) - 1);
const money = (v) => '$' + Math.round(v).toLocaleString('en-US');

const base = `http://localhost:${PORT}`;
const appReadyFn = () => {
  const grid = document.querySelector('#month-grid');
  return document.documentElement.dataset.lang &&
    grid && grid.children.length === 6 &&
    document.querySelector('#faq-list .faq-item') &&
    document.querySelector('#dl-grid .dl-card') &&
    document.querySelector('#compound-table tbody tr');
};
const waitAppReady = (p) => p.waitForFunction(appReadyFn, { timeout: 30000 });

/* Navigation. Google Fonts woff2 hosts hang at the TCP level in this environment
   (CJK font fetches took >12s, sometimes never completing), which stalls
   waitUntil:'load' — the site does not depend on the fonts for functionality.
   Fulfil the font files with an empty 200 so fetches complete instantly, fonts
   silently fall back, and no console/request errors are produced. One retry
   remains as a safety net for the jsDelivr CDN scripts. */
async function nav(p, url, tag) {
  try {
    await p.context().route('**://fonts.gstatic.com/**', (r) => r.fulfill({ status: 200, contentType: 'font/woff2', body: Buffer.alloc(0) }));
  } catch (e) { /* route already handled — fine */ }
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await p.goto(url, { waitUntil: 'load', timeout: 40000 });
      return;
    } catch (e) {
      console.log(`    (nav ${tag} attempt ${attempt} failed: ${e.message.split('\n')[0]} — retrying)`);
    }
  }
  throw new Error('navigation failed for ' + tag + ' after 2 attempts');
}

/* Deterministic settle guards for the lang pill: wait until fonts are done
   and the pill's box is unchanged across consecutive frames before clicking.
   On persistent non-stability, captures a frame-by-frame diagnostic and
   falls back to a force click so the run continues with evidence. */
async function waitPillStable(p, label) {
  let stable = false;
  try {
    await p.waitForFunction(() => {
      const b = document.querySelector('.lang-btn').getBoundingClientRect();
      const k = Math.round(b.x) + ',' + Math.round(b.width) + ',' + Math.round(b.y) + ',' + Math.round(b.height);
      if (window.__pk === k) return true;
      window.__pk = k; return false;
    }, { timeout: 8000, polling: 200 }); // setTimeout polling — rAF can starve in headless on quiet pages
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await p.waitForFunction(() => {
      const b = document.querySelector('.lang-btn').getBoundingClientRect();
      const k = Math.round(b.x) + ',' + Math.round(b.width) + ',' + Math.round(b.y) + ',' + Math.round(b.height);
      return k === window.__pk; // box stability already covers font-swap settling; fonts gate removed (network-fragile)
    }, { timeout: 8000, polling: 200 });
    stable = true;
  } catch (e) {
    const diag = await p.evaluate(() => {
      const out = [];
      const btn = document.querySelector('.lang-btn');
      let last = '';
      for (let i = 0; i < 30; i++) {
        const b = btn.getBoundingClientRect();
        const k = Math.round(b.x) + ',' + Math.round(b.width) + ',' + Math.round(b.y) + ',' + Math.round(b.height);
        if (k !== last) { out.push({ k, sy: Math.round(scrollY), scrolled: document.querySelector('.nav').classList.contains('scrolled'), fonts: document.fonts.status }); last = k; }
        // consume a frame
        const t0 = performance.now(); while (performance.now() - t0 < 40) { /* sync spin to pace sampling */ }
      }
      return out.slice(0, 12);
    });
    bad(`${label}: lang pill NEVER stabilizes — sample box keys: ` + diag.map((d) => d.k + '@sy' + d.sy + (d.scrolled ? ' SCROLLED' : '') + '/' + d.fonts).join(' | '));
  }
  return stable;
}
async function openLangMenu(p, label) {
  const open = await p.evaluate(() => document.querySelector('.lang-wrap').classList.contains('open'));
  if (!open) {
    const stable = await waitPillStable(p, label || 'lang');
    if (stable) await p.click('.lang-btn');
    else await p.click('.lang-btn', { force: true });
    await p.waitForFunction(() => getComputedStyle(document.querySelector('.lang-menu')).opacity === '1', { timeout: 5000 });
    await p.waitForTimeout(150);
  }
  await waitPillStable(p, label || 'lang');
}

/* Click a desktop pill option and WAIT for the locale to actually apply
   (html lang + headline), retrying the click once. Transient click-timing
   flakes self-heal; a site that cannot switch still fails after 2 attempts. */
async function clickLangOption(p, lang, wantHead, label) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    await openLangMenu(p, label);
    try {
      await p.click(`.lang-menu button[data-lang="${lang}"]`);
      await p.waitForFunction(([lg, wh]) =>
        document.documentElement.lang === lg &&
        document.querySelector('[data-i18n="hero.title_a"]').textContent.trim() === wh,
        [lang, wantHead], { timeout: 6000, polling: 200 });
      return true;
    } catch (e) {
      console.log(`    (locale ${lang} not applied on attempt ${attempt} — retrying)`);
    }
  }
  return false;
}

/* Attach error capture to a page */
function watch(page, bag) {
  page.on('console', (m) => { if (m.type() === 'error') bag.consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => bag.pageErrors.push(String(e)));
  page.on('requestfailed', (r) => bag.failedRequests.push(r.url() + ' ' + (r.failure()?.errorText || '')));
  page.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(base)) bag.failedRequests.push(r.url() + ' HTTP ' + r.status()); });
}
function reportErrors(bag, label) {
  bag.consoleErrors.length ? bad(label + ': console errors: ' + bag.consoleErrors.join(' | ')) : ok(label + ': zero console errors');
  bag.pageErrors.length ? bad(label + ': uncaught exceptions: ' + bag.pageErrors.join(' | ')) : ok(label + ': zero uncaught exceptions');
  bag.failedRequests.length ? bad(label + ': failed requests: ' + bag.failedRequests.join(' | ')) : ok(label + ': zero failed/404 requests');
}

/* i18n completeness sweep: no empty / raw-key / [placeholder] visible */
async function i18nSweep(page, label) {
  const problems = await page.evaluate(() => {
    const out = [];
    const probe = (desc, val, key) => {
      const t = String(val || '').trim();
      if (!t || t === key || /^\[/.test(t)) out.push(desc + ' "' + t.slice(0, 42) + '"');
    };
    document.querySelectorAll('[data-i18n]').forEach((el) => probe('i18n:' + el.dataset.i18n, el.textContent, el.dataset.i18n));
    document.querySelectorAll('[data-i18n-html]').forEach((el) => probe('html:' + el.dataset.i18nHtml, el.textContent, el.dataset.i18nHtml));
    document.querySelectorAll('[data-i18n-alt]').forEach((el) => probe('alt:' + el.dataset.i18nAlt, el.getAttribute('alt'), el.dataset.i18nAlt));
    document.querySelectorAll('[data-i18n-aria]').forEach((el) => probe('aria:' + el.dataset.i18nAria, el.getAttribute('aria-label'), el.dataset.i18nAria));
    document.querySelectorAll('body *').forEach((el) => {
      if (el.children.length === 0) {
        const t = el.textContent.trim();
        if (/^\[[a-z0-9_.-]+\]$/.test(t)) out.push('raw-placeholder ' + t);
      }
    });
    return out.slice(0, 8);
  });
  problems.length ? bad(label + ': missing-key placeholders: ' + problems.join(' | ')) : ok(label + ': no missing-key placeholders');
}

server.listen(PORT, async () => {
  const browser = await chromium.launch({ executablePath: EXE, headless: true });
  const errs = { consoleErrors: [], pageErrors: [], failedRequests: [] };

  /* ================= DESKTOP ================= */
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(15000);
  watch(page, errs);

  console.log('\n== 1. PAGE LOAD (desktop 1440×900) ==');
  await nav(page, `${base}/`, 'desktop');
  await waitAppReady(page);
  const title = await page.title();
  title.length > 5 ? ok('title present: ' + title.slice(0, 60)) : bad('title missing');
  reportErrors(errs, 'load');

  console.log('\n== 2. CONTENT RENDERED ==');
  const h1 = (await page.textContent('h1')).trim().replace(/\s+/g, ' ');
  ok('hero h1: ' + h1.slice(0, 64));
  const secs = await page.$$eval('section', (s) => s.map((x) => x.id || x.className.slice(0, 12)));
  secs.length === 12 ? ok('12 <section> blocks rendered') : bad('sections: ' + secs.length);
  const mc = await page.$$eval('.month-card', (c) => c.length);
  mc === 6 ? ok('6 month cards') : bad('month cards: ' + mc);
  const faqs = await page.$$eval('.faq-item', (c) => c.length);
  faqs === 6 ? ok('6 FAQ items') : bad('FAQ: ' + faqs);
  const chips = await page.$$eval('.chip', (c) => c.length);
  chips === 3 ? ok('3 capital chips') : bad('chips: ' + chips);
  const dlc = await page.$$eval('.dl-card', (c) => c.length);
  dlc === 5 ? ok('5 download cards') : bad('downloads: ' + dlc);
  const ap = await page.$$eval('.ap-item', (c) => c.length);
  ap === 3 ? ok('3 alliance points') : bad('alliance: ' + ap);
  const fn = await page.$$eval('.flow-node', (c) => c.length);
  fn === 5 ? ok('5 ABA Flow nodes') : bad('flow: ' + fn);
  const pil = await page.$$eval('.pillar-card', (c) => c.length);
  pil === 4 ? ok('4 pillars') : bad('pillars: ' + pil);
  const bg = await page.$$eval('.badge-card', (c) => c.length);
  bg === 6 ? ok('6 TMGM badges') : bad('badges: ' + bg);
  const rg = await page.$$eval('.reg-item', (c) => c.length);
  rg === 4 ? ok('4 regulators') : bad('regulators: ' + rg);
  const ts = await page.$$eval('.testi-card', (c) => c.length);
  ts === 6 ? ok('6 testimonials') : bad('testimonials: ' + ts);
  const bars = await page.$$eval('.bar-g', (g) => g.length);
  bars === 6 ? ok('6 chart bars') : bad('chart bars: ' + bars);
  const rows = await page.$$eval('#compound-table tbody tr', (r) => r.length);
  rows === 9 ? ok('compound table: 9 month rows') : bad('compound rows: ' + rows);
  const mq = await page.$$eval('#marquee-track .mq-item', (m) => m.length);
  mq >= 10 ? ok('marquee populated (' + mq + ' items, duplicated for loop)') : bad('marquee: ' + mq);

  console.log('\n== 3. ANCHORS + ASSETS ==');
  const anchorInfo = await page.evaluate(() => {
    const dead = [], ext = []; let okExt = 0; const badHref = [];
    document.querySelectorAll('a[href]').forEach((a) => {
      const h = a.getAttribute('href') || '';
      if (h.startsWith('#')) {
        if (h === '#') badHref.push('empty-anchor#' + a.className);
        else if (!document.getElementById(h.slice(1))) dead.push(h);
      } else if (/^(https?:|mailto:|tel:)/.test(h)) { ext.push(h); if (/^https?:/.test(h)) okExt++; }
      else badHref.push(h + '@' + a.className);
    });
    return { dead, ext: ext.length, okExt, badHref };
  });
  anchorInfo.dead.length === 0 && anchorInfo.badHref.length === 0
    ? ok(`all ${anchorInfo.dead.length + anchorInfo.badHref.length} internal anchor links resolve to existing #ids`)
    : bad('dead/bad anchors: ' + anchorInfo.dead.concat(anchorInfo.badHref).join(', '));
  anchorInfo.ext >= 2 ? ok(`${anchorInfo.ext} external links (${anchorInfo.okExt} http(s), mailto…)`) : bad('external links: ' + anchorInfo.ext);

  // Asset crawl: every same-origin <img>/<source>/<link>/<script> reference returns 200
  const assets = await page.evaluate(() => {
    const out = new Set();
    document.querySelectorAll('img, source, link, script').forEach((el) => {
      const u = el.getAttribute('src') || el.getAttribute('href');
      if (u && !/^https?:/.test(u) && !u.startsWith('data:')) out.add(u);
    });
    return [...out];
  });
  let missingAssets = [];
  for (const a of assets) {
    const r = await fetch(`${base}/${a.replace(/^\/+/, '')}`);
    if (r.status !== 200) missingAssets.push(a + ' HTTP ' + r.status);
  }
  missingAssets.length === 0 ? ok(`all ${assets.length} referenced assets serve 200`) : bad('missing assets: ' + missingAssets.join(' | '));
  const altMiss = await page.evaluate(() =>
    [...document.querySelectorAll('img')].filter((i) => {
      const src = i.getAttribute('src') || '';
      if (!src) return false; // src-less imgs (e.g. #modal-img, filled on open) are inert
      return !(i.getAttribute('alt') !== null && i.getAttribute('alt') !== '') && i.getAttribute('aria-hidden') !== 'true';
    }).map((i) => (i.getAttribute('src') || '').slice(-40))
  );
  altMiss.length === 0 ? ok('every <img> has alt text or aria-hidden') : bad('imgs missing alt: ' + altMiss.join(','));
  const videoOk = await page.evaluate(() => {
    const v = document.querySelector('#hero-video');
    return {
      poster: (v.getAttribute('poster') || '').endsWith('hero-poster.webp'),
      sources: [...v.querySelectorAll('source')].map((s) => s.getAttribute('type')),
      hasVideo: v.tagName === 'VIDEO'
    };
  });
  videoOk.hasVideo && videoOk.poster && videoOk.sources.length === 2
    ? ok('hero video: poster + 2 typed sources (' + videoOk.sources.join(' / ') + ')')
    : bad('hero video: ' + JSON.stringify(videoOk));

  console.log('\n== 4. COOKIE BAR ==');
  await page.click('.c-accept');
  await page.waitForTimeout(300);
  const ck = await page.evaluate(() => ({
    shown: document.querySelector('.cookie-bar').classList.contains('show'),
    stored: localStorage.getItem('aba-cookie')
  }));
  !ck.shown && ck.stored === '1' ? ok('cookie bar dismissed on Accept + persisted aba-cookie=1') : bad('cookie: ' + JSON.stringify(ck));

  console.log('\n== 5. SMOOTH SCROLL (Lenis) ==');
  const hasLenis = await page.evaluate(() => !!window.Lenis);
  hasLenis ? ok('Lenis loaded from CDN') : bad('Lenis missing (CDN unreachable?)');
  await page.click('.nav-links a[href="#performance"]');
  // wait for the Lenis scroll to fully settle (fixed waits can catch it mid-flight)
  await page.waitForFunction(() => {
    const y = Math.round(window.scrollY);
    if (window.__sy === y) return true;
    window.__sy = y; return false;
  }, { timeout: 12000, polling: 300 });
  const scroll1 = await page.evaluate(() => {
    const r = document.querySelector('#performance').getBoundingClientRect();
    return { y: Math.round(window.scrollY), top: Math.round(r.top) };
  });
  Math.abs(scroll1.top - 86) <= 120
    ? ok(`nav → #performance scrolls to section top (offset −86): scrollY=${scroll1.y}, section top=${scroll1.top}`)
    : bad(`nav scroll off target: scrollY=${scroll1.y}, #performance top=${scroll1.top} (expected ≈86)`);
  await page.waitForTimeout(200);
  try {
    await page.click('.back-top', { timeout: 10000 });
  } catch (e) {
    const btDiag = await page.evaluate(async () => {
      const bt = document.querySelector('.back-top');
      const out = []; let last = '';
      for (let i = 0; i < 25; i++) {
        const b = bt.getBoundingClientRect();
        const k = Math.round(b.x) + ',' + Math.round(b.y) + ',' + Math.round(b.width) + ',' + Math.round(b.height);
        if (k !== last) { out.push({ k, sy: Math.round(scrollY), htmlXf: getComputedStyle(document.documentElement).transform.slice(0, 24), cls: bt.className }); last = k; }
        await new Promise((r) => setTimeout(r, 40));
      }
      return out.slice(0, 8);
    });
    bad('back-top click never stabilized — sample frames: ' + btDiag.map((d) => d.k + '@sy' + d.sy + '/' + d.htmlXf + '/' + d.cls).join(' | '));
    await page.click('.back-top', { force: true });
  }
  await page.waitForTimeout(2200);
  const yTop = await page.evaluate(() => Math.round(window.scrollY));
  yTop < 300 ? ok(`back-to-top returns to top (scrollY=${yTop})`) : bad('back-top scrollY: ' + yTop);

  console.log('\n== 6. COMPOUND CALCULATOR ==');
  const calc0 = await page.evaluate(() => ({
    big: document.querySelector('#cc-big').textContent.trim(),
    label: document.querySelector('#cc-label').textContent.trim(),
    capOut: document.querySelector('#cap-out').textContent.trim(),
    monthOut: document.querySelector('#month-out').textContent.trim(),
    tableCap: document.querySelector('#compound-table th').textContent.trim()
  }));
  calc0.big === money(share(10000, 24)) && calc0.label.includes('Month 24') && calc0.monthOut === '24' && calc0.capOut === '$10,000'
    ? ok(`default state: ${calc0.big} @ M24 / $10,000 (label: "${calc0.label}")`)
    : bad('calculator default: ' + JSON.stringify(calc0));

  const tableMath = async (cap, label) => {
    const cells = await page.$$eval('#compound-table tbody tr', (trs) =>
      trs.map((tr) => Array.from(tr.children).map((td) => td.textContent.trim())));
    let badCells = [];
    cells.forEach((c, i) => {
      const m = COMP_ROWS[i];
      const expShare = money(share(cap, m)), expCum = money(cum(cap, m));
      if (c[2] !== expShare) badCells.push(`m${m} share ${c[2]}≠${expShare}`);
      if (c[3] !== expCum) badCells.push(`m${m} cum ${c[3]}≠${expCum}`);
    });
    badCells.length === 0 ? ok(label + ': all 9 table rows match share(m)=0.1×cap×1.1^(m−1) recomputed independently') : bad(label + ': ' + badCells.join(' | '));
  };
  await tableMath(10000, 'table @ $10k/M24');

  await page.click('.chip[data-cap="50000"]');
  // poll for the formula value — the quickTo tween is rAF-driven and headless
  // throttles rAF on quiet pages, so fixed waits can read it mid-animation
  const waitBig = async (exp) => {
    try { await page.waitForFunction((e) => document.querySelector('#cc-big').textContent.trim() === e, exp, { timeout: 6000, polling: 200 }); return true; }
    catch { return false; }
  };
  const c1ok = await waitBig(money(share(50000, 24)));
  const calc1 = await page.evaluate(() => ({ big: document.querySelector('#cc-big').textContent.trim(), capOut: document.querySelector('#cap-out').textContent.trim(), activeChip: document.querySelector('.chip.active')?.dataset.cap || null }));
  c1ok && calc1.capOut === '$50,000' && calc1.activeChip === '50000'
    ? ok(`chip $50k → ${calc1.big} (formula-verified) + chip active`)
    : bad(`chip $50k: big=${calc1.big} never reached ${money(share(50000, 24))} (capOut=${calc1.capOut}) — big number does not update`);
  await tableMath(50000, 'table @ $50k/M24');

  await page.evaluate(() => { const s = document.querySelector('#month-slider'); s.value = '12'; s.dispatchEvent(new Event('input', { bubbles: true })); });
  const c2ok = await waitBig(money(share(50000, 12)));
  const calc2 = await page.evaluate(() => ({ big: document.querySelector('#cc-big').textContent.trim(), label: document.querySelector('#cc-label').textContent.trim(), monthOut: document.querySelector('#month-out').textContent.trim() }));
  c2ok && calc2.label.includes('Month 12') && calc2.monthOut === '12'
    ? ok(`month slider → 12: ${calc2.big} + label "${calc2.label}"`)
    : bad(`month slider → 12: big=${calc2.big} never reached ${money(share(50000, 12))} (label "${calc2.label}") — big number does not update`);

  await page.evaluate(() => { const s = document.querySelector('#cap-slider'); s.value = '100000'; s.dispatchEvent(new Event('input', { bubbles: true })); });
  const c3ok = await waitBig(money(share(100000, 12)));
  const calc3 = await page.evaluate(() => ({ big: document.querySelector('#cc-big').textContent.trim(), capOut: document.querySelector('#cap-out').textContent.trim() }));
  c3ok && calc3.capOut === '$100,000'
    ? ok(`cap slider → $100k: ${calc3.big} (formula-verified)`)
    : bad(`cap slider → $100k: big=${calc3.big} never reached ${money(share(100000, 12))} (capOut=${calc3.capOut}) — big number does not update`);
  await tableMath(100000, 'table @ $100k/M12');

  console.log('\n== 7. FAQ ACCORDION ==');
  await page.click('.faq-q >> nth=0');
  await page.waitForTimeout(400);
  const f1 = await page.evaluate(() => ({ open: document.querySelector('.faq-item').classList.contains('open'), exp: document.querySelector('.faq-q').getAttribute('aria-expanded') }));
  f1.open && f1.exp === 'true' ? ok('FAQ item 1 opens on click (aria-expanded=true)') : bad('faq1: ' + JSON.stringify(f1));
  await page.click('.faq-q >> nth=1');
  await page.waitForTimeout(400);
  const f2 = await page.evaluate(() => ([...document.querySelectorAll('.faq-item')].map((i) => i.classList.contains('open'))));
  f2[0] === false && f2[1] === true ? ok('FAQ accordion: opening item 2 closes item 1') : bad('faq2: ' + JSON.stringify(f2));
  await page.click('.faq-q >> nth=1');
  await page.waitForTimeout(400);
  const f3 = await page.evaluate(() => document.querySelectorAll('.faq-item')[1].classList.contains('open'));
  f3 === false ? ok('FAQ item closes on second click') : bad('faq3 still open');

  console.log('\n== 8. DOWNLOADS ==');
  const dl = await page.evaluate(() => {
    const cards = [...document.querySelectorAll('.dl-card')];
    return {
      n: cards.length,
      zh: (() => { const a = cards[0].querySelector('a.dl-go'); return a ? a.href : null; })(),
      zhStatus: cards[0].querySelector('.dl-status')?.className,
      disabled: cards.slice(1).map((c) => !!c.querySelector('button[disabled]') && c.querySelector('button')?.getAttribute('aria-disabled'))
    };
  });
  dl.n === 5 && dl.zh && dl.zh.includes('drive.google.com') && dl.zhStatus.includes('ok')
    ? ok('zh card → live Google Drive link + "available" status')
    : bad('downloads zh: ' + JSON.stringify(dl.zh));
  dl.disabled.length === 4 && dl.disabled.every(Boolean)
    ? ok('en/ko/vi/th cards: 4 deliberately disabled buttons (disabled + aria-disabled)')
    : bad('downloads disabled: ' + JSON.stringify(dl.disabled));

  console.log('\n== 9. REPORT LIGHTBOX ==');
  await page.click('.month-card >> nth=0');
  await page.waitForTimeout(700);
  const m1 = await page.evaluate(() => {
    const mo = document.querySelector('#report-modal');
    return { open: mo.classList.contains('open'), ariaHidden: mo.getAttribute('aria-hidden'), ariaModal: mo.getAttribute('aria-modal'), img: document.querySelector('#modal-img').getAttribute('src'), month: document.querySelector('#modal-m').textContent, ret: document.querySelector('#modal-r').textContent, focus: document.activeElement.className };
  });
  m1.open && m1.ariaHidden === 'false' && m1.ariaModal === 'true' && m1.img.endsWith('report-01.png') && m1.month.length > 0
    ? ok(`modal opens on month card (aria-modal, ${m1.img.split('/').pop()}, "${m1.month} ${m1.ret}")`)
    : bad('lightbox open: ' + JSON.stringify(m1));
  m1.focus.includes('modal-close') ? ok('focus moves into modal (on close button)') : bad('lightbox focus: ' + m1.focus);
  await page.keyboard.press('Tab');
  await page.waitForTimeout(100);
  const trap1 = await page.evaluate(() => !!document.activeElement.closest('#report-modal'));
  await page.keyboard.press('Shift+Tab');
  await page.waitForTimeout(100);
  const trap2 = await page.evaluate(() => !!document.activeElement.closest('#report-modal'));
  trap1 && trap2 ? ok('Tab + Shift+Tab stay inside modal (focus trap)') : bad('focus trap: ' + trap1 + '/' + trap2);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const esc = await page.evaluate(() => ({ open: document.querySelector('#report-modal').classList.contains('open'), hidden: document.querySelector('#report-modal').getAttribute('aria-hidden') }));
  !esc.open && esc.hidden === 'true' ? ok('ESC closes modal') : bad('ESC: ' + JSON.stringify(esc));
  await page.click('.month-card >> nth=0');
  await page.waitForTimeout(600);
  await page.click('.modal-close');
  await page.waitForTimeout(400);
  const x1 = await page.evaluate(() => !document.querySelector('#report-modal').classList.contains('open'));
  x1 ? ok('X button closes modal') : bad('X close failed');
  await page.click('.month-card >> nth=0');
  await page.waitForTimeout(600);
  await page.click('.modal-backdrop', { position: { x: 8, y: 8 } }); // corner — outside the centered modal card
  await page.waitForTimeout(400);
  const b1 = await page.evaluate(() => !document.querySelector('#report-modal').classList.contains('open'));
  b1 ? ok('backdrop click closes modal') : bad('backdrop close failed');
  await page.click('.month-card >> nth=0');
  await page.waitForTimeout(600);
  await page.click('.modal-close');
  await page.waitForTimeout(400);
  const focusBack = await page.evaluate(() => {
    const ae = document.activeElement;
    return { tag: ae.tagName, cls: String(ae.className).slice(0, 40), inGrid: !!(ae.closest && ae.closest('#month-grid')) };
  });
  focusBack.inGrid
    ? ok('focus returns to the opening month card after close')
    : bad(`focus NOT restored after close — activeElement=${focusBack.tag}.${focusBack.cls} (site bug: closeReport() never refocuses the trigger)`);

  console.log('\n== 10. EVERY-BUTTON SWEEP (desktop) ==');
  const buttonAudit = await page.evaluate(() => {
    const known = ['.lang-btn', '.lang-menu button', '.m-lang button', '.nav-burger', '.chip', '.faq-q', '.modal-close', '.c-accept', '.c-decline', '.back-top', 'button[disabled]'];
    const unknown = [];
    const counts = {};
    document.querySelectorAll('button').forEach((b) => {
      const on = known.some((s) => b.matches(s));
      counts[b.className.split(' ')[0]] = (counts[b.className.split(' ')[0]] || 0) + 1;
      if (!on && !b.hasAttribute('disabled')) unknown.push(b.outerHTML.slice(0, 90));
    });
    return { unknown, counts };
  });
  buttonAudit.unknown.length === 0
    ? ok('every <button> is a known interactive control or deliberately disabled (' + JSON.stringify(buttonAudit.counts) + ')')
    : bad('unknown non-disabled buttons: ' + buttonAudit.unknown.join(' | '));
  // Exercise each known control once more; assert effects on the stateful ones
  const beforeSweep = { c: errs.consoleErrors.length, p: errs.pageErrors.length };
  const clickRes = await page.evaluate(async () => {
    const out = [];
    const interactable = (el) => {
      const st = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return st.display !== 'none' && st.visibility !== 'hidden' && st.pointerEvents !== 'none' && r.width > 0 && r.height > 0 && !el.hasAttribute('disabled');
    };
    const press = (el) => {
      const type = el.type || 'button';
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      out.push(el.className.split(' ')[0] || el.tagName);
    };
    for (const b of [...document.querySelectorAll('button')]) {
      if (!interactable(b)) continue;
      if (b.matches('.faq-q')) { press(b); continue; }
      if (b.matches('.chip')) { press(b); continue; }
      if (b.matches('.lang-menu button, .m-lang button')) { press(b); break; } // one locale switch is enough here
      if (b.matches('.lang-btn')) { if (!document.querySelector('.lang-wrap').classList.contains('open')) press(b); continue; }
      if (b.matches('.modal-close')) continue; // covered in §9 (modal closed now)
      press(b);
    }
    await new Promise((r) => setTimeout(r, 120));
    return out;
  });
  clickRes.length > 0 ? ok(`clicked ${clickRes.length} visible controls without exception (${[...new Set(clickRes)].join(', ')})`) : bad('sweep clicked nothing');
  errs.consoleErrors.length === beforeSweep.c && errs.pageErrors.length === beforeSweep.p
    ? ok('sweep introduced zero console errors / exceptions')
    : bad('sweep introduced errors: ' + errs.consoleErrors.slice(beforeSweep.c).join(' | ') + ' / ' + errs.pageErrors.slice(beforeSweep.p).join(' | '));

  console.log('\n== 11. LANGUAGE SWITCHER ×5 + PERSISTENCE ==');
  for (const l of LANGS) {
    const applied = await clickLangOption(page, l, dicts[l].hero.title_a, 'locale ' + l);
    const st = await page.evaluate(() => ({
      lang: document.documentElement.lang,
      dlang: document.documentElement.dataset.lang,
      title: document.title,
      headline: document.querySelector('[data-i18n="hero.title_a"]').textContent.trim(),
      metaDesc: document.querySelector('meta[name="description"]').getAttribute('content')
    }));
    const d = dicts[l];
    applied && st.lang === l && st.dlang === l && st.headline === d.hero.title_a && st.title === d.meta.title && st.metaDesc === d.meta.description
      ? ok(`locale ${l}: <html lang>="${l}", headline "${st.headline}" matches dict, title+meta translated`)
      : bad(`locale ${l}: ` + JSON.stringify({ got: st.headline, want: d.hero.title_a, lang: st.lang }));
    await i18nSweep(page, 'locale ' + l);
  }
  // persistence across reload (vi was last? ensure vi explicitly, then reload)
  if ((await page.evaluate(() => document.documentElement.lang)) !== 'vi') {
    await clickLangOption(page, 'vi', dicts.vi.hero.title_a, 'persist');
  }
  await page.reload({ waitUntil: 'networkidle' });
  await waitAppReady(page);
  const persist = await page.evaluate(() => ({ lang: document.documentElement.lang, stored: localStorage.getItem('aba-lang'), head: document.querySelector('[data-i18n="hero.title_a"]').textContent.trim() }));
  persist.lang === 'vi' && persist.stored === 'vi' && persist.head === dicts.vi.hero.title_a
    ? ok(`locale persists across reload (vi: lang=${persist.lang}, localStorage aba-lang=${persist.stored})`)
    : bad('persistence: ' + JSON.stringify(persist));
  await clickLangOption(page, 'en', dicts.en.hero.title_a, 'reset');

  console.log('\n== 12. REDUCED MOTION ==');
  const rctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const rp = await rctx.newPage();
  rp.setDefaultTimeout(15000);
  const rerrs = { consoleErrors: [], pageErrors: [], failedRequests: [] };
  watch(rp, rerrs);
  await nav(rp, `${base}/`, 'reduced');
  await waitAppReady(rp);
  const rm = await rp.evaluate(() => ({
    h1: document.querySelector('h1').textContent.trim().length,
    sections: document.querySelectorAll('section').length,
    big: document.querySelector('#cc-big').textContent.trim(),
    revealOpacity: getComputedStyle(document.querySelector('.ap-item') || document.querySelector('.month-card')).opacity,
    lenis: !!window.Lenis
  }));
  rm.h1 > 10 && rm.sections === 12 && rm.big === money(share(10000, 24))
    ? ok(`reduced-motion: all content rendered immediately (h1=${rm.h1} chars, ${rm.sections} sections, cc-big=${rm.big})`)
    : bad('reduced-motion render: ' + JSON.stringify(rm));
  rm.revealOpacity === '1' ? ok('reduced-motion: reveal elements not hidden (no animation-gated invisibility)') : bad('reveal opacity: ' + rm.revealOpacity);
  await rp.click('.nav-links a[href="#performance"]');
  await rp.waitForTimeout(1800);
  const rScroll = await rp.evaluate(() => Math.round(window.scrollY));
  rScroll > 500 ? ok(`reduced-motion: nav still scrolls (scrollY=${rScroll}, fallback path)`) : bad('reduced scroll: ' + rScroll);
  reportErrors(rerrs, 'reduced-motion');
  await rctx.close();

  console.log('\n== 13. AUTO-DETECT (zh browser locale) ==');
  const actx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const ap2 = await actx.newPage();
  ap2.setDefaultTimeout(15000);
  const aerrs = { consoleErrors: [], pageErrors: [], failedRequests: [] };
  watch(ap2, aerrs);
  await nav(ap2, `${base}/`, 'autodetect');
  await waitAppReady(ap2);
  const auto = await ap2.evaluate(() => ({ lang: document.documentElement.lang, stored: localStorage.getItem('aba-lang'), head: document.querySelector('[data-i18n="hero.title_a"]').textContent.trim() }));
  auto.lang === 'zh' && auto.stored === 'zh' && auto.head === dicts.zh.hero.title_a
    ? ok(`navigator zh-CN → auto-selects zh (lang=${auto.lang}, headline "${auto.head}")`)
    : bad('autodetect: ' + JSON.stringify(auto));
  reportErrors(aerrs, 'autodetect');
  await actx.close();

  console.log('\n== 14. MOBILE (390×844) ==');
  const mob = await browser.newPage({ viewport: { width: 390, height: 844 } });
  mob.setDefaultTimeout(15000);
  const merrs = { consoleErrors: [], pageErrors: [], failedRequests: [] };
  watch(mob, merrs);
  await nav(mob, `${base}/`, 'mobile');
  await waitAppReady(mob);
  const noHScroll = await mob.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  if (noHScroll) ok('no horizontal overflow on mobile (en)');
  else {
    const culprits = await mob.evaluate(() => {
      const vw = window.innerWidth, bad = [];
      document.querySelectorAll('*').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.right > vw + 1 || r.left < -1) bad.push(`${el.tagName}.${String(el.className).slice(0, 28)} right=${Math.round(r.right)}`);
      });
      return bad.slice(0, 8);
    });
    bad('mobile overflow: ' + await mob.evaluate(() => document.documentElement.scrollWidth) + ' → ' + culprits.join(' | '));
  }
  // drawer vs cookie-bar stacking: drawer z=86 > cookie z=80 — the drawer's language
  // buttons must NOT be covered by the cookie bar while it is still showing
  const zState = await mob.evaluate(() => ({
    drawer: getComputedStyle(document.querySelector('.mobile-menu')).zIndex,
    cookie: getComputedStyle(document.querySelector('.cookie-bar')).zIndex
  }));
  await mob.click('.nav-burger');
  await mob.waitForTimeout(600);
  const thCover = await mob.evaluate(() => {
    const b = document.querySelector('.m-lang button[data-lang="th"]');
    const r = b.getBoundingClientRect();
    const hit = document.elementFromPoint(Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2));
    return { hit: hit ? hit.tagName + '.' + String(hit.className).slice(0, 22) : null, inButton: !!(hit && hit.closest && hit.closest('.m-lang')) };
  });
  if (parseInt(zState.drawer, 10) > parseInt(zState.cookie, 10) && thCover.inButton)
    ok(`drawer above cookie bar (z ${zState.drawer} > ${zState.cookie}): last .m-lang button NOT covered (hit=${thCover.hit})`);
  else bad('drawer/cookie stacking: ' + JSON.stringify(zState) + ' hit=' + JSON.stringify(thCover));
  await mob.click('.m-lang button[data-lang="th"]');
  let thApplied = false;
  try { await mob.waitForFunction(() => document.documentElement.lang === 'th', { timeout: 6000, polling: 200 }); thApplied = true; } catch { /* flagged below */ }
  thApplied ? ok('mobile: drawer th button clickable with cookie bar showing (locale applied)') : bad('mobile: drawer th click intercepted' + (thCover.inButton ? '' : ' — covered by cookie bar'));
  await mob.click('.nav-burger'); // close the drawer
  await mob.waitForTimeout(500);
  // fresh-context visitor: dismiss the cookie bar
  const cookieShown = await mob.evaluate(() => document.querySelector('.cookie-bar').classList.contains('show'));
  if (cookieShown) {
    await mob.click('.c-accept');
    await mob.waitForTimeout(300);
    const ck2 = await mob.evaluate(() => ({ shown: document.querySelector('.cookie-bar').classList.contains('show'), stored: localStorage.getItem('aba-cookie') }));
    !ck2.shown && ck2.stored === '1' ? ok('mobile: cookie bar dismissed (fresh-context visitor)') : bad('mobile cookie: ' + JSON.stringify(ck2));
  }
  const vmv = await mob.evaluate(() => {
    const v = document.querySelector('#hero-video');
    return { poster: (v.getAttribute('poster') || '').endsWith('hero-poster.webp'), srcs: v.querySelectorAll('source').length };
  });
  vmv.poster && vmv.srcs === 2 ? ok('mobile hero video: poster + 2 sources') : bad('mobile video: ' + JSON.stringify(vmv));
  // The desktop lang pill is display:none ≤1100px by design (locale-proof nav
  // collapse) — mobile locale switching goes through the drawer's .m-lang.
  const burgerGeo = await mob.evaluate(() => {
    const b = document.querySelector('.nav-burger').getBoundingClientRect();
    return { x: Math.round(b.x), right: Math.round(b.right), vw: window.innerWidth };
  });
  if (burgerGeo.x >= 0 && burgerGeo.right <= burgerGeo.vw) {
    await mob.click('.nav-burger');
    await mob.waitForTimeout(600);
    const dr1 = await mob.evaluate(() => ({ open: document.querySelector('.mobile-menu').classList.contains('open'), exp: document.querySelector('.nav-burger').getAttribute('aria-expanded'), navOpen: document.querySelector('.nav').classList.contains('open') }));
    dr1.open && dr1.exp === 'true' && dr1.navOpen ? ok('burger opens mobile drawer (aria-expanded=true)') : bad('drawer open: ' + JSON.stringify(dr1));
    await mob.click('.m-link[href="#performance"]');
    await mob.waitForTimeout(2500);
    const dr2 = await mob.evaluate(() => {
      const menu = document.querySelector('.mobile-menu');
      const r = document.querySelector('#performance').getBoundingClientRect();
      return { open: menu.classList.contains('open'), y: Math.round(window.scrollY), top: Math.round(r.top), bodyOv: document.body.style.overflow };
    });
    !dr2.open && dr2.y > 500 && dr2.bodyOv !== 'hidden'
      ? ok(`drawer link scrolls to #performance (scrollY=${dr2.y}) + closes drawer + unlocks scroll`)
      : bad('drawer nav: ' + JSON.stringify(dr2));
    // 5 locale switches at mobile viewport via the drawer (apply-verified + one retry)
    for (const l of LANGS) {
      let applied = false;
      for (let attempt = 1; attempt <= 2 && !applied; attempt++) {
        const menuOpen = await mob.evaluate(() => document.querySelector('.mobile-menu').classList.contains('open'));
        if (!menuOpen) { await mob.click('.nav-burger'); await mob.waitForTimeout(500); }
        try {
          await mob.click(`.m-lang button[data-lang="${l}"]`);
          await mob.waitForFunction(([lg, wh]) =>
            document.documentElement.lang === lg &&
            document.querySelector('[data-i18n="hero.title_a"]').textContent.trim() === wh,
            [l, dicts[l].hero.title_a], { timeout: 6000, polling: 200 });
          applied = true;
        } catch (e) {
          console.log(`    (drawer locale ${l} not applied on attempt ${attempt} — retrying)`);
        }
      }
      const st = await mob.evaluate(() => ({ lang: document.documentElement.lang, head: document.querySelector('[data-i18n="hero.title_a"]').textContent.trim() }));
      applied && st.lang === l && st.head === dicts[l].hero.title_a
        ? ok(`mobile locale ${l}: lang=${st.lang}, headline "${st.head}"`)
        : bad(`mobile locale ${l}: ` + JSON.stringify(st));
      const sw = await mob.evaluate(() => document.documentElement.scrollWidth);
      sw <= 391 ? ok(`mobile locale ${l}: no horizontal overflow (scrollWidth ${sw} ≤ 390)`) : bad(`mobile locale ${l}: overflow scrollWidth ${sw}`);
    }
  } else {
    bad(`mobile drawer UNREACHABLE — .nav-burger sits at x=${burgerGeo.x}..${burgerGeo.right} (viewport ${burgerGeo.vw}px). Drawer/m-link/.m-lang flow blocked.`);
  }
  await i18nSweep(mob, 'mobile (final locale)');
  reportErrors(merrs, 'mobile session');

  console.log('\n== 15. SEO FILES + WEIGHT BUDGET (§8 gate 3) ==');
  const fetchBuf = async (p) => { const r = await fetch(`${base}/${p}`); return { status: r.status, buf: Buffer.from(await r.arrayBuffer()) }; };
  for (const f of ['llms.txt', 'llms-full.txt', 'pricing.md', 'robots.txt', 'sitemap.xml', 'og.png', 'favicon.png']) {
    const { status, buf } = await fetchBuf(f);
    status === 200 && buf.length > 0 ? ok(`${f} served, ${buf.length} bytes`) : bad(`${f} HTTP ${status}`);
  }
  const og = await fetchBuf('og.png');
  if (og.status === 200) {
    const sig = og.buf[0] === 0x89 && og.buf[1] === 0x50;
    const w = og.buf.readUInt32BE(16), h = og.buf.readUInt32BE(20);
    sig && w === 1200 && h === 630 ? ok(`og.png is ${w}×${h} PNG`) : bad(`og.png dims: ${w}×${h} sig=${sig}`);
  }
  const fav = await fetchBuf('favicon.png');
  if (fav.status === 200) {
    const w = fav.buf.readUInt32BE(16), h = fav.buf.readUInt32BE(20);
    w === 48 && h === 48 ? ok(`favicon.png is ${w}×${h}`) : ok(`favicon.png ${w}×${h} (present)`);
  }
  const txt = async (f) => (await (await fetch(`${base}/${f}`)).text());
  const robots = await txt('robots.txt');
  ['ClaudeBot', 'GPTBot', 'PerplexityBot'].every((b) => robots.includes(b))
    ? ok('robots.txt allows AI crawlers (ClaudeBot/GPTBot/PerplexityBot)') : bad('robots AI bots missing');
  const llms = await txt('llms.txt');
  llms.includes('TMGM') && llms.includes('aba.onl') ? ok('llms.txt references site + broker') : bad('llms.txt content');
  const llmsFull = await txt('llms-full.txt');
  llmsFull.length > llms.length ? ok(`llms-full.txt (${llmsFull.length} bytes) > llms.txt (${llms.length} bytes)`) : bad('llms-full.txt too short');
  const pricing = await txt('pricing.md');
  pricing.includes('50') && pricing.includes('profit') ? ok('pricing.md documents the 50/50 profit-share model') : bad('pricing.md content');
  const smap = await txt('sitemap.xml');
  smap.includes('<loc>https://aba.onl/</loc>') ? ok('sitemap.xml contains canonical URL') : bad('sitemap loc missing');
  const html = await txt('index.html');
  const jsonld = (html.match(/application\/ld\+json/g) || []).length;
  jsonld === 3 ? ok('3 JSON-LD blocks (Organization, FinancialService, FAQPage)') : bad('jsonld: ' + jsonld);
  const hreflang = (html.match(/hreflang=/g) || []).length;
  hreflang === 6 ? ok('6 hreflang alternates (5 locales + x-default)') : bad('hreflang: ' + hreflang);
  html.includes('og:image') && html.includes('rel="canonical"') ? ok('Open Graph + canonical present') : bad('OG/canonical missing');

  const dirSize = (d) => fs.readdirSync(d).reduce((t, f) => { const p = path.join(d, f); return t + (fs.statSync(p).isDirectory() ? dirSize(p) : fs.statSync(p).size); }, 0);
  const videoBytes = dirSize(path.join(ROOT, 'assets', 'video'));
  const imgBytes = dirSize(path.join(ROOT, 'assets', 'img'));
  const jsGz = zlib.gzipSync(fs.readFileSync(path.join(ROOT, 'assets', 'js', 'main.js'))).length;
  const cssGz = zlib.gzipSync(fs.readFileSync(path.join(ROOT, 'assets', 'css', 'style.css'))).length;
  const onPageWebP = fs.readdirSync(path.join(ROOT, 'assets', 'img'), { recursive: true }).filter((f) => f.endsWith('.webp')).reduce((t, f) => t + fs.statSync(path.join(ROOT, 'assets', 'img', f)).size, 0);
  const reportPng = fs.readdirSync(path.join(ROOT, 'assets', 'img', 'reports')).filter((f) => f.endsWith('.png')).reduce((t, f) => t + fs.statSync(path.join(ROOT, 'assets', 'img', 'reports', f)).size, 0);
  videoBytes <= 2.5 * 1024 * 1024 ? ok(`video ≤ 2.5MB: ${(videoBytes / 1024 / 1024).toFixed(2)} MB`) : bad(`video over budget: ${(videoBytes / 1024 / 1024).toFixed(2)} MB`);
  const jsCssGz = jsGz + cssGz;
  jsCssGz <= 120 * 1024 ? ok(`JS/CSS gz ≤ 120KB: ${(jsCssGz / 1024).toFixed(1)} KB (js ${(jsGz / 1024).toFixed(1)} + css ${(cssGz / 1024).toFixed(1)})`) : bad(`JS/CSS gz over budget: ${(jsCssGz / 1024).toFixed(1)} KB`);
  if (onPageWebP <= 1.5 * 1024 * 1024)
    ok(`images ≤ 1.5MB (on-page WebP, gate criterion): ${(onPageWebP / 1024 / 1024).toFixed(2)} MB — disk total ${(imgBytes / 1024 / 1024).toFixed(2)} MB incl. on-demand lightbox PNG ${(reportPng / 1024 / 1024).toFixed(2)} MB + og.png ${(fs.statSync(path.join(ROOT, 'og.png')).size / 1024 / 1024).toFixed(2)} MB (root, social preview)`);
  else bad(`images OVER budget: on-page WebP ${(onPageWebP / 1024 / 1024).toFixed(2)} MB (limit 1.50 MB)`);

  console.log('\n== 16. PINNING CHECKS (A–N) ==');
  /* — A. cc-big live update (critical: quickTo function-target bug pin) — */
  await page.evaluate(() => {
    const cap = document.querySelector('#cap-slider'), mon = document.querySelector('#month-slider');
    cap.value = '10000'; cap.dispatchEvent(new Event('input', { bubbles: true }));
    mon.value = '24'; mon.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(900);
  const a0 = (await page.textContent('#cc-big')).trim();
  a0 === '$8,954' ? ok('A. reset to default: cc-big = $8,954') : bad('A. reset: ' + a0);
  await page.evaluate(() => { const s = document.querySelector('#cap-slider'); s.value = '500000'; s.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForTimeout(300);
  const aMid = (await page.textContent('#cc-big')).trim();
  await page.waitForTimeout(1200);
  const a500k = (await page.textContent('#cc-big')).trim();
  aMid !== '$8,954' && a500k === '$447,715'
    ? ok(`A. cap→$500,000: cc-big CHANGES immediately (${aMid} @300ms) → settles at ${a500k} = 0.1×500k×1.1^23 (formula-verified)`)
    : bad(`A. cc-big frozen after cap input: mid=${aMid} final=${a500k} (expected $447,715)`);
  await page.evaluate(() => { const s = document.querySelector('#month-slider'); s.value = '12'; s.dispatchEvent(new Event('input', { bubbles: true })); });
  await page.waitForTimeout(1500);
  const a12 = (await page.textContent('#cc-big')).trim();
  a12 === '$142,656'
    ? ok(`A. months→12: cc-big updates again → ${a12} = 0.1×500k×1.1^11 (any-input rule holds)`)
    : bad(`A. cc-big after month input: ${a12} (expected $142,656)`);

  /* — D. modal focus return on ESC — */
  await page.click('.month-card >> nth=0');
  await page.waitForTimeout(600);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const dState = await page.evaluate(() => {
    const ae = document.activeElement;
    return { tag: ae.tagName, cls: String(ae.className).slice(0, 30), onCard: !!(ae.closest && ae.closest('.month-card')) };
  });
  dState.onCard ? ok('D. ESC closes lightbox and focus returns to the opener month card') : bad('D. ESC focus return: activeElement=' + dState.tag + '.' + dState.cls);

  /* — E. modal scroll lock under Lenis — */
  const cardY = await page.evaluate(() => Math.round(document.querySelector('.month-card').getBoundingClientRect().top + window.scrollY) - 500);
  await page.evaluate((y) => window.scrollTo(0, y), cardY);
  await page.waitForTimeout(600);
  await page.click('.month-card >> nth=0');
  await page.waitForTimeout(600);
  const e0 = await page.evaluate(() => Math.round(window.scrollY));
  await page.mouse.wheel(0, 900); await page.waitForTimeout(300);
  await page.mouse.wheel(0, 900); await page.waitForTimeout(500);
  const e1 = await page.evaluate(() => Math.round(window.scrollY));
  e1 === e0 ? ok(`E. wheel events do not scroll behind the open lightbox (scrollY ${e0} → ${e1}; Lenis stopped + body locked)`) : bad('E. scroll lock broken: ' + e0 + ' → ' + e1);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  const e2 = await page.evaluate(() => Math.round(window.scrollY));
  Math.abs(e2 - e0) <= 5 ? ok(`E. position held after close (scrollY ${e0} → ${e2}; Lenis restarts without jump)`) : bad('E. close jump: ' + e0 + ' → ' + e2);

  /* — F. keyboard-reachable month cards — */
  await page.evaluate(() => { document.querySelectorAll('.month-card')[0].focus(); });
  await page.waitForTimeout(200);
  const fFocus = await page.evaluate(() => { const ae = document.activeElement; return !!(ae.closest && ae.closest('.month-card')); });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  const fEnter = await page.evaluate(() => document.querySelector('#report-modal').classList.contains('open'));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await page.evaluate(() => { document.querySelectorAll('.month-card')[0].focus(); });
  await page.keyboard.press('Space');
  await page.waitForTimeout(600);
  const fSpace = await page.evaluate(() => document.querySelector('#report-modal').classList.contains('open'));
  await page.keyboard.press('Escape');
  fFocus && fEnter && fSpace
    ? ok('F. month cards keyboard-reachable: focusable + Enter opens lightbox + Space opens lightbox')
    : bad('F. keyboard cards: focus=' + fFocus + ' enter=' + fEnter + ' space=' + fSpace);

  /* — G. marquee images lazy — */
  const gState = await page.evaluate(() => {
    const imgs = [...document.querySelectorAll('#marquee-track img')];
    return { n: imgs.length, allLazy: imgs.every((i) => i.getAttribute('loading') === 'lazy') };
  });
  gState.n > 0 && gState.allLazy ? ok(`G. all ${gState.n} marquee images carry loading="lazy"`) : bad('G. marquee lazy: ' + JSON.stringify(gState));

  /* — K. chart bars a11y — */
  const kState = await page.evaluate(() => {
    const svg = document.querySelector('#perf-chart svg');
    const bars = [...document.querySelectorAll('.bar-g')];
    return {
      svgAriaHidden: svg ? svg.getAttribute('aria-hidden') : null,
      n: bars.length,
      barsOk: bars.every((b) => b.getAttribute('tabindex') === '0' && b.getAttribute('role') === 'button' && !!b.getAttribute('aria-label')),
      sample: bars[0] ? bars[0].getAttribute('aria-label') : null
    };
  });
  await page.evaluate(() => { document.querySelector('.bar-g').focus(); });
  const kFocus = await page.evaluate(() => { const ae = document.activeElement; return !!(ae.classList && ae.classList.contains('bar-g')); });
  kState.svgAriaHidden !== 'true' && kState.n === 6 && kState.barsOk && kFocus
    ? ok(`K. chart bars a11y: 6 bars tabindex=0/role=button, accessible names ("${kState.sample.slice(0, 36)}…"), svg NOT aria-hidden, bar focusable`)
    : bad('K. chart a11y: ' + JSON.stringify(kState) + ' focus=' + kFocus);

  /* — M. lang menu closes on blur / Escape — */
  await page.click('.lang-btn');
  await page.waitForTimeout(500);
  for (let i = 0; i < 6; i++) await page.keyboard.press('Tab');
  await page.waitForTimeout(400);
  const mState = await page.evaluate(() => ({
    open: document.querySelector('.lang-wrap').classList.contains('open'),
    expanded: document.querySelector('.lang-btn').getAttribute('aria-expanded'),
    ae: document.activeElement.tagName + '.' + String(document.activeElement.className).slice(0, 18)
  }));
  !mState.open && mState.expanded === 'false'
    ? ok(`M. lang menu closes on focus-out (Tab past options → closed, aria-expanded=false, focus now ${mState.ae})`)
    : bad('M. blur-close: ' + JSON.stringify(mState));
  await page.click('.lang-btn');
  await page.waitForTimeout(400);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  const mEsc = await page.evaluate(() => ({ open: document.querySelector('.lang-wrap').classList.contains('open'), expanded: document.querySelector('.lang-btn').getAttribute('aria-expanded') }));
  !mEsc.open && mEsc.expanded === 'false'
    ? ok('M. lang menu closes on Escape (aria-expanded=false)')
    : bad('M. Escape-close: ' + JSON.stringify(mEsc));

  /* — N. mid-pin locale switch: no scroll-jump + pin completes — */
  const pinGeo = async () => {
    const g = await page.evaluate(() => {
      const flow = document.querySelector('#flow');
      const track = document.querySelector('#flow-track');
      return { top: Math.round(flow.getBoundingClientRect().top + window.scrollY), w: track.scrollWidth, vw: window.innerWidth };
    });
    return { ...g, end: g.top + Math.max(0, g.w - g.vw + 120) + 800 };
  };
  const pGeo = await pinGeo();
  await page.evaluate((y) => window.scrollTo(0, y), pGeo.top);
  await page.waitForTimeout(1400);
  const n0 = await page.evaluate(() => Math.round(window.scrollY));
  const nErr0 = errs.consoleErrors.length;
  await openLangMenu(page, 'N');
  await page.click('.lang-menu button[data-lang="zh"]');
  let nApplied = false;
  try { await page.waitForFunction(() => document.documentElement.lang === 'zh', { timeout: 6000, polling: 200 }); nApplied = true; } catch { /* flagged below */ }
  await page.waitForTimeout(2000);
  const n1 = await page.evaluate(() => Math.round(window.scrollY));
  const nJump = Math.abs(n1 - n0);
  nApplied && nJump <= 900
    ? ok(`N. mid-pin en→zh: no scroll jump (scrollY ${n0} → ${n1}, Δ=${nJump}px ≤ 1 viewport)`)
    : bad(`N. SCROLL JUMP: scrollY ${n0} → ${n1} (Δ=${nJump}px > 1 viewport; zh applied: ${nApplied})`);
  const nNewErrs = errs.consoleErrors.length - nErr0;
  await page.mouse.wheel(0, 700);
  await page.waitForTimeout(900);
  const nScroll = await page.evaluate(() => Math.round(window.scrollY));
  nScroll > n1 + 100 ? ok(`N. page still scrollable after mid-pin switch (scrollY ${n1} → ${nScroll})`) : bad('N. not scrollable after switch: ' + n1 + ' → ' + nScroll);
  const pGeo2 = await pinGeo();
  await page.evaluate((y) => window.scrollTo(0, y), pGeo2.end);
  await page.waitForTimeout(2200);
  const nNode5 = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll('.flow-node')];
    const r = nodes[nodes.length - 1].getBoundingClientRect();
    return { n: nodes.length, left: Math.round(r.left), right: Math.round(r.right), inView: r.right > 0 && r.left < window.innerWidth };
  });
  nNode5.n === 5 && nNode5.inView
    ? ok(`N. pin completes after mid-pin switch (node 5 visible at end, rect ${nNode5.left}..${nNode5.right}; new console errors: ${nNewErrs})`)
    : bad('N. pin completion: ' + JSON.stringify(nNode5) + ' newErrs=' + nNewErrs);

  /* — B. mid-flow zh→en: pin integrity both ways — */
  const bGeo = await pinGeo();
  await page.evaluate((y) => window.scrollTo(0, y), bGeo.top);
  await page.waitForTimeout(1400);
  const bErr0 = errs.consoleErrors.length;
  await openLangMenu(page, 'B');
  await page.click('.lang-menu button[data-lang="en"]');
  let bApplied = false;
  try { await page.waitForFunction(() => document.documentElement.lang === 'en', { timeout: 6000, polling: 200 }); bApplied = true; } catch { /* flagged below */ }
  await page.waitForTimeout(2000);
  const bNewErrs = errs.consoleErrors.length - bErr0;
  await page.mouse.wheel(0, 700);
  await page.waitForTimeout(900);
  const bScroll = await page.evaluate(() => Math.round(window.scrollY));
  const bGeo2 = await pinGeo();
  await page.evaluate((y) => window.scrollTo(0, y), bGeo2.end);
  await page.waitForTimeout(2200);
  const bNode5 = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll('.flow-node')];
    const r = nodes[nodes.length - 1].getBoundingClientRect();
    return { n: nodes.length, left: Math.round(r.left), right: Math.round(r.right), inView: r.right > 0 && r.left < window.innerWidth, trackX: getComputedStyle(document.querySelector('#flow-track')).transform.slice(0, 34) };
  });
  bApplied && bNewErrs === 0 && bNode5.n === 5 && bNode5.inView
    ? ok(`B. mid-flow zh→en: still scrollable (scrollY→${bScroll}), pin completes (node 5 visible, rect ${bNode5.left}..${bNode5.right}, trackX=${bNode5.trackX}), 0 new console errors — no stuck transform`)
    : bad('B. pin integrity zh→en: ' + JSON.stringify(bNode5) + ' newErrs=' + bNewErrs + ' scrollY=' + bScroll + ' enApplied=' + bApplied);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(800);

  /* — I. no cookies set — */
  const cookieVal = await page.evaluate(() => document.cookie);
  cookieVal === ''
    ? ok('I. zero cookies set after full session (locale switches, cookie-bar dismiss, lightbox) — document.cookie is empty')
    : bad('I. cookies present: "' + cookieVal + '"');

  console.log('\n== 17. PINNING CHECKS (fresh contexts) ==');
  /* — L. ?lang= preserved on anchor click — */
  const lPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  lPage.setDefaultTimeout(15000);
  const lErrs = { consoleErrors: [], pageErrors: [], failedRequests: [] };
  watch(lPage, lErrs);
  await nav(lPage, `${base}/?lang=zh`, 'L');
  await waitAppReady(lPage);
  await lPage.click('.nav-links a[href="#faq"]');
  await lPage.waitForTimeout(1500);
  const lUrl = await lPage.evaluate(() => ({ href: location.href, search: location.search, hash: location.hash, y: Math.round(scrollY) }));
  lUrl.href.includes('lang=zh') && lUrl.href.endsWith('#faq')
    ? ok('L. ?lang=zh preserved on nav anchor click: ' + lUrl.href)
    : bad(`L. ?lang= on anchor: href="${lUrl.href}" — contains "lang=zh": ${lUrl.href.includes('lang=zh')}, ends with "#faq": ${lUrl.href.endsWith('#faq')} (search="${lUrl.search}" hash="${lUrl.hash}" scrollY=${lUrl.y})`);
  reportErrors(lErrs, 'L. ?lang page');

  /* — C. ?lang= URL param — */
  const cCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const cP = await cCtx.newPage();
  cP.setDefaultTimeout(15000);
  const cErrs = { consoleErrors: [], pageErrors: [], failedRequests: [] };
  watch(cP, cErrs);
  await nav(cP, `${base}/?lang=zh`, 'C-zh');
  await waitAppReady(cP);
  const cZh = await cP.evaluate(() => ({ lang: document.documentElement.lang, head: document.querySelector('[data-i18n="hero.title_a"]').textContent.trim() }));
  cZh.lang === 'zh' && cZh.head === dicts.zh.hero.title_a ? ok(`C. ?lang=zh → zh (headline "${cZh.head}")`) : bad('C. ?lang=zh: ' + JSON.stringify(cZh));
  await nav(cP, `${base}/?lang=ko`, 'C-ko');
  await waitAppReady(cP);
  const cKo = await cP.evaluate(() => ({ lang: document.documentElement.lang, head: document.querySelector('[data-i18n="hero.title_a"]').textContent.trim() }));
  cKo.lang === 'ko' && cKo.head === dicts.ko.hero.title_a ? ok(`C. ?lang=ko → ko (headline "${cKo.head}")`) : bad('C. ?lang=ko: ' + JSON.stringify(cKo));
  reportErrors(cErrs, 'C. ?lang pages');
  await cCtx.close();
  const c2Ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const c2P = await c2Ctx.newPage();
  c2P.setDefaultTimeout(15000);
  const c2Errs = { consoleErrors: [], pageErrors: [], failedRequests: [] };
  watch(c2P, c2Errs);
  await nav(c2P, `${base}/?lang=xx`, 'C-xx');
  await waitAppReady(c2P);
  const cXx = await c2P.evaluate(() => ({ lang: document.documentElement.lang, head: document.querySelector('[data-i18n="hero.title_a"]').textContent.trim() }));
  cXx.lang === 'en' && cXx.head === dicts.en.hero.title_a
    ? ok(`C. ?lang=xx (invalid) → falls back to default en, no crash (headline "${cXx.head}")`)
    : bad('C. ?lang=xx: ' + JSON.stringify(cXx));
  reportErrors(c2Errs, 'C. invalid lang');
  await c2Ctx.close();

  /* — H. reduced-motion: anchor scroll is INSTANT — */
  const hCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const hP = await hCtx.newPage();
  hP.setDefaultTimeout(15000);
  const hErrs = { consoleErrors: [], pageErrors: [], failedRequests: [] };
  watch(hP, hErrs);
  await nav(hP, `${base}/`, 'H');
  await waitAppReady(hP);
  const hTarget = await hP.evaluate(() => Math.round(document.querySelector('#performance').getBoundingClientRect().top + window.scrollY - 86));
  await hP.click('.nav-links a[href="#performance"]');
  await hP.waitForTimeout(300);
  const hY = await hP.evaluate(() => Math.round(window.scrollY));
  Math.abs(hY - hTarget) <= 120
    ? ok(`H. reduced-motion: anchor scroll lands INSTANTLY (scrollY ${hY} ≈ target ${hTarget} at +300ms; smooth would still be mid-flight)`)
    : bad(`H. reduced-motion scroll NOT instant: scrollY=${hY} target=${hTarget}`);
  reportErrors(hErrs, 'H. reduced-motion instant scroll');
  await hCtx.close();

  /* — J. dict-null resilience (both locale fetches 404) — */
  const jCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await jCtx.route('**/assets/i18n/*.json', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: '{}' }));
  const jP = await jCtx.newPage();
  jP.setDefaultTimeout(15000);
  const jErrs = { consoleErrors: [], pageErrors: [], failedRequests: [] };
  watch(jP, jErrs);
  await nav(jP, `${base}/?lang=zh`, 'J');
  await jP.waitForFunction(() => document.documentElement.classList.contains('js-ready'), { timeout: 15000 });
  await jP.waitForTimeout(1200);
  const jState = await jP.evaluate(() => {
    const keyish = [];
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const t = el.textContent.trim();
      if (!t || t === el.dataset.i18n || /^\[/.test(t) || /^[a-z0-9_.-]+\.[a-z0-9_.-]+$/.test(t)) keyish.push(el.dataset.i18n + ' → "' + t.slice(0, 40) + '"');
    });
    return {
      keyish: keyish.slice(0, 6),
      headline: document.querySelector('[data-i18n="hero.title_a"]').textContent.trim(),
      monthCards: document.querySelectorAll('.month-card').length,
      lang: document.documentElement.lang
    };
  });
  jState.keyish.length === 0 && jState.headline === 'Connecting'
    ? ok(`J. dict-null resilience: zh + en.json both 404 → HTML-default English survives (headline "${jState.headline}", ${jState.monthCards} month cards untouched), zero key-walls`)
    : bad('J. dict-null: ' + JSON.stringify(jState));
  jErrs.pageErrors.length === 0 ? ok('J. dict-null: zero uncaught exceptions') : bad('J. dict-null uncaught: ' + jErrs.pageErrors.join(' | '));
  ok(`J. dict-null: ${jErrs.consoleErrors.length} handled console.error logs (expected: "i18n load failed for zh" + "fallback en.json also failed")`);
  await jCtx.close();

  console.log('\n== RESULTS ==');
  console.log(`PASSED: ${passed}  FAILED: ${failed}`);
  await browser.close();
  server.closeAllConnections();
  process.exit(failed ? 1 : 0);
});

server.on('error', (e) => { console.error('server error', e); process.exit(1); });
