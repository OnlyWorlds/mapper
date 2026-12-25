// The board's stage 2, played: sketches (page memory only), a sketch made an element and placed, and
// a line between two elements (the SDK's linkFields offered exactly, a single link set or replaced, a
// list's add, their undos, a Relation where no field fits), against walk/keel.mjs (keel's write rules,
// in memory). Every request is answered here; none reaches the real server. A desk in Chromium and
// Firefox, and the touch phone in Chromium. The played walk (walk/played.mjs) runs it as its section
// `board-link`; alone:
//   npm run build && node walk/board-link.mjs [chromium|firefox]
// MAPPER_DIST serves another build (a control), MAPPER_PORT another port, SHOW=1 prints every check,
// PARTS=sketch,promote only those parts.
import { linkFields } from '@onlyworlds/sdk';
import { chromium, firefox } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { playedKeel, routeKeel } from './keel.mjs';
import { serve } from './serve.mjs';
import { engineOwn, engineOwnError } from './engine-lines.mjs';

const SKETCH_NOTE = 'Sketch elements are kept until you leave this world. Make one an element to keep it.';
const id = (n) => `0196c0a3-0000-7000-8000-${String(n).padStart(12, '0')}`;
const WORLD = id(1);
const PLAN = id(10);
const ADA = id(100);
const BEN = id(101);
const HARBOUR = id(110);
const MILL = id(111);
const SHOAL = id(112);
const LAMP = id(120);
const TITHE = id(130);
const OTTERS = id(140);
const CAT = id(150);
const KEY = 'ow_w_owner0000000000000000000000000077';
const AT = {
  ada: { x: 400, y: 400 }, ada2: { x: 400, y: 1600 }, ben: { x: 1300, y: 400 }, harbour: { x: 1000, y: 1000 }, mill: { x: 1500, y: 1000 },
  shoal: { x: 1700, y: 1600 }, lamp: { x: 1000, y: 1500 }, tithe: { x: 300, y: 1800 }, otters: { x: 700, y: 1800 }, cat: { x: 1700, y: 300 },
};
const NAME_AT = new Map([[AT.ada, 'Ada'], [AT.ben, 'Ben'], [AT.harbour, 'the Harbour'], [AT.mill, 'the Mill'], [AT.shoal, 'the Shoal'], [AT.lamp, 'the Lamp'], [AT.tithe, 'the Tithe'], [AT.otters, 'Otters'], [AT.cat, 'the Cat']]);
const elsewhere = (n) => `${n} was changed somewhere else since this page read it (another tab, Atlas or someone else). It is shown as it is now; your change was not saved.`;

