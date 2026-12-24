// Picture maps already in a world, played: Pins placed, moved and taken out on a picture; the way into
// a place's own map and the path back up; the link lines behind one button; a phone's room for the map;
// a take off undone and redone; and the words over the map, at a desk and on a phone.
// Every row and picture is made up here, against walk/keel.mjs; none reaches the real server.
//   npm run build && node walk/picture-a.mjs [chromium|webkit]     (both when neither is named)
// MAPPER_DIST serves another build, MAPPER_PORT another port, SHOW=1 prints every check, PART=pins,ways
// runs only those parts, SHOTS=<folder> also takes the three pictures there.
import { chromium, webkit } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { engineOwn, engineOwnError } from './engine-lines.mjs';
import { playedKeel, routeKeel } from './keel.mjs';
import { serve } from './serve.mjs';

export const id = (n) => `0196b0a3-0000-7000-8000-${String(n).padStart(12, '0')}`;
export const WORLD = id(1);
export const [ISLE, COAST, TOWN, HARBOUR, TOWN_OLD, LOOP_A, LOOP_B, UNSIZED, LAYOUT, PLAN] = Array.from({ length: 10 }, (_, i) => id(10 + i));
export const L = { coast: id(40), town: id(41), mill: id(42), harbour: id(43), inn: id(44) };
const FEN = id(60);
export const C = { ada: id(50), ben: id(51), cy: id(52) };
export const OWNER = 'ow_w_owner0000000000000000000000000011';
export const READER = 'ow_r_owner0000000000000000000000000012';
const PIN_CODE = '2468';
export const PIC = (name) => `https://media.onlyworlds.com/made-up/${name}.png`;
const SIZE_WAIT = 'This map has no written size, so pins can be placed on it only once its picture has loaded.';

