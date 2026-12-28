// The board, played: a plan placed by hand on a pasted write key and its PIN, against walk/keel.mjs
// (keel's write rules, in memory). Every request is answered here; none reaches the real server.
// A desk in Chromium and Firefox, and the touch phone in Chromium. The played walk (walk/played.mjs)
// runs it as its section `board`; alone:
//   npm run build && node walk/board.mjs [chromium|firefox]
// MAPPER_DIST serves another build (a control), MAPPER_PORT another port, SHOW=1 prints every check,
// BOARD=key,place only those parts.
import { chromium, firefox } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { playedKeel, routeKeel } from './keel.mjs';
import { serve } from './serve.mjs';
import { engineOwn, engineOwnError } from './engine-lines.mjs';

const SAVES = 'Changes save to the world as you make them.';
const EMPTY = 'Drag an element here from the list, or pick one and press the map.';
const PIN_ASK = 'Type the OnlyWorlds PIN of the world’s owner to save changes.';
const PIN_WRONG = 'That PIN is not right. Type it again.';
const PIN_PERSON = 'Your OnlyWorlds PIN';
const PIN_OWNER = 'The OnlyWorlds PIN of the world’s owner, if one is set';
const STAYS = 'The element stays in the world.';

/** The card's name and its Waymark glyph: the middle of each box, in CSS pixels from the top of the window. */
export function waymarkLevel(page, sel = '.card .block h2.el-name') {
  return page.evaluate((s) => {
    const h2 = document.querySelector(s);
    const g = h2?.querySelector('.ow-waymark__glyph');
    const t = h2 && [...h2.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim());
    if (!g || !t) return null;
    const r = document.createRange();
    r.selectNodeContents(t);
    const tr = r.getBoundingClientRect();
    const gr = g.getBoundingClientRect();
    return { text: Math.round(((tr.top + tr.bottom) / 2) * 100) / 100, mark: Math.round(((gr.top + gr.bottom) / 2) * 100) / 100, textBox: [Math.round(tr.top), Math.round(tr.bottom)], markBox: [Math.round(gr.top), Math.round(gr.bottom)] };
  }, sel);
}
const NOT_CONFIRMED = 'The save was not confirmed. The map shows what OnlyWorlds has now.';
const WRITE_NOTE = 'This is a write key. On a picture or a plan, your changes save to the world. Keep the key and the PIN private.';
const NOT_WRITER_NOTE = 'This write key cannot place pins in this world: only its owner and its co-builders can. The maps here are read only.';
const KEY_ERROR = 'This does not look like a world key. A world key starts with ow_r_ or ow_w_.';
const PLAN_LINE = 'This map has no written size; it is drawn at least 2,000 wide and 2,000 high, larger where its pins, regions and lines reach.';
const PLACE_LINE = 'Press one of the world’s maps to place it there: your next press, on the map, puts it down.';
const TOUCH_EMPTY = 'Press Elements, choose an element and press the map.';
const LEAVE_HELD = 'A change waiting for the PIN is not saved if you leave.';
const MAP_BEHIND = 'A change on a map is waiting for the PIN.';
const elsewhere = (n, takeOut = false) => `${n} was changed somewhere else since this page read it (another tab, Atlas or someone else). It is shown as it is now; ${takeOut ? 'it was not taken off.' : 'your change was not saved.'}`;
const PLAIN = 'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAT0lEQVR42u3PQQkAAAgEsMtpEkMY2gi+hcEKLNXzWgQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQELgv92eE8Jow5RQAAAABJRU5ErkJggg=='; // a 64 by 64 PNG of one colour
const PICTURE = 'https://media.onlyworlds.com/worlds/moppetopia/maps/moppetopia.webp';

const bid = (n) => `0196b0a2-0000-7000-8000-${String(n).padStart(12, '0')}`;
export const BW = bid(1); // a world with a PIN
const BN = bid(2); // a world with none
const PLAN = bid(10); // Harbour plan: 2000 by 2000, one Pin (Gus)
const FAR = bid(11); // Far reach: a plan with no size, Pins at x 3500 and x -40
const PIC = bid(12); // Harbour chart: a picture
const PLAN_N = bid(13); // Open plan, in BN
const C = (n) => bid(100 + n);
const NAMES = ['Ada', 'Ben', 'Cy', 'Dee', 'Eve', 'Fay', 'Gus', 'Hal', 'Ivo', 'Jo'];
const GUS = C(6);
const HAL = C(7);
const IVO = C(8);
const JO = C(9);
export const KEYS = {
  OWN: 'ow_w_owner0000000000000000000000000001',
  OWN_N: 'ow_w_owner0000000000000000000000000002',
  READ: 'ow_r_owner0000000000000000000000000003',
  CO: 'ow_w_cobuilder0000000000000000000000004',
  CONTRIB: 'ow_w_contrib000000000000000000000000005',
  SEAT: 'ow_w_seat00000000000000000000000000006',
  OWN_E: 'ow_w_owner0000000000000000000000000007',
  OWN_S: 'ow_w_owner0000000000000000000000000008',
};
const SEED_W = bid(4);
const SEED_PLAN = bid(14);
export const WORLD_PIN = '2468';
const CO_PIN = '1357';

