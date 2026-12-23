// A map from a person's own picture, walked against the real server: this build (dist, or MAPPER_DIST)
// answered in the browser under the site's own address, every other request real. Only for a world of
// your own that holds nothing you would miss; every row and picture made is taken out again.
//
//   1. A photo with its camera's words in it is dropped, three things are placed, a region and a line
//      drawn; nothing is sent. Saved with a world key. Read back from the server row by row; the
//      picture is fetched from its address and searched for the camera's words and the file's name.
//   2. The saved map opened by its address in a browser that never saw it.
//   3. A second map whose save lands while its answer is lost on the way: Save is pressed again, and
//      the world holds each row once.
//   4. A third, cut the same way, then Give up: the map, its regions and its picture leave the world; new elements stay, as it says.
//
//   LIVE_KEY=ow_w_… LIVE_PIN=… [LIVE_BASE=https://maps.onlyworlds.com] [SHOTS=<folder>] node walk/live-own-picture.mjs [chromium|webkit]
//
// With LIVE_BASE set the page is the live one. The key and the PIN are read from the environment and
// never printed. The three stories run side by side; the watchdog takes everything out after four.
import * as engines from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { OwV2Client } from '@onlyworlds/sdk';
import { hostFor } from './host.mjs';

const KEY = process.env.LIVE_KEY;
const PIN = process.env.LIVE_PIN;
if (!KEY || !PIN) {
  console.error('live-own-picture: set LIVE_KEY (a write key for a world of your own) and LIVE_PIN (its PIN).');
  process.exit(2);
}
const which = process.argv[2] ?? 'chromium';
const PROD = 'https://maps.onlyworlds.com';
const KEEL = 'https://www.onlyworlds.com/api/v2';
const TYPES = ['map', 'pin', 'zone', 'marker', 'location', 'institution', 'character'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${which} ${label}${!ok || process.env.SHOW ? `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`.slice(0, 700) : ''}`);
};

/** The walk's own calls: the reads back and the teardown. A 429 waits as it asks. */
async function direct(method, path, body) {
  for (let turn = 0; ; turn++) {
    const r = await fetch(`${KEEL}${path}`, {
      method,
      headers: { 'API-Key': KEY, ...(method === 'GET' ? {} : { 'API-Pin': PIN, 'Content-Type': 'application/json' }), 'X-OW-Client': 'mapper-walk' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (r.status === 429 && turn < 3) {
      await sleep((Number(r.headers.get('retry-after')) || 20) * 1000);
      continue;
    }
    const t = await r.text();
    return { status: r.status, json: t ? JSON.parse(t) : null };
  }
}
async function rows(type) {
  const out = [];
  for (let cursor = ''; ; ) {
    const r = await direct('GET', `/${type}/?limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    if (r.status !== 200) throw new Error(`${type}: ${r.status}`);
    out.push(...r.json.data);
    cursor = r.json.next_cursor ?? '';
    if (!cursor || !r.json.has_more) return out;
  }
}
/** The world's rows of the types a map writes, by type. */
const world = async () => Object.fromEntries(await Promise.all(TYPES.map(async (t) => [t, await rows(t)])));
const before = await world();
const had = new Set(TYPES.flatMap((t) => before[t].map((r) => r.id)));
const pictures = new Set();
const mine = async () => {
  const now = await world();
  return Object.fromEntries(TYPES.map((t) => [t, now[t].filter((r) => !had.has(r.id))]));
};
const count = (w) => TYPES.map((t) => `${t} ${w[t].length}`).join(', ');

async function teardown() {
  const left = [];
  const w = await mine();
  for (const m of w.map) if (m.image_url) pictures.add(m.image_url);
  for (const t of ['marker', 'zone', 'pin', 'map', 'location', 'institution', 'character']) {
    for (const r of w[t]) {
      const d = await direct('DELETE', `/${t}/${r.id}/`);
      if (![200, 204, 404, 410].includes(d.status)) left.push(`${t} ${r.id} ${d.status}`);
    }
  }
  const client = new OwV2Client({ apiKey: KEY, apiPin: PIN });
  for (const url of pictures) {
    try {
      await client.removeImage(url);
    } catch (e) {
      if (![404, 409].includes(e?.status)) left.push(`picture ${url}: ${String(e).slice(0, 160)}`);
      else if (e.status === 409) left.push(`picture still settling: ${url}`);
    }
  }
  const after = await mine();
  if (TYPES.some((t) => after[t].length)) left.push(count(after));
  return left;
}