/** A made-up island, as a PNG: sea, a shore, and land that darkens inland. */
export function island(w, h, seed) {
  const crc = (buf) => {
    let c = ~0;
    for (const b of buf) {
      c ^= b;
      for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    }
    return ~c >>> 0;
  };
  const chunk = (kind, data) => {
    const body = Buffer.concat([Buffer.from(kind, 'ascii'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = (x / w - 0.5) * 2.3;
      const v = (y / h - 0.5) * 2.3;
      const a = Math.atan2(v, u);
      const rim = 0.78 + 0.1 * Math.sin(3 * a + seed) + 0.06 * Math.sin(7 * a + 2 * seed) + 0.03 * Math.sin(13 * a);
      const d = rim - Math.hypot(u, v);
      const hill = 0.5 + 0.5 * Math.sin(u * 6 + seed) * Math.cos(v * 5 - seed);
      const rgb = d < 0 ? [150 + 40 * Math.max(-1, d), 184 + 30 * Math.max(-1, d), 196 + 20 * Math.max(-1, d)] : d < 0.03 ? [226, 212, 172] : [186 - 44 * hill, 190 - 26 * hill, 140 - 36 * hill];
      const at = y * (w * 3 + 1) + 1 + x * 3;
      raw[at] = rgb[0];
      raw[at + 1] = rgb[1];
      raw[at + 2] = rgb[2];
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const pictures = { isle: island(1600, 1000, 1), coast: island(1200, 900, 2.4), town: island(1000, 1000, 4), harbour: island(1200, 800, 5.2), unsized: island(900, 600, 3) };

/** The played world; `mod` changes what it holds before it is made. */
function makeKeel(mod = null) {
  const pin = (n, map, type, el, x, y, more = {}) => ({ id: id(n), name: '', map, element_type: type, element_id: el, x, y, ...more });
  const spec = {
    worlds: [{
      id: WORLD, name: 'Low Isles', pin: PIN_CODE, rows: {
        map: [
          { id: ISLE, name: 'The Low Isles', width: 1600, height: 1000, image_url: PIC('isle') },
          { id: COAST, name: 'The Long East Coast', width: 1200, height: 900, image_url: PIC('coast'), parent_map: ISLE, location: L.coast },
          { id: TOWN, name: 'Saltmarsh Town', width: 1000, height: 1000, image_url: PIC('town'), parent_map: COAST, location: L.town, hierarchy: 1 },
          { id: TOWN_OLD, name: 'Saltmarsh before the flood', width: 1000, height: 1000, image_url: PIC('town'), parent_map: COAST, location: L.town, hierarchy: 2 },
          { id: HARBOUR, name: 'The Old Harbour', width: 1200, height: 800, image_url: PIC('harbour'), parent_map: TOWN, location: L.harbour },
          { id: LOOP_A, name: 'Dream', width: 1200, height: 800, image_url: PIC('harbour'), parent_map: LOOP_B },
          { id: LOOP_B, name: 'Dream within', width: 1200, height: 800, image_url: PIC('harbour'), parent_map: LOOP_A },
          { id: UNSIZED, name: 'A chart with no size', image_url: PIC('unsized') },
          { id: LAYOUT, name: 'By kin', width: 1000, height: 1000, x_layout: { method: 'by-hand-test' } },
          { id: PLAN, name: 'Cellar plan', width: 2000, height: 2000 },
        ],
        location: [
          { id: L.coast, name: 'East Coast' }, { id: L.town, name: 'Saltmarsh', parent_location: L.coast }, { id: L.mill, name: 'Windy Mill', parent_location: L.coast },
          { id: L.harbour, name: 'Old Harbour', parent_location: L.town }, { id: L.inn, name: 'The Drowned Inn', parent_location: L.town },
        ],
        zone: [{ id: FEN, name: 'The Fen', shape: 'polygon' }],
        marker: [[430, 540], [570, 540], [570, 660], [430, 660]].map(([x, y], i) => ({ id: id(70 + i), name: '', map: ISLE, zone: FEN, x, y, order: i })),
        character: [{ id: C.ada, name: 'Ada', birthplace: L.town }, { id: C.ben, name: 'Ben' }, { id: C.cy, name: 'Cy' }],
        pin: [
          pin(100, ISLE, 'location', L.coast, 1080, 560), pin(101, ISLE, 'location', L.mill, 620, 420), pin(102, ISLE, 'character', C.ada, 760, 660, FULL), pin(103, ISLE, 'location', L.town, 940, 380),
          pin(110, COAST, 'location', L.town, 600, 500), pin(111, COAST, 'location', L.mill, 420, 380),
          pin(120, TOWN, 'location', L.harbour, 620, 420), pin(121, TOWN, 'location', L.inn, 420, 560),
          pin(130, HARBOUR, 'location', L.inn, 620, 420), pin(131, HARBOUR, 'location', L.harbour, 500, 380),
          pin(140, UNSIZED, 'character', C.ben, 100, 100),
          pin(150, LAYOUT, 'location', L.coast, 200, 200), pin(151, LAYOUT, 'location', L.town, 800, 800),
          pin(160, PLAN, 'location', L.inn, 600, 1000), pin(161, PLAN, 'location', L.town, 1400, 1000),
        ],
      },
    }],
    keys: {
      [OWNER]: { world: WORLD, scope: 'write', kind: 'owner', role: 'owner', account: 'acc' },
      [READER]: { world: WORLD, scope: 'read', kind: 'owner', role: 'owner', account: 'acc' },
    },
  };
  mod?.(spec.worlds[0].rows, spec.worlds[0]);
  return playedKeel(spec);
}

/** Everything a Pin may hold beside its place: what a take off undone must bring back. */
const FULL = { name: 'Ada, at the ford', description: 'Waiting', supertype: 'camp', z: 4, hidden: true, x_note: { by: 'hand', n: [1, 2] }, atlas_color: '#aa3300' };
const GO_IN_LINE = 'A Location with a Map of its own opens on a double press.';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const DESK = { viewport: { width: 1689, height: 950 } };
export const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 };

/** The made-up world's pages in a browser, and what the walks ask of them. */
export function pages({ browser, which, base }) {
  /** A page on the world, opened with a key; `hold(name)` keeps a picture back until `free()` (or fails it). */
  async function session(key, opts, { held = null, mod = null, before = null } = {}) {
    const keel = makeKeel(mod);
    const ctx = await browser.newContext(opts);
    await routeKeel(ctx, keel);
    let free;
    let waits = held ? new Promise((r) => (free = r)) : null;
    await ctx.route('https://media.onlyworlds.com/**', async (route) => {
      const name = /made-up\/(\w+)\.png/.exec(route.request().url())?.[1];
      let fate = 'send';
      if (name === held && waits) fate = await waits;
      if (!pictures[name] || fate === 'fail') return route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '' }).catch(() => {});
      return route.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: pictures[name] }).catch(() => {});
    });
    const page = await ctx.newPage();
    if (before) await page.addInitScript(before);
    const errors = [];
    page.on('pageerror', (e) => engineOwnError(which, e) || errors.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && !engineOwn(which, m.text()) && !/^Failed to load resource/.test(m.text()) && errors.push(m.text()));
    const enter = async () => {
    await page.goto(`${base}/`);
    await page.fill('#world-key', key);
    await page.click('.key-form .open-key');
    if (key === OWNER) {
      await page.waitForSelector('#world-pin', { state: 'visible', timeout: 10_000 });
      await page.fill('#world-pin', PIN_CODE);
      await page.click('.key-form .open-pin');
    }
    await page.waitForSelector('.world-page .map-row', { timeout: 10_000 });
    };
    await enter();
    return { keel, ctx, page, errors, enter, free: (fate = 'send') => { free?.(fate); waits = null; } };
  }
  const until = (page, fn, arg, ms = 10_000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
  const opened = (page, name) => until(page, (n) => document.querySelector('.map-name')?.textContent === n && window.__mapper.scene?.complete === true && !/is being/.test(document.querySelector('.status')?.textContent ?? ''), name, 15_000);
  async function openMap(page, mapId, name) {
    await page.click(`button.map-row[data-map="${mapId}"]`);
    const ok = await opened(page, name);
    await sleep(250);
    return ok;
  }
  const idle = (page) => until(page, () => !window.__mapper.board?.queued, null, 15_000);
  const text = async (page, sel) => ((await page.locator(sel).count()) ? (await page.locator(sel).first().innerText()).trim() : null);
  const at = (page, x, y) => page.evaluate(([a, b]) => window.__mapper.pointOf(a, b, 0), [x, y]);
  const nameNow = (page) => page.evaluate(() => document.querySelector('.map-name')?.textContent ?? null);
  const path = (page) => page.evaluate(() => [...document.querySelectorAll('.path .path-step')].map((b) => b.textContent));
  const posts = (keel) => keel.log.filter((r) => !['GET', 'OPTIONS'].includes(r.m)).map((r) => `${r.m} ${r.path}`);
  const pinOf = (keel, map, el) => keel.rows(WORLD, 'pin').find((r) => r.map === map && r.element_id === el) ?? null;
  const near = (p, x, y, d = 4) => !!p && Math.abs(p.x - x) <= d && Math.abs(p.y - y) <= d;
  async function drag(page, a, b) {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / 8, a.y + ((b.y - a.y) * i) / 8);
    await page.mouse.up();
  }
  const row = (page, name) => page.locator('.board-row', { hasText: name }).first();
  /** The drawn colour at a point of the map plus some CSS pixels, read from the canvas. */
  const drawn = (page, x, y, dx = 0, dy = 0) => page.evaluate(([a, b, ox, oy]) => {
    const p = window.__mapper.pointOf(a, b, 0);
    const c = document.querySelector('canvas.surface-flat');
    const r = c.getBoundingClientRect();
    const k = c.width / r.width;
    return [...c.getContext('2d').getImageData(Math.round((p.x - r.left + ox) * k), Math.round((p.y - r.top + oy) * k), 1, 1).data].slice(0, 3).join(',');
  }, [x, y, dx, dy]);
  /** How much of the icon's place beside a Pin is drawn in the names' colour: the Map icon's ink, or none. */
  const signInk = (page, x, y) => page.evaluate(([a, b]) => {
    const p = window.__mapper.pointOf(a, b, 0);
    const c = document.querySelector('canvas.surface-flat');
    const r = c.getBoundingClientRect();
    const k = c.width / r.width;
    const d = c.getContext('2d').getImageData(Math.round((p.x - r.left + 3) * k), Math.round((p.y - r.top - 19) * k), Math.round(12 * k), Math.round(9 * k)).data;
    let ink = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] < 90 && d[i + 1] < 90 && d[i + 2] < 100) ink++;
    return Math.round((ink / (d.length / 4)) * 100) / 100;
  }, [x, y]);
  /** A short upright strip of the drawing through a point: what a line crossing it changes. */
  const strip = async (page, x, y) => (await Promise.all([-4, -3, -2, -1, 0, 1, 2, 3, 4].map((d) => drawn(page, x, y, 0, d)))).join(' ');
  const goBack = async (page) => {
    await page.goBack();
    await page.waitForSelector('.world-page .map-row', { timeout: 10_000 });
  };
  /** The share of the height with nothing over the map but the zoom column, and of its points that are bare map. */
  const room = (page) => page.evaluate(() => {
    const canvas = document.querySelector('canvas.surface-flat');
    const H = innerHeight;
    let clear = 0;
    let bare = 0;
    let all = 0;
    for (let y = 1; y < H; y += 3) {
      let free = true;
      for (let x = 2; x < innerWidth; x += 9) {
        const e = document.elementFromPoint(x, y);
        all++;
        if (e === canvas) bare++;
        else if (!e?.closest('.zoom')) free = false;
      }
      if (free) clear++;
    }
    return { clear: Math.round((clear / Math.ceil((H - 1) / 3)) * 1000) / 1000, bare: Math.round((bare / all) * 1000) / 1000, rows: new Set([...document.querySelectorAll('.bar .back-to, .bar .tools button')].map((b) => Math.round(b.getBoundingClientRect().top))).size, wide: document.documentElement.scrollWidth <= innerWidth, cut: [...document.querySelectorAll('.top button')].filter((b) => b.offsetParent && !b.closest('.path')).filter((b) => { const r = b.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth + 0.5; }).map((b) => b.textContent) };
  });
  return { session, until, opened, openMap, idle, text, at, nameNow, path, posts, pinOf, near, drag, row, drawn, signInk, strip, goBack, room };
}

