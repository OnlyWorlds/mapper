// The line of time under a map, played on the made-up world of walk/picture-a.mjs with dates given to it: three
// regions that share a border, the middle one changing hands twice, a fight that begins and ends on one date, an
// event whose end is before its start, a Location from below zero, a thing with no date, a Pin whose element is
// not served and a Narrative. What stands on the map at each date, play, the keys, what brings all dates back,
// a card whose thing is not there, From and Until, the calendar, a map only in this browser, 3D and a phone.
//   npm run build && node walk/time.mjs [chromium|webkit]     (both when neither is named)
// MAPPER_DIST, MAPPER_PORT, SHOW=1, PART=dates,play and SHOTS=<folder> work as in walk/picture-a.mjs.
import { chromium, webkit } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { C, COAST, DESK, id, island, ISLE, L, LAYOUT, OWNER, pages, PHONE, READER, sleep, WORLD } from './picture-a.mjs';
import { serve } from './serve.mjs';

const LAPTOP = { viewport: { width: 1366, height: 650 } };
const FEN = id(60);
const Z = { west: id(300), march1: id(301), march2: id(302), march3: id(303), east: id(304) };
const E = { ford: id(360), muddle: id(361), song: id(362), unseen: id(999) };
const MARKS = [-40, 100, 200, 210, 250, 260, 280, 320];

/** `far`: the first date of all, for a long empty stretch before the rest. */
export const dated = (far = -40, more = null) => (rows, world) => {
  const square = (zone, n, points) => points.map(([x, y], i) => ({ id: id(n + i), name: '', map: ISLE, zone, x, y, order: i }));
  const land = (x) => [[x, 250], [x + 300, 250], [x + 300, 600], [x, 600]];
  rows.zone.push(
    { id: Z.west, name: 'Westmark', shape: 'polygon', start_date: 100, atlas_color: '#3d6fd1' },
    { id: Z.march1, name: 'The March, under Westmark', shape: 'polygon', start_date: 100, end_date: 200, atlas_color: '#3d6fd1' },
    { id: Z.march2, name: 'The March, under Eastmark', shape: 'polygon', start_date: 200, end_date: 320, atlas_color: '#c93a34' },
    { id: Z.march3, name: 'The Free March', shape: 'polygon', start_date: 320, atlas_color: '#8f6f14' },
    { id: Z.east, name: 'Eastmark', shape: 'polygon', start_date: 100, atlas_color: '#c93a34' },
  );
  rows.marker.push(...square(Z.west, 310, land(300)), ...square(Z.march1, 320, land(600)), ...square(Z.march2, 330, land(600)), ...square(Z.march3, 340, land(600)), ...square(Z.east, 350, land(900)));
  rows.event = [{ id: E.ford, name: 'The Fight at the Ford', start_date: 250, end_date: 250 }, { id: E.muddle, name: 'The Muddle', start_date: 280, end_date: 90 }];
  rows.narrative = [{ id: E.song, name: 'The Song of the Ford', start_date: 150, end_date: 160 }];
  const pin = (n, type, el, x, y) => ({ id: id(n), name: '', map: ISLE, element_type: type, element_id: el, x, y });
  rows.pin.push(pin(370, 'event', E.ford, 750, 430), pin(371, 'event', E.muddle, 1000, 760), pin(372, 'narrative', E.song, 420, 760), pin(373, 'location', E.unseen, 1250, 760));
  const say = (list, i, o) => Object.assign(list.find((r) => r.id === i), o);
  say(rows.location, L.coast, { founding_date: far });
  say(rows.location, L.town, { founding_date: 260 });
  say(rows.character, C.ada, { birth_date: 210 });
  more?.(rows, world);
};

/** What stands on the map at a date, worked out here by hand from the rows above. */
const PINS = { [L.coast]: (d) => d >= -40, [L.mill]: () => true, [C.ada]: (d) => d >= 210, [L.town]: (d) => d >= 260, [E.ford]: (d) => d === 250, [E.muddle]: (d) => d === 280, [E.song]: () => true, [E.unseen]: () => true };
const ZONES = { [FEN]: () => true, [Z.west]: (d) => d >= 100, [Z.east]: (d) => d >= 100, [Z.march1]: (d) => d >= 100 && d < 200, [Z.march2]: (d) => d >= 200 && d < 320, [Z.march3]: (d) => d >= 320 };
const there = (table, d) => Object.keys(table).filter((k) => d === null || table[k](d)).sort().join();

/** A calendar of ten months of ten days, its years counted from day 0. */
const calendar = (era) => ({ version: 1, grain: 'day', bundles: { months: { names: ['Thaw', 'Reed', 'Lamb', 'Hay', 'Sun', 'Corn', 'Wine', 'Leaf', 'Frost', 'Wolf'], lengths: Array(10).fill(10) } }, eras: [{ name: era, start: -100000, restart: false }] });

/** Dates in words longer than a phone's line. */
const LONG = { version: 1, grain: 'day', bundles: { months: { names: ['Thaw', 'The Long Remembering', 'Reed'], lengths: [10, 30, 10] } }, eras: [{ name: 'After the Falling of the Tower', start: -100000, restart: false }] };
const longCalendar = (rows) => { rows.construct = [{ id: id(400), name: 'The Tower Count', atlas_calendar: LONG }]; };

