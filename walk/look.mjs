// The live look: the built page against the real OnlyWorlds, keyless, read only. Moppetopia's maps
// and Sikelia's two largest, at a desk and at 390, with the measure readout on Sikelia's map
// "Sikelia". One page per size, moving inside the app so the world is read once a size; the page
// keeps to one request at a time and waits out a 429 itself.
//   npm run build && node walk/look.mjs [chromium|firefox]
// Then the home, a world's page, its press and a layout with its List (and a pressed Pin, and the
// List while a read waits: the one 429 played here, every other answer the server's own), and
// Sikelia's long list and its Back, in light and dark at 1366 and 390 (LOOK=screens takes only these).
// Screenshots go to .scratch/look/.
import { chromium, firefox } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { serve } from './serve.mjs';
import { MOPPETOPIA as M, SIKELIA as S, M_ELEMENT, M_LAYOUT, M_MAP, M_SPACE, S_BIG } from './worlds.mjs';

const which = process.argv[2] === 'firefox' ? 'firefox' : 'chromium';
const engine = which === 'firefox' ? firefox : chromium;
mkdirSync('.scratch/look', { recursive: true });
const site = await serve(process.env.MAPPER_DIST ?? 'dist', Number(process.env.MAPPER_PORT ?? 4187));
const browser = await engine.launch();
const watchdog = setTimeout(() => {
  console.error('look: watchdog, 900 s');
  process.exit(2);
}, 900_000);
let failures = 0;

// LOOK=screens takes only the second part: the home and the world pages in light and dark.
for (const [vp, opts] of process.env.LOOK === 'screens' ? [] : [
  ['desk', { viewport: { width: 1440, height: 900 } }],
  ['390', { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 3, ...(which === 'chromium' ? { isMobile: true } : {}) }],
]) {
  const page = await browser.newPage(opts);
  const errors = [];
  let reads = 0;
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => r.url().startsWith('https://www.onlyworlds.com/api/') && reads++);
  const snap = (name) => page.screenshot({ path: `.scratch/look/${which}-${vp}-${name}.png` });
  const complete = () => page.waitForFunction(() => window.__mapper.scene?.complete && !document.querySelector('.status')?.textContent.includes('is being'), null, { timeout: 300_000 });
  const go = (search) => page.evaluate((s) => { history.pushState(null, '', s); dispatchEvent(new PopStateEvent('popstate')); }, search);
  const line = async (label) => {
    const s = await page.evaluate(() => window.__mapper.scene);
    console.log(`${which} ${vp} ${label}: ${JSON.stringify(s?.counts)} out ${JSON.stringify(s?.out)} derive ${s?.ms?.toFixed(1)} ms, ${reads} reads so far`);
  };

  await page.goto(`${site.url}/?world=${M}`);
  await page.waitForSelector('.map-row');
  await page.waitForTimeout(1500);
  await snap('moppetopia-maps');
  // By id: a map's name is the world's to change (MoppetopiaMap was renamed on the live world).
  for (const id of [M_MAP, M_SPACE, M_LAYOUT]) {
    const name = (await page.textContent(`button.map-row[data-map="${id}"] .row-name`))?.trim() ?? id;
    await page.click(`button.map-row[data-map="${id}"]`);
    await complete();
    await page.waitForTimeout(600);
    await line(name);
    await snap(`moppetopia-${name.replace(/\W+/g, '-').toLowerCase()}`);
    await page.click('button.back');
    await page.waitForSelector('.map-row');
  }
  await go(`?world=${M}&type=location&element=${M_ELEMENT}`);
  await complete();
  await page.waitForTimeout(600);
  await snap('moppetopia-element');

  await go(`?world=${S}&map=${S_BIG}&measure=1`);
  await complete();
  await page.waitForTimeout(800);
  await line('Sikelia');
  await snap('sikelia');
  if (vp === 'desk') {
    const b = await page.locator('canvas.surface').boundingBox();
    const mx = b.x + b.width / 2;
    const my = b.y + b.height / 2;
    await page.mouse.move(mx, my);
    for (let r = 0; r < 3; r++) {
      await page.mouse.down();
      for (let i = 0; i < 30; i++) await page.mouse.move(mx + Math.sin(i / 5) * 200, my + Math.cos(i / 5) * 120);
      await page.mouse.up();
      for (let i = 0; i < 10; i++) {
        await page.mouse.wheel(0, r % 2 ? 120 : -120);
        await page.waitForTimeout(16);
      }
    }
    await page.waitForTimeout(400);
    console.log(`${which} desk measure, live: ${await page.textContent('.readout')}`);
    await snap('sikelia-measured');
  }
  await go(`?world=${S}`);
  await page.waitForSelector('.map-row');
  await page.click('.map-row:has(.row-name:text-is("Sikelia: layout"))');
  await complete();
  await page.waitForTimeout(800);
  await line('Sikelia: layout');
  await snap('sikelia-layout');
  const real = errors.filter((e) => !/^Failed to load resource/.test(e));
  console.log(`${which} ${vp}: ${reads} reads, ${real.length} console errors`);
  for (const e of real) console.log(`  error: ${e}`);
  failures += real.length;
  await page.close();
}