const browser = await engines[which].launch();
const watchdog = setTimeout(async () => {
  console.error('live-own-picture: watchdog, 240 s; tearing down');
  console.error('left:', await teardown().catch((e) => String(e)));
  process.exit(2);
}, 240_000);
const host = process.env.LIVE_BASE ? null : hostFor(process.env.MAPPER_DIST ?? 'dist');
const BASE = (process.env.LIVE_BASE ?? PROD).replace(/\/+$/, '');

/** A browser of its own. `w.sent` is what left it for the server or the media host, the reads aside. */
async function session() {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  if (host) await ctx.route(`${PROD}/**`, (r) => {
    const u = new URL(r.request().url());
    const a = host.answer(u.pathname + u.search);
    return r.fulfill({ status: a.status, headers: a.headers, body: a.body }).catch(() => {});
  });
  const page = await ctx.newPage();
  const w = { ctx, page, sent: [], errors: [], lose: null };
  page.on('request', (r) => /onlyworlds\.com/.test(r.url()) && !r.url().startsWith(PROD) && !['GET', 'OPTIONS'].includes(r.method()) && w.sent.push({ url: r.url(), body: r.postDataBuffer() }));
  page.on('pageerror', (e) => w.errors.push(String(e)));
  // A write that lands on the server while its answer never reaches the page.
  await ctx.route('**/api/v2/bulk/**', async (route) => {
    if (!w.lose) return route.continue();
    w.lose = null;
    const r = await route.fetch();
    w.lost = r.status();
    return route.abort('failed');
  });
  return w;
}
const until = (page, fn, arg, ms = 25_000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 50 }).then(() => true, () => false);
const text = async (page, sel) => ((await page.locator(sel).count()) ? (await page.locator(sel).first().innerText()).trim() : null);
const draft = (page) => page.evaluate(() => window.__mapper?.draft ?? null);
const kept = (page) => until(page, () => window.__mapper.draft && !window.__mapper.draft.writing);
const press = async (page, x, y, o) => {
  const p = await page.evaluate(([a, b]) => window.__mapper.pointOf(a, b, 0), [x, y]);
  await page.mouse.click(p.x, p.y, o);
  await sleep(60);
};
const next = async (page, sel) => {
  await sleep(540);
  await page.click(sel);
};
const FEN = [[300, 560], [480, 600], [520, 430], [340, 400]];
const ROAD = [[640, 260], [760, 330], [900, 300]];
const FILE = 'grandfathers attic zq7x.jpg';

