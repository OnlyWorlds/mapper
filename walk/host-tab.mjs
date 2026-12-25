// The page inside an app that hands it the world of a folder: a planted `window.owHost` over the built page, served
// here under the policy such an app gives it, and the page with none, as its own host serves it.
//   npm run build && node walk/host-tab.mjs [chromium|webkit]
//   DIST=<dir> walks another build; BEFORE=<dir> holds the page with no host against that build, page for page and
//   request for request; PART=opens,pictures runs only those parts; PAGES=<text> presses only the pages whose name
//   holds it; SHOW=1 prints every check.
// Parts: opens (the first page, what is counted, the lines in a world's place, addresses that are none of this
// world's); pictures (a Map's address, its file, both, neither, and what is said of each); again (the world changed
// under the person: the camera, flat and in 3D, the date, the names, the links, who is chosen, a layout's places);
// looks (dark whatever the computer is set to; the bar's name with a card open; a name in 3D over a picture; the bar
// over a layout by links);
// presses (every press on every page, and none leaves, writes or keeps); web (the page with no host).
import { chromium, webkit } from '@playwright/test';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { engineOwn } from './engine-lines.mjs';
import { hostFor } from './host.mjs';
import { playedKeel, routeKeel } from './keel.mjs';
import { decodePng } from './png.mjs';

const which = process.argv[2] === 'webkit' ? 'webkit' : 'chromium';
const DIST = process.env.DIST ?? 'dist';
const only = process.env.PART?.split(',') ?? null;
const POLICY = "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' https:; connect-src ipc: http://ipc.localhost; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'";
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon' };

/** A build on a port of its own: under an app's policy, holding what the archive holds; or with the headers its web host adds. */
function serve(dir, app) {
  const site = app ? null : hostFor(dir);
  return new Promise((done) => {
    const s = createServer((req, res) => {
      if (site) {
        const a = site.answer(req.url);
        delete a.headers['Strict-Transport-Security'];
        return res.writeHead(a.status, a.headers).end(a.body);
      }
      const path = new URL(req.url, 'http://x').pathname;
      const full = join(dir, path === '/' ? 'index.html' : path);
      if (/^\/(_|404|signin)/.test(path) || !existsSync(full) || !statSync(full).isFile()) return res.writeHead(404).end();
      res.writeHead(200, { 'Content-Security-Policy': POLICY, 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'Content-Type': TYPES[extname(full)] ?? 'application/octet-stream' }).end(readFileSync(full));
    });
    s.listen(0, '127.0.0.1', () => done({ base: `http://127.0.0.1:${s.address().port}`, close: () => s.close() }));
  });
}

let checks = 0;
const fails = [];
/** Said as it comes, so a walk stopped halfway has still said what it saw. */
function check(label, ok, detail = '') {
  checks++;
  if (ok) return void (process.env.SHOW && console.log(`  ok   ${label}`));
  fails.push(label);
  console.log(`  FAIL ${label}${detail === '' ? '' : `: ${detail}`}`);
}
const is = (label, got, want) => check(label, JSON.stringify(got) === JSON.stringify(want), `${JSON.stringify(got)} for ${JSON.stringify(want)}`);

// ---- a world, and its pictures

const id = (n) => `0196b0a4-0000-7000-8000-${String(n).padStart(12, '0')}`;
const W = id(1);
const M = { web: id(10), file: id(11), both: id(12), unsafe: id(13), unsafeFile: id(14), plan: id(15), deep: id(16), town: id(17), over: id(18), two: id(19) };
const L = { coast: id(40), town: id(41) };
const C = { ada: id(50), ben: id(51), cy: id(52), hid: id(53), dov: id(54) };
const FEN = id(60);
const PIC = (name) => `https://pictures.example/${name}.png`;
const RED = [200, 60, 60];
const BLUE = [60, 60, 200];

/** A picture of one colour. */
function png(w, h, [r, g, b]) {
  const crc = (buf) => {
    let c = ~0;
    for (const x of buf) {
      c ^= x;
      for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    }
    return ~c >>> 0;
  };
  const chunk = (kind, data) => {
    const body = Buffer.concat([Buffer.from(kind, 'ascii'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const line = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => [r, g, b]).flat())]);
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(Array(h).fill(line)))), chunk('IEND', Buffer.alloc(0))]);
}

const pin = (n, map, type, el, x, y, z) => [`spatial/pin/${n}.json`, { id: id(n), name: '', map, element_type: type, element_id: el, x, y, ...(z === undefined ? {} : { z }) }];
const FOLDER = [
  ['elements/map/web.json', { id: M.web, name: 'Isle', width: 800, height: 600, image_url: PIC('isle') }],
  ['spatial/map/file.json', { id: M.file, name: 'Harbour', image_media_id: 'harbour' }],
  ['elements/map/both.json', { id: M.both, name: 'Marsh', image_url: PIC('marsh'), image_media_id: 'marsh' }],
  ['spatial/map/both.json', { id: M.both, name: 'Marsh, a copy', image_media_id: 'the-copy' }],
  ['spatial/map/unsafe.json', { id: M.unsafe, name: 'Old chart', width: 500, height: 400, image_url: 'http://pictures.example/old.png' }],
  ['spatial/map/unsafe-file.json', { id: M.unsafeFile, name: 'Older chart', image_url: 'http://pictures.example/older.png', image_media_id: 'older' }],
  ['spatial/map/plan.json', { id: M.plan, name: 'Cellar', width: 1000, height: 1000 }],
  ['spatial/map/deep.json', { id: M.deep, name: 'Kin', width: 1000, height: 1000, depth: 600, x_layout: { method: 'force', settings: { ground: { map: M.web } } } }],
  ['spatial/map/over.json', { id: M.over, name: 'Ties', width: 1000, height: 1000, x_layout: { method: 'by-kind', settings: { ground: { map: M.town } } } }],
  ['spatial/map/two.json', { id: M.two, name: 'Two pictures', width: 1000, height: 1000, image_url: PIC('two'), x_layout: { method: 'force', settings: { ground: { map: M.town } } } }],
  ['spatial/map/town.json', { id: M.town, name: 'Saltmere', width: 400, height: 300, parent_map: M.web, location: L.town, image_media_id: 'town' }],
  ['elements/location/coast.json', { id: L.coast, name: 'East Coast' }],
  ['elements/location/town.json', { id: L.town, name: 'Saltmere', parent_location: L.coast }],
  ['elements/character/ada.json', { id: C.ada, name: 'Ada', birthplace: L.town, friends: [C.ben] }],
  ['elements/character/ben.json', { id: C.ben, name: 'Ben', birth_date: 20 }],
  ['elements/character/cy.json', { id: C.cy, name: 'Cy', birth_date: 60, friends: [C.ada] }],
  ['elements/character/hid.json', { id: C.hid, name: 'Hidden Hal', hidden: true, friends: [C.ada] }],
  ['elements/zone/fen.json', { id: FEN, name: 'The Fen', shape: 'polygon' }],
  ...[[100, 100], [300, 100], [300, 300], [100, 300]].map(([x, y], i) => [`spatial/marker/${i}.json`, { id: id(70 + i), name: '', map: M.web, zone: FEN, x, y, order: i }]),
  pin(100, M.web, 'location', L.town, 600, 400), pin(101, M.web, 'character', C.ada, 450, 200), pin(102, M.web, 'character', C.hid, 700, 100), pin(103, M.web, 'location', L.coast, 600, 100),
  pin(110, M.file, 'character', C.ada, 60, 40), pin(111, M.both, 'character', C.ben, 50, 50), pin(112, M.unsafeFile, 'character', C.ben, 50, 50),
  pin(120, M.plan, 'character', C.ada, 300, 500), pin(121, M.plan, 'character', C.ben, 700, 500), pin(122, M.plan, 'character', C.cy, 500, 800),
  pin(130, M.deep, 'character', C.ada, 200, 200, 100), pin(131, M.deep, 'character', C.ben, 800, 800, 500), pin(140, M.town, 'character', C.ada, 200, 150), pin(150, M.over, 'character', C.ada, 500, 500),
];
/** The folder as `[path, body]`; `change` alters bodies by id, `drop` leaves ids out, `more` adds files. */
const files = (name = 'Salt Coast', { change = {}, drop = [], more = [], of = FOLDER } = {}) => [
  ['world.json', { id: W, name }],
  ...of.filter(([, b]) => !drop.includes(b.id)).map(([path, b]) => [path, { ...b, ...change[b.id] }]),
  ...more,
];
const world = (list, key = 'a', more = {}) => ({ state: 'open', world: key, name: 'x', stamp: String(Math.random()), files: list, ...more });
const PICTURES = { [M.file]: png(120, 80, BLUE), [M.both]: png(120, 80, BLUE), [M.unsafeFile]: png(120, 80, BLUE), [M.town]: png(200, 150, BLUE) };
const SIZES = { [M.town]: [200, 150] };
const inFolder = (map) => (PICTURES[map] ? { state: 'ok', type: 'image/png', w: SIZES[map]?.[0] ?? 120, h: SIZES[map]?.[1] ?? 80, bytes: PICTURES[map].toString('base64') } : { state: 'none' });

