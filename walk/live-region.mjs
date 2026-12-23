// Regions and roads, walked live: on the practice world (its key and PIN are published on the docs'
// Keys and PINs page and it goes back to its own copy every night), or on any world of your own.
// A region drawn on a picture map, named and saved; a point of it moved; that undone; the region
// deleted and the delete undone; a road drawn; then a point of the region moved by a second hand
// (this walk's own direct patch) and the outline changed on the page, whose answer must not write
// over it. Every step is read back from the server. Teardown: every Zone and Marker the walk made,
// deleted by its recorded id and read back.
//
//   LIVE_KEY=ow_w_… LIVE_PIN=… [LIVE_MAP='Moppetopia Space Map'] [LIVE_BASE=https://maps.onlyworlds.com] node walk/live-region.mjs
//
// With no LIVE_BASE it serves this build (dist, or MAPPER_DIST). The key and the PIN are read from the
// environment and never printed.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { serve } from './serve.mjs';

const KEEL = 'https://www.onlyworlds.com';
const KEY = process.env.LIVE_KEY;
const PIN = process.env.LIVE_PIN;
const MAP = process.env.LIVE_MAP ?? 'Moppetopia Space Map';
if (!KEY || !PIN) {
  console.error('live-region: set LIVE_KEY (a write key) and LIVE_PIN (its PIN).');
  process.exit(2);
}
mkdirSync('.scratch/live', { recursive: true });
const made = { zones: new Set(), markers: new Set() };
const keep = () => writeFileSync('.scratch/live-region-ids.json', JSON.stringify({ zones: [...made.zones], markers: [...made.markers] }, null, 2));