/** A map of a made photo, 1200 by 800, its camera's words in it, furnished. */
async function make(w, names, hue) {
  const { page } = w;
  await page.goto(`${BASE}/`);
  await page.click('.new-from-picture');
  await page.waitForSelector('.drop-frame');
  await page.evaluate(async ([name, h]) => {
    const c = Object.assign(document.createElement('canvas'), { width: 1200, height: 800 });
    const g = c.getContext('2d');
    g.fillStyle = `hsl(${h} 30% 70%)`;
    g.fillRect(0, 0, 1200, 800);
    g.fillStyle = `hsl(${h} 45% 40%)`;
    g.beginPath();
    g.ellipse(600, 400, 420, 260, 0.3, 0, 7);
    g.fill();
    const jpeg = new Uint8Array(await (await new Promise((ok) => c.toBlob(ok, 'image/jpeg'))).arrayBuffer());
    const words = new TextEncoder().encode('Exif\0\0MM\0*\0\0\0\b\0\0SPYCAMERA01 N52.22 E4.53');
    const f = new File([jpeg.subarray(0, 2), new Uint8Array([0xff, 0xe1, (words.length + 2) >> 8, (words.length + 2) & 255]), words, jpeg.subarray(2)], name, { type: 'image/jpeg' });
    const dt = new DataTransfer();
    dt.items.add(f);
    const e = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt });
    if (!e.dataTransfer) Object.defineProperty(e, 'dataTransfer', { value: dt });
    document.querySelector('.drop-frame').dispatchEvent(e);
  }, [FILE, hue]);
  await until(page, () => !!window.__mapper.draft && window.__mapper.scene?.complete === true && !document.querySelector('.mapview.arriving'));
  await sleep(400);
  for (const [i, n] of names.entries()) {
    await press(page, ...[[420, 500], [820, 420], [700, 620]][i], { clickCount: 2 });
    await page.waitForSelector('#sketch-name');
    await page.fill('#sketch-name', n);
    await page.press('#sketch-name', 'Enter');
    await sleep(160);
  }
  for (const [shape, pts, n] of [['polygon', FEN, `${names[0]} fen`], ['line', ROAD, `${names[0]} road`]]) {
    await page.click('.draw-press');
    await page.click(`.draw-row[data-shape="${shape}"]`);
    for (const p of pts) await press(page, ...p);
    await page.keyboard.press('Enter');
    await page.fill('.zf-name', n);
    await page.click('.zone-add');
    await until(page, () => window.__mapper.tool === null);
    await sleep(160);
  }
  await page.keyboard.press('Escape');
  await kept(page);
  return draft(page);
}
/** The panel opened and the world's key given; Save is then the next press. */
async function withKey(page) {
  await page.click('.save-map');
  await page.waitForSelector('.save-dialog');
  if (!(await page.locator('.save-dialog #world-key').first().isVisible().catch(() => false))) await page.click('.save-key summary');
  await page.fill('.save-dialog #world-key', KEY);
  await page.click('.save-dialog .open-key');
  await page.waitForSelector('.save-dialog #world-pin', { state: 'visible', timeout: 20_000 });
  await page.fill('.save-dialog #world-pin', PIN);
  await page.click('.save-dialog .open-pin');
  return until(page, () => !!document.querySelector('.save-go'));
}
const inWorld = (page) => until(page, () => !window.__mapper.draft && !!window.__mapper.board?.on, null, 60_000);
const stopped = (page) => until(page, () => !!document.querySelector('.save-give-up') && document.querySelector('.save-step-words')?.hidden !== false, null, 60_000);
const shot = async (page, name) => process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/${which}-${name}.png` }));
if (process.env.SHOTS) mkdirSync(process.env.SHOTS, { recursive: true });

/** What the world holds of one map, against the map as it stood on the page: an empty list when each thing is there once, where it was drawn. */
async function wrongOf(was, names) {
  const w = await mine();
  const bad = [];
  const map = w.map.filter((m) => m.id === was.id);
  if (map.length !== 1 || map[0].width !== 1200 || map[0].height !== 800 || !map[0].image_url) bad.push(`map ${JSON.stringify(map)}`);
  if (map[0]?.image_url) pictures.add(map[0].image_url);
  const pins = w.pin.filter((p) => p.map === was.id);
  if (pins.length !== names.length) bad.push(`pins ${pins.length}`);
  for (const s of was.sketches) {
    const p = pins.find((r) => r.id === s.id);
    const el = p && w[p.element_type]?.find((r) => r.id === p.element_id);
    if (!p || Math.abs(p.x - s.x) > 0.01 || Math.abs(p.y - s.y) > 0.01 || el?.name !== s.name) bad.push(`pin of ${s.name}: ${JSON.stringify([p?.x, p?.y, s.x, s.y, el?.name])}`);
  }
  for (const n of names) {
    const same = ['location', 'institution', 'character'].flatMap((t) => w[t].filter((r) => r.name === n));
    if (same.length !== 1) bad.push(`${n} ${same.length} times`);
  }
  const markers = w.marker.filter((m) => m.map === was.id);
  for (const [n, pts, shape] of [[`${names[0]} fen`, FEN, 'polygon'], [`${names[0]} road`, ROAD, 'line']]) {
    const z = w.zone.filter((r) => r.name === n);
    const line = markers.filter((m) => m.zone === z[0]?.id).sort((a, b) => a.order - b.order).map((m) => [m.x, m.y]);
    if (z.length !== 1 || z[0].shape !== shape || line.length !== pts.length || line.some((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]) > 3)) bad.push(`${n}: ${JSON.stringify([z.length, z[0]?.shape, line])}`);
  }
  if (markers.length !== 7) bad.push(`markers ${markers.length}`);
  return { bad, map: map[0] };
}

const stamp = new Date().toISOString().slice(11, 19).replaceAll(':', '');
/** 1 and 2: saved, read back, and opened by a browser that never saw it. */
async function saved() {
  const a = await session();
  const names = [`Saltmarsh ${stamp}`, `Windy Mill ${stamp}`, `Ada ${stamp}`];
  const was = await make(a, names, 150);
  check('nothing is sent before Save', a.sent.length === 0, a.sent.map((s) => s.url));
  check('the panel takes the world key and its PIN', await withKey(a.page), await text(a.page, '.save-dialog'));
  await a.page.locator('.save-type').nth(1).selectOption('institution');
  await a.page.locator('.save-type').nth(2).selectOption('character');
  await shot(a.page, 'panel');
  await next(a.page, '.save-go');
  check('it is saved, and the page is on the world’s map', await inWorld(a.page), await text(a.page, '.save-dialog'));
  await shot(a.page, 'saved');
  const one = await wrongOf(was, names);
  check('the world holds the map whole, each thing once and where it was drawn', one.bad.length === 0, one.bad);
  const pic = one.map?.image_url ? await fetch(one.map.image_url) : null;
  const bytes = pic ? Buffer.from(await pic.arrayBuffer()) : Buffer.alloc(0);
  check('the picture answers at its address, with none of the camera’s words', pic?.status === 200 && /^image\//.test(pic.headers.get('content-type') ?? '') && bytes.length > 500 && !/SPYCAMERA|Exif|E4\.53/.test(bytes.toString('latin1')), [pic?.status, pic?.headers.get('content-type'), bytes.length]);
  check('the file’s name is nowhere in what was sent (the map is named after it, without its ending)', !a.sent.some((s) => /zq7x\.jpg/.test(`${s.url} ${s.body?.toString('latin1') ?? ''}`)), a.sent.map((s) => s.url));
  check('no error on the page', a.errors.length === 0, a.errors);
  writeFileSync(process.env.LIVE_IDS ?? '.scratch/live-own-picture-ids.json', JSON.stringify({ map: was.id, picture: one.map?.image_url }, null, 2));

  // 2. A browser that never saw it.
  const b = await session();
  await b.page.goto(`${BASE}/`);
  await b.page.fill('#world-key', KEY);
  await b.page.click('.key-form .open-key');
  await b.page.waitForSelector('#world-pin', { state: 'visible', timeout: 20_000 });
  await b.page.fill('#world-pin', PIN);
  await b.page.click('.key-form .open-pin');
  await b.page.locator(`button.map-row[data-map="${was.id}"], .map-row[data-map="${was.id}"]`).first().click({ timeout: 30_000 });
  const opened = await until(b.page, () => window.__mapper?.scene?.complete === true, null, 30_000);
  await sleep(600);
  await shot(b.page, 'opened-again');
  const line = await b.page.locator('body').innerText();
  check('another browser opens it from the world, its three things, region and line on it', opened && /3 elements · 1 region · 1 line/.test(line), line.slice(0, 400));
  check('no error there', b.errors.length === 0, b.errors);
  await b.ctx.close();
  await a.ctx.close();

}
/** 3: the save lands, its answer is lost, and Save is pressed again. */
async function lost() {
  const c = await session();
  const cNames = [`Reedham ${stamp}`, `Old Lock ${stamp}`];
  const cWas = await make(c, cNames, 30);
  await withKey(c.page);
  c.lose = true;
  await next(c.page, '.save-go');
  // It may read the world and go on by itself, or stop and say so: both are right, once is what counts.
  await until(c.page, () => (!window.__mapper.draft && !!window.__mapper.board?.on) || (!!document.querySelector('.save-give-up') && document.querySelector('.save-step-words')?.hidden !== false), null, 60_000);
  const saidC = await text(c.page, '.save-dialog');
  if (await c.page.locator('.save-go').count()) await next(c.page, '.save-go');
  check('a save whose answer was lost ends saved', (await inWorld(c.page)) && c.lost === 200, [c.lost, saidC, await text(c.page, '.save-dialog')]);
  const two = await wrongOf(cWas, cNames);
  check('and the world holds it once', two.bad.length === 0, two.bad);
  check('no error there either', c.errors.length === 0, c.errors);
  await c.ctx.close();

}
/** 4: the same cut, and every read after it cut too, so that the page has to stop; then Give up. */
async function givenUp() {
  const d = await session();
  const dNames = [`Fallow ${stamp}`, `Kiln ${stamp}`];
  const dWas = await make(d, dNames, 280);
  await withKey(d.page);
  d.lose = true;
  let cut = true;
  await d.ctx.route('**/api/v2/{map,pin,zone,marker,location}/**', (r) => (cut && d.lost ? r.abort('failed') : r.fallback()));
  await next(d.page, '.save-go');
  check('with the line gone it stops, and says so', await stopped(d.page), await text(d.page, '.save-dialog'));
  await shot(d.page, 'stopped');
  const mid = await mine();
  const landed = mid.map.filter((m) => m.id === dWas.id);
  landed.forEach((m) => m.image_url && pictures.add(m.image_url));
  check('its rows are in the world by then', landed.length === 1, count(mid));
  cut = false;
  const gives = await text(d.page, '#give-up-words');
  await next(d.page, '.save-give-up');
  await until(d.page, () => !document.querySelector('.save-dialog') || document.querySelector('.save-step-words')?.hidden !== false, null, 60_000);
  await sleep(500);
  const saidD = await text(d.page, 'body');
  await shot(d.page, 'given-up');
  const end = await mine();
  const still = [end.map.filter((m) => m.id === dWas.id).length, end.pin.filter((p) => p.map === dWas.id).length, end.marker.filter((m) => m.map === dWas.id).length, end.zone.filter((z) => z.name.startsWith(dNames[0])).length];
  check('Give up takes the map, its pins, regions and lines out', still.every((n) => n === 0), [still, saidD?.slice(0, 500)]);
  const stay = end.location.filter((l) => dNames.includes(l.name)).length;
  check('the new elements stay in the world, as it said before the press', stay === 2 && /New elements that were made stay there/.test(gives ?? ''), [stay, gives]);
  check('and the map is still in this browser', (await draft(d.page))?.id !== undefined, await draft(d.page));
  if (landed[0]?.image_url) {
    const gone = await fetch(`${landed[0].image_url}?x=${stamp}`);
    check('its picture is gone from its address, or said to be settling', gone.status === 404 || /settling/.test(saidD ?? ''), [gone.status, landed[0].image_url]);
  }
  check('no error at the end', d.errors.length === 0, d.errors);
  await d.ctx.close();
}
try {
  // Side by side, each in a browser of its own and on a map of its own.
  for (const r of await Promise.allSettled([saved(), lost(), givenUp()])) if (r.status === 'rejected') check('a story ran to its end', false, String(r.reason?.stack ?? r.reason).slice(0, 900));
} finally {
  if (process.env.KEEP) console.log('KEEP is set: nothing was taken out');
  else {
    const left = await teardown().catch((e) => [String(e)]);
    check('everything the walk made is out of the world', left.length === 0, left);
  }
  clearTimeout(watchdog);
  await browser.close();
}
console.log(failures ? `live-own-picture: ${failures} failed` : 'live-own-picture: all passed');
process.exit(failures ? 1 : 0);