export async function timeWalk({ browser, which, check: count, base, only = null, shots = null }) {
  if (shots) mkdirSync(shots, { recursive: true });
  const check = (label, ok, detail = '') => count(`${which} ${label}`, ok, detail);
  const { session, until, openMap, idle, text, at, drag, drawn, room, goBack } = pages({ browser, which, base });
  const part = async (name, fn) => {
    if (only && !only.includes(name)) return;
    try {
      await fn();
    } catch (e) {
      check(`part ${name} ran to its end`, false, String(e?.stack ?? e).split('\n').slice(0, 12).join(' ').slice(0, 1200));
    }
  };
  const shot = async (page, name) => {
    if (!shots) return;
    await page.evaluate(() => document.activeElement?.blur());
    await page.screenshot({ path: `${shots}/${which}-${name}.png` });
  };
  const time = (page) => page.evaluate(() => window.__mapper.time);
  const date = async (page) => (await time(page)).date;
  const pinsNow = (page) => page.evaluate(() => window.__mapper.pins().map((p) => p.element).sort().join());
  const zonesNow = (page) => page.evaluate(() => window.__mapper.zones().map((z) => z.element).sort().join());
  const counts = (page) => page.evaluate(() => window.__mapper.scene.counts);
  const selected = (page) => page.evaluate(() => window.__mapper.selection.join());
  const writes = (keel) => keel.log.filter((r) => !['GET', 'OPTIONS'].includes(r.m));
  const zone = (keel, i) => keel.row(WORLD, 'zone', i);
  const span = (keel, i) => { const z = zone(keel, i); return z && [z.start_date ?? null, z.end_date ?? null].join(' to '); };
  const isle = async (key, view, mod = dated()) => {
    const s = await session(key, view, { mod });
    await openMap(s.page, ISLE, 'The Low Isles');
    return s;
  };
  const key = async (page, ...keys) => {
    await page.focus('.time-track');
    for (const k of keys) await page.keyboard.press(k);
  };
  /** The line on screen: where a place of it stands, and the height it is pressed at. */
  const spot = async (page, x) => {
    const b = await page.locator('.time-track').boundingBox();
    return { x: b.x + 12 + x, y: b.y + b.height / 2 };
  };
  const dotOf = async (page, mark) => { const t = await time(page); return t.dots[t.marks.indexOf(mark)]; };
  const click = async (page, x, y) => {
    const p = await at(page, x, y);
    await page.mouse.click(p.x, p.y);
  };
  /** Another press where the last one was: past the moment in which it would be the second half of a double press. */
  const next = async (page, sel) => {
    await sleep(520);
    await page.click(sel);
  };
  /** What the board says over the map, or null. */
  const status = async (page) => ((await page.locator('.board-status').isVisible().catch(() => false)) ? text(page, '.board-status') : null);
  /** To a mark, by the keys. */
  const goTo = async (page, mark, marks = MARKS) => key(page, 'Home', ...Array(marks.indexOf(mark)).fill('ArrowRight'));
  const westCard = async (page) => {
    await click(page, 420, 300);
    await page.waitForSelector('.zone-card');
  };

  // open (D1, D3). There where something has a date, not there where nothing has; the map opens as it always did.
  await part('open', async () => {
    const { ctx, page, keel, errors } = await isle(READER, LAPTOP);
    const t = await time(page);
    check('D1 a map with dated regions and Pins has the line, and its marks', t.shown && (await page.locator('.time').isVisible()) && t.marks.join() === MARKS.join(), JSON.stringify(t));
    check('D3 it opens with everything on it, at all dates', t.date === null && (await pinsNow(page)) === there(PINS, null) && (await zonesNow(page)) === there(ZONES, null));
    check('at all dates there is no handle, the words stand where the date would, and nothing offers what is there already', (await page.locator('.time-handle').isHidden()) && (await text(page, '.time-now')) === 'All dates' && (await page.locator('.time-all').isHidden()) && (await text(page, '.time-first')) === '-40' && (await text(page, '.time-last')) === '320');
    check('a map that opens reads no calendar where the world has no Construct', !keel.log.some((r) => /construct/.test(r.path)));
    await key(page, 'End');
    check('End is the last mark', (await date(page)) === 320);
    const press = await page.evaluate(() => {
      const [all, now, link] = ['.time-all', '.time-first', '.time-all'].map((s) => getComputedStyle(document.querySelector(s)));
      return { line: all.textDecorationLine, own: link.color !== now.color, seen: all.visibility, state: getComputedStyle(document.querySelector('.time-now')).textDecorationLine };
    });
    check('once a date is chosen, All dates looks as a link does', press.line === 'underline' && press.own && press.seen === 'visible' && press.state === 'none', JSON.stringify(press));
    await page.click('.time-all');
    check('D3 one press brings all dates back, the keyboard on the line', (await date(page)) === null && (await pinsNow(page)) === there(PINS, null) && (await page.evaluate(() => document.activeElement?.className)) === 'time-track');
    await goBack(page);
    await openMap(page, COAST, 'The Long East Coast');
    check('D1 a Pin’s element is dated on every map it stands on', (await time(page)).marks.join() === '260');
    check('open: no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
    const none = await isle(OWNER, LAPTOP, null);
    const box = await none.page.locator('.time').boundingBox();
    check('D1 a map with no date shows nothing of it', !(await time(none.page)).shown && box === null && !(await none.page.locator('.mapview').getAttribute('class')).includes('timed'));
    await none.ctx.close();
    const told = await isle(READER, LAPTOP, (rows) => {
      rows.narrative = [{ id: E.song, name: 'The Song of the Ford', start_date: 150 }];
      rows.pin.push({ id: id(372), name: '', map: ISLE, element_type: 'narrative', element_id: E.song, x: 420, y: 760 });
    });
    check('D1 a Narrative’s date is when it is told: alone it brings no line', !(await time(told.page)).shown);
    await told.ctx.close();
  });

  // dates (D2). What is there at each mark, one before and one after it, against the rows by hand.
  await part('dates', async () => {
    const { ctx, page, errors, keel } = await isle(READER, DESK);
    await page.click('.lines-toggle');
    const wrong = [];
    for (const m of MARKS) {
      await goTo(page, m);
      const got = [await date(page), await pinsNow(page), await zonesNow(page)];
      if (got[0] !== m || got[1] !== there(PINS, m) || got[2] !== there(ZONES, m)) wrong.push([m, ...got]);
    }
    check('D2 at every mark the map holds what its rows say, a moment, an end before its start, a date below zero, no date and an element not served among them', wrong.length === 0, JSON.stringify(wrong).slice(0, 700));
    // Between the marks, by the pointer: any date of the line.
    const between = [];
    for (const [a, b] of [[-40, 100], [100, 200], [210, 250], [280, 320]]) {
      const p = await spot(page, ((await dotOf(page, a)) + (await dotOf(page, b))) / 2);
      await page.mouse.click(p.x, p.y);
      const d = await date(page);
      between.push(d);
      if (!(d > a && d < b) || (await pinsNow(page)) !== there(PINS, d) || (await zonesNow(page)) !== there(ZONES, d)) wrong.push([d, await pinsNow(page), await zonesNow(page)]);
      const marches = (await zonesNow(page)).split(',').filter((z) => [Z.march1, Z.march2, Z.march3].includes(z)).length;
      if (marches !== (d >= 100 ? 1 : 0)) wrong.push(['marches', d, marches]);
    }
    check('D2 and between them; the border that changed hands is one region at every date, never two and never none', wrong.length === 0, JSON.stringify([between, wrong]).slice(0, 700));
    // What is drawn, named, linked and pressed follows.
    await goTo(page, 210);
    await sleep(150);
    const c = await counts(page);
    const names = await page.evaluate(() => [...window.__mapper.labels, ...window.__mapper.zoneNames].map((l) => l.text));
    check('the names and the count follow the date', names.includes('Ada') && !names.includes('Saltmarsh') && !names.includes('The Free March') && c.pins === 5 && c.regions === 4 && (await text(page, '.counts')) === '5 elements · 4 regions · 1 link line', JSON.stringify([names, c, await text(page, '.counts')]));
    const lines = await page.evaluate(() => window.__mapper.lines().map((l) => [l.a, l.b].join('~')));
    check('a link line whose end is not there is not drawn', lines.length === 1 && !lines.some((l) => l.includes(L.town)), lines.join());
    const red = (await drawn(page, 820, 560)).split(',').map(Number);
    await goTo(page, 100);
    await sleep(150);
    const blue = (await drawn(page, 820, 560)).split(',').map(Number);
    check('the border is drawn as it lay: the middle in the colour of who held it', red[0] - red[2] > blue[0] - blue[2] + 15, JSON.stringify([red, blue]));
    await click(page, 750, 430);
    check('a press where a Pin is out of sight finds what is there', (await selected(page)) === `zone:${Z.march1}@${ISLE}`, await selected(page));
    await page.click('.list-toggle');
    const rows = await page.evaluate(() => [...document.querySelectorAll('.maplist .list-rows .row-name')].map((r) => r.textContent));
    check('the List has a row for each that is there', rows.length === (await counts(page)).elements && rows.includes('Westmark') && !rows.includes('Ada'), rows.join());
    check('D5 nothing was written by sliding', writes(keel).length === 0);
    check('dates: no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  });

  // hand (the pointer). A drag, a handle let go near a dot, off the window, two dates in one dot, the break.
  await part('hand', async () => {
    const { ctx, page } = await isle(READER, LAPTOP);
    const [a, b] = [await spot(page, await dotOf(page, 100)), await spot(page, await dotOf(page, 200))];
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    const seen = [];
    for (let i = 1; i <= 10; i++) {
      await page.mouse.move(a.x + ((b.x - 40 - a.x) * i) / 10, a.y);
      seen.push(await date(page));
    }
    const live = await text(page, '.time-now');
    await page.mouse.up();
    check('the handle goes with the pointer, the date under it all the way', seen.every((d, i) => !i || d >= seen[i - 1]) && seen.at(-1) > 150 && seen.at(-1) < 200 && live === String(seen.at(-1)) && (await date(page)) === seen.at(-1), JSON.stringify([seen, live]));
    const h = await page.locator('.time-handle').boundingBox();
    const by = h.x + h.width / 2;
    await page.mouse.move(by + 5, a.y);
    await page.mouse.down();
    check('taken off its middle, it does not jump', (await date(page)) === seen.at(-1));
    await page.mouse.move(b.x + 5 - 6, a.y, { steps: 4 });
    const loose = await date(page);
    await page.mouse.up();
    check('let go near a dot it goes to the dot', loose !== 200 && Math.abs(loose - 200) < 8 && (await date(page)) === 200, String(loose));
    await page.mouse.move(b.x, b.y);
    await page.mouse.down();
    await page.mouse.move(-300, -200, { steps: 5 });
    const far = await date(page);
    await page.mouse.move(5000, 900, { steps: 5 });
    const farther = await date(page);
    await page.mouse.up();
    await page.mouse.move(a.x, a.y);
    check('a drag that leaves the window keeps the handle, and lets it go there', far === -40 && farther === 320 && (await date(page)) === 320, JSON.stringify([far, farther, await date(page)]));
    await ctx.close();
    // The first date far before the rest, and dates that lie too near each other to be told apart.
    const s = await isle(READER, LAPTOP, dated(-3000, (rows) => {
      for (const [i, d] of [[0, 201], [1, 202]]) {
        rows.event.push({ id: id(380 + i), name: `Day ${d}`, start_date: d, end_date: d });
        rows.pin.push({ id: id(385 + i), name: '', map: ISLE, element_type: 'event', element_id: id(380 + i), x: 500 + 90 * i, y: 850 });
      }
    }));
    const t = await time(s.page);
    const box = await s.page.locator('.time-track').boundingBox();
    const long = box.width - 24;
    check('one empty stretch longer than all the rest is drawn short, two strokes across', !!t.gap && t.gap.from === 0 && t.gap.to <= 44.5 && (await s.page.locator('.time-cut').count()) === 2 && Math.abs(t.dots.at(-1) - long) < 1, JSON.stringify(t));
    // Where the line goes on behind it: that date stands under its dot, quiet, and gives way to the handle's.
    const goesOn = () => s.page.evaluate(() => {
      const [w, f] = ['.time-after', '.time-first'].map((q) => document.querySelector(q));
      const track = document.querySelector('.time-track').getBoundingClientRect();
      if (!w) return null;
      const r = w.getBoundingClientRect();
      return { text: w.textContent, seen: getComputedStyle(w).visibility === 'visible', x: r.x + r.width / 2 - track.x - 12, quiet: getComputedStyle(w).color === getComputedStyle(f).color && getComputedStyle(w).fontWeight === getComputedStyle(f).fontWeight, clear: r.x >= f.getBoundingClientRect().right + 5 };
    });
    const behind = await goesOn();
    await key(s.page, 'End');
    const still = await goesOn();
    await key(s.page, 'Home', 'ArrowRight');
    const under = await goesOn();
    await key(s.page, 'Escape');
    check('behind the stretch drawn short it says where the line goes on', behind?.text === '100' && behind.seen && behind.quiet && behind.clear && Math.abs(behind.x - t.gap.to) < 1.5 && still.seen && !under.seen, JSON.stringify([behind, still, under]));
    const scale = (long - t.gap.to) / 220;
    const true_ = t.dots.slice(1).every((x) => [100, 200, 201, 202, 210, 250, 260, 280, 320].some((d) => Math.abs(t.gap.to + (d - 100) * scale - x) < 1));
    check('everything else stays to scale', true_, JSON.stringify([scale, t.dots]));
    check('dots within six pixels are one', t.marks.length === 10 && t.dots.length < 10 && t.dots.every((x, i) => !i || x - t.dots[i - 1] >= 6), JSON.stringify(t.dots));
    await key(s.page, 'Home');
    const walked = [];
    for (let i = 0; i < 10; i++) {
      walked.push(await date(s.page));
      await s.page.keyboard.press('ArrowRight');
    }
    check('the arrows walk through each date of one dot', walked.join() === t.marks.join(), walked.join());
    await key(s.page, 'Escape');
    await shot(s.page, 'break-1366');
    await s.ctx.close();
  });

  // keys. Mark to mark, the ends, Escape; what a screen reader is told.
  await part('keys', async () => {
    const { ctx, page } = await isle(READER, LAPTOP);
    const aria = () => page.evaluate(() => Object.fromEntries(['role', 'aria-label', 'aria-valuetext', 'aria-valuenow', 'aria-valuemin', 'aria-valuemax'].map((a) => [a, document.querySelector('.time-track').getAttribute(a)])));
    const first = await aria();
    check('the line is a slider with a name, and says All dates', first.role === 'slider' && first['aria-label'] === 'Date' && first['aria-valuetext'] === 'All dates', JSON.stringify(first));
    await key(page, 'ArrowRight');
    const one = await date(page);
    await page.keyboard.press('ArrowUp');
    const two = await date(page);
    await page.keyboard.press('ArrowLeft');
    const back = await date(page);
    await page.keyboard.press('ArrowLeft');
    check('the arrows go from mark to mark, and the first holds', [one, two, back, await date(page)].join() === '-40,100,-40,-40');
    await page.keyboard.press('End');
    const said = await aria();
    check('the date is said to a screen reader', said['aria-valuetext'] === '320' && said['aria-valuenow'] === '320' && said['aria-valuemin'] === '-40' && said['aria-valuemax'] === '320', JSON.stringify(said));
    await page.keyboard.press('Home');
    const cam = () => page.evaluate(() => JSON.stringify(window.__mapper.camera));
    const c = await cam();
    await page.keyboard.press('ArrowDown');
    check('Home is the first, and no key of the line moves the map', (await date(page)) === -40 && (await cam()) === c);
    await page.keyboard.press('End');
    await click(page, 420, 300);
    const mark = await selected(page);
    await page.focus('.time-track');
    await page.keyboard.press('Escape');
    check('Escape is All dates, and leaves the card open', (await date(page)) === null && (await selected(page)) === mark && (await page.locator('.card').isVisible()));
    await page.keyboard.press('Escape');
    check('once more, it closes the card as anywhere', (await selected(page)) === '');
    await ctx.close();
  });

  // play (D4). From mark to mark, each lit while it stays; stopped by a touch, and at the last; less motion.
  await part('play', async () => {
    const { ctx, page, keel, errors } = await isle(READER, LAPTOP);
    await page.evaluate(() => {
      const log = (window.__stops = []);
      const t0 = performance.now();
      const read = () => {
        const now = window.__mapper.time;
        if (!now) return;
        const { date, playing, lit } = now;
        const last = log.at(-1);
        if (!last || last.date !== date || last.playing !== playing) log.push({ date, playing, lit: lit.length, t: Math.round(performance.now() - t0) });
        requestAnimationFrame(read);
      };
      read();
    });
    const outside = async () => [await drawn(page, 450, 250, 0, 4), await drawn(page, 1050, 250, 0, 4)].join(' ');
    const unlit = await outside();
    await page.click('.time-play');
    check('play begins at the first dot, from all dates', (await date(page)) === -40 && (await text(page, '.time-play')) === 'Pause');
    await until(page, () => window.__mapper.time.date === 100);
    const lit = (await time(page)).lit.sort().join();
    const light = async (x, y, dx, dy) => Math.min(...(await drawn(page, x, y, dx, dy)).split(',').map(Number));
    // Within the foot of the blue region and of the red one, on both sides of the border two of them share; and out
    // of each foot, where the map stays as it is.
    const band = [await light(450, 250, 0, -3), await light(1050, 250, 0, -3), await light(900, 425, -3, 0), await light(900, 425, 3, 0)];
    const out = await outside();
    await shot(page, 'play-region-1366');
    check('a region that has just begun has a light band inside its edge, and nothing outside it', band.every((n) => n >= 225) && out === unlit, JSON.stringify([band, unlit, out]));
    check('what begins at a stop is lit, and nothing else', lit === [Z.west, Z.march1, Z.east].map((z) => `zone:${z}@${ISLE}`).sort().join(), lit);
    await until(page, () => window.__mapper.time.date === 250, null, 15_000);
    await sleep(120);
    const at250 = (await time(page)).lit;
    const [glow, ground] = [await drawn(page, 750, 430, -11, 0), await drawn(page, 750, 430, -24, 0)];
    const ring = await Promise.all([[-8, 0], [8, 0], [0, 8], [0, -8]].map(([dx, dy]) => light(750, 430, dx, dy)));
    check('a Pin that has just begun has a light ring outside its own, in a red region too', ring.every((n) => n >= 225), ring.join());
    check('a moment has its stop, lit and named', at250.join() === `pin:${id(370)}` && glow !== ground && (await page.evaluate(() => window.__mapper.labels.some((l) => l.text === 'The Fight at the Ford'))), JSON.stringify([at250, glow, ground]));
    await shot(page, 'play-1366');
    await until(page, () => !window.__mapper.time.playing, null, 25_000);
    const stops = await page.evaluate(() => window.__stops);
    const played = stops.filter((s) => s.playing);
    check('D4 play goes through every mark, in order, and stops at the last', played.map((s) => s.date).join() === MARKS.join() && (await date(page)) === 320 && (await text(page, '.time-play')) === 'Play' && (await time(page)).lit.length === 0, JSON.stringify(stops));
    const stays = played.map((s, i) => (played[i + 1] ?? stops.at(-1)).t - s.t);
    check('a stop lasts long enough to read a name, and longer where more begins', stays.every((ms) => ms >= 1250) && stays[1] > stays[0] + 400, stays.join());
    await page.click('.time-play');
    check('pressed again at the last, it begins again', (await date(page)) === -40 && (await time(page)).playing);
    // Touched, it stops: by the line, a key, All dates and its own press.
    await sleep(600);
    const p = await spot(page, await dotOf(page, 260));
    await page.mouse.click(p.x, p.y);
    const byLine = await time(page);
    await page.click('.time-play');
    await key(page, 'ArrowLeft');
    const byKey = await time(page);
    await sleep(600);
    await page.click('.time-play');
    await sleep(600);
    await page.click('.time-play');
    const byPress = await time(page);
    await sleep(600);
    await page.click('.time-play');
    await page.click('.time-all');
    const byAll = await time(page);
    await sleep(1900);
    check('D4 it stops when the line is touched, by a press, a key, Pause or All dates, and stays stopped', [byLine, byKey, byPress, byAll, await time(page)].every((t) => !t.playing) && byLine.date === 260 && (await date(page)) === null, JSON.stringify([byLine, byKey, byPress, byAll].map((t) => [t.playing, t.date])));
    await page.dblclick('.time-play');
    check('a double press on Play plays', (await time(page)).playing);
    await page.setViewportSize({ width: 900, height: 640 });
    await sleep(250);
    // Read at one moment: play goes on meanwhile.
    const [small, box, handle] = await page.evaluate(() => {
      const at = (sel) => { const { x, width } = document.querySelector(sel).getBoundingClientRect(); return { x, width }; };
      return [window.__mapper.time, at('.time-track'), at('.time-handle')];
    });
    check('the window made smaller while it plays: it plays on, the line and its handle at their new places', small.playing && Math.abs(small.dots.at(-1) - (box.width - 24)) < 1 && Math.abs(handle.x + handle.width / 2 - (box.x + 12 + small.dots[small.marks.indexOf(small.date)])) < 1.5, JSON.stringify([small, box, handle]));
    // The map left while it plays, and another opened: at all dates, and nothing plays.
    await goBack(page);
    await openMap(page, COAST, 'The Long East Coast');
    await sleep(1700);
    const next = await time(page);
    check('the map left while it plays: the next one opens at all dates', next.date === null && !next.playing, JSON.stringify(next));
    check('D5 nothing was written by playing', writes(keel).length === 0);
    check('play: no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
    const still = await isle(READER, { ...LAPTOP, reducedMotion: 'reduce' });
    const [q, r] = [await spot(still.page, await dotOf(still.page, 100)), await spot(still.page, await dotOf(still.page, 200))];
    await still.page.mouse.move(q.x, q.y);
    await still.page.mouse.down();
    const seen = new Set();
    for (let i = 0; i <= 20; i++) {
      await still.page.mouse.move(q.x + ((r.x - q.x) * i) / 20, q.y);
      seen.add(await date(still.page));
    }
    await still.page.mouse.up();
    check('D4 with less motion asked for there is no play, and the marks are steps', (await still.page.locator('.time-play').isHidden()) && [...seen].join() === '100,200', [...seen].join());
    await still.ctx.close();
  });

  // acts (D6). Whatever is placed, drawn, changed, undone or done again is done with everything in sight.
  await part('acts', async () => {
    const { ctx, page, keel, errors } = await isle(OWNER, DESK);
    const from = async (d = 100) => {
      await goTo(page, d);
      return (await date(page)) === d;
    };
    const said = {};
    const now = async (what) => (said[what] = [await date(page), await pinsNow(page).then((p) => p.split(',').length >= 8)].join());
    const row = (name) => page.locator('.board-row', { hasText: name }).first();
    await row('Ben').waitFor();
    await from();
    await row('Ben').click();
    await now('an element chosen');
    // Slid again with the choice made: the press on the map brings them back all the same.
    await from();
    await click(page, 1300, 300);
    await now('placed');
    await idle(page);
    check('D6 the Pin is where the press was', keel.rows(WORLD, 'pin').some((p) => p.element_id === C.ben && p.map === ISLE && Math.abs(p.x - 1300) < 4));
    await from();
    await page.locator('canvas.surface-flat').focus();
    await page.keyboard.press('Control+z');
    await now('undone');
    await idle(page);
    await from();
    await page.click('.board-bar .undo').catch(() => undefined);
    await from();
    const box = await row('Cy').boundingBox();
    await drag(page, { x: box.x + 40, y: box.y + 12 }, await at(page, 1300, 850));
    await now('dragged from the list');
    await idle(page);
    await from();
    await page.click('.board-bar .undo');
    await now('undone by its press');
    await idle(page);
    await from();
    await click(page, 420, 300);
    await page.waitForSelector('.zone-card');
    await page.fill('.zf-name', 'Westmark the Old');
    await page.press('.zf-name', 'Enter');
    await idle(page);
    const keeps = await date(page);
    await page.click('.board-bar .undo');
    await idle(page);
    await from();
    await next(page, '.board-bar .redo');
    await now('done again');
    await idle(page);
    check('a field of a card changes with the date as it is', keeps === 100, String(keeps));
    await from();
    await page.click('.zone-reshape');
    await now('an outline changed');
    check('with a tool in hand the line rests', await page.locator('.time').isHidden());
    await page.click('.tool-cancel');
    await page.click('.card .close').catch(() => undefined);
    await from();
    await page.click('.draw-press');
    await page.click('.draw-row[data-shape="polygon"]');
    await now('a region drawn');
    await page.keyboard.press('Escape');
    await from();
    const p = await at(page, 1300, 180);
    await page.mouse.dblclick(p.x, p.y);
    await page.waitForSelector('#sketch-name');
    await now('a sketch element asked for');
    await page.keyboard.press('Escape');
    check('D6 each of them brings all dates back first', Object.keys(said).length === 9 && Object.values(said).every((s) => s === ',true'), JSON.stringify(said));
    // The list knows a Pin that is out of sight: it is never placed twice.
    await from();
    const ada = await row('Ada').innerText();
    await row('Ada').click();
    check('an element out of sight is still on this map, and is not placed again', /On this map/.test(ada) && (await selected(page)) === `pin:${id(102)}` && (await date(page)) === 100 && (await text(page, '.when')) === 'Not on the map at 100. It is there from 210.', JSON.stringify([ada, await selected(page), await text(page, '.when')]));
    check('acts: no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  });

  // card (D7). What is selected and not there keeps its card, which says when it is.
  await part('card', async () => {
    const { ctx, page } = await isle(READER, DESK);
    const says = async (d) => {
      await goTo(page, d);
      return text(page, '.when');
    };
    await click(page, 750, 430);
    const pin = await selected(page);
    const got = [await says(200), await says(250), await says(260)];
    check('D7 a moment’s card says its one date, and nothing while it is there', pin === `pin:${id(370)}` && got[0] === 'Not on the map at 200. It is there at 250 only.' && got[1] === null && got[2] === 'Not on the map at 260. It is there at 250 only.' && (await selected(page)) === pin && (await text(page, '.card .el-name')) === 'The Fight at the Ford', JSON.stringify([pin, got]));
    await page.click('.card .close');
    await goTo(page, 210);
    await click(page, 820, 560);
    const march = [await selected(page), await says(100), await says(320), await says(200)];
    check('D7 a region’s says from when until when', march[0] === `zone:${Z.march2}@${ISLE}` && march[1] === 'Not on the map at 100. It is there from 200 until 320.' && march[2] === 'Not on the map at 320. It is there from 200 until 320.' && march[3] === null, JSON.stringify(march));
    await page.click('.time-all');
    check('at all dates it says nothing', (await text(page, '.when')) === null);
    await page.click('.lines-toggle');
    await page.click('.card .close');
    // Between Ada and Saltmarsh, clear of both.
    await click(page, 760 + 180 * 0.4, 660 - 280 * 0.4);
    const line = await selected(page);
    const off = await says(210);
    check('a link line’s says which end is not there', line.startsWith('line:') && off === 'Not on the map at 210. Saltmarsh is there from 260.', JSON.stringify([line, off]));
    await ctx.close();
  });

  // fields (D8). From and Until: written as one act, held against each other, undone, and nothing of a half-typed one lost.
  await part('fields', async () => {
    const { ctx, page, keel, errors } = await isle(OWNER, DESK);
    await westCard(page);
    const has = await page.evaluate(() => [...document.querySelectorAll('.zf-dates label')].map((l) => l.textContent.trim()).join() + document.querySelector('.zf-from').value + '/' + document.querySelector('.zf-until').value);
    check('D8 the card has From and Until, as the world has them', has === 'From,Until100/', has);
    check('one line says how two of them meet', (await text(page, '.zf-meet')) === '“Until 320” and the next one “From 320” meet, with nothing between.');
    keel.log.length = 0;
    await page.fill('.zf-until', '300');
    await page.press('.zf-until', 'Tab');
    await idle(page);
    const w = writes(keel);
    check('D8 Until is written to the Zone’s own dates, tied to what was read, in one write', w.length === 1 && w[0].path === `/zone/${Z.west}/` && w[0].m === 'PATCH' && !!w[0].ifMatch && w[0].body === '{"end_date":300,"start_date":100}' && span(keel, Z.west) === '100 to 300', JSON.stringify(w.map((x) => [x.m, x.path, x.body])));
    check('the line has the new mark at once', (await time(page)).marks.includes(300));
    check('Undo names it', (await text(page, '.board-bar .undo')) === 'Undo changing the dates of Westmark', await text(page, '.board-bar .undo'));
    await page.click('.board-bar .undo');
    await idle(page);
    const undone = [span(keel, Z.west), await page.inputValue('.zf-until'), (await time(page)).marks.includes(300)];
    await next(page, '.board-bar .redo');
    await idle(page);
    check('D8 undone and done again, in the world, on the card and on the line', undone.join() === '100 to ,,false' && span(keel, Z.west) === '100 to 300' && (await page.inputValue('.zf-until')) === '300', JSON.stringify(undone));
    // Until before From, and what is no date.
    keel.log.length = 0;
    await page.fill('.zf-until', '99');
    await page.press('.zf-until', 'Enter');
    const fault = [await text(page, '.zf-fault:not([hidden])'), await page.getAttribute('.zf-until', 'aria-invalid'), await page.inputValue('.zf-until')];
    check('D8 Until before From is said at the field, and not written', fault.join() === 'Not saved: Until is before From. Write a later one, or leave it empty.,true,99' && writes(keel).length === 0, JSON.stringify(fault));
    await page.press('.zf-until', 'Escape');
    check('Escape gives back what was there', (await page.inputValue('.zf-until')) === '300' && (await page.locator('.zf-fault:not([hidden])').count()) === 0 && (await selected(page)) === `zone:${Z.west}@${ISLE}`);
    await page.fill('.zf-from', 'the thaw');
    await page.press('.zf-from', 'Tab');
    const word = await text(page, '.zf-fault:not([hidden])');
    await page.fill('.zf-from', '');
    await page.press('.zf-from', 'Tab');
    await idle(page);
    check('D8 a word is no date; an empty field is an open side', word === 'Not saved: a date is a whole number. Write one, or leave the field empty.' && span(keel, Z.west) === ' to 300' && (await page.locator('.zf-fault:not([hidden])').count()) === 0, JSON.stringify([word, span(keel, Z.west)]));
    keel.log.length = 0;
    const far = [];
    for (const [f, d] of [['from', '-2147483649'], ['until', '2147483648']]) {
      await page.fill(`.zf-${f}`, d);
      await page.press(`.zf-${f}`, 'Enter');
      await idle(page);
      far.push(await text(page, '.zf-fault:not([hidden])'), await page.inputValue(`.zf-${f}`));
      // (Where one was written after all, Escape would close the card.)
      if (far.at(-2)) await page.press(`.zf-${f}`, 'Escape');
    }
    const REACH = 'Not saved: dates go from -2147483648 to 2147483647. Write one of those, or leave the field empty.';
    check('D8 a date past what the server holds is said at the field, and not sent', far.join('|') === `${REACH}|-2147483649|${REACH}|2147483648` && writes(keel).length === 0 && span(keel, Z.west) === ' to 300', JSON.stringify([far, writes(keel).length]));
    // Both moved past where they were: the first waits for the second, and both go as one act.
    await page.fill('.zf-from', '400');
    await page.press('.zf-from', 'Tab');
    const waits = await text(page, '.zf-fault:not([hidden])');
    keel.log.length = 0;
    await page.fill('.zf-until', '500');
    await page.press('.zf-until', 'Tab');
    await idle(page);
    check('a From past Until waits for the new Until, and both are saved as one', waits === 'Not saved: From is after Until. Write an earlier one, or leave it empty.' && writes(keel).length === 1 && span(keel, Z.west) === '400 to 500' && (await page.locator('.zf-fault:not([hidden])').count()) === 0, JSON.stringify([waits, span(keel, Z.west)]));
    await page.fill('.zf-from', '-12');
    await page.fill('.zf-until', '-12');
    await page.press('.zf-until', 'Tab');
    await idle(page);
    check('below zero, and one date for both, a moment', span(keel, Z.west) === '-12 to -12');
    // The date moves while From is half typed, and the region goes out of sight.
    await page.fill('.zf-from', '-3');
    await goTo(page, 100, (await time(page)).marks);
    await idle(page);
    const half = [await page.inputValue('.zf-from'), await text(page, '.when'), await text(page, '.zf-fault:not([hidden])'), span(keel, Z.west), await selected(page)];
    check('out of sight with a date half typed: the card stays, and what was typed with why it is not saved', half.join('|') === `-3|Not on the map at 100. It is there at -12 only.|Not saved: From is after Until. Write an earlier one, or leave it empty.|-12 to -12|zone:${Z.west}@${ISLE}`, JSON.stringify(half));
    await page.click('.card .close');
    await sleep(150);
    check('the card closed on it: that is said, never dropped in silence', (await text(page, '.board-status')) === 'The dates of Westmark were not saved: Until was before From. Open its card to write them again.', await text(page, '.board-status'));
    // Somebody else changed it meanwhile.
    await page.click('.time-all');
    await westCard(page);
    keel.patchDirect(WORLD, 'zone', Z.west, { end_date: 40 });
    await page.fill('.zf-from', '-30');
    await page.press('.zf-from', 'Tab');
    await idle(page);
    const theirs = [span(keel, Z.west), await page.inputValue('.zf-from'), await page.inputValue('.zf-until'), /changed somewhere else/.test((await text(page, '.board-status')) ?? '')];
    check('D8 changed somewhere else meanwhile: theirs stays, the card shows it, and it is said', theirs.join() === '-12 to 40,-12,40,true', JSON.stringify(theirs));
    check('fields: no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
    // Who may not change it has no fields; and a map with no date gets its line with the first one.
    const r = await isle(READER, DESK);
    await click(r.page, 420, 300);
    check('D8 a reader has no such fields', (await r.page.locator('.card').isVisible()) && (await r.page.locator('.zf-from, .zf-until').count()) === 0);
    await r.ctx.close();
    const n = await isle(OWNER, DESK, null);
    const stands = () => n.page.evaluate(() => JSON.stringify(window.__mapper.pointOf(0, 0, 0)));
    const was = await stands();
    await click(n.page, 500, 600);
    await n.page.waitForSelector('.zone-card');
    await n.page.fill('.zf-from', '320');
    await n.page.press('.zf-from', 'Tab');
    await idle(n.page);
    await sleep(200);
    const only = await time(n.page);
    const track = await n.page.locator('.time-track').boundingBox();
    check('the first date on a map brings the line, and the map does not move', only.shown && only.marks.join() === '320' && (await stands()) === was, JSON.stringify([only, was, await stands()]));
    check('one date alone stands in the middle, said once', Math.abs(only.dots[0] - (track.width - 24) / 2) < 1 && (await text(n.page, '.time-first')) === '320' && (await text(n.page, '.time-last')) === '');
    await n.page.click('.time-play');
    const plays = [await date(n.page), (await time(n.page)).playing];
    await until(n.page, () => !window.__mapper.time.playing);
    await key(n.page, 'ArrowRight', 'ArrowRight', 'Home');
    check('there play has its one stop, and every key ends there', plays.join() === '320,true' && (await date(n.page)) === 320);
    await n.page.click('.board-bar .undo');
    await idle(n.page);
    check('undone, the line is gone again and nothing is out of sight', !(await time(n.page)).shown && (await time(n.page)).date === null && (await zonesNow(n.page)) === FEN);
    await n.ctx.close();
  });

  // meanwhile. A write of From cut or slow, and what a person does before it is answered.
  await part('meanwhile', async () => {
    const patch = (r) => r.m === 'PATCH' && r.path.startsWith('/zone/');
    const NEXT = {
      'All dates pressed': async ({ page }) => page.click('.time-all'),
      'the date moved': async ({ page }) => key(page, 'ArrowRight'),
      'play pressed': async ({ page }) => page.click('.time-play'),
      'Undo pressed': async ({ page }) => page.click('.board-bar .undo', { timeout: 1500 }).catch(() => undefined),
      'a second date typed': async ({ page }) => { await page.fill('.zf-until', '340'); await page.press('.zf-until', 'Tab'); },
      'the map left and opened again': async ({ page }) => { await goBack(page); await openMap(page, ISLE, 'The Low Isles'); },
      'changed in another tab': async ({ keel }) => keel.patchDirect(WORLD, 'zone', Z.west, { end_date: 700 }),
      'deleted in another tab': async ({ keel }) => keel.deleteDirect(WORLD, 'zone', Z.west),
    };
    const table = [];
    const bad = [];
    for (const how of ['lose', 'drop', 'late', 'slow', 'refused']) for (const [what, then] of Object.entries(NEXT)) {
      // Refused by the server, and the other date left while it was on its way.
      if (how === 'refused' && what !== 'a second date typed') continue;
      const s = await isle(OWNER, LAPTOP);
      const { page, keel } = s;
      await westCard(page);
      await goTo(page, 200);
      let let_go;
      const held = new Promise((r) => (let_go = r));
      keel.fault(how === 'slow' ? { on: patch, until: held } : how === 'refused' ? { on: patch, then: { status: 422, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' }, body: '{"error":{"code":"invalid_request","message":"x"}}', until: held } } : { on: patch, then: how });
      await page.fill('.zf-from', '150');
      await page.press('.zf-from', 'Enter');
      await then(s);
      let_go();
      await until(page, () => !window.__mapper.board?.queued, null, 15_000);
      for (let i = 0; i < 4 && (await page.locator('.board-retry').isVisible().catch(() => false)); i++) {
        await sleep(520);
        await page.click('.board-retry').catch(() => undefined);
        await until(page, () => !window.__mapper.board?.queued, null, 15_000);
      }
      keel.clearFaults();
      keel.land();
      await sleep(80);
      const world = span(keel, Z.west);
      const said = await status(page);
      const shows = await page.evaluate((z) => window.__mapper.zones().find((x) => x.element === z)?.span ?? null, Z.west);
      const undo = (await page.locator('.board-bar .undo').isVisible()) ? await text(page, '.board-bar .undo') : null;
      const t = await time(page);
      const wrong = [];
      if (what === 'deleted in another tab' ? world !== null : world === null) wrong.push('the region');
      const refused = how === 'refused';
      if (refused && (world !== '100 to ' || !/^Westmark was not saved: .* The change you made after it was not saved either\.$/.test(said ?? '') || /somewhere else/.test(said ?? ''))) wrong.push(`${world}, ${said}`);
      const want = refused ? null : { 'a second date typed': '150 to 340', 'changed in another tab': null, 'deleted in another tab': null, 'Undo pressed': null }[what];
      if (want === undefined && (world !== '150 to ' || said)) wrong.push(`the world has ${world}, ${said}`);
      if (want && (world !== want || said)) wrong.push(`the world has ${world}, ${said}`);
      if (what === 'changed in another tab' && !/ to 700$/.test(world)) wrong.push('theirs is written over');
      if (what === 'Undo pressed' && !['100 to ', '150 to '].includes(world)) wrong.push(world);
      if (what === 'Undo pressed' && t.date !== null && world === '100 to ') wrong.push('undone at a date');
      if (what === 'All dates pressed' && t.date !== null) wrong.push('not at all dates');
      if (what === 'the map left and opened again' && (t.date !== null || t.playing)) wrong.push('it kept a date');
      if (what === 'play pressed' && !t.playing) wrong.push('it stopped');
      if (what !== 'changed in another tab' && world !== null && t.date === null && (shows ? [shows.start, shows.end].map((v) => v ?? '').join(' to ') : null) !== world) wrong.push(`the page has ${JSON.stringify(shows)}`);
      // Undo, once: it takes back the last date saved, with everything in sight, or says who came between.
      let undone = 'nothing to undo';
      if (undo) {
        await next(page, '.board-bar .undo');
        await idle(page);
        const after = span(keel, Z.west);
        undone = `${after ?? 'no region'}${(await status(page)) ? `: ${await status(page)}` : ''}`;
        if (want === undefined && after !== '100 to ') wrong.push(`Undo gives ${after}`);
        if (want && after !== '150 to ') wrong.push(`Undo gives ${after}`);
        if ((await date(page)) !== null) wrong.push('undone at a date');
        if (what === 'changed in another tab' && !/ to 700$/.test(after)) wrong.push('Undo wrote over theirs');
      } else if (want !== null && what !== 'the map left and opened again') wrong.push('no Undo');
      if (s.errors.length) wrong.push(s.errors.join(' | '));
      if (wrong.length) bad.push(`${how}, ${what}: ${wrong.join('; ')}`);
      table.push(`| From 150 | ${how} | ${what} | ${world ?? 'no region'} | ${said ?? 'nothing'} | ${undone} | ${t.date ?? 'all dates'}${t.playing ? ', playing' : ''} |`);
      await s.ctx.close();
    }
    if (process.env.TABLE) console.log(table.join('\n'));
    check('D8 a save of From cut, late, slow or refused, and each thing done before it is answered: the world, the page and Undo agree', bad.length === 0 && table.length === 33, bad.join(' /// ').slice(0, 1500));
  });

  // calendar. The world's own words for a date, where one calendar speaks; numbers until it comes, and where none does.
  await part('calendar', async () => {
    const [ONE, TWO, ODD] = [id(400), id(401), id(402)];
    const cal = (i, name, era) => ({ id: i, name, supertype: 'calendar', atlas_calendar: calendar(era) });
    const open = async (more, o = {}) => {
      const s = await session(READER, LAPTOP, { mod: dated(-40, more) });
      if (o.fault) s.keel.fault(o.fault);
      await openMap(s.page, ISLE, 'The Low Isles');
      if (o.wait !== false) await sleep(300);
      return s;
    };
    const words = async (s) => {
      await key(s.page, 'End');
      const w = await text(s.page, '.time-now');
      return w;
    };
    const asked = (s) => s.keel.log.filter((r) => r.m === 'GET' && /atlas|construct|object/.test(r.path)).map((r) => r.path + (/ids=/.test(r.q) ? '?ids' : ''));
    const DAY = '1 Lamb, 3 AF';
    const one = await open((rows) => { rows.construct = [cal(ONE, 'The Count', 'AF'), { id: id(403), name: 'A mill wheel' }]; });
    check('the one calendar of a world speaks', (await words(one)) === DAY && (await one.page.getAttribute('.time-track', 'aria-valuetext')) === DAY, await words(one));
    await goTo(one.page, 200);
    await click(one.page, 750, 550);
    await key(one.page, 'End');
    check('on the card too', (await text(one.page, '.when')) === `Not on the map at ${DAY}. It is there from 1 Thaw, 2 AF until ${DAY}.`, await text(one.page, '.when'));
    const reads = asked(one).length;
    await goBack(one.page);
    await openMap(one.page, COAST, 'The Long East Coast');
    await sleep(200);
    check('it is read once for a world', reads === 1 && asked(one).length === 1, asked(one).join());
    await one.ctx.close();
    const two = await open((rows) => { rows.construct = [cal(ONE, 'The Count', 'AF'), cal(TWO, 'The Moons', 'MR')]; });
    check('of two, none speaks', (await words(two)) === '320');
    await two.ctx.close();
    const named = await open((rows, world) => { rows.construct = [cal(ONE, 'The Count', 'AF'), cal(TWO, 'The Moons', 'MR')]; world.says = { x_calendar: TWO }; });
    check('of two, the one the World names, and it alone is read', (await words(named)) === '1 Lamb, 3 MR' && asked(named).join() === '/construct/?ids', JSON.stringify([await words(named), asked(named)]));
    await named.ctx.close();
    const gone = await open((rows, world) => { rows.construct = [cal(ONE, 'The Count', 'AF')]; world.says = { x_calendar: id(777) }; });
    check('it names one that is not there: numbers, and no other speaks in its place', (await words(gone)) === '320');
    await gone.ctx.close();
    const odd = (says) => (rows, world) => { rows.object = [cal(ODD, 'The Notched Stone', 'NS')]; if (says) world.says = { x_calendar: ODD }; };
    const [found, unseen] = [await open(odd(true)), await open(odd(false))];
    check('a calendar on an element of another type speaks where the World names it, and only there', (await words(found)) === '1 Lamb, 3 NS' && (await words(unseen)) === '320', JSON.stringify([await words(found), await words(unseen)]));
    await found.ctx.close();
    await unseen.ctx.close();
    const many = await open((rows) => { rows.construct = [cal(ONE, 'The Count', 'AF'), ...Array.from({ length: 1000 }, (_, i) => ({ id: id(5000 + i), name: `Stone ${i}` }))]; });
    check('more Constructs than one read holds: numbers, since a second calendar could stand in the rest', (await words(many)) === '320');
    await many.ctx.close();
    const failed = await open((rows) => { rows.construct = [cal(ONE, 'The Count', 'AF')]; }, { fault: { on: (r) => r.path.startsWith('/construct'), then: 'drop' } });
    const quiet = [await words(failed), await text(failed.page, '.status')];
    await goBack(failed.page);
    await openMap(failed.page, ISLE, 'The Low Isles');
    await sleep(300);
    check('a read of it that fails says nothing; the next map asks again', quiet.join('|') === '320|' && (await words(failed)) === DAY, JSON.stringify(quiet));
    await failed.ctx.close();
    let let_go;
    const slow = await open((rows) => { rows.construct = [cal(ONE, 'The Count', 'AF')]; }, { wait: false, fault: { on: (r) => r.path.startsWith('/construct'), until: new Promise((r) => (let_go = r)) } });
    const before = await words(slow);
    const whole = [await slow.page.evaluate(() => window.__mapper.scene.complete), (await pinsNow(slow.page)) === there(PINS, 320)];
    let_go();
    const came = await until(slow.page, (d) => document.querySelector('.time-now').textContent === d, DAY);
    check('neither the map nor its line waits for it: numbers first, its words when it comes', before === '320' && whole.join() === 'true,true' && came, JSON.stringify([before, whole]));
    await shot(slow.page, 'calendar-1366');
    await slow.ctx.close();
    const own = await session(OWNER, LAPTOP, { mod: dated(-40, (rows) => { rows.construct = [cal(ONE, 'The Count', 'AF')]; }) });
    await openMap(own.page, ISLE, 'The Low Isles');
    await westCard(own.page);
    await sleep(200);
    check('beside From stands what the calendar calls it', (await own.page.locator('.zf-dates label').first().innerText()).trim() === 'From 1 Thaw, 1 AF', await own.page.locator('.zf-dates label').first().innerText());
    await own.ctx.close();
  });

  // browser. A map only in this browser: its regions have the two dates, kept with it and saved in the Zone's own create.
  await part('browser', async () => {
    const { ctx, page, keel, errors } = await session(OWNER, DESK, {});
    await page.goto(`${base}/?new=picture`);
    await page.waitForSelector('.drop-frame');
    await page.setInputFiles('.drop-file', { name: 'Mist.png', mimeType: 'image/png', buffer: island(1200, 800, 1.7) });
    await until(page, () => !!window.__mapper.draft && window.__mapper.scene?.complete === true && !document.querySelector('.mapview.arriving'));
    await sleep(400);
    const region = async (name, points) => {
      await page.click('.draw-press');
      await page.click('.draw-row[data-shape="polygon"]');
      for (const p of points) {
        await click(page, ...p);
        await sleep(30);
      }
      await page.keyboard.press('Enter');
      await page.fill('.zf-name', name);
      await page.click('.zone-add');
      await until(page, () => window.__mapper.tool === null);
      await sleep(200);
    };
    await region('Old Reach', [[300, 560], [480, 600], [520, 430], [340, 400]]);
    check('on a map in no world the line comes with the first date', !(await time(page)).shown && (await page.locator('.zf-from').isVisible()));
    await page.fill('.zf-until', '3000000000');
    await page.press('.zf-until', 'Tab');
    const far = [await text(page, '.zf-fault:not([hidden])'), (await time(page)).shown];
    check('a date the server would refuse at Save is refused as it is typed', /^Not saved: dates go from/.test(far[0] ?? '') && !far[1], JSON.stringify(far));
    await page.fill('.zf-until', '320');
    await page.press('.zf-until', 'Tab');
    await sleep(100);
    await page.keyboard.press('Escape');
    await region('New Reach', [[700, 560], [900, 600], [940, 430], [720, 400]]);
    await page.fill('.zf-from', '320');
    await page.press('.zf-from', 'Tab');
    await until(page, () => window.__mapper.draft && !window.__mapper.draft.writing);
    const names = () => page.evaluate(() => window.__mapper.zones().map((z) => window.__mapper.outline(z.element).name).join());
    await key(page, 'ArrowRight');
    const one = [(await time(page)).marks.join(), await date(page), await names(), await text(page, '.draft-where'), await text(page, '.counts')];
    check('its regions are there by their dates, and the count follows', one[0] === '320' && one[1] === 320 && one[2] === 'New Reach' && /1 region/.test(one[4] ?? ''), JSON.stringify(one));
    await page.click('.board-bar .undo');
    await sleep(100);
    const back = [await date(page), await page.evaluate(() => window.__mapper.zones().map((z) => JSON.stringify(z.span)).sort().join())];
    await next(page, '.board-bar .redo');
    check('Undo takes a date back there too, with all dates back first', back.join('|') === '|null,{"start":null,"end":320}', JSON.stringify(back));
    await until(page, () => window.__mapper.draft && !window.__mapper.draft.writing);
    await page.reload();
    await until(page, () => window.__mapper.scene?.complete === true);
    await sleep(300);
    check('after a reload they are as they were', (await time(page)).marks.join() === '320' && (await page.evaluate(() => window.__mapper.zones().map((z) => JSON.stringify(z.span)).sort().join())) === '{"start":320,"end":null},{"start":null,"end":320}');
    keel.log.length = 0;
    await page.click('.save-map');
    await page.waitForSelector('.save-dialog');
    if (!(await page.locator('.save-dialog #world-key').isVisible())) await page.click('.save-key summary');
    await page.fill('.save-dialog #world-key', OWNER);
    await page.click('.save-dialog .open-key');
    await page.waitForSelector('.save-dialog #world-pin', { state: 'visible' });
    await page.fill('.save-dialog #world-pin', '2468');
    await page.click('.save-dialog .open-pin');
    await page.waitForSelector('.save-sign', { state: 'hidden' });
    await sleep(550);
    await page.click('.save-go');
    await until(page, () => !window.__mapper.draft && !!window.__mapper.board?.on, null, 20_000);
    const zones = keel.rows(WORLD, 'zone').filter((z) => /Reach/.test(z.name)).map((z) => `${z.name} ${z.start_date ?? ''} to ${z.end_date ?? ''}`).sort().join();
    const calls = writes(keel).map((r) => `${r.m} ${r.path}`);
    check('saved, the world has them from the create: no write of their own', zones === 'New Reach 320 to ,Old Reach  to 320' && !calls.some((c) => c.startsWith('PATCH')), JSON.stringify([zones, calls]));
    check('and the map goes on with its line', (await time(page)).marks.join() === '320');
    check('browser: no console errors', errors.length === 0, errors.join(' | '));
    await ctx.close();
  });

  // many. Two thousand Pins on one date: one dot, one stop, and the line still answers.
  await part('many', async () => {
    const { ctx, page } = await isle(READER, LAPTOP, (rows) => {
      rows.event = Array.from({ length: 2000 }, (_, i) => ({ id: id(20000 + i), name: `Hearth ${i}`, start_date: 500 }));
      rows.pin.push(...rows.event.map((e, i) => ({ id: id(30000 + i), name: '', map: ISLE, element_type: 'event', element_id: e.id, x: 20 + (i % 50) * 31, y: 20 + Math.floor(i / 50) * 24 })));
      rows.event.push({ id: id(29999), name: 'The First Fire', start_date: 400 });
      rows.pin.push({ id: id(39999), name: '', map: ISLE, element_type: 'event', element_id: id(29999), x: 800, y: 990 });
    });
    const t = await time(page);
    check('two thousand on one date are one dot', t.marks.join() === '400,500' && t.dots.length === 2 && (await counts(page)).pins === 2005, JSON.stringify([t, await counts(page)]));
    await key(page, 'Home');
    const few = (await counts(page)).pins;
    const ms = await page.evaluate(() => {
      const el = document.querySelector('.time-track');
      const t0 = performance.now();
      for (let i = 0; i < 10; i++) for (const k of ['End', 'Home']) el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
      return (performance.now() - t0) / 20;
    });
    check('they come and go within a frame or a few', few === 5 && ms < 120, `${few} pins, ${ms.toFixed(1)} ms a step`);
    await page.click('.time-play');
    await until(page, () => window.__mapper.time.date === 500);
    check('play lights them all, and stays no longer than it should', (await time(page)).lit.length === 2000 && (await until(page, () => !window.__mapper.time.playing, null, 4800)));
    await ctx.close();
  });

  // three. The 3D view reads the same list, so the same line stands under it.
  await part('three', async () => {
    const s = await session(READER, LAPTOP, { mod: dated(-40, (rows) => {
      Object.assign(rows.map.find((m) => m.id === LAYOUT), { depth: 400 });
      for (const p of rows.pin) if (p.map === LAYOUT) p.z = 150;
    }) });
    await openMap(s.page, LAYOUT, 'By kin');
    const on = await until(s.page, () => ['on', 'failed'].includes(window.__mapper.view3d?.state), null, 25_000);
    const state = await s.page.evaluate(() => window.__mapper.view3d.state);
    const cam = () => s.page.evaluate(() => window.__mapper.view3d.cam?.join() ?? null);
    const was = await cam();
    await goTo(s.page, -40, [-40, 260]);
    await sleep(200);
    const one = await s.page.evaluate(() => [window.__mapper.pins().length, window.__mapper.view3d.stems]);
    await key(s.page, 'End');
    await sleep(200);
    const two = await s.page.evaluate(() => [window.__mapper.pins().length, window.__mapper.view3d.stems]);
    check('in 3D the same line, the same dates, and the camera stays', on && state === 'on' && one.join() === '1,1' && two.join() === '2,2' && (await cam()) === was, JSON.stringify([state, one, two, was, await cam()]));
    await s.ctx.close();
  });

  // phone. Under the map, a handle a finger can hold, and the map keeps its room.
  await part('phone', async () => {
    const { ctx, page } = await isle(READER, PHONE);
    await page.click('.go-in-known');
    const r = await room(page);
    check('on a phone the map keeps 70% of the height with the line under it', r.clear >= 0.7 && r.wide, JSON.stringify(r));
    const track = await page.locator('.time-track').boundingBox();
    await page.touchscreen.tap(track.x + track.width / 2, track.y + track.height / 2);
    await sleep(100);
    const h = await page.locator('.time-handle').boundingBox();
    const presses = await page.evaluate(() => [...document.querySelectorAll('.time button')].map((b) => Math.round(b.getBoundingClientRect().height)));
    const zoom = await page.locator('.zoom').boundingBox();
    const bar = await page.locator('.time').boundingBox();
    check('its handle is 44 pixels tall, its presses too, and nothing lies on it', (await date(page)) !== null && h.height >= 44 && presses.every((n) => n >= 44) && zoom.y + zoom.height <= bar.y && bar.x >= 0 && bar.x + bar.width <= 390 && bar.y + bar.height <= 844, JSON.stringify([h, presses, zoom, bar]));
    await goTo(page, 210);
    await page.click('.time-play');
    await sleep(100);
    const p = await at(page, 1050, 300);
    await page.touchscreen.tap(p.x, p.y);
    await sleep(300);
    const under = [await page.locator('.time').isHidden(), (await time(page)).playing, await selected(page)];
    await page.click('.card .close');
    check('a sheet opened over it ends play, and closed it stands there again', under.join() === `true,false,zone:${Z.east}@${ISLE}` && (await page.locator('.time').isVisible()), JSON.stringify(under));
    await ctx.close();
  });

  // words. A date longer than a phone's line is never cut: its words take the bar's width, on rows decided once for the map.
  await part('words', async () => {
    const sees = (page) => page.evaluate(() => {
      const bar = document.querySelector('.time').getBoundingClientRect();
      const said = [...document.querySelectorAll('.time-words span')].filter((s) => s.textContent && getComputedStyle(s).visibility === 'visible');
      const box = (s) => s.getBoundingClientRect();
      const cut = said.filter((s) => s.scrollWidth > s.clientWidth + 1 || box(s).left < bar.left || box(s).right > bar.right || box(s).bottom > bar.bottom + 0.5 || box(s).top < document.querySelector('.time-track').getBoundingClientRect().bottom - 6).map((s) => s.textContent);
      const cross = said.some((a, i) => said.slice(i + 1).some((b) => box(a).left < box(b).right && box(b).left < box(a).right && box(a).top < box(b).bottom - 1 && box(b).top < box(a).bottom - 1));
      return { height: Math.round(bar.height * 10) / 10, now: document.querySelector('.time-now').textContent, cut, cross };
    });
    const { ctx, page } = await isle(READER, PHONE, dated(-40, longCalendar));
    await until(page, () => /Tower/.test(document.querySelector('.time-first').textContent));
    await sleep(200);
    const seen = [await sees(page)];
    for (const m of MARKS) {
      await goTo(page, m);
      seen.push(await sees(page));
    }
    // Between the marks too: days of two figures, in the month with the longest name.
    const track = await page.locator('.time-track').boundingBox();
    for (let i = 1; i < 30; i++) {
      await page.touchscreen.tap(track.x + 12 + ((track.width - 24) * i) / 30, track.y + 20);
      seen.push(await sees(page));
    }
    check('a long date is whole at every date, on a phone, and no two words cross', seen.every((s) => !s.cut.length && !s.cross) && seen.some((s) => /^\d\d The Long Remembering, -?\d+ After the Falling of the Tower$/.test(s.now)), JSON.stringify(seen.filter((s) => s.cut.length || s.cross).slice(0, 3)));
    check('the bar has one height at all of them', new Set(seen.map((s) => s.height)).size === 1, [...new Set(seen.map((s) => s.height))].join());
    const r = await room(page);
    check('and the map keeps 70% of the height', r.clear >= 0.7, JSON.stringify(r));
    await goTo(page, 260);
    await page.click('.go-in-known');
    await shot(page, 'phone-390');
    await ctx.close();
    const short = await isle(READER, PHONE);
    check('a map with short dates keeps the bar it had', (await sees(short.page)).height < 71 && !(await short.page.locator('.time.tall').count()), JSON.stringify(await sees(short.page)));
    await short.ctx.close();
  });

  // shots: the pictures for the eye.
  if (shots && (!only || only.includes('shots'))) for (const [w, hgt] of [[1689, 950], [1366, 650]]) {
    const { ctx, page } = await isle(READER, { viewport: { width: w, height: hgt } });
    await page.click('.go-in-known');
    await shot(page, `all-dates-${w}`);
    await goTo(page, 260);
    await page.evaluate(() => document.activeElement?.blur());
    await sleep(200);
    await shot(page, `one-date-${w}`);
    await ctx.close();
  }
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('walk/time.mjs')) {
  const named = process.argv[2];
  const site = await serve(process.env.MAPPER_DIST ?? 'dist', Number(process.env.MAPPER_PORT ?? 4313));
  const watchdog = setTimeout(() => {
    console.error('time: watchdog, 480 s');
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
    await timeWalk({ browser, which, check, base: site.url, only: process.env.PART?.split(',') ?? null, shots: process.env.SHOTS ?? null });
    await Promise.race([browser.close(), sleep(20_000)]);
    console.log(`time ${which}: ${checks - fails.length} of ${checks} checks passed`);
    for (const f of fails) console.log(`  FAIL ${f}`);
    failed += fails.length;
  }
  clearTimeout(watchdog);
  await Promise.race([site.close(), sleep(5000)]);
  process.exit(failed ? 1 : 0);
}