let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The walk's own call to the server: the reads back, the second hand and the teardown. */
async function direct(method, path, body) {
  for (let turn = 0; ; turn++) {
    const r = await fetch(`${KEEL}/api/v2${path}`, {
      method,
      headers: { 'API-Key': KEY, ...(method === 'GET' ? {} : { 'API-Pin': PIN }), 'Content-Type': 'application/json', 'X-OW-Client': 'mapper-walk' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (r.status === 429 && turn < 2) {
      await sleep((Number(r.headers.get('retry-after')) || 20) * 1000);
      continue;
    }
    const t = await r.text();
    return { status: r.status, json: t ? JSON.parse(t) : null };
  }
}
/** Every row of a type the walk may have made, by name; and the points of a region, in order. */
const zonesNamed = async (name) => (await direct('GET', '/zone/?limit=100')).json.data.filter((z) => z.name === name);
const points = async (zone) => (await direct('GET', `/marker/?zone=${zone}&limit=100`)).json.data.filter((m) => m.zone === zone).sort((a, b) => a.order - b.order);
const xy = (rows) => rows.map((m) => [Math.round(m.x), Math.round(m.y)]);
const near = (a, b, d = 3) => a.length === b.length && a.every((p, i) => Math.abs(p[0] - b[i][0]) <= d && Math.abs(p[1] - b[i][1]) <= d);

async function teardown() {
  const left = [];
  for (const [type, ids] of [['marker', made.markers], ['zone', made.zones]]) {
    for (const id of ids) {
      await direct('DELETE', `/${type}/${id}/`);
      const r = await direct('GET', `/${type}/${id}/`);
      if (![404, 410].includes(r.status)) left.push(`${type} ${id} ${r.status}`);
    }
  }
  return left;
}

const site = process.env.LIVE_BASE ? null : await serve(process.env.MAPPER_DIST ?? 'dist', Number(process.env.MAPPER_PORT ?? 4193));
const BASE = (process.env.LIVE_BASE ?? site.url).replace(/\/+$/, '');
const browser = await chromium.launch();
const watchdog = setTimeout(async () => {
  console.error('live-region: watchdog, 240 s; tearing down');
  console.error('left:', await teardown().catch((e) => String(e)));
  process.exit(2);
}, 240_000);
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
const until = (fn, arg, ms = 20_000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const idle = async () => (await until(() => !window.__mapper?.board?.queued, null, 60_000)) && (await sleep(300));
const at = (x, y) => page.evaluate(([a, b]) => window.__mapper.pointOf(a, b, 0), [x, y]);
const said = () => page.evaluate(() => { const e = document.querySelector('.board-status'); return e && !e.hidden ? e.innerText.trim() : null; });
const press = async ([x, y]) => { const p = await at(x, y); await page.mouse.move(p.x, p.y); await page.mouse.click(p.x, p.y); await sleep(120); };
async function dragPoint(from, to) {
  const a = await at(...from);
  const b = await at(...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / 8, a.y + ((b.y - a.y) * i) / 8);
  await page.mouse.up();
  await sleep(150);
}
async function draw(shape, pts, name) {
  await page.click('.draw-press');
  await page.click(`.draw-row[data-shape="${shape}"]`);
  for (const p of pts) await press(p);
  await page.keyboard.press('Enter');
  await page.fill('.zf-name', name);
  await page.click('.zone-add');
  await until(() => window.__mapper.tool === null, null, 30_000);
  await idle();
  const [zone] = await zonesNamed(name);
  if (!zone) return { zone: null, rows: [] };
  made.zones.add(zone.id);
  const rows = await points(zone.id);
  rows.forEach((m) => made.markers.add(m.id));
  keep();
  return { zone, rows };
}
const snap = (name) => page.screenshot({ path: `.scratch/live/region-${name}.png` }).catch(() => {});

try {
  const stamp = new Date().toISOString().slice(11, 19);
  await page.goto(`${BASE}/`);
  await page.fill('#world-key', KEY);
  await page.click('.key-form .open-key');
  await page.waitForSelector('#world-pin', { state: 'visible', timeout: 20_000 });
  await page.fill('#world-pin', PIN);
  await page.click('.key-form .open-pin');
  await page.locator('button.map-row', { hasText: MAP }).first().click({ timeout: 30_000 });
  await until((n) => window.__mapper?.scene?.complete === true && document.querySelector('.map-name')?.textContent === n, MAP, 30_000);
  check('the picture map opens with Draw on its bar', await page.locator('.draw-press').isVisible());

  // 1. A region, drawn, named, saved.
  const square = [[200, 1300], [420, 1290], [440, 1480], [210, 1500]];
  const name = `Walked fen ${stamp}`;
  const a = await draw('polygon', square, name);
  check('a region is saved: one Zone, its four points in order, on this map', !!a.zone && near(xy(a.rows), square) && a.zone.shape === 'polygon', JSON.stringify([a.zone?.shape, xy(a.rows), await said()]));
  await snap('drawn');

  // 2. One point moved, then undone.
  if (!(await page.locator('.zone-card').count())) await press([320, 1400]);
  await page.waitForSelector('.zone-card', { timeout: 5000 });
  await page.click('.zone-reshape');
  await dragPoint(square[1], [520, 1240]);
  await page.click('.tool-done');
  await idle();
  const moved = xy(await points(a.zone.id));
  check('a moved point is saved, and only that one', near(moved, [square[0], [520, 1240], square[2], square[3]]), JSON.stringify(moved));
  await page.keyboard.press('Control+z');
  await idle();
  const back = xy(await points(a.zone.id));
  check('undo puts it back', near(back, square), JSON.stringify([back, await said()]));

  // 3. Deleted, and the delete undone.
  if (!(await page.locator('.zone-card').count())) await press([320, 1400]);
  await page.waitForSelector('.zone-card', { timeout: 5000 });
  await sleep(600);
  await page.click('.zone-delete');
  await page.waitForSelector('.zone-delete-yes', { timeout: 10_000 });
  await page.click('.zone-delete-yes');
  await idle();
  const gone = await direct('GET', `/zone/${a.zone.id}/`);
  check('a deleted region is gone, its points with it', gone.status === 410 && (await points(a.zone.id)).length === 0, `${gone.status} ${await said()}`);
  await page.keyboard.press('Control+z');
  await idle();
  const again = await direct('GET', `/zone/${a.zone.id}/`);
  const put = await points(a.zone.id);
  put.forEach((m) => made.markers.add(m.id));
  keep();
  check('undo brings the region back under its own id, points and all', again.status === 200 && again.json?.name === name && near(xy(put), square), JSON.stringify([again.status, xy(put), await said()]));

  // 4. A road.
  const road = [[600, 1450], [760, 1400], [900, 1480]];
  const r = await draw('line', road, `Walked road ${stamp}`);
  check('a road is saved as a line of three points', !!r.zone && near(xy(r.rows), road), JSON.stringify([r.zone?.shape, xy(r.rows), await said()]));

  // 5. Somebody else moves a point the page still shows at its old place; the page then moves the same one.
  if (!(await page.locator('.zone-card').count()) || !(await page.locator('.zf-name').inputValue()).startsWith('Walked fen')) await press([320, 1400]);
  await page.waitForSelector('.zone-card', { timeout: 5000 });
  const theirs = put[2];
  const patch = await direct('PATCH', `/marker/${theirs.id}/`, { x: 470, y: 1530 });
  await page.click('.zone-reshape');
  await dragPoint(square[2], [380, 1440]);
  await page.click('.tool-done');
  await idle();
  const now = xy(await points(a.zone.id))[2];
  const words = await said();
  check('a point somebody else moved is not written over, and the page says so', patch.status === 200 && near([now], [[470, 1530]]) && !!words, JSON.stringify([patch.status, now, words]));
  await snap('elsewhere');
  check('no error on the page', errors.length === 0, errors.join(' | ').slice(0, 300));
} catch (e) {
  failures++;
  console.log('FAIL the walk stopped:', String(e?.stack ?? e).slice(0, 600));
  await snap('stopped');
} finally {
  const left = await teardown().catch((e) => [String(e)]);
  check('teardown: every row the walk made is gone', left.length === 0, left.join(', '));
  clearTimeout(watchdog);
  await browser.close();
  await site?.close();
}
console.log(failures ? `live-region: ${failures} failed` : 'live-region: all passed');
process.exit(failures ? 1 : 0);
