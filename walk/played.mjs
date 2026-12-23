// The played walk: the built page against a played OnlyWorlds. Every request to the API is answered
// from the recorded fixtures (walk/record.mjs) or from a small played world made here, none reaches
// the real server; pictures come from the recording too. At a desk and on a 390 px touch phone
// (and the element view at 360 by 640 too). Its section `signin` is walk/signin.mjs: Sign in with
// OnlyWorlds and the home of worlds, played on the registered origin; its section `links3d` is
// walk/links3d.mjs: the world laid out by its links in 3D, on played worlds of its own; its section
// `look3d` is walk/look3d.mjs: the 3D view's icon look, its drawn widths read from the pixels; its
// section `board` is walk/board.mjs: a plan placed by hand, against keel's write rules played; its
// section `board-signin` is walk/board-signin.mjs: the same board for a sign-in, on the key it makes.
// Its section `board-link` is walk/board-link.mjs: sketches, a sketch made an element, and a line
// between two elements, against the same played keel.
//   npm run build && node walk/played.mjs [chromium|firefox]
// Screenshots go to .scratch/shots/. Exits 1 on any failed check. MAPPER_DIST serves another build
// (a control built from an older commit), MAPPER_PORT another port, SECTIONS=9,12 only those.
import { chromium, firefox, webkit } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { GROUP_COLORS } from '@onlyworlds/sdk';
import { colourStats, decodePng } from './png.mjs';
import { fixtureCounts } from './fixture-counts.mjs';
import { serve } from './serve.mjs';
import { boardWalk } from './board.mjs';
import { boardSigninWalk } from './board-signin.mjs';
import { boardLinkWalk } from './board-link.mjs';
import { links3dWalk } from './links3d.mjs';
import { look3dWalk } from './look3d.mjs';
import { signinWalk } from './signin.mjs';
import { keyOf, MOPPETOPIA as M, SIKELIA as S, M_MAP, M_MAP_NAMES, isMMapName, M_SPACE, M_LAYOUT, S_BIG, S_LAYOUT, S_ELEMENT, M_ELEMENT, AT } from './worlds.mjs';
import { engineOwn, engineOwnError } from './engine-lines.mjs';

const which = ['firefox', 'webkit'].includes(process.argv[2]) ? process.argv[2] : 'chromium';
const engine = { chromium, firefox, webkit }[which];
const DIST = process.env.MAPPER_DIST ?? 'dist';
const PORT = Number(process.env.MAPPER_PORT ?? 4187);
/** SECTIONS=9,12 walks only those sections (each starts from an address). */
const ONLY = process.env.SECTIONS ? process.env.SECTIONS.split(',') : null;
const FX = '.scratch/fixtures/api.json';
if (!existsSync(FX)) {
  console.error('No fixtures: run `node walk/record.mjs` after a build first.');
  process.exit(2);
}
const fx = JSON.parse(readFileSync(FX, 'utf8'));
// The demo worlds' counts as recorded, counted the home's way: the cards are compared to these.
const counted = await fixtureCounts(fx);
const FC = counted.byId;
/** Sikelia's maps and every row of its Maps list, as recorded. */
const S_MAPS = FC[S].maps;
/** The elements a press would lay out in Sikelia, by the recorded world's counts (every type but map, pin and marker). */
const S_SEEN = Object.entries(JSON.parse(fx.api[keyOf(`https://www.onlyworlds.com/api/v2/world/?world=${S}`)].body).counts.types).filter(([t]) => !['map', 'pin', 'marker'].includes(t)).reduce((a, [, n]) => a + n, 0);
mkdirSync('.scratch/shots', { recursive: true });

// The played world for what the public worlds do not hold: a stranger's markup as names, a picture
// on plain http, a world that is not public, an element that is not there.
const NOPE = '22222222-2222-7222-8222-222222222222';
const H = '33333333-3333-7333-8333-333333333333';
const HM = '33333333-3333-7333-8333-000000000001';
const HC = '33333333-3333-7333-8333-000000000002';
const HP = '33333333-3333-7333-8333-000000000003';
const GONE = '44444444-4444-7444-8444-444444444444';
// A world of a stranger's shapes: one Pin and one Marker far past the frame (x 100000 on a 1000
// map), a Map with no written size whose picture comes at once, a Map with a very long name.
const F = '55555555-5555-7555-8555-555555555555';
const fid = (n) => `55555555-5555-7555-8555-${String(n).padStart(12, '0')}`;
const F_FAR = fid(1);
const F_NOSIZE = fid(2);
const F_LONG = fid(3);
// A layout with a depth and no written size: its frame comes from its Pins, and the element view
// knows only its own Pin until the map's read brings the far one (a stand-in frame, then the real one).
const F_DEEP = fid(4);
const F_NEAR = fid(10);
const F_AWAY = fid(11);
const F_ZONE = fid(20);
const LONG_NAME = 'Long '.repeat(600);
const PICTURE = 'https://media.onlyworlds.com/worlds/moppetopia/maps/moppetopia.webp';
const json = (status, body, headers = {}) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'RateLimit-Reset', ...headers }, body: JSON.stringify(body) });
const page1 = (data) => json(200, { data, has_more: false, next_cursor: null });
const fPin = (n, map, el, x, y) => ({ id: fid(n), type: 'pin', name: 'pin', map, element_type: 'location', element_id: el, x, y });
function playedF(u) {
  const p = u.pathname;
  const map = u.searchParams.get('map');
  const element = u.searchParams.get('element');
  const on = (rows) => page1(rows.filter((r) => (!map || r.map === map) && (!element || r.element_id === element)));
  if (p.startsWith('/api/v2/world')) return json(200, { id: F, name: 'Shapes', counts: { total: 12, types: { map: 4, pin: 6, location: 2 } } });
  if (p.startsWith('/api/v2/map')) return page1([
    { id: F_FAR, type: 'map', name: 'Far Pin', width: 1000, height: 1000 },
    { id: F_NOSIZE, type: 'map', name: 'No size', image_url: PICTURE },
    { id: F_LONG, type: 'map', name: LONG_NAME, width: 1000, height: 800 },
    { id: F_DEEP, type: 'map', name: 'Deep, no size', depth: 1000, x_layout: { method: 'played' } },
  ]);
  if (p.startsWith('/api/v2/pin')) return on([fPin(30, F_FAR, F_NEAR, 100, 100), fPin(31, F_FAR, F_AWAY, 100000, 100000), fPin(32, F_NOSIZE, F_NEAR, 300, 300), fPin(33, F_LONG, F_NEAR, 500, 400), { ...fPin(34, F_DEEP, F_NEAR, 100, 100), z: 50 }, { ...fPin(35, F_DEEP, F_AWAY, 5000, 4000), z: 900 }]);
  if (p.startsWith('/api/v2/marker')) return on([
    { id: fid(40), type: 'marker', map: F_FAR, zone: F_ZONE, x: 200, y: 200, order: 0 },
    { id: fid(41), type: 'marker', map: F_FAR, zone: F_ZONE, x: 100000, y: 300, order: 1 },
    { id: fid(42), type: 'marker', map: F_FAR, zone: F_ZONE, x: 300, y: 600, order: 2 },
  ]);
  if (p.startsWith('/api/v2/zone')) return page1([{ id: F_ZONE, type: 'zone', name: 'Far reach', shape: 'polygon' }]);
  if (p.startsWith('/api/v2/location')) return page1([{ id: F_NEAR, type: 'location', name: 'Near', parent_location: F_AWAY }, { id: F_AWAY, type: 'location', name: 'Away' }]);
  return null;
}
function played(url) {
  const u = new URL(url);
  const w = u.searchParams.get('world');
  if (u.pathname.startsWith('/api/v2/world') && w === NOPE) return json(404, { error: { code: 'not_found', message: 'World not found.' } });
  if (u.pathname.includes(`/location/${GONE}`)) return json(404, { error: { code: 'not_found', message: 'Not found.' } });
  if (w === F) return playedF(u);
  if (w !== H) return null;
  const p = u.pathname;
  if (p.startsWith('/api/v2/world')) return json(200, { id: H, name: '<img src=x onerror="window.__pwned=1">', counts: { total: 3, types: { map: 1, pin: 1, character: 1 } } });
  if (p.startsWith('/api/v2/map')) return page1([{ id: HM, type: 'map', name: '<script>window.__pwned=2</script>Harbour', width: 1000, height: 800, image_url: 'http://media.example/x.png' }]);
  if (p.startsWith('/api/v2/pin')) return page1([{ id: HP, type: 'pin', name: 'pin', map: HM, element_type: 'character', element_id: HC, x: 500, y: 400 }]);
  if (p.startsWith('/api/v2/marker')) return page1([]);
  if (p.startsWith('/api/v2/character')) return page1([{ id: HC, type: 'character', name: '<b onmouseover="window.__pwned=3">Bold</b>' }]);
  return null;
}

