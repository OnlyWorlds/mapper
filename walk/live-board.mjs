// The board's done-when, walked live: on a world of the walker's own, with a write key made for the
// walk and the account's PIN, in Chromium at a desk. The board made (New map); five elements placed
// and moved; one undo that takes a Pin back out of the world (read back 404 or 410); a reload with
// the key and the PIN pasted again showing the same board less the one; a Pin moved by a second hand
// (this walk's own direct patch) and then moved on the board: refused, with its reason on screen.
// Teardown: the Map and every Pin the walk made, deleted by their recorded ids and read back.
//
//   LIVE_KEY=ow_w_… LIVE_PIN=… [LIVE_BASE=https://maps.onlyworlds.com] [LIVE_KEEL=https://www.onlyworlds.com] node walk/live-board.mjs
//
// The key and the PIN are read from the environment and never printed. Every id the walk makes is
// written as it is made to .scratch/live-board-ids.json, so a walk cut short leaves its record.
// LIVE_PLAYED=1 walks the same steps against the played keel (walk/keel.mjs) and this build (dist,
// or MAPPER_DIST), nothing reaching any server: the script's own check. The page itself always
// writes to www.onlyworlds.com; LIVE_KEEL is where this walk's own direct calls and teardown go.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { KEYS, makeKeel, WORLD_PIN } from './board.mjs';
import { routeKeel } from './keel.mjs';
import { serve } from './serve.mjs';

const PLAYED = process.env.LIVE_PLAYED === '1';
const KEEL = (process.env.LIVE_KEEL ?? 'https://www.onlyworlds.com').replace(/\/+$/, '');
const KEY = process.env.LIVE_KEY ?? (PLAYED ? KEYS.OWN : null);
const PIN = process.env.LIVE_PIN ?? (PLAYED ? WORLD_PIN : null);
if (!KEY || !PIN) {
  console.error('live-board: set LIVE_KEY (a write key for a world of your own) and LIVE_PIN (its PIN), or LIVE_PLAYED=1.');
  process.exit(2);
}
const ELSEWHERE_TAIL = 'was changed somewhere else since this page read it (another tab, Atlas or someone else). It is shown as it is now; your change was not saved.';
mkdirSync('.scratch/live', { recursive: true });
const RECORD = '.scratch/live-board-ids.json';
const made = { map: null, pins: [] };
const keep = () => writeFileSync(RECORD, JSON.stringify(made, null, 2));
keep();

let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const keel = PLAYED ? makeKeel() : null;
const site = PLAYED ? await serve(process.env.MAPPER_DIST ?? 'dist', Number(process.env.MAPPER_PORT ?? 4192)) : null;
const BASE = (process.env.LIVE_BASE ?? (site ? site.url : 'https://maps.onlyworlds.com')).replace(/\/+$/, '');

/** The walk's own call to keel, with the key and the PIN: the second hand, and the teardown. */
async function direct(method, path, body) {
  // The PIN goes only on writes: a read sent with it would be checked on the account's wall.
  const headers = { 'API-Key': KEY, ...(method === 'GET' ? {} : { 'API-Pin': PIN }), 'Content-Type': 'application/json', 'X-OW-Client': 'mapper-walk' };
  const url = `${KEEL}/api/v2${path}`;
  if (keel) {
    const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    const a = keel.handle({ method, url, headers: lower, body: body === undefined ? null : JSON.stringify(body) });
    return { status: a.status, json: a.body ? JSON.parse(a.body) : null };
  }
  const r = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text();
  let json = null;
  try {
    json = t ? JSON.parse(t) : null;
  } catch {
    /* not JSON */
  }
  return { status: r.status, json };
}

const browser = await chromium.launch();
const watchdog = setTimeout(async () => {
  console.error('live-board: watchdog, 600 s; tearing down');
  await teardown().catch(() => {});
  process.exit(2);
}, 600_000);
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
if (keel) await routeKeel(ctx, keel);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && !/^Failed to load resource/.test(m.text()) && errors.push(m.text()));
const snap = (name) => page.screenshot({ path: `.scratch/live/board-${name}.png` }).catch(() => {});
const until = (fn, arg, ms = 20_000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
const idle = () => until(() => !window.__mapper?.board?.queued, null, 60_000);
const board = () => page.evaluate(() => window.__mapper.board);
const screenOf = (x, y) => page.evaluate(([a, b]) => window.__mapper.pointOf(a, b, 0), [x, y]);
const pinsDrawn = () => page.evaluate(() => window.__mapper.pins());

async function paste() {
  await page.fill('#world-key', KEY);
  await page.click('.key-form .open-key');
  await page.waitForSelector('#world-pin', { state: 'visible', timeout: 20_000 });
  await page.fill('#world-pin', PIN);
  await page.click('.key-form .open-pin');
}
async function drag(from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 10, from.y + ((to.y - from.y) * i) / 10);
  await page.mouse.up();
}

async function teardown() {
  const out = [];
  for (const id of made.pins) {
    const d = await direct('DELETE', `/pin/${id}/`);
    const r = await direct('GET', `/pin/${id}/`);
    out.push([id, d.status, r.status]);
  }
  if (made.map) {
    const d = await direct('DELETE', `/map/${made.map}/`);
    const r = await direct('GET', `/map/${made.map}/`);
    out.push([made.map, d.status, r.status]);
  }
  return out;
}