export async function pictureWalk({ browser, which, check: count, base, only = null, shots = null }) {
  if (shots) mkdirSync(shots, { recursive: true });
  const check = (label, ok, detail = '') => count(`${which} ${label}`, ok, detail);
  const part = async (name, fn) => {
    if (only && !only.includes(name)) return;
    try {
      await fn();
    } catch (e) {
      check(`part ${name} ran to its end`, false, String(e?.stack ?? e).split('\n').slice(0, 12).join(' ').slice(0, 1400));
    }
  };

  const { session, until, opened, openMap, idle, text, at, nameNow, path, posts, pinOf, near, drag, row, drawn, signInk, strip, goBack, room: roomOf } = pages({ browser, which, base });

  // pins (A1). On a picture: an element chosen and the map pressed, one dragged from the list, a Pin
  // moved, undone and taken out, a Pin changed elsewhere refused; nothing but Pins is ever written.
  await part('pins', async () => {
    const { keel, ctx, page, errors } = await session(OWNER, DESK);
    check('the picture opens', await openMap(page, ISLE, 'The Low Isles'));
    check('A1 a picture in a world you own opens with the tools for placing', (await page.evaluate(() => window.__mapper.board?.on)) === true && (await page.locator('.board-list').isVisible()));
    await page.selectOption('#board-type', 'character');
    await row(page, 'Ben').waitFor();
    await row(page, 'Ben').click();
    check('A1 once an element is chosen, the list says to press the map', (await text(page, '.place-hint')) === 'Press the map to place Ben.' && (await page.locator('.board-list button.place').count()) === 0, await text(page, '.place-hint'));
    const spot = await at(page, 500, 600);
    await page.mouse.click(spot.x, spot.y);
    await idle(page);
    const ben = pinOf(keel, ISLE, C.ben);
    const post = keel.log.find((r) => r.m === 'POST');
    const sent = JSON.parse(post?.body ?? '{}');
    check('A1 an element chosen and the map pressed: its Pin is there and saved, where the press was', near(ben, 500, 600) && posts(keel).join() === 'POST /pin/' && sent.map === ISLE && sent.element_id === C.ben && Number.isInteger(sent.x) && !!post.idem && post.pin === PIN_CODE, JSON.stringify({ ben, posts: posts(keel) }));
    check('A1 the press was inside a zone: the Pin is placed and the zone not selected', (await page.evaluate(() => window.__mapper.scene.counts.zones)) === 1 && (await page.evaluate(() => window.__mapper.selection.length)) === 0 && (await page.locator('.card').isHidden()));
    check('A1 the placed Pin is drawn, and the choice is spent', (await page.evaluate((el) => window.__mapper.pins().some((p) => p.element === el), C.ben)) && (await text(page, '.place-hint')) === '');
    // A press on the map with nothing chosen places nothing.
    const empty = await at(page, 700, 250);
    await page.mouse.click(empty.x, empty.y);
    await sleep(200);
    check('A1 a press with nothing chosen writes nothing', posts(keel).length === 1, posts(keel).join());
    // A press on a Pin selects it, also while an element is chosen.
    await row(page, 'Cy').click();
    const mill = await at(page, 620, 420);
    await page.mouse.click(mill.x, mill.y);
    await sleep(200);
    check('A1 with an element chosen, a press on a Pin selects that Pin and places nothing', posts(keel).length === 1 && (await page.evaluate(() => window.__mapper.selection)).join() === `pin:${id(101)}`);
    await page.keyboard.press('Escape');
    const box = await row(page, 'Cy').boundingBox();
    await drag(page, { x: box.x + 40, y: box.y + 12 }, await at(page, 900, 700));
    await idle(page);
    check('A1 an element dragged from the list lands on the picture', near(pinOf(keel, ISLE, C.cy), 900, 700), JSON.stringify(pinOf(keel, ISLE, C.cy)));
    const from = { x: ben.x, y: ben.y };
    await drag(page, await at(page, ben.x, ben.y), await at(page, 560, 520));
    await idle(page);
    const patch = keel.log.filter((r) => r.m === 'PATCH');
    check('A1 a Pin dragged is moved, tied to what the page read', near(pinOf(keel, ISLE, C.ben), 560, 520) && patch.length === 1 && patch[0].ifMatch === `"${ben.change_seq}"` && Object.keys(JSON.parse(patch[0].body)).sort().join() === 'x,y', JSON.stringify(patch.map((r) => [r.ifMatch, r.body])));
    await page.click('.board-bar .undo');
    await idle(page);
    const back = pinOf(keel, ISLE, C.ben);
    check('A1 Undo puts it back', back?.x === from.x && back?.y === from.y, JSON.stringify(back));
    keel.patchDirect(WORLD, 'pin', back.id, { x: 700, y: 800 });
    await drag(page, await at(page, from.x, from.y), await at(page, 420, 420));
    await idle(page);
    const theirs = pinOf(keel, ISLE, C.ben);
    check('A1 a Pin changed elsewhere meanwhile is refused and shown as it is now', theirs.x === 700 && theirs.y === 800 && /changed somewhere else/.test((await text(page, '.board-status')) ?? '') && (await page.evaluate((el) => window.__mapper.pins().find((p) => p.element === el)?.x, C.ben)) === 700, await text(page, '.board-status'));
    const b2 = await at(page, 700, 800);
    await page.mouse.click(b2.x, b2.y);
    await page.click('.card .take-off');
    await page.click('.card .take-off-yes');
    await idle(page);
    check('A1 Take off this map takes the Pin out, the element stays', pinOf(keel, ISLE, C.ben) === null && keel.row(WORLD, 'character', C.ben) !== null);
    // A Pin with every field, taken off and put back: the same Pin, under its own id.
    const whole = (r) => r && Object.fromEntries(Object.entries(r).filter(([k]) => !['change_seq', 'created_by', 'changed_by', 'changed_client', 'type'].includes(k)));
    const before = pinOf(keel, ISLE, C.ada);
    const ford = await at(page, 760, 660);
    await page.mouse.click(ford.x, ford.y);
    const said = await page.locator('.card').innerText();
    check('take off: the card says the element stays, no more that it cannot be undone', said.includes('The element stays in the world.') && !/cannot be undone/.test(said), said.slice(0, 300));
    await page.click('.card .take-off');
    check('take off: nor does its question', (await text(page, '.take-off-q')) === 'Take Ada off this map?', await text(page, '.take-off-q'));
    await page.click('.card .take-off-yes');
    await idle(page);
    const gone = pinOf(keel, ISLE, C.ada);
    check('take off: Undo names it', gone === null && (await text(page, '.board-bar .undo')) === 'Undo taking Ada off', await text(page, '.board-bar .undo'));
    await page.click('.board-bar .undo');
    await idle(page);
    const restored = pinOf(keel, ISLE, C.ada);
    const made = keel.log.filter((r) => r.m === 'POST').at(-1);
    check('take off undone: the same Pin under its own id, every field, its hidden mark and its extension keys', JSON.stringify(Object.entries(whole(restored) ?? {}).sort()) === JSON.stringify(Object.entries(whole(before)).sort()) && restored.change_seq > before.change_seq && !!made.idem, JSON.stringify({ before, restored }));
    check('take off undone: it is drawn again, and Redo names the take off', (await page.evaluate((el) => window.__mapper.pins().some((p) => p.element === el), C.ada)) && (await text(page, '.board-bar .redo')) === 'Redo taking Ada off', await text(page, '.board-bar .redo'));
    await page.locator('canvas.surface-flat').focus();
    await page.keyboard.press('Control+Shift+z');
    await idle(page);
    const again = keel.log.filter((r) => r.m === 'DELETE').at(-1);
    check('take off redone: off again, on the seq that put it back', pinOf(keel, ISLE, C.ada) === null && again.ifMatch === `"${restored.change_seq}"`, JSON.stringify([again.ifMatch, restored.change_seq]));
    // Someone puts it back first, elsewhere: theirs stays.
    keel.handle({ method: 'POST', url: 'https://www.onlyworlds.com/api/v2/pin/', headers: { 'api-key': OWNER, 'api-pin': PIN_CODE }, body: JSON.stringify({ id: before.id, name: 'Theirs', map: ISLE, element_type: 'character', element_id: C.ada, x: 800, y: 300 }) });
    await page.click('.board-bar .undo');
    await idle(page);
    check('take off undone after someone else put it back: theirs stays, and it is said', pinOf(keel, ISLE, C.ada)?.x === 800 && /someone put it back first/.test((await text(page, '.board-status')) ?? ''), await text(page, '.board-status'));
    // By keyboard: Space chooses and says so, Enter places in the middle of the view.
    await row(page, 'Ben').focus();
    await page.keyboard.press('Space');
    check('a choice made by keyboard says its own way to place', (await text(page, '.place-hint')) === 'Press the map to place Ben, or Enter for the middle of the view.', await text(page, '.place-hint'));
    await page.locator('canvas.surface-flat').focus();
    await page.keyboard.press('Enter');
    await idle(page);
    const mid = pinOf(keel, ISLE, C.ben);
    const view = mid ? await at(page, mid.x, mid.y) : null;
    const free = await page.evaluate(() => ({ x: document.querySelector('.panel').getBoundingClientRect().left / 2, y: (document.querySelector('.top').getBoundingClientRect().bottom + innerHeight) / 2 }));
    check('Enter then places it in the middle of the view', !!view && Math.hypot(view.x - free.x, view.y - free.y) < 60, JSON.stringify({ mid, view, free }));
    // One bar at a desk: the counts and the save line in one row under the name.
    const bar = await page.evaluate(() => {
      const r = (q) => { const e = document.querySelector(q); const b = e?.getBoundingClientRect(); return b && b.height ? { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), mid: Math.round((b.top + b.bottom) / 2) } : null; };
      return { name: r('.map-name'), counts: r('.top .counts'), saves: r('.top .saves-line'), saved: r('.top .saved'), top: r('.top'), bar: r('.top > .bar'), words: document.querySelector('.quiet-row').innerText };
    });
    check('one bar at a desk: the counts and the save line in one row under the name', !!bar.counts && !!bar.saves && Math.abs(bar.counts.mid - bar.saves.mid) <= 2 && bar.counts.top >= bar.name.bottom - 2 && bar.counts.left === bar.name.left && /4 elements|5 elements|6 elements/.test(bar.words) && bar.words.includes('Changes save to the world as you make them.') && bar.saved === null && bar.bar.bottom - bar.counts.bottom < 14, JSON.stringify(bar));
    check('A1 only Pins were written, never the Map', posts(keel).every((w) => / \/pin\//.test(w)), posts(keel).join(' | '));
    check('pins: no console errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
    const r = await session(READER, DESK);
    await openMap(r.page, ISLE, 'The Low Isles');
    const a = await at(r.page, 620, 420);
    await drag(r.page, a, { x: a.x + 80, y: a.y + 40 });
    check('A1 a read key on the same picture gets no tools and moves nothing', (await r.page.evaluate(() => window.__mapper.board)) === null && (await r.page.locator('.board-toggle').count()) === 0 && posts(r.keel).length === 0);
    await r.ctx.close();
  });

  // unsized. A picture's Map with no written size: nothing is changed on it until its picture has loaded.
  await part('unsized', async () => {
    const { keel, ctx, page, free } = await session(OWNER, DESK, { held: 'unsized' });
    await page.click(`button.map-row[data-map="${UNSIZED}"]`);
    await until(page, () => window.__mapper.scene?.complete === true);
    await sleep(300);
    const held = await page.evaluate(() => ({ on: window.__mapper.board?.on ?? false, tools: document.querySelectorAll('.board-toggle, .board-bar').length, status: document.querySelector('.status').innerText }));
    check('a picture with no written size has no tools until it has loaded, and says why', !held.on && held.tools === 0 && held.status.includes(SIZE_WAIT), JSON.stringify(held));
    free('fail');
    await until(page, () => /did not load/.test(document.querySelector('.status')?.textContent ?? ''));
    check('nor when its picture did not load', (await page.locator('.board-toggle').count()) === 0 && (await text(page, '.status')).includes(SIZE_WAIT));
    await page.click('.status .retry');
    const on = await until(page, () => window.__mapper.board?.on === true);
    const frame = await page.evaluate(() => window.__mapper.scene.frame);
    check('once the picture has loaded, the tools are there and the line is gone', on && frame.w === 900 && frame.h === 600 && frame.from === 'picture' && !(await text(page, '.status')).includes(SIZE_WAIT), JSON.stringify(frame));
    await sleep(300);
    await page.selectOption('#board-type', 'character');
    await row(page, 'Ada').click();
    const p = await at(page, 700, 450);
    await page.mouse.click(p.x, p.y);
    await idle(page);
    check('a Pin placed then is counted in the picture’s own pixels, and no size is written', near(pinOf(keel, UNSIZED, C.ada), 700, 450) && posts(keel).join() === 'POST /pin/', JSON.stringify([pinOf(keel, UNSIZED, C.ada), posts(keel), p, await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.className, [p.x, p.y]), await page.evaluate(() => window.__mapper.board)]));
    await ctx.close();
  });

  // ways (A2). The sign, Go in, the double press (also where the view moved, and where the card now
  // stands), and a place with two maps.
  await part('ways', async () => {
    const { keel, ctx, page, errors } = await session(READER, DESK);
    await openMap(page, ISLE, 'The Low Isles');
    const opens = await page.evaluate(() => Object.fromEntries(window.__mapper.pins().map((p) => [p.element, p.opens])));
    check('A2 the Pins of places with a map of their own carry it, the others none', opens[L.coast].join() === COAST && opens[L.town].join() === [TOWN, TOWN_OLD].join() && opens[L.mill].length === 0 && opens[C.ada].length === 0, JSON.stringify(opens));
    // The sign's sheet fills its corner in one colour; the picture shows at the corner of a plain Pin.
    const signs = [await signInk(page, 1080, 560), await signInk(page, 940, 380), await signInk(page, 620, 420)];
    check('A2 the Map icon hangs at the top right of those Pins only', signs[0] > 0.05 && signs[1] > 0.05 && signs[2] === 0, signs.join(' / '));
    check('A2 the Pins themselves look like any other', (await drawn(page, 1080, 560, -7, 0)) !== (await drawn(page, 1080, 560)) && (await drawn(page, 1080, 560)) === (await drawn(page, 620, 420)));
    const coast = await at(page, 1080, 560);
    await page.mouse.move(coast.x, coast.y);
    await sleep(120);
    // The name on the map says it, in its own place; no tip lies over it.
    const tip = (await page.locator('.tip').isHidden()) ? await page.evaluate(() => window.__mapper.labels.find((l) => l.text.startsWith('East Coast'))?.text ?? null) : await text(page, '.tip');
    if (shots) await page.screenshot({ path: `${shots}/${which}-desk-1689-pointer-over-place.png` });
    const windy = await at(page, 620, 420);
    await page.mouse.move(windy.x, windy.y);
    await sleep(120);
    check('A2 under the pointer the name of such a place says go in, any other its name alone', tip === 'East Coast · go in' && (await text(page, '.tip')) === 'Windy Mill', JSON.stringify([tip, await text(page, '.tip')]));
    check('A2 the first map with such places says once how they open', (await text(page, '.go-in-note p')) === GO_IN_LINE, await text(page, '.go-in-note'));
    if (shots) await page.screenshot({ path: `${shots}/${which}-desk-1689-first-time.png` });
    await page.mouse.click(coast.x + 9, coast.y - 13);
    check('A2 a press on the icon is a press on its Pin', (await page.evaluate(() => window.__mapper.selection)).join() === `pin:${id(100)}`);
    const card = await page.locator('.card').innerText();
    await page.click('.list-toggle');
    const rowOf = await page.evaluate(() => [...document.querySelectorAll('.list-rows .row')].map((b) => b.innerText.replace(/\s+/g, ' ')).find((t) => t.startsWith('East Coast')));
    await page.click('.list-toggle');
    check('where a Pin stands is in the List, no more on its card', !/1080|At /.test(card) && /1080, 560/.test(rowOf ?? ''), JSON.stringify([card.slice(0, 160), rowOf]));
    await page.keyboard.press('Escape');
    await sleep(600);
    await page.mouse.click(coast.x, coast.y);
    check('A2 the card offers Go in, and says what it opens', (await text(page, '.card .go-in')) === 'Go in' && (await text(page, '.card .ways-in .hint')) === 'Opens the map The Long East Coast.');
    await page.click('.card .go-in');
    check('A2 Go in opens the place’s map', await opened(page, 'The Long East Coast'));
    check('A2 the address names it, and Back is one step', (await page.evaluate(() => location.search)).includes(`map=${COAST}`));
    check('the way back names the map it leads to', (await text(page, '.back .back-name')) === 'The Low Isles', await text(page, '.back .back-name'));
    await page.click('button.back');
    await opened(page, 'The Low Isles');
    check('after the first going in the line is gone, and that is all this device keeps', (await page.locator('.go-in-note').count()) === 0 && (await page.evaluate(() => Object.keys(localStorage).join())) === 'mapper:go-in-said', await page.evaluate(() => Object.keys(localStorage).join()));
    check('the way back to the world’s page says All maps', (await text(page, '.back .back-name')) === 'All maps', await text(page, '.back .back-name'));
    await sleep(700);
    const again = await at(page, 1080, 560);
    await page.mouse.dblclick(again.x, again.y);
    check('A2 a double press on the Pin opens its map', await opened(page, 'The Long East Coast'), await nameNow(page));
    await page.goBack();
    await opened(page, 'The Low Isles');
    await sleep(700);
    // The first press opens the card over the Pin and moves the view: the second lands on the card.
    const shift = async (to) => {
      const p = await at(page, 1080, 560);
      const s = await at(page, 300, 150);
      // A drag from empty sea, in steps, so the Pin stands at `to`.
      await drag(page, s, { x: s.x + to.x - p.x, y: s.y + to.y - p.y });
      await sleep(700);
      return at(page, 1080, 560);
    };
    const under = await shift({ x: 1600, y: 420 });
    await page.mouse.click(under.x, under.y);
    const cover = await page.evaluate(([x, y]) => ({ panel: !!document.elementFromPoint(x, y)?.closest('.panel') }), [under.x, under.y]);
    const moved = await at(page, 1080, 560);
    await page.mouse.click(under.x, under.y);
    check('A2 the second press goes in where the card has opened over the Pin and the view has moved', cover.panel && Math.hypot(moved.x - under.x, moved.y - under.y) > 60 && (await opened(page, 'The Long East Coast')), JSON.stringify({ under, moved, cover, now: await nameNow(page) }));
    await page.goBack();
    await opened(page, 'The Low Isles');
    await sleep(700);
    // At the left edge the view moves and nothing covers the spot: the second press lands on bare map.
    const edge = await shift({ x: 10, y: 500 });
    await page.mouse.click(edge.x, edge.y);
    const after = await at(page, 1080, 560);
    await page.mouse.click(edge.x, edge.y);
    check('A2 the second press goes in where the view has moved and bare map lies under it', Math.hypot(after.x - edge.x, after.y - edge.y) > 60 && (await opened(page, 'The Long East Coast')), JSON.stringify({ edge, after, now: await nameNow(page) }));
    await page.goBack();
    await opened(page, 'The Low Isles');
    await sleep(700);
    // Two slow presses are two presses.
    await page.click('.zoom button >> nth=2');
    await sleep(300);
    const slow = await at(page, 1080, 560);
    await page.mouse.click(slow.x, slow.y);
    await sleep(800);
    await page.mouse.click(slow.x, slow.y);
    await sleep(400);
    check('A2 two slow presses only select', (await nameNow(page)) === 'The Low Isles' && (await page.evaluate(() => window.__mapper.selection)).join() === `pin:${id(100)}`, JSON.stringify([slow, await at(page, 1080, 560), await nameNow(page), await page.evaluate(() => window.__mapper.selection)]));
    await sleep(600);
    const mill = await at(page, 620, 420);
    await page.mouse.dblclick(mill.x, mill.y);
    await sleep(400);
    check('A2 a double press on a place with no map stays, and its card offers no Go in', (await nameNow(page)) === 'The Low Isles' && (await page.locator('.card .go-in').count()) === 0);
    await sleep(600);
    const town = await at(page, 940, 380);
    await page.mouse.dblclick(town.x, town.y);
    await sleep(400);
    const list = await page.evaluate(() => ({ head: document.querySelector('.card .ways-in h3')?.textContent, rows: [...document.querySelectorAll('.card .go-in')].map((b) => b.textContent), focus: document.activeElement?.textContent }));
    check('A2 a place with two maps: a short list, the focus on its first', (await nameNow(page)) === 'The Low Isles' && list.head === 'Go in (2 maps)' && list.rows.join() === 'Saltmarsh Town,Saltmarsh before the flood' && list.focus === 'Saltmarsh Town', JSON.stringify(list));
    await page.click('.card .go-in >> nth=1');
    check('A2 a press on the list opens that map', await opened(page, 'Saltmarsh before the flood'));
    check('ways: a reader’s walk writes nothing, no console errors', posts(keel).length === 0 && errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
    // On a board a double press goes in as well, and never asks a sketch's name on the map it opens.
    const o = await session(OWNER, DESK);
    await openMap(o.page, ISLE, 'The Low Isles');
    const c = await at(o.page, 1080, 560);
    await o.page.mouse.dblclick(c.x, c.y);
    const went = await opened(o.page, 'The Long East Coast');
    await sleep(400);
    check('A2 on a board the double press goes in, asks no name there and writes nothing', went && (await o.page.locator('#sketch-name').count()) === 0 && posts(o.keel).length === 0, JSON.stringify([await nameNow(o.page), posts(o.keel)]));
    check('the line comes on a device that has not seen it, on a board too, and is gone once gone in', (await o.page.locator('.go-in-note').count()) === 0);
    await o.ctx.close();
    // Pressed away, it is remembered through a reload.
    const n = await session(READER, DESK);
    await openMap(n.page, ISLE, 'The Low Isles');
    await n.page.click('.go-in-note .go-in-known');
    const away = (await n.page.locator('.go-in-note').count()) === 0;
    await n.page.click('button.back');
    await n.page.waitForSelector('.world-page .map-row');
    check('All maps leads to the world’s page', (await n.page.locator('.world-page .map-row').count()) >= 10);
    await n.page.reload();
    await n.enter();
    await openMap(n.page, ISLE, 'The Low Isles');
    check('pressed away, the line stays away through a reload', away && (await n.page.locator('.go-in-note').count()) === 0);
    await n.ctx.close();
  });

  // path (A3). The maps this one stands in, each a press; a loop ends it.
  await part('path', async () => {
    const { ctx, page } = await session(READER, DESK);
    await openMap(page, HARBOUR, 'The Old Harbour');
    check('A3 the path names the three parents, the outermost first', (await path(page)).join(' > ') === 'The Low Isles > The Long East Coast > Saltmarsh Town', (await path(page)).join(' > '));
    await page.locator('.path-step', { hasText: 'The Long East Coast' }).click();
    check('A3 a step opens that map, with its own path', (await opened(page, 'The Long East Coast')) && (await path(page)).join() === 'The Low Isles', (await path(page)).join());
    await page.locator('.path-step').first().click();
    check('A3 the outermost map has no path', (await opened(page, 'The Low Isles')) && (await page.locator('.path').count()) === 0);
    await page.goto(`${base}/`);
    await ctx.close();
    const l = await session(READER, DESK);
    const t0 = Date.now();
    const ok = await openMap(l.page, LOOP_A, 'Dream');
    check('A3 a loop of parents ends the path, and the map opens', ok && (await path(l.page)).join() === 'Dream within' && Date.now() - t0 < 10_000, (await path(l.page)).join());
    await l.ctx.close();
  });

  // lines (A4). Off on a picture and on a layout until the one button is pressed; on, on a plan's board.
  await part('lines', async () => {
    const { ctx, page } = await session(OWNER, DESK);
    const state = () => page.evaluate(() => ({ shown: window.__mapper.linesShown, buttons: [...document.querySelectorAll('.tools button')].filter((b) => /link/i.test(b.textContent)).map((b) => `${b.textContent}:${b.getAttribute('aria-pressed')}`).join(), lines: window.__mapper.scene.counts.lines }));
    // The middle of a link: Ada and Saltmarsh on the picture, East Coast and Saltmarsh on the layout and the plan.
    for (const [mapId, name, mid] of [[ISLE, 'The Low Isles', [850, 520]], [LAYOUT, 'By kin', [500, 500]]]) {
      await openMap(page, mapId, name);
      const off = await state();
      const bare = await strip(page, ...mid);
      await page.click('.lines-toggle');
      await sleep(200);
      const on = await state();
      const lined = await strip(page, ...mid);
      check(`A4 ${name} opens with its lines off, and one button shows them`, off.shown === false && off.lines > 0 && off.buttons === 'Links:false' && on.shown === true && on.buttons === 'Links:true' && bare !== lined, JSON.stringify({ off, on, bare, lined }));
      if (mapId === LAYOUT) check('A1 a layout is never placed by hand: no tools on it', (await page.locator('.board-toggle').count()) === 0);
      await goBack(page);
    }
    await openMap(page, PLAN, 'Cellar plan');
    const plan = await state();
    check('A4 a plan’s board keeps its lines on, with the same button', plan.shown === true && plan.buttons === 'Links:true' && plan.lines === 1, JSON.stringify(plan));
    await ctx.close();
  });

  // phone (A5). The map keeps at least 70% of the height; the first tap selects, a double tap goes in.
  await part('phone', async () => {
    const { keel, ctx, page, errors } = await session(OWNER, PHONE);
    const room = () => roomOf(page);
    for (const [mapId, name] of [[ISLE, 'The Low Isles'], [HARBOUR, 'The Old Harbour'], [LAYOUT, 'By kin'], [PLAN, 'Cellar plan']]) {
      await openMap(page, mapId, name);
      const r = await room();
      check(`A5 on a phone ${name} keeps at least 70% of the height for the map, nothing cut`, r.clear >= 0.7 && r.bare >= 0.7 && r.wide && r.rows === 1 && r.cut.length === 0, JSON.stringify(r));
      await goBack(page);
    }
    await openMap(page, ISLE, 'The Low Isles');
    check('the tap’s own highlight is off', (await page.evaluate(() => getComputedStyle(document.documentElement).webkitTapHighlightColor)) === 'rgba(0, 0, 0, 0)' || !(await page.evaluate(() => CSS.supports('-webkit-tap-highlight-color', 'transparent'))));
    const mill = await at(page, 620, 420);
    await page.touchscreen.tap(mill.x, mill.y);
    await sleep(150);
    check('the first tap selects, with no hover label under the finger', (await page.evaluate(() => window.__mapper.selection)).join() === `pin:${id(101)}` && (await page.locator('.tip').isHidden()));
    check('the tap presses nothing on the card it opens', (await page.locator('.card .ow-waymark__row').filter({ visible: true }).count()) === 0 && (await page.locator('.card .take-off').count()) === 1);
    const rows = await page.evaluate(() => {
      const seen = (q) => [...document.querySelectorAll(q)].some((e) => e.getClientRects().length && getComputedStyle(e).display !== 'none');
      return { kind: seen('.kind'), counts: seen('.counts'), saves: seen('.saves-line'), extra: seen('.top > .extra'), status: seen('.top > .status'), sketch: seen('.top .new-sketch') };
    });
    check('the phone’s bar has no kind, no counts, no save line and no sketch press', Object.values(rows).every((v) => !v), JSON.stringify(rows));
    const small = await page.evaluate(() => [...document.querySelectorAll('.mapview button')].filter((b) => b.getClientRects().length).map((b) => [b.textContent.slice(0, 20), Math.round(b.getBoundingClientRect().height)]).filter((b) => b[1] < 44));
    check('every press is 44 px tall', small.length === 0, JSON.stringify(small));
    await page.click('.card .close');
    await sleep(700);
    // The place low on the screen, so the card's sheet opens over it.
    const cam = await page.evaluate(() => window.__mapper.camera);
    await goBack(page);
    await page.evaluate(() => 0);
    await openMap(page, ISLE, 'The Low Isles');
    const coast = await at(page, 1080, 560);
    await page.touchscreen.tap(coast.x, coast.y);
    await sleep(60);
    const covered = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.panel'), [coast.x, coast.y]);
    await page.touchscreen.tap(coast.x, coast.y);
    check('A2 a double tap goes in, also where the card has opened over the place', await opened(page, 'The Long East Coast'), JSON.stringify({ covered, cam, now: await nameNow(page) }));
    await sleep(500);
    check('A2 nothing on the map gone into was pressed by it', (await page.evaluate(() => window.__mapper.selection.length)) === 0 && (await page.locator('#sketch-name').count()) === 0 && posts(keel).length === 0);
    const deep = await room();
    check('A5 with a longer way back named, its presses still stand on one line', deep.clear >= 0.7 && deep.rows === 1 && deep.cut.length === 0, JSON.stringify(deep));
    // Placing by finger: choose, then tap the map above the sheet.
    await page.tap('.board-toggle');
    await page.selectOption('#board-type', 'character');
    await row(page, 'Ben').tap();
    await sleep(300);
    // Open sea, clear of the Pins and their names.
    const spot = await at(page, 950, 200);
    if (shots) await page.screenshot({ path: `${shots}/${which}-phone-390-placing.png` });
    await page.touchscreen.tap(spot.x, spot.y);
    await idle(page);
    const said = await until(page, () => { const s = document.querySelector('.saved'); return s?.textContent === 'Saved' && s.getClientRects().length > 0; }, null, 1500);
    const quietAgain = await until(page, () => document.querySelector('.saved').textContent === '', null, 4000);
    check('after a change that saved, the bar says Saved for a moment', said && quietAgain, JSON.stringify([said, quietAgain]));
    check('New sketch element is inside Elements', await page.locator('.board-list .new-sketch').isVisible());
    const ben = pinOf(keel, COAST, C.ben);
    const on = ben ? await at(page, ben.x, ben.y) : null;
    check('A1 on a phone: an element chosen, the map tapped, its Pin saved there', !!on && Math.hypot(on.x - spot.x, on.y - spot.y) < 4 && posts(keel).join() === 'POST /pin/', JSON.stringify({ ben, on, spot, hint: await text(page, '.place-hint'), board: await page.evaluate(() => window.__mapper.board), under: await page.evaluate((s) => document.elementFromPoint(s.x, s.y)?.className, spot) }));
    await page.tap('.board-toggle');
    await sleep(300);
    const undo = await room();
    if (shots) await page.screenshot({ path: `${shots}/${which}-phone-390-undo.png` });
    const two = await page.evaluate(() => { const y = (q) => { const r = document.querySelector(q).getBoundingClientRect(); return Math.round((r.top + r.bottom) / 2); }; return { path: y('.path'), name: y('.map-name'), undo: y('.board-bar .undo'), back: y('.back'), lines: document.querySelector('.map-name').getBoundingClientRect().height, h: Math.round(document.querySelector('.top').getBoundingClientRect().height), shown: document.querySelector('.board-bar .undo').getBoundingClientRect().width }; });
    check('two rows on a phone: the presses, then the path with the map’s name, Undo at its end', Math.abs(two.path - two.name) <= 3 && Math.abs(two.undo - two.name) <= 3 && two.name - two.back > 30 && two.h < 120 && two.lines < 30 && two.shown < 70, JSON.stringify(two));
    check('A5 with Undo in the bar after a change, the map still keeps 70%', (await page.locator('.board-bar .undo').isVisible()) && undo.clear >= 0.7 && undo.bare >= 0.7, JSON.stringify(undo));
    // A save that fails keeps its words, and nothing says Saved.
    keel.fault({ on: (r) => r.m === 'DELETE', then: { status: 500, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: '{"error":{"code":"internal","message":"x"}}' } });
    await page.tap('.board-bar .undo');
    await idle(page);
    await sleep(100);
    check('a save that failed is said in words, never as Saved', /was not taken off: OnlyWorlds could not answer/.test((await text(page, '.board-status')) ?? '') && (await page.locator('.board-status').isVisible()) && (await page.evaluate(() => document.querySelector('.saved').textContent)) === '', await text(page, '.board-status'));
    check('phone: no console errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });

  if (shots) {
    const d = await session(OWNER, DESK);
    await openMap(d.page, ISLE, 'The Low Isles');
    await d.page.screenshot({ path: `${shots}/${which}-desk-1689.png` });
    const c = await at(d.page, 1080, 560);
    await d.page.mouse.click(c.x, c.y);
    await sleep(400);
    await d.page.screenshot({ path: `${shots}/${which}-desk-1689-place-selected.png` });
    await d.ctx.close();
    const p = await session(OWNER, PHONE);
    await openMap(p.page, ISLE, 'The Low Isles');
    await p.page.screenshot({ path: `${shots}/${which}-phone-390.png` });
    await goBack(p.page);
    await openMap(p.page, HARBOUR, 'The Old Harbour');
    await p.page.screenshot({ path: `${shots}/${which}-phone-390-path.png` });
    await p.ctx.close();
    const t = await session(READER, { viewport: { width: 1280, height: 800 } });
    await openMap(t.page, HARBOUR, 'The Old Harbour');
    await t.page.screenshot({ path: `${shots}/${which}-path-of-three.png` });
    await t.ctx.close();
  }
}

// Alone: node walk/picture-a.mjs [chromium|webkit]
if (process.argv[1]?.replace(/\\/g, '/').endsWith('walk/picture-a.mjs')) {
  const named = process.argv[2];
  const site = await serve(process.env.MAPPER_DIST ?? 'dist', Number(process.env.MAPPER_PORT ?? 4311));
  const watchdog = setTimeout(() => {
    console.error('picture-a: watchdog, 480 s');
    process.exit(2);
  }, 480_000);
  let failed = 0;
  for (const [which, engine] of [['chromium', chromium], ['webkit', webkit]]) {
    if (named && named !== which) continue;
    const browser = await engine.launch();
    let checks = 0;
    const fails = [];
    const check = (label, ok, detail = '') => {
      checks++;
      if (process.env.SHOW) console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${detail && (!ok || process.env.SHOW === '2') ? `: ${detail}` : ''}`);
      if (!ok) fails.push(`${label}${detail ? `: ${detail}` : ''}`);
    };
    await pictureWalk({ browser, which, check, base: site.url, only: process.env.PART?.split(',') ?? null, shots: process.env.SHOTS ?? null });
    // A close that never ends (Playwright's Windows WebKit does so now and then) must not swallow the count.
    await Promise.race([browser.close(), sleep(20_000)]);
    console.log(`picture-a ${which}: ${checks - fails.length} of ${checks} checks passed`);
    for (const f of fails) console.log(`  FAIL ${f}`);
    failed += fails.length;
  }
  clearTimeout(watchdog);
  await Promise.race([site.close(), sleep(5000)]);
  process.exit(failed ? 1 : 0);
}