// ---- a page with a host

const app = await serve(DIST, true);
const browser = await { chromium, webkit }[which].launch();
const watchdog = setTimeout(() => {
  console.error(`host-tab ${which}: watchdog, 12 min`);
  process.exit(2);
}, 12 * 60_000);

/** A page whose host answers what `host.next` says (it may be a promise) and gives pictures by `host.picture`. */
async function hosted(next, { cors = true, scheme = 'light', viewport = { width: 1200, height: 800 }, noPicture = false } = {}) {
  const ctx = await browser.newContext({ viewport, colorScheme: scheme });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const host = { next, asked: 0, picture: inFolder, files: [], web: [], asking: 0, most: 0, reach: true, errors: [], ways: [] };
  page.on('pageerror', (e) => host.errors.push(String(e)));
  page.on('dialog', (d) => (host.errors.push(`dialog ${d.message()}`), d.dismiss()));
  ctx.on('page', (p) => p !== page && host.errors.push(`a window to ${p.url()}`));
  // A picture out of reach is the engine's own line, and the page says it in its own words.
  page.on('console', (m) => m.type() === 'error' && !engineOwn(which, m.text()) && !/pictures\.example|Failed to load resource/.test(`${m.text()} ${m.location().url}`) && host.errors.push(m.text()));
  page.on('request', (r) => {
    if (r.url().startsWith(app.base)) return r.method() === 'GET' || host.errors.push(`${r.method()} ${r.url()}`);
    if (r.url().startsWith('blob:') || r.url().startsWith('data:')) return host.errors.push(`request to ${r.url().slice(0, 40)}`);
    host.web.push(r.url());
    if (r.method() !== 'GET' || r.resourceType() !== 'image' || !r.url().startsWith('https://')) host.errors.push(`${r.method()} ${r.resourceType()} ${r.url()}`);
  });
  /** A picture on its way: how many are at once is counted. */
  const taking = async () => {
    host.most = Math.max(host.most, ++host.asking);
    await new Promise((r) => setTimeout(r, 40));
    host.asking--;
  };
  await ctx.route((u) => u.origin !== app.base, async (route) => {
    await taking();
    if (!host.reach) return route.abort('internetdisconnected');
    return route.fulfill({ status: 200, contentType: 'image/png', headers: cors ? { 'access-control-allow-origin': '*' } : {}, body: png(160, 120, RED) });
  });
  await page.exposeFunction('__ask', () => (host.asked++, host.next));
  await page.exposeFunction('__pic', async (w, m) => {
    host.files.push(m);
    await taking();
    return host.picture(m, w);
  });
  await page.exposeFunction('__heard', (what) => host.errors.push(what));
  await page.addInitScript((noPicture) => {
    const enc = new TextEncoder();
    window.owHost = {
      world: async () => {
        const a = await window.__ask();
        return a && Array.isArray(a.files) ? { ...a, files: a.files.map(([path, body]) => ({ path, bytes: body === null ? null : enc.encode(typeof body === 'string' ? body : JSON.stringify(body)) })) } : a;
      },
      onLook: (cb) => (window.__look = cb),
      ...(noPicture ? {} : { picture: async (w, m) => {
        const a = await window.__pic(w, m);
        return a.bytes ? { ...a, bytes: Uint8Array.from(atob(a.bytes), (c) => c.charCodeAt(0)) } : a;
      } }),
    };
    // The browser's stores: one opened at all is heard, wherever it is opened from.
    for (const name of ['localStorage', 'sessionStorage', 'indexedDB', 'caches']) {
      const real = Object.getOwnPropertyDescriptor(window, name) ?? Object.getOwnPropertyDescriptor(Window.prototype, name);
      if (real?.get) Object.defineProperty(window, name, { configurable: true, get() { window.__heard(`${name} opened`); return real.get.call(window); } });
    }
    // A link that opens a window, or one that has the browser fetch from the web ahead of any press: heard whenever it is there.
    new MutationObserver(() => {
      for (const el of document.querySelectorAll('[target], link[href]')) {
        if (el.matches('[target]')) window.__heard(`a target: ${el.outerHTML.slice(0, 80)}`);
        else if (new URL(el.href).origin !== location.origin) window.__heard(`a link element to ${el.href}`);
      }
    }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['target', 'href', 'rel'] });
    for (const [on, name] of [[window, 'open'], [navigator, 'sendBeacon'], [window, 'WebSocket'], [window, 'EventSource'], [window, 'fetch'], [URL, 'createObjectURL']]) {
      const real = on[name];
      on[name] = function (...a) { window.__heard(`${name} ${String(a[0]).slice(0, 80)}`); return new.target ? new real(...a) : real.apply(on, a); };
    }
  }, noPicture);
  const look = async (a) => {
    host.next = a;
    await page.evaluate(() => window.__look());
  };
  return { ctx, page, host, look, close: () => ctx.close() };
}

const seen = (page, said, sel = '#app') => page.waitForFunction(([s, t]) => document.querySelector(s)?.textContent.includes(t), [sel, said], { timeout: 8000 }).then(() => true, () => false);
const text = (page, sel = '#app') => page.evaluate((s) => document.querySelector(s)?.textContent.trim() ?? null, sel);
const at = (page) => new URL(page.url()).search;
const quiet = (page, ms = 350) => page.waitForTimeout(ms);
const map = (page, m, more = '') => page.goto(`${app.base}/?world=${W}&map=${m}${more}`);
const mapper = (page, fn, arg) => page.evaluate(`(${fn})(window.__mapper, ${JSON.stringify(arg ?? null)})`);
/** A map that is read whole, and its picture drawn or given up. */
const whole = (page) => page.waitForFunction(() => window.__mapper.scene?.complete && !/is being/.test(document.querySelector('.status')?.textContent ?? ''), null, { timeout: 8000 }).then(() => quiet(page), () => check('a map is read whole', false, page.url()));
/** The colour the page shows at a point of the Map. */
async function colour(page, x, y) {
  const p = await mapper(page, (m, [x, y]) => m.pointOf(x, y, 0), [x, y]);
  const shot = decodePng(await page.screenshot({ clip: { x: Math.round(p.x), y: Math.round(p.y), width: 1, height: 1 } }));
  return [...(shot.data ?? shot.px ?? shot.rgba).subarray(0, 3)];
}
const isColour = async (label, page, x, y, want) => {
  const got = await colour(page, x, y);
  check(label, got.every((v, i) => Math.abs(v - want[i]) < 12), `${got} for ${want}`);
};
/** Where a Pin stands on the picture as it lies on the screen: from its left and its top, in parts of its sides. */
const onPicture = (page, n) => mapper(page, (m, p) => {
  const [pic] = m.pictures();
  if (!pic) return null;
  const [x, y, w, h] = pic.rect;
  const [a, b, at] = [m.pointOf(x, y + h, 0), m.pointOf(x + w, y, 0), m.screenOf(p)];
  return [(at.x - a.x) / (b.x - a.x), (at.y - a.y) / (b.y - a.y)].map((v) => Math.round(v * 100) / 100);
}, `pin:${id(n)}`);
const lines = (page) => page.evaluate(() => [...document.querySelectorAll('.status p:not(.run), .status .run span')].map((p) => p.textContent.trim()));