try {
  // 1. The key and its PIN, then New map.
  await page.goto(`${BASE}/`);
  await paste();
  await page.waitForSelector('.world-page .new-map-open', { timeout: 30_000 });
  const world = new URL(page.url()).searchParams.get('world');
  await page.click('.new-map-open');
  const name = `Board walk ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
  await page.fill('#new-map-name', name);
  await page.click('.make-map');
  await until((n) => window.__mapper?.scene?.complete === true && document.querySelector('.map-name')?.textContent === n, name, 30_000);
  made.map = new URL(page.url()).searchParams.get('map');
  keep();
  const mapRead = made.map ? await direct('GET', `/map/${made.map}/`) : { status: 0 };
  check('the board is made: a Map 2000 by 2000 in the world, its page open as a board', mapRead.status === 200 && mapRead.json?.width === 2000 && (await board())?.on === true, `${mapRead.status} ${made.map}`);
  await snap('made');

  // 2. Five placed by drag, each moved once.
  await until(() => document.querySelectorAll('.board-row:not(.on-map)').length >= 5, null, 30_000);
  const names = await page.evaluate(() => [...document.querySelectorAll('.board-row:not(.on-map) .row-name')].slice(0, 5).map((n) => n.textContent));
  const spots = [[300, 1500], [600, 1500], [900, 1500], [300, 1100], [600, 1100]];
  for (let i = 0; i < 5; i++) {
    const row = page.locator('.board-row:not(.on-map)', { hasText: names[i] }).first();
    const b = await row.boundingBox();
    await drag({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, await screenOf(spots[i][0], spots[i][1]));
    await idle();
    const drawn = await pinsDrawn();
    for (const p of drawn) {
      const id = p.id.replace(/^pin:/, '');
      if (!made.pins.includes(id)) made.pins.push(id);
    }
    keep();
    await drag(await screenOf(spots[i][0], spots[i][1]), await screenOf(spots[i][0] + 80, spots[i][1] + 60));
    await idle();
  }
  const read5 = await Promise.all(made.pins.map((id) => direct('GET', `/pin/${id}/`)));
  const placed = read5.filter((r) => r.status === 200);
  check('five placed and moved: five Pins in the world, each where it was moved', made.pins.length === 5 && placed.length === 5 && placed.every((r, i) => Math.abs(r.json.x - (spots[i][0] + 80)) <= 6 && Math.abs(r.json.y - (spots[i][1] + 60)) <= 6), JSON.stringify(read5.map((r) => [r.status, r.json?.x, r.json?.y])));
  check('no refusal said', !(await board()).status, (await board()).status);
  await snap('five');

  // 3. One undo that deletes a Pin: Undo the last move, then Undo its place.
  await page.click('.board-bar .undo');
  await idle();
  const undoWords = await page.locator('.board-bar .undo').innerText();
  await page.click('.board-bar .undo');
  await idle();
  const gone = made.pins[4];
  const back = await direct('GET', `/pin/${gone}/`);
  check('one undo deletes a Pin: read back 404 or 410', undoWords.startsWith('Undo placing ') && (back.status === 404 || back.status === 410), `${undoWords} -> ${back.status}`);

  // 4. A reload, the key and the PIN pasted again: the same board less the one.
  const expect4 = made.pins.slice(0, 4).sort();
  await page.reload();
  if (await page.locator('#world-key').count()) await paste();
  else {
    await page.goto(`${BASE}/`);
    await paste();
    await page.waitForSelector('.world-page .map-row', { timeout: 30_000 });
    await page.click(`button.map-row[data-map="${made.map}"]`);
  }
  await until(() => window.__mapper?.scene?.complete === true && window.__mapper?.board?.on === true, null, 30_000);
  const after = (await pinsDrawn()).map((p) => p.id.replace(/^pin:/, '')).sort();
  check('a reload with the key and PIN pasted again shows the same board less the one', JSON.stringify(after) === JSON.stringify(expect4), `${after.length} drawn`);
  await snap('reloaded');

  // 5. A second hand moves a Pin; the board's move of it is refused, its reason on screen.
  const target = made.pins[0];
  const second = await direct('PATCH', `/pin/${target}/`, { x: 1700, y: 300 });
  check('the second hand’s move lands', second.status === 200, String(second.status));
  const p0 = (await pinsDrawn()).find((p) => p.id === `pin:${target}`);
  await drag(await screenOf(p0.x, p0.y), await screenOf(p0.x + 100, p0.y - 100));
  await idle();
  const said = await page.locator('.board-status').innerText().catch(() => '');
  const now = await direct('GET', `/pin/${target}/`);
  check('moved on the board after: refused, B5’s words on screen, the Pin drawn where the second hand put it', said.endsWith(ELSEWHERE_TAIL) && now.json?.x === 1700 && (await pinsDrawn()).find((p) => p.id === `pin:${target}`)?.x === 1700, `${said} / ${now.json?.x}`);
  await snap('refused');
  check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  void world;
} catch (e) {
  check('the walk ran to its end', false, String(e?.message ?? e).split('\n')[0]);
} finally {
  const out = await teardown().catch((e) => [[String(e)]]);
  const clean = out.every((r) => r.length === 3 && (r[2] === 404 || r[2] === 410));
  check('teardown: every Pin and the Map the walk made deleted by id and read back gone', clean, JSON.stringify(out));
  clearTimeout(watchdog);
  await browser.close();
  await site?.close();
}
console.log(`live-board${PLAYED ? ' (played)' : ''}: ${failures ? `${failures} failed` : 'all passed'}`);
process.exit(failures ? 1 : 0);
