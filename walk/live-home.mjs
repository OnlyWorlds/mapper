// The live home read: the FLOWN page at https://maps.onlyworlds.com/ as a stranger sees it, keyless,
// read only. Every demo world's card leads with its first pictured map, the media host's small copy
// (one width, 480, format=auto), each copy a small avif or webp, no picture read whole, nothing read
// from the OnlyWorlds API, and every card's cover the same 16:9 box, at a desk and on a touch phone.
//   node walk/live-home.mjs [chromium|firefox]
// Its control is the same run on the build before the world cards (before the flight): it must fail there.
// LIVE_IP=<ip> pins the host, as in walk/live.mjs; LIVE_BASE reads another address. Screenshots go to
// .scratch/live/. Exits 1 on a failed check.
import { chromium, firefox } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const HOST = 'maps.onlyworlds.com';
const BASE = process.env.LIVE_BASE ?? `https://${HOST}`;
const SMALL = 'https://media.onlyworlds.com/cdn-cgi/image/width=480,format=auto/';
const PICTURE_CARDS = 3;
const which = process.argv[2] === 'firefox' ? 'firefox' : 'chromium';
const IP = process.env.LIVE_IP;
mkdirSync('.scratch/live', { recursive: true });
const browser = await (which === 'chromium'
  ? chromium.launch({ args: IP ? [`--host-resolver-rules=MAP ${HOST} ${IP}`] : [] })
  : firefox.launch(IP ? { firefoxUserPrefs: { 'network.dns.forceResolve': IP } } : {}));
const watchdog = setTimeout(() => {
  console.error('live-home: watchdog, 300 s');
  process.exit(2);
}, 300_000);
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${which} ${name}${detail ? ` (${detail})` : ''}`);
  if (!ok) failures++;
};

for (const [vp, opts] of [
  ['desk', { viewport: { width: 1440, height: 900 } }],
  ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 3, ...(which === 'chromium' ? { isMobile: true } : {}) }],
]) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  const media = [];
  const api = [];
  page.on('request', (r) => {
    if (r.url().startsWith('https://www.onlyworlds.com/api/')) api.push(r.url());
  });
  page.on('response', async (r) => {
    if (!r.url().startsWith('https://media.onlyworlds.com/')) return;
    const body = await r.body().catch(() => null);
    media.push({ url: r.url(), status: r.status(), type: r.headers()['content-type'] ?? '', bytes: body ? body.length : -1 });
  });
  await page.goto(`${BASE}/`, { timeout: 30_000 });
  await page.waitForSelector('.demos .world-card, .demos .world-row', { timeout: 30_000 });
  await page.waitForFunction(() => [...document.querySelectorAll('.demos .wc-cover img')].every((i) => i.complete), null, { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(500);
  const cards = await page.evaluate(() => [...document.querySelectorAll('.demos .world-card')].map((c) => {
    const i = c.querySelector('.wc-cover img');
    const box = c.querySelector('.wc-cover')?.getBoundingClientRect();
    return {
      name: c.querySelector('.wc-name')?.textContent ?? '',
      maps: c.querySelector('.wc-maps')?.textContent ?? '',
      src: i?.getAttribute('src') ?? null,
      natural: i ? i.naturalWidth : null,
      w: Math.round((box?.width ?? 0) * 10) / 10,
      h: Math.round((box?.height ?? 0) * 10) / 10,
    };
  }));
  check(`${vp} every demo card leads with its small copy, loaded, at most 480 wide`, cards.length === PICTURE_CARDS && cards.every((c) => c.src?.startsWith(SMALL) && c.natural > 0 && c.natural <= 480), cards.map((c) => `${c.name}:${c.natural}`).join(', '));
  check(`${vp} every card says its maps and its layouts`, cards.length === PICTURE_CARDS && cards.every((c) => /^[\d,]+ maps? · [\d,]+ layouts?$|^[\d,]+ (maps?|layouts?)$/.test(c.maps)), cards.map((c) => `${c.name}: ${c.maps}`).join(' · '));
  check(`${vp} every card's cover is the same 16:9 box`, cards.length > 0 && cards.every((c) => c.h > 40 && Math.abs(c.h - cards[0].h) < 1 && Math.abs(c.w / c.h - 16 / 9) < 0.04), cards.map((c) => `${c.w}x${c.h}`).join(' · '));
  check(`${vp} each small copy is a 200 avif or webp under 100 KB`, media.length >= PICTURE_CARDS && media.every((m) => m.status === 200 && /^image\/(avif|webp)/.test(m.type) && m.bytes > 0 && m.bytes < 100_000), media.map((m) => `${m.status} ${m.type} ${m.bytes}`).join(', '));
  check(`${vp} the home reads only small copies from media, never a picture whole`, media.every((m) => m.url.startsWith(SMALL)), media.filter((m) => !m.url.startsWith(SMALL)).map((m) => m.url).join(', ') || `${media.length} reads`);
  check(`${vp} the stranger's home reads nothing from the OnlyWorlds API`, api.length === 0, api.join(', '));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: `.scratch/live/live-home-${which}-${vp}.png`, fullPage: true });
  await ctx.close();
}

clearTimeout(watchdog);
await browser.close();
console.log(`live-home ${which}: ${failures ? `${failures} failed` : 'all ok'}`);
process.exit(failures ? 1 : 0);
