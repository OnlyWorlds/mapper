// The live 3D read: the FLOWN page at https://maps.onlyworlds.com/ against the real OnlyWorlds,
// keyless, read only. The three demo worlds' layouts open in 3D at a desk and on a touch phone, with
// their ground drawn and a Pin that answers a press; the 3D code blocked on the flown host draws flat
// with its line; the page's first script holds no three.js and the 3D chunk does.
//   node walk/live3d.mjs [chromium|firefox]
// Its control is the same run on the build before 3D (before the flight): every check must fail there.
// LIVE_IP=<ip> pins the host, as in walk/live.mjs. Screenshots go to .scratch/live/. Exits 1 on a failed check.
import { chromium, firefox } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { MOPPETOPIA as M, SIKELIA as S, M_LAYOUT, S_LAYOUT } from './worlds.mjs';

const HOST = 'maps.onlyworlds.com';
const BASE = process.env.LIVE_BASE ?? `https://${HOST}`;
const BLOOD_MERIDIAN = '721d154b-43f3-4cc1-b7b4-7ea2b83c401e';
const B_LAYOUT = '01a1ccc5-cd05-7983-82ab-970256e9ecdc';
const which = process.argv[2] === 'firefox' ? 'firefox' : 'chromium';
const IP = process.env.LIVE_IP;
mkdirSync('.scratch/live', { recursive: true });
const browser = await (which === 'chromium'
  ? chromium.launch({ args: IP ? [`--host-resolver-rules=MAP ${HOST} ${IP}`] : [] })
  : firefox.launch(IP ? { firefoxUserPrefs: { 'network.dns.forceResolve': IP } } : {}));
const watchdog = setTimeout(() => {
  console.error('live3d: watchdog, 900 s');
  process.exit(2);
}, 900_000);
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${which} ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) failures++;
};

// The first script holds no three.js; the 3D chunk does (its renderer names itself "three.js r186").
{
  const html = await (await fetch(`${BASE}/`, { signal: AbortSignal.timeout(20_000) })).text();
  const entry = /<script[^>]+src="([^"]+)"/.exec(html)?.[1];
  // The entry and the chunks it imports statically (the page's first load); one of them names the 3D chunk.
  const get = async (p) => (await fetch(new URL(p, `${BASE}/assets/`), { signal: AbortSignal.timeout(30_000) })).text();
  const first = [];
  const seen = new Set();
  const queue = entry ? [new URL(entry, BASE).href] : [];
  while (queue.length) {
    const u = queue.shift();
    if (seen.has(u)) continue;
    seen.add(u);
    const js = await get(u);
    first.push(js);
    for (const m of js.matchAll(/(?:import|from)\s*"\.\/([\w.-]+\.js)"/g)) if (!m[1].startsWith('three3d-')) queue.push(new URL(m[1], `${BASE}/assets/`).href);
  }
  const all = first.join('\n');
  const chunk = /three3d-[\w-]+\.js/.exec(all)?.[0];
  const three = chunk ? await get(chunk) : '';
  check('the first load holds no three.js and names the 3D chunk, which holds it', !!chunk && !all.includes('three.js r1') && three.includes('three.js r1'), `${seen.size} scripts -> ${chunk}`);
}

