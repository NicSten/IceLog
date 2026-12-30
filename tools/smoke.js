/* Smoke test: open IceLog in a real (headless) Chromium at phone size and click through the main screens.
   Fails on any JavaScript error. Outside hosts (USGS tiles, DNR, Open-Meteo, NASA) are blocked on purpose,
   so the test never depends on someone else's server being up — the app has to cope with no signal anyway.
   Run:  node tools/smoke.js            (needs `playwright` + Chromium; CI installs both)
   Screenshots land in tools/.cache/smoke/ (git-ignored). */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'tools', '.cache', 'smoke');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };

// tiny static server for the repo
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html';
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});

const errors = [];
let step = 'start';
const check = (ok, msg) => { if (!ok) errors.push(`[${step}] ${msg}`); };

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  fs.mkdirSync(OUT, { recursive: true });

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
  await ctx.route((url) => !url.href.startsWith(base), (route) => route.abort());
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`[${step}] page error: ${e.message}`));
  page.on('console', (m) => {
    // failed network requests (blocked hosts, lakes without a bundled file) are expected; real errors aren't
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`[${step}] console error: ${m.text()}`);
  });
  const shot = (name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });

  try {
    step = 'welcome';
    await page.goto(base, { waitUntil: 'load' });
    await page.waitForSelector('#wq', { timeout: 15000 });
    await shot('1-welcome');

    step = 'pick a lake';                       // Snail Lake (Ramsey Co.) has bundled contours, so it draws with no network
    await page.fill('#wq', 'Snail');
    await page.locator('#wres [data-dow="62007300"]').click();
    await page.waitForSelector('#map.leaflet-container', { timeout: 15000 });
    await page.waitForFunction(() => document.querySelectorAll('.leaflet-overlay-pane path').length > 0, null, { timeout: 15000 })
      .catch(() => check(false, 'no depth contours drawn for Snail Lake'));
    await page.waitForTimeout(1000);
    await shot('2-map');

    step = 'plan';
    await page.goto(base + '#/plan');
    await page.waitForFunction(() => /Plan a trip/.test(document.body.innerText), null, { timeout: 15000 });
    await shot('3-plan');

    step = 'explore';
    await page.goto(base + '#/explore');
    await page.waitForTimeout(1500);
    await shot('4-explore');

    step = 'whats new';
    await page.goto(base + '#/whatsnew');
    await page.waitForTimeout(1000);
    await shot('5-whatsnew');
  } catch (e) {
    errors.push(`[${step}] ${e.message.split('\n')[0]}`);
    await shot('failed').catch(() => {});
  }
  await ctx.close();
  await require('./smoke-drops.js')({ browser, base, OUT, errors });
  await require('./smoke-drops.js').oldTab({ browser, base, errors });

  await browser.close();
  server.close();
  if (errors.length) { console.error('Smoke test FAILED:\n  ' + errors.join('\n  ')); process.exit(1); }
  console.log(`Smoke test passed. Screenshots in ${path.relative(ROOT, OUT)}/`);
})();
