'use strict';
// Browser check for docs/: console errors, horizontal scroll, page weight,
// simulator answers, verification replay, keyboard focus, screenshots.
// Needs Playwright with Chromium: NODE_PATH=$(npm root -g) node scripts/check-page.js
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..', 'docs');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png' };

function serve() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]).replace(/\/$/, '/index.html');
    const file = path.join(ROOT, path.normalize(rel));
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(0, () => ok(server)));
}

async function main() {
  const server = await serve();
  const url = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const failures = [];
  const check = (cond, msg) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`); if (!cond) failures.push(msg); };

  for (const [w, h] of [[1440, 900], [390, 844], [320, 640], [1920, 1080]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    const errors = [];
    let bytes = 0;
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('response', async (r) => { try { bytes += (await r.body()).length; } catch { /* ignore */ } });
    await page.goto(url, { waitUntil: 'networkidle' });
    const sw = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    check(sw[0] <= sw[1], `${w}px: no horizontal scroll (${sw[0]} <= ${sw[1]})`);

    const sim = async (src, dst, svc, ruleset = 'device', model = 'first') => {
      await page.check(`input[name="ruleset"][value="${ruleset}"]`);
      await page.check(`input[name="model"][value="${model}"]`);
      await page.selectOption('#src', src);
      await page.selectOption('#dst', dst);
      await page.selectOption('#svc', svc);
      await page.click('#sim button[type="submit"]');
      return page.evaluate(() => [document.querySelector('#result .verdict').textContent, document.querySelector('#result .ruleline').textContent]);
    };
    if (w === 1440 || w === 390) {
      let r = await sim('fin', 'pm', 'icmp');
      check(r[0] === 'PERMIT' && r[1].startsWith('70 permit'), `${w}px: Finance → PM permitted by line 70`);
      r = await sim('fin', 'design', 'icmp');
      check(r[0] === 'DENY' && r[1] === '120 deny ip any any', `${w}px: Finance → Design denied by line 120`);
      r = await sim('isp', 'srv-web', 'http');
      check(r[0] === 'DENY' && r[1].includes('PM-OUT-IN'), `${w}px: unsolicited inbound dropped by PM-OUT-IN`);
      r = await sim('conf', 'design', 'icmp', 'plan');
      check(r[0] === 'PERMIT' && r[1].includes('192.168.10.224 0.0.0.7 any'), `${w}px: planning listing lets Conference reach Design`);
      r = await sim('it', 'fin', 'icmp', 'device', 'round');
      check(r[0] === 'DENY' && r[1] === '120 deny ip any any', `${w}px: round trip drops the Finance reply`);
      const blocked = await page.locator('#route-layer .block').count();
      check(blocked === 1, `${w}px: deny marker drawn on the map`);
      await page.check('input[name="vmode"][value="device-first"]');
      await page.click('#replay');
      await page.waitForFunction(() => !document.querySelector('#replay').disabled);
      const vsum = await page.textContent('#vsum');
      check(vsum.startsWith('16 of 17'), `${w}px: replay gives "${vsum}"`);
      const miss = await page.locator('#vtable tr.miss').count();
      check(miss === 1, `${w}px: exactly one mismatched row`);
      await page.fill('#rule-q', 'Finance');
      const visible = await page.locator('#rtable tbody tr:visible').count();
      check(visible > 0 && visible < 20, `${w}px: rules search filters (${visible} rows)`);
      await page.fill('#rule-q', '');
      await page.focus('#map .zone[data-info="hr"]');
      const info = await page.textContent('#info');
      check(info.includes('192.168.10.128/27') && info.includes('192.168.10.129'), `${w}px: focusing HR shows subnet and gateway`);
      // Reset to the default view for screenshots.
      await sim('design', 'srv-web', 'http');
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({ path: path.join(ROOT, 'img', `screenshot-${w}.png`), fullPage: false });
      await page.locator('#explorer').screenshot({ path: path.join(ROOT, 'img', `explorer-${w}.png`) });
      console.log(`     page weight ${bytes} bytes`);
      check(bytes < 400 * 1024, `${w}px: page weight under 400 KB`);
    }
    check(errors.length === 0, `${w}px: no console errors ${errors.length ? JSON.stringify(errors) : ''}`);
    await ctx.close();
  }

  // Keyboard: Tab from the top reaches the skip link first, then the nav.
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(url);
  await page.keyboard.press('Tab');
  check((await page.evaluate(() => document.activeElement.className)) === 'skip', 'first Tab lands on the skip link');
  // Animated run (motion allowed): packet appears, then the route completes.
  await page.selectOption('#src', 'fin');
  await page.selectOption('#dst', 'design');
  check(await page.locator('#route-layer .packet').count() === 1, 'packet animates when motion is allowed');
  await page.waitForTimeout(1600);
  check(await page.locator('#route-layer .block').count() === 1, 'deny marker appears after the animation');
  await ctx.close();

  await browser.close();
  server.close();
  if (failures.length) { console.error(`${failures.length} check(s) failed`); process.exit(1); }
  console.log('all browser checks passed');
}
main().catch((e) => { console.error(e); process.exit(1); });
