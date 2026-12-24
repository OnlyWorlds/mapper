// After a finger flicks the map, the next tap must press. The page draws the map's move itself, so nothing scrolls,
// but Chromium reckons a throw from a fast finger and takes the next touch as the one that stops it: no click comes.
// The flat map, the map in 3D and the line of time, each flicked, then "Fit the map" tapped 90 ms after the lift; and
// each with a finger that rests before it lifts, which loses nothing in either build and shows the taps are good.
//   npm run build && node walk/flick.mjs     (Chromium: the touches are made by its own protocol)
// MAPPER_DIST and MAPPER_PORT work as in walk/picture-a.mjs.
import { chromium } from '@playwright/test';
import { ISLE, LAYOUT, pages, PHONE, READER, sleep } from './picture-a.mjs';
import { dated } from './time.mjs';
import { serve } from './serve.mjs';

const N = 10;
const site = await serve(process.env.MAPPER_DIST ?? 'dist', Number(process.env.MAPPER_PORT ?? 4321));
const watchdog = setTimeout(() => {
  console.error('flick: watchdog, 100 s');
  process.exit(2);
}, 100_000);
const browser = await chromium.launch();
const { session, openMap } = pages({ browser, which: 'chromium', base: site.url });

/** Taps on Fit the map that brought no click, of N, each after a drag at `from` by `by`; `arrived` counts the touches. */
async function lost(page, from, by, rest) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const b = await page.getByRole('button', { name: 'Fit the map' }).boundingBox();
  let none = 0;
  let arrived = 0;
  for (let i = 0; i < N; i++) {
    const s = i % 2 ? -1 : 1;
    const [x, y] = [from.x - (by.x * s) / 2, from.y - (by.y * s) / 2];
    await touch('touchStart', x, y);
    for (let k = 1; k <= 8; k++) {
      await sleep(10);
      await touch('touchMove', x + (by.x * s * k) / 8, y + (by.y * s * k) / 8);
    }
    if (rest) {
      await sleep(250);
      await touch('touchMove', x + by.x * s, y + by.y * s);
      await sleep(100);
    }
    await touch('touchEnd');
    await sleep(60);
    await page.evaluate(() => ((window.__taps = { down: 0, click: 0 }), 0));
    await touch('touchStart', b.x + b.width / 2, b.y + b.height / 2);
    await sleep(30);
    await touch('touchEnd');
    await sleep(330);
    const got = await page.evaluate(() => window.__taps);
    arrived += got.down;
    none += got.click ? 0 : 1;
  }
  await cdp.detach();
  return { none, arrived };
}

let failed = 0;
const count = () => {
  window.__taps = { down: 0, click: 0 };
  addEventListener('pointerdown', () => window.__taps.down++, true);
  addEventListener('click', () => window.__taps.click++, true);
};
async function look(name, page, from, by) {
  for (const rest of [false, true]) {
    const r = await lost(page, from, by, rest);
    const ok = r.none === 0 && r.arrived === N;
    failed += ok ? 0 : 1;
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}, ${rest ? 'a finger that rests' : 'a flick'}: ${r.none} of ${N} taps lost, ${r.arrived} touches arrived`);
  }
}
const map = { x: 180, y: 400 };
await Promise.all([
  (async () => {
    const { page } = await session(READER, PHONE, { mod: dated(), before: count });
    await openMap(page, ISLE, 'The Low Isles');
    await look('the flat map', page, map, { x: 90, y: 40 });
    const t = await page.locator('.time-track').boundingBox();
    await look('the line of time', page, { x: t.x + t.width / 2, y: t.y + t.height / 2 }, { x: 110, y: 0 });
  })(),
  (async () => {
    const { page } = await session(READER, PHONE, { before: count, mod: dated(-40, (rows) => {
      Object.assign(rows.map.find((m) => m.id === LAYOUT), { depth: 400 });
      for (const p of rows.pin) if (p.map === LAYOUT) p.z = 150;
    }) });
    await openMap(page, LAYOUT, 'By kin');
    await page.waitForFunction(() => window.__mapper.view3d?.state === 'on', null, { timeout: 25_000 });
    await look('the map in 3D', page, map, { x: 90, y: 40 });
  })(),
]);
clearTimeout(watchdog);
console.log(failed ? `flick: ${failed} of 6 red` : 'flick: 6 of 6 checks passed');
await Promise.race([browser.close(), sleep(10_000)]);
await Promise.race([site.close(), sleep(5000)]);
process.exit(failed ? 1 : 0);