export function makeKeel() {
  return playedKeel({
    worlds: [
      {
        id: BW, name: 'Harbour world', pin: WORLD_PIN, rows: {
          map: [
            { id: PLAN, name: 'Harbour plan', width: 2000, height: 2000 },
            { id: FAR, name: 'Far reach' },
            { id: PIC, name: 'Harbour chart', width: 1600, height: 900, image_url: PICTURE },
          ],
          character: NAMES.map((name, i) => ({ id: C(i), name })),
          location: [{ id: bid(200), name: 'Port' }, { id: bid(201), name: 'Mill', hidden: true }],
          pin: [
            { id: bid(300), name: 'Gus', map: PLAN, element_type: 'character', element_id: GUS, x: 1000, y: 1000 },
            { id: bid(301), name: 'Ivo', map: FAR, element_type: 'character', element_id: IVO, x: 3500, y: 300 },
            { id: bid(302), name: 'Jo', map: FAR, element_type: 'character', element_id: JO, x: -40, y: 500 },
          ],
        },
      },
      { id: BN, name: 'Open world', rows: { map: [{ id: PLAN_N, name: 'Open plan', width: 2000, height: 2000 }], character: [{ id: bid(400), name: 'Kai' }] } },
      { id: bid(3), name: 'Empty world', rows: { map: [], character: [{ id: bid(500), name: 'Lu' }] } },
      { id: bid(4), name: 'Seed world', rows: { map: [{ id: bid(14), name: 'Seed plan', width: 2000, height: 2000 }], character: Array.from({ length: 22 }, (_, i) => ({ id: bid(600 + i), name: `Seed ${i + 1}` })) } },
    ],
    keys: {
      [KEYS.OWN]: { world: BW, scope: 'write', kind: 'owner', role: 'owner', account: 'acc-own' },
      [KEYS.OWN_N]: { world: BN, scope: 'write', kind: 'owner', role: 'owner', account: 'acc-own' },
      [KEYS.READ]: { world: BW, scope: 'read', kind: 'owner', role: 'owner', account: 'acc-own' },
      [KEYS.CO]: { world: BW, scope: 'write', kind: 'person', role: 'co_builder', account: 'acc-co', membership: 'mem-co' },
      [KEYS.CONTRIB]: { world: BW, scope: 'write', kind: 'person', role: 'contributor', account: 'acc-con', membership: 'mem-con' },
      [KEYS.SEAT]: { world: BW, scope: 'write', kind: 'agent', role: 'co_builder', account: 'acc-own', membership: 'mem-seat' },
      [KEYS.OWN_E]: { world: bid(3), scope: 'write', kind: 'owner', role: 'owner', account: 'acc-own' },
      [KEYS.OWN_S]: { world: bid(4), scope: 'write', kind: 'owner', role: 'owner', account: 'acc-own' },
    },
    accounts: { 'acc-co': { pin: CO_PIN } },
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** A point dropped by a pointer lands within a few map units of where it was aimed (screen pixels round). */
const near = (p, x, y, d = 4) => !!p && Math.abs(p.x - x) <= d && Math.abs(p.y - y) <= d;

/**
 * The board's sections for one viewport. `check(label, ok, detail)` counts; `base` is the served
 * build's address.
 */
export async function boardWalk({ browser, which, vp, opts, check, base, only = null }) {
  const phone = vp === 'phone';
  // The touch phone is walked in Chromium (Firefox's touch emulation does not survive the host's COOP).
  if (phone && which !== 'chromium') return;
  mkdirSync('.scratch/shots', { recursive: true });
  let shotN = 0;
  const fx = existsSync('.scratch/fixtures/api.json') ? JSON.parse(readFileSync('.scratch/fixtures/api.json', 'utf8')) : { media: {} };

  async function session() {
    const keel = makeKeel();
    const ctx = await browser.newContext(opts);
    await routeKeel(ctx, keel);
    await ctx.route('https://media.onlyworlds.com/**', (route) => {
      const m = fx.media[PICTURE];
      // With no recording at hand (GitHub), a plain square stands in for the picture.
      if (!m) return route.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: Buffer.from(PLAIN, 'base64') });
      return route.fulfill({ status: 200, contentType: m.type, headers: { 'access-control-allow-origin': '*' }, body: readFileSync(`.scratch/fixtures/media/${m.file}`) });
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => engineOwnError(which, e) || errors.push(String(e)));
    page.on('console', (m) => {
      if (m.type() === 'error' && !engineOwn(which, m.text()) && !/^Failed to load resource|CORS request did not succeed|net::ERR_FAILED/.test(m.text())) errors.push(m.text());
    });
    const snap = (name) => page.screenshot({ path: `.scratch/shots/board-${which}-${vp}-${String(++shotN).padStart(2, '0')}-${name}.png` }).catch(() => {});
    return { keel, ctx, page, errors, snap };
  }

  const L = (s) => `${vp} board ${s}`;
  const part = async (name, fn) => {
    if (only && !only.includes(name)) return;
    try {
      await fn();
    } catch (e) {
      check(L(`part ${name} ran to its end`), false, String(e?.message ?? e).split('\n').slice(0, 2).join(' ').slice(0, 400));
    }
  };
  const until = (page, fn, arg, ms = 10_000) => page.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
  const text = async (page, sel) => ((await page.locator(sel).count()) ? (await page.locator(sel).first().innerText()).trim() : null);
  const shown = async (page, sel) => (await page.locator(sel).count()) > 0 && (await page.locator(sel).first().isVisible());
  /** Paste a key (and its PIN, when one is given, or '' to leave it empty) on the home, to the world's page. */
  async function openKey(page, key, pin) {
    await page.goto(`${base}/`);
    await page.fill('#world-key', key);
    await page.click('.key-form .open-key');
    if (pin !== undefined) {
      await page.waitForSelector('#world-pin', { state: 'visible', timeout: 10_000 });
      await page.fill('#world-pin', pin);
      await page.click('.key-form .open-pin');
    }
    await page.waitForSelector('.world-page .map-row', { timeout: 10_000 });
  }
  async function openMap(page, id) {
    await page.click(`button.map-row[data-map="${id}"]`);
    await until(page, () => window.__mapper?.scene?.complete === true, null, 15_000);
    await until(page, () => !window.__mapper?.board?.queued, null, 10_000);
  }
  const board = (page) => page.evaluate(() => window.__mapper.board);
  const idle = (page, ms = 15_000) => until(page, () => !window.__mapper?.board?.queued, null, ms);
  const pinsDrawn = (page) => page.evaluate(() => window.__mapper.pins());
  const screenOf = (page, x, y) => page.evaluate(([a, b]) => window.__mapper.pointOf(a, b, 0), [x, y]);
  /** A row of the list dragged with the mouse onto a point of the map. */
  async function dragRow(page, name, x, y) {
    // The rows are drawn again on every change of the board: a row found a moment ago may be gone.
    let b = null;
    for (let i = 0; i < 5 && !b; i++) {
      const row = page.locator('.board-row', { hasText: name }).first();
      await row.scrollIntoViewIfNeeded().catch(() => {});
      b = await row.boundingBox().catch(() => null);
      if (!b) await sleep(100);
    }
    const to = await screenOf(page, x, y);
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(b.x + b.width / 2 + ((to.x - b.x - b.width / 2) * i) / 8, b.y + b.height / 2 + ((to.y - b.y - b.height / 2) * i) / 8);
    await page.mouse.up();
  }
  /** A Pin dragged by the mouse (or one finger on a phone) from one map point to another. */
  async function dragPin(page, from, to, hold = 450) {
    const a = await screenOf(page, from.x, from.y);
    const z = await screenOf(page, to.x, to.y);
    if (phone) {
      const cdp = await page.context().newCDPSession(page);
      const tp = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y: p.y, id: 1 }] });
      await tp('touchStart', a);
      if (hold) await page.waitForTimeout(hold); // held still: only then does a finger take the Pin (HOLD_MS, src/ui/modes.ts)
      for (let i = 1; i <= 8; i++) await tp('touchMove', { x: a.x + ((z.x - a.x) * i) / 8, y: a.y + ((z.y - a.y) * i) / 8 });
      await tp('touchEnd', z);
      await cdp.detach();
      return;
    }
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(a.x + ((z.x - a.x) * i) / 8, a.y + ((z.y - a.y) * i) / 8);
    await page.mouse.up();
  }
  const pressAt = async (page, x, y) => {
    const p = await screenOf(page, x, y);
    if (phone) await page.touchscreen.tap(p.x, p.y);
    else await page.mouse.click(p.x, p.y);
  };
  const keelPins = (keel, map) => keel.rows(BW, 'pin').filter((r) => r.map === map);
  const keelPinOf = (keel, map, el) => keelPins(keel, map).find((r) => r.element_id === el) ?? null;

  // bring. An element with no Pin, from its own page: a writer's press on a map opens the board with it chosen, and
  // the next press puts it down, however far down its list its name stands; a layout only opens; Back, its page has it on that map.
  await part('bring', async () => {
    const { ctx, page, keel, snap, errors } = await session();
    await openKey(page, KEYS.OWN, WORLD_PIN);
    await page.evaluate(([w, el]) => { window.history.pushState(null, '', `/?world=${w}&type=character&element=${el}`); window.dispatchEvent(new PopStateEvent('popstate')); }, [BW, HAL]);
    await page.waitForSelector('.element-maps .map-row', { timeout: 10_000 });
    check(L('bring: the page of an element with no Pin says how a writer places it'), (await text(page, '.place-on-a-map')) === PLACE_LINE, String(await text(page, '.place-on-a-map')));
    await snap('bring-page');
    await openMap(page, PLAN);
    await until(page, () => document.querySelectorAll('.board-row').length > 0);
    const at = await page.evaluate(() => ({ first: document.querySelector('.board-row .row-name')?.textContent, on: [...document.querySelectorAll('.board-row[aria-pressed="true"] .row-name')].map((n) => n.textContent), hint: document.querySelector('.place-hint')?.textContent, list: window.__mapper.board.listOpen }));
    check(L('bring: the board opens with it chosen, its row first and the list open'), at.first === 'Hal' && at.on.join() === 'Hal' && at.list === true && at.hint === 'Press the map to place Hal.', JSON.stringify(at));
    await snap('bring-board');
    const wrote = keel.writes.length;
    const spot = { x: 600, y: 700 };
    await pressAt(page, spot.x, spot.y);
    await idle(page);
    const hal = keelPinOf(keel, PLAN, HAL);
    check(L('bring: one press puts it down there, one Pin and no second'), !!hal && Math.abs(hal.x - spot.x) <= 8 && Math.abs(hal.y - spot.y) <= 8 && keel.writes.length === wrote + 1 && keelPins(keel, PLAN).filter((r) => r.element_id === HAL).length === 1, JSON.stringify({ spot, hal: hal && [hal.x, hal.y], n: keel.writes.length - wrote }));
    await page.goBack();
    check(L('bring: Back, its own page opens on that map'), await until(page, () => document.querySelector('.element-head') && window.__mapper?.scene?.complete === true, null, 15_000), page.url());
    // Another map opened from the world's page after that: nothing is chosen there.
    await page.goBack();
    await page.waitForSelector('.world-page .map-row');
    await openMap(page, PLAN);
    check(L('bring: a map opened from the world’s page has nothing chosen'), (await page.locator('.board-row[aria-pressed="true"]').count()) === 0);
    // A reader's key: the maps are listed as they were, and a press only opens one.
    await openKey(page, KEYS.READ);
    await page.evaluate(([w, el]) => { window.history.pushState(null, '', `/?world=${w}&type=character&element=${el}`); window.dispatchEvent(new PopStateEvent('popstate')); }, [BW, C(3)]);
    await page.waitForSelector('.element-maps .map-row', { timeout: 10_000 });
    check(L('bring: a reader’s page says nothing of placing'), !(await shown(page, '.place-on-a-map')) && /one press into any/.test(await text(page, '.intro')));
    await openMap(page, PLAN);
    check(L('bring: and the map opens with no board'), !(await shown(page, '.board-row')));
    check(L('bring: no errors'), errors.length === 0, errors.join(' | ').slice(0, 300));
    await ctx.close();
  });

  if (!phone) {
    // key. The key form's words; a read key reads, with no PIN asked and no board.
    await part('key', async () => {
      const { ctx, page, keel, errors } = await session();
      await page.goto(`${base}/`);
      check(L('the key form is labelled World key, its field says both prefixes'), (await text(page, '#world-key-label')) === 'World key' && (await page.getAttribute('#world-key', 'placeholder')) === 'ow_r_… or ow_w_…', `${await text(page, '#world-key-label')} / ${await page.getAttribute('#world-key', 'placeholder')}`);
      const hint = await text(page, '.key-form > .hint');
      check(L('its hint says whose write key can place pins, on pictures and plans, with the OnlyWorlds PIN it asks for'), !!hint && hint.includes('A read key (ow_r_) reads. A write key (ow_w_) from a world’s owner or a co-builder can also place pins on its pictures and plans, with the OnlyWorlds PIN it asks for.'), hint);
      await page.fill('#world-key', 'not-a-key');
      await page.click('.key-form .open-key');
      check(L('a key that is no world key is said with both prefixes'), (await text(page, '.key-form .error')) === KEY_ERROR, await text(page, '.key-form .error'));
      const purpose = await text(page, '.home-head .purpose');
      check(L('the home says the mapper reads, and places pins on a world you own or build'), purpose === 'See a world’s maps, and place pins on one you own or build.', purpose);
      await openKey(page, KEYS.READ);
      check(L('a read key: no PIN asked, the world opens, no New map'), !(await shown(page, '#world-pin')) && (await page.locator('.new-map-open').count()) === 0);
      await openMap(page, PLAN);
      check(L('a read key on a plan: no board tools (no Elements, no saves line)'), (await page.locator('.board-toggle').count()) === 0 && (await page.locator('.board-bar').count()) === 0 && (await board(page)) === null);
      check(L('a read key sends no write and no PIN'), keel.writes.length === 0 && keel.log.every((r) => r.pin === null), JSON.stringify(keel.writes));
      check(L('key: no console errors'), errors.length === 0, errors.slice(0, 2).join(' | '));
      await ctx.close();
    });

    // readers. A contributor's write key and an AI seat's: no PIN asked, no New map, no board.
    await part('readers', async () => {
      for (const [who, key] of [['a contributor', KEYS.CONTRIB], ['an AI seat', KEYS.SEAT]]) {
        const { ctx, page, keel } = await session();
        await openKey(page, key);
        const noPin = !(await shown(page, '#world-pin'));
        const noNew = (await page.locator('.new-map-open').count()) === 0;
        const note = (await page.locator('.world-page').innerText()).includes(NOT_WRITER_NOTE);
        await openMap(page, PLAN);
        check(L(`${who}'s write key reads with no PIN asked, no New map, no board tools`), noPin && noNew && (await page.locator('.board-toggle').count()) === 0 && keel.writes.length === 0, JSON.stringify({ noPin, noNew, writes: keel.writes }));
        check(L(`${who}'s write key is told it cannot place pins here`), note);
        await ctx.close();
      }
    });

    // pin. The key form's PIN: an owner's (optional, the world's) and a co-builder's (required, their own).
    await part('pin', async () => {
      {
        const { ctx, page, keel, snap } = await session();
        await page.goto(`${base}/`);
        await page.fill('#world-key', KEYS.OWN);
        await page.click('.key-form .open-key');
        const asked = await page.waitForSelector('#world-pin', { state: 'visible', timeout: 10_000 }).then(() => true, () => false);
        check(L('an owner write key asks for the world’s PIN, which may be left empty'), asked && (await text(page, '#world-pin-label')) === PIN_OWNER, await text(page, '#world-pin-label'));
        check(L('the PIN’s press is "Open the world", and the key’s own press waits meanwhile'), (await text(page, '.key-form .open-pin')) === 'Open the world' && (await page.locator('.key-form .open-key').isDisabled()), await text(page, '.key-form .open-pin'));
        const meNoPin = keel.log.filter((r) => r.path === '/me/');
        check(L('/me is asked first without a PIN'), meNoPin.length === 1 && meNoPin[0].pin === null, JSON.stringify(meNoPin.map((r) => r.pin)));
        const kept = await page.evaluate(() => { const i = document.querySelector('#world-key'); return { v: i.value, type: i.type }; });
        check(L('the pasted key stays in its field, masked, while the PIN is asked'), kept.v === KEYS.OWN && kept.type === 'password', JSON.stringify({ len: kept.v.length, type: kept.type }));
        await page.fill('#world-pin', '9999');
        await page.click('.key-form .open-pin');
        await until(page, (t) => document.querySelector('.key-form .error')?.textContent === t, PIN_WRONG);
        check(L('a wrong PIN: "That PIN is not right. Type it again." and it asks again'), (await text(page, '.key-form .error')) === PIN_WRONG && (await shown(page, '#world-pin')) && keel.counted === 1, `${await text(page, '.key-form .error')} counted ${keel.counted}`);
        await page.fill('#world-pin', '9999');
        await page.click('.key-form .open-pin');
        await sleep(300);
        check(L('a PIN refused once is never sent again'), keel.counted === 1 && keel.log.filter((r) => r.path === '/me/' && r.pin === '9999').length === 1, `counted ${keel.counted}`);
        // The PIN check held a moment: its progress line is the ordinary status, said politely, never an alert.
        keel.fault({ on: (r) => r.path === '/me/' && r.pin === WORLD_PIN, then: null, delayMs: 1200 });
        await page.fill('#world-pin', WORLD_PIN);
        await page.click('.key-form .open-pin');
        await until(page, () => /Checking the PIN/.test(document.querySelector('.key-form')?.textContent ?? ''), null, 5000);
        const progress = await page.evaluate(() => {
          const p = [...document.querySelectorAll('.key-form p')].find((x) => x.textContent === 'Checking the PIN.');
          if (!p) return null;
          const live = p.closest('[aria-live]');
          const cs = getComputedStyle(p);
          const probe = document.createElement('span');
          probe.style.color = 'var(--error)';
          document.body.append(probe);
          const error = getComputedStyle(probe).color;
          probe.remove();
          return { cls: p.className, alert: !!p.closest('[role="alert"]'), live: live?.getAttribute('aria-live') ?? null, colour: cs.color, error, errorShown: !!document.querySelector('.key-form .error:not([hidden])') };
        });
        check(L('"Checking the PIN." is a progress line in a polite live region, not red, not an alert'), !!progress && progress.cls === 'progress' && !progress.alert && progress.live === 'polite' && progress.colour !== progress.error && !progress.errorShown, JSON.stringify(progress));
        await snap('pin-progress');
        const opened = await page.waitForSelector('.world-page .map-row', { timeout: 10_000 }).then(() => true, () => false);
        check(L('the right PIN opens the world, with the write key’s note and New map'), opened && (await page.locator('.world-page').innerText()).includes(WRITE_NOTE) && (await page.locator('.new-map-open').count()) === 1);
        const head = await text(page, '.world-page .reader-note');
        check(L('a write key’s head agrees with its note: "Opened with your key and PIN, as the world’s owner."'), head === 'Opened with your key and PIN, as the world’s owner.' && !/Read with/.test(await page.locator('.world-page').innerText()), head);
        await snap('write-key-head');
        await ctx.close();
      }
      {
        const { ctx, page, keel } = await session();
        await page.goto(`${base}/`);
        await page.fill('#world-key', KEYS.CO);
        await page.click('.key-form .open-key');
        await page.waitForSelector('#world-pin', { state: 'visible', timeout: 10_000 }).catch(() => {});
        check(L('a co-builder’s write key asks for their own OnlyWorlds PIN'), (await text(page, '#world-pin-label')) === PIN_PERSON, await text(page, '#world-pin-label'));
        await page.click('.key-form .open-pin');
        check(L('left empty, it is asked for, nothing sent'), (await text(page, '.key-form .error')) === 'Type your OnlyWorlds PIN to save changes in this world.' && keel.log.filter((r) => r.path === '/me/').length === 1, await text(page, '.key-form .error'));
        await page.fill('#world-pin', CO_PIN);
        await page.click('.key-form .open-pin');
        const opened = await page.waitForSelector('.world-page .map-row', { timeout: 10_000 }).then(() => true, () => false);
        const me = keel.log.filter((r) => r.path === '/me/');
        check(L('their PIN is checked once by /me, and the world opens with New map'), opened && me.length === 2 && me[1].pin === CO_PIN && (await page.locator('.new-map-open').count()) === 1, JSON.stringify(me.map((r) => r.pin)));
        const coHead = await text(page, '.world-page .reader-note');
        check(L('a co-builder’s head says so by role'), coHead === 'Opened with your key and PIN, as a co-builder.', coHead);
        await openMap(page, PLAN);
        check(L('a co-builder on a plan gets the board'), (await board(page))?.on === true);
        await ctx.close();
      }
      {
        // The wall: ten wrong PINs hold the account's PIN checks; the page says so with its wait and sends nothing more.
        const { ctx, page, keel } = await session();
        await page.goto(`${base}/`);
        await page.fill('#world-key', KEYS.OWN);
        await page.click('.key-form .open-key');
        await page.waitForSelector('#world-pin', { state: 'visible', timeout: 10_000 }).catch(() => {});
        // Ten different wrong PINs hold the account's checks; the eleventh meets the hold.
        for (let i = 0; i < 11; i++) {
          await page.fill('#world-pin', `10${i}0`);
          await page.click('.key-form .open-pin');
          await until(page, () => !/Checking/.test(document.querySelector('.key-form .key-progress')?.textContent ?? ''), null, 5000);
        }
        const said = await text(page, '.key-form .error');
        check(L('the PIN wall is said with its wait (at the key form nothing was being saved)'), said === 'OnlyWorlds is holding PIN checks on this account after too many wrong PINs. Try again in 15 minutes.', said);
        await ctx.close();
      }
    });

    // newmap. New map on the world's page: a name, Make the map, the new Map's page, 2000 by 2000, an empty board.
    await part('newmap', async () => {
      const { ctx, page, keel, errors, snap } = await session();
      await openKey(page, KEYS.OWN, WORLD_PIN);
      await page.click('.new-map-open');
      check(L('New map opens in place: a name, Make the map, Cancel'), (await page.locator('#new-map-name').count()) === 1 && (await text(page, '.make-map')) === 'Make the map' && (await text(page, '.cancel-map')) === 'Cancel');
      const what = await text(page, '.new-map-form .new-map-what');
      check(L('New map says it makes a plan, a map with no picture, and its field is described by it'), what === 'A plan 2000 by 2000, with no picture.' && (await page.getAttribute('#new-map-name', 'aria-describedby')) === 'new-map-what', what);
      await page.click('.make-map');
      check(L('an empty name says "Name the map." and sends nothing'), (await text(page, '.new-map-form > p.error')) === 'Name the map.' && keel.writes.length === 0, await text(page, '.new-map-form > p.error'));
      await page.fill('#new-map-name', 'Quay');
      await page.click('.make-map');
      const opened = await until(page, () => window.__mapper?.scene?.complete === true && document.querySelector('.map-name')?.textContent === 'Quay', null, 15_000);
      const made = keel.rows(BW, 'map').find((m) => m.name === 'Quay');
      const post = keel.log.find((r) => r.m === 'POST' && r.path === '/map/');
      check(L('Make the map makes it 2000 by 2000 with a minted id and an Idempotency-Key, and opens its page'), opened && !!made && made.width === 2000 && made.height === 2000 && !!post?.idem && JSON.parse(post.body).id === made.id && (await page.evaluate(() => location.search)).includes(`map=${made?.id}`), JSON.stringify({ opened, made, idem: post?.idem }));
      await until(page, () => window.__mapper?.board?.on === true);
      const b = await board(page);
      check(L('the new Map is a board: it says it saves as you go, and the empty board says what to do'), b?.on === true && (await text(page, '.board-bar .saves span')) === SAVES && (await text(page, '.board-empty')) === EMPTY, JSON.stringify(b));
      const frame = await page.evaluate(() => window.__mapper.scene.frame);
      check(L('its frame is its written 2000 by 2000'), frame.w === 2000 && frame.h === 2000 && frame.from === 'written', JSON.stringify(frame));
      await snap('new-map');
      // Place an element opens on Character in a world where no type was used yet; the type chosen is
      // the one the next map of the world opens on.
      const typeNow = () => page.evaluate(() => document.querySelector('#board-type')?.value ?? null);
      const firstType = await typeNow();
      await page.evaluate(() => { const s = document.querySelector('#board-type'); s.value = 'location'; s.dispatchEvent(new Event('change')); });
      await page.goBack();
      await page.waitForSelector('.world-page .map-row', { timeout: 10_000 });
      const row = await page.evaluate((id) => document.querySelector(`button.map-row[data-map="${id}"] .row-meta`)?.textContent ?? null, made?.id);
      check(L('back on the world’s page the new Map is listed, a plan of 0 pins'), row === 'a plan · 0 pins', row);
      await openMap(page, PLAN);
      await until(page, () => window.__mapper?.board?.on === true);
      const nextType = await typeNow();
      check(L('Place an element opens on Character first, then on the type last used in this world'), firstType === 'character' && nextType === 'location', JSON.stringify({ firstType, nextType }));
      check(L('newmap: no console errors'), errors.length === 0, errors.slice(0, 2).join(' | '));
      await ctx.close();
    });

    // place. Five placed by drag, three moved, one taken out, an undo of a place and of a move.
    await part('place', async () => {
      const { ctx, page, keel, errors, snap } = await session();
      await openKey(page, KEYS.OWN, WORLD_PIN);
      await openMap(page, PLAN);
      check(L('a plan for a writer opens as a board with its list open beside it at a desk'), (await board(page))?.on === true && (await board(page))?.listOpen === true && (await shown(page, '.board-list')));
      await until(page, () => document.querySelectorAll('.board-row').length > 0);
      const rowsNow = await page.evaluate(() => [...document.querySelectorAll('.board-row')].map((b) => `${b.querySelector('.row-name').textContent}:${b.querySelector('.row-meta').textContent}`));
      check(L('the list reads the first type with elements (Character), Gus "On this map"'), rowsNow.length === NAMES.length && rowsNow.includes('Gus:On this map') && rowsNow.includes('Ada:Character'), rowsNow.join(', '));
      const types = await page.evaluate(() => [...document.querySelectorAll('#board-type option')].map((o) => o.value));
      check(L('the type picker: the types with elements first, then the rest, each in the standard’s order, with no Pin and no Marker'), !types.includes('pin') && !types.includes('marker') && types.slice(0, 3).join() === 'character,location,map' && types[3] === 'ability', types.join(','));
      const cam0 = await page.evaluate(() => window.__mapper.camera);
      const spots = [[300, 1500], [600, 1500], [900, 1500], [300, 1200], [600, 1200]];
      const five = NAMES.slice(0, 5);
      let hollowSeen = false;
      // The first create's answer comes late, so its saving look can be seen.
      keel.fault({ on: (r) => r.m === 'POST', then: null, delayMs: 800 });
      for (let i = 0; i < 5; i++) {
        await dragRow(page, five[i], spots[i][0], spots[i][1]);
        if (i === 0) hollowSeen = ((await board(page))?.saving.length ?? 0) === 1 && (await pinsDrawn(page)).length === 2;
        await idle(page);
      }
      const landed = five.map((n, i) => keelPinOf(keel, PLAN, C(i)));
      const cyAt = landed[2] ? { x: landed[2].x, y: landed[2].y } : null;
      const near = landed.every((r, i) => r && Math.abs(r.x - spots[i][0]) <= 4 && Math.abs(r.y - spots[i][1]) <= 4 && Number.isInteger(r.x) && Number.isInteger(r.y));
      check(L('five placed by drag: each a Pin in the world where it was dropped, whole numbers, named for its element'), near && landed.every((r, i) => r?.name === five[i] && r?.element_type === 'character'), JSON.stringify(landed.map((r) => r && [r.name, r.x, r.y])));
      check(L('a placed Pin is drawn hollow while it saves'), hollowSeen);
      const cam1 = await page.evaluate(() => window.__mapper.camera);
      check(L('placing never refits the camera'), JSON.stringify(cam0) === JSON.stringify(cam1));
      const posts = keel.log.filter((r) => r.m === 'POST' && r.path === '/pin/');
      check(L('each place sends one create with an Idempotency-Key and the PIN'), posts.length === 5 && posts.every((r) => r.idem && r.pin === WORLD_PIN), JSON.stringify(posts.map((r) => [r.idem, r.pin])));
      const drawn = await pinsDrawn(page);
      check(L('the board draws all six Pins solid'), drawn.length === 6 && (await board(page)).saving.length === 0, `${drawn.length}`);
      await snap('five');
      // Three moved by drag.
      const moves = [[0, 400, 1600], [1, 700, 1600], [2, 1000, 1600]];
      for (const [i, x, y] of moves) {
        await dragPin(page, { x: spots[i][0], y: spots[i][1] }, { x, y });
        await idle(page);
      }
      const moved = moves.map(([i]) => keelPinOf(keel, PLAN, C(i)));
      check(L('three moved by drag, each patch sent with the seq read'), moved.every((r, k) => r && Math.abs(r.x - moves[k][1]) <= 4 && Math.abs(r.y - moves[k][2]) <= 4), JSON.stringify(moved.map((r) => r && [r.x, r.y])));
      const patches = keel.log.filter((r) => r.m === 'PATCH');
      check(L('each move is one PATCH with a quoted If-Match'), patches.length === 3 && patches.every((r) => /^"\d+"$/.test(r.ifMatch ?? '')), JSON.stringify(patches.map((r) => r.ifMatch)));
      // A press without movement selects; a drag that ends where it began sends nothing.
      const ben = keelPinOf(keel, PLAN, C(1));
      await pressAt(page, ben.x, ben.y);
      const sel = await page.evaluate(() => window.__mapper.selection);
      check(L('a press on a Pin selects it and writes nothing'), sel.length === 1 && sel[0] === `pin:${ben.id}` && keel.log.filter((r) => r.m === 'PATCH').length === 3, JSON.stringify(sel));
      check(L('its card offers Take off this map, beside "The element stays in the world."'), (await text(page, '.card .take-off')) === 'Take off this map' && (await text(page, '.card .take-off-row .hint')) === STAYS);
      check(L('at a desk the card says nothing of holding'), (await page.locator('.card .hold-line').count()) === 0);
      // notes6: Take off reads as a button (the Standard shape: an edge and a wash, in the danger
      // colour), a finger's height on a phone; and the Waymark's mark sits level with the name.
      const off = await page.evaluate(() => {
        const b = document.querySelector('.card .take-off');
        const cs = getComputedStyle(b);
        const probe = document.createElement('span');
        probe.style.color = 'var(--error)';
        document.body.append(probe);
        const error = getComputedStyle(probe).color;
        probe.remove();
        return { border: parseFloat(cs.borderTopWidth), edge: cs.borderTopColor, fill: cs.backgroundColor, colour: cs.color, error, h: b.getBoundingClientRect().height };
      });
      check(L('notes6: Take off this map is a button: an edge, a wash, the danger colour, 36 px tall at a desk and 44 on a phone'), off.border >= 1 && !/rgba\(0, 0, 0, 0\)|transparent/.test(off.edge) && !/rgba\(0, 0, 0, 0\)|transparent/.test(off.fill) && off.colour === off.error && off.h >= (phone ? 44 : 36) - 0.5, JSON.stringify(off));
      const level = await waymarkLevel(page);
      check(L('notes6: the Waymark mark sits level with the name (centres within 1 px)'), !!level && Math.abs(level.mark - level.text) <= 1, JSON.stringify(level));
      // Undo of a move.
      const undoWords = await text(page, '.board-bar .undo');
      check(L('Undo names what it undoes, and where a move goes back to'), undoWords === `Undo moving Cy back to ${cyAt?.x}, ${cyAt?.y}`, undoWords);
      await page.click('.board-bar .undo');
      await idle(page);
      const cyBack = keelPinOf(keel, PLAN, C(2));
      check(L('Undo of a move moves the Pin back in the world, to where it was'), cyBack && cyAt && cyBack.x === cyAt.x && cyBack.y === cyAt.y, JSON.stringify({ cyBack, cyAt }));
      // Take out by the card's press: it asks once, and only Take off sends.
      await pressAt(page, ben.x, ben.y);
      const deletesBefore = keel.log.filter((r) => r.m === 'DELETE').length;
      await page.click('.card .take-off');
      await page.waitForSelector('.card .take-off-yes', { timeout: 5000 }).catch(() => {});
      const ask = await page.evaluate(() => ({ q: document.querySelector('.card .take-off-q')?.textContent ?? null, yes: document.querySelector('.card .take-off-yes')?.textContent ?? null, danger: document.querySelector('.card .take-off-yes')?.classList.contains('danger') ?? false, no: document.querySelector('.card .take-off-no')?.textContent ?? null, focus: document.activeElement?.classList.contains('take-off-yes') ?? false }));
      check(L('Take off this map asks once: "Take Ben off this map?", Take off in the danger colour and Cancel, focus on Take off, nothing sent'), ask.q === 'Take Ben off this map?' && ask.yes === 'Take off' && ask.danger && ask.no === 'Cancel' && ask.focus && keel.log.filter((r) => r.m === 'DELETE').length === deletesBefore && keelPinOf(keel, PLAN, C(1)) !== null, JSON.stringify(ask));
      await snap('take-off-ask');
      await page.click('.card .take-off-no');
      const cancelled = await page.evaluate(() => ({ ask: !!document.querySelector('.card .take-off-yes'), off: document.querySelector('.card .take-off')?.textContent ?? null, focus: document.activeElement?.classList.contains('take-off') ?? false }));
      check(L('Cancel puts the press back, focus on it, nothing sent'), !cancelled.ask && cancelled.off === 'Take off this map' && cancelled.focus && keel.log.filter((r) => r.m === 'DELETE').length === deletesBefore, JSON.stringify(cancelled));
      await page.click('.card .take-off');
      await page.click('.card .take-off-yes');
      await idle(page);
      check(L('Take off this map deletes the Pin, and the element stays in the world'), keelPinOf(keel, PLAN, C(1)) === null && keel.row(BW, 'character', C(1)) !== null && keel.log.some((r) => r.m === 'DELETE' && r.ifMatch));
      check(L('the Pin left the drawing and the card closed'), (await pinsDrawn(page)).length === 5 && (await page.evaluate(() => window.__mapper.selection)).length === 0);
      // Undo puts Ben back as he was; Redo takes him off again.
      const offWords = await text(page, '.board-bar .undo');
      await page.click('.board-bar .undo');
      await idle(page);
      const benBack = keelPinOf(keel, PLAN, C(1));
      check(L('Undo of a take off puts the same Pin back, under its own id'), offWords === 'Undo taking Ben off' && benBack?.id === ben.id && benBack.x === ben.x && benBack.y === ben.y && benBack.name === ben.name, JSON.stringify({ offWords, benBack }));
      await page.click('.board-bar .redo');
      await idle(page);
      check(L('Redo takes it off again'), keelPinOf(keel, PLAN, C(1)) === null);
      await page.click('.board-bar .undo');
      await idle(page);
      // Under it: Cy's undo landed (not undoable), so Ada's move.
      await page.click('.board-bar .undo'); // Ada's move
      await idle(page);
      await page.click('.board-bar .undo'); // Eve's place
      await idle(page);
      const eve = keelPinOf(keel, PLAN, C(4));
      check(L('Undo of a place takes the Pin out of the world'), eve === null && (await pinsDrawn(page)).length === 5 && !(await board(page)).status, JSON.stringify((await board(page)).status));
      // Ctrl+Z undoes too (Dee's place).
      await page.locator('canvas.surface-flat').focus();
      await page.keyboard.press('Control+z');
      await idle(page);
      check(L('Ctrl+Z undoes the last act'), keelPinOf(keel, PLAN, C(3)) === null);
      check(L('place: no console errors'), errors.length === 0, errors.slice(0, 2).join(' | '));
      await snap('placed');
      await ctx.close();
    });

    // refused. A 412 on a move and on a take out; a 410 on a move; a 412 on an undo (refused unsent).
    await part('refused', async () => {
      const { ctx, page, keel } = await session();
      await openKey(page, KEYS.OWN, WORLD_PIN);
      await openMap(page, PLAN);
      await until(page, () => document.querySelectorAll('.board-row').length > 0);
      await dragRow(page, 'Ada', 400, 1400);
      await idle(page);
      const ada = keelPinOf(keel, PLAN, C(0));
      keel.patchDirect(BW, 'pin', ada.id, { x: 1500, y: 300 });
      await dragPin(page, { x: ada.x, y: ada.y }, { x: 500, y: 1500 });
      await idle(page);
      const st = await board(page);
      const drawnAda = (await pinsDrawn(page)).find((p) => p.id === `pin:${ada.id}`);
      check(L('a 412 on a move: said with B5’s words, the Pin drawn where OnlyWorlds has it'), st.status === elsewhere('Ada') && (await text(page, '.board-status')) === elsewhere('Ada') && drawnAda?.x === 1500 && drawnAda?.y === 300, JSON.stringify({ s: st.status, drawnAda }));
      check(L('after a 412, Undo holds nothing for that Pin'), st.undo === null, st.undo);
      keel.patchDirect(BW, 'pin', ada.id, { x: 1400, y: 300 });
      await pressAt(page, 1500, 300);
      await page.click('.card .take-off');
      await page.click('.card .take-off-yes');
      await idle(page);
      check(L('a 412 on a take out: "...; it was not taken off."'), (await board(page)).status === elsewhere('Ada', true) && keelPinOf(keel, PLAN, C(0)) !== null, (await board(page)).status);
      // A 410: Gus taken out elsewhere, then moved on the board.
      const gus = keelPinOf(keel, PLAN, GUS);
      keel.deleteDirect(BW, 'pin', gus.id);
      await dragPin(page, { x: 1000, y: 1000 }, { x: 1100, y: 1100 });
      await idle(page);
      check(L('a 410 on a move: "Gus is no longer on this map. Someone took it off somewhere else." and it leaves the drawing'), (await board(page)).status === 'Gus is no longer on this map. Someone took it off somewhere else.' && !(await pinsDrawn(page)).some((p) => p.id === `pin:${gus.id}`), (await board(page)).status);
      // A 412 on an undo: Hal placed; a second hand moves him; a lost patch settles by one read, which
      // brings that seq into the store; Undo of the place is then refused without sending.
      await dragRow(page, 'Hal', 700, 700);
      await idle(page);
      const hal = keelPinOf(keel, PLAN, C(7));
      keel.patchDirect(BW, 'pin', hal.id, { x: 900, y: 900 });
      keel.fault({ on: (r) => r.m === 'PATCH', then: 'drop' });
      await dragPin(page, { x: 700, y: 700 }, { x: 750, y: 750 });
      await idle(page);
      const top = (await board(page)).undo;
      const before = keel.writes.length;
      await page.click('.board-bar .undo');
      await sleep(300);
      check(L('a 412 on an undo: refused without sending, with B5’s words'), top === 'Undo placing Hal' && keel.writes.length === before && (await board(page)).status === elsewhere('Hal', true) && keelPinOf(keel, PLAN, C(7)) !== null, JSON.stringify({ top, w: keel.writes.length - before, s: (await board(page)).status }));
      await ctx.close();
    });
    // lost. A lost create settled by the read (one Pin, not two); a lost patch that did not land; a lost
    // move that landed, then undo of the place below it; a lost create answered 404, then
    // idempotency_in_flight, then landed.
    await part('lost', async () => {
      const { ctx, page, keel } = await session();
      await openKey(page, KEYS.OWN, WORLD_PIN);
      await openMap(page, PLAN);
      await until(page, () => document.querySelectorAll('.board-row').length > 0);
      keel.fault({ on: (r) => r.m === 'POST', then: 'lose' });
      await dragRow(page, 'Ada', 300, 1500);
      await idle(page);
      const posts = keel.log.filter((r) => r.m === 'POST').length;
      check(L('a lost create is settled by a read of its id: one Pin, not two, drawn solid, nothing said'), keelPins(keel, PLAN).filter((r) => r.element_id === C(0)).length === 1 && posts === 1 && (await board(page)).saving.length === 0 && !(await board(page)).status, `${posts} posts`);
      const ada = keelPinOf(keel, PLAN, C(0));
      keel.fault({ on: (r) => r.m === 'PATCH', then: 'drop' });
      await dragPin(page, { x: ada.x, y: ada.y }, { x: 500, y: 1500 });
      await idle(page);
      const drawnAda = (await pinsDrawn(page)).find((p) => p.id === `pin:${ada.id}`);
      check(L('a lost patch that did not land: "The save was not confirmed..." and the Pin drawn as found'), (await board(page)).status === NOT_CONFIRMED && drawnAda?.x === ada.x && keel.log.filter((r) => r.m === 'PATCH').length === 1, JSON.stringify({ s: (await board(page)).status, drawnAda }));
      // A lost move that landed, then undo of it and of the place below it.
      keel.fault({ on: (r) => r.m === 'PATCH', then: 'lose' });
      await dragPin(page, { x: ada.x, y: ada.y }, { x: 600, y: 1500 });
      await idle(page);
      check(L('a lost move that landed counts as landed (nothing said)'), !(await board(page)).status && near(keelPinOf(keel, PLAN, C(0)), 600, 1500), JSON.stringify({ status: (await board(page)).status, at: keelPinOf(keel, PLAN, C(0)), from: ada, patches: keel.log.filter((r) => r.m === 'PATCH').length }));
      await page.click('.board-bar .undo');
      await idle(page);
      await page.click('.board-bar .undo');
      await idle(page);
      check(L('then undo of the move and of the place below it: no false refusal, the Pin out of the world'), !(await board(page)).status && keelPinOf(keel, PLAN, C(0)) === null, (await board(page)).status);
      // A lost create answered 404, then idempotency_in_flight, then landed.
      keel.fault({ on: (r) => r.m === 'POST', then: 'drop' });
      let n = 0;
      keel.fault({ on: (r) => r.m === 'POST' && ++n === 1, then: { status: 409, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-expose-headers': 'Retry-After', 'retry-after': '1' }, body: JSON.stringify({ error: { code: 'idempotency_in_flight', message: 'Running.' } }) } });
      const from = keel.log.length;
      await dragRow(page, 'Ben', 900, 1500);
      await idle(page, 20_000);
      const tries = keel.log.slice(from).filter((r) => r.m === 'POST');
      const reads = keel.log.slice(from).filter((r) => r.m === 'GET' && r.path.startsWith('/pin/') && r.path.length > 6);
      check(L('a lost create read 404 is sent again with the same id, key and bytes; idempotency_in_flight waits and reads again; it lands once'), tries.length === 3 && new Set(tries.map((r) => r.body)).size === 1 && new Set(tries.map((r) => r.idem)).size === 1 && reads.length >= 2 && keelPins(keel, PLAN).filter((r) => r.element_id === C(1)).length === 1, JSON.stringify({ tries: tries.length, reads: reads.length }));
      await ctx.close();
    });

    // held. An owner key with its PIN left empty, on a world with a PIN: the first write is held hollow
    // with the queue behind it, the PIN asked, checked once by /me, and the same act sent again.
    await part('held', async () => {
      const { ctx, page, keel, snap } = await session();
      await openKey(page, KEYS.OWN, '');
      await openMap(page, PLAN);
      await until(page, () => document.querySelectorAll('.board-row').length > 0);
      await dragRow(page, 'Ada', 300, 1500);
      await dragRow(page, 'Ben', 600, 1500);
      const asked = await until(page, () => window.__mapper.board?.ask !== null && window.__mapper.board?.ask !== undefined);
      const st = await board(page);
      check(L('the first write meets the world’s PIN: held hollow with the one behind it, the PIN asked'), asked && st.ask === PIN_ASK && st.saving.length === 2 && keel.log.filter((r) => r.m === 'POST').length === 1 && keel.counted === 0, JSON.stringify(st));
      await snap('held');
      await page.fill('#board-pin', '1111');
      await page.click('.pin-save');
      await until(page, (t) => window.__mapper.board?.askError === t, PIN_WRONG);
      check(L('a wrong PIN: "That PIN is not right. Type it again.", asked again, counted once, never by a write'), (await board(page)).askError === PIN_WRONG && keel.counted === 1 && keel.log.filter((r) => r.m === 'POST').length === 1);
      await page.fill('#board-pin', WORLD_PIN);
      await page.click('.pin-save');
      await idle(page);
      const posts = keel.log.filter((r) => r.m === 'POST');
      check(L('the right PIN: the same act sent again with the same body, then the one behind it'), posts.length === 3 && posts[0].body === posts[1].body && posts[1].pin === WORLD_PIN && keelPinOf(keel, PLAN, C(0)) && keelPinOf(keel, PLAN, C(1)) && (await board(page)).saving.length === 0, JSON.stringify(posts.map((r) => r.pin)));
      check(L('the PIN is checked once by /me, not once per act'), keel.log.filter((r) => r.path === '/me/' && r.pin === WORLD_PIN).length === 1);
      await ctx.close();
      {
        // A world with no PIN: an empty PIN field never asks.
        const s2 = await session();
        await s2.page.goto(`${base}/`);
        await s2.page.fill('#world-key', KEYS.OWN_N);
        await s2.page.click('.key-form .open-key');
        await s2.page.waitForSelector('#world-pin', { state: 'visible', timeout: 10_000 });
        await s2.page.click('.key-form .open-pin');
        await s2.page.waitForSelector('.world-page .map-row');
        await openMap(s2.page, PLAN_N);
        await until(s2.page, () => document.querySelectorAll('.board-row').length > 0);
        await dragRow(s2.page, 'Kai', 500, 500);
        await idle(s2.page);
        check(L('a world with no PIN: the owner’s empty PIN never asks, and the Pin lands'), (await board(s2.page)).ask === null && s2.keel.rows(BN, 'pin').length === 1);
        await s2.ctx.close();
      }
    });

    // return. The element page visited and the board returned to: no false 412 (an older read never
    // moves a Pin back); a taken-out Pin stays out after its element's page is read again.
    await part('return', async () => {
      const { ctx, page, keel } = await session();
      await openKey(page, KEYS.OWN, WORLD_PIN);
      // Gus's element page first: it keeps Gus's Pins as it read them.
      await page.evaluate(([w, el]) => window.history.pushState(null, '', `/?world=${w}&type=character&element=${el}`), [BW, GUS]);
      await page.evaluate(() => window.dispatchEvent(new PopStateEvent('popstate')));
      await until(page, () => window.__mapper?.scene?.complete === true, null, 15_000);
      await page.goBack();
      await page.waitForSelector('.world-page .map-row');
      await openMap(page, PLAN);
      await dragPin(page, { x: 1000, y: 1000 }, { x: 1200, y: 800 });
      await idle(page);
      // Back to Gus's page (its kept read is older than the move), then the board again, then a second move.
      await page.evaluate(([w, el]) => { window.history.pushState(null, '', `/?world=${w}&type=character&element=${el}`); window.dispatchEvent(new PopStateEvent('popstate')); }, [BW, GUS]);
      await until(page, () => window.__mapper?.scene?.complete === true, null, 15_000);
      await page.goBack();
      await until(page, () => window.__mapper?.scene?.complete === true && window.__mapper?.board?.on === true, null, 15_000);
      const drawnGus = (await pinsDrawn(page))[0];
      await dragPin(page, { x: drawnGus.x, y: drawnGus.y }, { x: 1300, y: 700 });
      await idle(page);
      const gus = keelPinOf(keel, PLAN, GUS);
      check(L('the element page visited and the board returned to: drawn where it was moved, and the next move lands (no false 412)'), near(drawnGus, 1200, 800) && near(gus, 1300, 700) && !(await board(page)).status, JSON.stringify({ drawnGus, gus, s: (await board(page)).status }));
      // A taken-out Pin stays out after its element's page is read again.
      await pressAt(page, 1300, 700);
      await page.click('.card .take-off');
      await page.click('.card .take-off-yes');
      await idle(page);
      await page.evaluate(([w, el]) => { window.history.pushState(null, '', `/?world=${w}&type=character&element=${el}`); window.dispatchEvent(new PopStateEvent('popstate')); }, [BW, GUS]);
      await page.waitForSelector('.intro', { timeout: 10_000 });
      await sleep(500);
      await page.goBack();
      await until(page, () => window.__mapper?.scene?.complete === true && window.__mapper?.board?.on === true, null, 15_000);
      check(L('a taken-out Pin is not brought back by its element’s page read again'), (await pinsDrawn(page)).length === 0 && (await text(page, '.board-empty')) === EMPTY, JSON.stringify(await pinsDrawn(page)));
      await ctx.close();
    });

    // far. A Pin outside the frame on a Map made elsewhere, moved by a small drag: no jump to the edge.
    await part('far', async () => {
      const { ctx, page, keel } = await session();
      await openKey(page, KEYS.OWN, WORLD_PIN);
      await openMap(page, FAR);
      const frame = await page.evaluate(() => window.__mapper.scene.frame);
      check(L('a plan with no size is framed by the larger of 2000 and its points'), frame.w === 3500 && frame.h === 2000 && frame.from === 'plan', JSON.stringify(frame));
      // How the picture was made is said under the List, in About this map.
      await page.click('.bar button[aria-controls="panel"]');
      const about = (await page.locator('.maplist .about').count()) ? await page.locator('.maplist .about').innerText() : '';
      await page.click('.bar button[aria-controls="panel"]');
      check(L('and says so under the List, both sides'), about.includes(PLAN_LINE), about.slice(0, 300));
      await dragPin(page, { x: -40, y: 500 }, { x: -20, y: 520 });
      await idle(page);
      const jo = keelPinOf(keel, FAR, JO);
      check(L('a Pin left of the frame moved by a small drag moves by the drag, never to the edge'), jo && jo.x < 0 && jo.x > -40 && Math.abs(jo.y - 520) <= 6, JSON.stringify(jo));
      await ctx.close();
    });

    // inflight. Back pressed with a write in flight: the answer lands on the board when it is opened again.
    await part('inflight', async () => {
      const { ctx, page, keel } = await session();
      await openKey(page, KEYS.OWN, WORLD_PIN);
      await openMap(page, PLAN);
      keel.fault({ on: (r) => r.m === 'PATCH', then: null, delayMs: 2000 });
      await dragPin(page, { x: 1000, y: 1000 }, { x: 700, y: 400 });
      await sleep(150);
      const during = await board(page);
      await page.goBack();
      await page.waitForSelector('.world-page .map-row');
      await sleep(2500);
      await openMap(page, PLAN);
      const g = (await pinsDrawn(page))[0];
      const gus = keelPinOf(keel, PLAN, GUS);
      check(L('Back with a write in flight: the write is not stopped, and the board opened again draws it landed, solid'), during.saving.length === 1 && near(gus, 700, 400) && g.x === gus.x && g.y === gus.y && (await board(page)).saving.length === 0 && !(await board(page)).status, JSON.stringify({ during: during.saving, gus: [gus.x, gus.y], g }));
      // A refusal that lands while the board is away is said when it opens again.
      await until(page, () => document.querySelectorAll('.board-row').length > 0);
      await dragRow(page, 'Ada', 400, 1400);
      await idle(page);
      const ada = keelPinOf(keel, PLAN, C(0));
      keel.fault({ on: (r) => r.m === 'PATCH', then: (req) => { keel.patchDirect(BW, 'pin', ada.id, { x: 1500, y: 200 }); void req; return null; }, delayMs: 1500 });
      await dragPin(page, { x: ada.x, y: ada.y }, { x: 600, y: 1400 });
      await sleep(150);
      await page.goBack();
      await page.waitForSelector('.world-page .map-row');
      await sleep(2000);
      await openMap(page, PLAN);
      check(L('a refusal that landed while the board was away is said when it opens again'), (await text(page, '.board-status')) === elsewhere('Ada'), await text(page, '.board-status'));
      await ctx.close();
    });

    // settle. A gateway's 504 after keel wrote, and a create whose answer and read are both lost.
    await part('settle', async () => {
      const { ctx, page, keel } = await session();
      await openKey(page, KEYS.OWN, WORLD_PIN);
      await openMap(page, PLAN);
      await until(page, () => document.querySelectorAll('.board-row').length > 0);
      keel.fault({ on: (r) => r.m === 'POST', then: 'gateway' });
      await dragRow(page, 'Ada', 400, 1400);
      await idle(page);
      check(L('a 504 from the gateway after keel wrote: settled by a read, one Pin, nothing said'), keelPins(keel, PLAN).filter((r) => r.element_id === C(0)).length === 1 && !(await board(page)).status && (await board(page)).saving.length === 0, (await board(page)).status);
      keel.fault({ on: (r) => r.m === 'POST', then: 'lose' });
      keel.fault({ on: (r) => r.m === 'GET' && /^\/pin\/[^/]+\/$/.test(r.path), then: 'drop' });
      await dragRow(page, 'Ben', 700, 1400);
      await until(page, () => !!window.__mapper.board?.status);
      const st = await board(page);
      const retry = page.locator('.board-status .board-retry');
      check(L('a create whose answer and read are both lost stays drawn as saving, with Try again'), st.saving.length === 1 && (await retry.isVisible()) && st.status.startsWith('The save of Ben was not confirmed'), st.status);
      await retry.click();
      await idle(page);
      check(L('Try again reads it: landed, solid, one Pin, never sent twice'), keelPins(keel, PLAN).filter((r) => r.element_id === C(1)).length === 1 && keel.log.filter((r) => r.m === 'POST' && r.body?.includes(C(1))).length === 1 && (await board(page)).saving.length === 0);
      await ctx.close();
    });

    // newmap-pin. New map on a world with a PIN, the owner's key pasted without it: the PIN is asked in the form.
    await part('newmap-pin', async () => {
      const { ctx, page, keel } = await session();
      await openKey(page, KEYS.OWN, '');
      await page.click('.new-map-open');
      await page.fill('#new-map-name', 'Quay');
      await page.click('.make-map');
      const asked = await page.waitForSelector('.new-map-form .pin-ask:not([hidden]) #new-map-pin', { timeout: 10_000 }).then(() => true, () => false);
      check(L('New map held for the world’s PIN asks for it in the form'), asked && (await text(page, '.new-map-form .pin-ask label')) === PIN_ASK, await text(page, '.new-map-form .pin-ask label'));
      await page.fill('#new-map-pin', WORLD_PIN);
      await page.click('.new-map-form .pin-save');
      const opened = await until(page, () => document.querySelector('.map-name')?.textContent === 'Quay', null, 15_000);
      check(L('the PIN typed there makes the map and opens it'), opened && keel.rows(BW, 'map').filter((m) => m.name === 'Quay').length === 1);
      await ctx.close();
    });

    // leave. Back to another world with a write held for its PIN: asked first, in the page's own
    // dialog. Stay goes back to the entry drawn without writing over one; Leave drops what waits.
    await part('leave', async () => {
      const { ctx, page, keel } = await session();
      // History: another world's entry first (its page asks for a key), then this world by its key.
      await page.goto(`${base}/?world=${bid(9)}`); // no world OnlyWorlds shows the public: its page asks for a key
      await page.waitForSelector('#world-key', { timeout: 10_000 });
      await page.fill('#world-key', KEYS.OWN);
      await page.click('.key-form .open-key');
      await page.waitForSelector('#world-pin', { state: 'visible', timeout: 10_000 });
      await page.click('.key-form .open-pin');
      await page.click('.key-form .error button', { timeout: 10_000 });
      await page.waitForSelector('.world-page .map-row', { timeout: 10_000 });
      await openMap(page, PLAN);
      await until(page, () => document.querySelectorAll('.board-row').length > 0);
      await dragRow(page, 'Ada', 400, 1400);
      await until(page, () => !!window.__mapper.board?.ask);
      const depth = await page.evaluate(() => history.length);
      await page.goBack(); // the world's page: the same world, nothing asked
      await page.waitForSelector('.world-page .map-row', { timeout: 10_000 });
      const noDialog = (await page.locator('dialog.leave-dialog[open]').count()) === 0;
      await page.goBack(); // the other world: asked
      const dialog = await page.waitForSelector('dialog.leave-dialog[open]', { timeout: 5000 }).then(() => true, () => false);
      check(L('Back to the same world asks nothing; Back to another world with a write held asks, saying what is true, Stay and Leave'), noDialog && dialog && (await text(page, 'dialog.leave-dialog #leave-words')) === LEAVE_HELD && (await text(page, '.leave-stay')) === 'Stay' && (await text(page, '.leave-go')) === 'Leave', await text(page, 'dialog.leave-dialog #leave-words'));
      check(L('Stay is focused first'), await page.evaluate(() => document.activeElement?.classList.contains('leave-stay')));
      await page.click('.leave-stay');
      await until(page, (w) => new URL(location.href).searchParams.get('world') === w && !new URL(location.href).searchParams.get('map'), BW, 5000);
      await sleep(300);
      const after = await page.evaluate(() => ({ q: location.search, len: history.length, ask: window.__mapper.board?.ask ?? null }));
      check(L('Stay puts the page back where it was, by history itself: no entry written over or added'), after.q.includes(BW) && !after.q.includes('map=') && after.len === depth, JSON.stringify(after));
      await page.goForward();
      await until(page, (m) => location.search.includes(m), PLAN, 5000);
      const fwd = await page.evaluate(() => location.search);
      check(L('Forward still reaches the board: the entry kept'), fwd.includes(PLAN), fwd);
      await until(page, () => !!window.__mapper.board?.ask);
      check(L('the held write still waits for its PIN on the board'), (await board(page))?.ask === PIN_ASK);
      await page.goBack();
      await page.waitForSelector('.world-page .map-row', { timeout: 10_000 });
      await page.goBack();
      await page.waitForSelector('dialog.leave-dialog[open]', { timeout: 5000 });
      await page.click('.leave-go');
      await page.waitForSelector('#world-key', { timeout: 10_000 });
      await sleep(300);
      check(L('Leave goes, and the write held for the PIN is dropped, nothing sent'), keelPinOf(keel, PLAN, C(0)) === null && keel.log.filter((r) => r.m === 'POST').length === 1);
      await ctx.close();
    });

    /** History: another world's entry (its page asks for a key), then this world by its key, then the plan's board. */
    async function twoWorlds(page, pin) {
      await page.goto(`${base}/?world=${bid(9)}`);
      await page.waitForSelector('#world-key', { timeout: 10_000 });
      await page.fill('#world-key', KEYS.OWN);
      await page.click('.key-form .open-key');
      await page.waitForSelector('#world-pin', { state: 'visible', timeout: 10_000 });
      if (pin) await page.fill('#world-pin', pin);
      await page.click('.key-form .open-pin');
      await page.click('.key-form .error button', { timeout: 10_000 });
      await page.waitForSelector('.world-page .map-row', { timeout: 10_000 });
      await openMap(page, PLAN);
      await until(page, () => document.querySelectorAll('.board-row').length > 0);
    }
    /** A mark in the page that any route clears: still there, the page was not drawn again. */
    const mark = (page) => page.evaluate(() => document.querySelector('main.page').append(Object.assign(document.createElement('i'), { id: 'walk-mark' })));
    const marked = (page) => page.evaluate(() => !!document.getElementById('walk-mark'));
    /** An owner with no PIN given drags Ada, her create slowed on the wire, and goes Back to the world's page. */
    async function heldLater(page, keel) {
      await openKey(page, KEYS.OWN, '');
      await openMap(page, PLAN);
      await until(page, () => document.querySelectorAll('.board-row').length > 0);
      keel.fault({ on: (r) => r.m === 'POST' && r.path === '/pin/', then: null, delayMs: 2500 });
      await dragRow(page, 'Ada', 400, 1400);
      await sleep(150);
      await page.goBack();
      await page.waitForSelector('.world-page .map-row', { timeout: 10_000 });
    }

    // newmap-later. New map pressed while a Pin's create is on the wire; that create then meets the
    // PIN: the form, busy, hears it and asks in place; answered there, the Pin goes, then the Map.
    await part('newmap-later', async () => {
      const { ctx, page, keel, errors } = await session();
      await heldLater(page, keel);
      await page.click('.new-map-open');
      await page.fill('#new-map-name', 'Quay');
      await page.click('.make-map');
      // Nothing is held yet at the press: the form says it is making the map, with no ask.
      const atSubmit = { line: await text(page, '.new-map-form > p.new-map-line'), ask: await page.locator('.new-map-form .pin-ask:not([hidden])').count() };
      const asked = await page.waitForSelector('.new-map-form .pin-ask:not([hidden]) #new-map-pin', { timeout: 8000 }).then(() => true, () => false);
      const label = await text(page, '.new-map-form .pin-ask label');
      const line = await text(page, '.new-map-form > p.new-map-line');
      check(L('New map behind a create that meets the PIN only after the press: the form asks for it in place'), atSubmit.line === 'Making the map.' && atSubmit.ask === 0 && asked && label === PIN_ASK && line === MAP_BEHIND, JSON.stringify({ atSubmit, asked, label, line }));
      await page.fill('#new-map-pin', WORLD_PIN);
      await page.click('.new-map-form .pin-save');
      const opened = await until(page, () => document.querySelector('.map-name')?.textContent === 'Quay', null, 15_000);
      const posts = keel.log.filter((r) => r.m === 'POST').map((r) => `${r.path}${r.pin ? ' with the PIN' : ''}`);
      check(L('answered there: the held Pin goes, then the Map, one of each'), opened && keelPins(keel, PLAN).filter((r) => r.element_id === C(0)).length === 1 && keel.rows(BW, 'map').filter((m) => m.name === 'Quay').length === 1 && posts.slice(-2).join() === '/pin/ with the PIN,/map/ with the PIN', JSON.stringify(posts));
      check(L('no read carried the PIN (the /me check aside)'), !keel.log.some((r) => r.m === 'GET' && r.pin && !r.path.startsWith('/me')));
      check(L('newmap-later: no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
      await ctx.close();
    });

    // newmap-again. The same, the form opened, cancelled and opened again: one form, one ask; a wrong
    // PIN is said in place and never sent on a write.
    await part('newmap-again', async () => {
      const { ctx, page, keel, errors } = await session();
      await heldLater(page, keel);
      await page.click('.new-map-open');
      await page.click('.cancel-map');
      await page.click('.new-map-open');
      await page.fill('#new-map-name', 'Quay');
      await page.click('.make-map');
      await page.waitForSelector('.new-map-form .pin-ask:not([hidden]) #new-map-pin', { timeout: 8000 });
      const forms = await page.locator('.new-map-form').count();
      const asks = await page.locator('.pin-ask:not([hidden])').count();
      await page.fill('#new-map-pin', '0000');
      await page.click('.new-map-form .pin-save');
      const wrong = await until(page, (t) => document.querySelector('.new-map-form .pin-ask .error')?.textContent === t, PIN_WRONG, 8000);
      await page.fill('#new-map-pin', WORLD_PIN);
      await page.click('.new-map-form .pin-save');
      const opened = await until(page, () => document.querySelector('.map-name')?.textContent === 'Quay', null, 15_000);
      check(L('opened twice, one form and one ask; a wrong PIN said there and never sent on a write; the right one makes the Map'), forms === 1 && asks === 1 && wrong && opened && !keel.log.some((r) => r.m !== 'GET' && r.pin === '0000') && keel.rows(BW, 'map').filter((m) => m.name === 'Quay').length === 1, JSON.stringify({ forms, asks, wrong, opened }));
      check(L('newmap-again: no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
      await ctx.close();
    });

    /** A write held for the PIN on the board, then the home by its link: the home drawn, the board unconfirmed. */
    async function homeWithHeld(page) {
      await openKey(page, KEYS.OWN, '');
      await openMap(page, PLAN);
      await until(page, () => document.querySelectorAll('.board-row').length > 0);
      await dragRow(page, 'Ada', 400, 1400);
      await until(page, () => !!window.__mapper.board?.ask);
      await page.goBack();
      await page.waitForSelector('.world-page .map-row', { timeout: 10_000 });
      await page.click('.crumb a:has-text("All worlds")');
      await page.waitForSelector('#world-key', { timeout: 10_000 });
    }

    // leave-press. A press's dialog (another world's card), Back while it is open, Stay: history goes
    // back to the entry drawn, so the address and the page agree again, no entry added.
    await part('leave-press', async () => {
      const { ctx, page, errors } = await session();
      await homeWithHeld(page);
      const len = await page.evaluate(() => history.length);
      await page.locator('.home-section.demos a').first().click();
      const dialog = await page.waitForSelector('dialog.leave-dialog[open]', { timeout: 5000 }).then(() => true, () => false);
      await page.goBack();
      await sleep(300);
      const during = await page.evaluate(() => location.search);
      await page.click('.leave-stay');
      await until(page, () => location.search === '', null, 5000);
      await sleep(300);
      const after = await page.evaluate(() => ({ q: location.search, len: history.length, home: !!document.querySelector('.home-section.demos'), open: !!document.querySelector('dialog.leave-dialog[open]') }));
      check(L('a press’s dialog, Back during it, Stay: the address is the home again, as the page is, no entry added'), dialog && during.includes(BW) && after.q === '' && after.home && !after.open && after.len === len, JSON.stringify({ during, after, len }));
      await page.goBack();
      const world = await page.waitForSelector('.world-page .map-row', { timeout: 10_000 }).then(() => true, () => false);
      check(L('and Back then reaches the world’s page and draws it'), world && (await page.evaluate(() => location.search)).includes(BW));
      check(L('leave-press: no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
      await ctx.close();
    });

    // leave-key. The key form's dialog on the home (another world's key), Back while it is open, Stay.
    await part('leave-key', async () => {
      const { ctx, page, errors } = await session();
      await homeWithHeld(page);
      const len = await page.evaluate(() => history.length);
      await page.fill('#world-key', KEYS.OWN_N);
      await page.click('.key-form .open-key');
      const got = await Promise.race([
        page.waitForSelector('dialog.leave-dialog[open]', { timeout: 8000 }).then(() => 'dialog'),
        page.waitForSelector('#world-pin', { state: 'visible', timeout: 8000 }).then(() => 'pin'),
      ]).catch(() => 'none');
      if (got === 'pin') await page.click('.key-form .open-pin');
      const dialog = got === 'dialog' || (await page.waitForSelector('dialog.leave-dialog[open]', { timeout: 5000 }).then(() => true, () => false));
      await page.goBack();
      await sleep(300);
      const during = await page.evaluate(() => location.search);
      await page.click('.leave-stay');
      await until(page, () => location.search === '', null, 5000);
      await sleep(300);
      const after = await page.evaluate(() => ({ q: location.search, len: history.length, home: !!document.querySelector('#world-key') }));
      check(L('the key form’s dialog, Back during it, Stay: the address is the home again, no entry added'), dialog && during.includes(BW) && after.q === '' && after.home && after.len === len, JSON.stringify({ got, during, after, len }));
      check(L('leave-key: no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
      await ctx.close();
    });

    // stay-nomove. Stay whose move history cannot make: nothing is left waiting for it; the next real
    // move is routed, at any time after.
    await part('stay-nomove', async () => {
      const { ctx, page, errors } = await session();
      await twoWorlds(page, '');
      await dragRow(page, 'Ada', 400, 1400);
      await until(page, () => !!window.__mapper.board?.ask);
      await page.goBack();
      await page.waitForSelector('.world-page .map-row', { timeout: 10_000 });
      await page.goBack();
      await page.waitForSelector('dialog.leave-dialog[open]', { timeout: 5000 });
      await page.evaluate(() => {
        window.__walkGo = history.go.bind(history);
        history.go = () => {};
      });
      await page.click('.leave-stay');
      await page.evaluate(() => (history.go = window.__walkGo));
      await sleep(150);
      // Forward to the entry drawn: the page is already there.
      await page.goForward();
      await until(page, (w) => location.search.includes(w), BW, 5000);
      await sleep(300);
      const fwd = await page.evaluate(() => ({ q: location.search, world: !!document.querySelector('.world-page') }));
      // Back again, at once: a real move to another world, so it is asked again, never swallowed.
      await page.goBack();
      const asked = await page.waitForSelector('dialog.leave-dialog[open]', { timeout: 5000 }).then(() => true, () => false);
      check(L('a Stay whose move never came leaves nothing waiting: Forward to the page drawn agrees, Back at once is asked again'), fwd.q.includes(BW) && fwd.world && asked, JSON.stringify({ fwd, asked }));
      await page.click('.leave-stay');
      check(L('stay-nomove: no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
      await ctx.close();
    });

    // stay-slow. Stay on the board page whose own move comes late (an engine slow to answer): it is
    // still Stay's, so the board page is not drawn again and its Undo is kept.
    await part('stay-slow', async () => {
      const { ctx, page, keel, errors } = await session();
      await twoWorlds(page, WORLD_PIN);
      await dragRow(page, 'Ada', 400, 1400);
      await until(page, () => !!window.__mapper.board?.undo && !window.__mapper.board?.queued, null, 10_000);
      keel.fault({ on: (r) => r.m === 'POST' && r.path === '/pin/', then: null, delayMs: 9000 });
      await dragRow(page, 'Ben', 600, 1400);
      await until(page, () => window.__mapper.board?.queued === true);
      await page.evaluate(() => history.go(-2));
      await page.waitForSelector('dialog.leave-dialog[open]', { timeout: 5000 });
      await page.evaluate(() => {
        const go = history.go.bind(history);
        history.go = (d) => setTimeout(() => go(d), 1500);
      });
      await mark(page);
      await page.click('.leave-stay');
      await sleep(2600);
      const s = await page.evaluate(() => ({ q: location.search, undo: window.__mapper.board?.undo ?? null }));
      const kept = await marked(page);
      check(L('Stay’s own move 1.5 s late: the board page is not drawn again, its Undo kept'), kept && s.undo === 'Undo placing Ada' && s.q.includes(PLAN), JSON.stringify({ kept, ...s }));
      check(L('stay-slow: no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
      await ctx.close();
    });

    // newmap-lost. A New map whose answer and read are both lost: kept on the world, said again after
    // a route, Cancel reads the Maps again; the Map that landed shows, and no second one is made.
    await part('newmap-lost', async () => {
      const { ctx, page, keel } = await session();
      await openKey(page, KEYS.OWN, WORLD_PIN);
      keel.fault({ on: (r) => r.m === 'POST' && r.path === '/map/', then: 'lose' });
      keel.fault({ on: (r) => r.m === 'GET' && /^\/map\/[^/]+\/$/.test(r.path), then: 'drop' });
      await page.click('.new-map-open');
      await page.fill('#new-map-name', 'Pier');
      await page.click('.make-map');
      await until(page, () => document.querySelector('.new-map-line')?.textContent === 'The map was not confirmed. ' || /not confirm/.test(document.querySelector('.new-map-line')?.textContent ?? ''), null, 15_000);
      const first = await text(page, '.new-map-form > p.new-map-line');
      check(L('a New map lost twice says so, with Try again in place of Make the map'), !!first && /not confirm/.test(first) && (await text(page, '.make-map')) === 'Try again', first);
      await openMap(page, PLAN);
      await page.goBack();
      await page.waitForSelector('.world-page .map-row', { timeout: 10_000 });
      const again = await text(page, '.new-map-form > p.new-map-line');
      check(L('built again by a route, the form says "The map was not confirmed." with its name kept'), again === 'The map was not confirmed.' && (await page.inputValue('#new-map-name')) === 'Pier' && (await text(page, '.make-map')) === 'Try again', again);
      const reads = keel.log.filter((r) => r.m === 'GET' && r.path === '/map/').length;
      await page.click('.cancel-map');
      await until(page, (n) => [...document.querySelectorAll('.map-row .row-name')].some((e) => e.textContent === n), 'Pier', 10_000);
      check(L('Cancel drops it and reads the Maps again: the Map that landed shows, one of it'), keel.log.filter((r) => r.m === 'GET' && r.path === '/map/').length > reads && keel.rows(BW, 'map').filter((m) => m.name === 'Pier').length === 1 && (await page.locator('.new-map-form').count()) === 0);
      await ctx.close();
    });
    // kinds. A picture map gives a writer the same board (walk/picture-a.mjs walks it).
    await part('kinds', async () => {
      const { ctx, page } = await session();
      await openKey(page, KEYS.OWN, WORLD_PIN);
      await openMap(page, PIC);
      check(L('a picture map opens as a board for a writer'), (await page.locator('.board-toggle').count()) === 1 && (await board(page))?.on === true);
      await ctx.close();
    });

    // keys. The keyboard: rows by Tab and arrows, Enter places at the middle, Delete takes out, Ctrl+Z undoes.
    await part('keyboard', async () => {
      const { ctx, page, keel } = await session();
      await openKey(page, KEYS.OWN, WORLD_PIN);
      await openMap(page, PLAN);
      await until(page, () => document.querySelectorAll('.board-row').length > 0);
      await page.locator('.board-row').first().focus();
      await page.keyboard.press('ArrowDown');
      const focused = await page.evaluate(() => document.activeElement?.querySelector('.row-name')?.textContent ?? null);
      check(L('the arrows move along the rows'), focused === 'Ben', focused);
      await page.keyboard.press('Enter');
      await idle(page);
      const ben = keelPinOf(keel, PLAN, C(1));
      check(L('Enter places it at the middle of the map'), !!ben && ben.x > 300 && ben.x < 1700, JSON.stringify(ben));
      await page.keyboard.press('Enter'); // Ben is on this map now: Enter selects his Pin
      await sleep(200);
      check(L('Enter on a row "On this map" selects its Pin'), (await page.evaluate(() => window.__mapper.selection)).includes(`pin:${ben?.id}`));
      await page.locator('canvas.surface-flat').focus();
      await page.keyboard.press('Delete');
      await sleep(200);
      const delAsk = await page.evaluate(() => ({ q: document.querySelector('.card .take-off-q')?.textContent ?? null, focus: document.activeElement?.classList.contains('take-off-yes') ?? false }));
      check(L('Delete asks as the card’s press does, its focus on Take off, nothing sent'), delAsk.q === 'Take Ben off this map?' && delAsk.focus && keelPinOf(keel, PLAN, C(1)) !== null, JSON.stringify(delAsk));
      // Cancel gives the keyboard back to the map the Delete came from.
      await page.locator('.card .take-off-no').focus();
      await page.keyboard.press('Enter');
      await sleep(150);
      const back = await page.evaluate(() => ({ ask: !!document.querySelector('.card .take-off-yes'), map: document.activeElement?.matches('canvas.surface') ?? false }));
      check(L('Cancel after Delete gives the keyboard back to the map, nothing sent'), !back.ask && back.map && keelPinOf(keel, PLAN, C(1)) !== null, JSON.stringify(back));
      // A held Enter: its first press asks, its repeat on Take off presses nothing.
      await page.locator('.card .take-off').focus();
      await page.keyboard.down('Enter');
      await sleep(100);
      await page.keyboard.down('Enter');
      await page.keyboard.down('Enter');
      await page.keyboard.up('Enter');
      await sleep(300);
      const held = await page.evaluate(() => ({ ask: !!document.querySelector('.card .take-off-yes'), focus: document.activeElement?.classList.contains('take-off-yes') ?? false }));
      check(L('a held Enter asks once, and its repeat never confirms Take off'), held.ask && held.focus && keelPinOf(keel, PLAN, C(1)) !== null && keel.log.filter((r) => r.m === 'DELETE').length === 0, JSON.stringify(held));
      await page.keyboard.press('Enter');
      await idle(page);
      check(L('Delete, then Enter on Take off, takes the selected Pin out'), keelPinOf(keel, PLAN, C(1)) === null);
      await page.locator('.board-row', { hasText: 'Cy' }).first().focus();
      await page.keyboard.press('Enter');
      await idle(page);
      await page.fill('#board-filter', 'z');
      await page.keyboard.press('Control+z');
      await sleep(300);
      check(L('Ctrl+Z in a text field is the field’s own'), keelPinOf(keel, PLAN, C(2)) !== null);
      await page.locator('canvas.surface-flat').focus();
      await page.keyboard.press('Control+z');
      await idle(page);
      check(L('Ctrl+Z on the map undoes the place'), keelPinOf(keel, PLAN, C(2)) === null);
      await ctx.close();
    });

    // notes1. A reader's first notes on the board: the PIN step in view with its error, one name for
    // the PIN, its press's edge; New map's PIN asked with one press and one Cancel; a plan's row ringed;
    // a writer's empty Maps; the type picker's order; the hidden line only when one is drawn, in About;
    // Undo saying where a move goes back to; the take off's cost.
    await part('notes1', async () => {
      const { ctx, page, keel } = await session();
      await page.setViewportSize({ width: 1600, height: 900 });
      await page.goto(`${base}/`);
      // A key form far down the page, as on the live home.
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.fill('#world-key', KEYS.OWN);
      await page.click('.key-form .open-key');
      await page.waitForSelector('#world-pin', { state: 'visible', timeout: 10_000 });
      await sleep(200);
      const inView = (sel) => page.evaluate((q) => [...document.querySelectorAll(q)].filter((e) => !e.hidden && e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return { q, top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight, in: r.top >= 0 && r.bottom <= innerHeight }; }), sel);
      const step = await inView('#world-pin, .key-form .open-pin, .key-form .pin-hint');
      const words = await page.evaluate(() => `${document.querySelector('#world-pin-label')?.textContent ?? ''} ${document.querySelector('.key-form .pin-hint')?.textContent ?? ''}`);
      check(L('notes1: the PIN step opens in view: its field, its press and its hint inside the window'), step.length === 3 && step.every((x) => x.in), JSON.stringify(step));
      check(L('notes1: an owner’s key names the PIN "The OnlyWorlds PIN of the world’s owner, if one is set", and the form says "if" once'), words.startsWith(PIN_OWNER) && (words.match(/\bif\b/g) ?? []).length === 1, words);
      await page.mouse.move(2, 2);
      const edges = await page.evaluate(() => Object.fromEntries(['.key-form .open-pin', '.key-form .open-key'].map((q) => [q, getComputedStyle(document.querySelector(q)).borderTopColor])));
      check(L('notes1: "Open the world" at rest takes the Standard edge "Open with this key" has'), edges['.key-form .open-pin'] === edges['.key-form .open-key'], JSON.stringify(edges));
      await page.fill('#world-pin', '1111');
      await page.click('.key-form .open-pin');
      await until(page, (t) => document.querySelector('.key-form .error')?.textContent === t, PIN_WRONG);
      await sleep(200);
      const err = await inView('.key-form .error');
      check(L('notes1: a wrong PIN’s line stands inside the window, saying to type it again'), err.length === 1 && err[0].in && (await text(page, '.key-form .error')) === PIN_WRONG, JSON.stringify(err));
      await page.fill('#world-pin', WORLD_PIN);
      await page.click('.key-form .open-pin');
      await page.waitForSelector('.world-page .map-row', { timeout: 10_000 });
      // A plan's row: the home's ring, never an empty tile; a picture's row keeps its small copy.
      const rings = await page.evaluate(() => [...document.querySelectorAll('.maps-part .map-row')].map((b) => ({ name: b.querySelector('.row-name')?.textContent, ring: b.querySelector('.row-thumb .wring')?.textContent ?? null, img: !!b.querySelector('.row-thumb img') })));
      check(L('notes1: a plan’s row on the world page shows the home’s ring with its letter, a picture’s its small copy'), rings.some((r) => r.name === 'Harbour plan' && r.ring === 'H') && rings.some((r) => r.name === 'Harbour chart' && r.img && r.ring === null), JSON.stringify(rings));
      await openMap(page, PLAN);
      const order = await page.evaluate(() => [...document.querySelectorAll('#board-type option')].map((o) => o.textContent));
      const firstZero = order.findIndex((t) => /\(0\)$/.test(t));
      check(L('notes1: the type picker lists the types with elements first, then the zeros'), firstZero > 0 && order.slice(firstZero).every((t) => /\(0\)$/.test(t)) && order.slice(0, firstZero).every((t) => !/\(0\)$/.test(t)), JSON.stringify(order));
      const hiddenLine = 'Elements marked hidden are drawn as pins without links, as the OnlyWorlds graph rules have it.';
      // About stands under the List: opened to read it, shut again.
      const said = async () => {
        const over = await page.evaluate(() => document.querySelector('.mapview .top')?.innerText ?? '');
        await page.click('.tools button:text-is("List")');
        await sleep(200);
        const about = await page.evaluate(() => [...document.querySelectorAll('.maplist .about p')].map((p) => p.textContent));
        await page.click('.tools button:text-is("List")');
        return { over, about };
      };
      // The same plan read with a read key, which gets no board: About says the hidden line once when a
      // hidden element is drawn, and not otherwise (a board's own rule must never swallow a reader's line).
      const readerSaid = async () => {
        const rp = await ctx.newPage();
        try {
          await openKey(rp, KEYS.READ);
          await openMap(rp, PLAN);
          await sleep(300);
          const isBoard = (await board(rp))?.on === true;
          const over = await rp.evaluate(() => document.querySelector('.mapview .top')?.innerText ?? '');
          await rp.click('.tools button:text-is("List")');
          await sleep(200);
          const about = await rp.evaluate(() => [...document.querySelectorAll('.maplist .about p')].map((x) => x.textContent));
          return { isBoard, over, about };
        } finally {
          await rp.close();
        }
      };
      const readerBefore = await readerSaid();
      check(L('notes1: a reader’s plan with no hidden element drawn: no hidden line, over the map or under the List'), !readerBefore.isBoard && !readerBefore.over.includes('marked hidden') && !readerBefore.about.some((t) => t.includes('marked hidden')), JSON.stringify(readerBefore).slice(0, 400));
      const before = await said();
      check(L('notes1: no hidden element drawn: no word of hidden elements over the map or under the List'), !before.over.includes('marked hidden') && !before.about.some((t) => t.includes('marked hidden')), JSON.stringify(before).slice(0, 400));
      // Mill is marked hidden: placed on a board, whose graph is a keeper's (hidden ends and their links
      // drawn), the line would not be true, so it is said neither under the List nor over the map.
      await page.selectOption('#board-type', 'location');
      await until(page, () => [...document.querySelectorAll('.board-row')].some((b) => b.textContent.includes('Mill')));
      await page.locator('.board-row', { hasText: 'Mill' }).first().click();
      await page.locator('.board-row[aria-pressed="true"]').press('Enter');
      await idle(page);
      await sleep(300);
      const after = await said();
      check(L('notes1: a hidden element drawn on a board: its links are drawn, so no word of hidden elements, over the map or under the List'), !after.over.includes('marked hidden') && !after.about.includes(hiddenLine), JSON.stringify(after).slice(0, 400));
      const readerAfter = await readerSaid();
      check(L('notes1: a reader’s plan with a hidden element drawn: the line said once, under the List in About, not over the map'), !readerAfter.isBoard && !readerAfter.over.includes('marked hidden') && readerAfter.about.filter((t) => t === hiddenLine).length === 1, JSON.stringify(readerAfter).slice(0, 400));
      // Undo of a move says where it goes back to; the card's take off says its cost.
      const gus = keelPinOf(keel, PLAN, GUS);
      await dragPin(page, { x: gus.x, y: gus.y }, { x: gus.x + 200, y: gus.y + 120 });
      await idle(page);
      check(L('notes1: Undo of a move says where it goes back to'), (await text(page, '.board-bar .undo')) === `Undo moving Gus back to ${gus.x}, ${gus.y}`, await text(page, '.board-bar .undo'));
      const g2 = keelPinOf(keel, PLAN, GUS);
      await pressAt(page, g2.x, g2.y);
      await page.waitForSelector('.card .take-off');
      check(L('notes1: the card’s take off says the element stays, and no more that it cannot be undone'), (await text(page, '.card .take-off-row .hint')) === STAYS, await text(page, '.card .take-off-row .hint'));
      await ctx.close();
    });

    // notes1-newmap. New map asking the PIN (an owner's key with the PIN left empty): the form's own
    // row gives way, so one boxed press and one Cancel stand; a writer's empty world says what to do.
    await part('notes1-newmap', async () => {
      const { ctx, page } = await session();
      await openKey(page, KEYS.OWN, '');
      await page.click('.new-map-open');
      await page.fill('#new-map-name', 'Notes plan');
      await page.click('.make-map');
      const asked = await until(page, () => !!document.querySelector('.new-map-form .pin-ask:not([hidden])'));
      await page.mouse.move(2, 2);
      const presses = await page.evaluate(() => [...document.querySelectorAll('.new-map-form button')].filter((b) => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden').map((b) => ({ text: b.textContent, quiet: b.classList.contains('quiet') })));
      check(L('notes1: New map asking the PIN shows one boxed press and one Cancel'), asked && presses.length === 2 && presses.filter((p) => p.text === 'Cancel').length === 1 && presses.filter((p) => !p.quiet).length === 1 && presses.some((p) => p.text === 'Save with this PIN'), JSON.stringify(presses));
      const edges = await page.evaluate(() => ({ save: getComputedStyle(document.querySelector('.new-map-form .pin-save')).borderTopColor, std: getComputedStyle(document.querySelector('.new-map-form .make-map')).borderTopColor }));
      check(L('notes1: "Save with this PIN" at rest takes the Standard edge'), edges.save === edges.std, JSON.stringify(edges));
      await page.fill('#new-map-pin', '1111');
      await page.click('.new-map-form .pin-save');
      const wrong = await until(page, (t) => document.querySelector('.new-map-form .pin-ask .error')?.textContent === t, PIN_WRONG, 8000);
      check(L('notes1: New map’s wrong PIN says to type it again, under the owner’s PIN asked by its name'), wrong && (await text(page, '.new-map-form .pin-ask label')) === PIN_ASK, await text(page, '.new-map-form .pin-ask label'));
      await page.click('.new-map-form .pin-cancel');
      await sleep(150);
      check(L('notes1: Cancel on New map’s PIN ask hands the focus to Make the map'), await page.evaluate(() => document.activeElement?.classList.contains('make-map') ?? false), await page.evaluate(() => document.activeElement?.className ?? null));
      await ctx.close();
      // A writer's world with no maps.
      const s2 = await session();
      await s2.page.goto(`${base}/`);
      await s2.page.fill('#world-key', KEYS.OWN_E);
      await s2.page.click('.key-form .open-key');
      await s2.page.waitForSelector('#world-pin', { state: 'visible', timeout: 10_000 });
      await s2.page.click('.key-form .open-pin');
      await s2.page.waitForSelector('.world-page .maps-part .empty', { timeout: 10_000 });
      check(L('notes1: a writer’s empty Maps says "No maps in this world yet. Make one with New map."'), (await text(s2.page, '.maps-part .empty')) === 'No maps in this world yet. Make one with New map.', await text(s2.page, '.maps-part .empty'));
      check(L('notes2: a writer’s empty Layouts says "No layouts in this world yet." and what makes one'), (await text(s2.page, '.layouts-part .empty')) === 'No layouts in this world yet. Save one in Atlas, or press Draw one now to see one here.', await text(s2.page, '.layouts-part .empty'));
      await s2.ctx.close();
    });
  } else {
    // phone. 390 by 844: the list is a sheet that leaves the map above it; Place by selection; one
    // finger on a Pin moves it, on empty map pans; nothing pressable cut, no sideways scroll.
    await part('phone', async () => {
      const { ctx, page, keel, snap } = await session();
      await openKey(page, KEYS.OWN, WORLD_PIN);
      await openMap(page, PLAN);
      check(L('on a phone the list starts closed'), (await board(page))?.listOpen === false);
      check(L('the empty board on a phone says to press Elements and the map, the toggle named Elements'), (await text(page, '.board-empty')) === TOUCH_EMPTY && (await text(page, '.board-toggle')) === 'Elements', await text(page, '.board-empty'));
      await page.click('.board-toggle');
      await until(page, () => document.querySelectorAll('.board-row').length > 0);
      const sheet = await page.evaluate(() => {
        const p = document.querySelector('.panel').getBoundingClientRect();
        return { top: Math.round(p.top), h: innerHeight, sw: document.documentElement.scrollWidth, w: innerWidth };
      });
      check(L('the list is a sheet that leaves the map visible above it, no sideways scroll'), sheet.top > sheet.h * 0.35 && sheet.sw <= sheet.w, JSON.stringify(sheet));
      const cut = await page.evaluate(() => [...document.querySelectorAll('.board-list button, .board-list select, .board-list input, .board-bar button')].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect()).filter((r) => r.left < 0 || r.right > innerWidth).length);
      check(L('nothing pressable in the sheet or the bar is cut'), cut === 0, `${cut} cut`);
      await snap('sheet');
      await page.locator('.board-row', { hasText: 'Ada' }).first().tap();
      await page.locator('.board-row[aria-pressed="true"]').press('Enter');
      await idle(page);
      await page.locator('.board-row', { hasText: 'Ben' }).first().tap();
      await page.locator('.board-row[aria-pressed="true"]').press('Enter');
      await idle(page);
      const two = [keelPinOf(keel, PLAN, C(0)), keelPinOf(keel, PLAN, C(1))];
      check(L('two placed by Enter: at the middle, the second stepped clear of the first'), two.every(Boolean) && (two[0].x !== two[1].x || two[0].y !== two[1].y), JSON.stringify(two.map((r) => r && [r.x, r.y])));
      // Close the sheet to drag on the map.
      await page.click('.board-toggle');
      const cam0 = await page.evaluate(() => window.__mapper.camera);
      await dragPin(page, { x: 1000, y: 1000 }, { x: 1150, y: 900 });
      await idle(page);
      const gus = keelPinOf(keel, PLAN, GUS);
      check(L('one finger held still on a Pin moves it'), Math.abs(gus.x - 1150) <= 8 && Math.abs(gus.y - 900) <= 8, JSON.stringify([gus.x, gus.y]));
      // A swipe that begins on the Pin, with no hold: the map moves, the Pin stays and nothing is sent.
      const sent = keel.writes.length;
      const camA = await page.evaluate(() => window.__mapper.camera);
      await dragPin(page, { x: 1150, y: 900 }, { x: 1300, y: 1000 }, 0);
      await idle(page);
      const camB = await page.evaluate(() => window.__mapper.camera);
      const stays = keelPinOf(keel, PLAN, gus.element_id);
      check(L('a swipe that begins on a Pin moves the map, and the Pin stays'), keel.writes.length === sent && stays.x === gus.x && stays.y === gus.y && (camA.cx !== camB.cx || camA.cy !== camB.cy), JSON.stringify({ camA, camB, gus: [stays.x, stays.y], wrote: keel.writes.length - sent }));
      const writes = keel.writes.length;
      await dragPin(page, { x: 200, y: 200 }, { x: 400, y: 300 });
      await sleep(300);
      const cam1 = await page.evaluate(() => window.__mapper.camera);
      check(L('one finger on empty map pans, and writes nothing'), keel.writes.length === writes && (cam0.cx !== cam1.cx || cam0.cy !== cam1.cy), JSON.stringify({ cam0, cam1 }));
      const g = keelPinOf(keel, PLAN, GUS);
      await pressAt(page, g.x, g.y);
      await page.waitForSelector('.card .take-off', { timeout: 5000 });
      check(L('on a phone a Pin’s card says how a finger moves it'), (await text(page, '.card .hold-line')) === 'To move it, hold its Pin until a ring shows, then drag.', await text(page, '.card .hold-line'));
      await snap('phone-board');
      await ctx.close();
    });

    // notes1-phone. The PIN step's press above the fold; Place at the middle of the plan in view above
    // the sheet; the map's name on a line of its own under the presses; every board press 44 px tall.
    await part('notes1-phone', async () => {
      const { ctx, page, keel, snap } = await session();
      await page.goto(`${base}/`);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await page.fill('#world-key', KEYS.OWN);
      await page.click('.key-form .open-key');
      await page.waitForSelector('#world-pin', { state: 'visible', timeout: 10_000 });
      await sleep(250);
      const go = await page.evaluate(() => { const r = document.querySelector('.key-form .open-pin').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight }; });
      check(L('notes1: on a phone the PIN step’s press stands above the fold'), go.top >= 0 && go.bottom <= go.vh, JSON.stringify(go));
      // A keyboard rising after the focus (played as the window growing shorter): the step is shown again
      // inside the band left.
      await page.setViewportSize({ width: 390, height: 520 });
      await sleep(400);
      const kb = await page.evaluate(() => { const r = document.querySelector('.key-form .open-pin').getBoundingClientRect(); const v = window.visualViewport; return { top: Math.round(r.top), bottom: Math.round(r.bottom), seen: v ? Math.round(v.offsetTop + v.height) : innerHeight }; });
      check(L('notes1: when a phone’s keyboard leaves less of the window, the PIN step’s press is shown again inside it'), kb.top >= 0 && kb.bottom <= kb.seen, JSON.stringify(kb));
      await page.setViewportSize(opts.viewport);
      await page.fill('#world-pin', WORLD_PIN);
      await page.click('.key-form .open-pin');
      await page.waitForSelector('.world-page .map-row', { timeout: 10_000 });
      await openMap(page, PLAN);
      const head = await page.evaluate(() => {
        const n = document.querySelector('.map-name');
        const r = n.getBoundingClientRect();
        const tools = [...document.querySelectorAll('.bar button')].map((b) => b.getBoundingClientRect().bottom);
        return { nameTop: Math.round(r.top), pressBottom: Math.round(Math.max(...tools)), whole: n.scrollHeight <= n.clientHeight + 1, w: Math.round(r.width) };
      });
      check(L('notes1: on a phone the map’s name stands on a line of its own under the presses, whole'), head.nameTop >= head.pressBottom - 1 && head.whole, JSON.stringify(head));
      await page.click('.board-toggle');
      await until(page, () => document.querySelectorAll('.board-row').length > 0);
      await page.locator('.board-row', { hasText: 'Ada' }).first().tap();
      await page.locator('.board-row[aria-pressed="true"]').press('Enter');
      await idle(page);
      const ada = keelPinOf(keel, PLAN, C(0));
      const at = ada ? await screenOf(page, ada.x, ada.y) : null;
      const box = await page.evaluate(() => ({ sheet: Math.round(document.querySelector('.panel').getBoundingClientRect().top), top: Math.round(document.querySelector('.mapview .top').getBoundingClientRect().bottom) }));
      check(L('notes1: on a phone Place lands on the plan in view above the open sheet, never on its edge'), !!ada && ada.x > 20 && ada.x < 1980 && ada.y > 20 && ada.y < 1980 && at.y > box.top && at.y < box.sheet, JSON.stringify({ ada: ada && [ada.x, ada.y], at, box }));
      // Every press on the board at 44 px or more: the bar, the zoom, the sheet, the card, Undo.
      await page.click('.board-toggle');
      const a2 = keelPinOf(keel, PLAN, C(0));
      await pressAt(page, a2.x, a2.y);
      await page.waitForSelector('.card .take-off');
      const small = await page.evaluate(() => [...document.querySelectorAll('.mapview button, .mapview .ow-waymark__mark')].filter((b) => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden').map((b) => ({ t: (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 24), h: Math.round(b.getBoundingClientRect().height) })).filter((b) => b.h < 44));
      check(L('notes1: on a phone every board press is 44 px tall or more'), small.length === 0, JSON.stringify(small));
      await snap('notes1-phone');
      await ctx.close();
    });

    // notes2-phone. A tapped press keeps no hover edge; twenty Places each take a finger's press of
    // their own (one Pin selected, no chooser), all inside the plan.
    await part('notes2-phone', async () => {
      const { ctx, page, keel, snap } = await session();
      await page.goto(`${base}/`);
      await page.fill('#world-key', KEYS.OWN_S);
      await page.click('.key-form .open-key');
      await page.waitForSelector('#world-pin', { state: 'visible', timeout: 10_000 });
      await page.click('.key-form .open-pin');
      await page.waitForSelector('.world-page .map-row', { timeout: 10_000 });
      await openMap(page, SEED_PLAN);
      await page.locator('.board-toggle').tap();
      await until(page, () => document.querySelectorAll('.board-row').length >= 20);
      await sleep(200);
      // Elements is pressed now (its pressed look is its state, not a hover): tapped shut, it
      // must look as an untouched press, with no hover edge kept from the tap.
      await page.locator('.board-toggle').tap();
      await sleep(200);
      const edge = await page.evaluate(() => ({ tapped: getComputedStyle(document.querySelector('.board-toggle')).borderTopColor, pressed: document.querySelector('.board-toggle').getAttribute('aria-pressed'), rest: getComputedStyle([...document.querySelectorAll('.tools button')].find((b) => b.textContent === 'List')).borderTopColor }));
      check(L('notes2: on a phone a tapped press keeps no hover edge: Elements looks as an untouched press'), edge.pressed === 'false' && edge.tapped === edge.rest, JSON.stringify(edge));
      await page.locator('.board-toggle').tap();
      await until(page, () => document.querySelectorAll('.board-row').length >= 20);
      for (let i = 0; i < 20; i++) {
        await page.locator('.board-row:not(.on-map)').first().tap();
        await page.locator('.board-row[aria-pressed="true"]').press('Enter');
        await idle(page);
        // A person's pace: within half a second the next tap here is the second half of a double tap.
        await sleep(550);
      }
      const placed = keel.rows(SEED_W, 'pin').filter((r) => r.map === SEED_PLAN);
      check(L('notes2: twenty Places, all inside the plan'), placed.length === 20 && placed.every((r) => r.x > 0 && r.x < 2000 && r.y > 0 && r.y < 2000), JSON.stringify(placed.map((r) => [r.x, r.y])));
      await page.locator('.board-toggle').tap();
      await sleep(300);
      const ids = placed.map((r) => `pin:${r.id}`);
      const bad = [];
      for (const id of ids) {
        const p = await page.evaluate((q) => window.__mapper.screenOf(q), id);
        if (!p) { bad.push({ id, why: 'not on screen' }); continue; }
        await page.touchscreen.tap(p.x, p.y);
        await sleep(150);
        const got = await page.evaluate(() => ({ sel: window.__mapper.selection, many: !!document.querySelector('.card .many') }));
        if (got.many || got.sel.length !== 1 || got.sel[0] !== id) bad.push({ id: id.slice(-4), sel: got.sel.length, many: got.many });
        if (await page.locator('.card .close').count()) await page.locator('.card .close').first().tap();
        await sleep(100);
      }
      check(L('notes2: a press on each of the twenty selects that one Pin, never a chooser'), bad.length === 0, JSON.stringify(bad).slice(0, 500));
      await snap('notes2-place20');
      await ctx.close();
    });
  }
}

// Alone: node walk/board.mjs [chromium|firefox]
if (process.argv[1]?.replace(/\\/g, '/').endsWith('walk/board.mjs')) {
  const which = process.argv[2] === 'firefox' ? 'firefox' : 'chromium';
  const engine = which === 'firefox' ? firefox : chromium;
  const DIST = process.env.MAPPER_DIST ?? 'dist';
  const PORT = Number(process.env.MAPPER_PORT ?? 4191);
  const only = process.env.BOARD ? process.env.BOARD.split(',') : null;
  const site = await serve(DIST, PORT, '127.0.0.1', { drop: which === 'firefox' ? ['Cross-Origin-Opener-Policy'] : [] });
  const browser = await engine.launch();
  let checks = 0;
  const fails = [];
  const check = (label, ok, detail = '') => {
    checks++;
    if (process.env.SHOW) console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${which} ${label}${detail ? `: ${detail}` : ''}`);
    if (!ok) fails.push(`${which} ${label}${detail ? `: ${detail}` : ''}`);
  };
  const watchdog = setTimeout(() => {
    console.error('board: watchdog, 600 s');
    process.exit(2);
  }, 600_000);
  for (const [vp, opts] of [
    ['desk', { viewport: { width: 1440, height: 900 } }],
    ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 3, ...(which === 'chromium' ? { isMobile: true } : {}) }],
  ]) await boardWalk({ browser, which, vp, opts, check, base: site.url, only });
  clearTimeout(watchdog);
  await browser.close();
  await site.close();
  console.log(`board ${which}: ${checks - fails.length} of ${checks} checks passed`);
  for (const f of fails) console.log(`  FAIL ${f}`);
  process.exit(fails.length ? 1 : 0);
}