for (const [vp, opts] of [
  ['desk', { viewport: { width: 1440, height: 900 } }],
  ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 3, ...(which === 'chromium' ? { isMobile: true } : {}) }],
]) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  for (const [name, world, map] of [['Moppetopia', M, M_LAYOUT], ['Sikelia', S, S_LAYOUT], ['Blood Meridian', BLOOD_MERIDIAN, B_LAYOUT]]) {
    await page.goto(`${BASE}/?world=${world}&map=${map}`);
    const on = await page.waitForFunction(() => window.__mapper?.view3d?.state === 'on', null, { timeout: 60_000 }).then(() => true, () => false);
    await page.waitForFunction(() => window.__mapper.scene?.complete, null, { timeout: 120_000 }).catch(() => {});
    // A ground with no picture (Blood Meridian's) draws its Zones only, and the page says so, in About
    // under the List (drawn once the List is open).
    await page.click('.bar button[aria-controls="panel"]');
    const bare = ((await page.locator('.maplist .about').textContent({ timeout: 5_000 }).catch(() => '')) ?? '').includes('It has no picture');
    await page.click('.bar button[aria-controls="panel"]');
    const pic = bare || (await page.waitForFunction(() => window.__mapper.view3d?.picture, null, { timeout: 60_000 }).then(() => true, () => false));
    await page.waitForTimeout(500);
    const zones = (await page.evaluate(() => window.__mapper.scene?.counts.zones)) ?? 0;
    check(`${vp} ${name}: the layout opens in 3D with its ground drawn${bare ? ' (Zones only: no picture, said)' : ''}`, on && pic && (!bare || zones > 0), JSON.stringify(await page.evaluate(() => window.__mapper.view3d)));
    // A Pin on the map, clear of the bar and the buttons and of every other Pin (12 px, more than a dot; a press in a crowd
    // selects whichever is drawn on top), pressed.
    const vw = page.viewportSize();
    const pins = await page.evaluate(() => window.__mapper.pins());
    const seen = await page.evaluate((ids) => ids.map((id) => window.__mapper.screenOf(id)), pins.map((p) => p.id));
    const alone = (pt) => seen.every((q) => !q || q === pt || Math.hypot(q.x - pt.x, q.y - pt.y) >= 12);
    let hit = null;
    for (const [i, p] of pins.slice(0, 400).entries()) {
      const pt = seen[i];
      if (!pt || !alone(pt) || pt.x < 40 || pt.x > vw.width * (vp === "phone" ? 0.85 : 0.6) || pt.y < vw.height * 0.4 || pt.y > vw.height * 0.8) continue;
      const cls = String(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.className ?? '', [pt.x, pt.y]));
      if (cls.includes('surface-3d')) {
        hit = { ...p, ...pt };
        break;
      }
    }
    if (hit) {
      if (vp === 'phone') await page.touchscreen.tap(hit.x, hit.y);
      else await page.mouse.click(hit.x, hit.y);
      await page.waitForTimeout(300);
    }
    const sel = await page.evaluate(() => window.__mapper.selection);
    check(`${vp} ${name}: a press on a Pin in 3D selects it`, !!hit && sel.includes(hit.id), `${hit?.id} -> ${sel}`);
    // The selected Pin is a focus: only its lines show, the Pins they reach in colour, the rest dimmed.
    const focus = await page.evaluate(() => window.__mapper.view3d?.focus ?? null);
    check(`${vp} ${name}: the selected Pin is a focus (its lines and the Pins they reach)`, !!focus && focus.pins >= 1 && focus.lines >= focus.pins - 1, JSON.stringify(focus));
    await page.screenshot({ path: `.scratch/live/live3d-${which}-${vp}-${name.replace(/\W+/g, '-')}.png` });
    if (vp !== 'phone') {
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      const after = await page.evaluate(() => ({ sel: window.__mapper.selection, focus: window.__mapper.view3d?.focus ?? null }));
      check(`${vp} ${name}: Escape gives the whole picture back`, after.sel.length === 0 && after.focus === null, JSON.stringify(after));
    }
  }
  check(`${vp} no page errors`, errors.length === 0, errors.slice(0, 2).join(' | '));
  await ctx.close();
}

// The 3D code blocked on the flown host: flat, said, the flat canvas drawn.
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.route('**/assets/three3d-*.js', (r) => r.abort('failed'));
  await page.goto(`${BASE}/?world=${M}&map=${M_LAYOUT}`);
  const failed = await page.waitForFunction(() => window.__mapper?.view3d?.state === 'failed', null, { timeout: 60_000 }).then(() => true, () => false);
  const line = failed ? await page.textContent('.line3d') : '';
  check('the 3D code blocked: drawn flat with its line', failed && line.includes('The 3D view did not load; drawn flat.'), line);
  await page.screenshot({ path: `.scratch/live/live3d-${which}-blocked.png` });
  await ctx.close();
}

clearTimeout(watchdog);
await browser.close();
console.log(`live3d ${which}: ${failures ? `${failures} failed` : 'all ok'}`);
process.exit(failures ? 1 : 0);