// ---- the parts

async function opens() {
  let land;
  const { page, host, look, close } = await hosted(new Promise((r) => (land = r)));
  await page.goto(`${app.base}/`);
  check('it starts on Opening…', await seen(page, 'Opening…'));
  is('and nothing to press', await page.locator('a, button, input').count(), 0);
  land(world(files()));
  check('the world opens on its maps', await seen(page, 'Salt Coast', '.world-name'), await text(page));
  await seen(page, 'pin', '.maps-part');
  is('at an address of its own', at(page), `?world=${W}`);
  is('each map with its pins counted', await page.locator(`[data-map="${M.web}"] .row-meta`).textContent(), 'a picture · 4 pins');
  is('a map whose picture is a file is a picture', await page.locator(`[data-map="${M.file}"] .row-meta`).textContent(), 'a picture · 1 pin');
  is('a row shows its letter', await page.locator(`[data-map="${M.web}"] .wring`).textContent(), 'I');
  is('and asks for no picture', [host.web, host.files, await page.locator('#app img').count()], [[], [], 0]);

  // What the page holds is what the folder's reader served, in each way a folder can lie on the disk.
  const spatial = (path) => path.startsWith('spatial/');
  const kinds = (list) => Object.fromEntries(['map', 'pin', 'zone', 'marker'].map((t) => [t, new Set(list.filter(([p]) => p.split('/')[1] === t).map(([, b]) => b.id)).size]));
  const moved = (from, to) => FOLDER.map(([p, b]) => [/\/(map|pin|zone|marker)\//.test(p) ? p.replace(from, to).replace('both.json', p.startsWith(from) ? 'both-1.json' : 'both-2.json') : p, b]);
  for (const [name, of] of [['elements/ alone', moved('spatial/', 'elements/')], ['spatial/ alone', moved('elements/', 'spatial/')], ['both, with an id in each', FOLDER]]) {
    await look(world(files(name, { of })));
    await seen(page, name, '.world-name');
    const got = await mapper(page, (m) => m.folder);
    const want = kinds(of);
    is(`${name}: the page holds what the reader served`, got, Object.fromEntries(Object.entries(want).map(([t, n]) => [t, { served: n, held: n }])));
    if (name.startsWith('both')) check('that folder has both layouts', of.some(([p]) => spatial(p)) && of.some(([p]) => /^elements\/map\//.test(p)));
  }
  await look(world([...files(), ['spatial/map/broken.json', '{']]));
  check('a file that cannot be read is said', await seen(page, '1 file could not be read.'));

  // A first answer with a folder that could not be listed: what is in it is not known, and that is said.
  const noPins = files().filter(([path]) => !path.startsWith('spatial/pin/'));
  await look(world(noPins, 'h', { unlisted: ['spatial/pin'] }));
  check('a folder that could not be listed is said', await seen(page, '1 folder could not be read.', '.world-page'), await text(page));

  // The lines in a world's place; and nothing beside them.
  for (const [state, line] of [
    ['none', 'No folder is open. Open one in Atlas, then come back.'],
    ['gone', "This folder can't be reached. It may have been moved, or its drive is unplugged."],
    ['unreadable', "This folder's world.json can't be read, so the world can't be opened."],
  ]) {
    await look({ state });
    check(`${state} is said`, await seen(page, line), await text(page));
    is(`${state} is all that is said`, await text(page), line);
    is(`${state} has nothing to press`, await page.locator('a, button, input').count(), 0);
    await page.goto(`${app.base}/?new=picture`);
    check(`${state} stays at any address`, await seen(page, line) && (await text(page)) === line);
  }
  await look({ state: 'open', files: 7 });
  await quiet(page);
  is('an answer of no shape opens nothing', await text(page), "This folder's world.json can't be read, so the world can't be opened.");
  await look(world(files()));
  check('and the world opens after it', await seen(page, 'Isle', '.maps'));

  // Addresses that are not this world's, and a reload of each.
  for (const stray of ['', '?new=picture', `?draft=${id(9)}`, `?draft=${id(9)}&save=1`, `?world=${id(2)}`, `?world=${id(2)}&map=${M.web}`, `?world=${W}&new=picture&location=${L.town}&in=${M.web}`, `?world=${W}&map=${id(999)}`, '?world=x', '?sort=maps', '?code=a&state=b']) {
    await page.goto(`${app.base}/${stray}`);
    const ok = (await seen(page, 'Isle', '.maps')) && at(page) === `?world=${W}`;
    await page.reload();
    check(`${stray || 'no address'} is the world's maps, by a reload too`, ok && (await seen(page, 'Isle', '.maps')) && at(page) === `?world=${W}`, `${page.url()} ${(await text(page))?.slice(0, 80)}`);
  }
  // Back, from a map, and into an entry of a world that is not open any more.
  await page.locator(`[data-map="${M.plan}"]`).click();
  await whole(page);
  is('a press opens a map', at(page), `?world=${W}&map=${M.plan}`);
  is('whose way back is the list', await text(page, '.bar .back-name'), 'All maps');
  await page.reload();
  await whole(page);
  is('a reload stays on it', at(page), `?world=${W}&map=${M.plan}`);
  await page.goBack();
  check('Back is the list', (await seen(page, 'Isle', '.maps')) && at(page) === `?world=${W}`);
  await page.locator(`[data-map="${M.plan}"]`).click();
  await whole(page);
  const other = [['world.json', { id: id(2), name: 'Pepper Coast' }], ['elements/map/a.json', { id: id(20), name: 'Alone', width: 10, height: 10 }], ['elements/character/a.json', { id: id(21), name: 'Zed' }]];
  await look(world(other, 'b'));
  check('another world with one Map opens on it', await seen(page, 'Alone', '.map-name'));
  is('at its address', at(page), `?world=${id(2)}&map=${id(20)}`);
  await page.locator('.bar .back').click();
  check('its way back is its own list', await seen(page, 'Pepper Coast', '.world-name'));
  await page.goBack();
  await page.goBack();
  check('Back into the first world is the open world’s first page', (await seen(page, 'Alone', '.map-name')) && at(page) === `?world=${id(2)}&map=${id(20)}`, page.url());

  // A copy of a folder: the same id, another world.
  await look(world(files(), 'c'));
  await seen(page, 'Isle', '.maps');
  await page.locator(`[data-map="${M.plan}"]`).click();
  await whole(page);
  await look(world(files('The copy'), 'd'));
  check('a copy is another world, at its first page', (await seen(page, 'The copy', '.world-name')) && at(page) === `?world=${W}`, page.url());

  // No Map; nothing at all; more than a layout takes.
  const people = FOLDER.filter(([p]) => p.startsWith('elements/') && !/map|zone/.test(p));
  await look(world(files('People', { of: people }), 'e'));
  check('a world with no Map is laid out by its links', await page.waitForFunction(() => window.__mapper.links3d, null, { timeout: 15000 }).then(() => true, () => false), await text(page));
  check('and says where a map is made', (await lines(page)).includes('This world has no maps yet. A map is made in Atlas.'), (await lines(page)).join(' | '));
  await look(world(files('Nothing', { of: [] }), 'f'));
  check('an empty world is its list, and says so', (await seen(page, 'There are no elements to lay out yet. They are made in Atlas.')) && (await seen(page, 'This world has no maps yet. A map is made in Atlas.')) && at(page) === `?world=${W}`);
  is('with nothing to press', await page.locator('a, button, input').count(), 0);

  // No Map, and something that could not be read: nothing is said to be missing, on the list or on the layout.
  const NONE = ['This world has no maps yet', 'This world has no saved layouts', 'There are no elements'];
  const denied = async () => { const t = await text(page); return NONE.filter((l) => t.includes(l)); };
  await look(world(files('Maps unlisted', { of: people }), 'i', { unlisted: ['spatial/map'] }));
  check('with no Map and a folder not listed, the world opens on its list', (await seen(page, 'Maps unlisted', '.world-name')) && at(page) === `?world=${W}`, page.url());
  check('which speaks of what could be read', (await seen(page, 'No maps in what could be read.', '.maps')) && (await seen(page, 'No layouts in what could be read.', '.layouts')) && (await seen(page, '1 folder could not be read.', '.world-page')), await text(page));
  is('and says of nothing that it is not there', await denied(), []);
  await page.goto(`${app.base}/?world=${W}&layout=by-links-3d`);
  await page.waitForFunction(() => window.__mapper.links3d, null, { timeout: 15000 });
  is('nor does the layout, which says the folder', [await denied(), (await lines(page)).includes('1 folder could not be read.')], [[], true]);
  await look(world([...files('A file broken', { of: people }), ['spatial/map/broken.json', '{']], 'j'));
  check('a file that could not be read is enough for the list', (await seen(page, 'A file broken', '.world-name')) && (await seen(page, 'No maps in what could be read.', '.maps')) && at(page) === `?world=${W}`, page.url());
  await look(world(files('Nothing known', { of: [] }), 'k', { unlisted: ['elements'] }));
  check('with no element read, that is said the same way', (await seen(page, 'No elements to lay out in what could be read.')) && (await denied()).length === 0, await text(page));
  const many = Array.from({ length: 10_001 }, (_, i) => [`elements/character/${i}.json`, { id: `0196b0a5-0000-7000-8000-${String(i).padStart(12, '0')}`, name: `P ${i}` }]);
  await look(world(files('Many', { of: many }), 'g'));
  check('one past a layout’s limit is its list, and says so', (await seen(page, 'too many for the mapper to lay out here.', '.links3d-offer')) && at(page) === `?world=${W}`, page.url());
  is('opens: no error, no request, no store', host.errors, []);
  is('opens: nothing asked of the web', host.web, []);
  await close();
}

async function pictures() {
  const { page, host, look, close } = await hosted(world(files()));
  await map(page, M.web);
  await whole(page);
  await isColour('a picture on the web is drawn', page, 200, 500, RED);
  is('asked for once, as an image, and the folder for none', [host.web, host.files], [[PIC('isle')], []]);

  host.web.length = 0;
  await map(page, M.file);
  await whole(page);
  await isColour('a picture in the folder is drawn', page, 100, 70, BLUE);
  is('asked of the app by its Map, and nothing of the web', [host.files, host.web], [[M.file], []]);
  is('a map with no written size takes the picture’s', await mapper(page, (m) => m.scene.frame), { w: 120, h: 80, from: 'picture' });
  is('its Pin stands in its middle', await onPicture(page, 110), [0.5, 0.5]);

  // An address and a file: the address, as Atlas has it; out of reach, the file, and it is said.
  host.files.length = 0;
  await map(page, M.both);
  await whole(page);
  await isColour('with an address and a file, the address is drawn', page, 100, 100, RED);
  is('and the app is not asked', host.files, []);
  host.reach = false;
  await map(page, M.both);
  await whole(page);
  await isColour('out of reach, the file is', page, 100, 70, BLUE);
  check('and it is said', (await lines(page)).includes('The picture on the web can\'t be reached. This is the one in the folder.'), (await lines(page)).join(' | '));
  is('of its own file, not of its copy’s Map', [host.files, (await mapper(page, (m) => m.scene.frame))], [[M.both], { w: 120, h: 80, from: 'picture' }]);
  await map(page, M.web);
  await whole(page);
  const out = await lines(page);
  check('with no file, it is said that the picture can’t be reached', out.some((l) => l.startsWith("This picture is on the web, and can't be reached now.")), out.join(' | '));
  host.reach = true;
  await page.locator('.status .retry').click();
  await whole(page);
  await isColour('and Try again brings it', page, 200, 500, RED);
  await page.context().setOffline(true);
  await page.evaluate(() => history.pushState(null, '', location.href));
  host.reach = false;
  await look(world(files('Offline', { change: { [M.web]: { image_url: PIC('isle-2') } } })));
  check('with no connection at all, that is said', await seen(page, "This picture is on the web, and there's no connection now.", '.status'), (await lines(page)).join(' | '));
  await page.context().setOffline(false);
  host.reach = true;

  // An address that is not a secure one.
  host.web.length = 0;
  await map(page, M.unsafe);
  await whole(page);
  check('an address that is not secure is not asked, and it is said', (await lines(page)).includes("This picture's address isn't a secure one, so it isn't shown here.") && host.web.length === 0, (await lines(page)).join(' | '));
  await map(page, M.unsafeFile);
  await whole(page);
  await isColour('beside it a file is drawn', page, 100, 70, BLUE);
  check('and that is said', (await lines(page)).includes("This picture's address isn't a secure one. This is the one in the folder.") && host.web.length === 0, (await lines(page)).join(' | '));

  // What the app can say of a file.
  for (const [state, line, again] of [['refused', "This picture can't be shown here. Atlas may show it.", 0], ['gone', "This picture's file isn't in the folder.", 1], ['none', "This picture's file isn't in the folder.", 1]]) {
    host.picture = () => ({ state });
    await map(page, M.file);
    await whole(page);
    check(`${state}: said, and the map is drawn`, (await lines(page)).some((l) => l.startsWith(line)) && (await mapper(page, (m) => m.pins().length)) === 1, (await lines(page)).join(' | '));
    is(`${state}: Try again only where it may help`, await page.locator('.status .retry').count(), again);
  }
  host.picture = inFolder;
  await page.locator('.status .retry').click();
  await whole(page);
  await isColour('put back, Try again brings it', page, 100, 70, BLUE);

  // A photo whose camera lay on its side: 60 by 30 as it is written, red then blue, and turned as it is drawn, red
  // over blue. The app tells its sides as drawn, and its Pin stands on it there.
  const photo = await page.evaluate(async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 60, height: 30 });
    const g = c.getContext('2d');
    for (const [at, colour] of [[0, 'rgb(200, 60, 60)'], [30, 'rgb(60, 60, 200)']]) {
      g.fillStyle = colour;
      g.fillRect(at, 0, 30, 30);
    }
    const raw = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg', 1))).arrayBuffer());
    const turn = [0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
    return btoa(String.fromCharCode(raw[0], raw[1], ...turn, ...raw.slice(2)));
  });
  host.picture = () => ({ state: 'ok', type: 'image/jpeg', w: 30, h: 60, bytes: photo });
  host.next = world(files('Salt Coast', { change: { [id(110)]: { x: 15, y: 50 } } }));
  await map(page, M.file);
  await whole(page);
  is('a turned photo is a frame as it is drawn', await mapper(page, (m) => m.scene.frame), { w: 30, h: 60, from: 'picture' });
  is('and its Pin stands in its middle, a sixth from its top', await onPicture(page, 110), [0.5, 0.17]);
  await isColour('the right way up: its head', page, 5, 45, RED);
  await isColour('and its foot', page, 5, 15, BLUE);
  host.next = world(files());
  host.picture = inFolder;

  // As a layout's ground, in 3D and flat.
  await map(page, M.deep);
  await whole(page);
  check('in 3D the ground’s picture is on its plane', await page.waitForFunction(() => window.__mapper.view3d.picture, null, { timeout: 8000 }).then(() => true, () => false));
  host.files.length = 0;
  await map(page, M.over);
  await whole(page);
  is('a layout’s ground is its file', [host.files, await mapper(page, (m) => m.pictures().length)], [[M.town], 1]);
  await isColour('and it is drawn', page, 100, 100, BLUE);
  host.files.length = host.web.length = 0;
  await map(page, M.two);
  await whole(page);
  is('a layout with a picture of its own over its ground’s has both', [host.files, host.web, await mapper(page, (m) => m.pictures().length)], [[M.town], [PIC('two')], 2]);
  is('and never more than one was asked for at a time', host.most, 1);
  is('pictures: no error', host.errors, []);
  await close();

  // A host whose pictures come without leave to use their pixels; an app with no road to a file.
  const bare = await hosted(world(files()), { cors: false, noPicture: true });
  await map(bare.page, M.web);
  await whole(bare.page);
  await isColour('without leave for its pixels a picture is drawn all the same', bare.page, 200, 500, RED);
  await map(bare.page, M.file);
  await whole(bare.page);
  check('an app with no road to a file: said', (await lines(bare.page)).includes("This picture can't be shown here. Atlas may show it."), (await lines(bare.page)).join(' | '));
  await bare.close();
}

async function again() {
  const { page, host, look, close } = await hosted(world(files()));
  const state = () => mapper(page, (m) => ({ camera: m.camera, selection: m.selection, lines: m.linesShown, date: m.time?.date ?? null, made: m.view3d?.made, cam: m.view3d?.cam }));
  const pinAt = (n) => mapper(page, (m, n) => { const p = m.pins().find((x) => x.id === `pin:${n}`); return p ? [p.x, p.y] : null; }, id(n));

  // A Pin moved in the folder, on a map that was zoomed, with somebody chosen, the links on and the names off.
  await map(page, M.web);
  await whole(page);
  await page.locator('.lines-toggle').click();
  await page.locator('.names-toggle').click();
  const ada = await mapper(page, (m, p) => m.screenOf(p), `pin:${id(101)}`);
  await page.mouse.click(ada.x, ada.y);
  await page.mouse.move(500, 500);
  await page.mouse.wheel(0, -300);
  await quiet(page, 600);
  await page.locator('.list-toggle').click();
  await page.locator('.list-rows .row', { hasText: 'Hidden Hal' }).focus();
  const [was, asked, element] = [await state(), host.web.length, await page.evaluateHandle(() => document.querySelector('.mapview'))];
  is('chosen, with the links on', [was.selection, was.lines], [[`pin:${id(101)}`], true]);
  await look(world(files('Salt Coast', { change: { [id(101)]: { x: 333, y: 222 }, [C.ada]: { name: 'Ada the elder' }, [M.web]: { name: 'The Isle' } } })));
  check('a Pin moved stands where it was put', await page.waitForFunction((n) => window.__mapper.pins().some((p) => p.id === `pin:${n}` && p.x === 333 && p.y === 222), id(101), { timeout: 8000 }).then(() => true, () => false), JSON.stringify(await pinAt(101)));
  await quiet(page);
  is('the camera, who is chosen and the links stay', await state(), was);
  is('the names stay off', await page.getAttribute('.names-toggle', 'aria-pressed'), 'false');
  is('the names said are the new ones', [await text(page, '.card .el-name'), await text(page, '.map-name')], ['Ada the elder', 'The Isle']);
  is('the keyboard stays on its row', await page.evaluate(() => document.activeElement.querySelector('.row-name')?.textContent), 'Hidden Hal');
  is('it is the same view, and its picture is not asked for again', [await page.evaluate((e) => e === document.querySelector('.mapview'), element), host.web.length], [true, asked]);
  check('nothing says a read was stopped', !/stopped|failed|could not/i.test((await lines(page)).join(' ')), (await lines(page)).join(' | '));

  // Nothing moves under a hand: a reading that lands in a drag waits for its end.
  await page.mouse.move(400, 600);
  await page.mouse.down();
  await page.mouse.move(420, 620, { steps: 3 });
  await look(world(files('Salt Coast', { change: { [id(101)]: { x: 111, y: 222 } } })));
  await quiet(page, 700);
  is('a reading under a drag waits', await pinAt(101), [333, 222]);
  await page.mouse.up();
  check('and lands once the hand is off', await page.waitForFunction((n) => window.__mapper.pins().some((p) => p.id === `pin:${n}` && p.x === 111), id(101), { timeout: 4000 }).then(() => true, () => false));

  // The open Map's own file held by another program, while a Pin on it moved; then let go, with a new name in it.
  const stood = await state();
  const held = files('Salt Coast', { change: { [id(101)]: { x: 150, y: 250 } } }).map(([path, body]) => [path, path === 'elements/map/web.json' ? null : body]);
  await look(world(held));
  check('with the open Map’s file held, a Pin on it moves', await page.waitForFunction((n) => window.__mapper.pins().some((p) => p.id === `pin:${n}` && p.x === 150 && p.y === 250), id(101), { timeout: 4000 }).then(() => true, () => false), page.url());
  await quiet(page);
  is('and the Map stays open as it was, with nothing said', [await state(), at(page).includes(M.web), await text(page, '.map-name'), await page.locator('.said').count(), /no longer|could not/.test(await text(page))], [stood, true, 'Isle', 0, false]);
  await look(world(files('Salt Coast', { change: { [id(101)]: { x: 150, y: 250 }, [M.web]: { name: 'Isle, let go' } } })));
  check('let go, it is read as it is now', await seen(page, 'Isle, let go', '.map-name'), await text(page, '.map-name'));

  // The Pins' folder could not be listed: the Pins stay. Listed again with one fewer, that one goes: the page did so
  // before it knew of such folders, too, and what holds that rule is the unit file (src/host/host.test.ts).
  const [still, pins] = [await state(), await mapper(page, (m) => m.pins().length)];
  const now = files('Salt Coast', { change: { [id(101)]: { x: 150, y: 250 }, [M.web]: { name: 'Isle, unlisted' } } });
  await look(world(now.filter(([path]) => !path.startsWith('spatial/pin/')), 'a', { unlisted: ['spatial/pin'] }));
  await seen(page, 'Isle, unlisted', '.map-name');
  await quiet(page);
  is('with the Pins’ folder not listed, every Pin stays, and the camera', [await text(page, '.map-name'), await mapper(page, (m) => m.pins().length), await pinAt(101), await state()], ['Isle, unlisted', pins, [150, 250], still]);
  await look(world(now.filter(([, body]) => body.id !== id(103))));
  check('listed again with one fewer, that one goes', await page.waitForFunction((n) => window.__mapper.pins().length === n, pins - 1, { timeout: 4000 }).then(() => true, () => false));
  is('and it alone', [await pinAt(103), await pinAt(101)], [null, [150, 250]]);

  // The date on the line of time.
  await map(page, M.plan);
  await whole(page);
  await page.locator('.time-track').focus();
  await page.keyboard.press('ArrowRight');
  await quiet(page);
  const dated = await state();
  check('a date is chosen', dated.date !== null, JSON.stringify(dated));
  await look(world(files('Salt Coast', { change: { [id(120)]: { x: 310 } } })));
  await quiet(page);
  is('the date stays', [await state(), await pinAt(120)], [dated, [310, 500]]);

  // In 3D, turned by hand.
  await map(page, M.deep);
  await whole(page);
  await page.waitForFunction(() => window.__mapper.view3d?.state === 'on');
  await page.mouse.move(600, 500);
  await page.mouse.down();
  await page.mouse.move(720, 460, { steps: 6 });
  await page.mouse.up();
  await quiet(page, 600);
  const deep = await state();
  await look(world(files('Salt Coast', { change: { [id(130)]: { x: 240 } } })));
  await quiet(page, 600);
  is('in 3D the camera stays, on the surface it had', [await state(), await pinAt(130)], [deep, [240, 200]]);
  await page.locator('.view-toggle').click();
  await look(world(files('Salt Coast', { change: { [id(130)]: { x: 250 } } })));
  await quiet(page);
  is('flat stays flat', [await mapper(page, (m) => m.view3d.state), await pinAt(130)], ['off', [250, 200]]);

  // Another picture under the same Map.
  await map(page, M.file);
  await whole(page);
  host.files.length = 0;
  host.picture = (m) => ({ state: 'ok', type: 'image/png', w: 60, h: 80, bytes: png(60, 80, RED).toString('base64') });
  await look(world(files('Salt Coast')));
  await quiet(page);
  is('the same file is not asked for again', host.files, []);
  await look(world(files('Salt Coast', { change: { [M.file]: { image_media_id: 'harbour-2' } } })));
  check('another file is', await page.waitForFunction(() => window.__mapper.scene.frame.w === 60, null, { timeout: 8000 }).then(() => true, () => false), JSON.stringify(await mapper(page, (m) => m.scene.frame)));
  await whole(page);
  await isColour('and it is drawn', page, 50, 70, RED);
  host.picture = inFolder;

  // The Map that is open is gone; and by Back to it later.
  await look(world(files('Salt Coast', { drop: [M.file, id(110)] })));
  check('a Map that is gone leads to the maps, and says its name', (await seen(page, 'The map Harbour is no longer in this folder.', '.said')) && at(page) === `?world=${W}`, await text(page));
  check('beside the maps there are', (await page.locator('.maps .map-row').count()) > 3);
  await look(world(files('Salt Coast', { drop: [M.file, id(110)], change: { [M.web]: { name: 'The Isle again' } } })));
  check('the list reads again in its place', (await seen(page, 'The Isle again', '.maps')) && (await seen(page, 'The map Harbour', '.said')));

  // An element's own page.
  await look(world(files()));
  await page.goto(`${app.base}/?world=${W}&type=character&element=${C.ada}`);
  check('an element’s page lists its maps', await seen(page, 'on 6 maps', '.element-head'), await text(page, '.element-head'));
  await whole(page);
  const shown = await text(page, '.map-name');
  await look(world(files('Salt Coast', { change: { [C.ada]: { name: 'Ada of the Fen' } } })));
  check('and reads again in place', (await seen(page, 'Ada of the Fen', '.element-head')) && (await text(page, '.map-name')) === shown);
  await look(world(files('Salt Coast', { drop: [C.ada] })));
  check('gone, it says so', await seen(page, 'No element with this id'), await text(page));

  // The layout by its links: the same elements and links keep every place; one more is placed beside them.
  await look(world(files()));
  await page.goto(`${app.base}/?world=${W}&layout=by-links-3d`);
  const laid = () => mapper(page, (m) => m.links3d && { ids: m.links3d.ids, xyz: m.links3d.xyz, from: m.links3d.from, fresh: m.links3d.fresh });
  await page.waitForFunction(() => window.__mapper.links3d && window.__mapper.view3d?.state === 'on', null, { timeout: 15000 });
  await page.mouse.move(600, 500);
  await page.mouse.down();
  await page.mouse.move(700, 480, { steps: 6 });
  await page.mouse.up();
  await quiet(page, 600);
  const [first, cam] = [await laid(), (await state()).cam];
  await look(world(files('Salt Coast', { change: { [C.ada]: { name: 'Ada again' }, ...Object.fromEntries(FOLDER.filter(([p]) => p.startsWith('spatial/pin/')).map(([, b], i) => [b.id, { x: 10 + 70 * i, y: 900 - 60 * i }])) } })));
  await quiet(page, 900);
  await page.locator('.list-toggle').click();
  check('a layout read again says the new names', await seen(page, 'Ada again', '.maplist'));
  is('and keeps every place, and the camera', [(await laid()).ids, (await laid()).xyz, (await state()).cam], [first.ids, first.xyz, cam]);
  await look(world(files('Salt Coast', { more: [['elements/character/new.json', { id: C.dov, name: 'Dov', friends: [C.ada] }]] })));
  check('one element more is placed', await page.waitForFunction((d) => window.__mapper.links3d?.ids.includes(d), C.dov, { timeout: 15000 }).then(() => true, () => false));
  is('in the view that stands, as new', [(await laid()).fresh, (await state()).made, await seen(page, 'Dov', '.maplist')], [1, 1, true]);
  await page.locator('.again3d').click();
  check('and it can be laid out from nothing still', await page.waitForFunction(() => window.__mapper.links3d?.from === 'nothing' && window.__mapper.links3d.ids.length > 5, null, { timeout: 15000 }).then(() => true, () => false));

  // A world with one Map opens straight on it: with its Pins' folder not listed the map says so, and no more once it is.
  const alone = files('One map', { of: FOLDER.filter(([p, b]) => b.id === M.plan || b.map === M.plan || p.startsWith('elements/character/')) });
  const word = async () => (await lines(page)).filter((l) => /could not be read/.test(l));
  await look(world(alone.filter(([p]) => !p.startsWith('spatial/pin/')), 'one', { unlisted: ['spatial/pin'] }));
  await seen(page, 'Cellar', '.map-name');
  await whole(page);
  is('a map whose Pins’ folder could not be listed says it', [at(page), await word(), await mapper(page, (m) => m.pins().length)], [`?world=${W}&map=${M.plan}`, ['1 folder could not be read.'], 0]);
  await look(world(alone, 'one'));
  await page.waitForFunction(() => window.__mapper.pins().length === 3, null, { timeout: 4000 }).catch(() => undefined);
  await quiet(page);
  is('listed, the Pins are there and the line is gone', [await word(), await mapper(page, (m) => m.pins().length)], [[], 3]);
  await look(world([...alone, ['spatial/pin/broken.json', '{']], 'one'));
  await quiet(page, 600);
  is('a file alone is not said on a map', await word(), []);
  is('again: no error, no store', host.errors, []);
  await close();
}

/** How many of a 3D name's pixels are its edge's colour, laid over a picture of this one. */
async function edge(page, name, halo, share, picture) {
  const want = halo.map((v, i) => v * share + picture[i] * (1 - share));
  await page.waitForFunction(() => window.__mapper.view3d?.picture && document.querySelector('.label3d'), null, { timeout: 15000 });
  await quiet(page, 700);
  const clip = await page.locator('.label3d', { hasText: name }).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { x: Math.floor(r.x) - 2, y: Math.floor(r.y) - 1, width: Math.ceil(r.width) + 4, height: Math.ceil(r.height) + 2 }; });
  const { w, h, data } = decodePng(await page.screenshot({ clip }));
  let n = 0;
  for (let i = 0; i < w * h; i++) if (want.every((v, k) => Math.abs(data[4 * i + k] - v) < 16)) n++;
  return n;
}

