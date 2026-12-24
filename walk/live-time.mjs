// The line of time and a region's From and Until, walked live: on the practice world (its key and PIN are
// published on the docs' Keys and PINs page and it goes back to its own copy every night), or on any world of
// your own. A region drawn, its two dates given on its card, read back from the server, undone and done again;
// the map at a date before it and at one inside it; Play; and nothing written by looking. Teardown: every Zone
// and Marker the walk made, deleted by its recorded id and read back.
//
//   LIVE_KEY=ow_w_… LIVE_PIN=… [LIVE_MAP='Moppetopia Space Map'] [LIVE_BASE=https://maps.onlyworlds.com] node walk/live-time.mjs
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
  console.error('live-time: set LIVE_KEY (a write key) and LIVE_PIN (its PIN).');
  process.exit(2);
}
mkdirSync('.scratch/live', { recursive: true });
const made = { zones: new Set(), markers: new Set() };
const keep = () => writeFileSync('.scratch/live-time-ids.json', JSON.stringify({ zones: [...made.zones], markers: [...made.markers] }, null, 2));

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
  console.error('live-time: watchdog, 240 s; tearing down');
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
const snap = (name) => page.screenshot({ path: `.scratch/live/time-${name}.png` }).catch(() => {});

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
  const NAME = `Walked march ${stamp}`;
  const { zone } = await draw('polygon', [[300, 300], [700, 300], [700, 600], [300, 600]], NAME);
  check('a region is drawn, and has no dates', !!zone && zone.start_date == null && zone.end_date == null, JSON.stringify([zone?.start_date, zone?.end_date]));
  const dates = async () => { const z = (await direct('GET', `/zone/${zone.id}/`)).json; return [z.start_date ?? null, z.end_date ?? null].join(' to '); };
  const time = () => page.evaluate(() => window.__mapper.time);
  const there = () => page.evaluate((i) => window.__mapper.zones().some((z) => z.element === i), zone.id);
  // The words of the page's own writes, so that a look can be told from a change.
  const writes = [];
  page.on('request', (r) => { if (r.url().startsWith(`${KEEL}/api/`) && !['GET', 'OPTIONS'].includes(r.method())) writes.push(r.method()); });
  if (!(await page.locator('.zf-from').isVisible())) await press([500, 450]);
  await page.fill('.zf-from', '-120');
  await page.press('.zf-from', 'Tab');
  await idle();
  check('From is in the world', (await dates()) === '-120 to ', await dates());
  await page.fill('.zf-until', '340');
  await page.press('.zf-until', 'Tab');
  await idle();
  check('Until is in the world, From as it was', (await dates()) === '-120 to 340', `${await dates()} ${await said()}`);
  await page.fill('.zf-until', '-500');
  await page.press('.zf-until', 'Tab');
  await idle();
  check('Until before From is not written', (await dates()) === '-120 to 340' && (await page.locator('.zf-fault:not([hidden])').count()) === 1, await dates());
  await page.press('.zf-until', 'Escape');
  await page.fill('.zf-until', '2147483647');
  await page.press('.zf-until', 'Tab');
  await idle();
  check('the largest date the server holds is taken', (await dates()) === '-120 to 2147483647', `${await dates()} ${await said()}`);
  await sleep(600);
  await page.click('.board-bar .undo');
  await idle();
  check('undone', (await dates()) === '-120 to 340', await dates());
  const n = writes.length;
  const t = await time();
  check('the map has its line, with both dates on it', t.shown && t.marks.includes(-120) && t.marks.includes(340), JSON.stringify(t.marks));
  await page.focus('.time-track');
  await page.keyboard.press('Home');
  const seen = [];
  for (let i = 0; i < t.marks.length; i++) {
    const d = (await time()).date;
    if ((await there()) !== (d >= -120 && d < 340)) seen.push(d);
    await page.keyboard.press('ArrowRight');
  }
  check('at every mark the region is there from -120 up to 340, and not at 340', seen.length === 0, `${t.marks.length} marks, wrong at ${seen.join(', ') || 'none'}`);
  check('the date is said', !!(await page.getAttribute('.time-track', 'aria-valuetext')), await page.getAttribute('.time-track', 'aria-valuetext'));
  await snap('last');
  await page.keyboard.press('Home');
  await page.click('.time-play');
  check('Play goes on by itself', await until((d) => window.__mapper.time.date > d, t.marks[0], 15_000), JSON.stringify((await time()).date));
  await snap('play');
  await page.focus('.time-track');
  await page.keyboard.press('Escape');
  check('Escape brings all dates back', (await time()).date === null && (await there()));
  check('nothing was written by looking', writes.length === n, writes.slice(n).join());
  check('no page errors', errors.length === 0, errors.join(' | '));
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
console.log(failures ? `live-time: ${failures} failed` : 'live-time: all passed');
process.exit(failures ? 1 : 0);