// The second part: the home, a world's page and its press, a layout over its ground and its List, and
// Sikelia's long list and its Back, in light and dark, at a laptop's 1366 and at 390.
for (const scheme of ['light', 'dark']) {
  for (const [vp, opts] of [
    ['1366', { viewport: { width: 1366, height: 768 } }],
    ['390', { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 3, ...(which === 'chromium' ? { isMobile: true } : {}) }],
  ]) {
    const page = await browser.newPage({ ...opts, colorScheme: scheme });
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(String(e)));
    const tag = `${which}-${vp}-${scheme}`;
    const snap = (name, full = false) => page.screenshot({ path: `.scratch/look/${tag}-${name}.png`, fullPage: full });
    const complete = () => page.waitForFunction(() => window.__mapper.scene?.complete && !document.querySelector('.status')?.textContent.includes('is being'), null, { timeout: 300_000 });
    const list = async (name) => {
      await page.click('.bar button[aria-controls="panel"]');
      await page.waitForTimeout(300);
      await snap(name);
      await page.click('.bar button[aria-controls="panel"]');
    };

    await page.goto(`${site.url}/`);
    await page.waitForSelector('.demos .world-card');
    await page.waitForTimeout(1500);
    await snap('home', true);
    await page.click('.how summary');
    await page.waitForTimeout(200);
    await snap('home-how-open');

    await page.goto(`${site.url}/?world=${M}`);
    await page.waitForSelector('.map-row');
    await page.waitForTimeout(1500);
    await snap('moppetopia-page', true);
    await page.click('.links3d-offer button.links3d-press');
    await page.waitForTimeout(400);
    await snap('moppetopia-draw-running');
    await page.waitForFunction(() => !!window.__mapper.links3d && window.__mapper.scene?.complete, null, { timeout: 300_000 });
    await page.waitForTimeout(1500);
    await snap('moppetopia-draw');
    await list('moppetopia-draw-list');
    await page.click('.bar button.back');
    await page.waitForSelector('.map-row');
    await page.click('.map-row:has(.row-name:text-is("Moppetopia: layout"))');
    await complete();
    await page.waitForTimeout(1500);
    await snap('moppetopia-layout');
    await list('moppetopia-layout-list');
    // A Pin pressed right of the middle: its name beside it, clear of the card.
    const pts = await page.evaluate(() => window.__mapper.pins().map((p) => window.__mapper.screenOf(p.id)).filter((q) => q && q.x > 30 && q.x < innerWidth - 30 && q.y > 160 && q.y < innerHeight - 30).sort((a, b) => a.x - b.x));
    if (pts.length) {
      const q = pts[Math.floor(pts.length * 0.7)];
      if (vp === '390') await page.touchscreen.tap(q.x, q.y);
      else await page.mouse.click(q.x, q.y);
      await page.waitForTimeout(1200);
      await snap('moppetopia-layout-pressed');
    }
    await page.click('.bar button.back');
    // The same layout opened while a read waits: the List's rows not read yet, the count line partial.
    // Only the first Markers read is answered here, with a 429; the page waits it out and reads again.
    let held = false;
    await page.route('https://www.onlyworlds.com/api/v2/marker/**', (route) => {
      if (held) return route.continue();
      held = true;
      return route.fulfill({ status: 429, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'RateLimit-Reset', 'RateLimit-Reset': '6' }, body: JSON.stringify({ error: { code: 'rate_limited', message: 'Too many requests.' } }) });
    });
    await page.goto(`${site.url}/?world=${M}&map=${M_LAYOUT}`);
    await page.waitForSelector('.status .wait', { timeout: 60_000 });
    await page.click('.bar button[aria-controls="panel"]');
    await page.waitForTimeout(300);
    await snap('moppetopia-layout-wait-list');
    await page.click('.bar button[aria-controls="panel"]');
    await complete();
    await page.unroute('https://www.onlyworlds.com/api/v2/marker/**');

    await page.goto(`${site.url}/?world=${S}`);
    await page.waitForSelector('.map-row');
    await page.waitForTimeout(1000);
    await snap('sikelia-page');
    await page.locator('.layouts-part').scrollIntoViewIfNeeded();
    await snap('sikelia-press');
    await page.click('.maps-part .part-more button');
    const far = page.locator('.maps-part .map-row').nth(150);
    await far.scrollIntoViewIfNeeded();
    await page.waitForTimeout(800);
    await snap('sikelia-list-before');
    await far.click();
    await page.waitForSelector('.bar button.back');
    await page.waitForTimeout(1500);
    await page.click('.bar button.back');
    await page.waitForSelector('.map-row');
    await page.waitForTimeout(1200);
    await snap('sikelia-list-back');
    const real = errors.filter((e) => !/^Failed to load resource/.test(e));
    console.log(`${which} ${vp} ${scheme}: ${real.length} console errors`);
    for (const e of real) console.log(`  error: ${e}`);
    failures += real.length;
    await page.close();
  }
}
clearTimeout(watchdog);
await browser.close();
await site.close();
process.exit(failures ? 1 : 0);
