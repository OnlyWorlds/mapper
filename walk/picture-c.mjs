// Regions and lines on a map already in a world, played on the made-up world of walk/picture-a.mjs: drawn
// by presses and by a held button, named, their outline and their look changed, points caught by another
// region's, deleted, every act undone and done again, someone else's change met before a save and half way
// through one; and what a visitor and a phone are shown. No recording is needed.
//   npm run build && node walk/picture-c.mjs [chromium|webkit]     (both when neither is named)
// MAPPER_DIST, MAPPER_PORT, SHOW=1, PART=draw,snap and SHOTS=<folder> work as in walk/picture-a.mjs.
import { chromium, webkit } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { DESK, id, ISLE, LAYOUT, OWNER, pages, PHONE, PLAN, READER, sleep, TOWN, WORLD } from './picture-a.mjs';
import { serve } from './serve.mjs';

const FEN = id(60);
const LAPTOP = { viewport: { width: 1366, height: 650 } };
const NO = (status, code) => ({ status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: { code, message: 'x' } }) });
const LONG_LINE = 'Press to place points, or hold and draw.';

export async function zonesWalk({ browser, which, check: count, base, only = null, shots = null }) {
  if (shots) mkdirSync(shots, { recursive: true });
  const check = (label, ok, detail = '') => count(`${which} ${label}`, ok, detail);
  const { session, until, openMap, idle, text, at, nameNow, posts, pinOf, drag, drawn, room } = pages({ browser, which, base });
  const part = async (name, fn) => {
    if (only && !only.includes(name)) return;
    try {
      await fn();
    } catch (e) {
      check(`part ${name} ran to its end`, false, String(e?.stack ?? e).split('\n').slice(0, 12).join(' ').slice(0, 1200));
    }
  };
  const tool = (page) => page.evaluate(() => window.__mapper.tool);
  const line = (page) => text(page, '.tool-words');
  const move = async (page, x, y) => {
    const p = await at(page, x, y);
    await page.mouse.move(p.x, p.y);
    return p;
  };
  const click = async (page, x, y, o) => {
    const p = await move(page, x, y);
    await page.mouse.click(p.x, p.y, o);
  };
  const dragMap = async (page, a, b) => drag(page, await at(page, ...a), await at(page, ...b));
  const begin = async (page, shape = 'polygon') => {
    await page.click('.draw-press');
    await page.click(`.draw-row[data-shape="${shape}"]`);
  };
  /** The outline as the world has it, in its order. */
  const world = (keel, zone, map = ISLE) => keel.rows(WORLD, 'marker').filter((m) => m.zone === zone && m.map === map).sort((a, b) => a.order - b.order).map((m) => [m.x, m.y]);
  const page_ = (page, zone) => page.evaluate((z) => window.__mapper.outline(z), zone);
  const zoneNamed = (keel, name) => keel.rows(WORLD, 'zone').find((z) => z.name === name) ?? null;
  /** As good as there: a pointer lands on whole pixels, some map units apart. */
  const near = (a, b, d = 3.5) => a.length === b.length && a.every((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]) <= d);
  const selected = (page) => page.evaluate(() => window.__mapper.selection);
  const shot = async (page, name) => shots && (await page.screenshot({ path: `${shots}/${which}-${name}.png` }));
  const writes = (keel) => keel.log.filter((r) => !['GET', 'OPTIONS'].includes(r.m));
  const QUAD = [[700, 720], [900, 740], [960, 580], [780, 500]];
  /** A region drawn by presses, named and added. */
  const add = async (page, name, points = QUAD, shape = 'polygon') => {
    await begin(page, shape);
    for (const p of points) await click(page, ...p);
    await page.keyboard.press('Enter');
    await page.fill('.zf-name', name);
    await page.click('.zone-add');
    await idle(page);
    await until(page, () => window.__mapper.tool === null);
    await sleep(150);
  };
  const openCard = async (page, x, y) => {
    await click(page, x, y);
    await page.waitForSelector('.zone-card');
  };

  // draw (C1). Presses for points, through Pins, names and other regions; the first point closes; keys and buttons do the same.
  await part('draw', async () => {
    const { keel, ctx, page, errors } = await session(OWNER, LAPTOP);
    await openMap(page, ISLE, 'The Low Isles');
    await page.click('.draw-press');
    const rows = await page.evaluate(() => [...document.querySelectorAll('.draw-row')].map((r) => r.innerText.replace(/\s*\n\s*/g, ' | ')));
    check('C1 Draw opens two rows, a region and a line', rows.join(' / ') === 'A region / A line | a road, a river, a border', rows.join(' / '));
    await page.keyboard.press('Escape');
    check('C1 Escape shuts them, the keyboard back on Draw', (await page.locator('.draw-menu').isHidden()) && (await page.evaluate(() => document.activeElement?.textContent)) === 'Draw');
    await begin(page);
    check('C1 one line says what to do, Finish and Undo point rest', (await line(page)) === LONG_LINE && (await page.locator('.tool-finish').isDisabled()) && (await page.locator('.tool-undo-point').isDisabled()) && (await page.locator('.panel').isHidden()), await line(page));
    // Inside The Fen, on the Pin of Ada, on the name beside Windy Mill, then on open land.
    const name = await page.evaluate(() => window.__mapper.labels.find((l) => l.text === 'Windy Mill').rect);
    const canvas = await page.locator('canvas.surface-flat').boundingBox();
    await click(page, 500, 600);
    await click(page, 760, 660);
    await page.mouse.click(canvas.x + (name[0] + name[2]) / 2, canvas.y + (name[1] + name[3]) / 2);
    const three = await tool(page);
    check('C1 a press inside a region, on a Pin and on a name each places a point, and selects nothing', three?.points.length === 3 && near(three.points.slice(0, 2), [[500, 600], [760, 660]]) && (await selected(page)).length === 0 && (await page.locator('.card').isHidden()), JSON.stringify([three, await selected(page)]));
    check('C1 once it can close, the line says how', (await line(page)) === 'Press the first point to finish.' && (await page.locator('.tool-finish').isEnabled()), await line(page));
    // The map still moves: the wheel, the middle button, and the main one with Space held. No point is placed.
    const cam = () => page.evaluate(() => window.__mapper.camera);
    const c0 = await cam();
    const p = await move(page, 1000, 300);
    await page.mouse.wheel(0, -200);
    await sleep(100);
    const c1 = await cam();
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(p.x + 60, p.y + 20, { steps: 4 });
    await page.mouse.up({ button: 'middle' });
    const c2 = await cam();
    await page.keyboard.down('Space');
    await page.mouse.down();
    await page.mouse.move(p.x, p.y, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Space');
    const c3 = await cam();
    check('C1 the wheel, the middle button and Space held still move the map, and place nothing', c1.s > c0.s && Math.abs(c2.cx - c1.cx) > 5 && Math.abs(c3.cx - c2.cx) > 5 && (await tool(page)).points.length === 3, JSON.stringify([c0, c1, c2, c3]));
    await page.keyboard.press('Backspace');
    check('C1 Backspace takes back the last point', (await tool(page)).points.length === 2);
    await page.click('.tool-undo-point');
    check('C1 so does Undo point, and the keyboard stays with the map', (await tool(page)).points.length === 1 && (await page.evaluate(() => document.activeElement?.className)).includes('surface'));
    await page.keyboard.press('Escape');
    check('C1 Escape cancels: nothing written, the map selects again', (await tool(page)) === null && writes(keel).length === 0 && (await page.locator('.tool-row').isHidden()));
    await page.click('.zoom button >> nth=2');
    await sleep(200);
    await click(page, 500, 600);
    check('C1 after it a press selects the region under it', (await selected(page)).join() === `zone:${FEN}@${ISLE}`, (await selected(page)).join());
    // Four points, then the first one lit and pressed.
    await begin(page);
    for (const q of QUAD) await click(page, ...q);
    await move(page, 640, 620);
    await sleep(120);
    const first = await at(page, 700, 720);
    await page.mouse.move(first.x + 7, first.y + 5);
    const lit = await tool(page);
    await page.mouse.click(first.x + 7, first.y + 5);
    const done = await tool(page);
    check('C1 the first point lights where a press would close, and that press finishes with no fifth point', near([lit.light ?? [0, 0]], [[700, 720]]) && done?.k === 'naming' && near(done.points, QUAD), JSON.stringify([lit, done]));
    await page.fill('.zf-name', 'Thornmere');
    await page.fill('.zf-kind', 'Forest');
    await page.click('.zone-add');
    await idle(page);
    const z = zoneNamed(keel, 'Thornmere');
    const sent = writes(keel);
    check('C1 Add to the map writes one batch, the region first, its shape and its points in order', sent.length === 1 && sent[0].path === '/bulk/' && z?.shape === 'polygon' && z.supertype === 'Forest' && near(world(keel, z.id), QUAD) && keel.rows(WORLD, 'marker').filter((m) => m.zone === z.id).map((m) => m.order).join() === '0,100,200,300', JSON.stringify([posts(keel), z]));
    await sleep(200);
    check('C1 its card opens on the map', (await selected(page)).join() === `zone:${z.id}@${ISLE}` && (await text(page, '.zone-card .el-name'))?.startsWith('Thornmere') && (await text(page, '.zone-card .type')) === 'Region · 4 points', JSON.stringify([await selected(page), await text(page, '.zone-card .type')]));
    // A line, by the button; two points are enough, and its first point does not close it.
    await begin(page, 'line');
    await click(page, 300, 200);
    check('a line can finish from its second point', await page.locator('.tool-finish').isDisabled());
    await click(page, 700, 240);
    await click(page, 1100, 200);
    const ending = await line(page);
    await page.click('.tool-finish');
    await page.fill('.zf-name', 'Salt Road');
    await page.fill('.zf-kind', 'Road');
    await page.press('.zf-name', 'Enter');
    await idle(page);
    const r = zoneNamed(keel, 'Salt Road');
    check('C1 a line drawn is a line in the world, Enter in the name adds it', ending === 'Press Finish at the end of the line.' && r?.shape === 'line' && near(world(keel, r.id), [[300, 200], [700, 240], [1100, 200]]), JSON.stringify([ending, r]));
    check('the world is never told of it as a sketch or a Pin', writes(keel).every((w) => w.path === '/bulk/'), posts(keel).join());
    check('draw: no console errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });

  // still. The map stays where it is whatever comes and goes over it: what was under the pointer stays there.
  await part('still', async () => {
    const { ctx, page } = await session(OWNER, LAPTOP);
    await openMap(page, ISLE, 'The Low Isles');
    check('the line over the map counts regions, and names a Location by its own name', (await text(page, '.counts')) === '4 elements · 1 region · 3 link lines' && (await text(page, '.go-in-note p')) === 'A Location with a Map of its own opens on a double press.', JSON.stringify([await text(page, '.counts'), await text(page, '.go-in-note p')]));
    const stands = () => page.evaluate(() => [window.__mapper.pointOf(0, 0, 0), window.__mapper.pointOf(1600, 1000, 0)].flatMap((p) => [p.x, p.y]).map((n) => Math.round(n * 100) / 100).join());
    const was = await stands();
    const seen = {};
    const look = async (state) => {
      await sleep(250);
      seen[state] = await stands();
    };
    await begin(page);
    await look('drawing');
    // At the map's right edge, some of it under where the side card comes.
    for (const q of [[1250, 760], [1590, 760], [1590, 500], [1250, 500]]) await click(page, ...q);
    await look('with points');
    await page.keyboard.press('Enter');
    await look('the form');
    await page.fill('.zf-name', 'Thornmere');
    await page.click('.zone-add');
    await idle(page);
    await look('added, its card open');
    await page.click('.card .close');
    await look('the card closed');
    await openCard(page, 1450, 700);
    await look('the card opened');
    await page.click('.zone-reshape');
    await look('changing the outline');
    await page.click('.tool-cancel');
    await look('cancelled');
    await page.click('.zone-delete');
    await page.click('.zone-delete-yes');
    await idle(page);
    await look('deleted');
    await page.click('.board-bar .undo');
    await idle(page);
    await look('undone');
    await page.click('.go-in-known');
    await look('the first-time line put away');
    const moved = Object.entries(seen).filter(([, at]) => at !== was);
    check('the map neither moves nor changes its size when a line over it, the form or the card comes or goes', moved.length === 0 && Object.keys(seen).length === 11, JSON.stringify([was, moved]));
    // The same with the side card over part of the map.
    await page.keyboard.press('Escape');
    await page.click('.zoom button >> nth=0');
    await page.click('.zoom button >> nth=0');
    await sleep(250);
    const near_ = await stands();
    await begin(page);
    for (const q of [[1000, 250], [1200, 250], [1200, 400], [1000, 400]]) await page.mouse.click(...q);
    await page.mouse.click(1000, 250);
    await sleep(250);
    const formed = await stands();
    const naming = (await tool(page))?.k;
    await page.click('.zone-discard');
    await page.click('.zone-ask .danger');
    await sleep(250);
    check('nor when the closing press brings the form over the region, nor on Discard', naming === 'naming' && formed === near_ && (await stands()) === near_, JSON.stringify([naming, near_, formed, await stands()]));
    await ctx.close();
  });

  // where. Not on a layout, not for a reader, not on a phone; on a plan as on a picture.
  await part('where', async () => {
    const o = await session(OWNER, DESK);
    await openMap(o.page, LAYOUT, 'By kin');
    const layout = await o.page.locator('.draw-press').count();
    await o.page.goBack();
    await o.page.waitForSelector('.world-page .map-row');
    await openMap(o.page, PLAN, 'Cellar plan');
    await add(o.page, 'Cold store', [[200, 200], [500, 200], [500, 500]]);
    check('a plan takes a region, a layout has no such press', layout === 0 && zoneNamed(o.keel, 'Cold store') !== null);
    await o.ctx.close();
    const r = await session(READER, DESK, { mod: (rows) => { Object.assign(rows.zone[0], { atlas_color: '#c93a34', atlas_opacity: 0.8 }); } });
    await openMap(r.page, ISLE, 'The Low Isles');
    const [red, green, blue] = (await drawn(r.page, 560, 555)).split(',').map(Number);
    await click(r.page, 560, 555);
    await sleep(150);
    check('C5 a reader sees the colour and the opacity it was given, and has nothing to change it with', red > 165 && green < 100 && blue < 95 && (await r.page.locator('.draw-press, .zone-card').count()) === 0 && (await r.page.locator('.card').innerText()).includes('Region · 4 points') && writes(r.keel).length === 0, JSON.stringify([red, green, blue, await r.page.locator('.card').innerText()]));
    check('C5 a reader can turn the names off too', (await r.page.evaluate(() => window.__mapper.zoneNames.length)) === 1 && (await r.page.locator('.names-toggle').isVisible()));
    await r.ctx.close();
    const p = await session(OWNER, PHONE);
    await openMap(p.page, ISLE, 'The Low Isles');
    const open = await room(p.page);
    const press = await p.page.locator('.draw-press').isVisible();
    const fen = await at(p.page, 540, 560);
    await p.page.touchscreen.tap(fen.x, fen.y);
    await sleep(400);
    const card = await p.page.locator('.card').innerText();
    if (shots) await shot(p.page, 'phone-390-region-selected');
    check('on a phone there is no Draw, the card reads and says where to change it, and the map keeps its room', !press && /Region/.test(card) && card.includes('Its name, look and outline can be changed at a computer.') && (await p.page.locator('.zone-card').count()) === 0 && open.clear >= 0.7 && open.rows === 1 && open.cut.length === 0, JSON.stringify([press, card, open]));
    await p.page.click('.card .close');
    await p.page.tap('.list-toggle');
    await p.page.tap('.maplist .names-toggle');
    check('on a phone the names are turned off from the List', (await p.page.evaluate(() => window.__mapper.zoneNames.length)) === 0);
    await p.ctx.close();
  });

  // trace (C2). A held button draws, smoothed to at most 60 points a stroke.
  await part('trace', async () => {
    const { keel, ctx, page } = await session(OWNER, DESK);
    await openMap(page, ISLE, 'The Low Isles');
    await begin(page);
    const c = await at(page, 800, 480);
    const on = (i, n) => [c.x + 170 * Math.cos((i / n) * 2 * Math.PI) + 2 * Math.sin(i * 1.7), c.y + 130 * Math.sin((i / n) * 2 * Math.PI) + 2 * Math.cos(i * 2.3)];
    await page.mouse.move(...on(0, 240));
    await page.mouse.down();
    for (let i = 1; i <= 240; i++) await page.mouse.move(...on(i, 240));
    const half = await tool(page);
    await page.mouse.up();
    const t = await tool(page);
    check('C2 a region traced round and back to its start is done at the end of the stroke, in at most 60 points', half.k === 'drawing' && t?.k === 'naming' && t.points.length > 8 && t.points.length <= 60, JSON.stringify([t?.k, t?.points.length]));
    const s = await page.evaluate(() => window.__mapper.camera.s);
    const off = Math.max(...t.points.map(([x, y]) => Math.abs(Math.hypot((x - 800) * s / 170, (y - 480) * s / 130) - 1)));
    check('C2 its points lie on what the hand drew', off < 0.06, String(off));
    // The question before what was drawn is dropped, and its other answer.
    await page.click('.zone-discard');
    const asked = await text(page, '.discard-ask p');
    await page.click('.discard-no');
    const kept = (await tool(page))?.k;
    await page.keyboard.press('Escape');
    await page.click('.discard-yes');
    check('Discard asks once, and drops it', asked === `Discard this region and its ${t.points.length} points?` && kept === 'naming' && (await tool(page)) === null && writes(keel).length === 0, JSON.stringify([asked, kept]));
    // Pressed points, then a stroke, then a point: Undo point takes the stroke whole.
    await begin(page, 'line');
    await click(page, 300, 200);
    const a = await at(page, 300, 200);
    const b = await at(page, 700, 260);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let i = 1; i <= 40; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / 40, a.y + ((b.y - a.y) * i) / 40 + 12 * Math.sin(i / 4));
    await page.mouse.up();
    const long = (await tool(page)).points.length;
    await page.keyboard.press('Backspace');
    check('C2 a stroke goes on from the last point, and one Undo point takes it back whole', long > 3 && (await tool(page)).points.length === 1, String(long));
    await page.keyboard.press('Escape');
    await ctx.close();
  });

  // shape (C3). Points moved, added and taken out, never below the fewest; the whole moved, its form kept at the edge.
  await part('shape', async () => {
    const { keel, ctx, page, errors } = await session(OWNER, LAPTOP);
    await openMap(page, ISLE, 'The Low Isles');
    await add(page, 'Thornmere');
    const z = zoneNamed(keel, 'Thornmere').id;
    keel.log.length = 0;
    await page.click('.zone-reshape');
    await sleep(150);
    check('C3 the outline’s own line and presses, Remove point at rest with none chosen', (await line(page)) === 'Drag a point to move it, or a small one to add a point.' && (await page.locator('.tool-remove').isDisabled()) && (await tool(page)).points.length === 4);
    await dragMap(page, QUAD[2], [1020, 620]);
    const moved = (await tool(page)).points;
    check('C3 a point dragged is moved', near(moved, [QUAD[0], QUAD[1], [1020, 620], QUAD[3]]), JSON.stringify(moved));
    const mid = [(QUAD[0][0] + QUAD[1][0]) / 2, (QUAD[0][1] + QUAD[1][1]) / 2];
    await dragMap(page, mid, [810, 820]);
    const five = await tool(page);
    check('C3 the handle at an edge’s middle, dragged, adds a point there', five.points.length === 5 && near([five.points[1]], [[810, 820]]) && five.chosen === 1, JSON.stringify(five));
    const m2 = [(QUAD[3][0] + QUAD[0][0]) / 2, (QUAD[3][1] + QUAD[0][1]) / 2];
    await click(page, ...m2);
    const six = await tool(page);
    check('C3 pressed, it adds one on the edge itself', six.points.length === 6 && near([six.points[5]], [m2]), JSON.stringify(six));
    for (let i = 0; i < 2; i++) {
      await page.keyboard.press('Control+z');
    }
    const back = (await tool(page)).points.length;
    await page.click('.tool-redo');
    check('C3 Undo and Redo step through the changes here, and write nothing', back === 4 && (await tool(page)).points.length === 5 && writes(keel).length === 0, String(back));
    // Down to three, and no further.
    const removeAt = async (i, how) => {
      const q = (await tool(page)).points[i];
      await click(page, ...q);
      if (how === 'key') await page.keyboard.press('Delete');
      else await page.click('.tool-remove');
    };
    await removeAt(1, 'key');
    await removeAt(0, 'press');
    const three = (await tool(page)).points.length;
    const q = (await tool(page)).points[0];
    await click(page, ...q);
    const rests = await page.locator('.tool-remove').isDisabled();
    await page.keyboard.press('Delete');
    check('C3 a region never falls under three points: Remove point rests, and Delete does nothing', three === 3 && rests && (await tool(page)).points.length === 3 && writes(keel).length === 0);
    await page.click('.tool-cancel');
    await sleep(500);
    await page.click('.discard-yes');
    await sleep(150);
    check('C3 Cancel, once its question is answered, writes nothing and gives the card back', writes(keel).length === 0 && near(world(keel, z), QUAD) && near((await page_(page, z)).points, QUAD) && (await page.locator('.zone-card').isVisible()));
    // The whole shape, thrown far past the corner: it stops at the edge, its form as it was.
    await page.click('.zone-reshape');
    await dragWhole(page, 50, -30);
    const by = (await tool(page)).points.map(([x, y], i) => [x - 50, y + 30, ...QUAD[i]]);
    check('C3 the handle in the middle moves the whole by as far as it is dragged', by.every(([x, y, a, b]) => Math.hypot(x - a, y - b) <= 5), JSON.stringify(by));
    await dragWhole(page, 850, 730);
    const far = (await tool(page)).points;
    const form = (pts) => pts.map(([x, y]) => [x - pts[0][0], y - pts[0][1]]);
    check('C3 the whole shape stops at the map’s edge with its form kept', JSON.stringify(form(far)) === JSON.stringify(form(world(keel, z))) && Math.max(...far.map((f) => f[0])) === 1600 && Math.max(...far.map((f) => f[1])) === 1000, JSON.stringify(far));
    await page.keyboard.press('Enter');
    await idle(page);
    const sent = writes(keel);
    check('C3 Done writes it as patches, each tied to the seq just read, and no batch', sent.length === 4 && sent.every((w) => w.m === 'PATCH' && /^"\d+"$/.test(w.ifMatch ?? '')) && near(world(keel, z), far), JSON.stringify(sent.map((w) => [w.m, w.path, w.ifMatch])));
    check('the map draws it where it now is', near((await page_(page, z)).points, far));
    // A line keeps two.
    await page.keyboard.press('Escape');
    await add(page, 'Salt Road', [[300, 200], [700, 240], [1100, 200]], 'line');
    await page.click('.zone-reshape');
    await click(page, 700, 240);
    await page.keyboard.press('Delete');
    await click(page, 300, 200);
    await page.keyboard.press('Delete');
    check('C3 a line never falls under two points', (await tool(page)).points.length === 2);
    await page.keyboard.press('Escape');
    await page.click('.discard-yes');
    // Out and back on itself: the handle pressed says which edge takes the point.
    await page.keyboard.press('Escape');
    await add(page, 'Dead end', [[300, 120], [700, 120], [400, 120]], 'line');
    await page.click('.zone-reshape');
    await click(page, 550, 120);
    const folded = (await tool(page)).points;
    check('C3 on a line that runs back over itself the point goes on the edge whose handle was pressed', folded.length === 4 && near([folded[2]], [[550, 120]]), JSON.stringify(folded));
    await page.keyboard.press('Escape');
    check('shape: no console errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });

  /** Drag the handle that moves the whole shape by so many map units. */
  async function dragWhole(page, dx, dy) {
    const [x, y] = (await tool(page)).centre;
    const c = await page.locator('canvas.surface-flat').boundingBox();
    const k = await page.evaluate(() => window.__mapper.camera.s);
    await drag(page, { x: c.x + x, y: c.y + y }, { x: c.x + x + dx * k, y: c.y + y - dy * k });
  }

  // undo (C4). Every finished change, whatever it was, one press each; and done again.
  await part('undo', async () => {
    const { keel, ctx, page } = await session(OWNER, DESK);
    await openMap(page, ISLE, 'The Low Isles');
    const undo = async () => { await page.keyboard.press('Control+z'); await idle(page); await sleep(60); };
    const redo = async () => { await page.keyboard.press('Control+Shift+z'); await idle(page); await sleep(60); };
    await add(page, 'Thornmere');
    const z = zoneNamed(keel, 'Thornmere').id;
    await page.fill('.zf-name', 'Thornwood');
    await page.press('.zf-name', 'Enter');
    await idle(page);
    await page.click('.zone-reshape');
    await dragMap(page, QUAD[2], [1020, 620]);
    await page.click('.tool-done');
    await idle(page);
    const outline = world(keel, z);
    await page.keyboard.press('Escape');
    await dragMap(page, [620, 420], [640, 300]);
    await idle(page);
    const mill = pinOf(keel, ISLE, id(42));
    await openCard(page, 820, 620);
    await page.click('.zone-delete');
    await page.click('.zone-delete-yes');
    await idle(page);
    check('C4 deleted: the region and its points are gone', keel.row(WORLD, 'zone', z) === null && world(keel, z).length === 0 && (await page_(page, z)) === null && (await text(page, '.board-bar .undo')) === 'Undo deleting Thornwood', await text(page, '.board-bar .undo'));
    await undo();
    check('C4 Undo brings a deleted region back under its own ids', keel.row(WORLD, 'zone', z)?.name === 'Thornwood' && near(world(keel, z), outline) && near((await page_(page, z)).points, outline));
    await undo();
    check('C4 the next press takes back the Pin’s move, on the same list', pinOf(keel, ISLE, id(42)).x === 620 && mill.x !== 620);
    await undo();
    check('C4 then the outline', near(world(keel, z), QUAD));
    await undo();
    check('C4 then the name', keel.row(WORLD, 'zone', z).name === 'Thornmere');
    await undo();
    check('C4 then the drawing itself', keel.row(WORLD, 'zone', z) === null && world(keel, z).length === 0 && (await page.locator('.board-bar .undo').isHidden()));
    const words = [];
    for (let i = 0; i < 4; i++) {
      words.push(await text(page, '.board-bar .redo'));
      await redo();
    }
    check('C4 Redo does each again, in the order they were made', words.join(' / ') === 'Redo drawing Thornmere / Redo renaming Thornmere / Redo changing the outline of Thornwood / Redo deleting Thornwood' && keel.row(WORLD, 'zone', z) === null && (await page.locator('.board-bar .redo').isHidden()), words.join(' / '));
    await undo();
    check('C4 and it all stands as it did', near(world(keel, z), outline) && keel.row(WORLD, 'zone', z).name === 'Thornwood');
    await ctx.close();
  });

  // look (C5). The name, the kind, the colour and the opacity; the name on the map where it fits, and off.
  await part('look', async () => {
    // Clear of every Pin and its name.
    const OPEN = [[880, 780], [1160, 780], [1160, 610], [880, 610]];
    const { keel, ctx, page, errors } = await session(OWNER, LAPTOP, { mod: (rows) => {
      rows.zone.push({ id: id(61), name: 'Old March', shape: 'polygon', supertype: 'March' }, { id: id(62), name: 'New March', shape: 'polygon', supertype: 'March' }, { id: id(64), name: 'Gullstone', shape: 'polygon' });
      rows.zone.push({ id: id(65), name: 'Causeway', shape: 'line', atlas_color: '#c93a34', atlas_opacity: 0.1 });
      [[300, 150], [900, 150]].forEach(([x, y], i) => rows.marker.push({ id: id(95 + i), name: '', map: ISLE, zone: id(65), x, y, order: i }));
      // Alone in open sea, and narrower than its name until the map is brought near.
      [[1440, 880], [1500, 880], [1500, 940], [1440, 940]].forEach(([x, y], i) => rows.marker.push({ id: id(90 + i), name: '', map: ISLE, zone: id(64), x, y, order: i }));
    } });
    await openMap(page, ISLE, 'The Low Isles');
    await begin(page);
    for (const q of OPEN) await click(page, ...q);
    await page.keyboard.press('Enter');
    const rests = await page.locator('.zone-add').isDisabled();
    await until(page, () => document.querySelector('.zone-form datalist')?.options[0]?.value === 'March');
    const kinds = await page.evaluate(() => [...document.querySelector('.zone-form datalist').options].map((o) => o.value));
    check('C5 Add rests until there is a name; Kind offers this world’s kinds, then the words with a tone', rests && kinds[0] === 'March' && kinds.includes('River') && kinds.includes('Border') && (await line(page)) === 'Name the region to add it to the map.', JSON.stringify([rests, kinds.slice(0, 4)]));
    await page.fill('.zf-name', '  ');
    check('C5 a name of spaces is none', await page.locator('.zone-add').isDisabled());
    const swatches = await page.evaluate(() => [...document.querySelectorAll('.zone-form .swatches > *')].map((b) => b.getAttribute('aria-label') ?? b.firstChild.getAttribute('aria-label')));
    check('C5 the colour of its kind first, eight swatches, then any', swatches.length === 10 && swatches[0] === 'The colour of its kind' && swatches[9] === 'Any colour', swatches.join());
    await page.fill('.zf-name', 'Thornmere');
    await page.click('.zone-form .swatch[aria-label="Purple"]');
    await page.click('.zone-add');
    await idle(page);
    const z = zoneNamed(keel, 'Thornmere');
    check('C5 the colour chosen is the region’s own, and no opacity is written that nobody set', z?.atlas_color === '#8a58c4' && !('atlas_opacity' in z) && !('supertype' in z), JSON.stringify(z));
    await sleep(200);
    const names = () => page.evaluate(() => window.__mapper.zoneNames.map((n) => n.text).sort());
    check('C5 its name stands on the map', (await names()).join() === 'Causeway,The Fen,Thornmere', (await names()).join());
    await page.click('.zoom button >> nth=1');
    await page.click('.zoom button >> nth=1');
    await page.click('.zoom button >> nth=1');
    await sleep(400);
    check('C5 zoomed out, neither region’s name fits, and neither is drawn', (await names()).every((n) => n === 'Causeway'), (await names()).join());
    await page.click('.zoom button >> nth=2');
    await sleep(400);
    const far = await names();
    const gull = await at(page, 1470, 910);
    await page.mouse.move(gull.x, gull.y);
    for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -200);
    await sleep(500);
    check('C5 a region narrower than its name has none on the map, and has it once the map is near', !far.includes('Gullstone') && (await names()).includes('Gullstone'), JSON.stringify([far, await names()]));
    await page.click('.zoom button >> nth=2');
    await sleep(400);
    const back = (await names()).join();
    await page.click('.names-toggle');
    await sleep(100);
    const off = await names();
    await page.click('.names-toggle');
    await sleep(100);
    check('C5 one press beside Links turns the names off, and on', back === 'Causeway,The Fen,Thornmere' && off.length === 0 && (await names()).length === 3 && (await page.evaluate(() => { const b = [...document.querySelectorAll('.tools button')].map((e) => e.textContent); return b.indexOf('Region names') - b.indexOf('Links'); })) === 1);
    // A Pin put where the name stands: the Pin's name wins.
    const spot = await page.evaluate(() => { const n = window.__mapper.zoneNames.find((q) => q.text === 'Thornmere'); return [n.x, n.y]; });
    const w = await page.evaluate(() => { const n = window.__mapper.zoneNames.find((q) => q.text === 'Thornmere').rect; return (n[2] - n[0]) / 2 + 20; });
    const s = await page.evaluate(() => window.__mapper.camera.s);
    keel.patchDirect(WORLD, 'pin', id(102), { x: Math.round(spot[0] - w / s), y: Math.round(spot[1]) });
    await page.keyboard.press('Escape');
    await page.goBack();
    await page.waitForSelector('.world-page .map-row');
    await page.reload();
    await page.fill('#world-key', OWNER);
    await page.click('.key-form .open-key');
    await page.fill('#world-pin', '2468');
    await page.click('.key-form .open-pin');
    await page.waitForSelector('.world-page .map-row');
    await openMap(page, ISLE, 'The Low Isles');
    await sleep(300);
    const meet = await page.evaluate(() => ({ pins: window.__mapper.labels.map((l) => l.text), zones: window.__mapper.zoneNames.map((n) => n.text) }));
    const name = await page.evaluate(() => { const v = window.__mapper; const z = v.zoneNames.find((q) => q.text === 'Thornmere'); const p = v.labels.find((l) => l.text === 'Ada').rect; return z && { y: z.y, clear: v.labels.every(({ rect: r }) => r[0] >= z.rect[2] || r[2] <= z.rect[0] || r[1] >= z.rect[3] || r[3] <= z.rect[1]), beside: p[0] < z.rect[2] && p[2] > z.rect[0] }; });
    check('C5 where a Pin’s name and a region’s meet, the Pin’s stands, and the region’s a line or two above or below it', meet.pins.includes('Ada') && !!name && name.clear && name.beside && Math.abs(name.y - spot[1]) * s > 10 && Math.abs(name.y - spot[1]) * s < 40, JSON.stringify([meet, name, spot]));
    // The card: each changed in place, saved when left.
    keel.log.length = 0;
    await openCard(page, 900, 630);
    await page.fill('.zf-name', 'Thornwood');
    await page.press('.zf-name', 'Tab');
    await page.keyboard.type('Wood');
    await idle(page);
    const typing = await page.evaluate(() => [document.activeElement?.className, document.activeElement?.value]);
    await page.press('.zf-kind', 'Tab');
    await page.click('.zone-card .swatch[aria-label="Red"]');
    const bar = await page.locator('.zf-opacity').boundingBox();
    await page.mouse.click(bar.x + bar.width * 0.8, bar.y + bar.height / 2);
    await idle(page);
    const now = keel.row(WORLD, 'zone', z.id);
    check('C5 on the card each is saved when it is left, and a field being typed in keeps its words and the keyboard', now.name === 'Thornwood' && now.supertype === 'Wood' && now.atlas_color === '#c93a34' && now.atlas_opacity > 0.7 && now.atlas_opacity < 0.9 && typing.join() === 'zf-kind,Wood' && writes(keel).length === 4 && writes(keel).every((r) => r.m === 'PATCH' && !!r.ifMatch), JSON.stringify([now, typing, posts(keel)]));
    await page.keyboard.press('Escape');
    await sleep(200);
    const [red, green] = (await drawn(page, 900, 630)).split(',').map(Number);
    check('C5 the map draws the new colour at its new strength', red > 165 && green < 100, `${red},${green}`);
    await openCard(page, 900, 630);
    await page.fill('.zf-name', '');
    await page.press('.zf-name', 'Tab');
    await sleep(150);
    check('C5 an empty name is not saved: the old one stays', (await page.inputValue('.zf-name')) === 'Thornwood' && keel.row(WORLD, 'zone', z.id).name === 'Thornwood');
    await page.fill('.zf-name', 'Half typ');
    await page.press('.zf-name', 'Escape');
    check('C5 Escape in a field gives back what was there', (await page.inputValue('.zf-name')) === 'Thornwood' && (await page.locator('.zone-card').isVisible()));
    await page.click('.zone-card .swatch-own');
    await idle(page);
    check('C5 the colour of its kind again: its own is taken off', keel.row(WORLD, 'zone', z.id).atlas_color === null);
    // A line: no opacity to give, and one another tool wrote is neither drawn nor touched.
    await page.keyboard.press('Escape');
    // The reddest pixel across it, clear of its name, which stands at its middle.
    const across = await Promise.all([-2, -1, 0, 1, 2].map((d) => drawn(page, 380, 150, 0, d)));
    const strong = across.map((c) => c.split(',').map(Number)).sort((a, b) => b[0] - b[1] - a[0] + a[1])[0];
    await openCard(page, 600, 150);
    const offered = await page.evaluate(() => ({ opacity: document.querySelectorAll('.zone-card .zf-opacity').length, labels: [...document.querySelectorAll('.zone-card .zf label, .zone-card .zf-label')].map((l) => l.firstChild.textContent.trim()) }));
    await page.fill('.zf-name', 'Tide Road');
    await page.press('.zf-name', 'Enter');
    await idle(page);
    check('C5 a line’s card has a name, a kind, a colour and its dates, and no opacity; one it holds is not drawn and is left alone', strong[0] > strong[1] + 60 && offered.opacity === 0 && offered.labels.join() === 'Name,Kind,Colour,From,Until' && keel.row(WORLD, 'zone', id(65)).atlas_opacity === 0.1 && keel.row(WORLD, 'zone', id(65)).name === 'Tide Road', JSON.stringify([strong, offered]));
    check('look: no console errors', errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });

  // snap (C6). A point near another region's point lands on it, placed or dragged; Alt lets it go free.
  await part('snap', async () => {
    const { keel, ctx, page } = await session(OWNER, LAPTOP);
    await openMap(page, ISLE, 'The Low Isles');
    await begin(page);
    await click(page, 700, 760);
    const corner = await at(page, 570, 660);
    await page.mouse.move(corner.x + 6, corner.y + 5);
    await sleep(80);
    const lit = await tool(page);
    const said = await line(page);
    await page.mouse.click(corner.x + 6, corner.y + 5);
    const placed = (await tool(page)).points[1];
    check('C6 near another region’s point, that point lights and a press lands on it exactly', lit.light?.join() === '570,660' && placed.join() === '570,660', JSON.stringify([lit, placed]));
    check('C6 the line says so the first time, with how to let it go', said === 'This lands on a point of The Fen. Hold Alt to let it go free.', said);
    const low = await at(page, 570, 540);
    await page.mouse.move(low.x + 6, low.y + 5);
    await sleep(80);
    check('C6 and not the second time', (await tool(page)).light?.join() === '570,540' && (await line(page)) === LONG_LINE, await line(page));
    await page.keyboard.down('Alt');
    await sleep(60);
    const dark = (await tool(page)).light;
    await page.mouse.click(low.x + 6, low.y + 5);
    await page.keyboard.up('Alt');
    const free = (await tool(page)).points[2];
    check('C6 with Alt held it is not lit and lands where it is', dark === null && free.join() !== '570,540' && Math.hypot(free[0] - 570, free[1] - 540) > 5, JSON.stringify([dark, free]));
    await page.keyboard.press('Enter');
    await page.fill('.zf-name', 'Fenside');
    await page.click('.zone-add');
    await idle(page);
    const z = zoneNamed(keel, 'Fenside').id;
    await sleep(150);
    await page.click('.zone-reshape');
    const a = await at(page, ...free);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(a.x + 30, a.y + 20, { steps: 4 });
    await page.mouse.move(low.x + 4, low.y - 6, { steps: 4 });
    const held = await tool(page);
    await page.mouse.up();
    await page.keyboard.press('Enter');
    await idle(page);
    check('C6 a point dragged near it lands on it too, and the two borders share both points', held.light?.join() === '570,540' && world(keel, z).map(String).includes('570,540') && world(keel, z).map(String).includes('570,660'), JSON.stringify([held, world(keel, z)]));
    check('C6 the other region is not touched', near(world(keel, FEN), [[430, 540], [570, 540], [570, 660], [430, 660]], 0));
    check('C6 that it was said is kept on this device, and nothing else of it', (await page.evaluate(() => Object.keys(localStorage).sort().join())) === 'mapper:snap-said', await page.evaluate(() => Object.keys(localStorage).join()));
    await ctx.close();
  });

  // delete (C7). One question, saying how many points go and where the region stays.
  await part('delete', async () => {
    const elsewhere = (rows) => [[100, 100], [300, 100], [300, 300]].forEach(([x, y], i) => rows.marker.push({ id: id(80 + i), name: '', map: TOWN, zone: FEN, x, y, order: i }));
    const { keel, ctx, page } = await session(OWNER, LAPTOP, { mod: elsewhere });
    await openMap(page, ISLE, 'The Low Isles');
    await openCard(page, 440, 550);
    await page.click('.zone-delete');
    await page.waitForSelector('.zone-delete-yes');
    const asked = await text(page, '#zone-delete-q');
    check('C7 a region on another map too: the question says what goes here and that it stays there', asked === 'Delete The Fen from this map, with its 4 points here? The region stays on its other map.' && writes(keel).length === 0, asked);
    await page.click('.zone-delete-no');
    check('C7 Cancel deletes nothing', writes(keel).length === 0 && (await page.locator('.zone-delete').isVisible()));
    await page.click('.zone-delete');
    await page.click('.zone-delete-yes');
    await idle(page);
    check('C7 only this map’s points go, and the region stays on the other', world(keel, FEN).length === 0 && world(keel, FEN, TOWN).length === 3 && keel.row(WORLD, 'zone', FEN) !== null && (await page_(page, FEN)) === null, JSON.stringify(posts(keel)));
    await ctx.close();
    const s = await session(OWNER, LAPTOP);
    await openMap(s.page, ISLE, 'The Low Isles');
    await openCard(s.page, 440, 550);
    await s.page.locator('canvas.surface-flat').focus();
    await s.page.keyboard.press('Delete');
    await s.page.waitForSelector('.zone-delete-yes');
    const q = await text(s.page, '#zone-delete-q');
    await s.page.keyboard.press('Enter');
    await idle(s.page);
    check('C7 with nothing linked to it, the question says nothing of links', !/link/.test(q), q);
    check('C7 on this map alone: asked once, then its points go before it, and nothing is left behind', q === 'Delete The Fen and its 4 points?' && s.keel.rows(WORLD, 'marker').length === 0 && s.keel.row(WORLD, 'zone', FEN) === null && posts(s.keel).map((w) => w.split('/')[1]).join() === 'marker,marker,marker,marker,zone', JSON.stringify([q, posts(s.keel)]));
    await s.ctx.close();
  });

  // What links to it goes with it: the question counts it, and a link put there after the question stops the delete.
  await part('delete-links', async () => {
    const { keel, ctx, page } = await session(OWNER, LAPTOP, { mod: (rows) => void (rows.location[2].zone = FEN) });
    await openMap(page, ISLE, 'The Low Isles');
    await openCard(page, 440, 550);
    const asks = async () => {
      await page.click('.zone-delete');
      await page.waitForSelector('.zone-delete-yes');
      return text(page, '#zone-delete-q');
    };
    const one = await asks();
    check('S3 one element links to it: the question says so, before anything is written', one === 'Delete The Fen and its 4 points? 1 element links to it; that link goes with it.' && writes(keel).length === 0, one);
    const said = await page.evaluate(() => { const e = document.querySelector('#zone-delete-q'); const p = document.querySelector('.panel'); return [e.scrollWidth <= e.clientWidth, p.scrollWidth <= p.clientWidth]; });
    check('S3 the longer question stays inside the card', said.every(Boolean), said.join());
    keel.patchDirect(WORLD, 'pin', id(110), { element_type: 'zone', element_id: FEN });
    await page.click('.zone-delete-yes');
    await idle(page);
    check('S3 linked by somebody after the question: nothing goes, and it is said', writes(keel).length === 0 && keel.row(WORLD, 'zone', FEN) !== null && (await text(page, '.board-status')).startsWith('The Fen was not deleted: 1 more element links to it now.'), await text(page, '.board-status'));
    await openCard(page, 440, 550);
    const two = await asks();
    await page.click('.zone-delete-yes');
    await idle(page);
    check('S3 asked again, it counts both, and then it goes', two === 'Delete The Fen and its 4 points? 2 elements link to it; those links go with it.' && keel.row(WORLD, 'zone', FEN) === null, two);
    await page.click('.board-bar .undo');
    await idle(page);
    check('S3 after Undo the page says how many links did not come back', keel.row(WORLD, 'zone', FEN) !== null && (await text(page, '.board-status')).startsWith('The Fen is back. 2 links to it did not come back.'), await text(page, '.board-status'));
    await ctx.close();
  });

  // meanwhile (C8). Someone else changed it: nothing of theirs is written over, it is said, and shown as it is.
  await part('meanwhile', async () => {
    const { keel, ctx, page } = await session(OWNER, LAPTOP);
    await openMap(page, ISLE, 'The Low Isles');
    await add(page, 'Thornmere');
    const z = zoneNamed(keel, 'Thornmere').id;
    const markers = () => keel.rows(WORLD, 'marker').filter((m) => m.zone === z).sort((a, b) => a.order - b.order);
    await page.click('.zone-reshape');
    await dragMap(page, QUAD[0], [660, 780]);
    keel.patchDirect(WORLD, 'marker', markers()[2].id, { x: 1100, y: 400 });
    keel.log.length = 0;
    await page.click('.tool-done');
    await idle(page);
    const theirs = [QUAD[0], QUAD[1], [1100, 400], QUAD[3]];
    check('C8 changed before Done: nothing is sent, it is said, and the map shows it as it is now', writes(keel).length === 0 && near(world(keel, z), theirs) && near((await page_(page, z)).points, theirs) && /Thornmere was changed somewhere else/.test((await text(page, '.board-status')) ?? ''), JSON.stringify([posts(keel), await text(page, '.board-status')]));
    // Half way: the third of four patches meets a point someone has just moved.
    await page.keyboard.press('Escape');
    await openCard(page, 860, 600);
    await page.click('.zone-reshape');
    await dragWhole(page, 40, 0);
    let n = 0;
    const third = markers()[2].id;
    keel.fault({ on: (r) => r.m === 'PATCH' && ++n === 2, then: () => { keel.patchDirect(WORLD, 'marker', third, { x: 1200, y: 300 }); return null; } });
    await page.keyboard.press('Enter');
    await idle(page);
    const after = world(keel, z);
    const words = await text(page, '.board-status');
    check('C8 changed half way: it stops there, theirs stands, and what of yours is in the world is said', after[2].join() === '1200,300' && near([after[0], after[3]], [[740, 720], QUAD[3]]) && /Someone changed Thornmere while your change was being saved/.test(words ?? '') && /2 of 4 moved points/.test(words ?? ''), JSON.stringify([after, words]));
    check('C8 and the map shows it as it is now', near((await page_(page, z)).points, after, 0));
    await page.click('.board-bar .undo');
    await idle(page);
    check('C8 Undo takes back your part and leaves theirs', near([world(keel, z)[0]], [QUAD[0]]) && world(keel, z)[2].join() === '1200,300', JSON.stringify(world(keel, z)));
    // An undo of a change someone has since written over.
    await page.keyboard.press('Escape');
    await openCard(page, 860, 620);
    await page.click('.zone-reshape');
    await dragMap(page, QUAD[0], [660, 780]);
    await page.keyboard.press('Enter');
    await idle(page);
    keel.patchDirect(WORLD, 'marker', markers()[0].id, { x: 610, y: 800 });
    keel.log.length = 0;
    await page.click('.board-bar .undo');
    await idle(page);
    check('C8 Undo never writes over a newer change', writes(keel).length === 0 && world(keel, z)[0].join() === '610,800' && /was changed somewhere else/.test((await text(page, '.board-status')) ?? ''), JSON.stringify([posts(keel), world(keel, z)[0]]));
    await ctx.close();
  });

  // trouble. A connection that fails keeps what was drawn; a long save says how far it is; leaving asks.
  await part('trouble', async () => {
    const { keel, ctx, page } = await session(OWNER, LAPTOP, { mod: (rows) => {
      rows.zone.push({ id: id(63), name: 'Ringfort', shape: 'polygon' });
      for (let i = 0; i < 60; i++) rows.marker.push({ id: id(2000 + i), name: '', map: ISLE, zone: id(63), x: Math.round(1000 + 150 * Math.cos((i / 60) * 2 * Math.PI)), y: Math.round(300 + 120 * Math.sin((i / 60) * 2 * Math.PI)), order: i });
    } });
    await openMap(page, ISLE, 'The Low Isles');
    // Every answer and every read after it is lost, three times over.
    const off = () => { for (let i = 0; i < 8; i++) keel.fault({ on: (r) => r.m !== 'OPTIONS', then: 'drop' }); };
    await begin(page);
    for (const q of QUAD) await click(page, ...q);
    await page.keyboard.press('Enter');
    await page.fill('.zf-name', 'Thornmere');
    await sleep(500);
    off();
    await page.click('.zone-add');
    await until(page, () => !!document.querySelector('.board-status:not([hidden])'));
    const said = await text(page, '.board-status');
    keel.clearFaults();
    check('no connection: said in the house’s words, the form and the drawing kept', said?.startsWith('Could not save the region. Check your connection and try again.') && (await tool(page))?.k === 'naming' && zoneNamed(keel, 'Thornmere') === null, said);
    await page.click('.zone-add');
    await idle(page);
    await sleep(200);
    check('pressed again: one region, never two', keel.rows(WORLD, 'zone').filter((r) => r.name === 'Thornmere').length === 1 && (await tool(page)) === null);
    // Sixty points moved: more than twenty writes say how far they are, and the region takes no other act meanwhile.
    await page.keyboard.press('Escape');
    await openCard(page, 1000, 340);
    await page.click('.zone-reshape');
    await dragWhole(page, 30, 10);
    for (let i = 0; i < 6; i++) keel.fault({ on: (r) => r.m === 'PATCH', delayMs: 250 });
    await page.click('.tool-done');
    await until(page, () => /^Saving the outline, \d+ of 60$/.test(document.querySelector('.board-saving')?.textContent ?? ''));
    const during = await page.evaluate(() => ({ line: document.querySelector('.board-saving').textContent, rests: document.querySelector('.zone-reshape').disabled && document.querySelector('.zone-delete').disabled && document.querySelector('.zone-card .zf-name').disabled }));
    await idle(page);
    check('a long save says how far it is, and that region’s other presses rest until it ends', /^Saving the outline, \d+ of 60$/.test(during.line) && during.rests && (await page.locator('.board-saving').isHidden()) && (await page.locator('.zone-reshape').isEnabled()) && world(keel, id(63)).every(([x], i) => Math.abs(x - Math.round(1000 + 150 * Math.cos((i / 60) * 2 * Math.PI)) - 30) <= 3), JSON.stringify(during));
    // Leaving with a drawing on the map asks; Stay keeps it.
    await page.keyboard.press('Escape');
    await begin(page);
    for (const q of QUAD) await click(page, ...q);
    await page.click('button.back');
    await page.waitForSelector('#leave-words');
    const ask = await text(page, '#leave-words');
    await page.click('.leave-stay');
    const kept = (await tool(page))?.points.length;
    await page.click('button.back');
    await page.click('.leave-go');
    await page.waitForSelector('.world-page .map-row');
    check('leaving the map with a drawing on it asks first; Stay keeps it, Leave drops it', ask === 'The region you are drawing is not saved. If you leave now, it is lost.' && kept === 4 && (await nameNow(page)) === null, JSON.stringify([ask, kept]));
    // A key that no longer works ends a region's act as it ends a Pin's.
    await openMap(page, ISLE, 'The Low Isles');
    keel.fault({ on: (r) => r.path === '/bulk/', then: NO(401, 'key_revoked') });
    await begin(page);
    for (const q of [[1200, 700], [1300, 700], [1300, 800]]) await click(page, ...q);
    await page.keyboard.press('Enter');
    await page.fill('.zf-name', 'Lost');
    await page.click('.zone-add');
    await until(page, () => !!document.querySelector('.board-status:not([hidden])'));
    check('a key no longer taken is said as for a Pin, and the form stays with what was drawn', (await text(page, '.board-status'))?.startsWith('Lost was not saved: OnlyWorlds did not accept this key.') && (await tool(page))?.k === 'naming' && (await page.locator('.zone-add').isEnabled()), await text(page, '.board-status'));
    await ctx.close();
  });

  // question. A question open over the map is answered by its own keys, and what could be finished is asked about.
  await part('question', async () => {
    const dialog = (page) => page.evaluate(() => document.querySelector('#leave-words')?.textContent ?? null);
    const same = (a, b) => JSON.stringify([a?.k, a?.points]) === JSON.stringify([b?.k, b?.points]);
    const heard = [];
    for (const state of ['drawing', 'naming', 'shaping']) {
      const { ctx, page } = await session(OWNER, LAPTOP);
      await openMap(page, ISLE, 'The Low Isles');
      if (state === 'shaping') {
        await openCard(page, 440, 550);
        await page.click('.zone-reshape');
        await dragMap(page, [430, 540], [380, 500]);
      } else {
        await begin(page);
        for (const q of QUAD) await click(page, ...q);
        if (state === 'naming') {
          await page.keyboard.press('Enter');
          await page.fill('.zf-name', 'Thornmere');
        }
      }
      const was = await tool(page);
      for (const key of ['Control+z', 'Backspace', 'Escape']) {
        await page.evaluate(() => history.back());
        await page.waitForSelector('#leave-words');
        await page.keyboard.press(key);
        await sleep(250);
        const open = await dialog(page);
        if (!same(was, await tool(page)) || (key === 'Escape') === !!open) heard.push(`${state} ${key}: ${open ? 'open' : 'shut'}, ${JSON.stringify((await tool(page))?.points?.length)}`);
        if (open) await page.click('.leave-stay');
        await sleep(200);
      }
      if ((await nameNow(page)) !== 'The Low Isles') heard.push(`${state}: left the map`);
      await ctx.close();
    }
    check('with the question whether to leave open, the tool hears no key, and Escape stays', heard.length === 0, heard.join(' | '));

    const missed = [];
    for (const [shape, points, name] of [['polygon', QUAD.slice(0, 3), 'region'], ['line', QUAD.slice(0, 2), 'line']]) for (const naming of [false, true]) {
      const { keel, ctx, page } = await session(OWNER, LAPTOP);
      await openMap(page, TOWN, 'Saltmarsh Town');
      const drawIt = async () => {
        await begin(page, shape);
        for (const [x, y] of points) await click(page, x - 200, y);
        if (naming) await page.keyboard.press('Enter');
      };
      const what = `${name}${naming ? ' being named' : ''}`;
      await drawIt();
      for (const [how, go] of [['Back', () => page.evaluate(() => history.back())], ['the path', () => page.locator('.path-step').first().click()], ['the way back', () => page.click('button.back')]]) {
        await go();
        await sleep(300);
        if ((await dialog(page)) !== `The ${name} you are drawing is not saved. If you leave now, it is lost.`) missed.push(`${what}, ${how}`);
        if (await page.locator('.leave-stay').count()) await page.click('.leave-stay');
        await sleep(200);
        if (!(await tool(page))) { await page.goto(`${base}/`); throw new Error(`${what}: gone by ${how} (${missed.join('; ')})`); }
      }
      if (await page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))) missed.push(`${what}, a reload`);
      const asks = `Discard this ${name} and its ${points.length} points?`;
      await page.keyboard.press('Escape');
      if ((await text(page, '.discard-ask p')) !== asks || !(await tool(page))) missed.push(`${what}, Escape`);
      await page.keyboard.press('Escape');
      if ((await page.locator('.discard-ask').filter({ visible: true }).count()) || !(await tool(page))) missed.push(`${what}, Escape again keeps it`);
      await page.click(naming ? '.zone-discard' : '.tool-cancel');
      if ((await text(page, '.discard-ask p')) !== asks) missed.push(`${what}, ${naming ? 'Discard' : 'Cancel'}`);
      await page.click('.discard-yes').catch(() => missed.push(`${what}, no answer to press`));
      if ((await tool(page)) || writes(keel).length) missed.push(`${what}, dropped`);
      await ctx.close();
    }
    check('what could be finished, three points of a region or two of a line, is asked about before Back, the path, the way back, a reload, Escape and Discard', missed.length === 0, missed.join(' | '));
  });

  // handed. An outline changed and then refused, or given up at the PIN, comes back into the hand with every change.
  await part('handed', async () => {
    const words = (page) => page.evaluate(() => document.querySelector('.board-status')?.innerText ?? null);
    const error = (status, code, param = null) => ({ status, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: { type: 'invalid_request', code, message: 'x', param } }) });
    for (const how of ['not now at the PIN', 'the key refused']) {
      const { keel, ctx, page, errors } = await session(OWNER, LAPTOP);
      await openMap(page, ISLE, 'The Low Isles');
      await openCard(page, 440, 550);
      await page.click('.zone-reshape');
      await dragMap(page, [430, 540], [380, 500]);
      const changed = (await tool(page)).points;
      const before = world(keel, FEN);
      let first = true;
      keel.fault({ on: (r) => r.m === 'PATCH' && first && !(first = false), then: () => (how === 'the key refused' ? error(403, 'forbidden') : error(401, 'invalid_credentials', 'API-Pin')) });
      await page.click('.tool-done');
      if (how !== 'the key refused') {
        await page.locator('.board-bar .pin-cancel').waitFor({ state: 'visible', timeout: 10_000 });
        await page.click('.board-bar .pin-cancel');
      }
      const back = await until(page, () => window.__mapper.tool?.k === 'shaping');
      const now = back ? (await tool(page)).points : null;
      check(`an outline changed and not saved (${how}) comes back with every change, and nothing of it is in the world`, back && JSON.stringify(now) === JSON.stringify(changed) && JSON.stringify(world(keel, FEN)) === JSON.stringify(before), JSON.stringify([back, now, await words(page)]));
      await sleep(600);
      await page.click('.tool-done');
      if (how !== 'the key refused') {
        const asks = await until(page, () => window.__mapper.board?.ask);
        await page.click('.board-bar .pin-cancel');
        const still = await until(page, () => window.__mapper.tool?.k === 'shaping');
        check(`and Done asks for it again, and a second "not now" keeps them too`, asks && still && JSON.stringify((await tool(page)).points) === JSON.stringify(changed) && errors.length === 0, JSON.stringify([asks, still, errors]));
      } else {
        const saved = await until(page, () => window.__mapper.tool === null && !window.__mapper.board?.queued);
        await sleep(200);
        check(`and Done again saves it (${how})`, saved && near([world(keel, FEN)[0]], [[380, 500]]) && errors.length === 0, JSON.stringify([world(keel, FEN), await words(page), errors]));
      }
      await ctx.close();
    }
  });

  // kept. Changes to an outline are asked about before they are dropped, what was refused after its form was closed comes back, and a field not left is not lost.
  await part('kept', async () => {
    const asked = (page) => page.evaluate(() => [...document.querySelectorAll('.discard-ask')].find((e) => e.checkVisibility())?.querySelector('p').textContent ?? null);
    {
      const { keel, ctx, page } = await session(OWNER, LAPTOP);
      await openMap(page, ISLE, 'The Low Isles');
      const ASK = 'Discard your changes to the outline of The Fen?';
      const wrong = [];
      const reshape = async () => {
        await openCard(page, 440, 550);
        await page.click('.zone-reshape');
      };
      for (const [how, leave] of [['Escape', () => page.keyboard.press('Escape')], ['Cancel', () => page.click('.tool-cancel')]]) {
        await reshape();
        await leave();
        await sleep(100);
        if ((await asked(page)) || (await tool(page))) wrong.push(`${how}: asked with nothing changed`);
        await page.keyboard.press('Escape');
        await reshape();
        const first = (await tool(page)).points;
        await dragMap(page, [430, 540], [380, 500]);
        const changed = (await tool(page))?.points;
        if (JSON.stringify(first) === JSON.stringify(changed)) wrong.push(`${how}: the drag changed nothing`);
        await leave();
        await sleep(100);
        if ((await asked(page)) !== ASK) wrong.push(`${how}: ${await asked(page)}`);
        if (!(await tool(page))) continue;
        for (const key of ['Control+z', 'Delete']) await page.keyboard.press(key);
        await dragMap(page, [380, 500], [300, 480]);
        if (JSON.stringify((await tool(page))?.points) !== JSON.stringify(changed)) wrong.push(`${how}: changed behind the question`);
        await page.keyboard.press('Escape');
        await sleep(100);
        if ((await asked(page)) || JSON.stringify((await tool(page))?.points) !== JSON.stringify(changed)) wrong.push(`${how}: Escape did not keep them`);
        await leave();
        // Slower than a double press, whose second half presses nothing here.
        await sleep(500);
        await page.click('.discard-no').catch(() => wrong.push(`${how}: no Keep it`));
        if (JSON.stringify((await tool(page))?.points) !== JSON.stringify(changed)) wrong.push(`${how}: Keep it did not keep them`);
        await sleep(500);
        await leave();
        await sleep(500);
        await page.click('.discard-yes').catch(() => wrong.push(`${how}: no Discard`));
        await sleep(100);
        if ((await tool(page)) || (await text(page, '.zone-card h2')) !== 'The Fen') wrong.push(`${how}: not back on its card`);
        // A change taken back is none.
        await sleep(500);
        await page.click('.zone-reshape');
        await dragMap(page, [430, 540], [380, 500]);
        await page.keyboard.press('Control+z');
        await leave();
        await sleep(100);
        if ((await asked(page)) || (await tool(page))) wrong.push(`${how}: asked after the change was undone`);
        await page.keyboard.press('Escape');
      }
      if (writes(keel).length) wrong.push('something was written');
      check('Escape and Cancel ask before changes to an outline are dropped, and only then', wrong.length === 0, wrong.join(' | '));
      await ctx.close();
    }
    // The refusal is held back until the walk says so (`refuse`), however long a slow browser takes to close the form and go on.
    let refuse;
    const closed = async (page, keel, name) => {
      keel.fault({ on: (r) => r.path === '/bulk/', then: { ...NO(400, 'validation_error'), until: new Promise((r) => (refuse = r)) } });
      await begin(page);
      for (const q of QUAD) await click(page, ...q);
      await page.keyboard.press('Enter');
      await page.fill('.zf-name', name);
      await page.fill('.zf-kind', 'Marsh');
      await page.click('.zone-card .swatch[aria-label="Red"], .zone-form .swatch[aria-label="Red"]');
      const points = (await tool(page)).points;
      await page.click('.zone-add');
      await page.waitForFunction(() => document.querySelector('.zone-discard')?.textContent === 'Close' && !document.querySelector('.zone-discard').disabled, null, { timeout: 5000 });
      await page.click('.zone-discard');
      return points;
    };
    const again = (page) => page.waitForFunction(() => window.__mapper.tool?.k === 'naming', null, { timeout: 10_000 }).then(() => true, () => false);
    const form = (page) => page.evaluate(() => ({ name: document.querySelector('.zf-name')?.value, kind: document.querySelector('.zf-kind')?.value, red: document.querySelector('.swatch[aria-label="Red"]')?.getAttribute('aria-pressed'), add: document.querySelector('.zone-add')?.disabled }));
    const FORM = JSON.stringify({ name: 'Thornmere', kind: 'Marsh', red: 'true', add: false });
    {
      const { keel, ctx, page } = await session(OWNER, LAPTOP);
      await openMap(page, ISLE, 'The Low Isles');
      const points = await closed(page, keel, 'Thornmere');
      const gone = (await tool(page)) === null;
      refuse();
      const back = await again(page);
      const f = await form(page);
      check('a form closed before its save was refused opens again, with the drawing and everything typed', gone && back && JSON.stringify((await tool(page)).points) === JSON.stringify(points) && JSON.stringify(f) === FORM && (await text(page, '.board-status'))?.startsWith('Thornmere was not saved'), JSON.stringify([gone, back, f, await text(page, '.board-status')]));
      if (back) {
        await page.click('.zone-add');
        await idle(page);
        await sleep(200);
      }
      check('and Add to the map there makes it once', keel.rows(WORLD, 'zone').filter((z) => z.name === 'Thornmere').length === 1 && (await tool(page)) === null);
      await ctx.close();
    }
    {
      // Somebody typing on a card, or drawing the next one, is not interrupted.
      const { keel, ctx, page } = await session(OWNER, LAPTOP);
      await openMap(page, ISLE, 'The Low Isles');
      await closed(page, keel, 'Thornmere');
      await openCard(page, 440, 550);
      await page.click('.zf-name');
      await page.keyboard.type('X');
      refuse();
      await until(page, () => /was not saved/.test(document.querySelector('.board-status')?.textContent ?? ''));
      const typing = (await tool(page)) === null && (await page.evaluate(() => document.activeElement?.className)) === 'zf-name';
      await page.keyboard.press('Tab');
      await page.evaluate(() => document.activeElement.blur());
      const back = await again(page);
      await page.click('.zone-discard').catch(() => {});
      await page.click('.discard-yes').catch(() => {});
      await idle(page);
      await closed(page, keel, 'Thornmere');
      await begin(page);
      for (const [x, y] of QUAD.slice(0, 2)) await click(page, x + 300, y);
      refuse();
      await until(page, () => /was not saved/.test(document.querySelector('.board-status')?.textContent ?? ''));
      await sleep(200);
      const drawing = (await tool(page))?.k === 'drawing' && (await tool(page)).points.length === 2;
      await page.keyboard.press('Escape');
      const then = await again(page);
      check('it waits while somebody types on a card or draws the next one, and opens after', typing && back && drawing && then && JSON.stringify(await form(page)) === FORM, JSON.stringify([typing, back, drawing, then, await form(page)]));
      await ctx.close();
    }
    {
      const { keel, ctx, page } = await session(OWNER, LAPTOP);
      await openMap(page, ISLE, 'The Low Isles');
      await closed(page, keel, 'Thornmere');
      await page.click('button.back');
      await page.waitForSelector('.world-page .map-row');
      await until(page, () => !window.__mapper.board?.queued);
      refuse();
      await sleep(1500);
      await openMap(page, ISLE, 'The Low Isles');
      const back = await again(page);
      check('the map left meanwhile, it is there when the map is opened again', back && JSON.stringify(await form(page)) === FORM, JSON.stringify([back, await form(page)]));
      await ctx.close();
    }
    {
      const { keel, ctx, page } = await session(OWNER, LAPTOP);
      await openMap(page, ISLE, 'The Low Isles');
      const asks = () => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
      await openCard(page, 440, 550);
      const still = await asks();
      await page.click('.zf-name');
      const inIt = await asks();
      await page.keyboard.press('End');
      await page.keyboard.type('s');
      const typed = await asks();
      await page.keyboard.press('Backspace');
      const same = await asks();
      await page.keyboard.type('s');
      await page.keyboard.press('Enter');
      await idle(page);
      const saved = await asks();
      await page.click('.zf-kind');
      await page.keyboard.type('Marsh');
      const kind = await asks();
      await page.keyboard.press('Escape');
      await page.click('.zf-name');
      await page.keyboard.press('End');
      check('a name or a kind typed on a card and not left is asked about before a reload, and only then', kind && !(await asks()) && !still && !inIt && typed && !same && !saved && zoneNamed(keel, 'The Fens') !== null, JSON.stringify([still, inIt, typed, same, saved]));
      await page.keyboard.type(' two');
      await page.evaluate(() => history.back());
      await page.waitForSelector('.world-page .map-row');
      await sleep(500);
      check('and it is saved when the map is left by Back', zoneNamed(keel, 'The Fens two') !== null, JSON.stringify(keel.rows(WORLD, 'zone').map((z) => z.name)));
      await ctx.close();
    }
  });

  // twice. The second half of a double press does nothing to what the first half brought; quick presses each count.
  await part('twice', async () => {
    // When each press was made: heard before the page's own guard, which lets a stray press go no further.
    const { keel, ctx, page } = await session(OWNER, LAPTOP, { before: () => addEventListener('pointerdown', (e) => (window.__downs ??= []).push(e.timeStamp), true) });
    await openMap(page, ISLE, 'The Low Isles');
    await page.click('.zoom button >> nth=0');
    await page.click('.zoom button >> nth=0');
    await sleep(300);
    const box = async (q) => { const b = await page.locator(q).boundingBox(); return [b.x + b.width * 0.7, b.y + b.height / 2]; };
    const pts = [[300, 300], [420, 300], [420, 420], [350, 450]];
    await begin(page);
    for (const q of pts) await page.mouse.click(...q);
    await page.keyboard.press('Enter');
    const under = {};
    for (const q of ['.zone-discard', '.zf-opacity', '.swatch[aria-label="Red"]', '.zf-any', '.zf-name']) under[q] = await box(q);
    await page.click('.zone-discard');
    if (await page.locator('.discard-yes').count()) await page.click('.discard-yes');
    const wrong = [];
    // Two presses that a busy machine made further apart than a double press are two presses: made again.
    const late = {};
    const turns = Object.entries(under);
    for (const [q, [x, y]] of turns) {
      await sleep(600);
      if (await tool(page)) await page.reload();
      await begin(page);
      await page.mouse.click(x, y);
      await sleep(560);
      for (const p of pts.slice(1)) { await page.mouse.click(...p); await sleep(560); }
      await page.mouse.click(x, y, { clickCount: 1 });
      await sleep(120);
      await page.mouse.down({ clickCount: 2 });
      await page.mouse.up({ clickCount: 2 });
      await sleep(200);
      const apart = await page.evaluate(() => { const d = window.__downs; return d.at(-1) - d.at(-2); });
      if (apart > 450) {
        late[q] = (late[q] ?? 0) + 1;
        if (late[q] < 6) turns.push([q, [x, y]]);
        else wrong.push(`${q}: never pressed twice within half a second (${Math.round(apart)} ms)`);
      }
      const now = await page.evaluate(() => ({ k: window.__mapper.tool?.k, opacity: document.querySelector('.zf-opacity')?.value, own: document.querySelector('.swatch-own')?.getAttribute('aria-pressed'), ask: [...document.querySelectorAll('.discard-ask')].some((e) => !e.hidden && e.getClientRects().length), focus: document.activeElement?.className }));
      if (apart <= 450 && (now.k !== 'naming' || now.opacity !== '25' || now.own !== 'true' || now.ask || !/zf-name/.test(now.focus))) wrong.push(`${q}: ${JSON.stringify(now)}`);
      if (now.k) {
        await sleep(500);
        await page.click('.zone-discard');
        if (await page.locator('.discard-yes').count()) await page.click('.discard-yes');
      }
    }
    check('a double press that finishes a region presses nothing on the card it brings, whatever comes under it', wrong.length === 0, wrong.join(' | '));
    // The first press keeps the page busy, so the second is heard late. It was made in time: it is still the second half.
    {
      const [x, y] = under['.zone-discard'];
      await sleep(600);
      if (await tool(page)) await page.reload();
      await begin(page);
      await page.mouse.click(x, y);
      await sleep(560);
      for (const p of pts.slice(1)) { await page.mouse.click(...p); await sleep(560); }
      await page.evaluate(() => addEventListener('mouseup', () => { const t = performance.now(); while (performance.now() - t < 800); }, { capture: true, once: true }));
      const one = page.mouse.click(x, y);
      await sleep(150);
      await Promise.all([one, page.mouse.click(x, y, { clickCount: 2 })]);
      await sleep(300);
      const [apart, k, asked] = await page.evaluate(() => [window.__downs.at(-1) - window.__downs.at(-2), window.__mapper.tool?.k, [...document.querySelectorAll('.discard-ask')].some((e) => e.checkVisibility())]);
      check('a second press heard late, on a busy page, is still the second half of a double press', apart < 450 && k === 'naming' && !asked, JSON.stringify([Math.round(apart), k, asked]));
      if (k) {
        await sleep(500);
        if (!asked) await page.click('.zone-discard');
        if (await page.locator('.discard-yes').count()) await page.click('.discard-yes');
      }
    }
    // A region under the panel's place, pressed twice: its card comes over it, and nothing on the card is pressed.
    await sleep(600);
    await page.click('.zoom button >> nth=2');
    await page.click('.board-toggle');
    await sleep(300);
    // Every place a press of the tool's own puts something: pressed twice in one place.
    const twice = async (q) => { const b = await page.locator(q).boundingBox(); await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2, { delay: 30 }); await sleep(250); };
    const seen = [];
    await page.click('.draw-press');
    await twice('.draw-row[data-shape="polygon"]');
    seen.push(['a row of Draw', (await tool(page))?.k === 'drawing' && (await tool(page)).points.length === 0]);
    await sleep(500);
    await twice('.tool-cancel');
    seen.push(['Cancel', (await tool(page)) === null && (await selected(page)).length === 0 && (await page.locator('.draw-menu').isHidden())]);
    await sleep(500);
    await openCard(page, 440, 550);
    await sleep(600);
    await twice('.zone-reshape');
    seen.push(['Move its points', (await tool(page))?.k === 'shaping' && (await tool(page)).chosen === null]);
    await sleep(500);
    await twice('.tool-done');
    seen.push(['Done', (await tool(page)) === null && (await page.locator('.zone-card').isVisible())]);
    await sleep(500);
    await twice('.zone-delete');
    await sleep(300);
    seen.push(['Delete', keel.row(WORLD, 'zone', FEN) !== null && (await page.locator('.zone-delete-yes').isVisible())]);
    await sleep(500);
    await twice('.zone-delete-no');
    seen.push(['Cancel of Delete', keel.row(WORLD, 'zone', FEN) !== null && !(await page.locator('.zone-delete-yes').count()) && (await tool(page)) === null]);
    check('pressed twice, each press of the tool and the card does one thing', seen.every(([, ok]) => ok) && writes(keel).length === 0, seen.filter(([, ok]) => !ok).map(([n]) => n).join());
    // A double press that slips is one point; two presses apart, or later, are two.
    await sleep(500);
    await page.keyboard.press('Escape');
    await begin(page, 'line');
    const p = await at(page, 700, 300);
    const count = async () => (await tool(page)).points.length;
    await page.mouse.click(p.x, p.y);
    await sleep(90);
    await page.mouse.click(p.x + 2, p.y + 1);
    const slip = await count();
    await sleep(90);
    await page.mouse.click(p.x + 14, p.y);
    const apart = await count();
    await sleep(700);
    await page.mouse.click(p.x + 17, p.y + 2);
    check('a double press that slips two pixels places one point; a press farther off, or later, its own', slip === 1 && apart === 2 && (await count()) === 3, JSON.stringify([slip, apart, await count()]));
    // Quick presses of Undo point, and of Undo in an outline.
    for (let i = 0; i < 5; i++) { await sleep(20); await page.mouse.click(p.x + 40 + 30 * i, p.y - 30); }
    const many = await count();
    const u = await page.locator('.tool-undo-point').boundingBox();
    for (let i = 0; i < 4; i++) { await page.mouse.click(u.x + 20, u.y + 10); await sleep(90); }
    const left = await count();
    await page.keyboard.press('Escape');
    if (await page.locator('.discard-yes').count()) await page.click('.discard-yes');
    await sleep(600);
    await openCard(page, 440, 550);
    await page.click('.zone-reshape');
    let from = [430, 540];
    for (const to of [[400, 520], [380, 500], [360, 480], [340, 460]]) { await dragMap(page, from, to); from = to; }
    const b = await page.locator('.tool-undo').boundingBox();
    for (let i = 0; i < 4; i++) { await page.mouse.click(b.x + 14, b.y + 10); await sleep(90); }
    check('Undo point, and Undo in an outline, pressed four times in half a second take back four', many === 8 && left === 4 && near([(await tool(page)).points[0]], [[430, 540]]), JSON.stringify([many, left, (await tool(page)).points[0]]));
    await ctx.close();
  });

  // card. What is typed or changed on the card and the press that follows it both happen; one that waits looks it.
  await part('card', async () => {
    const lost = [];
    for (const [press, came] of [['.zone-reshape', (page) => tool(page).then((t) => t?.k === 'shaping')], ['.zone-delete', (page) => until(page, () => !!document.querySelector('.zone-delete-yes'), null, 3000)]]) for (const field of ['.zf-name', '.zf-kind']) {
      const { keel, ctx, page } = await session(OWNER, LAPTOP);
      await openMap(page, ISLE, 'The Low Isles');
      await openCard(page, 440, 550);
      await page.click(field);
      await page.keyboard.press('End');
      await page.keyboard.type(' West');
      await page.click(press);
      await idle(page);
      const z = keel.row(WORLD, 'zone', FEN);
      if (!(await came(page)) || !/West$/.test(field === '.zf-name' ? z.name : z.supertype ?? '')) lost.push(`${field} then ${press}: ${z.name}, ${z.supertype}, ${(await tool(page))?.k}`);
      await ctx.close();
    }
    check('a name or a kind typed and then Move its points or Delete pressed: it is saved, and the press happens', lost.length === 0, lost.join(' | '));

    const { keel, ctx, page } = await session(OWNER, LAPTOP);
    await openMap(page, ISLE, 'The Low Isles');
    await openCard(page, 440, 550);
    for (let i = 0; i < 2; i++) keel.fault({ on: (r) => r.m === 'PATCH', delayMs: 300 });
    await page.click('.zf-name');
    await page.keyboard.press('End');
    await page.keyboard.type(' West');
    await page.keyboard.press('Tab');
    await page.click('.zone-card .swatch[aria-label="Red"]');
    await page.click('.zone-delete');
    await page.click('.zone-delete-yes');
    await idle(page);
    await sleep(150);
    const said = await text(page, '.board-status').catch(() => null);
    const focus = await page.evaluate(() => document.activeElement?.className ?? '');
    check('a name and a colour changed and Delete at once: deleted, no one else blamed, the keyboard on the map', keel.row(WORLD, 'zone', FEN) === null && !(await page.locator('.board-status').isVisible()) && /surface/.test(focus), JSON.stringify([keel.row(WORLD, 'zone', FEN)?.name, said, focus]));
    await sleep(600);
    await page.keyboard.press('Control+z');
    await idle(page);
    const back = keel.row(WORLD, 'zone', FEN);
    check('and Undo brings it back as it last was', back?.name === 'The Fen West' && back.atlas_color === '#c93a34' && world(keel, FEN).length === 4, JSON.stringify(back));
    // Saved with no connection, its form closed, the map left and opened again.
    const down = () => { for (let i = 0; i < 60; i++) keel.fault({ on: (r) => r.m !== 'OPTIONS' && r.m !== 'GET', then: 'drop' }); };
    await page.keyboard.press('Escape');
    await begin(page);
    for (const q of QUAD) await click(page, ...q);
    await page.keyboard.press('Enter');
    await page.fill('.zf-name', 'Thornmere');
    await page.click('.zf-any', { trial: true });
    await page.click('.zone-form .swatch[aria-label="Red"]');
    down();
    for (let i = 0; i < 30; i++) keel.fault({ on: (r) => r.m === 'GET' && /ids=/.test(r.q), then: 'drop' });
    await page.click('.zone-add');
    await until(page, () => !!document.querySelector('.board-status:not([hidden])'));
    await page.click('.zone-discard');
    await page.goBack();
    await page.waitForSelector('.world-page .map-row');
    await openMap(page, ISLE, 'The Low Isles');
    await sleep(300);
    const edge = () => page.evaluate(([a, b]) => {
      const c = document.querySelector('canvas.surface-flat');
      const r = c.getBoundingClientRect();
      const k = c.width / r.width;
      const [p, q] = [window.__mapper.pointOf(...a, 0), window.__mapper.pointOf(...b, 0)];
      const [x, y] = [(p.x + q.x) / 2 - r.left, (p.y + q.y) / 2 - r.top];
      // Down across the edge: how many red pixels, and whether they are in one run.
      const d = [...Array(17).keys()].map((i) => c.getContext('2d').getImageData(Math.round(x * k), Math.round((y - 8 + i) * k), 1, 1).data).map((v) => v[0] > v[1] + 60);
      return { red: d.filter(Boolean).length, runs: d.filter((v, i) => v && !d[i - 1]).length };
    }, [QUAD[0], QUAD[1]]);
    const waits = await edge();
    await openCard(page, 860, 620).catch(() => null);
    const card = await text(page, '.card .type');
    const retry = await page.locator('.board-retry').isVisible();
    check('a region not in the world yet, its map opened again, is drawn hollow, its card says so, and Try again is there', waits.runs === 2 && /not saved yet/.test(card ?? '') && retry && zoneNamed(keel, 'Thornmere') === null, JSON.stringify([waits, card, retry]));
    keel.clearFaults();
    if (retry) await page.click('.board-retry');
    await idle(page);
    await page.keyboard.press('Escape');
    await sleep(250);
    const saved = await edge();
    check('and once it is in the world it looks like any other', zoneNamed(keel, 'Thornmere') !== null && saved.runs === 1 && !(await page.locator('.board-status').isVisible()), JSON.stringify([saved, zoneNamed(keel, 'Thornmere')?.name]));
    await ctx.close();
  });

  // ring. A selected one in its own colour inside a ring; the form by keyboard alone; the bar's three kinds of press.
  await part('ring', async () => {
    const { keel, ctx, page } = await session(OWNER, LAPTOP);
    await openMap(page, ISLE, 'The Low Isles');
    const words = await page.evaluate(() => [...document.querySelectorAll('.tools button')].map((b) => [b.textContent, b.getAttribute('aria-pressed'), Math.round(b.getBoundingClientRect().left), Math.round(b.getBoundingClientRect().right)]));
    const gaps = words.slice(1).map((w, i) => w[2] - words[i][3]);
    check('the bar: Draw, then Elements and List, then the switches Links and Region names, a wider gap between the three', words.map((w) => w[0]).join() === 'Draw,Elements,List,Links,Region names' && words[3][1] === 'false' && words[4][1] === 'true' && gaps[0] > gaps[1] + 4 && gaps[2] > gaps[1] + 4 && gaps[3] <= gaps[1] + 1, JSON.stringify([words, gaps]));
    // By keyboard alone from the last point on: by Enter, and after the press that closes it.
    const got = [];
    for (const [i, close] of [false, true].entries()) {
      await begin(page);
      const at0 = i * 420;
      const pts = QUAD.map(([x, y]) => [x + at0, y]);
      for (const q of pts) await click(page, ...q);
      if (close) await click(page, ...pts[0]);
      else await page.keyboard.press('Enter');
      const focus = await page.evaluate(() => document.activeElement?.className);
      await page.keyboard.type(`Typed ${i}`);
      await page.keyboard.press('Enter');
      await idle(page);
      await until(page, () => window.__mapper.tool === null);
      const z = zoneNamed(keel, `Typed ${i}`);
      got.push(focus === 'zf-name' && z !== null && near(world(keel, z.id), pts) && Object.keys(z).every((k) => !/^(atlas_|supertype)/.test(k)));
      await page.keyboard.press('Escape');
      await sleep(550);
    }
    check('after the last point the cursor is in Name, and typing it and Enter add the region with the rest as it stands', got.every(Boolean), got.join());
    const z = zoneNamed(keel, 'Typed 1');
    await openCard(page, 1240, 640);
    check('a region with no opacity of its own is filled at 25%', (await text(page, '.zone-card .zf:last-child .zf-said')) === '25%', await text(page, '.zone-card .zf:last-child .zf-said'));
    await page.click('.zone-card .swatch[aria-label="Red"]');
    await idle(page);
    await page.mouse.move(5, 400);
    await sleep(200);
    // Across the middle of its upper edge, from outside in: the dark rim, the light band, its own red, and then its ground.
    const across = await page.evaluate(([a, b]) => {
      const c = document.querySelector('canvas.surface-flat');
      const r = c.getBoundingClientRect();
      const k = c.width / r.width;
      const [p, q] = [window.__mapper.pointOf(...a, 0), window.__mapper.pointOf(...b, 0)];
      const [x, y] = [(p.x + q.x) / 2 - r.left, (p.y + q.y) / 2 - r.top];
      return [...Array(15).keys()].map((i) => [...c.getContext('2d').getImageData(Math.round(x * k), Math.round((y - 7 + i) * k), 1, 1).data].slice(0, 3)).map(([R, G, B]) => (R > G + 70 && R > B + 70 ? 'own' : Math.min(R, G, B) > 215 ? 'light' : Math.max(R, G, B) < 90 ? 'dark' : '-')).filter((v, i, l) => v !== '-' && v !== l[i - 1]);
    }, [[QUAD[0][0] + 420, QUAD[0][1]], [QUAD[1][0] + 420, QUAD[1][1]]]);
    check('a selected region keeps the colour chosen on its card, inside a ring of a light band and a dark rim', across.join() === 'dark,light,own' && keel.row(WORLD, 'zone', z.id).atlas_color === '#c93a34', across.join());
    check('the card says Move its points', (await text(page, '.zone-reshape')) === 'Move its points');
    const undo = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('.board-bar .undo')); const a = document.createElement('a'); a.href = '#'; document.body.append(a); const l = getComputedStyle(a).color; a.remove(); return [c.color === l, c.textDecorationLine]; });
    check('Undo looks as a link does', undo.join() === 'true,underline', undo.join());
    await ctx.close();
  });

  // sheet. On a phone what is selected stands in the free part, and the map goes back when the sheet closes.
  await part('sheet', async () => {
    const big = (rows) => { rows.zone.push({ id: id(66), name: 'Low March', shape: 'polygon' }); [[300, 420], [800, 420], [800, 160], [300, 160]].forEach(([x, y], i) => rows.marker.push({ id: id(97 + i) === id(100) ? id(197) : id(97 + i), name: '', map: ISLE, zone: id(66), x, y, order: i })); };
    const { ctx, page } = await session(OWNER, PHONE, { mod: big });
    await openMap(page, ISLE, 'The Low Isles');
    const place = () => page.evaluate(() => { const [a, b] = [window.__mapper.pointOf(0, 1000, 0), window.__mapper.pointOf(1600, 0, 0)]; const top = document.querySelector('.top').getBoundingClientRect().bottom; const p = document.querySelector('.panel'); const low = p.hidden ? innerHeight : p.getBoundingClientRect().top; return { left: a.x, right: innerWidth - b.x, above: a.y - top, below: low - b.y, names: window.__mapper.zoneNames.map((n) => n.text) }; });
    const was = await place();
    const p = await at(page, 700, 200);
    await page.touchscreen.tap(p.x, p.y);
    await sleep(500);
    const now = await place();
    check('on a phone a selected region’s map stands in the middle of the part the sheet leaves free, with its name', Math.abs(now.above - now.below) <= 3 && Math.abs(now.left - now.right) <= 2 && now.above > 20 && now.names.includes('Low March') && (await selected(page)).length === 1, JSON.stringify([was, now]));
    if (shots) await shot(page, 'phone-390-large-region-selected');
    await page.tap('.card .close');
    await sleep(300);
    const back = await place();
    check('and when the sheet closes the map stands where it stood', Math.abs(back.above - was.above) < 1 && Math.abs(back.left - was.left) < 1, JSON.stringify([was, back]));
    await ctx.close();
    const s = await session(OWNER, { ...PHONE, viewport: { width: 390, height: 553 } });
    await openMap(s.page, ISLE, 'The Low Isles');
    const at_ = () => s.page.evaluate(() => { const a = window.__mapper.pointOf(0, 1000, 0); return [Math.round(a.x), Math.round(a.y)].join(); });
    const first = await at_();
    const mill = await at(s.page, 620, 420);
    await s.page.touchscreen.tap(mill.x, mill.y);
    await sleep(600);
    const aside = await at_();
    s.keel.fault({ on: (r) => r.m === 'DELETE', then: NO(500, 'internal') });
    await s.page.tap('.card .take-off');
    await s.page.tap('.card .take-off-yes');
    await until(s.page, () => !!document.querySelector('.board-status:not([hidden])'));
    await sleep(300);
    check('on a phone 553 high, moved for the sheet and the save failed, the map is back where it stood', aside !== first && (await at_()) === first, JSON.stringify([first, aside, await at_()]));
    await s.ctx.close();
  });

  // keys. An outline changed by the keyboard alone; and the small things about keys and room.
  await part('keys', async () => {
    const { keel, ctx, page } = await session(OWNER, LAPTOP);
    await openMap(page, ISLE, 'The Low Isles');
    await openCard(page, 440, 550);
    await page.focus('.zone-reshape');
    await page.keyboard.press('Enter');
    const before = await line(page);
    const cam = () => page.evaluate(() => window.__mapper.camera);
    const c0 = await cam();
    await page.keyboard.press('ArrowRight');
    const c1 = await cam();
    const said = await line(page);
    const chose = [];
    for (const k of [']', ']', '[', '[', '[']) { await page.keyboard.press(k); chose.push((await tool(page)).chosen); }
    check('by keyboard: with no point chosen the arrows pan, and the line then says the keys', c1.cx !== c0.cx && before !== said && /\[ and \]/.test(said ?? ''), JSON.stringify([before, said]));
    check('by keyboard: ] and [ choose the point after and before, round the outline', chose.join() === '0,1,0,3,2', chose.join());
    const was = (await tool(page)).points[2];
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowUp');
    const one = (await tool(page)).points[2];
    await page.keyboard.press('Shift+ArrowRight');
    const ten = (await tool(page)).points[2];
    const step = one[0] - was[0];
    check('by keyboard: the arrows move the chosen point, Shift ten times as far, and the map stays', step > 0 && one[1] - was[1] === step && ten[0] - one[0] === 10 * step && (await cam()).cx === c1.cx, JSON.stringify([was, one, ten]));
    // The same with the focus on one of the line's presses.
    await page.focus('.tool-done');
    await page.keyboard.press('ArrowLeft');
    const there = (await tool(page)).points[2];
    await page.keyboard.press('ArrowRight');
    await page.focus('canvas.surface-flat');
    check('by keyboard: the arrows move it from the tool’s presses too', ten[0] - there[0] === step && (await tool(page)).points[2].join() === ten.join(), JSON.stringify([ten, there]));
    await page.keyboard.press('Delete');
    const three = (await tool(page)).points.length;
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Enter');
    await idle(page);
    check('by keyboard: Delete takes the point out, Enter is Done', three === 3 && near(world(keel, FEN).slice(2, 3), [ten], 0) && (await tool(page)) === null, JSON.stringify([three, world(keel, FEN), ten]));
    // Enter after a press on the zoom finishes.
    await page.keyboard.press('Escape');
    await begin(page);
    for (const q of QUAD) await click(page, ...q);
    await page.click('.zoom button >> nth=1');
    const s = (await cam()).s;
    await page.keyboard.press('Enter');
    check('Enter after a press on the zoom finishes the region and zooms no more', (await tool(page)).k === 'naming' && (await cam()).s === s, JSON.stringify([(await tool(page)).k, s, (await cam()).s]));
    await page.keyboard.press('Escape');
    await page.click('.discard-yes');
    await begin(page);
    const p = await at(page, 1300, 300);
    for (const [dx, dy] of [[0, 0], [9, 0], [2, 8]]) { await page.mouse.click(p.x + dx, p.y + dy); await sleep(560); }
    check('a region too small to close says to zoom in', (await line(page)) === 'Zoom in to draw this small.', await line(page));
    await ctx.close();
    const word = 'Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch';
    const n = await session(OWNER, LAPTOP, { mod: (rows) => { rows.zone[0].name = word; } });
    await openMap(n.page, ISLE, 'The Low Isles');
    await openCard(n.page, 440, 550);
    await n.page.click('.zone-delete');
    await n.page.waitForSelector('.zone-delete-yes');
    const wide = await n.page.evaluate(() => { const e = document.querySelector('#zone-delete-q'); const c = document.querySelector('.panel'); return [e.scrollWidth, e.clientWidth, c.scrollWidth, c.clientWidth]; });
    check('a long unbroken name wraps in the question before a delete', wide[0] <= wide[1] && wide[2] <= wide[3], wide.join());
    await n.page.click('.zone-delete-no');
    await n.page.click('.zone-reshape');
    await n.page.setViewportSize({ width: 390, height: 700 });
    await sleep(300);
    const cut = await n.page.evaluate(() => [...document.querySelectorAll('.tool-acts button')].filter((b) => { const r = b.getBoundingClientRect(); return !b.contains(document.elementFromPoint(r.left + 3, r.top + 3)) || !b.contains(document.elementFromPoint(r.right - 3, r.bottom - 3)); }).map((b) => b.textContent));
    check('in a window narrowed to 390 every press of the tool is whole', cut.length === 0, cut.join());
    await n.ctx.close();
  });

  // owed. A place's name grows in its own place; a Pin of somebody else's put back; a short phone's failed save.
  await part('owed', async () => {
    const { keel, ctx, page } = await session(OWNER, DESK, { mod: (rows) => { rows.pin.find((p) => p.id === id(101)).created_by = 'mem-bea'; } });
    await openMap(page, ISLE, 'The Low Isles');
    const before = await page.evaluate(() => window.__mapper.labels.find((l) => l.text === 'East Coast').rect);
    await move(page, 1080, 560);
    await sleep(120);
    const grown = await page.evaluate(() => window.__mapper.labels.find((l) => l.text.startsWith('East Coast')));
    check('a place’s name grows by the two words where it stands, and no tip lies over it', grown.text === 'East Coast · go in' && grown.rect[0] === before[0] && grown.rect[1] === before[1] && grown.rect[2] > before[2] + 20 && (await page.locator('.tip').isHidden()), JSON.stringify([before, grown]));
    const c = await page.locator('canvas.surface-flat').boundingBox();
    await page.mouse.move(c.x + grown.rect[2] - 6, c.y + (grown.rect[1] + grown.rect[3]) / 2);
    await sleep(120);
    check('the words it grew by are the name’s too', (await page.evaluate(() => window.__mapper.labels.some((l) => l.text === 'East Coast · go in'))));
    await click(page, 620, 420);
    await page.click('.card .take-off');
    await page.click('.card .take-off-yes');
    await idle(page);
    await page.click('.board-bar .undo');
    await idle(page);
    const s = await page.evaluate(() => { const e = document.querySelector('.board-status'); return { words: e.innerText.trim(), bad: e.classList.contains('failure') }; });
    check('undoing the take-off of a Pin somebody else had made says whose it is now', pinOf(keel, ISLE, id(42)) !== null && s.words === 'Back on the map, as yours now.' && !s.bad, JSON.stringify(s));
    await ctx.close();
    for (const height of [553, 844]) {
      const p = await session(OWNER, { ...PHONE, viewport: { width: 390, height } });
      await openMap(p.page, ISLE, 'The Low Isles');
      const mill = await at(p.page, 620, 420);
      await p.page.touchscreen.tap(mill.x, mill.y);
      await sleep(600);
      p.keel.fault({ on: (r) => r.m === 'DELETE', then: NO(500, 'internal') });
      await p.page.tap('.card .take-off');
      await p.page.tap('.card .take-off-yes');
      await until(p.page, () => !!document.querySelector('.board-status:not([hidden])'));
      await sleep(250);
      const seen = await p.page.evaluate(() => {
        const e = document.querySelector('.board-status');
        const span = e.querySelector('span');
        const r = document.createRange();
        r.selectNodeContents(span);
        const lines = [...r.getClientRects()];
        const at = (x, y) => e.contains(document.elementFromPoint(x, y));
        return { words: span.textContent, lines: lines.length, seen: lines.every((l) => at(l.left + 4, l.top + 2) && at(l.left + 4, l.bottom - 2)) };
      });
      if (shots) await shot(p.page, `phone-390x${height}-failed-save`);
      check(`on a phone ${height} high a failed save’s words stand whole in sight`, /was not taken off/.test(seen.words) && seen.lines > 0 && seen.seen, JSON.stringify(seen));
      await p.ctx.close();
    }
  });

  // quiet. The look's last touches: quiet switches, Draw the one filled press, a line's name off its line, a small region named on a phone.
  await part('quiet', async () => {
    for (const colorScheme of ['light', 'dark']) {
      const { ctx, page } = await session(OWNER, { ...LAPTOP, colorScheme });
      await openMap(page, ISLE, 'The Low Isles');
      await page.mouse.move(4, 400);
      const look = await page.evaluate(() => {
        const probe = document.createElement('i');
        document.body.append(probe);
        const token = (n) => { probe.style.color = `var(${n})`; return getComputedStyle(probe).color; };
        const t = { accent: token('--accent'), muted: token('--muted'), on: token('--on-accent') };
        probe.remove();
        const part_ = (q, p) => { const c = getComputedStyle(document.querySelector(q), p); return { fill: c.backgroundColor, rim: c.borderTopColor, left: parseFloat(c.left) }; };
        const filled = [...document.querySelectorAll('button')].filter((b) => b.offsetParent && getComputedStyle(b).backgroundColor === t.accent).map((b) => b.textContent);
        const accented = [...document.querySelectorAll('.switch')].filter((b) => ['::before', '::after'].some((p) => getComputedStyle(b, p).backgroundColor === t.accent)).length;
        return { t, filled, accented, ink: getComputedStyle(document.querySelector('.draw-press')).color, on: part_('.names-toggle', '::before'), onKnob: part_('.names-toggle', '::after'), off: part_('.lines-toggle', '::before'), offKnob: part_('.lines-toggle', '::after') };
      });
      check(`${colorScheme}: Draw is the one filled press of the page`, look.filled.join() === 'Draw' && look.ink === look.t.on, JSON.stringify(look));
      check(`${colorScheme}: a switch that is on is filled with the grey of its rim when off, its knob on the other side`, look.accented === 0 && look.on.fill === look.off.rim && look.on.fill === look.t.muted && look.onKnob.left > look.offKnob.left + 8 && look.onKnob.fill !== look.on.fill, JSON.stringify(look));
      await openCard(page, 440, 550);
      const slider = await page.evaluate(() => getComputedStyle(document.querySelector('.zf-opacity')).accentColor);
      check(`${colorScheme}: the Opacity slider wears the same grey`, slider === look.t.muted, slider);
      await ctx.close();
    }
    const { ctx, page } = await session(OWNER, LAPTOP);
    await openMap(page, ISLE, 'The Low Isles');
    /** The name's box, and how near its line comes to it, in pixels; and whether the ring's dark rim is drawn in it. */
    const named = (name, points) => page.evaluate(([n, pts]) => {
      const z = window.__mapper.zoneNames.find((q) => q.text === n);
      if (!z) return null;
      const c = document.querySelector('canvas.surface-flat').getBoundingClientRect();
      const p = pts.map(([x, y]) => { const q = window.__mapper.pointOf(x, y, 0); return [q.x - c.left, q.y - c.top]; });
      const [x0, y0, x1, y1] = z.rect;
      let least = Infinity;
      for (let i = 1; i < p.length; i++) for (let t = 0; t <= 1; t += 1 / 500) {
        const [x, y] = [p[i - 1][0] + t * (p[i][0] - p[i - 1][0]), p[i - 1][1] + t * (p[i][1] - p[i - 1][1])];
        least = Math.min(least, Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1)));
      }
      return { rect: z.rect.map(Math.round), least: Math.round(least * 10) / 10, line: p.map((q) => q.map(Math.round)) };
    }, [name, points]);
    const road = [[420, 300], [700, 330], [900, 290], [1150, 340]];
    await add(page, 'Salt Road', road, 'line');
    await sleep(300);
    const level = await named('Salt Road', road);
    check('a selected line’s name stands just above it, clear of the ring', level && level.least >= 5 && level.least <= 9 && level.rect[3] < Math.min(level.line[1][1], level.line[2][1]) + 6, JSON.stringify(level));
    await page.click('.card .close');
    const wall = [[1240, 260], [1200, 760]];
    await add(page, 'North Wall', wall, 'line');
    await sleep(300);
    const steep = await named('North Wall', wall);
    check('on a steep stretch it stands beside the line', steep && steep.least >= 5 && steep.least <= 9 && steep.rect[0] > Math.min(steep.line[0][0], steep.line[1][0]), JSON.stringify(steep));
    await ctx.close();
    const p = await session(OWNER, PHONE);
    await openMap(p.page, ISLE, 'The Low Isles');
    const names = () => p.page.evaluate(() => window.__mapper.zoneNames.map((n) => ({ text: n.text, rect: n.rect })));
    const before = await names();
    const fen = await at(p.page, 500, 600);
    await p.page.touchscreen.tap(fen.x, fen.y);
    await sleep(600);
    const now = await names();
    const [top, low] = [await at(p.page, 430, 660), await at(p.page, 570, 540)];
    const c = await p.page.locator('canvas.surface-flat').boundingBox();
    const r = now.find((n) => n.text === 'The Fen')?.rect;
    const clear = r && (r[3] <= top.y - c.y - 4 || r[1] >= low.y - c.y + 4);
    check('on a phone a selected region too small for its name has it just outside, and only while it is selected', before.length === 0 && !!clear && Math.min(Math.abs(r[3] - (top.y - c.y)), Math.abs(r[1] - (low.y - c.y))) <= 9, JSON.stringify([before, now, top, low]));
    await p.page.click('.card .close');
    await sleep(400);
    check('and its name goes with the selection', (await names()).length === 0, JSON.stringify(await names()));
    await p.ctx.close();
  });

  if (shots) {
    // The states a reader looks at, each on a page opened for it, so the map stands the same in all.
    for (const [size, opts] of [['1366', LAPTOP], ['1689', DESK]]) {
      const { ctx, page } = await session(OWNER, opts);
      await openMap(page, ISLE, 'The Low Isles');
      await begin(page);
      for (const q of QUAD) await click(page, ...q);
      await move(page, 640, 620);
      await sleep(150);
      await shot(page, `desk-${size}-drawing-four-points`);
      await page.keyboard.press('Enter');
      await page.fill('.zf-name', 'Thornmere');
      await page.fill('.zf-kind', 'Forest');
      await page.press('.zf-kind', 'Tab');
      await sleep(150);
      await shot(page, `desk-${size}-card-after-the-last-point`);
      await page.click('.zone-add');
      await idle(page);
      await page.mouse.move(4, 400);
      await sleep(300);
      await shot(page, `desk-${size}-region-selected`);
      await page.click('.zone-reshape');
      await sleep(150);
      await shot(page, `desk-${size}-changing-the-outline`);
      const a = await at(page, ...QUAD[3]);
      const b = await at(page, 570, 540);
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(b.x + 5, b.y + 4, { steps: 8 });
      await sleep(150);
      await shot(page, `desk-${size}-a-snap`);
      await page.mouse.up();
      await page.click('.tool-cancel');
      await sleep(500);
      await shot(page, `desk-${size}-the-question-before-changes-go`);
      await page.click('.discard-yes');
      await page.click('.card .close');
      await add(page, 'Salt Road', [[420, 300], [700, 330], [900, 290], [1150, 340]], 'line');
      await page.fill('.zf-kind', 'Road');
      await page.press('.zf-kind', 'Tab');
      await idle(page);
      await page.mouse.move(4, 400);
      await sleep(300);
      await shot(page, `desk-${size}-line-selected`);
      // One region selected in each of three colours.
      await page.click('.card .close');
      await openCard(page, 860, 620);
      for (const colour of ['Red', 'Indigo', 'Gold']) {
        await page.click(`.zone-card .swatch[aria-label="${colour}"]`);
        await idle(page);
        await page.mouse.move(4, 400);
        await sleep(250);
        await shot(page, `desk-${size}-region-selected-${colour.toLowerCase()}`);
      }
      await ctx.close();
    }
  }
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('walk/picture-c.mjs')) {
  const named = process.argv[2];
  const site = await serve(process.env.MAPPER_DIST ?? 'dist', Number(process.env.MAPPER_PORT ?? 4311));
  const watchdog = setTimeout(() => {
    console.error('picture-c: watchdog, 480 s');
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
    await zonesWalk({ browser, which, check, base: site.url, only: process.env.PART?.split(',') ?? null, shots: process.env.SHOTS ?? null });
    await Promise.race([browser.close(), sleep(20_000)]);
    console.log(`picture-c ${which}: ${checks - fails.length} of ${checks} checks passed`);
    for (const f of fails) console.log(`  FAIL ${f}`);
    failed += fails.length;
  }
  clearTimeout(watchdog);
  await Promise.race([site.close(), sleep(5000)]);
  process.exit(failed ? 1 : 0);
}