async function looks() {
  // Dark whatever the computer is set to, before a map, over it and in its canvas, and when that setting changes.
  const seenIn = [];
  for (const scheme of ['light', 'dark']) {
    const { page, host, close } = await hosted(world(files()), { scheme });
    const css = (sel, what = 'backgroundColor') => page.evaluate(([s, w]) => getComputedStyle(document.querySelector(s))[w], [sel, what]);
    await page.goto(`${app.base}/`);
    await seen(page, 'Isle', '.maps');
    const all = { ground: await css('body'), row: await css('.map-row'), words: await css('body', 'color'), scheme: await css('html', 'colorScheme') };
    await map(page, M.plan);
    await whole(page);
    const pin = await mapper(page, (m, p) => m.screenOf(p), `pin:${id(120)}`);
    await page.mouse.click(pin.x, pin.y);
    await quiet(page);
    const flat = async () => ({ card: await css('.panel'), bar: await css('.top'), around: await colour(page, -60, 500), frame: await colour(page, 100, 300) });
    all.flat = await flat();
    await page.emulateMedia({ colorScheme: scheme === 'light' ? 'dark' : 'light' });
    await quiet(page);
    is(`${scheme}: the computer's setting changed under a map changes nothing`, await flat(), all.flat);
    await page.emulateMedia({ colorScheme: scheme });
    await map(page, M.deep);
    await whole(page);
    await page.waitForFunction(() => window.__mapper.view3d?.state === 'on');
    await quiet(page, 600);
    const corner = async () => { const s = decodePng(await page.screenshot({ clip: { x: 20, y: 400, width: 1, height: 1 } })); return [...s.data.subarray(0, 3)]; };
    all.deep = await corner();
    await page.emulateMedia({ colorScheme: scheme === 'light' ? 'dark' : 'light' });
    await quiet(page);
    is(`${scheme}: nor in 3D`, await corner(), all.deep);
    seenIn.push(all);
    is(`${scheme}: no error`, host.errors, []);
    await close();
  }
  is('on a light computer the page is as on a dark one', seenIn[0], seenIn[1]);
  const { ground, flat, deep, scheme } = seenIn[0];
  is('and that is the dark one', [ground, scheme, flat.around, flat.frame, deep], ['rgb(19, 20, 23)', 'dark', [15, 16, 18], [26, 28, 32], [15, 16, 18]]);

  // The bar, with a card open beside it in a small window: every word of the name whole, on a line under the presses.
  const { page, close } = await hosted(world(files('Salt Coast', { change: { [M.web]: { name: 'Moppetopia Space Map' } } })), { viewport: { width: 850, height: 640 } });
  const bar = () => page.evaluate(() => {
    const [name, back, bar] = ['.map-name', '.bar .back', '.bar'].map((s) => document.querySelector(s));
    const text = name.firstChild;
    const words = text.data.split(' ').map((w) => {
      const r = document.createRange();
      r.setStart(text, text.data.indexOf(w));
      r.setEnd(text, text.data.indexOf(w) + w.length);
      return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size;
    });
    const [n, b] = [name.getBoundingClientRect(), back.getBoundingClientRect()];
    return { wide: Math.round(bar.getBoundingClientRect().width), words, cut: name.scrollHeight > name.clientHeight + 1, under: n.top >= b.bottom, beside: n.top < b.bottom && n.left > b.right };
  });
  await map(page, M.web);
  await whole(page);
  const wide = await bar();
  is('a bar of the whole width has the name beside the way back', [wide.wide > 700, wide.beside, wide.words], [true, true, [1, 1, 1]]);
  const ada = await mapper(page, (m, p) => m.screenOf(p), `pin:${id(101)}`);
  await page.mouse.click(ada.x, ada.y);
  await quiet(page);
  const small = await bar();
  check('with a card open the bar is about 480 wide', small.wide > 460 && small.wide < 500, String(small.wide));
  is('and the name stands under the presses, each word whole', [small.words, small.cut, small.under], [[1, 1, 1], false, true]);
  await close();

  // The bar over a layout by links in a small window: how to turn it is said until it is turned, then the bar is short.
  const wee = await hosted(world(files()), { viewport: { width: 850, height: 560 } });
  const P = wee.page;
  const over = () => P.evaluate(() => ({ line: !!document.querySelector('.status .line3d'), rows: document.querySelectorAll('.status p').length, high: Math.round(document.querySelector('.top').getBoundingClientRect().height), press: document.querySelector('.quiet-row .again3d')?.textContent ?? null, note: !!document.querySelector('.go-in-note') }));
  const drawn = async () => { await P.waitForFunction(() => window.__mapper.links3d && window.__mapper.view3d?.state === 'on', null, { timeout: 15000 }); await quiet(P, 500); };
  const turn = async () => { await P.mouse.move(420, 380); await P.mouse.down(); await P.mouse.move(500, 360, { steps: 5 }); await P.mouse.up(); await quiet(P); };
  await P.goto(`${app.base}/?world=${W}&layout=by-links-3d`);
  await drawn();
  await P.setViewportSize({ width: 850, height: 570 });
  await quiet(P);
  await P.setViewportSize({ width: 850, height: 560 });
  await quiet(P);
  const first = await over();
  is('a layout by links says how to turn it, and lays out anew from the row of its counts', [first.line, first.press], [true, 'Lay out again from nothing']);
  await turn();
  const after = await over();
  check('turned, it says so no more, and its bar is at most a quarter of the view', !after.line && after.high <= 140, JSON.stringify(after));
  is('its plain sentences are one paragraph', [after.rows, (await lines(P)).length > 1], [1, true]);
  is('how a place is gone into is not said over it', [first.note, after.note], [false, false]);
  await map(P, M.deep);
  await whole(P);
  await turn();
  await P.locator('.bar .back').click();
  await seen(P, 'Kin', '.layouts');
  await P.locator(`[data-map="${M.deep}"]`).click();
  await whole(P);
  is('turned once, it is not said over the next 3D map', (await over()).line, false);
  await P.reload();
  await whole(P);
  is('a reload says it again', (await over()).line, true);
  await P.goto(`${app.base}/?world=${W}&layout=by-links-3d`);
  await drawn();
  const place = await mapper(P, (m, el) => m.screenOf(m.pins().find((p) => p.element === el).id), L.town);
  await P.mouse.dblclick(place.x, place.y);
  check('a double press on a Location with a Map goes in from a layout by links too', await P.waitForFunction((m) => new URL(location.href).searchParams.get('map') === m, M.town, { timeout: 4000 }).then(() => true, () => false), P.url());
  await map(P, M.web);
  await whole(P);
  is('and how it is done is said on the next map that has such a place', (await over()).note, true);
  await wee.close();

  // A name in 3D over the ground's picture has a solid edge, in the dark and, on the web, in the light.
  const deep3 = await hosted(world(files()));
  await map(deep3.page, M.deep);
  const dark = await edge(deep3.page, 'Ada', [15, 16, 18], 0.88, RED);
  check('a name in 3D has its edge, in the dark', dark > 25, `${dark} pixels`);
  await deep3.close();
  const now = await serve(DIST, false);
  const NIGHT = [30, 20, 60];
  const ctx = await onTheWeb('light', NIGHT);
  const lit = await ctx.newPage();
  await lit.goto(`${now.base}/?world=${W}&map=${M.deep}`);
  const light = await edge(lit, 'Ada', [250, 249, 245], 0.9, NIGHT);
  check('and in the light, over a dark picture', light > 25, `${light} pixels`);
  is('on the web the page is still as the computer is set', await lit.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(244, 243, 239)');
  await ctx.close();
  now.close();
}

/** What may not be on a page that only looks: a field, a link out, or one of the presses that sign in, make, draw, save or open elsewhere. */
const wayIn = (page) => page.evaluate(() => {
  const at = document.querySelector('input, textarea, [contenteditable], iframe, form, .ow-waymark, .home, .signin, .signout, .new-map, .key-form, .save-map, .board-toggle, .take-off, .link-to, .map-of-location, .zones-press, dialog');
  const out = [...document.querySelectorAll('a[href]')].find((a) => new URL(a.href).origin !== location.origin);
  const said = /sign in|sign-in|onlyworlds\.com|all worlds|write key|this browser|save to|open with/i.exec(document.body.innerText);
  return at?.outerHTML.slice(0, 120) ?? out?.href ?? said?.[0] ?? null;
});

async function presses() {
  const chosen = (n) => async (page) => {
    const p = await mapper(page, (m, p) => m.screenOf(p), `pin:${id(n)}`);
    await page.mouse.click(p.x, p.y);
  };
  const list = (page) => page.locator('.list-toggle').click();
  const fen = async (page) => {
    const p = await mapper(page, (m) => m.pointOf(200, 200, 0));
    await page.mouse.click(p.x, p.y);
  };
  const L3 = `?world=${W}&layout=by-links-3d`;
  const pages = [
    ['the maps', `?world=${W}`],
    ['a map', `?world=${W}&map=${M.web}`],
    ['a map, a Location chosen', `?world=${W}&map=${M.web}`, chosen(100)],
    ['a map, its region chosen', `?world=${W}&map=${M.web}`, fen],
    ['a map, its list', `?world=${W}&map=${M.web}`, list],
    ['a map in another, its picture gone', `?world=${W}&map=${M.town}`, null, { picture: () => ({ state: 'gone' }) }],
    ['a dated plan', `?world=${W}&map=${M.plan}`],
    ['a layout in 3D', `?world=${W}&map=${M.deep}`, list],
    ['a layout by kind', `?world=${W}&map=${M.over}`, chosen(150)],
    ['an element', `?world=${W}&type=character&element=${C.ada}`],
    ['an element on none', `?world=${W}&type=character&element=${C.cy}`, null, { drop: [id(122)] }],
    ['the layout by links', L3, list],
    ['a map in a narrow window', `?world=${W}&map=${M.web}`, chosen(100), { viewport: { width: 420, height: 800 } }],
  ].filter(([name]) => name.includes(process.env.PAGES ?? ''));
  const CONTROLS = '#app button, #app a, #app summary, #app select, #app [role=slider]';
  let pressed = 0;
  for (const [name, address, setup, more = {}] of pages) {
    const { page, host, close } = await hosted(world(files('Salt Coast', { drop: more.drop })), { viewport: more.viewport });
    if (more.picture) host.picture = more.picture;
    const open = async () => {
      await page.goto(`${app.base}/${address}`);
      await page.waitForFunction((l) => (l ? window.__mapper.links3d : document.querySelector('.maps-part .row-meta, .element-maps') || window.__mapper.scene?.complete), address === L3, { timeout: 15000 });
      await quiet(page, 150);
      if (setup) await setup(page);
      await quiet(page, 100);
    };
    await open();
    is(`${name}: no way in`, await wayIn(page), null);
    const count = await page.locator(CONTROLS).count();
    check(`${name}: there is something to press`, count > 0);
    for (let i = 0; i < count; i++) {
      if (i) await open();
      const one = page.locator(CONTROLS).nth(i);
      const said = await one.evaluate((e) => `${e.getAttribute('aria-label') ?? e.textContent}`.trim().slice(0, 40)).catch(() => null);
      if (said === null || !(await one.isVisible())) continue;
      await one.click({ timeout: 2000 }).catch(() => one.evaluate((e) => e.click()));
      pressed++;
      await quiet(page, 200);
      const here = new URL(page.url());
      check(`${name}: “${said}” leads nowhere else`, here.origin === app.base && here.searchParams.get('world') === W && !here.searchParams.has('draft') && !here.searchParams.has('new'), page.url());
      const way = await wayIn(page);
      if (way) is(`${name}: “${said}” brings no way in`, way, null);
    }
    // The keys and the presses on the map itself that write where a map can be written on.
    await open();
    if (await page.locator('canvas').count()) {
      const box = await page.locator('.mapview').boundingBox();
      await page.mouse.dblclick(box.x + 60, box.y + box.height - 160);
      await page.mouse.click(box.x + 80, box.y + box.height - 180, { button: 'right' });
      for (const key of ['Delete', 'Backspace', 'Control+z', 'Control+Shift+z', 'Enter', 'Escape']) await page.keyboard.press(key);
      await quiet(page, 200);
      is(`${name}: no key or press on the map brings a way in`, await wayIn(page), null);
    }
    // A picture dropped on the page starts nothing.
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(8)], 'a.png', { type: 'image/png' }));
      (document.querySelector('canvas') ?? document.body).dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data }));
    });
    is(`${name}: a file dropped brings nothing`, await wayIn(page), null);
    is(`${name}: nothing written, kept, opened or asked for but a picture`, host.errors, []);
    await close();
  }
  if (!process.env.PAGES) check('dozens of presses were made', pressed > 60, String(pressed));
}