export function makeLinkKeel() {
  const pin = (n, el, type, name, at) => ({ id: id(300 + n), name, map: PLAN, element_type: type, element_id: el, x: at.x, y: at.y });
  return playedKeel({
    worlds: [{
      id: WORLD, name: 'Link world', rows: {
        map: [{ id: PLAN, name: 'Coast plan', width: 2000, height: 2000 }],
        character: [{ id: ADA, name: 'Ada' }, { id: BEN, name: 'Ben' }],
        location: [{ id: HARBOUR, name: 'the Harbour', founders: [] }, { id: MILL, name: 'the Mill' }, { id: SHOAL, name: 'the Shoal', x_review_proposed: { by: 'mem-seat', evidence: 'seen', expires: '2027-01-01' } }],
        construct: [{ id: LAMP, name: 'the Lamp' }],
        law: [{ id: TITHE, name: 'the Tithe' }],
        species: [{ id: OTTERS, name: 'Otters' }],
        creature: [{ id: CAT, name: 'the Cat' }],
        pin: [
          pin(0, ADA, 'character', 'Ada', AT.ada), pin(1, ADA, 'character', 'Ada', AT.ada2), pin(2, BEN, 'character', 'Ben', AT.ben),
          pin(3, HARBOUR, 'location', 'the Harbour', AT.harbour), pin(4, MILL, 'location', 'the Mill', AT.mill), pin(5, SHOAL, 'location', 'the Shoal', AT.shoal),
          pin(6, LAMP, 'construct', 'the Lamp', AT.lamp), pin(7, TITHE, 'law', 'the Tithe', AT.tithe), pin(8, OTTERS, 'species', 'Otters', AT.otters), pin(9, CAT, 'creature', 'the Cat', AT.cat),
        ],
      },
    }],
    keys: { [KEY]: { world: WORLD, scope: 'write', kind: 'owner', role: 'owner', account: 'acc-own' } },
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const near = (p, x, y, d = 6) => !!p && Math.abs(p.x - x) <= d && Math.abs(p.y - y) <= d;

export async function boardLinkWalk({ browser, which, vp, opts, check, base, only = null }) {
  const phone = vp === 'phone';
  if (phone && which !== 'chromium') return;
  mkdirSync('.scratch/shots', { recursive: true });
  let shotN = 0;
  async function session() {
    const keel = makeLinkKeel();
    const ctx = await browser.newContext(opts);
    await routeKeel(ctx, keel);
    const page = await ctx.newPage();
    const errors = [];
    const sent = [];
    page.on('request', (r) => sent.push(`${r.method()} ${r.url()} ${r.postData() ?? ''}`));
    page.on('pageerror', (e) => engineOwnError(which, e) || errors.push(String(e)));
    page.on('console', (m) => {
      if (m.type() === 'error' && !engineOwn(which, m.text()) && !/^Failed to load resource|CORS request did not succeed|net::ERR_FAILED/.test(m.text())) errors.push(m.text());
    });
    const snap = (name) => page.screenshot({ path: `.scratch/shots/board-link-${which}-${vp}-${String(++shotN).padStart(2, '0')}-${name}.png` }).catch(() => {});
    return { keel, ctx, page, errors, sent, snap };
  }
  const L = (s) => `${vp} board-link ${s}`;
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
  const board = (page) => page.evaluate(() => window.__mapper.board);
  const idle = (page, ms = 15_000) => until(page, () => !window.__mapper?.board?.queued, null, ms);
  const screenOf = (page, x, y) => page.evaluate(([a, b]) => window.__mapper.pointOf(a, b, 0), [x, y]);
  async function open(page) {
    await page.goto(`${base}/`);
    await page.fill('#world-key', KEY);
    await page.click('.key-form .open-key');
    await page.waitForSelector('#world-pin', { state: 'visible', timeout: 10_000 });
    await page.fill('#world-pin', '');
    await page.click('.key-form .open-pin');
    await page.waitForSelector('.world-page .map-row', { timeout: 10_000 });
    await page.click(`button.map-row[data-map="${PLAN}"]`);
    await until(page, () => window.__mapper?.scene?.complete === true, null, 15_000);
    await idle(page);
    // On a phone the list sheet starts closed; the card is the sheet.
  }
  const pressAt = async (page, x, y, dx = 0) => {
    const p = await screenOf(page, x, y);
    if (phone) await page.touchscreen.tap(p.x + dx, p.y);
    else await page.mouse.click(p.x + dx, p.y);
  };
  async function drag(page, from, to, dx = 0) {
    const a = await screenOf(page, from.x, from.y);
    const z = await screenOf(page, to.x, to.y);
    a.x += dx;
    if (phone) {
      const cdp = await page.context().newCDPSession(page);
      const tp = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y: p.y, id: 1 }] });
      await tp('touchStart', a);
      await page.waitForTimeout(450); // held still: only then does a finger take the Pin (HOLD_MS, src/ui/modes.ts)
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
  const sketchOf = async (page, name) => (await board(page))?.sketches.find((k) => k.name === name) ?? null;
  /** Right after a sketch is made: its card, its head, where the keyboard is, and whether the sketch is drawn clear of the card. */
  const openAtOnce = async (page, name) => {
    await until(page, () => !!document.querySelector('.sketch-card'), null, 3000);
    const k = await sketchOf(page, name);
    const p = k ? await screenOf(page, k.x, k.y) : null;
    return page.evaluate(([pt]) => {
      const card = document.querySelector('.sketch-card');
      const panel = document.querySelector('.panel');
      const pr = panel && !panel.hidden ? panel.getBoundingClientRect() : null;
      const under = pt ? document.elementFromPoint(pt.x, pt.y) : null;
      return {
        card: !!card && card.checkVisibility(),
        name: card?.querySelector('h2')?.textContent ?? null,
        head: card?.querySelector('.type')?.textContent ?? null,
        focus: document.activeElement?.classList.contains('surface') ?? false,
        inSight: !!pt && under?.tagName === 'CANVAS' && (!pr || !(pt.x >= pr.left && pt.x <= pr.right && pt.y >= pr.top && pt.y <= pr.bottom)),
      };
    }, [p]);
  };
  async function newSketch(page, name) {
    if (!(await page.locator('.new-sketch').isVisible())) await page.click('.board-toggle');
    await page.click('.new-sketch');
    await page.waitForSelector('#sketch-name', { state: 'visible', timeout: 5000 });
    await page.fill('#sketch-name', name);
    await page.press('#sketch-name', 'Enter');
    await until(page, (n) => window.__mapper.board.sketches.some((k) => k.name === n), name, 5000);
    return sketchOf(page, name);
  }
  /** The card of the element pinned at `at`, then Link to…, then the other end; answers the offers drawn. */
  async function linkFrom(page, at, other) {
    // A card left open (a sheet on a phone) is closed first, so the press reaches the map.
    if (await page.locator('.card .card-bar .close').isVisible().catch(() => false)) await page.click('.card .card-bar .close');
    if (phone) {
      // On a phone the sheet and the bar cover much of the map: the element is chosen from the List,
      // which centres its Pin and opens its card, as a person on a phone does.
      const name = NAME_AT.get(at);
      if ((await page.getAttribute('button[aria-controls="panel"]', 'aria-pressed')) !== 'true') await page.click('button[aria-controls="panel"]');
      await page.locator('.maplist .list-rows button.row', { has: page.locator('.row-name', { hasText: new RegExp(`^${name}$`) }) }).first().click();
    } else await pressAt(page, at.x, at.y);
    // A touch over more than one thing lists them: the Pin's row is chosen.
    await page.waitForSelector('.card .link-to, .card .many', { state: 'visible', timeout: 5000 }).catch(async (e) => {
      await page.screenshot({ path: `.scratch/shots/board-link-${which}-${vp}-press-failed.png` }).catch(() => {});
      throw e;
    });
    if (await page.locator('.card .many').count()) await page.locator('.card .rows button').filter({ hasNotText: ':' }).first().click().catch(() => {});
    await page.waitForSelector('.card .link-to', { state: 'visible', timeout: 5000 }).catch(async (e) => {
      await page.screenshot({ path: `.scratch/shots/board-link-${which}-${vp}-linkfrom-failed.png` }).catch(() => {});
      throw e;
    });
    await page.click('.card .link-to');
    await page.waitForSelector('.card .link-target', { timeout: 5000 });
    const targets = await page.evaluate(() => [...document.querySelectorAll('.card .link-target')].map((b) => b.getAttribute('data-el')));
    await page.click(`.card .link-target[data-el="${other}"]`);
    await page.waitForSelector('.card .offer, .card .link-none', { timeout: 5000 });
    // A person's pace: within half a second a press where the target stood is the second half of a double click.
    await page.waitForTimeout(550);
    const offers = await page.evaluate(() => [...document.querySelectorAll('.card .offer')].map((b) => ({ field: b.getAttribute('data-field'), holder: b.getAttribute('data-holder'), text: b.querySelector('.row-name').textContent, linked: b.classList.contains('linked'), disabled: b.disabled, marks: [...b.parentElement.querySelectorAll('.mark')].map((m) => m.textContent), desc: b.getAttribute('aria-describedby') })));
    const heads = await page.evaluate(() => [...document.querySelectorAll('.card .offer-head')].map((h) => h.textContent));
    return { targets, offers, heads };
  }
  const want = (a, b) => linkFields(a, b).map((f) => f.field);

  // sketch. Made by a double-click (desk) and by New sketch, moved, deleted; page memory only.
  await part('sketch', async () => {
    const { ctx, page, keel, errors, sent, snap } = await session();
    await open(page);
    const writes0 = keel.writes.length;
    if (!phone) {
      const p = await screenOf(page, 200, 1000);
      await page.mouse.dblclick(p.x, p.y);
      const asked = await page.waitForSelector('#sketch-name', { state: 'visible', timeout: 5000 }).then(() => true, () => false);
      await page.fill('#sketch-name', 'Wren');
      await page.press('#sketch-name', 'Enter');
      await until(page, () => window.__mapper.board.sketches.length === 1, null, 5000);
      const w = await sketchOf(page, 'Wren');
      check(L('a double-click on empty map asks a name there, and Enter makes the sketch'), asked && near(w, 200, 1000, 8), JSON.stringify(w));
      const wOpen = await openAtOnce(page, 'Wren');
      check(L('notes6: a sketch element made by a double-click opens its card at once, the keyboard on the map'), wOpen.card && wOpen.name === 'Wren' && wOpen.focus, JSON.stringify(wOpen));
      const q = await screenOf(page, 200, 700);
      await page.mouse.dblclick(q.x, q.y);
      await page.waitForSelector('#sketch-name', { state: 'visible', timeout: 5000 });
      await page.fill('#sketch-name', 'Not this');
      await page.press('#sketch-name', 'Escape');
      await page.mouse.dblclick(q.x, q.y);
      await page.waitForSelector('#sketch-name', { state: 'visible', timeout: 5000 });
      await page.press('#sketch-name', 'Enter');
      await sleep(150);
      check(L('Escape, or an empty name, makes nothing'), (await board(page)).sketches.length === 1 && (await page.locator('#sketch-name').count()) === 0);
      const h = await screenOf(page, AT.harbour.x, AT.harbour.y);
      await page.mouse.dblclick(h.x, h.y);
      await sleep(150);
      check(L('a double-click on a Pin asks no sketch'), (await page.locator('#sketch-name').count()) === 0);
    }
    const f = await newSketch(page, 'Finch');
    check(L('New sketch asks a name at the middle of the map, clear of what stands there'), !!f && f.x >= 0 && f.x <= 2000 && f.y >= 0 && f.y <= 2000, JSON.stringify(f));
    // notes6: a placed sketch element opens its card at once, as a press on it does, and is kept in
    // sight beside it; the press that made it says "sketch element", and so does the card's head.
    const fOpen = await openAtOnce(page, 'Finch');
    check(L('notes6: a sketch element made by New sketch element opens its card at once ("Sketch element, not saved"), the keyboard on the map, the sketch in sight'), fOpen.card && fOpen.name === 'Finch' && fOpen.head === 'Sketch element, not saved' && fOpen.focus && fOpen.inSight, JSON.stringify(fOpen));
    check(L('notes6: the press says New sketch element'), (await page.locator('.board-list .new-sketch').textContent()) === 'New sketch element');
    // A sketch element has no undo: Backspace, pressed once more after its name's Enter, keeps it.
    await page.keyboard.press('Backspace');
    await sleep(150);
    const keptBs = await page.evaluate(() => ({ card: !!document.querySelector('.sketch-card'), focus: document.activeElement?.classList.contains('surface') ?? false }));
    check(L('notes6: Backspace after naming a sketch element (Enter, then Backspace) never deletes it'), !!(await sketchOf(page, 'Finch')) && keptBs.card && keptBs.focus, JSON.stringify(keptBs));
    await snap('sketch-at-once');
    // notes6: each type in Make it an element carries its icon beside its name, drawing only.
    const icons = await page.evaluate(() => [...document.querySelectorAll('.sketch-card .type-row')].map((b) => {
      const svg = b.querySelector('svg.type-icon');
      const word = b.querySelector('.type-word');
      const ir = svg?.getBoundingClientRect();
      const wr = word?.getBoundingClientRect();
      return { type: b.getAttribute('data-type'), text: b.textContent, hidden: svg?.getAttribute('aria-hidden') ?? null, path: !!svg?.querySelector('path')?.getAttribute('d'), h: ir ? Math.round(ir.height) : 0, mid: ir && wr ? Math.abs((ir.top + ir.bottom) / 2 - (wr.top + wr.bottom) / 2) : 99, before: !!svg && !!word && !!(svg.compareDocumentPosition(word) & Node.DOCUMENT_POSITION_FOLLOWING) };
    }));
    const iconBad = icons.filter((r) => r.hidden !== 'true' || !r.path || r.h < 14 || r.h > 24 || r.mid > 1 || !r.before || r.text.toLowerCase() !== r.type);
    check(L('notes6: each of the 19 types shows its icon before its name, sized to the line, hidden from a screen reader (the name alone is said)'), icons.length === 19 && iconBad.length === 0, JSON.stringify(iconBad.slice(0, 3)));
    await page.click('.card .card-bar .close');
    // The card kept the new sketch in sight by moving the map: Fit puts the whole plan back, as the steps below read it.
    await page.click('button[aria-label="Fit the map"]');
    await sleep(200);
    check(L('the board says once, beside the first sketch, that sketches are kept until the world is left'), (await text(page, '.sketch-note')) === SKETCH_NOTE);
    await drag(page, f, { x: f.x + 150, y: f.y - 200 });
    await sleep(150);
    const moved = await sketchOf(page, 'Finch');
    check(L('a sketch moves by drag'), near(moved, f.x + 150, f.y - 200, 10), JSON.stringify(moved));
    await drag(page, moved, { x: -40, y: -40 });
    await sleep(150);
    const clamped = await sketchOf(page, 'Finch');
    check(L('a sketch dragged off the frame stays on its edge'), !!clamped && clamped.x === 0 && clamped.y === 0, JSON.stringify(clamped));
    // Back on the open part of the map (at a desk the list stands on the right).
    await drag(page, clamped, { x: 250, y: 250 });
    await sleep(150);
    const fin = await sketchOf(page, 'Finch');
    await pressAt(page, fin.x, fin.y);
    await page.waitForSelector('.sketch-card', { state: 'visible', timeout: 5000 });
    const types = await page.evaluate(() => [...document.querySelectorAll('.sketch-card .type-row')].map((b) => b.getAttribute('data-type')));
    check(L('its card offers Make it an element: the placed types less Map, Pin and Marker (19)'), types.length === 19 && !types.includes('map') && !types.includes('pin') && !types.includes('marker'), types.join(','));
    await page.fill('.sketch-card .type-filter', 'loc');
    await sleep(100);
    const filtered = await page.evaluate(() => [...document.querySelectorAll('.sketch-card .type-row')].map((b) => b.getAttribute('data-type')));
    check(L('the types filter'), filtered.join(',') === 'location', filtered.join(','));
    await snap('sketch-card');
    const asks = await page.evaluate(() => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    });
    check(L('while a sketch exists the page asks before it unloads'), asks);
    if (phone) await page.click('.sketch-card .delete-sketch');
    else {
      await page.locator('canvas.surface-flat').focus();
      await page.keyboard.press('Delete');
    }
    await sleep(150);
    check(L('Delete removes a sketch'), !(await sketchOf(page, 'Finch')));
    // notes6: a sketch element selected by a press is taken by Backspace (a Mac's delete key), as it
    // was before; only one just made keeps through it.
    const robin = await newSketch(page, 'Robin');
    await page.click('.card .card-bar .close');
    await page.click('button[aria-label="Fit the map"]');
    await sleep(200);
    await pressAt(page, robin.x, robin.y);
    await page.waitForSelector('.sketch-card', { state: 'visible', timeout: 5000 });
    await page.keyboard.press('Backspace');
    await sleep(150);
    check(L('notes6: a sketch element selected by a press is deleted by Backspace'), !(await sketchOf(page, 'Robin')) && (await page.locator('.sketch-card').count()) === 0);
    check(L('making, moving and deleting sketches writes nothing'), keel.writes.length === writes0, JSON.stringify(keel.writes.slice(writes0)));
    const kept = await page.evaluate(async () => ({ local: localStorage.length, session: sessionStorage.length, idb: indexedDB.databases ? (await indexedDB.databases()).map((d) => d.name) : [], url: location.href }));
    const named = sent.filter((r) => r.includes('Wren') || r.includes('Finch'));
    check(L('a sketch never leaves page memory: no storage, no address, no request'), kept.local === 0 && kept.session === 0 && kept.idb.length === 0 && !kept.url.includes('Wren') && named.length === 0, JSON.stringify({ ...kept, named: named.slice(0, 2) }));
    check(L('sketch: no console errors'), errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });

  // promote. A sketch made a Character, then placed; undo takes back the Pin only; a failure of 2 and
  // Place it; a step 1 lost past settling stays an unsettled create.
  await part('promote', async () => {
    const { ctx, page, keel, errors, snap } = await session();
    await open(page);
    const k = await newSketch(page, 'Wren');
    // the sketch is in the List's On this map, after the placed elements, marked as a sketch.
    if (await page.locator('.card .card-bar .close').isVisible().catch(() => false)) await page.click('.card .card-bar .close');
    await page.click('button.list-toggle');
    await page.waitForSelector('.maplist .sketch-row', { timeout: 3000 }).catch(() => {});
    const listed = await page.evaluate(() => {
      const all = [...document.querySelectorAll('.maplist button.row')];
      const sk = document.querySelector('.maplist .sketch-row');
      return { head: document.querySelector('.maplist .sketch-rows-h')?.textContent ?? null, name: sk?.querySelector('.row-name')?.textContent ?? null, meta: sk?.querySelector('.row-meta')?.textContent ?? null, last: !!sk && all.indexOf(sk) === all.length - 1, placed: all.length - 1, onMap: document.querySelector('.maplist h2:last-of-type')?.textContent ?? null };
    });
    check(L('a sketch element is listed after the placed ones, marked as a sketch, not counted with them'), listed.head === 'Sketch elements (1)' && listed.name === 'Wren' && /^Sketch element, not saved · \d+, \d+$/.test(listed.meta ?? '') && listed.last && listed.placed > 0, JSON.stringify(listed));
    await page.click('.maplist .sketch-row');
    const fromList = await page.evaluate(() => document.querySelector('.sketch-card h2')?.textContent ?? null);
    check(L('its row selects it, its card open'), fromList === 'Wren', fromList);
    await snap('sketch-in-list');
    await page.click('button.list-toggle');
    if (await page.locator('.card .card-bar .close').isVisible().catch(() => false)) await page.click('.card .card-bar .close');
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/character/', then: null, delayMs: 700 });
    await pressAt(page, k.x, k.y);
    await page.click('.sketch-card .type-row[data-type="character"]');
    await sleep(150);
    const saving = (await board(page)).saving.length;
    await idle(page);
    // the new element stays selected, its card open, Link to one press away.
    await sleep(150);
    const kept = await page.evaluate(() => ({ focus: document.activeElement?.classList.contains('link-to') ?? false, sel: window.__mapper.selection, name: document.querySelector('.card .block h2.el-name')?.textContent ?? null, linkTo: !!document.querySelector('.card .link-to') && !document.querySelector('.card .link-to').disabled }));
    const wrenEl = keel.rows(WORLD, 'character').find((r) => r.name === 'Wren');
    const wrenPin = wrenEl ? keel.rows(WORLD, 'pin').find((r) => r.element_id === wrenEl.id) : null;
    check(L('after Make it an element the new element stays selected, its card open with Link to, the keyboard on it'), kept.focus && !!wrenPin && kept.sel.length === 1 && kept.sel[0] === `pin:${wrenPin.id}` && (kept.name ?? '').startsWith('Wren') && kept.linkTo, JSON.stringify(kept));
    await snap('promoted-card');
    if (await page.locator('.card .card-bar .close').isVisible().catch(() => false)) await page.click('.card .card-bar .close');
    const el = keel.rows(WORLD, 'character').find((r) => r.name === 'Wren');
    const pin = el ? keel.rows(WORLD, 'pin').find((r) => r.element_id === el.id) : null;
    const posts = keel.log.filter((r) => r.m === 'POST').map((r) => r.path);
    check(L('Make it an element: the Character, then its Pin at the sketch’s place, each with a key'), !!el && !!pin && near(pin, k.x, k.y, 1) && posts.join(' ') === '/character/ /pin/' && keel.log.filter((r) => r.m === 'POST').every((r) => r.idem), JSON.stringify({ posts, pin: pin && [pin.x, pin.y], k }));
    check(L('the disc wears the saving look while either write is unanswered'), saving === 2, String(saving));
    const drawn = await page.evaluate(() => window.__mapper.pins().map((p) => p.element));
    check(L('the sketch leaves, the element’s Pin is drawn'), !!el && drawn.includes(el.id) && !(await sketchOf(page, 'Wren')));
    check(L('undo names the Pin it takes back'), (await board(page)).undo === 'Undo placing Wren', (await board(page)).undo);
    await page.click('.board-bar .undo');
    await idle(page);
    check(L('undo of a promote takes back the Pin only; the element stays, said'), !keel.row(WORLD, 'pin', pin?.id) && !!keel.row(WORLD, 'character', el?.id) && (await board(page)).status === 'Wren stays in the world. Take it out of the world in Atlas.', (await board(page)).status);
    // A failure of 2: the element made, its Pin refused.
    const g = await newSketch(page, 'Gull');
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/pin/', then: { status: 400, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: { code: 'invalid_request', message: 'No.' } }) } });
    await pressAt(page, g.x, g.y);
    await page.click('.sketch-card .type-row[data-type="character"]');
    await idle(page);
    const gull = keel.rows(WORLD, 'character').find((r) => r.name === 'Gull');
    const made = await text(page, '.board-made');
    check(L('a failure of 2: the element stays in the world, the line says so with Place it'), !!gull && !!made && made.startsWith('Gull was made, but not placed on this map. It can also be placed later from the elements list.') && (await page.locator('.board-made .place-it').count()) === 1, made);
    await page.click('.board-made .place-it');
    await idle(page);
    const gp = gull ? keel.rows(WORLD, 'pin').find((r) => r.element_id === gull.id) : null;
    check(L('Place it places it at the sketch’s old place'), near(gp, g.x, g.y, 1), JSON.stringify(gp && [gp.x, gp.y]));
    // Step 1 lost past settling: the create landed, its answer and the read after it lost.
    const t = await newSketch(page, 'Tern');
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/character/', then: 'lose' });
    keel.fault({ on: (r) => r.m === 'GET' && r.path.startsWith('/character/'), then: 'drop' });
    await pressAt(page, t.x, t.y);
    await page.click('.sketch-card .type-row[data-type="character"]');
    await until(page, () => window.__mapper.board.unsettled === 1, null, 15_000);
    const st = await board(page);
    check(L('a step 1 lost past settling stays drawn as saving with Try again, never a sketch again'), st.unsettled === 1 && st.saving.length === 2 && !st.sketches.some((s) => s.name === 'Tern') && (await page.locator('.board-retry:visible').count()) === 1, JSON.stringify({ u: st.unsettled, s: st.saving.length }));
    await page.click('.board-retry');
    await idle(page);
    const terns = keel.rows(WORLD, 'character').filter((r) => r.name === 'Tern');
    check(L('Try again settles it by a read: one element, one Pin, never made twice'), terns.length === 1 && keel.rows(WORLD, 'pin').filter((r) => r.element_id === terns[0]?.id).length === 1, String(terns.length));
    await snap('promoted');
    check(L('promote: no console errors'), errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });

  // link. Character to Location (three, exactly linkFields), a single link set and read back, a replace,
  // an already-linked mark; a list's add and its undo; Location to Location (five) and Swap.
  await part('link', async () => {
    const { ctx, page, keel, errors, snap } = await session();
    await open(page);
    let r = await linkFrom(page, AT.ada, HARBOUR);
    check(L('Link to…’s list leaves out every Pin of the starting element, a second one included'), !r.targets.includes(ADA) && r.targets.includes(HARBOUR) && r.targets.length === 8, r.targets.length);
    check(L('Character to Location offers exactly linkFields: three, grouped by holder'), JSON.stringify(r.offers.map((o) => o.field)) === JSON.stringify(want('character', 'location')) && r.heads.join('|') === 'On Ada|On the Harbour', JSON.stringify({ f: r.offers.map((o) => o.field), h: r.heads }));
    check(L('an offer reads its phrase, with the standard’s description as its accessible description'), r.offers.find((o) => o.field === 'birthplace')?.text === 'born at' && r.offers.every((o) => o.desc));
    keel.fault({ on: (x) => x.m === 'PATCH', then: null, delayMs: 700 });
    await page.click(`.card .offer[data-field="birthplace"]`);
    const hollow = (await board(page)).linking === 1;
    await idle(page);
    check(L('a single link set and read back from the API'), keel.row(WORLD, 'character', ADA)?.birthplace === HARBOUR);
    const pinsNow = await page.evaluate(() => window.__mapper.pins().length);
    check(L('a link landing leaves every Pin drawn'), pinsNow === 10, String(pinsNow));
    const ifm = keel.log.find((x) => x.m === 'PATCH');
    check(L('the link write carries If-Match'), !!ifm?.ifMatch, JSON.stringify(ifm?.ifMatch));
    check(L('the link being written is drawn hollow'), hollow);
    const lines = await page.evaluate(() => window.__mapper.lines());
    const line = lines.find((l) => [l.a, l.b].includes(ADA) && [l.a, l.b].includes(HARBOUR));
    check(L('the line is drawn, with its phrase'), !!line && line.phrase?.text === 'born at', JSON.stringify(line?.phrase));
    // Ada's card says the link as Link to offered it, from the end that holds it.
    if (await page.locator('.card .card-bar .close').isVisible().catch(() => false)) await page.click('.card .card-bar .close');
    if (phone) {
      if ((await page.getAttribute('button[aria-controls="panel"]', 'aria-pressed')) !== 'true') await page.click('button[aria-controls="panel"]');
      await page.locator('.maplist .list-rows button.row', { has: page.locator('.row-name', { hasText: /^Ada$/ }) }).first().click();
    } else await pressAt(page, AT.ada.x, AT.ada.y);
    await page.waitForSelector('.card .block ul.rows li button', { timeout: 5000 }).catch(() => {});
    const cardLinks = await page.evaluate(() => [...document.querySelectorAll('.card .block ul.rows li button')].map((b) => b.textContent));
    check(L('the card says "Ada: born at the Harbour", in Link to’s words'), cardLinks.includes('Ada: born at the Harbour') && cardLinks.every((t) => !/ names .* as its /.test(t)), JSON.stringify(cardLinks));
    await snap('card-link-line');
    r = await linkFrom(page, AT.ada, MILL);
    const birth = r.offers.find((o) => o.field === 'birthplace');
    check(L('a single link naming another says it replaces'), birth?.marks.includes('Ada’s birthplace is the Harbour now: choosing this replaces it.'), JSON.stringify(birth?.marks));
    await page.click(`.card .offer[data-field="birthplace"]`);
    await idle(page);
    check(L('the replace lands'), keel.row(WORLD, 'character', ADA)?.birthplace === MILL);
    r = await linkFrom(page, AT.ada, MILL);
    const writes = keel.writes.length;
    check(L('an already-linked offer is marked'), r.offers.find((o) => o.field === 'birthplace')?.linked === true);
    await page.click(`.card .offer[data-field="birthplace"]`);
    await sleep(300);
    check(L('choosing an already-linked offer does nothing'), keel.writes.length === writes);
    await page.click('.card .link-cancel');
    r = await linkFrom(page, AT.ada, HARBOUR);
    await page.click(`.card .offer[data-field="founders"]`);
    await idle(page);
    const post = keel.log.find((x) => x.m === 'POST' && x.path.endsWith('/links/founders'));
    check(L('a list’s add goes through the links route, If-Match on it'), (keel.row(WORLD, 'location', HARBOUR)?.founders ?? []).includes(ADA) && !!post?.ifMatch && post?.body === JSON.stringify({ add: [ADA] }), JSON.stringify(post));
    check(L('its undo is named'), (await board(page)).undo === 'Undo linking the Harbour and Ada', (await board(page)).undo);
    await page.click('.board-bar .undo');
    await idle(page);
    const rm = keel.log.filter((x) => x.path.endsWith('/links/founders'))[1];
    check(L('undo of a list’s add removes only that id'), !(keel.row(WORLD, 'location', HARBOUR)?.founders ?? []).includes(ADA) && rm?.body === JSON.stringify({ remove: [ADA] }), rm?.body);
    r = await linkFrom(page, AT.harbour, MILL);
    check(L('Location to Location offers five, on the start'), r.offers.length === 5 && r.offers.every((o) => o.holder === HARBOUR) && r.heads.join('|') === 'On the Harbour', JSON.stringify(r.offers.map((o) => o.field)));
    const dirBefore = await text(page, '.card .swap-dir');
    await page.click('.card .swap');
    await sleep(100);
    const dirAfter = await text(page, '.card .swap-dir');
    check(L('Swap shows the direction, from the element that holds the field'), dirBefore === 'the Harbour → the Mill' && dirAfter === 'the Mill → the Harbour', JSON.stringify({ dirBefore, dirAfter }));
    const sw = await page.evaluate(() => ({ heads: [...document.querySelectorAll('.card .offer-head')].map((h) => h.textContent), holders: [...document.querySelectorAll('.card .offer')].map((b) => b.getAttribute('data-holder')) }));
    check(L('Swap writes them on the other end'), sw.heads.join('|') === 'On the Mill' && sw.holders.length === 5 && sw.holders.every((h) => h === MILL), JSON.stringify(sw));
    await page.click(`.card .offer[data-field="parent_location"]`);
    await idle(page);
    check(L('a swapped link is written on the other end'), keel.row(WORLD, 'location', MILL)?.parent_location === HARBOUR && !keel.row(WORLD, 'location', HARBOUR)?.parent_location);
    await snap('linked');
    check(L('link: no console errors'), errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });

  // more. Construct with Location's filter; Law with Species (no Relation); Character with Creature (a
  // Relation made, said); a proposed target's mark and its line kept once landed; a 412 on a link write;
  // an off-centre grab still moving a Pin.
  await part('more', async () => {
    const { ctx, page, keel, errors } = await session();
    await open(page);
    let r = await linkFrom(page, AT.lamp, HARBOUR);
    const hasFilter = (await page.locator('.card .offer-filter').count()) === 1;
    check(L('Construct with Location: nine offers and a filter'), r.offers.length === 9 && hasFilter, String(r.offers.length));
    await page.fill('.card .offer-filter', 'methods');
    await sleep(100);
    const left = await page.locator('.card .offer').count();
    check(L('the offer filter narrows them'), left > 0 && left < 9, String(left));
    await page.click('.card .link-cancel');
    r = await linkFrom(page, AT.tithe, OTTERS);
    check(L('Law with Species: no link and no Relation, said'), (await text(page, '.card .link-none')) === 'A Law and a Species cannot be linked here.' && (await page.locator('.card .make-relation').count()) === 0, await text(page, '.card .link-none'));
    await page.click('.card .link-cancel');
    r = await linkFrom(page, AT.ben, CAT);
    const none = await text(page, '.card .link-none');
    const dflt = await page.inputValue('.card .relation-name');
    check(L('Character with Creature: no link; Make a Relation with its name filled'), none === 'A Character and a Creature share no link.' && dflt === 'Ben and the Cat', JSON.stringify({ none, dflt }));
    await page.click('.card .make-relation');
    await idle(page);
    const rel = keel.rows(WORLD, 'relation')[0];
    check(L('one Relation made, each into its type’s list, said, not placed'), rel?.name === 'Ben and the Cat' && JSON.stringify(rel?.characters) === JSON.stringify([BEN]) && JSON.stringify(rel?.creatures) === JSON.stringify([CAT]) && (await board(page)).status === 'The Relation Ben and the Cat was made. Relations are not drawn on this map. Take it out of the world in Atlas.' && !keel.rows(WORLD, 'pin').some((p) => p.element_id === rel?.id), JSON.stringify(rel));
    r = await linkFrom(page, AT.ben, SHOAL);
    const prop = r.offers.find((o) => o.holder === BEN);
    check(L('a proposed target is marked in the offer'), !!prop && prop.marks.includes('Proposed by an AI seat, not yet accepted: the link goes if it is declined.'), JSON.stringify(prop?.marks));
    await page.click(`.card .offer[data-holder="${BEN}"][data-field="location"]`);
    await idle(page);
    const kept = (await page.evaluate(() => window.__mapper.lines())).some((l) => [l.a, l.b].includes(BEN) && [l.a, l.b].includes(SHOAL));
    check(L('a link to a proposed element lands and its line stays drawn'), keel.row(WORLD, 'character', BEN)?.location === SHOAL && kept);
    r = await linkFrom(page, AT.ben, HARBOUR);
    keel.patchDirect(WORLD, 'character', BEN, { description: 'changed elsewhere' });
    await page.click(`.card .offer[data-holder="${BEN}"][data-field="birthplace"]`);
    await idle(page);
    check(L('a 412 on a link write: refused, the row shown as it is now'), (await board(page)).status === elsewhere('Ben') && !keel.row(WORLD, 'character', BEN)?.birthplace, (await board(page)).status);
    // An off-centre grab (6 px from the middle, inside the pick) still moves the Pin: nothing of stage 1's move changed.
    await drag(page, AT.cat, { x: 1650, y: 450 }, 6);
    await idle(page);
    const cat = keel.rows(WORLD, 'pin').find((p) => p.element_id === CAT);
    check(L('an off-centre grab still moves a Pin'), !!cat && (cat.x !== AT.cat.x || cat.y !== AT.cat.y), JSON.stringify(cat && [cat.x, cat.y]));
    check(L('more: no console errors'), errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });

  // reload. A reload drops the sketches (the page asked first; page memory is gone after).
  await part('reload', async () => {
    const { ctx, page, errors } = await session();
    await open(page);
    // The leave guard, read as lane C found it can be read in both engines: a close that runs the
    // page's beforeunload (Playwright's Firefox raises no prompt on page.reload(), even for a bare page),
    // and a synthetic cancelable beforeunload, with a sketch and without one.
    const synthetic = () => page.evaluate(() => {
      const e = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    });
    const none = await synthetic();
    await newSketch(page, 'Kite');
    const held = await synthetic();
    check(L('the leave guard: a cancelable beforeunload is cancelled while a sketch stands, and not before'), held === true && none === false, JSON.stringify({ none, held }));
    const prompts = [];
    const onDialog = (d) => {
      prompts.push(d.type());
      d.dismiss().catch(() => {});
    };
    page.on('dialog', onDialog);
    await page.close({ runBeforeUnload: true });
    for (let i = 0; i < 40 && !prompts.length; i++) await sleep(100);
    await sleep(300);
    check(L('closing the page with a sketch asks first, and Stay keeps the page and its sketch'), prompts.includes('beforeunload') && !page.isClosed() && (await board(page))?.sketchCount === 1, JSON.stringify({ prompts, closed: page.isClosed() }));
    page.off('dialog', onDialog);
    page.on('dialog', (d) => d.accept().catch(() => {}));
    await page.reload({ waitUntil: 'load' }).catch(() => {});
    await open(page);
    check(L('a reload drops the sketches'), (await board(page))?.sketchCount === 0);
    check(L('reload: no console errors'), errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });
}

// Alone: node walk/board-link.mjs [chromium|firefox]
if (process.argv[1]?.replace(/\\/g, '/').endsWith('walk/board-link.mjs')) {
  const which = process.argv[2] === 'firefox' ? 'firefox' : 'chromium';
  const engine = which === 'firefox' ? firefox : chromium;
  const DIST = process.env.MAPPER_DIST ?? 'dist';
  const PORT = Number(process.env.MAPPER_PORT ?? 4301);
  const only = process.env.PARTS ? process.env.PARTS.split(',') : null;
  const site = await serve(DIST, PORT, '127.0.0.1', { drop: which === 'firefox' ? ['Cross-Origin-Opener-Policy'] : [] });
  const browser = await engine.launch();
  let checks = 0;
  const fails = [];
  const check = (label, ok, detail = '') => {
    checks++;
    if (process.env.SHOW) console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${which} ${label}${detail !== '' ? `: ${detail}` : ''}`);
    if (!ok) fails.push(`${which} ${label}${detail !== '' ? `: ${detail}` : ''}`);
  };
  const watchdog = setTimeout(() => {
    console.error('board-link: watchdog, 600 s');
    process.exit(2);
  }, 600_000);
  for (const [vp, opts] of [
    ['desk', { viewport: { width: 1440, height: 900 } }],
    ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 3, ...(which === 'chromium' ? { isMobile: true } : {}) }],
  ]) await boardLinkWalk({ browser, which, vp, opts, check, base: site.url, only });
  clearTimeout(watchdog);
  await browser.close();
  await site.close();
  console.log(`board-link ${which}: ${checks - fails.length} of ${checks} checks passed`);
  for (const f of fails) console.log(`  FAIL ${f}`);
  process.exit(fails.length ? 1 : 0);
}