let checks = 0;
const fails = [];
function check(label, ok, detail = '') {
  checks++;
  // SHOW=1 prints every check with what it measured, passed or not.
  if (process.env.SHOW) console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${which} ${label}${detail ? `: ${detail}` : ''}`);
  if (!ok) fails.push(`${which} ${label}${detail ? `: ${detail}` : ''}`);
}

// Playwright's Firefox touch emulation (a coarse pointer) does not survive the browsing-context-group
// swap that Cross-Origin-Opener-Policy: same-origin makes, so under the host's own headers the
// Firefox phone would be a narrow desk. A real phone's pointer is its own: for Firefox only, the
// walk's server leaves that one header out.
const site = await serve(DIST, PORT, '127.0.0.1', { drop: which === 'firefox' ? ['Cross-Origin-Opener-Policy'] : [] });
const browser = await engine.launch().catch((e) => {
  const none = /Executable doesn't exist/.test(String(e?.message));
  console.error(none ? `No ${which} for Playwright here: run "npx playwright install chromium firefox" first.` : String(e?.message ?? e));
  process.exit(2);
});
const watchdog = setTimeout(() => {
  console.error('played: watchdog, 2700 s');
  process.exit(2);
}, 2_700_000);
const unplayed = [];
const measures = {};

for (const [vp, opts] of [
  ['desk', { viewport: { width: 1440, height: 900 } }],
  ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 3, ...(which === 'chromium' ? { isMobile: true } : {}) }],
]) {
  const phone = vp === 'phone';
  // Playwright's Windows WebKit takes no tap (a bare button's tap times out on a touch context): its phone is not walked.
  if (phone && which === 'webkit') { console.log('webkit phone: skipped, this WebKit takes no tap'); continue; }
  const ctx = await browser.newContext(opts);
  // The picture's decodes: createImageBitmap calls by what they decode (a Blob or an image is the
  // full source; a bitmap is a copy made from a copy).
  await ctx.addInitScript(() => {
    const real = window.createImageBitmap;
    window.__decodes = [];
    window.createImageBitmap = function (src, ...rest) {
      const o = rest.find((x) => x && typeof x === 'object' && 'resizeWidth' in x);
      window.__decodes.push({ from: src instanceof Blob || src instanceof HTMLImageElement ? 'source' : 'copy', w: o?.resizeWidth ?? null });
      return real.call(this, src, ...rest);
    };
  });
  // Faults, each used once: a key part and how to answer it.
  const faults = [];
  // Every request in order, and a delay for the answers when a check needs reads to take time.
  const sent = [];
  let slowMs = 0;
  await ctx.route('https://www.onlyworlds.com/**', async (route) => {
    const url = route.request().url();
    const k = keyOf(url);
    sent.push(k);
    const answer = (a) => {
      // Playwright runs route handlers one at a time: a delay answers from an unawaited timer.
      if (slowMs > 0) setTimeout(() => route.fulfill(a).catch(() => {}), slowMs);
      else return route.fulfill(a);
    };
    const f = faults.findIndex((x) => k.includes(x.match));
    if (f >= 0) {
      const [fault] = faults.splice(f, 1);
      if (fault.abort) return route.abort('failed');
      if (fault.delayMs) {
        setTimeout(() => route.fulfill(fault.answer).catch(() => {}), fault.delayMs);
        return;
      }
      return route.fulfill(fault.answer);
    }
    const p = played(url);
    if (p) return answer(p);
    const hit = fx.api[k];
    if (hit) return answer({ status: hit.status, contentType: hit.type, headers: { 'access-control-allow-origin': '*' }, body: hit.body });
    unplayed.push(k);
    return route.fulfill(json(599, { error: { code: 'unplayed', message: 'not in the fixtures' } }));
  });
  // The media host's reads in order. A small copy (the host's resizing under /cdn-cgi/image/) is
  // played with the recorded Moppetopia picture's bytes, or answers the host's 404 when its key is in
  // smallMiss.
  const mediaSent = [];
  const smallMiss = new Set();
  await ctx.route('https://media.onlyworlds.com/**', async (route) => {
    const url = route.request().url();
    mediaSent.push(url);
    if (url.startsWith('https://media.onlyworlds.com/cdn-cgi/image/')) {
      const key = url.replace(/^https:\/\/media\.onlyworlds\.com\/cdn-cgi\/image\/[^/]*\//, '');
      const m = fx.media[PICTURE];
      if (smallMiss.has(key) || !m) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'ERROR 9404' });
      return route.fulfill({ status: 200, contentType: m.type, headers: { 'access-control-allow-origin': '*' }, body: readFileSync(`.scratch/fixtures/media/${m.file}`) });
    }
    const m = fx.media[url];
    if (!m) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({ status: 200, contentType: m.type, headers: { 'access-control-allow-origin': '*' }, body: readFileSync(`.scratch/fixtures/media/${m.file}`) });
  });
  await ctx.route('http://media.example/**', (route) => route.abort('failed'));
  // A read whose body stalls after its headers (an ordinary phone-network failure): opened first, on
  // a page of its own, and read at the end, after the time limit has passed. Its body sends a little
  // and then waits; only an abort ends it.
  const stall = await ctx.newPage();
  await stall.addInitScript((world) => {
    const real = window.fetch.bind(window);
    let stalled = false;
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input.url;
      if (!stalled && url.includes(`world=${world}`) && url.includes('/api/v2/map/')) {
        stalled = true;
        return Promise.resolve(new Response(new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode('{"data":['));
            init?.signal?.addEventListener('abort', () => c.error(init.signal.reason ?? new DOMException('aborted', 'AbortError')));
          },
        }), { status: 200, headers: { 'content-type': 'application/json' } }));
      }
      return real(input, init);
    };
  }, M);
  const stallOpened = Date.now();
  await stall.goto(`${site.url}/?world=${M}`);

  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && !engineOwn(which, m.text()) && !/^Failed to load resource|CORS request did not succeed/.test(m.text()) && errors.push(m.text()));
  page.on('pageerror', (e) => engineOwnError(which, e) || errors.push(String(e)));
  let shot = 0;
  const snap = async (name) => page.screenshot({ path: `.scratch/shots/played-${which}-${vp}-${String(++shot).padStart(2, '0')}-${name}.png` });
  const complete = async () => {
    try {
      await page.waitForFunction(() => window.__mapper.scene?.complete, null, { timeout: 60_000 });
    } catch (e) {
      const said = await page.textContent('main').catch(() => '');
      throw new Error(`no complete map at ${page.url()}: "${said.slice(0, 300)}"; unplayed ${[...new Set(unplayed)].join(', ')}`);
    }
  };
  // The address as the page holds it (Playwright's page.url() can trail a replaceState).
  const where = () => page.evaluate(() => location.search);
  const mapper = (expr, arg) => page.evaluate(expr, arg);
  const press = async (x, y) => (phone ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  // A section that throws is a failed check, and the walk goes on to the next section (each starts
  // from an address or from the page the one before it left).
  const section = async (name, fn) => {
    if (ONLY && !ONLY.includes(name)) return;
    try {
      await fn();
    } catch (e) {
      check(`${vp} section ${name} ran to its end`, false, String(e?.message ?? e).split('\n')[0].slice(0, 300));
    }
  };

  // 1. The front page, and an id that is not one: said, nothing read.
  await section('1', async () => {
    await page.goto(`${site.url}/`);
    await page.fill('#world-id', 'not-an-id');
    await page.click('.open-form button[type=submit]');
    check(`${vp} a malformed id is said`, (await page.textContent('.intro .error')).includes('This is not a world id'));
    await snap('front');
  });

  // home. The home on an origin that is not the registered one: the demo worlds from the page itself
  // (nothing read) as a grid of world cards, their sort, the ways in without Sign in (its return would
  // land on another origin). Waits take the old rows too, so a control build fails each check, not the section.
  await section('home', async () => {
    const n0 = sent.length;
    const AZ = 'Moppetopia|Sikelia';
    const MOST = 'Sikelia|Moppetopia';
    await page.goto(`${site.url}/`);
    await page.waitForSelector('.demos .world-card, .demos .world-row');
    await page.waitForTimeout(300);
    // A card's name keeps a year range whole with a non-breaking hyphen (U+2011): read back as a plain one.
    const names = (pg = page) => pg.locator('.demos .wc-name').allTextContents().then((n) => n.join('|').replace(/\u2011/g, '-'));
    check(`${vp} the home shows the two demo worlds as a grid of world cards, A to Z`, (await names()) === AZ && (await page.locator('.demos ul.wgrid > li.world-card').count()) === 2, await names());
    check(`${vp} no map cards on the home: no strip of maps, no "All N maps"`, (await page.locator('.map-card, .cards').count()) === 0 && !(await page.textContent('main')).includes(`All ${S_MAPS} maps`));
    check(`${vp} the stranger's home reads nothing from OnlyWorlds`, sent.length === n0, sent.slice(n0).join(', '));
    check(`${vp} each demo world's card is one link into its page`, (await page.locator('.demos .world-card a.wc-link').count()) === 2
      && (await page.locator(`.demos .world-card[data-world="${M}"] a`).count()) === 1
      && (await page.locator(`.demos .world-card[data-world="${M}"] a.wc-link`).getAttribute('href').catch(() => null)) === `/?world=${M}`);
    const lines = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.demos .world-card')].map((c) => [c.querySelector('.wc-name')?.textContent.replace(/\u2011/g, '-'), c.querySelector('.wc-maps')?.textContent])));
    check(`${vp} each card's maps line counts its maps and its layouts apart, as the recorded worlds hold them`, lines.Moppetopia === FC[M].line && lines.Sikelia === FC[S].line, JSON.stringify({ lines, recorded: Object.values(FC).map((c) => `${c.name}: ${c.line}`) }));
    check(`${vp} Sign in is offered only on the registered origin`, (await page.getByRole('button', { name: 'Sign in with OnlyWorlds' }).count()) === 0 && (await page.locator('#world-id').count()) === 1);
    const signWhere = await page.evaluate(() => ({ right: document.querySelector('.home-head .account')?.textContent ?? null, href: document.querySelector('.home-head .account a')?.getAttribute('href') ?? null, how: document.querySelector('.home > details.how > summary')?.textContent ?? null, howAfterHead: !!document.querySelector('.home-head ~ details.how') }));
    check(`${vp} off it, the head still says where sign-in works (sign-in, the noun; the address a link), and How sign-in works stands under it`, signWhere.right === 'Sign-in works on maps.onlyworlds.com' && signWhere.href === 'https://maps.onlyworlds.com' && signWhere.how === 'How sign-in works' && signWhere.howAfterHead, JSON.stringify(signWhere));
    // The grid: as many columns as fit at a desk, one on a phone, and the page never sideways.
    const grid = await page.evaluate(() => {
      const cs = [...document.querySelectorAll('.demos .world-card')].map((c) => c.getBoundingClientRect());
      return { lefts: new Set(cs.map((r) => Math.round(r.left))).size, tops: new Set(cs.map((r) => Math.round(r.top))).size, page: document.scrollingElement.scrollWidth, vw: innerWidth };
    });
    check(`${vp} the cards are a grid: ${phone ? 'one column on a phone' : 'side by side at a desk'}, and the page never scrolls sideways`, (phone ? grid.lefts === 1 && grid.tops === 2 : grid.lefts === 2 && grid.tops === 1) && grid.page <= grid.vw, JSON.stringify(grid));
    if (!phone) {
      const head = await page.evaluate(() => {
        const h1 = document.querySelector('.home-head h1')?.getBoundingClientRect();
        const p = document.querySelector('.home-head .purpose')?.getBoundingClientRect();
        return h1 && p ? { h1: Math.round(h1.top + h1.height / 2), p: Math.round(p.top + p.height / 2), ph: Math.round(p.height) } : null;
      });
      check(`${vp} the header is one line: the name and the purpose`, !!head && Math.abs(head.h1 - head.p) < 8 && head.ph < 30, JSON.stringify(head));
    }
    // Covers: each card leads with its world's first pictured map, the media host's small copy, one width.
    const cardsNow = (pg = page) => pg.evaluate(() => [...document.querySelectorAll('.demos .world-card')].map((c) => ({
      name: (c.querySelector('.wc-name')?.textContent ?? '').replace(/\u2011/g, '-'),
      src: c.querySelector('.wc-cover img')?.getAttribute('src') ?? null,
      alt: c.querySelector('.wc-cover img')?.getAttribute('alt'),
      lazy: c.querySelector('.wc-cover img')?.getAttribute('loading'),
      hidden: c.querySelector('.wc-cover')?.getAttribute('aria-hidden'),
      loaded: (() => { const i = c.querySelector('.wc-cover img'); return i ? i.complete && i.naturalWidth > 0 : null; })(),
      // The link's words, the cover aside (it is hidden from assistive technology, a ring's letter too).
      text: [...(c.querySelector('a')?.childNodes ?? [])].filter((n) => !n.classList?.contains('wc-cover')).map((n) => n.textContent).join('').replace(/\u2011/g, '-'),
      role: c.querySelector('.wc-role')?.textContent ?? '',
      maps: c.querySelector('.wc-maps')?.textContent ?? '',
      w: c.querySelector('.wc-cover')?.getBoundingClientRect().width ?? 0,
      h: c.querySelector('.wc-cover')?.getBoundingClientRect().height ?? 0,
      ring: c.querySelector('.wc-cover .wring')?.textContent ?? null,
      cardH: c.getBoundingClientRect().height,
    })));
    const SMALL = 'https://media.onlyworlds.com/cdn-cgi/image/width=480,format=auto/';
    await page.waitForFunction(() => [...document.querySelectorAll('.demos .wc-cover img')].every((i) => i.complete), null, { timeout: 15_000 }).catch(() => {});
    let cards = await cardsNow();
    check(`${vp} every demo card's cover is its first pictured map's small copy`, cards.length === 2 && cards.every((c) => c.src?.startsWith(SMALL) && c.src.slice(SMALL.length).startsWith('worlds/')) && cards.find((c) => c.name === 'Moppetopia')?.src === `${SMALL}worlds/moppetopia/maps/moppetopia-space-v2.webp`, cards.map((c) => `${c.name}:${c.src ? c.src.slice(SMALL.length) : '-'}`).join(' | '));
    check(`${vp} the covers load, and every box is the same 16:9 box${phone ? ' (smaller, beside the words, on a phone)' : ''}`, cards.length === 2 && cards.every((c) => c.loaded === true && c.h > 60 && Math.abs(c.h - cards[0].h) < 1 && Math.abs(c.w / c.h - 16 / 9) < 0.04), cards.map((c) => `${c.name} ${c.loaded} ${Math.round(c.w)}x${Math.round(c.h)}`).join(', '));
    check(`${vp} a cover is decoration: no alt text, hidden from assistive technology, read lazily, no text added to the card`, cards.length === 2 && cards.every((c) => c.alt === '' && c.hidden === 'true' && c.lazy === 'lazy' && c.text === `${c.name}${c.role}${c.maps}`) && (await page.locator('.demos').getByRole('img').count()) === 0, JSON.stringify(cards[0]));
    const homeMedia = mediaSent.slice();
    check(`${vp} under each cover's picture stands the world's letter, so a cover still loading is never an empty box`, cards.length === 2 && cards.every((c) => c.ring === c.name.charAt(0).toUpperCase() && c.src !== null), cards.map((c) => `${c.name}:${c.ring}`).join(', '));
    check(`${vp} the home reads only small copies from media, never a picture whole`, homeMedia.length > 0 && homeMedia.every((u) => u.startsWith(SMALL)), homeMedia.filter((u) => !u.startsWith(SMALL)).join(', ') || `${homeMedia.length} reads`);
    check(`${vp} the pictures read nothing from OnlyWorlds`, sent.length === n0, sent.slice(n0).join(', '));
    await snap('home-pictures');
    // A small copy the host cannot make (its 404, err 9404): that card draws the world's initial in a
    // ring in the same box, the others keep theirs. A page of its own, so no image cache answers for the host.
    smallMiss.add('worlds/sikelia/maps/sikelia-world-f9bd4f3e-ext500.webp');
    const missPage = await ctx.newPage();
    const n1 = mediaSent.length;
    await missPage.goto(`${site.url}/`);
    await missPage.waitForSelector('.demos .world-card, .demos .world-row');
    await missPage.waitForFunction(() => [...document.querySelectorAll('.demos .wc-cover img')].every((i) => i.complete), null, { timeout: 15_000 }).catch(() => {});
    await missPage.waitForTimeout(300);
    const missCards = await cardsNow(missPage);
    const missed = missCards.find((c) => c.name === 'Sikelia');
    const missRead = mediaSent.slice(n1).some((u) => u.endsWith('/sikelia-world-f9bd4f3e-ext500.webp'));
    check(`${vp} a cover that fails gives way to the world's initial in a ring, in the same box, the card's text kept`, missRead && !!missed && missed.src === null && missed.ring === 'S' && Math.abs(missed.h - cards[0].h) < 1 && missed.text === `${missed.name}${missed.role}${missed.maps}` && missCards.filter((c) => c !== missed).every((c) => c.loaded === true), `read ${missRead}; ${JSON.stringify(missed)}`);
    smallMiss.clear();
    await missPage.close();
    await snap('home');

    // The sort: A to Z by default; Most maps sorts every section alike, kept in the address by replace.
    const pressed = () => page.evaluate(() => [...document.querySelectorAll('.sort button[aria-pressed="true"]')].map((b) => b.textContent).join('|'));
    check(`${vp} the sort offers A to Z and Most maps, A to Z pressed`, (await pressed()) === 'A to Z' && (await page.locator('.sort button').count()) === 2 && (await where()) === '', `${await pressed()} at ${await where()}`);
    const h0 = await page.evaluate(() => history.length);
    const most = page.locator('.sort button.sort-maps');
    if (await most.count()) await most.click();
    check(`${vp} Most maps puts the world with the most maps first (maps, then layouts, then A to Z)`, (await names()) === MOST && (await pressed()) === 'Most maps', `${await names()} (${await pressed()})`);
    check(`${vp} the address keeps sort=maps, by replace`, (await where()) === '?sort=maps' && (await page.evaluate(() => history.length)) === h0, `${await where()}, history ${h0} -> ${await page.evaluate(() => history.length)}`);
    const card = page.locator(`.demos .world-card[data-world="${M}"] a.wc-link`);
    if (await card.count()) {
      await card.click();
      await page.waitForSelector('.map-row', { timeout: 15_000 }).catch(() => {});
      const opened = await where();
      await page.goBack();
      await page.waitForSelector('.demos .world-card, .demos .world-row');
      check(`${vp} Back from a world keeps the home's order`, opened === `?world=${M}` && (await where()) === '?sort=maps' && (await names()) === MOST && (await pressed()) === 'Most maps', `${opened} then ${await where()}: ${await names()}`);
    } else check(`${vp} Back from a world keeps the home's order`, false, 'no card');
    const card2 = page.locator(`.demos .world-card[data-world="${M}"] a.wc-link`);
    if (await card2.count()) {
      // A person's pace: a press at the same place within half a second is the second half of a double click.
      await page.waitForTimeout(550);
      await card2.click();
      await page.waitForSelector('.crumb a', { timeout: 15_000 }).catch(() => {});
      const crumbHref = await page.locator('.crumb a').getAttribute('href').catch(() => null);
      await page.locator('.crumb a').click().catch(() => {});
      await page.waitForSelector('.demos .world-card, .demos .world-row');
      check(`${vp} the crumb back home keeps Most maps, as Back does`, crumbHref === '/?sort=maps' && (await where()) === '?sort=maps' && (await names()) === MOST && (await pressed()).startsWith('Most maps'), `${crumbHref} then ${await where()}: ${await names()}`);
    } else check(`${vp} the crumb back home keeps Most maps, as Back does`, false, 'no card');
    const shared = await ctx.newPage();
    await shared.goto(`${site.url}/?sort=maps`);
    await shared.waitForSelector('.demos .world-card, .demos .world-row');
    check(`${vp} a shared link with sort=maps opens in that order`, (await names(shared)) === MOST, await names(shared));
    await shared.close();
    const az = page.locator('.sort button.sort-az');
    if (await az.count()) await az.click();
    check(`${vp} A to Z again restores the order and drops sort from the address`, (await names()) === AZ && (await where()) === '', `${await names()} at ${await where()}`);
  });

  // count. A world's card and its page say one count: once this tab has read the world's maps, the
  // card says what the page said (here a map more than the list built into the page holds).
  await section('count', async () => {
    const k = `/api/v2/map/?limit=1000&world=${M}`;
    const rows = JSON.parse(fx.api[k].body).data;
    faults.push({ match: k, answer: page1([...rows, { ...rows[0], id: '0695db52-5433-7332-8000-0000000000aa', name: 'A map added since' }]) });
    await page.goto(`${site.url}/?world=${M}`);
    await page.waitForSelector('.map-row');
    await page.waitForFunction(() => !!document.querySelector('#maps-h .part-count')?.textContent.trim(), null, { timeout: 15_000 }).catch(() => {});
    const onPage = (await page.locator('#maps-h .part-count').innerText()).trim();
    await page.click('.crumb a');
    await page.waitForSelector('.demos .world-card');
    const onCard = await page.locator(`.demos .world-card[data-world="${M}"] .wc-maps`).innerText();
    check(`${vp} a world's card says the count its page read (page: Maps ${onPage}), not the copy built into the page`, onPage === '3' && onCard === '3 maps · 1 layout', JSON.stringify({ onPage, onCard }));
  });

  // look. The page's own look: its colour for each scheme, the card's hidden letter, one link look and
  // one focus look, the globe's word and its contrast.
  await section('look', async () => {
    await page.goto(`${site.url}/`);
    await page.waitForSelector('.demos .world-card');
    const metas = await page.evaluate(() => [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => `${m.getAttribute('media') ?? ''}=${m.getAttribute('content')}`));
    check(`${vp} the page tells a phone's browser its colour in each scheme, dark in dark`, metas.length === 2 && metas.includes('(prefers-color-scheme: light)=#f4f3ef') && metas.includes('(prefers-color-scheme: dark)=#131417'), JSON.stringify(metas));
    const named = await page.locator(`.demos .world-card[data-world="${S}"] a.wc-link`).ariaSnapshot();
    check(`${vp} a card's letter under its picture is hidden from screen readers and from the link's name`, /link "Sikelia a large one/.test(named) && (await page.locator(`.demos .world-card[data-world="${S}"] .wc-cover`).getAttribute('aria-hidden')) === 'true', named.split('\n')[0]);
    const look = (sel) => page.evaluate((q) => { const e = document.querySelector(q); if (!e) return null; const c = getComputedStyle(e); return { line: c.textDecorationLine, colour: c.color, outline: `${c.outlineStyle} ${c.outlineWidth} ${c.outlineColor}` }; }, sel);
    const restHow = await look('.how summary');
    check(`${vp} "How sign-in works" is underlined at rest, as every link is`, restHow?.line === 'underline' && (await look('.home-head .account a'))?.line === 'underline', JSON.stringify(restHow));
    if (!phone) {
      await page.hover('.how summary');
      const hoverHow = await look('.how summary');
      await page.hover('.home-head .account a');
      const restLink = await look('.how summary');
      const hoverLink = await look('.home-head .account a');
      check(`${vp} a link and "How sign-in works" take a darker colour under the pointer`, hoverHow?.colour === 'rgb(10, 90, 110)' && restLink?.colour === 'rgb(14, 116, 144)' && hoverLink?.colour === 'rgb(10, 90, 110)', JSON.stringify({ hoverHow, restLink, hoverLink }));
      await page.mouse.move(0, 0);
      await page.locator('body').click({ position: { x: 2, y: 2 } });
      let onHow = false;
      for (let i = 0; i < 10 && !onHow; i++) {
        await page.keyboard.press('Tab');
        onHow = await page.evaluate(() => document.activeElement?.matches('.how summary') ?? false);
      }
      const focusHow = await look('.how summary');
      check(`${vp} "How sign-in works" takes the same 2 px teal focus outline as every press and link`, onHow && focusHow?.outline === 'solid 2px rgb(14, 116, 144)', JSON.stringify(focusHow));
    }
    // Its turn sign: a small triangle drawn before the words, turned once the words are open, so it
    // reads as opening in place; the details element's own state carries it, and it shuts again.
    const turnSign = () => page.evaluate(() => {
      const s = document.querySelector('.how summary');
      if (!s) return null;
      const b = getComputedStyle(s, '::before');
      return { content: b.content, w: parseFloat(b.borderLeftWidth) || 0, h: (parseFloat(b.borderTopWidth) || 0) + (parseFloat(b.borderBottomWidth) || 0), colour: b.borderLeftColor, ink: getComputedStyle(s).color, turn: b.transform, open: s.parentElement.open };
    });
    const shut = await turnSign();
    await page.click('.how summary');
    await page.waitForTimeout(300);
    const opened = await turnSign();
    await page.click('.how summary');
    await page.waitForTimeout(300);
    const shutAgain = await turnSign();
    // Under forced colours (Windows High Contrast) every border is painted the system colour, the
    // clear ones too, unless the sign keeps them: still a triangle, in the words' colour. Chromium only
    // (Playwright emulates forced colours there).
    if (which === 'chromium') {
      const fc = await ctx.newPage();
      await fc.emulateMedia({ forcedColors: 'active' });
      await fc.goto(`${site.url}/`);
      await fc.waitForSelector('.how summary');
      const forced = await fc.evaluate(() => { const s = document.querySelector('.how summary'); const b = getComputedStyle(s, '::before'); return { media: matchMedia('(forced-colors: active)').matches, clear: [b.borderTopColor, b.borderRightColor, b.borderBottomColor], side: b.borderLeftColor, ink: getComputedStyle(s).color }; });
      await fc.close();
      check(`${vp} under forced colours "How sign-in works" keeps a triangle: three clear sides, the fourth in its words' colour`, forced.media && forced.clear.every((c) => c === 'rgba(0, 0, 0, 0)') && forced.side === forced.ink, JSON.stringify(forced));
    }
    check(`${vp} "How sign-in works" has a turn sign in its own ink that turns when it opens in place, and back when it shuts`, !!shut && shut.content !== 'none' && shut.w > 0 && shut.h > 0 && shut.colour === shut.ink && !shut.open && shut.turn === 'none' && opened.open && opened.turn !== 'none' && !shutAgain.open && shutAgain.turn === 'none', JSON.stringify({ shut, opened, shutAgain }));
    // The globe beside a world's name: its word, and its ink at 3:1 or more on the ground in both schemes.
    const globe = async () => page.evaluate(() => {
      const m = document.querySelector('.world-title .ow-waymark__mark');
      if (!m) return null;
      const rgb = (t) => t.match(/[\d.]+/g).slice(0, 3).map(Number);
      const lum = (c) => { const v = c.map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
      const a = lum(rgb(getComputedStyle(m).color));
      const b = lum(rgb(getComputedStyle(document.body).backgroundColor));
      const word = m.querySelector('.waymark-word');
      return { word: word && word.getClientRects().length ? word.textContent : null, name: m.getAttribute('aria-label'), colour: getComputedStyle(m).color, ratio: Math.round((100 * (Math.max(a, b) + 0.05)) / (Math.min(a, b) + 0.05)) / 100 };
    });
    await page.goto(`${site.url}/?world=${M}`);
    await page.waitForSelector('.world-title .ow-waymark__mark');
    const light = await globe();
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(100);
    const dark = await globe();
    await page.emulateMedia({ colorScheme: 'light' });
    check(`${vp} the globe says "Open with" beside it, its one name`, light?.word === 'Open with' && light.name === 'Open with', JSON.stringify(light));
    {
      await page.locator('body').click({ position: { x: 2, y: 2 } });
      let onGlobe = false;
      for (let i = 0; i < 8 && !onGlobe; i++) {
        await page.keyboard.press('Tab');
        onGlobe = await page.evaluate(() => document.activeElement?.matches('.world-title .ow-waymark__mark') ?? false);
      }
      const ring = await page.evaluate(() => { const c = getComputedStyle(document.activeElement); return `${c.outlineStyle} ${c.outlineWidth} ${c.outlineColor}`; });
      check(`${vp} the globe takes the same 2 px teal focus outline as every press`, onGlobe && ring === 'solid 2px rgb(14, 116, 144)', ring);
    }
    check(`${vp} the globe's ink is 3:1 or more on the ground: a darker cyan in light, the brand's in dark`, light?.ratio >= 3 && dark?.ratio >= 3 && dark.colour === 'rgb(55, 193, 240)', JSON.stringify({ light, dark }));
  });

  // callback. The host's rule for the callback, read on the walk's server, which answers as the
  // host does: the mapper's page at /signin/callback, never cached, no Referer; any other unknown
  // path the 404 page, never the app.
  await section('callback', async () => {
    if (phone) return;
    const r = await fetch(`${site.url}/signin/callback?code=x&state=y`, { redirect: 'manual' });
    const body = await r.text();
    check('the callback path answers 200 with the mapper\'s own page', r.status === 200 && /<script type="module"[^>]*src="\/assets\//.test(body) && body.includes('id="app"'), `${r.status} ${body.slice(0, 80)}`);
    check('the callback is never cached and sends no Referer', r.headers.get('cache-control') === 'no-store' && r.headers.get('referrer-policy') === 'no-referrer', `${r.headers.get('cache-control')} / ${r.headers.get('referrer-policy')}`);
    const slash = await fetch(`${site.url}/signin/callback/?code=x&state=y`, { redirect: 'manual' });
    check('the callback with a slash is the host\'s redirect to it, the query kept', slash.status === 307 && slash.headers.get('location') === '/signin/callback?code=x&state=y', `${slash.status} ${slash.headers.get('location')}`);
    const nope = await fetch(`${site.url}/nothing`);
    check('any other unknown path is the 404 page, never the app', nope.status === 404 && (await nope.text()).includes('There is no page at this address'), String(nope.status));
    // As the host answers (read live): paths are case-exact, and needless escapes redirect first.
    const cased = await fetch(`${site.url}/Signin/callback?code=x&state=y`, { redirect: 'manual' });
    check('the callback path is case-exact: /Signin/callback is the 404 page', cased.status === 404, String(cased.status));
    const escaped = await fetch(`${site.url}/signin/%63allback?code=x&state=y`, { redirect: 'manual' });
    check('an escaped callback path redirects to its plain form, the query kept', escaped.status === 307 && escaped.headers.get('location') === '/signin/callback?code=x&state=y', `${escaped.status} ${escaped.headers.get('location')}`);
  });

  // 2. A world that is not public, or not there: one sentence and the key form.
  await section('2', async () => {
    await page.goto(`${site.url}/?world=${NOPE}`);
    await page.waitForSelector('.key-form');
    check(`${vp} a 404 world says it may be mistyped or private`, (await page.textContent('main')).includes('No public world has this id. It may be mistyped, or private: paste a key to open it.'));
    // The key field is a password field (assistive technology reads it masked) outside any form
    // (no submitted login for a browser to offer to save), with a Show that toggles it.
    const field = await mapper(() => { const i = document.querySelector('#world-key'); return { type: i.type, form: !!i.closest('form'), auto: i.autocomplete }; });
    check(`${vp} the key field is masked to assistive technology and outside any form`, field.type === 'password' && !field.form && field.auto === 'off', JSON.stringify(field));
    await page.click('.key-form .show-key');
    const shown = await mapper(() => document.querySelector('#world-key').type);
    await page.click('.key-form .show-key');
    check(`${vp} Show shows the key and hides it again`, shown === 'text' && (await mapper(() => document.querySelector('#world-key').type)) === 'password');
    await page.fill('#world-key', '1234567890');
    await page.click('.key-form .open-key');
    check(`${vp} a legacy key is refused`, (await page.textContent('.key-form .error')).includes('Keys of ten digits are not taken here'));
    await page.fill('#world-key', 'ow_a_notaworldkey');
    await page.press('#world-key', 'Enter');
    check(`${vp} Enter in the key field reads it`, (await page.textContent('.key-form .error')).includes('account token'), await page.textContent('.key-form .error'));
    await snap('not-public');
  });

  // 3. Moppetopia's maps: words, kinds and counts as soon as the reads land.
  await section('3', async () => {
    // The answers come late, so a row can be focused before the pin counts land and the list is drawn again.
    slowMs = 700;
    await page.goto(`${site.url}/?world=${M}`);
    await page.waitForSelector('.map-row');
    const before = await page.evaluate(() => document.querySelectorAll('.map-row .row-meta')[0]?.textContent ?? '');
    await page.locator(`button.map-row[data-map="${M_MAP}"]`).focus();
    await page.waitForFunction(() => document.querySelectorAll('.map-row .row-meta')[0]?.textContent.toLowerCase().includes(' pin'));
    slowMs = 0;
    const kept = await page.evaluate(() => ({ tag: document.activeElement?.tagName ?? null, name: document.activeElement?.querySelector('.row-name')?.textContent ?? null }));
    check(`${vp} the list drawn again when the pin counts land keeps the keyboard on its row`, !before.toLowerCase().includes(' pin') && kept.tag === 'BUTTON' && isMMapName(kept.name), `${before} / ${JSON.stringify(kept)}`);
    const rows = await page.$$eval('.map-row', (els) => els.map((e) => e.textContent));
    check(`${vp} the Maps list`, rows.length === 3 && rows.some((r) => M_MAP_NAMES.some((n) => r.includes(`${n}5 pins`))) && !rows.some((r) => r.includes('a picture')) && rows.some((r) => r.includes('Moppetopia: layout170 pins')) && !rows.some((r) => r.includes('a layout')), JSON.stringify(rows));
    // Two parts, said apart: maps someone drew or pictured, layouts worked out from the links.
    const parts = await page.evaluate(() => {
      const part = (sel) => {
        const s = document.querySelector(sel);
        return s ? { head: s.querySelector('h2')?.textContent ?? '', words: s.querySelector('.part-words')?.textContent ?? '', rows: [...s.querySelectorAll('.map-row .row-name')].map((e) => e.textContent) } : null;
      };
      return { maps: part('.maps-part'), layouts: part('.layouts-part') };
    });
    check(`${vp} a world's page lists its Maps and its Layouts as two parts, each with its heading`, parts.maps?.head.startsWith('Maps') && parts.maps.words === 'Each map is drawn on a picture.' && parts.maps.rows.length === 2 && parts.maps.rows.includes('Moppetopia Space Map') && parts.maps.rows.some(isMMapName)
      && parts.layouts?.head.startsWith('Layouts') && parts.layouts.words === 'Each is laid out in 3D from the world’s links.' && parts.layouts.rows.join('|') === 'Moppetopia: layout', JSON.stringify(parts));
    const press3d = await page.evaluate(() => {
      const b = document.querySelector('button.links3d-press');
      const list = document.querySelector('.layouts-part ul.layouts');
      return { inLayouts: !!b?.closest('.layouts-part'), after: !!b && !!list && !!(b.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_PRECEDING), inList: !!b?.closest('ul'), text: b?.textContent ?? null, note: b?.parentElement?.querySelector('p')?.textContent ?? null, n: document.querySelectorAll('button.links3d-press').length, long: document.querySelector('.links3d-offer .long3d')?.textContent ?? null };
    });
    check(`${vp} Layouts lists its saved layouts first, then "Draw one now" on a line of its own, with its one-line note and no word of a wait (181 elements)`, press3d.inLayouts && press3d.after && !press3d.inList && press3d.n === 1 && press3d.text === 'Draw one now' && press3d.long === null && press3d.note === 'In 3D, from the elements you can see; the mapper writes nothing to the world.', JSON.stringify(press3d));
    // A picture map's row starts with its small copy, the home's path; a layout's row has none.
    await page.waitForFunction(() => [...document.querySelectorAll('.maps-part .row-thumb img')].every((i) => i.complete), null, { timeout: 15_000 }).catch(() => {});
    const thumbs = await page.evaluate(() => ({
      maps: [...document.querySelectorAll('.maps-part .map-row')].map((b) => { const i = b.querySelector('.row-thumb img'); return { src: i?.getAttribute('src') ?? null, loaded: i ? i.complete && i.naturalWidth > 0 : null, hidden: b.querySelector('.row-thumb')?.getAttribute('aria-hidden') ?? null, first: b.firstElementChild?.classList.contains('row-thumb') ?? false }; }),
      layouts: document.querySelectorAll('.layouts-part .row-thumb').length,
    }));
    const SMALL3 = 'https://media.onlyworlds.com/cdn-cgi/image/width=480,format=auto/worlds/moppetopia/maps/';
    check(`${vp} a picture map's row starts with its small copy (decoration), a layout's row with none`, thumbs.maps.length === 2 && thumbs.maps.every((t) => t.first && t.src?.startsWith(SMALL3) && t.loaded === true && t.hidden === 'true') && thumbs.layouts === 0, JSON.stringify(thumbs));
    await snap('maps');
  });

  // 4. A pictured map, pressed: the address gains its map by a push.
  await section('4', async () => {
    const histBefore = await mapper(() => history.length);
    await page.click(`button.map-row[data-map="${M_MAP}"]`);
    await complete();
    check(`${vp} pressing a map pushes &map`, (await where()).includes(`map=${M_MAP}`) && (await mapper(() => history.length)) === histBefore + 1);
    const sc = await mapper(() => window.__mapper.scene);
    check(`${vp} the pictured map's list`, sc.counts.pins === 5 && sc.counts.zones === 3 && sc.kinds.picture === 1, JSON.stringify(sc.counts));
    check(`${vp} lines start off on a pictured map`, (await mapper(() => window.__mapper.linesShown)) === false);
    await page.waitForFunction(() => window.__mapper.labels.length > 0);
    await page.waitForTimeout(400);
    await snap('pictured-map');

    // Hover (a mouse only) and press a Pin: the card names it, its type and its mark.
    const pins = await mapper(() => window.__mapper.pins());
    const target = pins.find((p) => p.element === M_ELEMENT) ?? pins[0];
    const pt = await mapper((id) => window.__mapper.screenOf(id), target.id);
    if (!phone) {
      await page.mouse.move(pt.x, pt.y);
      await page.waitForSelector('.tip:not([hidden])');
      check(`${vp} hover names the Pin's element`, (await page.textContent('.tip')) === 'Puddleton', await page.textContent('.tip'));
    }
    await press(pt.x, pt.y);
    await page.waitForSelector('.card h2');
    check(`${vp} a press selects the Pin`, JSON.stringify(await mapper(() => window.__mapper.selection)) === JSON.stringify([target.id]));
    check(`${vp} the card: name, type, mark`, (await page.textContent('.card h2')).includes('Puddleton') && (await page.textContent('.card .type')) === 'Location' && (await page.locator('.card .ow-waymark__mark').count()) === 1);
    check(`${vp} a press writes no address`, (await mapper(() => history.length)) === histBefore + 1 && !(await where()).includes('at='));
    await snap('card');
    await page.click('.card .close');

    // The lines button.
    await page.click('button:text-is("Links")');
    check(`${vp} the lines button shows the links, and says it is pressed`, (await mapper(() => window.__mapper.linesShown)) === true && (await page.getAttribute('button.lines-toggle', 'aria-pressed')) === 'true' && (await page.textContent('button.lines-toggle')) === 'Links');
    await page.waitForTimeout(200);
    await snap('links-on');

    // The List view: a row per element the Map places.
    await page.click('button:has-text("List")');
    const listRows = await page.locator('.maplist .row').count();
    check(`${vp} the List view has a row per element`, listRows === sc.counts.elements, `${listRows} rows, ${sc.counts.elements} elements`);
    await page.locator('.maplist .row').first().click();
    check(`${vp} a List row selects its element`, (await mapper(() => window.__mapper.selection.length)) >= 1 && (await page.locator('.card h2').count()) >= 1);
    await snap('list');
    await page.click('button:has-text("List")');
    await page.click('.card .close');

    // A drag is the person's gesture: its end writes at by replace, never a new entry.
    const box = await page.locator('canvas.surface').boundingBox();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height * 0.7;
    if (!phone) {
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx + 60, cy + 30, { steps: 6 });
      await page.mouse.up();
    } else {
      // Playwright has no touch drag (and Firefox's touch emulation sends a mouse drag no pointer
      // events), so one finger is played as touch PointerEvents on the canvas.
      await mapper(([x, y]) => {
        const c = document.querySelector('canvas.surface');
        const ev = (type, dx, dy, buttons) => c.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 11, pointerType: 'touch', isPrimary: true, clientX: x + dx, clientY: y + dy, buttons }));
        ev('pointerdown', 0, 0, 1);
        for (let i = 1; i <= 6; i++) ev('pointermove', i * 10, i * 5, 1);
        ev('pointerup', 60, 30, 0);
      }, [cx, cy]);
    }
    check(`${vp} a drag writes at by replace`, (await where()).includes('at=') && (await mapper(() => history.length)) === histBefore + 1, await where());
    if (phone) {
      // Two fingers belong to the camera: a pinch apart zooms in, and its end writes at.
      const s0 = (await mapper(() => window.__mapper.camera)).s;
      await mapper(([x, y]) => {
        const c = document.querySelector('canvas.surface');
        const ev = (type, id, primary, px, buttons) => c.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: id, pointerType: 'touch', isPrimary: primary, clientX: px, clientY: y, buttons }));
        ev('pointerdown', 21, true, x - 20, 1);
        ev('pointerdown', 22, false, x + 20, 1);
        for (let i = 1; i <= 5; i++) {
          ev('pointermove', 21, true, x - 20 - i * 12, 1);
          ev('pointermove', 22, false, x + 20 + i * 12, 1);
        }
        ev('pointerup', 21, true, x - 80, 0);
        ev('pointerup', 22, false, x + 80, 0);
      }, [cx, cy]);
      const cam = await mapper(() => window.__mapper.camera);
      const at = new URLSearchParams(await where()).get('at');
      check(`${vp} a pinch zooms and its end writes at`, cam.s > s0 * 2.5 && Number(at.split(',')[2]) === Math.round(390 / cam.s), `${s0} -> ${cam.s}, at ${at}`);
    }

    // contextrestored draws again from the list (a synthetic event: no engine lets a test lose a 2D context).
    await mapper(() => document.querySelector('canvas.surface').dispatchEvent(new Event('contextrestored')));
    check(`${vp} contextrestored draws again`, (await mapper(() => window.__mapper.restored)) === 1);

    // Back: to the list, the entry the press pushed is left.
    await page.click('button.back');
    await page.waitForSelector('.map-row');
    check(`${vp} Back returns to the list`, !(await where()).includes('map='));
  });

  // 5. A layout map: its lines behind the button, its depth said, its ground drawn.
  await section('5', async () => {
    await page.click('.map-row:has(.row-name:text-is("Moppetopia: layout"))');
    await complete();
    const lay = await mapper(() => window.__mapper.scene);
    check(`${vp} the layout map holds its lines, off until asked for`, (await mapper(() => window.__mapper.linesShown)) === false && lay.counts.lines === 415 && lay.counts.pins === 170, JSON.stringify(lay.counts));
    await page.waitForFunction(() => window.__mapper.view3d?.state === 'on', null, { timeout: 30_000 });
    const status = await page.textContent('.status');
    check(`${vp} the layout opens in 3D and names its ground in one line`, status.includes('In 3D:') && status.includes('Drawn over the map Moppetopia Space Map.') && !/margin|settings|placed at|own pins/.test(status), status.slice(0, 400));
    await page.click('.bar button[aria-controls="panel"]');
    const about5 = (await page.locator('.maplist .about').count()) ? await page.locator('.maplist .about').innerText() : '';
    await page.click('.bar button[aria-controls="panel"]');
    check(`${vp} where the ground is placed, and its height, are said under the List, headed About this layout`, about5.includes('About this layout') && about5.includes('The map Moppetopia Space Map is placed at 0, 0, at height 750 in 3D.'), about5.slice(0, 300));
    const fits5 = await page.evaluate(() => { const b = document.querySelector('.top .status'); return b ? { sh: b.scrollHeight, ch: b.clientHeight } : null; });
    check(`${vp} every line over the layout is read whole, none cut at the box's edge`, !!fits5 && fits5.sh <= fits5.ch + 1, JSON.stringify(fits5));
    await page.click('button.lines-toggle');
    check(`${vp} one button shows a layout's lines`, (await page.locator('button:text-is("Links")').count()) === 1 && (await mapper(() => window.__mapper.linesShown)) === true);
    await page.waitForTimeout(300);
    await snap('layout');
    if (phone) {
      const many = await mapper(() => window.__mapper.pins().slice(0, 1));
      const lp = await mapper((id) => window.__mapper.screenOf(id), many[0].id);
      await page.touchscreen.tap(lp.x, lp.y);
      await page.waitForSelector('.card:not([hidden])');
      await snap('layout-press');
    }
  });

  // 3d. A layout map with a depth in 3D: WebGL draws it with its ground; a press on a projected
  // Pin selects it and a turn selects nothing; Flat and 3D keep the selection and write view=flat or
  // drop it; a reload stays flat; one context at a time; the chunk blocked, or WebGL refused, draws
  // flat with its line and a way back.
  await section('3d', async () => {
    const open = `${site.url}/?world=${M}&map=${M_LAYOUT}`;
    const v3 = () => mapper(() => window.__mapper.view3d);
    const on = () => page.waitForFunction(() => window.__mapper.view3d?.state === 'on', null, { timeout: 30_000 }).catch(async () => {
      throw new Error(`3D never came on at ${await where()}: ${JSON.stringify(await v3())}; ${(await page.textContent('.status').catch(() => '')).slice(0, 200)}`);
    });
    await page.goto(open);
    await complete();
    await on();
    await page.waitForFunction(() => window.__mapper.view3d?.picture, null, { timeout: 30_000 });
    await page.waitForTimeout(400);
    let v = await v3();
    check(`${vp} 3D: one WebGL canvas, the ground's picture on its plane`, v.canvases === 1 && v.made === 1 && v.picture === true, JSON.stringify(v));
    check(`${vp} 3D: a saved layout's Pins keep their stems to the ground`, v.stems > 0, JSON.stringify(v));
    const shotBuf = await page.locator('canvas.surface-3d').screenshot();
    const px = colourStats(decodePng(shotBuf));
    check(`${vp} 3D: the canvas holds a drawing (colours, ground)`, px.colours > 60 && px.unlike > 0.15, JSON.stringify(px));
    await snap('3d');
    // A Pin standing clear of the bar, the zoom buttons and the card's side, and of every other Pin
    // (a press in a crowd selects whichever is drawn on top).
    const vw = page.viewportSize();
    const pins = await mapper(() => window.__mapper.pins());
    const seen = [];
    for (const p of pins) seen.push(await mapper((id) => window.__mapper.screenOf(id), p.id));
    const alone = (pt) => seen.every((q) => !q || q === pt || Math.hypot(q.x - pt.x, q.y - pt.y) >= 20);
    let target = null;
    for (const [i, p] of pins.entries()) {
      const pt = seen[i];
      if (pt && alone(pt) && pt.x > 40 && pt.x < vw.width * (phone ? 0.85 : 0.55) && pt.y > vw.height * 0.35 && pt.y < vw.height * (phone ? 0.8 : 0.85)) {
        const near = await mapper(([x, y]) => document.elementFromPoint(x, y)?.className ?? '', [pt.x, pt.y]);
        if (String(near).includes('surface-3d')) {
          target = { ...p, ...pt };
          break;
        }
      }
    }
    check(`${vp} 3D: a Pin stands clear to press`, !!target);
    if (!target) return;
    await press(target.x, target.y);
    await page.waitForSelector('.card:not([hidden])');
    let sel = await mapper(() => window.__mapper.selection);
    check(`${vp} 3D: a press on a projected Pin selects it`, sel.length >= 1 && (phone ? sel.includes(target.id) : sel[0] === target.id), JSON.stringify(sel));
    const before = (await v3()).cam;
    // A turn: one finger or the left button dragged across the map, from a point the map holds (on a
    // phone the sheet covers the lower part).
    let [x0, y0] = [vw.width * 0.3, vw.height * 0.7];
    for (const fy of [0.7, 0.6, 0.5, 0.45, 0.4, 0.35]) {
      const cls = String(await mapper(([x, y]) => document.elementFromPoint(x, y)?.className ?? '', [vw.width * 0.3, vw.height * fy]));
      if (cls.includes('surface-3d')) {
        y0 = vw.height * fy;
        break;
      }
    }
    if (phone && which === 'chromium') {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
      for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + i * 12, y: y0 - i * 4 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else if (!phone) {
      await page.mouse.move(x0, y0);
      await page.mouse.down();
      for (let i = 1; i <= 8; i++) await page.mouse.move(x0 + i * 12, y0 - i * 4);
      await page.mouse.up();
    }
    if (!phone || which === 'chromium') {
      await page.waitForTimeout(300);
      const after = (await v3()).cam;
      sel = await mapper(() => window.__mapper.selection);
      check(`${vp} 3D: a drag turns the view and selects nothing new`, JSON.stringify(after) !== JSON.stringify(before) && sel.includes(target.id), `${before} -> ${after}; ${sel}`);
      check(`${vp} 3D: the camera is never written`, !(await where()).includes('at='), await where());
    }
    if (!phone) {
      // The hover's cursor shows on the canvas drawn; Escape on the card hands focus back to it. The turn
      // moved the Pin: it is found again (the links, which used to lie under the old spot, are off).
      const turned = await mapper((id) => window.__mapper.screenOf(id), target.id);
      await page.mouse.move(turned.x, turned.y);
      await page.waitForTimeout(150);
      check(`${vp} 3D: a hovered Pin shows the pointer cursor`, (await page.evaluate(() => document.querySelector('canvas.surface-3d').style.cursor)) === 'pointer');
      await page.focus('.card .close');
      await page.keyboard.press('Escape');
      check(`${vp} 3D: Escape on the card hands the keyboard back to the 3D map`, String(await page.evaluate(() => document.activeElement?.className ?? '')).includes('surface-3d'), await page.evaluate(() => document.activeElement?.tagName));
      await press(turned.x, turned.y);
      await page.waitForSelector('.card:not([hidden])');
    }
    const kept = await mapper(() => window.__mapper.selection);
    // Flat keeps the selection and the card, writes view=flat, and lets the context go.
    await page.click('button.view-toggle');
    v = await v3();
    check(`${vp} Flat: drawn flat, the 3D canvas gone`, v.state === 'off' && v.canvases === 0, JSON.stringify(v));
    check(`${vp} Flat: view=flat by replace, no at`, (await where()).includes('view=flat') && !(await where()).includes('at='), await where());
    check(`${vp} Flat: the selection and the card carried`, JSON.stringify(await mapper(() => window.__mapper.selection)) === JSON.stringify(kept) && (await page.isVisible('.card')));
    await snap('3d-flat');
    // 3D again: the same selection, a second surface, still one canvas.
    await page.click('button.view-toggle');
    await on();
    v = await v3();
    check(`${vp} 3D again: one canvas, the selection carried, view dropped`, v.canvases === 1 && v.made === 2 && JSON.stringify(await mapper(() => window.__mapper.selection)) === JSON.stringify(kept) && !(await where()).includes('view='), JSON.stringify(v));
    // A reload with view=flat stays flat.
    await page.click('button.view-toggle');
    await page.reload();
    await complete();
    await page.waitForTimeout(300);
    v = await v3();
    check(`${vp} a reload with view=flat stays flat`, v.state === 'off' && v.canvases === 0 && (await page.textContent('button.view-toggle')) === '3D', JSON.stringify(v));
    // A flat camera in the address (a link from the flat build) is dropped when 3D draws.
    await page.goto(`${open}&at=1200,800,600`);
    await on();
    check(`${vp} 3D drops a flat camera's at from the address`, !(await where()).includes('at='), await where());
    // Leaving the map (in 3D since the address above) lets its context go.
    check(`${vp} 3D is on before leaving`, (await v3()).canvases === 1);
    await page.click('button.back');
    await page.waitForTimeout(200);
    check(`${vp} leaving a 3D map leaves no 3D canvas`, (await page.locator('canvas.surface-3d').count()) === 0);

    // The 3D code cannot be fetched: flat, said; Try again reloads the page, and 3D draws once the code
    // can be fetched. The control: an import again inside the same page stays failed (the browser
    // keeps a failed module), which is why Try again reloads.
    const blocked = await ctx.newPage();
    let block = true;
    let chunkUrl = null;
    await blocked.route('**/assets/three3d-*.js', (r) => {
      chunkUrl = r.request().url();
      return block ? r.abort('failed') : r.continue();
    });
    await blocked.goto(open);
    await blocked.waitForFunction(() => window.__mapper.view3d?.state === 'failed', null, { timeout: 30_000 });
    const line = await blocked.textContent('.line3d');
    check(`${vp} chunk blocked: drawn flat, said, Try again reloads`, line.includes('The 3D view did not load; drawn flat. Try again reloads the page.') && (await blocked.locator('canvas.surface-3d').count()) === 0, line);
    await blocked.waitForFunction(() => window.__mapper.scene?.complete, null, { timeout: 60_000 });
    const flatPx = colourStats(decodePng(await blocked.locator('canvas.surface-flat').screenshot()));
    check(`${vp} chunk blocked: the flat map is drawn`, flatPx.colours > 30, JSON.stringify(flatPx));
    await blocked.screenshot({ path: `.scratch/shots/played-${which}-${vp}-${String(++shot).padStart(2, '0')}-3d-blocked.png` });
    block = false;
    const again = await blocked.evaluate((u) => import(u).then(() => 'loaded', () => 'failed'), chunkUrl);
    check(`${vp} chunk blocked, the control: an import again in the same page stays failed`, again === 'failed', again);
    await Promise.all([blocked.waitForEvent('load'), blocked.click('.line3d button')]);
    const back = await blocked.waitForFunction(() => window.__mapper.view3d?.state === 'on', null, { timeout: 60_000 }).then(() => true, () => false);
    check(`${vp} chunk blocked: Try again reloads and 3D draws`, back && !(await blocked.evaluate(() => location.search)).includes('view='), JSON.stringify(await blocked.evaluate(() => window.__mapper.view3d)));
    await blocked.close();

    // WebGL refused (webgl2 and webgl only; the flat canvas still draws): flat with its line.
    const refused = await ctx.newPage();
    await refused.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
        return /^(webgl2|webgl|experimental-webgl)$/i.test(String(kind)) ? null : real.call(this, kind, ...rest);
      };
    });
    await refused.goto(open);
    await refused.waitForFunction(() => window.__mapper.view3d?.state === 'failed', null, { timeout: 30_000 });
    await refused.waitForFunction(() => window.__mapper.scene?.complete, null, { timeout: 60_000 });
    const rl = await refused.textContent('.line3d');
    const rPx = colourStats(decodePng(await refused.locator('canvas.surface-flat').screenshot()));
    check(`${vp} WebGL refused: drawn flat with its line, the flat canvas drawn`, rl.includes('This browser could not start the 3D view; drawn flat.') && (await refused.locator('canvas.surface-3d').count()) === 0 && rPx.colours > 30, `${rl} ${JSON.stringify(rPx)}`);
    await refused.close();
  });

  // 3d-more. The ground never hides, and it is the right way up; a buried Pin answers; the element
  // view's chip into a layout opens it in 3D, marked and centred; on a phone the sheet never covers
  // the selected Pin.
  await section('3d-more', async () => {
    const open = `${site.url}/?world=${M}&map=${M_LAYOUT}`;
    await page.goto(open);
    await complete();
    await page.waitForFunction(() => window.__mapper.view3d?.state === 'on' && window.__mapper.view3d?.picture, null, { timeout: 30_000 });
    await page.waitForTimeout(300);
    const vw = page.viewportSize();
    const clear = async (pt) => pt && pt.x > 30 && pt.x < vw.width * (phone ? 0.9 : 0.6) && pt.y > vw.height * 0.3 && pt.y < vw.height * (phone ? 0.8 : 0.9) && String(await mapper(([x, y]) => document.elementFromPoint(x, y)?.className ?? '', [pt.x, pt.y])).includes('surface-3d');
    // A Pin buried under the ground (z below 750), pressed from above.
    const pins = await mapper(() => window.__mapper.pins());
    const seen = [];
    for (const p of pins) seen.push(await mapper((id) => window.__mapper.screenOf(id), p.id));
    const alone = (pt) => seen.every((q) => !q || q === pt || Math.hypot(q.x - pt.x, q.y - pt.y) >= 20);
    const shot3d = decodePng(await page.screenshot());
    const dpr = shot3d.w / vw.width;
    const at = (png, x, y) => {
      const i = (Math.round(y * dpr) * png.w + Math.round(x * dpr)) * 4;
      return [png.data[i], png.data[i + 1], png.data[i + 2]];
    };
    // A dot's pixels in a 5 by 5 block at its centre: a line or another Pin's label standing nearer the
    // camera may cross the dot (that is 3D), so the read counts the block's pixels in the Pin's colour.
    const hex = (c) => [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16));
    const colourOf = (q) => {
      const want = GROUP_COLORS[q.style.slice(4)]?.light;
      let n = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const got = at(shot3d, q.x + dx, q.y + dy);
        if (want && got.reduce((a, v, k) => a + Math.abs(v - hex(want)[k]), 0) < 60) n++;
      }
      return { want, n };
    };
    // The first clear buried Pin whose dot shows its colour (a ground drawn over the buried hides every
    // one, so the check still reds), else the first clear one.
    let buried = null;
    let first = null;
    for (const [i, p] of pins.entries()) {
      if (p.z >= 750) continue;
      const pt = seen[i];
      if (pt && alone(pt) && (await clear(pt))) {
        const q = { ...p, ...pt };
        first ??= q;
        if (colourOf(q).n >= 5) {
          buried = q;
          break;
        }
      }
    }
    buried ??= first;
    check(`${vp} 3D: a buried Pin stands clear to press`, !!buried, `${pins.filter((q) => q.z < 750).length} buried`);
    if (buried) {
      const { want, n: inColour } = colourOf(buried);
      check(`${vp} 3D: a buried Pin is drawn over the ground in its own colour`, inColour >= 5, `${inColour} of 25 pixels in ${want}`);
      if (inColour < 5) await page.screenshot({ path: `.scratch/shots/played-${which}-${vp}-buried-crop.png`, clip: { x: buried.x - 30, y: buried.y - 30, width: 60, height: 60 } });
      await press(buried.x, buried.y);
      await page.waitForSelector('.card:not([hidden])');
      const sel = await mapper(() => window.__mapper.selection);
      check(`${vp} 3D: a buried Pin answers a press`, sel.includes(buried.id), JSON.stringify(sel));
      if (phone) {
        await page.waitForTimeout(250);
        const pt = await mapper((id) => window.__mapper.screenOf(id), buried.id);
        const sheet = await page.locator('.panel').boundingBox();
        check(`${vp} 3D: the sheet never covers the selected Pin`, pt && sheet && pt.y < sheet.y - 10, `${JSON.stringify(pt)} sheet ${JSON.stringify(sheet)}`);
      }
      await page.keyboard.press('Escape').catch(() => {});
      await page.click('.card .close').catch(() => {});
    }
    // The right way up: the same nine ground points read from straight above in 3D and in the flat
    // view agree in colour.
    // (Optional-called, so a control build from before the hook still reaches the checks below.)
    const pic = (await mapper(() => window.__mapper.pictures?.() ?? []))[0];
    if (!phone && pic) {
      await page.focus('canvas.surface-3d');
      for (let i = 0; i < 14; i++) await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(300);
      const [px, py, pw, ph] = pic.rect;
      // A grid over the whole picture, each point read as the mean of a small block (two copies of
      // different sizes still agree). The 3D read is compared with the flat read at the same points
      // and at the points mirrored top to bottom: the right way up agrees with the first far more
      // than with the second (Pins and lines add the same noise to both). Dark space alone cannot
      // tell (the first instrument, nine points near the edges, passed a ground drawn upside down).
      const pts = [];
      for (let i = 0; i < 12; i++) for (let j = 0; j < 8; j++) pts.push([px + pw * (0.04 + (0.92 * i) / 11), py + ph * (0.06 + (0.88 * j) / 7)]);
      const mirrored = pts.map(([x, y]) => [x, py + ph - (y - py)]);
      const read = async (z, at = pts) => {
        const png = decodePng(await page.screenshot());
        const dpr = png.w / vw.width;
        const out = [];
        for (const [x, y] of at) {
          const s = await mapper(([a, b, c]) => window.__mapper.pointOf(a, b, c), [x, y, z]);
          const sum = [0, 0, 0];
          let n = 0;
          for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
            const i = ((Math.round(s.y * dpr) + dy) * png.w + Math.round(s.x * dpr) + dx) * 4;
            for (let k = 0; k < 3; k++) sum[k] += png.data[i + k];
            n++;
          }
          out.push(sum.map((v) => Math.round(v / n)));
        }
        return out;
      };
      const in3d = await read(750);
      await snap('3d-top');
      await page.click('button.view-toggle');
      await page.waitForTimeout(400);
      const flat = await read(0);
      const flatMirror = await read(0, mirrored);
      await snap('3d-top-flat');
      const dist = (a, b) => a.reduce((s, v, j) => s + Math.abs(v - b[j]), 0);
      const same = in3d.reduce((s, c, k) => s + dist(c, flat[k]), 0) / pts.length;
      const mirror = in3d.reduce((s, c, k) => s + dist(c, flatMirror[k]), 0) / pts.length;
      check(`${vp} 3D: the ground is the right way up (closer to flat than to flat mirrored)`, same < mirror * 0.75, `mean distance ${same.toFixed(1)} to flat, ${mirror.toFixed(1)} to flat mirrored`);
      await page.click('button.view-toggle');
    }
    // The element view's chip into the layout: 3D, the element marked and centred (a peek on a phone).
    // Its reads answer slowly, so the 3D view is on before the list completes and every later list
    // reaches a camera already placed (with instant answers a fit that undoes the centring never runs).
    await page.goto(`${site.url}/?world=${M}&type=location&element=${M_ELEMENT}`);
    await complete();
    slowMs = 700;
    await page.click('.element-head .chip:has-text("Moppetopia: layout")').catch(async () => {
      await page.click('.maps-fold');
      await page.click('.element-head .chip:has-text("Moppetopia: layout")');
    });
    await page.waitForFunction(() => window.__mapper.view3d?.state === 'on', null, { timeout: 30_000 });
    const onBeforeComplete = !(await mapper(() => window.__mapper.scene?.complete));
    await complete();
    slowMs = 0;
    check(`${vp} the 3D view was on before the list completed (the centring meets later lists)`, onBeforeComplete);
    await page.waitForFunction(() => window.__mapper.view3d?.state === 'on', null, { timeout: 30_000 });
    // A rest long enough for whatever follows the last read (a resize, a late list) to have moved it.
    await page.waitForTimeout(1000);
    const marked = await mapper(() => window.__mapper.marked);
    const mpt = marked.length ? await mapper((id) => window.__mapper.screenOf(id), marked[0]) : null;
    const panel = await page.locator('.panel').boundingBox().catch(() => null);
    const bottom = phone && panel ? panel.y : vw.height;
    const right = !phone && panel ? panel.x : vw.width;
    check(`${vp} the element view's chip opens the layout in 3D, marked, in the free part of the map`, marked.length > 0 && mpt && mpt.x > 0 && mpt.x < right && mpt.y > 0 && mpt.y < bottom, `${JSON.stringify(mpt)} right ${right} bottom ${bottom}`);
    // Centred, and still centred once the whole list has landed (a later fit must not undo it): at the
    // view's centre, or where keeping it clear of the card moved it (the free part's centre).
    const box = await page.locator('canvas.surface-3d').boundingBox();
    const top = (await page.locator('.top').boundingBox()).y + (await page.locator('.top').boundingBox()).height;
    const centres = [[box.x + box.width / 2, box.y + box.height / 2], [right / 2, (top + bottom) / 2]];
    const off = mpt ? Math.min(...centres.map(([cx, cy]) => Math.hypot(mpt.x - cx, mpt.y - cy))) : Infinity;
    check(`${vp} the element view in 3D keeps its Pin centred after the list completes`, off < 30, `${off.toFixed(0)} px off`);
    if (phone) check(`${vp} the element view in 3D opens as a peek on a phone`, (await mapper(() => window.__mapper.peek)) === true);
    await snap('3d-element');
  });

  // 3d-stand-in. A layout with a depth and no written size, opened from the element view: its frame is
  // a stand-in (the element's own Pin) until the map's read brings the far Pin. The centring waits for
  // the final frame, so the camera stands back far enough for the whole layout, never at the stand-in's.
  await section('3d-stand-in', async () => {
    await page.goto(`${site.url}/?world=${F}&type=location&element=${F_NEAR}`);
    await complete();
    // Slow answers, so 3D is on while the frame is still the stand-in (instant ones end it first).
    slowMs = 1500;
    await page.click('.element-head .chip:has-text("Deep, no size")').catch(async () => {
      await page.click('.maps-fold');
      await page.click('.element-head .chip:has-text("Deep, no size")');
    });
    await page.waitForFunction(() => window.__mapper.view3d?.state === 'on', null, { timeout: 30_000 });
    const standIn = await mapper(() => window.__mapper.scene?.frame.from !== 'written' && !window.__mapper.scene?.complete && window.__mapper.scene?.counts.pins === 1);
    await complete();
    slowMs = 0;
    check(`${vp} 3D was on while the frame was the stand-in (one Pin, the list not complete)`, standIn);
    await page.waitForTimeout(1000);
    const v = await mapper(() => window.__mapper.view3d);
    const d = v.cam ? Math.hypot(v.cam[0] - 100, v.cam[1] - 100, v.cam[2] - 50) : 0;
    const marked = await mapper(() => window.__mapper.marked);
    // The whole layout's fit stands about 7,800 units off; the stand-in's (one Pin and the depth) about 1,200.
    check(`${vp} 3D on a stand-in frame: the element's Pin marked, the camera fitted to the final frame`, marked.length === 1 && d > 4000, `${Math.round(d)} units from the Pin; ${JSON.stringify(v)}`);
    await snap('3d-stand-in');
  });

  // 6. The element view by address: its first Map not written, the element selected and marked.
  await section('6', async () => {
    await page.goto(`${site.url}/?world=${M}&type=location&element=${M_ELEMENT}`);
    await complete();
    const head = await page.textContent('.element-head');
    check(`${vp} the element view names the element and its maps`, head.includes('Puddleton') && head.includes('on 2 maps') && (await page.locator('.element-head .chip').count()) === 2, head);
    check(`${vp} the element view's first Map is not written`, !(await where()).includes('map=') && (await mapper(() => history.state?.map)) === M_MAP);
    const sel = await mapper(() => window.__mapper.selection);
    check(`${vp} the element view selects the element's items`, sel.length === 1 && (await page.textContent('.card h2')).includes('Puddleton'), JSON.stringify(sel));
    await snap('element');
    if (phone) {
      // On a phone the maps fold behind one button.
      check(`${vp} the element view folds its maps on a phone`, !(await page.locator('.element-head .chips').isVisible()) && (await page.locator('.element-head .maps-fold').isVisible()));
      await page.click('.element-head .maps-fold');
    }
    await page.click(`.element-head .chip:has-text("Moppetopia: layout")`);
    await complete();
    check(`${vp} another of its Maps is a press away`, (await where()).includes(`map=${M_LAYOUT}`));
    await page.goBack();
    await complete();
    check(`${vp} Back returns to the element's first Map`, !(await where()).includes('map=') && isMMapName(await page.textContent('.map-name')));
    // A camera gesture on the element view's first Map names that Map with its at, so a reload opens
    // the same Map whatever the tab held.
    {
      const eb = await page.locator('canvas.surface').boundingBox();
      const ex = eb.x + eb.width / 2;
      const ey = eb.y + eb.height * 0.3;
      if (!phone) {
        await page.mouse.move(ex, ey);
        await page.mouse.down();
        await page.mouse.move(ex + 40, ey + 20, { steps: 5 });
        await page.mouse.up();
      } else {
        await mapper(([x, y]) => {
          const c = document.querySelector('canvas.surface');
          const ev = (type, dx, dy, buttons) => c.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 12, pointerType: 'touch', isPrimary: true, clientX: x + dx, clientY: y + dy, buttons }));
          ev('pointerdown', 0, 0, 1);
          for (let i = 1; i <= 5; i++) ev('pointermove', i * 8, i * 4, 1);
          ev('pointerup', 40, 20, 0);
        }, [ex, ey]);
      }
      const ea = await where();
      const cam1 = await mapper(() => window.__mapper.camera);
      await page.reload();
      await complete();
      const cam2 = await mapper(() => window.__mapper.camera);
      check(`${vp} a gesture on the element view writes its Map with its at, and a reload keeps both`, ea.includes(`map=${M_MAP}`) && ea.includes('at=') && isMMapName(await page.textContent('.map-name')) && Math.abs(cam1.cx - cam2.cx) < 2 && Math.abs(cam1.cy - cam2.cy) < 2, `${ea} ${JSON.stringify([cam1, cam2])}`);
    }
    // Without a type, the long way, said.
    await page.goto(`${site.url}/?world=${M}&element=${M_ELEMENT}`);
    await complete();
    check(`${vp} an address without a type takes the long way and says so`, (await page.textContent('.element-head')).includes('found the long way, through its pins.'));
    await page.goto(`${site.url}/?world=${M}&type=location&element=${GONE}`);
    await page.waitForSelector('.status-page .error');
    check(`${vp} an element not there is said`, (await page.textContent('.status-page')).includes('No element with this id that this reader can see in this world.'));
  });

  // 7. A failed read with Try again, then a 429 waited out: on a Map opened by address with a camera.
  await section('7', async () => {
    faults.push({ match: `/marker/?limit=1000&map=${M_SPACE}`, abort: true });
    faults.push({ match: `/zone/?ids=`, answer: json(429, { error: { code: 'rate_limited', message: 'Too many requests.' } }, { 'RateLimit-Reset': '2' }) });
    await page.goto(`${site.url}/?world=${M}&map=${M_SPACE}&at=${AT}`);
    await page.waitForSelector('.status .failure .retry');
    check(`${vp} a failed read is said in place`, (await page.textContent('.status .failure')).includes('The points read did not reach OnlyWorlds'));
    const cam = await mapper(() => window.__mapper.camera);
    const vpw = opts.viewport;
    check(`${vp} at from the address wins over the fit`, Math.abs(cam.cx - 1200) < 1 && Math.abs(Math.min(vpw.width, vpw.height) / cam.s - 600) < 1, JSON.stringify(cam));
    await snap('failed-read');
    await page.click('.status .failure .retry');
    await page.waitForSelector('.status .wait');
    check(`${vp} a 429 waits and says so`, (await page.textContent('.status .wait')).includes('OnlyWorlds lets a visitor read 60 times a minute; reading again in'));
    await snap('waiting');
    await complete();
    check(`${vp} Try again completes the map`, (await mapper(() => window.__mapper.scene.counts.zones)) > 0 && (await page.locator('.status .failure').count()) === 0);
  });

  // A read held on a 429 while the List is open: until every read has landed no row says it cannot be
  // seen and the count line says it is partial; once the read goes on, the rows and the counts mend.
  await section('readwait', async () => {
    faults.push({ match: `/marker/?limit=1000&map=${M_LAYOUT}`, answer: json(429, { error: { code: 'rate_limited', message: 'Too many requests.' } }, { 'RateLimit-Reset': '4' }) });
    await page.goto(`${site.url}/?world=${M}&map=${M_LAYOUT}&view=flat`);
    await page.waitForSelector('.status .wait');
    await page.click('.tools button:text-is("List")');
    await page.waitForSelector('.list-rows .row-name');
    const read = () => page.evaluate(() => {
      const names = [...document.querySelectorAll('.list-rows .row-name')].map((e) => e.textContent);
      return { waiting: !!document.querySelector('.status .wait'), complete: window.__mapper.scene?.complete ?? null, counts: document.querySelector('.top .counts')?.textContent ?? null, rows: names.length, notYet: names.filter((n) => n === 'Not read yet').length, unseen: names.filter((n) => n === 'An element this reader cannot see').length };
    });
    const during = await read();
    check(`${vp} while a read waits on a 429, every unread row says "Not read yet", none "cannot see"`, during.waiting && during.complete === false && during.rows > 0 && during.notYet === during.rows && during.unseen === 0, JSON.stringify(during));
    check(`${vp} while a read waits on a 429, the count line says it is partial, never 0 regions or 0 link lines`, during.waiting && /^\d[\d,]* pins? (so far )?· regions, lines and links still being read$/.test(during.counts ?? '') && !/\b0 (regions|link lines)\b/.test(during.counts ?? ''), String(during.counts));
    await snap('read-wait');
    await complete();
    await page.waitForTimeout(300);
    const after = await read();
    const counts = await mapper(() => window.__mapper.scene.counts);
    check(`${vp} once the read goes on after the wait, the rows mend: named, none "Not read yet"`, !after.waiting && after.complete && after.rows === during.rows && after.notYet === 0 && after.unseen === 0, JSON.stringify(after));
    check(`${vp} once the read goes on after the wait, the count line counts everything`, after.counts === `${counts.pins} pins · ${[[counts.regions, 'region'], [counts.zones - counts.regions, 'line']].filter(([n]) => n > 0).map(([n, w]) => `${n} ${w}${n === 1 ? '' : 's'}`).join(' · ')} · ${counts.elements} elements · ${counts.lines} link lines` && counts.zones > 0 && counts.lines > 0, String(after.counts));
  });

  // A read of the elements held on a 429, Moppetopia's saved layout in 3D, as a stranger meets it:
  // every line of the status box whole (a phone on its side included), the progress line saying what
  // still waits, the rows not read yet after the read ones (by type, then position), and the List
  // naming the layout as its head does; a pictured map's List keeps "map".
  await section('waitbox', async () => {
    const sizes = phone ? [[844, 390], [390, 844]] : [[1440, 900], [844, 390]];
    for (const [w, h] of sizes) {
      const tag = `${w}x${h}${phone ? ' touch' : ''}`;
      await page.setViewportSize({ width: w, height: h });
      faults.push({ match: '/api/v2/narrative/?ids=', answer: json(429, { error: { code: 'rate_limited', message: 'Too many requests.' } }, { 'RateLimit-Reset': '9' }) });
      await page.goto(`${site.url}/?world=${M}&map=${M_LAYOUT}`);
      await page.waitForSelector('.status .wait');
      // Past four seconds a running step adds "This read is taking a while.": the box at its fullest.
      await page.waitForFunction(() => !!document.querySelector('.status .progress') && [...document.querySelectorAll('.status p')].some((p) => p.textContent === 'This read is taking a while.'), null, { timeout: 8000 }).catch(() => {});
      const box = await page.evaluate(() => {
        const b = document.querySelector('.status');
        const r = b.getBoundingClientRect();
        const lines = [...b.querySelectorAll('p')].map((p) => { const q = p.getBoundingClientRect(); return { text: p.textContent.slice(0, 40), top: Math.round(q.top - r.top), bottom: Math.round(q.bottom - r.top), whole: q.top >= r.top - 0.5 && q.bottom <= r.bottom + 0.5 }; });
        return { waiting: !!b.querySelector('.wait'), sh: b.scrollHeight, ch: b.clientHeight, h: Math.round(r.height), lines };
      });
      check(`${vp} ${tag}: while a read waits every line of the status box is whole, nothing to scroll (${box.lines.length} lines)`, box.waiting && box.lines.length >= 4 && box.sh <= box.ch + 1 && box.lines.every((l) => l.whole), JSON.stringify(box).slice(0, 700));
      const progress = await page.evaluate(() => [...document.querySelectorAll('.status .progress')].map((p) => p.textContent));
      check(`${vp} ${tag}: while a retry waits the progress line says what still waits, never a done count`, progress.includes('Reading elements: 4 of 4 asked, waiting to read again.') && !progress.some((t) => /read \d+ of \d+/.test(t)), JSON.stringify(progress));
      await snap(`waitbox-${w}`);
      if (tag === '1440x900') {
        await page.click('.tools button:text-is("List")');
        await page.waitForSelector('.list-rows .row-name');
        const list = await page.evaluate(() => ({
          heads: [...document.querySelectorAll('.maplist h2')].map((e) => e.textContent),
          rows: [...document.querySelectorAll('.list-rows .row')].map((b) => ({ name: b.querySelector('.row-name').textContent, meta: b.querySelector('.row-meta')?.textContent ?? '' })),
        }));
        const unread = list.rows.filter((r) => r.name === 'Not read yet');
        const firstUnread = list.rows.findIndex((r) => r.name === 'Not read yet');
        const named = list.rows.slice(0, firstUnread < 0 ? list.rows.length : firstUnread);
        const key = (r) => { const m = r.meta.match(/^(.*) · (-?[\d.]+), (-?[\d.]+)$/); return m ? [m[1], Number(m[2]), Number(m[3])] : [r.meta, Infinity, Infinity]; };
        const inOrder = unread.every((r, i) => { if (!i) return true; const [ta, xa, ya] = key(unread[i - 1]); const [tb, xb, yb] = key(r); const c = ta.localeCompare(tb, undefined, { sensitivity: 'base', numeric: true }); return c < 0 || (c === 0 && (xa < xb || (xa === xb && ya <= yb))); });
        const namedSorted = named.every((r, i) => !i || named[i - 1].name.localeCompare(r.name, undefined, { sensitivity: 'base', numeric: true }) <= 0);
        check(`${vp} ${tag}: rows not read yet follow the read ones (${named.length} read, ${unread.length} not yet), by type then position, never as one block among the names`, unread.length > 0 && named.length > 0 && list.rows.slice(firstUnread).every((r) => r.name === 'Not read yet') && inOrder && namedSorted, JSON.stringify({ firstUnread, around: list.rows.slice(Math.max(0, firstUnread - 2), firstUnread + 4) }));
        check(`${vp} ${tag}: a saved layout's List says "About this layout" and "On this layout (N)", as its head says a layout`, list.heads[0] === 'About this layout' && list.heads[1] === `On this layout (${list.rows.length})`, JSON.stringify(list.heads));
      }
      await complete();
    }
    await page.setViewportSize(opts.viewport);
    // A pictured map keeps "map" in its List.
    await page.goto(`${site.url}/?world=${M}&map=${M_MAP}`);
    await complete();
    await page.click('.tools button:text-is("List")');
    await page.waitForSelector('.list-rows .row-name');
    const heads = await page.evaluate(() => [...document.querySelectorAll('.maplist h2')].map((e) => e.textContent));
    check(`${vp} a pictured map's List keeps "On this map (N)"`, heads.some((t) => /^On this map \(\d+\)$/.test(t)) && !heads.some((t) => /layout/.test(t)), JSON.stringify(heads));
  });

  // A pressed Pin's name in the 3D view never runs under the card (nor any name under it, or under
  // the zoom column): on a phone turned on its side, upright, and a desk window as narrow, pressed
  // at Pins across the view, the card closed between presses.
  await section('nameclear', async () => {
    const sizes = phone ? [[844, 390], [390, 844]] : [[844, 390]];
    for (const [w, h] of sizes) {
      const tag = `${w}x${h}${phone ? ' touch' : ''}`;
      await page.setViewportSize({ width: w, height: h });
      await page.goto(`${site.url}/?world=${M}&map=${M_LAYOUT}`);
      await complete();
      await page.waitForFunction(() => window.__mapper.view3d?.state === 'on', null, { timeout: 20_000 });
      await page.waitForTimeout(600);
      const under = () => page.evaluate(() => {
        const boxes = [document.querySelector('.panel'), document.querySelector('.zoom')].filter((e) => e && !e.hidden).map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
        const cut = (r) => boxes.some((b) => r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top);
        const spans = [...document.querySelectorAll('.labels3d .label3d')];
        const lit = spans.filter((s) => s.classList.contains('on')).map((s) => { const r = s.getBoundingClientRect(); return { text: s.textContent, left: Math.round(r.left), right: Math.round(r.right), cut: cut(r), out: r.left < 0 || r.right > innerWidth }; });
        return { names: spans.length, under: spans.filter((s) => cut(s.getBoundingClientRect())).map((s) => s.textContent), lit, card: !document.querySelector('.card')?.hidden };
      });
      const seen = [];
      for (const q of [0.45, 0.55, 0.65, 0.75, 0.85]) {
        const pts = await page.evaluate(() => {
          const top = document.querySelector('.mapview .top')?.getBoundingClientRect().bottom ?? 0;
          return window.__mapper.pins().map((p) => ({ id: p.id, at: window.__mapper.screenOf(p.id) })).filter((p) => p.at && p.at.x > 30 && p.at.x < innerWidth - 30 && p.at.y > top + 30 && p.at.y < innerHeight - 30).sort((a, b) => a.at.x - b.at.x);
        });
        if (!pts.length) break;
        const p = pts[Math.min(pts.length - 1, Math.floor(q * pts.length))];
        await press(p.at.x, p.at.y);
        await page.waitForTimeout(900);
        const u = await under();
        if (u.card) seen.push({ at: Math.round(p.at.x), ...u });
        if (await page.locator('.card .close').count()) await page.click('.card .close');
        await page.waitForTimeout(500);
      }
      const bad = seen.filter((s) => s.under.length || s.lit.some((l) => l.cut || l.out));
      check(`${vp} ${tag}: in 3D no name runs under the card or the zoom column after a press, the pressed Pin's own name drawn whole beside it (${seen.length} presses, ${seen.filter((s) => s.lit.length).length} with the pressed name drawn)`, seen.length >= 3 && seen.filter((s) => s.lit.length).length >= 3 && bad.length === 0, JSON.stringify(bad.length ? bad : seen).slice(0, 600));
      await snap(`nameclear-${w}`);
    }
    await page.setViewportSize(opts.viewport);
  });

  // 8. A stranger's text stays text; a picture on http is not drawn.
  await section('8', async () => {
    await page.goto(`${site.url}/?world=${H}`);
    await page.waitForSelector('.map-row');
    const empty = await page.evaluate(() => ({ maps: document.querySelector('.maps-part .empty')?.textContent ?? null, layouts: document.querySelector('.layouts-part .empty')?.textContent ?? null }));
    check(`${vp} a part with nothing in it says so in its own words, of what this reader can see`, empty.maps === null && empty.layouts === 'No layouts you can see.', JSON.stringify(empty));
    await page.click('.map-row');
    await complete();
    // A person's pace: a press at the same place within half a second is the second half of a double click.
    await page.waitForTimeout(550);
    const hp = await mapper(() => window.__mapper.pins());
    const hpt = await mapper((id) => window.__mapper.screenOf(id), hp[0].id);
    await press(hpt.x, hpt.y);
    await page.waitForSelector('.card h2');
    const pwned = await mapper(() => window.__pwned ?? null);
    check(`${vp} a stranger's markup is shown as text`, pwned === null && (await page.textContent('.card h2')).includes('<b onmouseover') && (await page.locator('main img, .card b, main script').count()) === 0);
    check(`${vp} a picture on http is refused and said`, (await page.textContent('.status')).includes('not on a secure (https) address'));
    await snap('stranger-text');
  });

  // 9. Sikelia: a world too large for per-map counts, its largest map, its layout, an element.
  await section('9', async () => {
    await page.goto(`${site.url}/?world=${S}`);
    await page.waitForSelector('.map-row');
    // notes6: the Layouts part stands above the Maps part; a long part folds after twelve; All N maps opens the rest in place.
    const folded = await page.evaluate(() => ({ maps: document.querySelectorAll('.maps-part .map-row').length, layouts: document.querySelectorAll('.layouts-part .map-row').length, more: document.querySelector('.maps-part .part-more button')?.textContent ?? null, layoutsTop: Math.round(document.querySelector('.layouts-part')?.getBoundingClientRect().top ?? -1), mapsTop: Math.round(document.querySelector('.maps-part')?.getBoundingClientRect().top ?? -1) }));
    check(`${vp} notes6: Sikelia's Layouts stand above its Maps, in the first window, and its Maps fold after twelve, with All ${S_MAPS} maps`, folded.maps === 12 && folded.layouts === 1 && folded.more === `All ${S_MAPS} maps` && folded.layoutsTop > 0 && folded.layoutsTop < folded.mapsTop && folded.layoutsTop < (phone ? 844 : 900), JSON.stringify(folded));
    await snap('sikelia-world-top');
    await page.click('.maps-part .part-more button');
    const opened = await page.evaluate(() => ({ rows: document.querySelectorAll('.map-row').length, more: document.querySelectorAll('.part-more').length, focus: document.activeElement?.closest('li') === document.querySelectorAll('.maps-part .rows > li')[12] }));
    check(`${vp} All ${S_MAPS} maps opens the rest in place, the focus on the thirteenth`, opened.rows === S_MAPS + 1 && opened.more === 0 && opened.focus, JSON.stringify(opened));
    // A part whose rows are all one kind says it once, in its own line, and its rows drop it; a part of one row keeps its row's words.
    const kinds9 = await page.evaluate(() => ({
      maps: document.querySelector('.maps-part .part-words')?.textContent ?? null,
      layouts: document.querySelector('.layouts-part .part-words')?.textContent ?? null,
      mapMetas: [...new Set([...document.querySelectorAll('.maps-part .map-row .row-meta')].map((m) => m.textContent))],
      layoutMetas: [...document.querySelectorAll('.layouts-part .map-row .row-meta')].map((m) => m.textContent),
    }));
    check(`${vp} Sikelia's parts say what their rows are in one line with no hedge ("Each map is drawn on a picture.", "Each is laid out in 3D from the world’s links.") and no row repeats it`, kinds9.maps === 'Each map is drawn on a picture.' && kinds9.mapMetas.every((m) => !m.includes('a picture')) && kinds9.layouts === 'Each is laid out in 3D from the world’s links.' && kinds9.layoutMetas.every((m) => !m.includes('a layout')), JSON.stringify(kinds9));
    check(`${vp} Sikelia's list leaves the pin counts out and says so in a person's words`, (await page.locator('.map-row').count()) === S_MAPS + 1 && (await page.textContent('main')).includes('Pin counts are left out for a world this large.'));
    const long9 = await page.evaluate(() => document.querySelector('.links3d-offer .long3d')?.textContent ?? null);
    check(`${vp} Sikelia's press says before it is pressed that drawing its ${S_SEEN.toLocaleString('en-US')} elements takes a while`, long9 === `This world has ${S_SEEN.toLocaleString('en-US')} elements you can see: drawing them can take a while.`, String(long9));
    // notes6: the Maps in the world's own order, read from the recording here on its own: the maps in
    // no other first, each map's children under it one step in, siblings by hierarchy (absent last),
    // then name. Sikelia's island map stands on top.
    const shown9 = await page.evaluate(() => [...document.querySelectorAll('.maps-part .rows > li')].filter((li) => li.querySelector('.map-row')).map((li) => ({ id: li.querySelector('.map-row').dataset.map, depth: Number(li.dataset.depth ?? 0), left: Math.round(li.getBoundingClientRect().left) })));
    const want9 = (() => {
      const rows = JSON.parse(fx.api[keyOf(`https://www.onlyworlds.com/api/v2/map/?limit=1000&world=${S}`)].body).data.filter((m) => !(m.x_layout && typeof m.x_layout === 'object' && m.x_layout.method));
      const ids = new Set(rows.map((m) => m.id));
      const kids = (p) => rows.filter((m) => (ids.has(m.parent_map) ? m.parent_map : null) === p).sort((a, b) => ((a.hierarchy ?? Infinity) - (b.hierarchy ?? Infinity)) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
      const out = [];
      const walk = (p, d) => { for (const m of kids(p)) { out.push({ id: m.id, depth: d }); walk(m.id, d + 1); } };
      walk(null, 0);
      return out;
    })();
    const steps = [...new Set(shown9.map((r) => `${r.depth}:${r.left}`))].sort();
    check(`${vp} notes6: Sikelia's ${S_MAPS} maps in the world's own order (parent_map, then hierarchy, then name), the island map Sikelia on top`, shown9.length === S_MAPS && shown9[0]?.id === S_BIG && JSON.stringify(shown9.map((r) => [r.id, r.depth])) === JSON.stringify(want9.map((r) => [r.id, r.depth])), JSON.stringify({ n: shown9.length, first: shown9.slice(0, 3), diff: shown9.findIndex((r, i) => r.id !== want9[i]?.id || r.depth !== want9[i]?.depth) }));
    const lefts = new Map(shown9.map((r) => [r.depth, r.left]));
    check(`${vp} notes6: each level stands one step further in (depths ${[...lefts.keys()].join(', ')})`, lefts.size >= 3 && [...lefts.keys()].sort().every((d, i, a) => i === 0 || lefts.get(d) > lefts.get(a[i - 1])) && steps.length === lefts.size, JSON.stringify(steps));
    const top9 = page.locator(`.maps-part .map-row[data-map="${S_BIG}"]`);
    await top9.scrollIntoViewIfNeeded();
    await top9.click();
    await complete();
    await page.waitForFunction(() => !document.querySelector('.status')?.textContent.includes('is being'), null, { timeout: 60_000 });
    const big = await mapper(() => window.__mapper.scene);
    check(`${vp} Sikelia's map Sikelia`, big.counts.pins === 225 && big.counts.zones === 344 && big.counts.lines === 406, JSON.stringify(big.counts));
    // notes6: Zones coloured by what they are. Sikelia's Zones say "line" or "polygon" as their
    // supertype and the kind as their subtype: River and Sea lane are water, Route and Path road.
    const zones9 = await mapper(() => window.__mapper.zones());
    const zoneRows9 = new Map(Object.entries(fx.api).filter(([k]) => k.startsWith('/api/v2/zone/') && k.includes(S)).flatMap(([, v]) => JSON.parse(v.body).data ?? []).map((z) => [z.id, z]));
    const toneWant = (z) => { const st = (z?.subtype ?? '').toLowerCase(); return /\b(river|sea)\b/.test(st) ? 'water' : /\b(route|path)\b/.test(st) ? 'road' : null; };
    const toneBad = zones9.filter((z) => z.tone !== toneWant(zoneRows9.get(z.element)) || z.said !== ([['line', 'polygon', 'point', 'area'].includes((zoneRows9.get(z.element)?.supertype ?? '').trim().toLowerCase()) ? '' : zoneRows9.get(z.element)?.supertype, zoneRows9.get(z.element)?.subtype].filter((x) => x && x.trim()).join(' · ') || null));
    const tally9 = zones9.reduce((a, z) => ((a[z.tone ?? 'none'] = (a[z.tone ?? 'none'] ?? 0) + 1), a), {});
    check(`${vp} notes6: each of Sikelia's 344 Zones takes its tone from its words (water ${tally9.water}, road ${tally9.road}, today's colour ${tally9.none})`, zones9.length === 344 && toneBad.length === 0 && tally9.water === 128 && tally9.road === 201, JSON.stringify({ tally9, bad: toneBad.slice(0, 2) }));
    // A river pressed: its card names it a river, and it is drawn in the water's blue.
    // A river pressed, on a page of its own opened near it (a finger at the whole island's fit
    // reaches too much): its card names it, and it is drawn in the water's blue.
    let river = null;
    let riverCard = null;
    const rp = await page.context().newPage();
    for (const z of zones9.filter((x) => x.tone === 'water' && zoneRows9.get(x.element)?.subtype === 'River').slice(0, 12)) {
      const [[ax, ay], [bx, by]] = z.points;
      const [mx, my] = [Math.round((ax + bx) / 2), Math.round((ay + by) / 2)];
      await rp.goto(`${site.url}/?world=${S}&map=${S_BIG}&at=${mx},${my},500`);
      await rp.waitForFunction(() => window.__mapper?.scene?.complete === true, null, { timeout: 60_000 }).catch(() => {});
      await rp.waitForTimeout(400);
      const pt = await rp.evaluate(([x, y]) => window.__mapper.pointOf(x, y, 0), [mx, my]);
      if (!pt) continue;
      if (phone) await rp.touchscreen.tap(pt.x, pt.y);
      else await rp.mouse.click(pt.x, pt.y);
      await rp.waitForTimeout(300);
      let sel = await rp.evaluate(() => window.__mapper.selection);
      if (sel.length > 1 && sel.includes(z.id)) {
        // The card lists what is under a wide press, in the selection's order: the river is chosen there.
        const row = rp.locator('.card .many + ul.rows > li > button').nth(sel.indexOf(z.id));
        if (await row.count()) {
          await row.click();
          await rp.waitForTimeout(250);
          sel = await rp.evaluate(() => window.__mapper.selection);
        }
      }
      if (sel.length === 1 && sel[0] === z.id) {
        river = z;
        break;
      }
    }
    if (river) {
      if (phone && (await rp.locator('.card .details').count())) await rp.click('.card .details');
      await rp.waitForTimeout(300);
      riverCard = await rp.evaluate(() => ({ type: document.querySelector('.card .block .type')?.textContent ?? null, said: document.querySelector('.card .block .kind-said')?.textContent ?? null }));
      await rp.screenshot({ path: `.scratch/shots/played-${which}-${vp}-${String(++shot).padStart(2, '0')}-sikelia-river.png` });
    }
    await rp.close();
    check(`${vp} notes6: a river pressed: its card says a line and its points, then "River" (the shape word left out)`, !!river && /^Line · \d+ points$/.test(riverCard?.type ?? '') && riverCard?.said === 'River', JSON.stringify({ river: river?.id ?? null, riverCard }));
    // notes6: the way back is the house's back control: an arrow and the name of where it goes (the
    // world's page, All maps), said to a screen reader as "Back to All maps".
    const back9 = await page.evaluate(() => { const b = document.querySelector('.mapview button.back'); return b ? { seen: b.innerText.replace(/\s+/g, ' ').trim(), name: b.querySelector('.back-name')?.textContent ?? null, arrowHidden: b.querySelector('.back-arrow')?.getAttribute('aria-hidden') ?? null, said: b.textContent.replace('←', '').replace(/\s+/g, ' ').trim(), h: Math.round(b.getBoundingClientRect().height) } : null; });
    check(`${vp} notes6: the map's way back says "← All maps" (heard as "Back to All maps"), ${phone ? 44 : 36} px tall or more`, !!back9 && back9.name === 'All maps' && back9.arrowHidden === 'true' && back9.said === 'Back to All maps' && back9.h >= (phone ? 44 : 36), JSON.stringify(back9));
    await page.click('button.back');
    await page.waitForSelector('.map-row');
    await page.waitForTimeout(400);
    const crumb9 = await page.evaluate(() => { const a = document.querySelector('.world-page .crumb a'); return a ? { name: a.querySelector('.back-name')?.textContent ?? null, said: a.textContent.replace('←', '').replace(/\s+/g, ' ').trim(), cls: a.className, h: Math.round(a.getBoundingClientRect().height) } : null; });
    check(`${vp} notes6: the world page's way home says "← All worlds" in the same control, ${phone ? 44 : 36} px tall or more`, !!crumb9 && crumb9.name === 'All worlds' && crumb9.said === 'Back to All worlds' && crumb9.cls.includes('back-to') && crumb9.h >= (phone ? 44 : 36), JSON.stringify(crumb9));
    // The place a Back puts a row again, read on the island map's row of the unfolded list. Since
    // notes6 it stands first (the world's own order), so this no longer reads a row far down: the
    // maps under it are not in the recording, and every request here is played.
    const farRow = page.locator(`.maps-part .map-row[data-map="${S_BIG}"]`);
    await farRow.scrollIntoViewIfNeeded();
    const leftAt = await farRow.evaluate((b) => ({ id: b.dataset.map, index: [...document.querySelectorAll('.maps-part .map-row')].indexOf(b), top: Math.round(b.getBoundingClientRect().top), y: Math.round(scrollY) }));
    await farRow.click();
    await page.waitForSelector('.mapview button.back');
    await page.waitForTimeout(500);
    await snap('sikelia-far');
    await page.click('button.back');
    await page.waitForSelector('.map-row');
    await page.waitForTimeout(400);
    const backAt = await page.evaluate((id) => { const b = [...document.querySelectorAll('.maps-part .map-row')].find((x) => x.dataset.map === id); return { rows: document.querySelectorAll('.maps-part .map-row').length, more: document.querySelectorAll('.maps-part .part-more').length, top: b ? Math.round(b.getBoundingClientRect().top) : null, y: Math.round(scrollY), focus: !!b && document.activeElement === b }; }, leftAt.id);
    await page.goForward();
    await page.waitForSelector('.mapview button.back');
    await page.waitForTimeout(500);
    await page.goBack();
    await page.waitForSelector('.map-row');
    await page.waitForTimeout(500);
    const againAt = await page.evaluate((id) => { const b = [...document.querySelectorAll('.maps-part .map-row')].find((x) => x.dataset.map === id); return { rows: document.querySelectorAll('.maps-part .map-row').length, top: b ? Math.round(b.getBoundingClientRect().top) : null, focus: !!b && document.activeElement === b }; }, leftAt.id);
    check(`${vp} Back, Forward, Back again: the list unfolded, the row where it stood and focused`, againAt.rows === S_MAPS && againAt.top !== null && Math.abs(againAt.top - leftAt.top) <= 4 && againAt.focus, JSON.stringify({ leftAt, againAt }));
    check(`${vp} Back from a map pressed on the unfolded list (row ${leftAt.index + 1}) returns to the list unfolded, the row where it stood and focused`, backAt.rows === S_MAPS && backAt.more === 0 && backAt.top !== null && Math.abs(backAt.top - leftAt.top) <= 4 && backAt.focus, JSON.stringify({ leftAt, backAt }));
    // The place is used once. Put back, then the page scrolled to its top and reloaded: the browser's
    // place, never the kept row. Put back again, then left by the way home and Back: the page as it
    // first stands (the part folded), no focus on a row out of sight.
    const placeNow = () => page.evaluate((id) => { const b = [...document.querySelectorAll('.maps-part .map-row')].find((x) => x.dataset.map === id); return { rows: document.querySelectorAll('.maps-part .map-row').length, y: Math.round(scrollY), focus: !!b && document.activeElement === b, top: b ? Math.round(b.getBoundingClientRect().top) : null }; }, leftAt.id);
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(200);
    await page.reload();
    await page.waitForSelector('.map-row');
    await page.waitForTimeout(700);
    const reloaded = await placeNow();
    check(`${vp} a reload of the world page is placed by the browser, never by a kept row`, reloaded.y < 50 && !reloaded.focus, JSON.stringify(reloaded));
    if (await page.locator('.maps-part .part-more button').count()) await page.click('.maps-part .part-more button');
    await farRow.scrollIntoViewIfNeeded();
    await farRow.click();
    await page.waitForSelector('.mapview button.back');
    await page.click('button.back');
    await page.waitForSelector('.map-row');
    await page.waitForTimeout(500);
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(200);
    await page.click('.crumb a');
    await page.waitForSelector('.demos .world-card');
    await page.goBack();
    await page.waitForSelector('.map-row');
    await page.waitForTimeout(700);
    const stale = await placeNow();
    check(`${vp} left by the way home and back, the kept place is not put back again: the part folded, no focus on a row out of sight`, stale.rows === 12 && !stale.focus, JSON.stringify(stale));
    await page.click('.map-row:has(.row-name:text-is("Sikelia: layout"))');
    await complete();
    await page.waitForFunction(() => !document.querySelector('.status')?.textContent.includes('is being'), null, { timeout: 60_000 });
    const sl = await mapper(() => window.__mapper.scene);
    check(`${vp} Sikelia's layout`, sl.counts.pins === 349 && sl.counts.lines === 1051 && sl.counts.zones === 344, JSON.stringify(sl.counts));
    await page.waitForTimeout(500);
    await snap('sikelia-layout');
    await page.goto(`${site.url}/?world=${S}&type=location&element=${S_ELEMENT}`);
    await complete();
    check(`${vp} Sikelia's element view: Heloros on its five maps`, (await page.locator('.element-head .chip').count()) === 5);
    await page.waitForTimeout(800);
    await snap('sikelia-element');
    // The element view is the page most strangers land on: the map and the marked element are in
    // sight, between the top block and the card, at both phone sizes.
    const inSight = async (tag) => {
      await page.waitForFunction(() => !document.querySelector('.status')?.textContent.includes('is being'), null, { timeout: 60_000 }).catch(() => {});
      await page.waitForTimeout(500);
      const seen = await mapper(() => {
        const marked = window.__mapper.marked;
        const hits = marked.map((id) => {
          const p = window.__mapper.screenOf(id);
          const hit = p && document.elementFromPoint(p.x, p.y);
          return hit?.tagName === 'CANVAS' ? 'visible' : `covered by ${hit?.className || hit?.tagName || 'nothing (off screen)'}`;
        });
        const top = document.querySelector('.top').getBoundingClientRect().bottom;
        const panel = document.querySelector('.panel');
        const sheet = panel.hidden ? innerHeight : panel.getBoundingClientRect().top;
        return { hits, top: Math.round(top), sheet: Math.round(sheet), free: Math.round(sheet - top), vh: innerHeight, peek: window.__mapper.peek };
      });
      check(`${vp} ${tag}: the element view's marked Pin is in sight`, seen.hits.length > 0 && seen.hits.every((v) => v === 'visible'), JSON.stringify(seen));
      if (phone) check(`${vp} ${tag}: the element view leaves the map at least a third of the screen`, seen.free >= seen.vh / 3, JSON.stringify(seen));
      return seen;
    };
    if (phone) {
      await inSight('390x844');
      // Details opens the sheet, and the Pin is kept clear of it. By the keyboard: the focus follows
      // into the sheet, and Close gives it back to Details, never to the page.
      await page.focus('.card .details');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(300);
      const into = await mapper(() => ({ inCard: !!document.activeElement?.closest('.card'), tag: document.activeElement?.tagName }));
      check(`${vp} Details moves the focus into the sheet`, into.inCard, JSON.stringify(into));
      const opened = await mapper(() => window.__mapper.marked.map((id) => { const p = window.__mapper.screenOf(id); const hit = p && document.elementFromPoint(p.x, p.y); return hit?.tagName === 'CANVAS'; }));
      check(`${vp} Details opens the sheet and keeps the marked Pin clear of it`, (await page.locator('.card .block').count()) >= 1 && opened.every(Boolean), JSON.stringify(opened));
      await snap('sikelia-element-details');
      await page.focus('.card .close');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200);
      const back = await mapper(() => ({ details: document.activeElement?.classList.contains('details'), peek: window.__mapper.peek, tag: document.activeElement?.tagName }));
      check(`${vp} Close on the whole card folds it back and gives the focus to Details`, back.details && back.peek, JSON.stringify(back));
      await page.focus('.card .close');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(200);
      const gone = await mapper(() => ({ canvas: document.activeElement?.classList.contains('surface'), tag: document.activeElement?.tagName, sel: window.__mapper.selection.length }));
      check(`${vp} Close on the peek ends the selection and gives the focus to the map`, gone.canvas && gone.sel === 0, JSON.stringify(gone));
      await page.setViewportSize({ width: 360, height: 640 });
      await page.goto(`${site.url}/?world=${S}&type=location&element=${S_ELEMENT}`);
      await complete();
      await inSight('360x640');
      await snap('sikelia-element-360');
      await page.setViewportSize(opts.viewport);
    } else await inSight('desk');
  });

  // 13 (walked here, before the measure). The widths between a phone and a desk, and a turn: an
  // open card never covers the bar's controls, and the held Pin stays in sight when the window
  // changes under it.
  await section('13', async () => {
    const controls = () => mapper(() => {
      const out = { covered: [], outside: [] };
      for (const el of document.querySelectorAll('.top button, .top a, .card button')) {
        if (!el.checkVisibility?.()) continue;
        const scroller = el.closest('.panel, .status, .extra');
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        // A row partly past the edge of its own scrolling box is reached by scrolling it: judged only whole.
        if (scroller) { const sr = scroller.getBoundingClientRect(); if (r.top < sr.top || r.bottom > sr.bottom) continue; }
        if (r.left < -1 || r.right > innerWidth + 1 || r.top < -1 || r.bottom > innerHeight + 1) { out.outside.push(el.textContent.trim().slice(0, 24)); continue; }
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 10));
        if (hit && hit !== el && !el.contains(hit) && !hit.contains(el)) out.covered.push(`${el.textContent.trim().slice(0, 24)} under ${hit.className || hit.tagName}`);
      }
      return out;
    });
    const sight = () => mapper(() => window.__mapper.selection.filter((i) => i.startsWith('pin:')).map((id) => { const p = window.__mapper.screenOf(id); const hit = p && document.elementFromPoint(p.x, p.y); return hit?.tagName === 'CANVAS' ? 'visible' : `covered by ${hit?.className || hit?.tagName || 'nothing'}`; }));
    const ok = (c, v) => c.covered.length === 0 && c.outside.length === 0 && v.length > 0 && v.every((x) => x === 'visible');
    const sizes = phone ? [[844, 390]] : [[844, 390], [900, 700]];
    for (const [w, h] of sizes) {
      const tag = `${w}x${h}${phone ? ' touch' : ''}`;
      await page.setViewportSize({ width: w, height: h });
      await page.goto(`${site.url}/?world=${S}&type=location&element=${S_ELEMENT}`);
      await complete();
      await page.waitForTimeout(600);
      let c = await controls();
      let v = await sight();
      check(`${vp} ${tag}: the element view's card covers no control, and its Pin is in sight`, ok(c, v), JSON.stringify({ c, v }));
      await snap(`width-${w}-element`);
      await page.goto(`${site.url}/?world=${S}&map=${S_BIG}`);
      await complete();
      await page.waitForTimeout(400);
      const ps = await mapper(() => window.__mapper.pins());
      const pp = await mapper((id) => window.__mapper.screenOf(id), ps[Math.floor(ps.length / 2)].id);
      await press(pp.x, pp.y);
      await page.waitForSelector('.card:not([hidden])');
      await page.waitForTimeout(400);
      c = await controls();
      v = await sight();
      check(`${vp} ${tag}: a pressed Pin's card covers no control, and the Pin is in sight`, ok(c, v), JSON.stringify({ c, v }));
      const fitsCard = await page.evaluate(() => { const p = document.querySelector('.panel').getBoundingClientRect(); return { top: Math.round(p.top), bottom: Math.round(p.bottom), vh: innerHeight }; });
      check(`${vp} ${tag}: a pressed Pin's card fits the window, scrolling inside`, fitsCard.top >= 0 && fitsCard.bottom <= fitsCard.vh, JSON.stringify(fitsCard));
      await snap(`width-${w}-card`);
    }
    // A turn (a phone) or a narrowed window (a desk), with the element view open and untouched.
    const [from, to] = phone ? [[390, 844], [844, 390]] : [[1440, 900], [390, 844]];
    await page.setViewportSize({ width: from[0], height: from[1] });
    await page.goto(`${site.url}/?world=${S}&type=location&element=${S_ELEMENT}`);
    await complete();
    await page.waitForTimeout(600);
    await page.setViewportSize({ width: to[0], height: to[1] });
    await page.waitForTimeout(600);
    const turned = await sight();
    const peek = await mapper(() => window.__mapper.peek);
    const wantPeek = to[0] <= 640 || phone;
    check(`${vp} ${from.join('x')} turned to ${to.join('x')}: the held Pin stays in sight${wantPeek ? ', the card a peek' : ''}`, turned.length > 0 && turned.every((x) => x === 'visible') && (!wantPeek || peek), JSON.stringify({ turned, peek }));
    await snap('turned');
    await page.setViewportSize(opts.viewport);
  });

  // 10. The measure readout on Sikelia's largest map: a scripted pan and zoom over the picture.
  await section('10', async () => {
    if (!phone) {
      await page.goto(`${site.url}/?world=${S}&map=${S_BIG}&measure=1`);
      await complete();
      await page.waitForFunction(() => document.querySelector('.readout')?.dataset.firstDraw !== 'none', null, { timeout: 60_000 });
      await page.waitForFunction(() => !document.querySelector('.status')?.textContent.includes('is being'), null, { timeout: 60_000 });
      // The first draw comes first: the source is decoded into the copy that fits the screen (Sikelia
      // fitted at a 1440 by 900 desk is about 1,050 px wide), then once more into the largest; the
      // other copies are made from those, never a third decode.
      const decodes = await mapper(() => window.__decodes);
      const sources = decodes.filter((d) => d.from === 'source');
      check(`${vp} the picture's first copy is the one that fits the screen, and the source is decoded at most twice`, sources.length >= 1 && sources.length <= 2 && sources[0].w <= 2048 && decodes[0].from === 'source', JSON.stringify(decodes));
      const derives0 = await mapper(() => window.__mapper.derives);
      const b2 = await page.locator('canvas.surface').boundingBox();
      const mx = b2.x + b2.width / 2;
      const my = b2.y + b2.height / 2;
      await page.mouse.move(mx, my);
      for (let r = 0; r < 3; r++) {
        await page.mouse.down();
        for (let i = 0; i < 30; i++) await page.mouse.move(mx + Math.sin(i / 5) * 200, my + Math.cos(i / 5) * 120);
        await page.mouse.up();
        for (let i = 0; i < 10; i++) {
          await page.mouse.wheel(0, r % 2 ? 120 : -120);
          await page.waitForTimeout(16);
        }
      }
      await page.waitForTimeout(400);
      measures[vp] = await mapper(() => ({ ...document.querySelector('.readout').dataset, text: document.querySelector('.readout').textContent }));
      check(`${vp} no derive on a camera move`, (await mapper(() => window.__mapper.derives)) === derives0, `${derives0} -> ${await mapper(() => window.__mapper.derives)}`);
      await snap('measure');
      // A held arrow key writes at once, at its end, never on every repeat (WebKit refuses more than
      // 100 history writes in 10 s).
      await page.focus('canvas.surface');
      const w0 = await mapper(() => window.__mapper.writes.length);
      for (let i = 0; i < 160; i++) await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(700);
      const w1 = await mapper(() => window.__mapper.writes.length);
      const camK = await mapper(() => window.__mapper.camera);
      const atK = new URLSearchParams(await where()).get('at')?.split(',').map(Number) ?? [];
      check(`${vp} 160 arrow presses write at only at their end`, w1 - w0 <= 3 && Math.abs(atK[0] - camK.cx) <= 1 && Math.abs(atK[1] - camK.cy) <= 1, `${w1 - w0} writes, at ${atK}, camera ${JSON.stringify(camK)}`);
      // The window for the walks hands copies: changing one moves nothing.
      const moved = await mapper(() => {
        const c = window.__mapper.camera;
        c.cx += 5000;
        const f = window.__mapper.scene.frame;
        f.w = 1;
        return { cx: window.__mapper.camera.cx, mine: c.cx, w: window.__mapper.scene.frame.w, global: '__mapperScene' in window };
      });
      check(`${vp} the walk window hands copies and keeps no scene of its own`, moved.cx !== moved.mine && moved.w !== 1 && !moved.global, JSON.stringify(moved));
    }
  });

  // 11. A stranger's shapes: a Pin and a Marker far past the frame; a Map with no written size whose
  // picture comes at once while its Pins come later; a map name of 3,000 characters.
  await section('11', async () => {
    {
      const t0 = Date.now();
      await page.goto(`${site.url}/?world=${F}&map=${F_FAR}`);
      await page.waitForFunction(() => window.__mapper.scene?.complete || document.querySelector('.status .failure'), null, { timeout: 60_000 }).catch(() => {});
      const farMs = Date.now() - t0;
      const farSc = await mapper(() => window.__mapper.scene);
      const farSaid = await page.textContent('.status');
      check(`${vp} a Pin and a Marker at x 100000 on a 1000 map draw at once, nothing failed`, farSc?.complete && farMs < 8000 && farSc.counts.lines === 1 && farSc.counts.zones === 1 && !(await page.locator('.status .failure').count()), `${farMs} ms, ${JSON.stringify(farSc?.counts)}, "${farSaid}"`);
      const near = (await mapper(() => window.__mapper.pins())).find((p) => p.element === F_NEAR);
      const np = near && (await mapper((id) => window.__mapper.screenOf(id), near.id));
      if (np) {
        await press(np.x, np.y);
        await page.waitForSelector('.card h2', { timeout: 5000 }).catch(() => {});
      }
      check(`${vp} the near Pin answers a press on the far map`, !!np && (await page.locator('.card h2').count()) > 0 && (await page.textContent('.card h2')).includes('Near'));
      await snap('far');

      for (const pinDelay of [0, 150, 400]) {
        faults.push({ match: `/pin/?limit=1000&map=${F_NOSIZE}`, delayMs: pinDelay, answer: playedF(new URL(`https://www.onlyworlds.com/api/v2/pin/?map=${F_NOSIZE}&world=${F}`)) });
        await page.goto(`${site.url}/?world=${F}&map=${F_NOSIZE}`);
        await complete();
        await page.waitForFunction(() => window.__mapper.scene?.frame.from === 'picture', null, { timeout: 20_000 }).catch(() => {});
        await page.waitForTimeout(300);
        const ns = await mapper(() => ({ f: window.__mapper.scene.frame, c: window.__mapper.camera, vh: innerHeight }));
        check(`${vp} a Map with no written size fits its picture's frame, not its Pins' (Pins after ${pinDelay} ms)`, ns.f.from === 'picture' && Math.abs(ns.c.cx - ns.f.w / 2) < 2 && ns.c.s * ns.f.h <= ns.vh, JSON.stringify(ns));
      }
      await snap('no-size');

      await page.goto(`${site.url}/?world=${F}&map=${F_LONG}`);
      await complete();
      const top = await mapper(() => {
        const b = document.querySelector('button.back').getBoundingClientRect();
        const l = [...document.querySelectorAll('.tools button')].find((x) => x.textContent === 'List').getBoundingClientRect();
        const t = document.querySelector('.top').getBoundingClientRect();
        const st = document.querySelector('.status').getBoundingClientRect();
        return { back: [Math.round(b.top), Math.round(b.bottom)], list: [Math.round(l.top), Math.round(l.bottom)], top: Math.round(t.height), status: Math.round(st.top), vh: innerHeight, title: document.querySelector('.map-name').title.length };
      });
      check(`${vp} a very long map name keeps Back, List and the status on screen and the map in view`, top.back[0] >= 0 && top.back[1] < 80 && top.list[1] < 80 && top.status < top.vh / 2 && top.top <= top.vh * 0.6 && top.title === LONG_NAME.length, JSON.stringify(top));
      await snap('long-name');
    }
  });

  // 12. Leaving a map stops its reads: none of them is read for a map nobody is looking at, and the
  // next map in the same world is not read behind them.
  await section('12', async () => {
    if (!phone) {
      await page.goto(`${site.url}/?world=${S}`);
      await page.waitForSelector('.map-row');
      slowMs = 250;
      await page.click('.map-row:has(.row-name:text-is("Sikelia: layout"))');
      await page.waitForFunction(() => (window.__mapper.scene?.counts.pins ?? 0) > 0, null, { timeout: 30_000 });
      await page.click('button.back');
      await page.waitForSelector('.map-row');
      // On the list, for a second and a half: the layout's Markers, Zones and bodies are not read.
      const left = sent.length;
      await page.waitForTimeout(1500);
      const after = sent.slice(left);
      check(`${vp} leaving a map starts none of its reads`, after.length <= 1, `${after.length} reads after leaving: ${after.slice(0, 3).join(' | ')}`);
      slowMs = 0;
      // The next map in the same world opens whole (past the Maps part's fold: opened first).
      await page.click('.maps-part .part-more button');
      await page.click('.map-row:has(.row-name:text-is("Sikelia"))');
      await complete();
    }
  });

  // closewalk. An outside reader's close walk: the home's sort and divider, a world's heading,
  // the toolbar's pressed state, the card's link line, a phone's presses and the List's sheet, and a 3D
  // layout's subtitle under Flat and 3D.
  await section('closewalk', async () => {
    await page.goto(`${site.url}/`);
    await page.waitForSelector('.demos .world-card');
    const sortLabel = await page.textContent('.sort-label');
    // Forced colours drop fills and shadows: the chosen sort keeps a Highlight edge of its own.
    const forcedLook = async (on, off) => {
      if (which !== 'chromium') return null;
      await page.emulateMedia({ forcedColors: 'active' });
      const r = await mapper(([a, b]) => { const p = document.querySelector(a); const q = document.querySelector(b); if (!p || !q) return null; const cp = getComputedStyle(p); const cq = getComputedStyle(q); return { media: matchMedia('(forced-colors: active)').matches, on: cp.borderTopColor, off: cq.borderTopColor, shadow: cp.boxShadow }; }, [on, off]);
      await page.emulateMedia({ forcedColors: 'none' });
      return r;
    };
    const sortForced = await forcedLook('.seg button[aria-pressed="true"]', '.seg button[aria-pressed="false"]');
    if (which === 'chromium') check(`${vp} under forced colours the chosen sort keeps a Highlight edge, more than bold`, !!sortForced && sortForced.media && sortForced.on !== sortForced.off && sortForced.shadow !== 'none', JSON.stringify(sortForced));
    check(`${vp} signed out, the sort says what it sorts`, sortLabel === 'Sort the public worlds', sortLabel);
    if (!phone) {
      const span = await mapper(() => {
        const grid = document.querySelector('.demos ul.wgrid')?.getBoundingClientRect();
        const ways = document.querySelector('.home .ways');
        const r = ways?.getBoundingClientRect();
        return grid && r ? { grid: [Math.round(grid.left), Math.round(grid.right)], ways: [Math.round(r.left), Math.round(r.right)], border: getComputedStyle(ways).borderTopWidth } : null;
      });
      check(`${vp} the divider above the ways in spans the card grid's width`, !!span && span.border === '1px' && Math.abs(span.ways[0] - span.grid[0]) <= 1 && Math.abs(span.ways[1] - span.grid[1]) <= 1, JSON.stringify(span));
    }
    // A phone: every press on the home and a read-only map is 44 px tall (the zoom presses 44 wide too).
    const small = () => mapper(() => [...document.querySelectorAll('button, .ow-waymark__mark')]
      .filter((b) => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden')
      .map((b) => ({ t: (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 24), h: Math.round(b.getBoundingClientRect().height * 10) / 10, w: Math.round(b.getBoundingClientRect().width * 10) / 10, zoom: !!b.closest('.zoom') }))
      .filter((b) => b.h < 43.5 || (b.zoom && b.w < 43.5)));
    if (phone) {
      const home = await small();
      check(`${vp} every press on the home is 44 px tall on a phone`, home.length === 0, JSON.stringify(home.slice(0, 6)));
    }
    // A world's heading holds only its name; Open with stands beside it.
    await page.goto(`${site.url}/?world=${M}`);
    await page.waitForSelector('.map-row');
    const heading = await mapper(() => {
      const h1 = document.querySelector('h1.world-name');
      const mark = document.querySelector('.world-title .ow-waymark__mark');
      return { name: h1?.textContent ?? null, inside: !!h1?.querySelector('button, .ow-waymark'), beside: !!mark && !h1?.contains(mark) && h1?.parentElement === mark.closest('.world-title'), top: h1 && mark ? Math.round(Math.abs((h1.getBoundingClientRect().top + h1.getBoundingClientRect().bottom) / 2 - (mark.getBoundingClientRect().top + mark.getBoundingClientRect().bottom) / 2)) : null };
    });
    check(`${vp} the world's heading holds only its name, Open with beside it`, heading.name === 'Moppetopia' && !heading.inside && heading.beside, JSON.stringify(heading));
    if (phone) {
      const world = await small();
      check(`${vp} every press on a world's page is 44 px tall on a phone`, world.length === 0, JSON.stringify(world.slice(0, 6)));
    }
    // A read-only picture map (Sikelia's island, many rows and links): the toolbar's toggles, the phone's
    // presses, the List's sheet, the card's link line.
    await page.goto(`${site.url}/?world=${S}&map=${S_BIG}`);
    await complete();
    if (phone) {
      const map = await small();
      check(`${vp} every press on a read-only map is 44 px tall on a phone (Back, List, Links, +, -, Fit)`, map.length === 0, JSON.stringify(map.slice(0, 8)));
    }
    const look = (sel) => mapper((q) => { const b = document.querySelector(q); if (!b) return null; const c = getComputedStyle(b); return { pressed: b.getAttribute('aria-pressed'), bg: c.backgroundColor, edge: c.borderTopColor, shadow: c.boxShadow, track: getComputedStyle(b, '::before').backgroundColor, text: b.textContent }; }, sel);
    const listOff = await look('button.list-toggle');
    await page.click('button.list-toggle');
    const listOn = await look('button.list-toggle');
    check(`${vp} List says it is pressed, and looks it (its fill and a line under), its word the same`, listOff?.pressed === 'false' && listOn?.pressed === 'true' && listOn.bg !== listOff.bg && listOff.shadow === 'none' && listOn.shadow !== 'none' && listOn.text === 'List', JSON.stringify({ listOff, listOn }));
    const linesOff = await look('button.lines-toggle');
    await page.click('button.lines-toggle');
    const linesOn = await look('button.lines-toggle');
    const toolForced = await forcedLook('button.list-toggle[aria-pressed="true"]', '.zoom button');
    if (which === 'chromium') check(`${vp} under forced colours a pressed toggle keeps a Highlight edge, more than bold`, !!toolForced && toolForced.media && toolForced.on !== toolForced.off && toolForced.shadow !== 'none', JSON.stringify(toolForced));
    check(`${vp} Links says it is pressed, and looks it, its word the same`, linesOff?.pressed === 'false' && linesOn?.pressed === 'true' && !!linesOff.track && linesOn.track !== linesOff.track && linesOn.text === 'Links', JSON.stringify({ linesOff, linesOn }));
    await snap('closewalk-toolbar-pressed');
    // The List scrolled to its foot, then a row pressed: the Selected card starts at the sheet's top.
    await mapper(() => { const p = document.querySelector('.panel'); p.scrollTop = p.scrollHeight; });
    const before = await mapper(() => document.querySelector('.panel').scrollTop);
    const rows = page.locator('.maplist .list-rows .row');
    await rows.nth((await rows.count()) - 1).click();
    await page.waitForSelector('.card:not([hidden]) .card-bar .close');
    await page.waitForTimeout(150);
    const sheet = await mapper(() => { const p = document.querySelector('.panel'); const c = document.querySelector('.card .card-bar .close').getBoundingClientRect(); const pr = p.getBoundingClientRect(); return { top: p.scrollTop, closeIn: c.top >= pr.top - 1 && c.bottom <= pr.bottom + 1 && c.top >= 0 }; });
    check(`${vp} a row pressed in a scrolled List opens Selected at the sheet's top, Close in view`, before > 0 && sheet.top === 0 && sheet.closeIn, JSON.stringify({ before, ...sheet }));
    await snap('closewalk-selected-from-scrolled-list');
    // A press on the map that selects starts the sheet at its top too.
    await mapper(() => { const p = document.querySelector('.panel'); p.scrollTop = p.scrollHeight; });
    const scrolled = await mapper(() => document.querySelector('.panel').scrollTop);
    const spot = await mapper(() => {
      const ok = (x, y) => { const el = document.elementFromPoint(x, y); return el?.tagName === 'CANVAS'; };
      for (const p of window.__mapper.pins()) { const s = window.__mapper.screenOf(p.id); if (s && ok(s.x, s.y) && s.x > 20 && s.y > 20) return s; }
      return null;
    });
    if (spot) await press(spot.x, spot.y);
    await page.waitForTimeout(200);
    const pressTop = await mapper(() => ({ top: document.querySelector('.panel').scrollTop, sel: window.__mapper.selection.length }));
    check(`${vp} a press on the map that selects starts the sheet at its top`, scrolled > 0 && !!spot && pressTop.sel > 0 && pressTop.top === 0, JSON.stringify({ scrolled, spot, ...pressTop }));
    // The card's link line: the words Link to offers, from the end that holds the field.
    const said = await mapper(() => [...document.querySelectorAll('.card .block ul.rows li button')].map((b) => b.textContent));
    let lines = said;
    if (!lines.length) {
      // The last row named no link: the first element in the List that has one.
      const n = await rows.count();
      for (let i = 0; i < n && !lines.length; i++) {
        await page.locator('.maplist .list-rows .row').nth(i).click();
        await page.waitForTimeout(60);
        lines = await mapper(() => [...document.querySelectorAll('.card .block ul.rows li button')].map((b) => b.textContent));
      }
    }
    check(`${vp} the card says each link as "Holder: phrase Other", never "names B as its"`, lines.length > 0 && lines.every((t) => /^[^:]+: [a-z]/.test(t) && !/ names .* as its /.test(t)), JSON.stringify(lines.slice(0, 4)));
    // A row of several links: each its own line (a line break), never joined by semicolons.
    const readRows = () => mapper(() => [...document.querySelectorAll('.card .block ul.rows li button')].map((b) => ({ lines: [...b.querySelectorAll('.link-line')].map((l) => l.textContent), brs: b.querySelectorAll('br').length, semi: b.textContent.includes(';') })));
    let rowLines = await readRows();
    // An element whose row holds more than one link: the first in the List that has one.
    for (let i = 0, n = await rows.count(); i < n && !rowLines.some((r) => r.lines.length > 1); i++) {
      await rows.nth(i).click();
      await page.waitForTimeout(40);
      rowLines = await readRows();
    }
    check(`${vp} a card row of several links puts each on its own line, no semicolons`, rowLines.length > 0 && rowLines.every((r) => !r.semi && r.lines.length >= 1 && r.brs === r.lines.length - 1 && r.lines.every((t) => /^[^:]+: [a-z]/.test(t))) && rowLines.some((r) => r.lines.length > 1), JSON.stringify(rowLines.filter((r) => r.lines.length > 1).slice(0, 2)));
    await snap('closewalk-card-link-line');
    // A 3D layout's subtitle follows Flat and 3D.
    await page.goto(`${site.url}/?world=${M}&map=${M_LAYOUT}`);
    await complete();
    await page.waitForFunction(() => window.__mapper.view3d?.state === 'on', null, { timeout: 30_000 });
    const k3 = await page.textContent('.bar .kind');
    await page.click('button.view-toggle');
    await page.waitForFunction(() => window.__mapper.view3d?.state !== 'on', null, { timeout: 10_000 });
    const kFlat = await page.textContent('.bar .kind');
    await page.click('button.view-toggle');
    await page.waitForFunction(() => window.__mapper.view3d?.state === 'on', null, { timeout: 30_000 });
    const kBack = await page.textContent('.bar .kind');
    check(`${vp} a 3D layout's subtitle follows Flat and 3D`, k3 === 'a layout · 3D' && kFlat === 'a layout · flat' && kBack === 'a layout · 3D', JSON.stringify({ k3, kFlat, kBack }));
  });

  // 1, read last. The stalled body is said after its time limit, with Try again, and Try again reads.
  await section('stall', async () => {
    {
      const wait = 33_000 - (Date.now() - stallOpened);
      if (wait > 0) await stall.waitForTimeout(wait);
      await stall.waitForSelector('.failure .retry', { timeout: 15_000 }).catch(() => {});
      const said = await stall.textContent('main');
      check(`${vp} a Maps read whose body stalls is said after its limit, with Try again`, said.includes('did not finish in 30 s') && (await stall.locator('.retry').count()) === 1, `${Math.round((Date.now() - stallOpened) / 1000)} s after open: "${said.slice(0, 200)}"`);
      await stall.click('.retry').catch(() => {});
      await stall.waitForSelector('.map-row', { timeout: 20_000 }).catch(() => {});
      check(`${vp} Try again after a stalled read reads the maps`, (await stall.locator('.map-row').count()) === 3);
      await stall.close();
    }
  });

  check(`${vp} no console errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  await ctx.close();

  // signin. Sign in with OnlyWorlds and the home of worlds, on the registered origin (walk/signin.mjs).
  await section('signin', () => signinWalk({ browser, which, vp, opts, check, dist: DIST, fx }));

  // links3d. The world laid out by its links in 3D, here and unsaved (walk/links3d.mjs).
  await section('links3d', () => links3dWalk({ browser, which, vp, opts, check, base: site.url }));

  // look3d. The 3D view's icon look on a played layout of its own (walk/look3d.mjs).
  await section('look3d', () => look3dWalk({ browser, which, vp, opts, check, base: site.url }));

  // board. A plan placed by hand on a pasted write key and its PIN, against keel's write rules played (walk/board.mjs).
  await section('board', () => boardWalk({ browser, which, vp, opts, check, base: site.url }));

  // board-signin. The board for a signed-in owner or co-builder, on the key the sign-in makes (walk/board-signin.mjs).
  await section('board-signin', () => boardSigninWalk({ browser, which, vp, opts, check, dist: DIST }));

  // board-link. Sketches, a sketch made an element, and a line between two elements (walk/board-link.mjs).
  await section('board-link', () => boardLinkWalk({ browser, which, vp, opts, check, base: site.url }));
}

clearTimeout(watchdog);
// A close that never ends (Playwright's Windows WebKit, once in two runs) must not swallow the count below.
const bounded = (p, what) => Promise.race([p, new Promise((r) => setTimeout(() => r(console.log(`${what} did not end in 20 s: left`)), 20_000).unref())]);
await bounded(browser.close(), 'the browser');
await bounded(site.close(), 'the server');
check('every request was played', unplayed.length === 0, [...new Set(unplayed)].slice(0, 5).join(', '));
if (measures.desk) console.log(`measure (${which}, desk 1440x900, played): ${measures.desk.text}`);
console.log(`played ${which}: ${checks - fails.length} of ${checks} checks passed`);
for (const f of fails) console.log(`  FAIL ${f}`);
process.exit(fails.length ? 1 : 0);
