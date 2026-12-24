// Picture maps at their edges, played on the same made-up world as walk/picture-a.mjs: an element that is
// already on a map whose Pins are still arriving, a double click that would run on into the next page or button, a
// phone's room with long names and things going wrong, a choice put down, a second press that slips, what
// a press on the sign and on the bar's buttons reaches, a path too long for its row, and maps whose size
// cannot be known. No recording is needed.
//   npm run build && node walk/picture-edges.mjs [chromium|webkit]     (both when neither is named)
// MAPPER_DIST, MAPPER_PORT, SHOW=1, PART=late,twice and SHOTS=<folder> work as in walk/picture-a.mjs.
import { chromium, webkit } from '@playwright/test';
import { C, COAST, DESK, HARBOUR, id, ISLE, L, OWNER, pages, PHONE, PIC, PLAN, READER, sleep, WORLD } from './picture-a.mjs';
import { serve } from './serve.mjs';

const WAIT = 'Placing starts once this map’s pins have been read.';

export async function edgesWalk({ browser, which, check: count, base, only = null }) {
  const check = (label, ok, detail = '') => count(`${which} ${label}`, ok, detail);
  const { session, until, openMap, text, at, nameNow, posts, row, drag, room } = pages({ browser, which, base });
  const part = async (name, fn) => {
    if (only && !only.includes(name)) return;
    try {
      await fn();
    } catch (e) {
      check(`part ${name} ran to its end`, false, String(e?.stack ?? e).split('\n').slice(0, 12).join(' ').slice(0, 900));
    }
  };
  const pinsOf = (keel, map, el) => keel.rows(WORLD, 'pin').filter((r) => r.map === map && r.element_id === el);
  const click = async (page, x, y, o) => {
    const p = await at(page, x, y);
    await page.mouse.click(p.x, p.y, o);
  };
  const settled = (page) => until(page, () => window.__mapper.scene?.complete === true && !/is being/.test(document.querySelector('.status')?.textContent ?? ''), null, 15_000);
  const chosen = (page) => page.evaluate(() => document.querySelector('.board-row[aria-pressed="true"] .row-name')?.textContent ?? null);

  // late. A world of over 1,000 Pins, whose maps read their own as they open: nothing is placed until they
  // have come, and an element on the map is never placed a second time.
  await part('late', async () => {
    const many = (rows) => {
      for (let i = 0; i < 1100; i++) rows.pin.push({ id: id(10_000 + i), name: '', map: PLAN, element_type: 'location', element_id: L.inn, x: i, y: i });
    };
    for (const when of ['before', 'after']) {
      const { keel, ctx, page } = await session(OWNER, DESK, { mod: many });
      // The Pins are held back until the press was made, however long that takes a busy machine.
      let pressed;
      keel.fault({ on: (r) => r.m === 'GET' && r.path === '/pin/' && r.q.includes(ISLE), until: new Promise((r) => (pressed = r)) });
      await page.click(`button.map-row[data-map="${ISLE}"]`);
      await row(page, 'Ada').waitFor({ timeout: 8000 });
      await row(page, 'Ada').click();
      const said = await text(page, '.place-hint');
      const arrived = await page.evaluate(() => window.__mapper.scene?.counts.pins);
      if (when === 'before') {
        await click(page, 500, 250);
        await sleep(300);
        check('late: pressed while the Pins arrive, nothing is placed, and the list says why', arrived === 0 && posts(keel).length === 0 && said === WAIT, JSON.stringify({ arrived, said, posts: posts(keel) }));
      }
      pressed();
      await settled(page);
      await sleep(400);
      if (when === 'after') await click(page, 500, 250);
      await sleep(600);
      check(`late: an element already on the map, chosen before its Pin had come and pressed ${when}, is not placed twice`, pinsOf(keel, ISLE, C.ada).length === 1 && posts(keel).length === 0, JSON.stringify(posts(keel)));
      if (when === 'after') {
        await row(page, 'Ben').click();
        await click(page, 900, 250);
        await sleep(600);
        check('late: once they have come, placing works', pinsOf(keel, ISLE, C.ben).length === 1);
      }
      await ctx.close();
    }
  });

  // twice. A double click on Go in, and on a step of the path, does one thing.
  await part('twice', async () => {
    const { keel, ctx, page } = await session(OWNER, DESK);
    await openMap(page, ISLE, 'The Low Isles');
    await page.selectOption('#board-type', 'character');
    await click(page, 1080, 560);
    await sleep(700);
    const b = await page.locator('.card .go-in').boundingBox();
    // Where the next map's list has a row, whatever stands there on this one.
    const x = b.x + 10;
    const y = b.y + b.height / 2;
    await page.mouse.dblclick(x, y, { delay: 40 });
    await until(page, () => document.querySelector('.map-name')?.textContent === 'The Long East Coast');
    await settled(page);
    await sleep(800);
    const picked = await chosen(page);
    await click(page, 300, 700);
    await sleep(700);
    check('twice: a double click on Go in chooses no one on the map it opens, and the next press there saves nothing', picked === null && posts(keel).length === 0 && (await nameNow(page)) === 'The Long East Coast', JSON.stringify({ picked, posts: posts(keel) }));
    await ctx.close();
    const r = await session(READER, DESK);
    await openMap(r.page, HARBOUR, 'The Old Harbour');
    await r.page.locator('.path-step', { hasText: 'Saltmarsh Town' }).dblclick({ position: { x: 12, y: 10 }, delay: 40 });
    await settled(r.page);
    await sleep(600);
    check('twice: a double click on a step of the path goes one map up, not two', (await nameNow(r.page)) === 'Saltmarsh Town', await nameNow(r.page));
    // The name beside a Pin is its Pin's: a double press there goes in.
    await r.page.goBack();
    await r.page.goBack();
    await r.page.waitForSelector('.world-page .map-row');
    await openMap(r.page, ISLE, 'The Low Isles');
    const name = await r.page.evaluate(() => { const l = window.__mapper.labels.find((q) => q.text === 'East Coast'); const c = document.querySelector('canvas.surface-flat').getBoundingClientRect(); return l && { x: c.left + (l.rect[0] + l.rect[2]) / 2 + 12, y: c.top + (l.rect[1] + l.rect[3]) / 2 }; });
    await r.page.mouse.dblclick(name.x, name.y);
    await until(r.page, () => document.querySelector('.map-name')?.textContent === 'The Long East Coast', null, 4000);
    check('twice: a double press on a place’s name goes in', (await nameNow(r.page)) === 'The Long East Coast', await nameNow(r.page));
    await r.ctx.close();
  });

  // doors. A double click on what opens another page, or puts another button in its place, does what one does.
  await part('doors', async () => {
    const charts = (rows) => {
      for (let i = 0; i < 30; i++) rows.map.push({ id: id(700 + i), name: `Aa chart ${i}`, width: 1000, height: 1000, image_url: PIC('town') });
    };
    // Two presses that a busy machine made further apart than a double press are two presses, and the second one's own: made again.
    const before = () => addEventListener('pointerdown', (e) => (window.__downs ??= []).push(e.timeStamp), true);
    const tooFar = async (page, what) => {
      const apart = Math.round(await page.evaluate(() => window.__downs.at(-1) - window.__downs.at(-2)));
      if (apart > 480) console.log(`  ${what}: pressed ${apart} ms apart, made again`);
      return apart > 480;
    };
    const widths = [[800, 1], [1000, 1]];
    for (const [width, turn] of widths) {
      const { keel, ctx, page } = await session(OWNER, { viewport: { width, height: 900 } }, { mod: charts, before });
      const boxes = (q) => page.evaluate((s) => [...document.querySelectorAll(s)].map((e) => { const r = e.getBoundingClientRect(); return { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom }; }), q);
      const more = page.locator('.part-more button').last();
      // Where the elements stand on a map, and a map's row that stands there on the world's page.
      await page.click('button.map-row >> nth=2');
      await page.waitForSelector('.board-row');
      await settled(page);
      const list = await boxes('.board-row');
      await page.goBack();
      await page.waitForSelector('.world-page .map-row');
      await sleep(300);
      if (await more.count()) await more.click();
      await sleep(600);
      let spot = null;
      for (const m of await boxes('button.map-row')) for (const r of list) {
        const [x0, x1, y0, y1] = [Math.max(m.x0, r.x0), Math.min(m.x1, r.x1), Math.max(m.y0, r.y0), Math.min(m.y1, r.y1)];
        if (!spot && x1 - x0 > 20 && y1 - y0 > 12 && y1 < 900) spot = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
      }
      await page.mouse.dblclick(spot.x, spot.y, { delay: 40 });
      if ((await tooFar(page, `a map's row at ${width}`)) && turn < 5) {
        widths.push([width, turn + 1]);
        await ctx.close();
        continue;
      }
      await page.waitForSelector('.board-row');
      await settled(page);
      await sleep(800);
      const picked = await chosen(page);
      const middle = await page.evaluate(() => { const f = window.__mapper.scene.frame; return window.__mapper.pointOf(f.w * 0.3, f.h * 0.2, 0); });
      await page.mouse.click(middle.x, middle.y);
      await sleep(600);
      check(`doors: a map's row double-clicked in a window ${width} wide opens it and chooses no one, and the next press saves nothing`, picked === null && posts(keel).length === 0, JSON.stringify({ spot, picked, posts: posts(keel) }));
      await ctx.close();
    }
    const undos = [['at a desk', DESK, 150, 0], ['at a desk, the answer slow', DESK, 300, 120], ['on a phone', PHONE, 200, 0]].map((x) => [...x, 1]);
    for (const [how, opts, gap, delayMs, turn] of undos) {
      const { keel, ctx, page } = await session(OWNER, opts, { before });
      await openMap(page, ISLE, 'The Low Isles');
      await click(page, 760, 660);
      await sleep(700);
      await page.click('.card .take-off');
      await sleep(600);
      await page.click('.card .take-off-yes');
      await sleep(900);
      const off = pinsOf(keel, ISLE, C.ada).length;
      if (delayMs) keel.fault({ on: (r) => r.m === 'POST', delayMs });
      const b = await page.locator('.board-bar .undo').boundingBox();
      for (const wait of [gap, 900]) {
        await page.mouse.click(b.x + 20, b.y + b.height / 2);
        await sleep(wait);
      }
      if ((await tooFar(page, how)) && turn < 5) {
        undos.push([how, opts, gap, delayMs, turn + 1]);
        await ctx.close();
        continue;
      }
      check(`doors: Undo double-clicked undoes once, ${how}`, off === 0 && pinsOf(keel, ISLE, C.ada).length === 1 && posts(keel).map((w) => w.split(' ')[0]).join() === 'DELETE,POST' && (await page.locator('.board-bar .redo').isVisible()), posts(keel).join(' | '));
      await ctx.close();
    }
    // Back, and the press that opens a long path: the next page's own Back, and a step, stand in their places.
    const mod = (rows) => {
      for (let i = 0; i < 60; i++) rows.map.push({ id: id(1000 + i), name: `Deep ${i}`, width: 1200, height: 900, image_url: PIC('coast'), parent_map: i ? id(999 + i) : COAST });
    };
    const { ctx, page } = await session(READER, DESK, { mod });
    await page.locator('.part-more button').last().click();
    await openMap(page, id(1059), 'Deep 59');
    const fold = await page.locator('.path-more').boundingBox();
    await page.mouse.dblclick(fold.x + fold.width / 2, fold.y + fold.height / 2, { delay: 40 });
    await sleep(700);
    check('doors: the press that opens a long path, double-clicked, only opens it', (await nameNow(page)) === 'Deep 59' && (await page.locator('.path.opened').count()) === 1, await nameNow(page));
    for (const step of ['Deep 58', 'The Low Isles']) {
      await page.locator('.path-step', { hasText: new RegExp(`^${step}$`) }).click();
      await until(page, (n) => document.querySelector('.map-name')?.textContent === n, step);
      await settled(page);
      await sleep(700);
    }
    const back = await page.locator('.bar .back').boundingBox();
    await page.mouse.dblclick(back.x + 14, back.y + back.height / 2, { delay: 40 });
    await sleep(1000);
    check('doors: Back double-clicked goes back once', (await nameNow(page)) === 'Deep 58', await nameNow(page));
    await ctx.close();
  });

  // placed. An element made from a sketch whose Pin was refused, then placed from the list: once is enough.
  await part('placed', async () => {
    const { keel, ctx, page } = await session(OWNER, DESK);
    await openMap(page, ISLE, 'The Low Isles');
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/pin/', then: { status: 500, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: '{"error":{"code":"internal","message":"x"}}' } });
    const p = await at(page, 400, 800);
    await page.mouse.dblclick(p.x, p.y);
    await page.waitForSelector('#sketch-name');
    await page.fill('#sketch-name', 'Dora');
    await page.keyboard.press('Enter');
    await page.click('.sketch-card .type-row[data-type="character"]');
    await page.waitForSelector('.board-made .place-it');
    await sleep(700);
    await page.selectOption('#board-type', 'location');
    await page.selectOption('#board-type', 'character');
    await row(page, 'Dora').click();
    await sleep(100);
    await click(page, 500, 250);
    await sleep(900);
    const dora = keel.rows(WORLD, 'character').find((r) => r.name === 'Dora');
    const offered = await page.locator('.place-it').count();
    if (offered) await page.click('.place-it');
    await sleep(700);
    check('placed: an element placed from the list is no more offered by Place it, and stands once', offered === 0 && pinsOf(keel, ISLE, dora.id).length === 1, JSON.stringify({ offered, pins: pinsOf(keel, ISLE, dora.id).length }));
    await ctx.close();
  });

  // choice. An element chosen and put down again, or out of sight, is not placed by a later press.
  await part('choice', async () => {
    const ways = {
      'after Escape': async (page) => page.keyboard.press('Escape'),
      'after the list is closed': async (page) => page.click('.board-toggle'),
      'after the list is filtered to others': async (page) => page.fill('#board-filter', 'zzz'),
      'by the press that closes a card opened to read': async (page) => {
        await click(page, 620, 420);
        await sleep(700);
      },
    };
    for (const [how, act] of Object.entries(ways)) {
      const { keel, ctx, page } = await session(OWNER, DESK);
      await openMap(page, ISLE, 'The Low Isles');
      await page.selectOption('#board-type', 'character');
      await row(page, 'Ben').click();
      await act(page);
      await sleep(300);
      await click(page, 500, 300);
      await sleep(500);
      check(`choice: nothing is placed ${how}`, posts(keel).length === 0, posts(keel).join());
      if (how.startsWith('by the press')) {
        await click(page, 500, 300);
        await sleep(500);
        check('choice: the choice stands, and the press after it places', pinsOf(keel, ISLE, C.ben).length === 1);
      }
      await ctx.close();
    }
    // What a press with a choice never does (it did not before either): off the picture, by another button, in a drag.
    const { keel, ctx, page } = await session(OWNER, DESK);
    await openMap(page, ISLE, 'The Low Isles');
    await page.selectOption('#board-type', 'character');
    await row(page, 'Ben').click();
    await click(page, -30, 500);
    await sleep(300);
    const off = posts(keel).length;
    const p = await at(page, 500, 300);
    await drag(page, p, { x: p.x + 24, y: p.y + 20 });
    await sleep(300);
    const dragged = posts(keel).length;
    if (which === 'chromium') await click(page, 500, 300, { button: 'right' });
    await sleep(300);
    check('choice: a press off the picture, a drag and the right button place nothing', off === 0 && dragged === 0 && posts(keel).length === 0 && (await chosen(page)) === 'Ben', JSON.stringify([off, dragged, posts(keel)]));
    await ctx.close();
  });

  // press. What a press reaches: a second one that slips, the sign's own edge.
  await part('press', async () => {
    const { keel, ctx, page } = await session(OWNER, DESK);
    await openMap(page, ISLE, 'The Low Isles');
    const p = await at(page, 1080, 560);
    await page.mouse.click(p.x + 14, p.y - 18);
    await sleep(150);
    check('press: on the sign’s far corner is a press on its Pin', (await page.evaluate(() => window.__mapper.selection)).join() === `pin:${id(100)}`, await page.evaluate(() => window.__mapper.selection.join()));
    await page.keyboard.press('Escape');
    await sleep(700);
    await page.mouse.click(p.x, p.y);
    await sleep(80);
    await page.mouse.down();
    await page.mouse.move(p.x + 4, p.y + 2);
    await page.mouse.move(p.x + 8, p.y + 3);
    await page.mouse.up();
    await sleep(600);
    check('press: a second press that slips 8 pixels goes in, and moves nothing', (await nameNow(page)) === 'The Long East Coast' && posts(keel).length === 0, JSON.stringify([await nameNow(page), posts(keel)]));
    await ctx.close();
  });

  // room. On a phone the map keeps 70% of the height whatever is said over it, for someone who can write.
  await part('room', async () => {
    const LONG = 'The Eastern Marches and the Drowned Coast';
    const LONGER = 'The Exceedingly Long and Winding Coast of the Eastern Marches as the Cartographers of Old Saltmarsh Drew It in the Year of the Flood';
    const maps = [
      { id: id(220), name: LONG, image_url: PIC('coast'), parent_map: ISLE },
      { id: id(221), name: `${LONG}.`, depth: 40, image_url: PIC('coast'), parent_map: ISLE },
      { id: id(222), name: 'The Eastern Marches', image_url: PIC('missing'), parent_map: ISLE },
      { id: id(223), name: LONGER, image_url: PIC('coast'), parent_map: HARBOUR },
      { id: id(225), name: 'A lost picture', image_url: PIC('missing') },
      { id: id(224), name: `${LONGER} again`, depth: 40, image_url: PIC('missing'), parent_map: HARBOUR },
    ];
    const { keel, ctx, page, enter } = await session(OWNER, PHONE, { mod: (rows) => {
      for (const m of maps) rows.map.push({ width: 1200, height: 900, ...m });
      rows.pin.push({ id: id(320), name: '', map: id(224), element_type: 'character', element_id: C.cy, x: 600, y: 450 });
    } });
    const back = async () => {
      await page.goBack();
      await page.waitForSelector('.world-page .map-row');
    };
    const go = async (m) => {
      const more = page.locator('.part-more button');
      if (!(await page.locator(`button.map-row[data-map="${m.id}"]`).count())) await more.last().click();
      await openMap(page, m.id, m.name);
    };
    await go({ id: HARBOUR, name: 'The Old Harbour' });
    const list = await page.locator('.list-toggle').boundingBox();
    await page.touchscreen.tap(list.x + list.width / 2, list.y + list.height - 4);
    await sleep(500);
    check('room: a tap at the foot of List opens the list, not a map of the path', (await nameNow(page)) === 'The Old Harbour' && (await page.locator('.maplist').isVisible()), await nameNow(page));
    await page.goto(`${base}/`);
    await enter();
    for (const m of maps) {
      await go(m);
      const r = await room(page);
      check(`room: ${m.name.slice(0, 44)}${m.depth ? ', a depth' : ''}${m.image_url === PIC('missing') ? ', its picture failed' : ''}: 70% or more`, r.clear >= 0.7 && r.bare >= 0.7 && r.wide, JSON.stringify(r));
      if (m.id !== id(224)) await back();
    }
    // The fullest case: a long name, four parents, a depth, a picture that failed, and a save that failed.
    keel.fault({ on: (r) => r.m === 'PATCH', then: { status: 500, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: '{"error":{"code":"internal","message":"x"}}' } });
    const p = await at(page, 600, 450);
    const q = await at(page, 700, 520);
    if (which === 'chromium') {
      const cdp = await ctx.newCDPSession(page);
      const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
      await touch('touchStart', [p]);
      for (let i = 1; i <= 6; i++) await touch('touchMove', [{ x: p.x + ((q.x - p.x) * i) / 6, y: p.y + ((q.y - p.y) * i) / 6 }]);
      await touch('touchEnd', []);
    } else await drag(page, p, q);
    await until(page, () => !!document.querySelector('.board-status:not([hidden])'), null, 6000);
    await sleep(200);
    const r = await room(page);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${which}-phone-390-fullest.png` });
    const said = await page.evaluate(() => { const e = document.querySelector('.board-status'); const b = e.getBoundingClientRect(); const at = document.elementFromPoint(b.left + 20, b.top + 8); return { words: e.innerText, seen: e.contains(at) }; });
    check('room: with a save that failed said over it as well: 70% or more, and the words in sight', r.clear >= 0.7 && r.bare >= 0.7 && /was not saved/.test(said.words) && said.seen, JSON.stringify({ r, said }));
    await ctx.close();
  });

  // path. A path too long for its row: its first map in reach, the ones between behind one press.
  await part('path', async () => {
    const mod = (rows) => {
      for (let i = 0; i < 60; i++) rows.map.push({ id: id(1000 + i), name: `Deep ${i}`, width: 1200, height: 900, image_url: PIC('coast'), parent_map: i ? id(999 + i) : COAST });
    };
    const { ctx, page } = await session(READER, DESK, { mod });
    await page.locator('.part-more button').last().click();
    await openMap(page, id(1059), 'Deep 59');
    const inReach = (want) => page.evaluate((w) => {
      const b = [...document.querySelectorAll('.path-step')].find((e) => e.textContent === w);
      const r = b?.getBoundingClientRect();
      return !!r && r.width > 0 && b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    }, want);
    check('path: a long path keeps its outermost map and its nearest in reach of a mouse', (await inReach('The Low Isles')) && (await inReach('Deep 58')) && !(await inReach('Deep 20')), JSON.stringify([await inReach('The Low Isles'), await inReach('Deep 58')]));
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${which}-path-folded.png`, clip: { x: 0, y: 0, width: 900, height: 160 } });
    await page.click('.path-more');
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${which}-path-opened.png`, clip: { x: 0, y: 0, width: 900, height: 240 } });
    const open = await inReach('The Long East Coast');
    const box = await page.locator('.path').boundingBox();
    await page.mouse.move(box.x + 60, box.y + 20);
    await page.mouse.wheel(0, 4000);
    await sleep(400);
    check('path: the press between them shows the rest, the wheel reaching the last', open && (await inReach('Deep 57')), JSON.stringify([open, await inReach('Deep 57')]));
    await page.mouse.wheel(0, -4000);
    await sleep(400);
    await page.locator('.path-step', { hasText: 'The Long East Coast' }).click();
    check('path: one of them opens its map', await until(page, () => document.querySelector('.map-name')?.textContent === 'The Long East Coast'), await nameNow(page));
    await ctx.close();
  });

  // sizes. No tools where the place of a Pin cannot be known, and one line says why.
  await part('sizes', async () => {
    const { ctx, page } = await session(OWNER, DESK, { mod: (rows) => {
      rows.map.push({ id: id(210), name: 'An http chart', image_url: 'http://example.com/chart.png' }, { id: id(211), name: 'Half sized', width: 1800, image_url: PIC('unsized') }, { id: id(212), name: 'An http chart with its size', width: 900, height: 600, image_url: 'http://example.com/chart.png' });
    } });
    for (const [m, name, tools, why] of [[210, 'An http chart', false, 'its picture is not drawn'], [211, 'Half sized', false, 'only one side of its size written'], [212, 'An http chart with its size', true, null]]) {
      await openMap(page, id(m), name);
      const now = await page.evaluate(() => ({ on: window.__mapper.board?.on ?? false, said: document.querySelector('.status').innerText }));
      check(`sizes: ${name}: ${tools ? 'placed on as any other' : 'no tools, and why'}`, now.on === tools && (!why || now.said.includes(why)), JSON.stringify(now));
      await page.goBack();
      await page.waitForSelector('.world-page .map-row');
    }
    await ctx.close();
  });

  // depth. A layout in 3D opens with its lines off; a Pin pressed there still shows its own.
  await part('depth', async () => {
    const { ctx, page } = await session(READER, DESK, { mod: (rows) => {
      rows.map.push({ id: id(230), name: 'Kin in depth', width: 1000, height: 1000, depth: 500, x_layout: { method: 'by-hand-test' } });
      const pin = (n, type, el, x, y, z) => rows.pin.push({ id: id(n), name: '', map: id(230), element_type: type, element_id: el, x, y, z });
      pin(330, 'location', L.coast, 200, 200, 100);
      pin(331, 'location', L.town, 800, 800, 300);
      pin(332, 'character', C.cy, 300, 800, 200);
    } });
    await openMap(page, id(230), 'Kin in depth');
    const on = await until(page, () => window.__mapper.view3d?.state === 'on', null, 20_000);
    await sleep(700);
    const p = await page.evaluate((i) => window.__mapper.screenOf(i), `pin:${id(330)}`);
    await page.mouse.click(p.x, p.y);
    await sleep(700);
    const focus = await page.evaluate(() => window.__mapper.view3d.focus);
    check('depth: a Pin pressed in 3D shows its own links while the lines are off', on && (await page.evaluate(() => window.__mapper.linesShown)) === false && focus?.pins === 2 && focus?.lines === 1, JSON.stringify({ on, focus }));
    await ctx.close();
  });
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('walk/picture-edges.mjs')) {
  const named = process.argv[2];
  const site = await serve(process.env.MAPPER_DIST ?? 'dist', Number(process.env.MAPPER_PORT ?? 4311));
  const watchdog = setTimeout(() => {
    console.error('picture-edges: watchdog, 480 s');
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
    await edgesWalk({ browser, which, check, base: site.url, only: process.env.PART?.split(',') ?? null });
    await Promise.race([browser.close(), sleep(20_000)]);
    console.log(`picture-edges ${which}: ${checks - fails.length} of ${checks} checks passed`);
    for (const f of fails) console.log(`  FAIL ${f}`);
    failed += fails.length;
  }
  clearTimeout(watchdog);
  await Promise.race([site.close(), sleep(5000)]);
  process.exit(failed ? 1 : 0);
}
