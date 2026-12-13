// Record the played walk's fixtures: the built page, driven along the played walk's paths against
// the real OnlyWorlds (keyless reads of two public worlds, nothing written), with every answer to
// www.onlyworlds.com/api/v2 and every picture from media.onlyworlds.com saved. The page's own reader
// keeps to one request at a time and waits out a 429, so the recording is as polite as the page.
//   npm run build && node walk/record.mjs [a word of the steps to run, e.g. Moppetopia]
// Answers already recorded are kept; a run adds to them.
// Writes .scratch/fixtures/api.json and .scratch/fixtures/media/ (not in the repository: they hold
// the worlds' own rows and pictures, and are recorded again whenever wanted).
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fixtureCounts } from './fixture-counts.mjs';
import { serve } from './serve.mjs';
import { keyOf, BLOOD_MERIDIAN as BM, MOPPETOPIA as M, SIKELIA as S, M_MAP, M_SPACE, M_LAYOUT, S_BIG, S_LAYOUT, M_ELEMENT, S_ELEMENT, AT } from './worlds.mjs';

const OUT = '.scratch/fixtures';
mkdirSync(`${OUT}/media`, { recursive: true });
const held = existsSync(`${OUT}/api.json`) ? JSON.parse(readFileSync(`${OUT}/api.json`, 'utf8')) : { api: {}, media: {} };
const api = held.api;
const media = held.media;
const only = process.argv[2] ?? '';
const site = await serve(process.env.MAPPER_DIST ?? 'dist', Number(process.env.MAPPER_PORT ?? 4187));
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
// A read still in flight when the browser closes (a lazy picture, a count) is dropped, never thrown.
const held_ = (fn) => async (route) => { try { await fn(route); } catch { /* the context closed under it */ } };
await ctx.route('https://www.onlyworlds.com/**', held_(async (route) => {
  const res = await route.fetch();
  const body = await res.text();
  if (res.status() !== 429) {
    api[keyOf(route.request().url())] = { status: res.status(), type: res.headers()['content-type'] ?? 'application/json', body };
  }
  await route.fulfill({ response: res, body });
}));
await ctx.route('https://media.onlyworlds.com/**', held_(async (route) => {
  const res = await route.fetch();
  const buf = await res.body();
  const file = createHash('sha1').update(route.request().url()).digest('hex').slice(0, 16);
  writeFileSync(`${OUT}/media/${file}`, buf);
  media[route.request().url()] = { file, type: res.headers()['content-type'] ?? 'image/webp', status: res.status() };
  await route.fulfill({ response: res, body: buf });
}));
const page = await ctx.newPage();
const complete = () => page.waitForFunction(() => window.__mapper.scene?.complete, null, { timeout: 300_000 });
const step = async (label, fn) => {
  if (only && !label.includes(only)) return;
  const t = Date.now();
  await fn();
  console.log(`${label}: ${((Date.now() - t) / 1000).toFixed(1)} s, ${Object.keys(api).length} answers held`);
};

await step('Moppetopia list and its maps', async () => {
  await page.goto(`${site.url}/?world=${M}`);
  await page.waitForSelector('.map-row');
  await page.waitForFunction(() => !document.body.textContent.includes('Counting each map'));
  await page.click(`button.map-row[data-map="${M_MAP}"]`);
  await complete();
  await page.click('button.back');
  await page.click(`text=Moppetopia: layout`);
  await complete();
});
await step('Moppetopia element view', async () => {
  await page.goto(`${site.url}/?world=${M}&type=location&element=${M_ELEMENT}`);
  await complete();
  await page.click(`.element-head .chip:has-text("Moppetopia: layout")`);
  await complete();
  await page.goto(`${site.url}/?world=${M}&element=${M_ELEMENT}`);
  await complete();
});
await step('Moppetopia map by address', async () => {
  await page.goto(`${site.url}/?world=${M}&map=${M_SPACE}&at=${AT}`);
  await complete();
});
await step('Sikelia list and its two largest maps', async () => {
  await page.goto(`${site.url}/?world=${S}`);
  await page.waitForSelector('.map-row');
  // The map "Sikelia" stands past the part's first twelve rows: All N maps first.
  if (await page.locator('.maps-part .part-more button').count()) await page.click('.maps-part .part-more button');
  await page.click(`.map-row:has(.row-name:text-is("Sikelia"))`);
  await complete();
  await page.click('button.back');
  await page.click(`.map-row:has(.row-name:text-is("Sikelia: layout"))`);
  await complete();
});
await step('Sikelia element view', async () => {
  await page.goto(`${site.url}/?world=${S}&type=location&element=${S_ELEMENT}`);
  await complete();
});
await step('Sikelia map by address, measured', async () => {
  await page.goto(`${site.url}/?world=${S}&map=${S_BIG}&measure=1`);
  await complete();
  await page.waitForTimeout(3000);
});
await step('Layouts by address', async () => {
  // A layout opened by its own address (a shared link, a reload): its reads come in another order.
  await page.goto(`${site.url}/?world=${M}&map=${M_LAYOUT}`);
  await complete();
  await page.goto(`${site.url}/?world=${S}&map=${S_LAYOUT}`);
  await complete();
});
await step('Blood Meridian list', async () => {
  // Its maps list, for the home's count against the list built into the page.
  await page.goto(`${site.url}/?world=${BM}`);
  await page.waitForSelector('.map-row');
  await page.waitForFunction(() => !document.body.textContent.includes('Counting each map'));
});
void M_MAP;
await browser.close();
await site.close();
// Written under a name of its own first, and moved into place only when the list built into the page
// says what the recording says: a demo world whose maps changed is written again (node
// walk/demos.mjs), so a stranger's card never says another count than its page, and the walks never
// play a recording that disagrees with it.
const next = `${OUT}/api.next.json`;
writeFileSync(next, JSON.stringify({ recorded: new Date().toISOString(), api, media }));
console.log(`recorded ${Object.keys(api).length} answers and ${Object.keys(media).length} pictures`);
const { mismatch } = await fixtureCounts({ api });
if (mismatch.length) {
  console.error(`The demo list built into the page does not match the recording, so it is not used (left in ${next}):\n  ${mismatch.join('\n  ')}\nRun node walk/demos.mjs, build, and record again.`);
  process.exit(1);
}
renameSync(next, `${OUT}/api.json`);
console.log('the demo list built into the page matches the recording: it is the walks\' recording now');