/** The page with no host over a played server that has the same world, public; its pictures are of one colour. */
async function onTheWeb(scheme = 'light', picture = RED) {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 }, colorScheme: scheme });
  const rows = {};
  for (const [path, body] of FOLDER) if (path !== 'spatial/map/both.json') (rows[path.split('/')[1]] ??= []).push(Object.fromEntries(Object.entries(body).filter(([k]) => k !== 'image_media_id')));
  await routeKeel(ctx, playedKeel({ worlds: [{ id: W, name: 'Salt Coast', public: true, rows }] }));
  await ctx.route('https://pictures.example/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: png(160, 120, picture) }));
  await ctx.route(/^https:\/\/(media|maps)\.onlyworlds\.com\//, (r) => r.fulfill({ status: 404, body: '' }));
  return ctx;
}

/** What it shows and asks for, at each of its pages. */
async function withNone(base) {
  const ctx = await onTheWeb();
  const page = await ctx.newPage();
  const errors = [];
  let requests = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const plain = (s) => s.replaceAll(base, '').replace(/-[\w-]{8}\.(js|css)/g, '-HASH.$1').replace(/\d\d:\d\d/g, 'HH:MM').replace(/%2C/g, ',');
  // (A picture's own bytes are read twice, once by an address of the page's own that is another each time.)
  page.on('request', (r) => requests.push(`${r.method()} ${r.resourceType()} ${plain(r.url()).replace(/^blob:.*/, 'blob')}`));
  const out = [];
  for (const [name, address, ready] of [
    ['the home', '', () => !!document.querySelector('.home')],
    ['a world', `?world=${W}`, () => /pin/.test(document.querySelector('.maps')?.textContent ?? '')],
    ['a map', `?world=${W}&map=${M.web}`, null],
    ['a plan', `?world=${W}&map=${M.plan}`, null],
    ['a map with no secure address', `?world=${W}&map=${M.unsafe}`, null],
    ['a layout', `?world=${W}&map=${M.deep}`, () => window.__mapper.view3d?.picture],
    ['a layout by kind', `?world=${W}&map=${M.over}`, null],
    ['the layout by links', `?world=${W}&layout=by-links-3d`, () => window.__mapper.links3d && window.__mapper.view3d?.state === 'on'],
    ['an element', `?world=${W}&type=character&element=${C.ada}`, null],
    ['no map', `?world=${W}&map=${id(999)}`, () => /has no map/.test(document.body.textContent)],
    ['no world', `?world=${id(2)}`, () => /could not be opened/.test(document.body.textContent)],
    ['a new map', '?new=picture', () => !!document.querySelector('.drop-page')],
  ]) {
    await page.goto(`${base}/${address}`);
    await page.waitForFunction(ready ?? (() => window.__mapper.scene?.complete), null, { timeout: 15000 }).catch(() => errors.push(`${name} did not come`));
    await quiet(page, 700);
    // The 3D view's code and the map's rows come side by side: which is first is the machine's, so the reads of the
    // world are held in their order, the rest beside them, and an element's classes in one order.
    const read = (r) => r.includes('/api/v2/');
    requests = [...requests.filter(read), ...requests.filter((r) => !read(r)).sort()];
    out.push({ name, html: plain(await page.innerHTML('#app')).replace(/class="([^"]*)"/g, (_, c) => `class="${c.split(' ').sort().join(' ')}"`), requests, bar: await page.evaluate(() => document.querySelector('.bar')?.getBoundingClientRect().height ?? null) });
    requests = [];
  }
  const found = await page.evaluate(() => 'owHost' in window);
  await ctx.close();
  return { out, errors, found };
}

/** Pages that are to look otherwise than on the build before (now 306f28c: the bar over a 3D layout): of these the requests alone are held against it. Emptied when that build is a later one. */
const MEANT = ['a layout', 'the layout by links'];

async function web() {
  const now = await serve(DIST, false);
  const got = await withNone(now.base);
  now.close();
  is('web: no host is on the page', got.found, false);
  is('web: every page came, with no error', got.errors, []);
  const page = (name) => got.out.find((o) => o.name === name);
  check('web: the home has its ways in', /Sign-in works on/.test(page('the home').html) && /New map from a picture/.test(page('the home').html));
  check('web: a world has its way home and Open with', /All worlds/.test(page('a world').html) && /ow-waymark/.test(page('a world').html));
  check('web: a picture is read by fetch', page('a map').requests.includes(`GET fetch ${PIC('isle')}`), page('a map').requests.join(' '));
  check('web: an address that is not secure is said as it was', /This map names a picture that is not on a secure \(https\) address, so it is not drawn\./.test(page('a map with no secure address').html));
  check('web: the reader of a folder is never fetched', got.out.every((o) => !o.requests.some((r) => /\/folder-/.test(r))));
  if (!process.env.BEFORE) return;
  const then = await serve(process.env.BEFORE, false);
  const was = await withNone(then.base);
  then.close();
  for (const [i, o] of got.out.entries()) for (const part of MEANT.includes(o.name) ? ['requests'] : ['requests', 'html', 'bar']) {
    const [a, b] = [o[part], was.out[i][part]];
    if (part === 'bar') {
      is(`web, against the build before: ${o.name}, its bar's height`, a, b);
      continue;
    }
    const n = part === 'html' ? [...b].findIndex((c, k) => c !== a[k]) : b.findIndex((c, k) => c !== a[k]);
    check(`web, against the build before: ${o.name}, its ${part === 'html' ? 'page' : `${b.length} requests`}`, JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a.slice(Math.max(0, n - 40), n + 160))} for ${JSON.stringify(b.slice(Math.max(0, n - 40), n + 160))}`);
  }
}

for (const [name, run] of Object.entries({ opens, pictures, again, looks, presses, web })) {
  if (only && !only.includes(name)) continue;
  const [had, bad, t0] = [checks, fails.length, Date.now()];
  await run().catch((e) => check(`${name} ran to its end`, false, String(e.stack).split('\n').slice(0, 4).join(' ')));
  console.log(`${name}: ${checks - had - (fails.length - bad)} of ${checks - had} checks, ${Math.round((Date.now() - t0) / 1000)} s`);
}
await browser.close();
app.close();
clearTimeout(watchdog);
console.log(`host-tab ${which}: ${checks - fails.length} of ${checks} checks`);
process.exit(fails.length ? 1 : 0);
