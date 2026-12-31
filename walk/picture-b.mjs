// A map from a person's own picture, played: the empty page and what it takes; the map while it is only on
// this computer, drawn on, undone, reloaded, left; the Save, cut at every call and pressed again, given up,
// stopped in every way a screen can meet; the same view as the world's map after it; and the home's list.
// The page is served as https://maps.onlyworlds.com (walk/host.mjs), so Sign in with OnlyWorlds is there and
// comes back; everything else is walk/keel.mjs. No request leaves the machine.
//   npm run build && node walk/picture-b.mjs [chromium|webkit]     (both when neither is named)
// MAPPER_DIST serves another build, SHOW=1 prints every check, PART=drop,cut runs only those parts,
// SHOTS=<folder> also takes the pictures there.
import { chromium, webkit } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { engineOwn, engineOwnError } from './engine-lines.mjs';
import { hostFor } from './host.mjs';
import { playedKeel } from './keel.mjs';
import { island } from './picture-a.mjs';

const PROD = 'https://maps.onlyworlds.com';
const id = (n) => `0197c0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const SIK = id(1);
const TEAM = id(2);
const LONG = id(3);
const LONG_NAME = 'The Long Reach of the Quiet Sea, as the cartographers of Saltmarsh knew it before the flood';
const ISLE = id(10);
const L = { coast: id(40), town: id(41), mill: id(42) };
const C = { ada: id(50), ben: id(51) };
const KEY = 'ow_w_sikowner0000000000000000000000021';
const READ_KEY = 'ow_r_sikowner0000000000000000000000022';
const PIN = '2468';
const CO_PIN = '1357';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DESK = { viewport: { width: 1689, height: 950 } };
const LAPTOP = { viewport: { width: 1366, height: 650 } };
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };

const PNG = island(1200, 800, 1.7);
const PARENT = island(1600, 1000, 3);
/** A name nobody would send by chance. */
const FILE = 'Isle of Mist, zq7x.v2.png';

function makeKeel({ change = null, npWorlds = false } = {}) {
  const pin = (n, type, el, x, y) => ({ id: id(n), name: '', map: ISLE, element_type: type, element_id: el, x, y });
  const spec = {
    worlds: npWorlds ? [] : [
      { id: SIK, name: 'Sikelia', pin: PIN, owner: 'own', rows: {
        map: [{ id: ISLE, name: 'The Isle', width: 1600, height: 1000, image_url: 'https://media.onlyworlds.com/made-up/isle.png' }],
        location: [{ id: L.coast, name: 'East Coast' }, { id: L.town, name: 'Saltmarsh', parent_location: L.coast }, { id: L.mill, name: 'Windy Mill', parent_location: L.coast }],
        character: [{ id: C.ada, name: 'Ada', birthplace: L.town }, { id: C.ben, name: 'Ben' }],
        pin: [pin(100, 'location', L.coast, 1080, 560), pin(101, 'character', C.ada, 500, 500)],
      } },
      { id: LONG, name: LONG_NAME, pin: PIN, owner: 'own', rows: {} },
      { id: TEAM, name: 'Teamhold', owner: 'boss', public: true, members: { own: { role: 'contributor', membership: 'mem-own' }, co: { role: 'co_builder', membership: 'mem-co' }, np: { role: 'co_builder', membership: 'mem-np' } }, rows: { character: [{ id: id(60), name: 'Dee' }] } },
    ],
    keys: {
      [KEY]: { world: SIK, scope: 'write', kind: 'owner', role: 'owner', account: 'own' },
      [READ_KEY]: { world: SIK, scope: 'read', kind: 'owner', role: 'owner', account: 'own' },
    },
    accounts: { own: { pin: PIN }, co: { pin: CO_PIN }, np: { pin: null } },
    cors: { 'access-control-allow-origin': PROD, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' },
  };
  change?.(spec);
  return playedKeel(spec);
}

export async function ownPictureWalk({ browser, which, check: count, dist = 'dist', only = null, shots = null }) {
  if (shots) mkdirSync(shots, { recursive: true });
  const host = hostFor(dist);
  const check = (label, ok, detail = '') => count(`${which} ${label}`, ok, typeof detail === 'string' ? detail : JSON.stringify(detail));
  const part = async (name, fn) => {
    if (only && !only.includes(name)) return;
    try {
      await fn();
    } catch (e) {
      check(`part ${name} ran to its end`, false, String(e?.stack ?? e).split('\n').slice(0, 10).join(' ').slice(0, 1300));
    }
  };

  /** A browser of its own on the played server. `w.keel` may be changed for another; `w.reqs` is every request the page made. */
  async function session(opts = DESK, keelOpts = {}, account = 'own') {
    const w = { keel: makeKeel(keelOpts), reqs: [], errors: [], account, expires: 6 * 3600e3 };
    const ctx = await browser.newContext(opts);
    // Anything not played below goes nowhere.
    await ctx.route('**/*', (r) => r.abort('failed').catch(() => {}));
    await ctx.route('https://media.onlyworlds.com/**', (r) => {
      const at = new URL(r.request().url()).pathname.slice(1);
      const own = w.keel.media.get(at);
      const body = own ? Buffer.from(own.body) : /made-up\//.test(at) && !/cdn-cgi/.test(at) ? PARENT : null;
      return r.fulfill({ status: body ? 200 : 404, contentType: own?.type ?? 'image/png', headers: { 'access-control-allow-origin': '*' }, body: body ?? '' }).catch(() => {});
    });
    const answer = async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      if (u.pathname === '/signin/authorize') {
        const back = `${PROD}/signin/callback?code=c0de&state=${u.searchParams.get('state')}`;
        return route.fulfill({ status: 200, contentType: 'text/html', headers: { 'cache-control': 'no-store' }, body: `<script>location.replace(${JSON.stringify(back)})</script>` });
      }
      if (u.pathname === '/api/v2/auth/token' && req.method() === 'POST') {
        const t = w.keel.newToken(w.account);
        w.token = t.token;
        return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': PROD }, body: JSON.stringify({ token: t.token, token_id: t.id, token_type: 'bearer', expires_at: new Date(Date.now() + w.expires).toISOString(), account: { id: `acc-${w.account}`, username: w.account } }) });
      }
      const upload = u.hostname.startsWith('upload');
      const a = w.keel.handle({ method: req.method(), url: req.url(), headers: req.headers(), body: upload ? req.postDataBuffer() : req.postData() });
      if (a.abort) return route.abort('failed').catch(() => {});
      if (a.hang) return;
      const go = () => route.fulfill({ status: a.status, headers: a.headers, body: a.body }).catch(() => {});
      if (a.until) return void a.until.then(go);
      return a.delayMs ? void setTimeout(go, a.delayMs) : go();
    };
    await ctx.route('https://www.onlyworlds.com/**', answer);
    await ctx.route('https://upload.onlyworlds.com/**', answer);
    await ctx.route(`${PROD}/**`, (r) => {
      const u = new URL(r.request().url());
      const a = host.answer(u.pathname + u.search);
      return r.fulfill({ status: a.status, headers: a.headers, body: a.body }).catch(() => {});
    });
    const watch = (page) => {
      page.on('request', (r) => w.reqs.push({ method: r.method(), url: r.url(), body: r.postDataBuffer(), headers: r.headers() }));
      page.on('pageerror', (e) => engineOwnError(which, e) || w.errors.push(String(e?.stack ?? e)));
      page.on('console', (m) => m.type() === 'error' && !engineOwn(which, m.text()) && !/^Failed to load resource|net::ERR_FAILED|due to access control checks|CORS request did not succeed/.test(m.text()) && w.errors.push(m.text()));
      return page;
    };
    const page = watch(await ctx.newPage());
    return Object.assign(w, { ctx, page, watch });
  }

  // ---- what the page is asked

  const until = (page, fn, arg, ms = 12_000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 40 }).then(() => true, () => false);
  const text = async (page, sel) => ((await page.locator(sel).count()) ? (await page.locator(sel).first().innerText()).trim() : null);
  /** The quiet line's words, also in the moment in which they stand beside the map's name instead (part `moment` holds which is seen when). */
  const savedIn = (page) => page.evaluate(() => document.querySelector('.saved-in')?.textContent ?? null);
  const shown = async (page, sel) => page.locator(sel).first().isVisible().catch(() => false);
  const draft = (page) => page.evaluate(() => window.__mapper?.draft ?? null);
  const kept = (page) => until(page, () => window.__mapper.draft && !window.__mapper.draft.writing);
  const at = (page, x, y) => page.evaluate(([a, b]) => window.__mapper.pointOf(a, b, 0), [x, y]);
  const cam = (page) => page.evaluate(() => window.__mapper.camera);
  const settle = () => sleep(160);
  const press = async (page, x, y, o) => {
    const p = await at(page, x, y);
    await page.mouse.click(p.x, p.y, o);
  };
  const drag = async (page, a, b) => {
    const [p, q] = [await at(page, ...a), await at(page, ...b)];
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(p.x + ((q.x - p.x) * i) / 8, p.y + ((q.y - p.y) * i) / 8);
    await page.mouse.up();
  };
  /** A file dragged over the page and let fall on it, or pasted. */
  const file = (page, how, bytes = PNG, name = FILE, type = 'image/png') => page.evaluate(([kind, b64, n, t]) => {
    const raw = atob(b64);
    const f = new File([Uint8Array.from(raw, (c) => c.charCodeAt(0))], n, { type: t });
    const dt = new DataTransfer();
    dt.items.add(f);
    const on = document.querySelector('.drop-frame') ?? document.body;
    if (kind === 'paste') {
      const e = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'clipboardData', { value: dt });
      return document.body.dispatchEvent(e);
    }
    const e = new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: dt });
    if (!e.dataTransfer) Object.defineProperty(e, 'dataTransfer', { value: dt });
    return on.dispatchEvent(e);
  }, [how, bytes.toString('base64'), name, type]);
  const drawn = (page) => until(page, () => !!window.__mapper.draft && window.__mapper.scene?.complete === true && !document.querySelector('.mapview.arriving'));
  const newFromHome = async (w, name = FILE) => {
    await w.page.goto(`${PROD}/`);
    await w.page.click('.new-from-picture');
    await w.page.waitForSelector('.drop-frame');
    await file(w.page, 'drop', PNG, name);
    await drawn(w.page);
    await sleep(400);
  };
  const sketch = async (page, name, x, y) => {
    await press(page, x, y, { clickCount: 2 });
    await page.waitForSelector('#sketch-name');
    await page.fill('#sketch-name', name);
    await page.press('#sketch-name', 'Enter');
    await settle();
  };
  const zone = async (page, shape, points, name) => {
    await page.click('.draw-press');
    await page.click(`.draw-row[data-shape="${shape}"]`);
    for (const p of points) {
      await press(page, ...p);
      await sleep(30);
    }
    await page.keyboard.press('Enter');
    await page.fill('.zf-name', name);
    await page.click('.zone-add');
    await until(page, () => window.__mapper.tool === null);
    await settle();
  };
  const FEN = [[300, 560], [480, 600], [520, 430], [340, 400]];
  const ROAD = [[640, 260], [760, 330], [900, 300]];
  /** Two sketch elements, a region and a line. */
  const furnish = async (page) => {
    await sketch(page, 'Saltmarsh', 420, 500);
    await sketch(page, 'Windy Mill', 820, 420);
    await zone(page, 'polygon', FEN, 'The Fen');
    await zone(page, 'line', ROAD, 'Salt Road');
    await page.keyboard.press('Escape');
    await kept(page);
  };
  /** Sign in from where the panel offers it, and back. */
  const signIn = async (page, sel = '.save-signin .signin') => {
    await page.click(sel);
    await until(page, () => window.__mapper?.signedIn === true, null, 20_000);
  };
  const useKey = async (page, key = KEY, pin = PIN) => {
    if (!(await shown(page, '.save-dialog #world-key'))) await page.click('.save-key summary');
    await page.fill('.save-dialog #world-key', key);
    await page.click('.save-dialog .open-key');
    if (pin === null) return;
    await page.waitForSelector('.save-dialog #world-pin', { state: 'visible' });
    await page.fill('.save-dialog #world-pin', pin);
    await page.click('.save-dialog .open-pin');
    await page.waitForSelector('.save-sign', { state: 'hidden' });
  };
  const panelRests = (page) => until(page, () => !document.querySelector('.save-dialog') || (!!document.querySelector('.save-acts button') && document.querySelector('.save-step-words')?.hidden !== false), null, 25_000);
  const openPanel = async (page) => {
    if (!(await page.locator('.save-dialog').count())) await page.click('.save-map');
    await page.waitForSelector('.save-dialog');
  };
  const inWorld = (page) => until(page, () => !window.__mapper.draft && !!window.__mapper.board?.on, null, 20_000);
  /** A person's next press: past the moment in which it would be the second half of the last one. */
  const next = async (page, sel, o) => {
    await sleep(520);
    await page.click(sel, o);
  };
  const acts = (page) => page.evaluate(() => [...document.querySelectorAll('.save-dialog .save-acts button, .save-dialog .save-give button')].map((b) => b.textContent));
  /** Everything this browser keeps for the page: the database read whole, and its two storages. */
  const keepsHere = (page) => page.evaluate(async () => {
    const out = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), document.cookie];
    const dbs = indexedDB.databases ? (await indexedDB.databases()).map((d) => d.name) : ['mapper-drafts'];
    for (const name of dbs) {
      const db = await new Promise((ok, no) => Object.assign(indexedDB.open(name), { onsuccess: (e) => ok(e.target.result), onerror: no }));
      for (const s of db.objectStoreNames) {
        const all = await new Promise((ok, no) => Object.assign(db.transaction(s).objectStore(s).getAll(), { onsuccess: (e) => ok(e.target.result), onerror: no }));
        out.push(s, JSON.stringify(all));
      }
      db.close();
    }
    return out.join('\n');
  });
  const shot = async (page, name) => shots && (await page.screenshot({ path: `${shots}/${which}-${name}.png` }));
  /** The map as the world has it: its rows by kind, and each outline in its order. */
  const world = (keel, map, wid = SIK) => {
    const on = (t) => keel.rows(wid, t).filter((r) => r.map === map);
    const markers = on('marker');
    const zones = keel.rows(wid, 'zone').filter((z) => markers.some((m) => m.zone === z.id));
    const outline = (name) => {
      const z = zones.find((k) => k.name === name);
      return markers.filter((m) => m.zone === z?.id).sort((a, b) => a.order - b.order).map((m) => [m.x, m.y]);
    };
    return { maps: keel.rows(wid, 'map').filter((m) => m.id !== ISLE), map: keel.row(wid, 'map', map), pins: on('pin'), markers, zones, outline };
  };
  /** The panel at 1280 wide, and on a page as narrow as a phone; the window is then as it was. */
  const shotWide = async (page, name) => {
    if (!shots) return;
    const was = page.viewportSize();
    for (const [width, height] of [[1280, 800], [390, 844]]) {
      await page.setViewportSize({ width, height });
      await sleep(300);
      await shot(page, `${name}-${width}`);
    }
    await page.setViewportSize(was);
    await sleep(300);
  };
  /** Every sentence and press that can be seen in the panel, in its order. */
  const panelSays = (page) => page.evaluate(() => [...document.querySelectorAll('.save-dialog :is(h2, h3, p, span, label, summary, button)')].filter((e) => e.offsetParent && !e.querySelector('button, span')).map((e) => e.innerText.trim()).filter(Boolean).join('|'));
  /** The panel's filled presses: there is one at most. */
  const strongIn = (page) => page.evaluate(() => {
    const fill = getComputedStyle(document.querySelector('.save-map')).backgroundColor;
    return [...document.querySelectorAll('.save-dialog button')].filter((b) => b.offsetParent && getComputedStyle(b).backgroundColor === fill).map((b) => b.textContent).join();
  });
  const near = (a, b, d = 3) => a.length === b.length && a.every((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]) <= d);
  const calls = (keel) => keel.log.filter((e) => e.m !== 'OPTIONS');
  const writes = (keel) => calls(keel).filter((e) => e.m !== 'GET' && !e.path.startsWith('/account/'));
  /** `furnish`, whole in the world, once: one map, nothing doubled, all where it was drawn. */
  const whole = (keel, was, wid = SIK) => {
    const w = world(keel, was.id, wid);
    const bad = [];
    if (w.maps.length !== 1 || w.map?.name !== was.name || w.map.width !== 1200 || w.map.height !== 800) bad.push(`maps ${JSON.stringify(w.maps.map((m) => [m.name, m.width, m.height]))}`);
    if (!keel.media.has(new URL(w.map?.image_url ?? 'https://x/').pathname.slice(1)) || keel.media.size !== 1) bad.push(`pictures ${[...keel.media.keys()]}`);
    for (const s of was.sketches) {
      const p = w.pins.filter((r) => r.id === s.id);
      const el = p[0] && keel.row(wid, p[0].element_type, p[0].element_id);
      if (p.length !== 1 || p[0].x !== s.x || p[0].y !== s.y || el?.name !== s.name) bad.push(`pin of ${s.name} ${JSON.stringify([p, el])}`);
    }
    if (w.pins.length !== was.sketches.length + was.pins.length) bad.push(`pins ${w.pins.length}`);
    if (w.zones.length !== 2 || w.markers.length !== 7 || !near(w.outline('The Fen'), FEN) || !near(w.outline('Salt Road'), ROAD)) bad.push(`outlines ${JSON.stringify([w.zones.map((z) => z.name), w.outline('The Fen'), w.outline('Salt Road')])}`);
    return bad;
  };

  // drop. The empty page: what it says, what it takes, and what it refuses (points 1 and 2, B1).
  await part('drop', async () => {
    const w = await session();
    const { page } = w;
    await page.goto(`${PROD}/`);
    check('somebody who made no map has nothing kept for one', await page.evaluate(async () => !(await indexedDB.databases()).length));
    check('the home offers a map from a picture to a person with no world and no account', (await text(page, '.new-from-picture')) === 'New map from a picture' && !(await shown(page, '#drafts-h')));
    await page.click('.new-from-picture');
    await page.waitForSelector('.drop-frame');
    const said = await page.evaluate(() => [...document.querySelectorAll('.drop-page > :not(.drop-top, .sr-only) span:not(span span)')].map((e) => e.textContent).filter(Boolean));
    check('the empty page says one sentence, and quietly that the picture stays here, in one frame', said.join('|') === 'Drop a picture here, press to choose one, or paste it.|It stays in this browser until you save it to a world.' && (await page.locator('.drop-frame').count()) === 1, said);
    const links = await page.evaluate(() => {
      const c = getComputedStyle(document.querySelector('.drop-choose'));
      return [document.querySelector('.drop-choose').textContent, c.textDecorationLine, c.color !== getComputedStyle(document.querySelector('.drop-words')).color].join();
    });
    check('choose one looks like a press', links === 'choose one,underline,true', links);
    await shot(page, 'desk-1689-drop-empty');
    const look = () => page.evaluate(() => [...document.querySelectorAll('main, main *')].map((e) => {
      const c = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      return [e.className, r.x, r.y, r.width, r.height, c.backgroundColor, c.borderTopColor, c.boxShadow, c.color].join('|');
    }));
    await page.mouse.move(5, 940);
    const rest = await look();
    await file(page, 'dragenter');
    await file(page, 'dragover');
    const lit = await look();
    await shot(page, 'desk-1689-drop-over');
    const other = lit.filter((l, i) => l !== rest[i]);
    check('a file over the page lights the frame, and nothing else changes or moves', other.length === 1 && other[0].startsWith('drop-frame over') && other[0].split('|').slice(1, 5).join() === rest[lit.indexOf(other[0])].split('|').slice(1, 5).join(), other);
    await file(page, 'dragleave');
    check('it goes out when the file leaves', !(await page.locator('.drop-frame.over').count()));
    await file(page, 'drop', Buffer.from('just words'), 'notes.txt', 'text/plain');
    await until(page, () => document.querySelector('.drop-why')?.textContent);
    check('a file that is no picture says why in the frame, and the frame stays', (await text(page, '.drop-frame .drop-why')) === 'This file is not a picture the mapper can use. Choose a PNG, JPEG, WebP or AVIF picture.' && (await text(page, '.drop-words'))?.startsWith('Drop a picture here'), await text(page, '.drop-frame'));
    await file(page, 'drop', Buffer.concat([PNG.subarray(0, 40), Buffer.alloc(400, 7)]), 'torn.png');
    await until(page, () => /damaged/.test(document.querySelector('.drop-why')?.textContent ?? ''));
    check('so does one that is damaged', /could not be opened/.test((await text(page, '.drop-why')) ?? ''), await text(page, '.drop-why'));
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.drop-frame')]);
    check('a press in the frame chooses a file', !chooser.isMultiple());
    const from = w.reqs.length;
    await chooser.setFiles({ name: FILE, mimeType: 'image/png', buffer: PNG });
    await drawn(page);
    const d = await draft(page);
    check('the picture is on the map, called as its file without the ending', d?.name === 'Isle of Mist, zq7x.v2' && (await page.evaluate(() => window.__mapper.pictures().length)) === 1, d);
    check('the address is the map’s own, and Back does not lead to the empty page again', (await page.evaluate(() => location.search)) === `?draft=${d.id}`, await page.evaluate(() => location.search));
    check('B1 with no world, nothing at all is asked from the drop on', w.reqs.length === from, w.reqs.slice(from).map((r) => r.url));
    await page.goBack();
    await page.waitForSelector('.home-head');
    await page.waitForSelector('.draft-card canvas');
    await page.click('.new-from-picture');
    await page.waitForSelector('.drop-frame');
    await file(page, 'paste', PNG, 'image.png');
    await drawn(page);
    check('a picture is pasted', (await draft(page))?.name === 'image', await draft(page));
    check('drop: no console errors', w.errors.length === 0, w.errors.slice(0, 2));
    await w.ctx.close();
  });

  // still. The picture fades in where it stays: the tools coming round it move nothing (point 2).
  await part('still', async () => {
    const w = await session();
    const { page } = w;
    await page.goto(`${PROD}/`);
    await page.click('.new-from-picture');
    await page.waitForSelector('.drop-frame');
    await page.evaluate(() => {
      window.seen = [];
      const tick = () => {
        const c = window.__mapper.camera;
        const s = document.querySelector('canvas.surface-flat');
        if (c && s) window.seen.push({ cam: [c.cx, c.cy, c.s].join(), bar: document.querySelector('.top')?.getBoundingClientRect().height, o: Number(getComputedStyle(s).opacity) });
        requestAnimationFrame(tick);
      };
      tick();
    });
    await file(page, 'drop');
    await drawn(page);
    await sleep(700);
    const seen = await page.evaluate(() => window.seen);
    check('from its first frame on the picture stands where it stays, and the bar keeps its height', seen.length > 5 && new Set(seen.map((s) => s.cam)).size === 1 && new Set(seen.map((s) => s.bar)).size === 1, [...new Set(seen.map((s) => `${s.cam} ${s.bar}`))]);
    check('it fades in, and is whole at the end', seen[0].o < 0.5 && seen.at(-1).o === 1, [seen[0].o, seen.at(-1).o]);
    await w.ctx.close();
  });

  // draw. The bar, the name, sketch elements, regions and lines, and every one of them undone and done again (points 3 to 5).
  await part('draw', async () => {
    const w = await session();
    const { page } = w;
    await newFromHome(w);
    const from = w.reqs.length;
    check('the bar says where the map is, and Save stands beside it', (await text(page, '.draft-where')) === 'Only in this browser' && (await text(page, '.save-map')) === 'Save to my world' && (await text(page, '.counts')) === 'Nothing on it yet', [await text(page, '.draft-where'), await text(page, '.counts')]);
    const strong = await page.evaluate(() => {
      const accent = getComputedStyle(document.querySelector('.save-map')).backgroundColor;
      return [...document.querySelectorAll('button')].filter((b) => b.offsetParent && getComputedStyle(b).backgroundColor === accent).map((b) => b.textContent);
    });
    check('Save is the one strong press on the screen', strong.join() === 'Save to my world', strong);
    const states = [];
    const mark = async (label) => {
      await kept(page);
      const d = await draft(page);
      states.push({ label, undo: d.undo, s: JSON.stringify([d.name, d.pins, d.sketches, d.zones, d.points, await page.evaluate((zs) => zs, await outlines())]) });
    };
    const outlines = () => page.evaluate(() => window.__mapper.zones().map((z) => window.__mapper.outline(z.element)));
    await mark('new');
    await page.fill('.map-name-edit', 'The Misty Isle');
    await page.press('.map-name-edit', 'Enter');
    await mark('renamed');
    check('the name is changed in place', (await draft(page)).name === 'The Misty Isle' && (await page.title()).startsWith('The Misty Isle ·') && states.at(-1).undo === 'Undo renaming the map', states.at(-1));
    await page.fill('.map-name-edit', '');
    await page.press('.map-name-edit', 'Enter');
    check('an empty name gives the old one back', (await page.inputValue('.map-name-edit')) === 'The Misty Isle' && (await draft(page)).name === 'The Misty Isle');
    await sketch(page, 'Saltmarsh', 420, 500);
    await mark('a sketch element');
    check('a press twice and a name puts a sketch element there', (await draft(page)).sketches[0]?.name === 'Saltmarsh' && near([[(await draft(page)).sketches[0].x, (await draft(page)).sketches[0].y]], [[420, 500]]) && (await text(page, '.counts')) === '1 element', states.at(-1));
    await page.click('.new-sketch');
    await page.waitForSelector('#sketch-name');
    await page.keyboard.type('Windy Mill');
    await page.keyboard.press('Enter');
    await mark('another, by its press');
    await page.fill('#sketch-rename', 'Old Mill');
    await page.press('#sketch-rename', 'Enter');
    await mark('renamed on its card');
    const mill = (await draft(page)).sketches[1];
    await drag(page, [mill.x, mill.y], [820, 420]);
    await mark('moved');
    check('it is renamed on its card and dragged', (await draft(page)).sketches[1].name === 'Old Mill' && near([[(await draft(page)).sketches[1].x, (await draft(page)).sketches[1].y]], [[820, 420]]), (await draft(page)).sketches);
    await page.keyboard.press('Escape');
    await zone(page, 'polygon', FEN, 'The Fen');
    await mark('a region');
    check('a region is drawn, named and its card opens, as on a map in a world', (await text(page, '.zone-card .el-name')) === 'The Fen' && (await text(page, '.zone-card .type')) === 'Region · 4 points' && states.at(-1).undo === 'Undo drawing The Fen', [await text(page, '.zone-card'), states.at(-1).undo]);
    await page.fill('.zf-kind', 'Marsh');
    await page.press('.zf-kind', 'Enter');
    await mark('its kind');
    await page.click('.zone-card .swatch[aria-label]:nth-child(3)');
    await mark('its colour');
    await page.click('.zone-reshape');
    await drag(page, FEN[0], [260, 600]);
    const mid = [(FEN[1][0] + FEN[2][0]) / 2, (FEN[1][1] + FEN[2][1]) / 2];
    await press(page, ...mid);
    await page.click('.tool-done');
    await settle();
    await mark('its outline');
    const fen = (await outlines())[0];
    check('its points are moved and one added, on one Done', fen.points.length === 5 && near([fen.points[0], fen.points[2]], [[260, 600], mid]), fen.points);
    await page.keyboard.press('Escape');
    await zone(page, 'line', ROAD, 'Salt Road');
    await mark('a line');
    await page.click('.zone-delete');
    await until(page, () => !!document.querySelector('.zone-delete-yes'));
    check('Delete asks once, and counts its points', (await text(page, '#zone-delete-q')) === 'Delete Salt Road and its 3 points?', await text(page, '#zone-delete-q'));
    await page.click('.zone-delete-yes');
    await mark('the line deleted');
    await press(page, (await draft(page)).sketches[0].x, (await draft(page)).sketches[0].y);
    await page.click('.delete-sketch');
    await mark('a sketch element deleted');
    const now = () => draft(page).then(async (d) => JSON.stringify([d.name, d.pins, d.sketches, d.zones, d.points, await outlines()]));
    const wrong = [];
    for (let i = states.length - 1; i > 0; i--) {
      if (i % 2) await page.keyboard.press('Control+z');
      else await page.click('.undo');
      await settle();
      if ((await now()) !== states[i - 1].s) wrong.push(`undo of ${states[i].label}`);
    }
    check('Undo takes back every one, by its press and by the keys', wrong.length === 0 && (await draft(page)).undo === null, wrong);
    for (let i = 1; i < states.length; i++) {
      if (i % 2) await page.keyboard.press('Control+Shift+z');
      else await page.click('.redo');
      await settle();
      if ((await now()) !== states[i].s) wrong.push(`redo of ${states[i].label}`);
    }
    check('Redo does every one again', wrong.length === 0 && (await draft(page)).redo === null && states.length === 13, [wrong, states.length]);
    check('B1 none of it asked for anything', w.reqs.length === from, w.reqs.slice(from).map((r) => r.url));
    check('draw: no console errors', w.errors.length === 0, w.errors.slice(0, 2));
    await w.ctx.close();
  });

  // keep. A reload, a sign-in and back; what the computer holds; a store that refuses for a while (B2, ruling 2).
  await part('keep', async () => {
    const w = await session();
    const { page } = w;
    await newFromHome(w);
    await furnish(page);
    const was = await draft(page);
    const same = (d) => JSON.stringify([d.id, d.name, d.sketches, d.zones, d.points, d.pins]) === JSON.stringify([was.id, was.name, was.sketches, was.zones, was.points, was.pins]);
    const outs = () => page.evaluate(() => JSON.stringify(window.__mapper.zones().map((z) => window.__mapper.outline(z.element))));
    const lines = await outs();
    await page.reload();
    await drawn(page);
    check('B2 a reload brings back the map, its picture, names and outlines', same(await draft(page)) && (await outs()) === lines && (await page.evaluate(() => window.__mapper.pictures().length)) === 1, await draft(page));
    await openPanel(page);
    check('with nobody signed in, the panel asks for that and nothing else', (await shown(page, '.save-sign')) && !(await shown(page, '.save-where')) && !(await shown(page, '.save-types')) && !(await shown(page, '.save-will')) && (await acts(page)).join() === 'Cancel', await text(page, '.save-dialog'));
    await signIn(page);
    await drawn(page);
    check('B2 a sign-in comes back to the map as it was, with Save open', same(await draft(page)) && (await outs()) === lines && (await page.locator('.save-dialog').count()) === 1 && (await page.evaluate(() => location.search)) === `?draft=${was.id}`, await page.evaluate(() => location.search));
    // A key pasted and a PIN typed are in the page now, and a token.
    await page.keyboard.press('Escape');
    await page.click('.back');
    await page.waitForSelector('.home-head');
    await page.fill('#world-key', KEY);
    await page.click('.key-form .open-key');
    await page.waitForSelector('#world-pin', { state: 'visible' });
    await page.fill('#world-pin', PIN);
    await page.click('.key-form .open-pin');
    await page.waitForSelector('.world-page .map-row');
    await page.click('.crumb a');
    await page.click('.draft-open');
    await drawn(page);
    await sketch(page, 'Third', 600, 200);
    await kept(page);
    const all = await keepsHere(page);
    check('nothing of a key, a PIN or a token is on the computer', all.includes('Saltmarsh') && ![KEY, w.token, PIN].some((s) => all.includes(s)), [KEY, w.token, PIN].filter((s) => all.includes(s)));
    // The store refuses for a while.
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      window.full = true;
      IDBObjectStore.prototype.put = function (...a) {
        const r = put.apply(this, a);
        if (window.full) this.transaction.abort();
        return r;
      };
    });
    await sketch(page, 'Fourth', 700, 200);
    await until(page, () => !!window.__mapper.draft.notKept);
    check('an act the computer did not keep is said by the bar', /did not let the mapper keep the map\. It is lost/.test((await text(page, '.board-status')) ?? ''), await text(page, '.board-status'));
    await page.click('.back');
    await page.waitForSelector('.leave-dialog');
    check('leaving then asks first', (await text(page, '#leave-words')) === 'This map is only in this tab. If you leave this page now, it is lost.', await text(page, '#leave-words'));
    await page.click('.leave-stay');
    await page.evaluate(() => (window.full = false));
    await page.click('.board-retry');
    await until(page, () => !window.__mapper.draft.notKept);
    check('it goes once the computer has taken the map again', !(await shown(page, '.board-status')) && (await keepsHere(page)).includes('Fourth'));
    check('keep: no console errors', w.errors.length === 0, w.errors.slice(0, 2));
    await w.ctx.close();
  });

  // leave. Nothing drawn or typed goes unasked: Back, another page, the tab, Escape.
  await part('leave', async () => {
    const w = await session();
    const { page } = w;
    await newFromHome(w);
    await page.click('.draw-press');
    await page.click('.draw-row[data-shape="polygon"]');
    for (const p of FEN) await press(page, ...p);
    let asked = null;
    page.on('dialog', (d) => ((asked = d.type()), void d.dismiss().catch(() => {})));
    await page.goBack();
    await page.waitForSelector('.leave-dialog');
    check('Back with a region in hand asks first', /region you are drawing is not saved/.test((await text(page, '#leave-words')) ?? ''), await text(page, '#leave-words'));
    await page.click('.leave-stay');
    await until(page, () => /draft=/.test(location.search));
    check('Stay stays, and the region is still in hand', (await page.evaluate(() => window.__mapper.tool?.points.length)) === 4 && /draft=/.test(await page.evaluate(() => location.search)));
    if (which === 'chromium') {
      await page.evaluate(() => setTimeout(() => location.reload(), 0));
      for (let i = 0; i < 40 && !asked; i++) await sleep(50);
      check('the tab closed or reloaded with it in hand asks too', asked === 'beforeunload', asked);
    }
    await page.keyboard.press('Escape');
    check('Escape asks before it goes', await shown(page, '.discard-ask'));
    await page.click('.discard-no');
    await page.keyboard.press('Enter');
    await page.fill('.zf-name', 'The Fen');
    await page.goBack();
    await page.waitForSelector('.leave-dialog');
    await page.click('.leave-stay');
    await until(page, () => /draft=/.test(location.search));
    await page.click('.zone-add');
    await settle();
    // Typed and not left: kept, however the map is left.
    await page.fill('.map-name-edit', 'Typed, and not left');
    await page.goBack();
    await page.waitForSelector('.draft-card');
    check('a map’s name typed and not left is kept', (await text(page, '.draft-card .wc-name')) === 'Typed, and not left', await text(page, '.draft-card'));
    await page.click('.draft-open');
    await drawn(page);
    await press(page, 420, 500);
    await page.fill('.zone-card .zf-name', 'A fen, typed');
    await page.click('.back');
    await page.waitForSelector('.draft-card');
    await page.click('.draft-open');
    await drawn(page);
    check('so is a region’s', (await draft(page)).zones.join() === 'A fen, typed', (await draft(page)).zones);
    await press(page, 800, 300, { clickCount: 2 });
    await page.fill('#sketch-name', 'Half typed');
    await page.goBack();
    await page.waitForSelector('.draft-card');
    await page.click('.draft-open');
    await drawn(page);
    check('so is a sketch element’s', (await draft(page)).sketches.map((s) => s.name).join() === 'Half typed', (await draft(page)).sketches);
    await press(page, 800, 300);
    await page.fill('#sketch-rename', 'Renamed, not left');
    await page.click('.save-map');
    check('and what is typed counts before Save says what it will write', (await draft(page)).sketches[0].name === 'Renamed, not left', (await draft(page)).sketches);
    await page.keyboard.press('Escape');
    // A file let fall on a map that has its picture changes nothing, and the browser does not open it.
    const stopped = await file(page, 'drop');
    check('a file dropped on an open map is not opened over it', stopped === false && !!(await draft(page)));
    // Another map of the history, by a link: the draft is kept, so nothing is asked.
    await page.click('.back');
    await page.waitForSelector('.home-head');
    check('with all of it kept, leaving asks nothing', (await page.locator('.leave-dialog').count()) === 0);
    check('leave: no console errors', w.errors.length === 0, w.errors.slice(0, 2));
    await w.ctx.close();
  });

  // world. Started in a world: New map's two rows, a Location's card, its elements placed, saved only there (points 1 and 4).
  await part('world', async () => {
    const w = await session();
    const { page, keel } = w;
    await page.goto(`${PROD}/`);
    await signIn(page, '.signin');
    await page.click(`.world-card[data-world="${SIK}"] a`);
    await page.waitForSelector('.new-map-open');
    await page.click('.new-map-open');
    // The second half of a double press never takes what the first brought: a person's next press comes after it.
    await page.click('.new-map-picture');
    check('a double press on New map starts nothing by its second half', !(await page.locator('.drop-frame').count()) && (await shown(page, '.new-map-picture')));
    await sleep(600);
    check('New map offers a picture, and the plan in its own words', (await text(page, '.new-map-picture')) === 'From a picture' && (await text(page, '.new-map-what')) === 'A plan 2000 by 2000, with no picture.' && (await text(page, '.make-map')) === 'Make the map', await text(page, '.new-map'));
    await page.click('.new-map-picture');
    await page.waitForSelector('.drop-frame');
    check('its empty page has the world’s address', (await page.evaluate(() => location.search)) === `?world=${SIK}&new=picture`);
    const from = w.reqs.length;
    await file(page, 'drop');
    await drawn(page);
    await until(page, () => document.querySelectorAll('.board-row').length > 0);
    await page.locator('.board-row', { hasText: 'Ben' }).click();
    await press(page, 700, 500);
    await settle();
    await page.selectOption('#board-type', 'location');
    await until(page, () => [...document.querySelectorAll('.board-row')].some((b) => /Windy Mill/.test(b.textContent)));
    const r = await page.locator('.board-row', { hasText: 'Windy Mill' }).boundingBox();
    const to = await at(page, 300, 300);
    await page.mouse.move(r.x + 30, r.y + 15);
    await page.mouse.down();
    await page.mouse.move(to.x - 40, to.y - 40, { steps: 5 });
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    await settle();
    await kept(page);
    const d = await draft(page);
    check('its elements are placed as on any map: chosen and pressed, or dragged', d.world === SIK && near(d.pins.map((p) => [p.x, p.y]), [[700, 500], [300, 300]]) && d.pins.map((p) => p.element).join() === [C.ben, L.mill].join() && d.undo === 'Undo placing Windy Mill', d);
    check('an element already on it says so, and is not placed twice', /On this map/.test((await page.locator('.board-row', { hasText: 'Windy Mill' }).innerText())));
    // B1, where the page does ask for things: its world's elements, by reads that say nothing of the picture.
    const asked = w.reqs.slice(from);
    const bytes = await page.evaluate(async () => {
      const db = await new Promise((ok) => Object.assign(indexedDB.open('mapper-drafts'), { onsuccess: (e) => ok(e.target.result) }));
      const [p] = await new Promise((ok) => Object.assign(db.transaction('pictures').objectStore('pictures').getAll(), { onsuccess: (e) => ok(e.target.result) }));
      db.close();
      const b = p instanceof Blob ? await p.arrayBuffer() : p.bytes;
      return { size: b.byteLength, head: [...new Uint8Array(b.slice(40, 72))] };
    });
    const tells = asked.filter((q) => {
      const all = `${decodeURIComponent(q.url)} ${JSON.stringify(q.headers)} ${q.body ? q.body.toString('latin1') : ''}`;
      return q.method !== 'GET' || q.body || /zq7x|Isle of Mist/i.test(all) || all.includes(String(bytes.size)) || all.includes(String(PNG.length)) || all.includes(Buffer.from(bytes.head).toString('latin1')) || all.includes(d.id);
    });
    check('B1 between the drop and Save no request holds the picture, its name or its size', asked.length > 0 && bytes.size > 1000 && tells.length === 0, tells.map((t) => `${t.method} ${t.url}`));
    check('a private world: only ids are on the computer, no name of its own', await keepsHere(page).then((all) => all.includes(C.ben) && !/"Ben"|Windy Mill|Sikelia/.test(all)));
    await press(page, 700, 500);
    check('a placed element’s card takes it off, and offers no link: a link is the world’s', (await shown(page, '.take-off')) && !(await page.locator('.link-to').count()), await text(page, '.card'));
    await page.click('.take-off');
    await page.click('.take-off-yes');
    await settle();
    await page.click('.undo');
    await settle();
    check('taken off and undone', (await draft(page)).pins.length === 2);
    // After a reload, signed out: the names cannot be read, and each says how; signed in, they are.
    await page.reload();
    await drawn(page);
    await sleep(400);
    await press(page, 700, 500);
    check('B2 a private world’s element with no sign-in says how its name is read', (await text(page, '.card .el-name')) === 'Character: sign in to read its name', await text(page, '.card'));
    await until(page, () => /private/.test(document.querySelector('.board-list-line')?.textContent ?? ''));
    check('and the list says why it is empty', (await text(page, '.board-list-line'))?.startsWith('This world is private. Sign in, or open it with its key'), await text(page, '.board-list-line'));
    await openPanel(page);
    await signIn(page);
    await drawn(page);
    await until(page, () => window.__mapper.labels.some((l) => l.text === 'Windy Mill'));
    check('B2 signed in, every name stands again', (await page.evaluate(() => window.__mapper.labels.map((l) => l.text).sort().join())) === 'Ben,Windy Mill', await page.evaluate(() => window.__mapper.labels.map((l) => l.text)));
    check('it saves only in its own world: none is asked', !(await shown(page, '.save-where')) && !(await shown(page, '.save-types')) && (await text(page, '.save-will')) === 'Save puts this Map into Sikelia, with 2 elements the world already has.', await text(page, '.save-dialog'));
    await page.click('.save-cancel');
    // A Location's card.
    await page.goto(`${PROD}/`);
    await signIn(page, '.signin');
    await page.click(`.world-card[data-world="${SIK}"] a`);
    await page.click(`.map-row[data-map="${ISLE}"]`);
    await until(page, () => window.__mapper.scene?.complete && !!window.__mapper.board?.on);
    await sleep(300);
    await press(page, 500, 500);
    check('a Character’s card offers no map of it', (await shown(page, '.take-off')) && !(await page.locator('.map-of-location').count()));
    await press(page, 1080, 560);
    await page.click('.map-of-location');
    await page.waitForSelector('.drop-frame');
    await file(page, 'drop');
    await drawn(page);
    const m = await draft(page);
    check('Make a Map of this Location starts a map of it, in the map it was opened from', m.location === L.coast && m.parent === ISLE && m.world === SIK, m);
    check('world: nothing was written', writes(keel).length === 0, writes(keel).map((e) => e.path));
    check('world: no console errors', w.errors.length === 0, w.errors.slice(0, 2));
    await w.ctx.close();
  });

  // save. The steps, in their order and only when needed; what is said; the map in its world, on the same view (points 6 and 7, B3, B5).
  await part('save', async () => {
    const w = await session();
    const { page, keel } = w;
    await page.goto(`${PROD}/`);
    await page.click('.new-from-picture');
    await page.waitForSelector('.drop-frame');
    // A photo with its camera's words in it.
    const jpeg = Buffer.from(await page.evaluate(async () => {
      const c = Object.assign(document.createElement('canvas'), { width: 1200, height: 800 });
      const g = c.getContext('2d');
      g.fillStyle = '#7a9';
      g.fillRect(0, 0, 1200, 800);
      const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg'));
      return [...new Uint8Array(await b.arrayBuffer())];
    }));
    const exif = Buffer.concat([Buffer.from('Exif\0\0MM\0*\0\0\0\b\0\0', 'latin1'), Buffer.from('SPYCAMERA01 N52.22 E4.53', 'latin1')]);
    const head = Buffer.from([0xff, 0xe1, 0, 0]);
    head.writeUInt16BE(exif.length + 2, 2);
    await file(page, 'drop', Buffer.concat([jpeg.subarray(0, 2), head, exif, jpeg.subarray(2)]), 'photo.jpg', 'image/jpeg');
    await drawn(page);
    await sleep(400);
    await furnish(page);
    await openPanel(page);
    await signIn(page);
    await drawn(page);
    await until(page, () => document.querySelectorAll('#save-world option').length > 2);
    const order = await page.evaluate(() => [...document.querySelector('.save-dialog').children].filter((e) => e.offsetParent && !e.hidden).map((e) => e.className || e.tagName));
    check('signed in: which world, what the sketch elements are, then Save', order.join() === 'H2,save-step save-where,save-step save-types,save-acts', order);
    const worlds = await page.evaluate(() => [...document.querySelectorAll('#save-world option')].map((o) => o.textContent));
    check('the worlds are those the person owns or builds, and a new one', worlds.join('|') === ['Choose one', 'Sikelia', LONG_NAME, 'A new world'].join('|'), worlds);
    await page.click('.save-go');
    check('Save with no world chosen asks for one, and sends nothing', (await text(page, '.save-line')) === 'Choose a world.' && writes(keel).length === 0, await text(page, '.save-line'));
    await page.selectOption('#save-world', SIK);
    const types = () => page.evaluate(() => [...document.querySelectorAll('.save-type')].map((s) => s.value).join());
    check('Save is the one strong press of the panel', (await strongIn(page)) === 'Save', await strongIn(page));
    check('Location is offered for all of them at once', (await types()) === 'location,location' && (await page.inputValue('.save-type-all')) === 'location');
    check('B3 the sentence says what is written, and where', (await text(page, '.save-will')) === 'Save puts this Map into Sikelia, with 2 new Locations, 1 region and 1 line.' && (await text(page, '.save-open')) === 'Anyone who has the picture’s address can open it, even when the world is private.', await text(page, '.save-will'));
    await page.locator('.save-type').nth(1).selectOption('institution');
    check('each can be another, and the sentence follows', (await text(page, '.save-will')) === 'Save puts this Map into Sikelia, with 1 new Location, 1 new Institution, 1 region and 1 line.', await text(page, '.save-will'));
    await page.click('.save-cancel');
    await openPanel(page);
    await until(page, () => document.querySelectorAll('.save-type').length === 2);
    check('what was chosen is kept when the panel is closed', (await types()) === 'location,institution' && (await page.inputValue('#save-world')) === SIK, await types());
    await page.click('.save-cancel');
    // Selected, and the view moved: both stay through the save.
    await press(page, 400, 460);
    await page.mouse.move(600, 500);
    await page.mouse.wheel(0, -160);
    await settle();
    const [view, picked] = [await cam(page), await page.evaluate(() => window.__mapper.selection)];
    const was = await draft(page);
    await page.evaluate(() => (document.querySelector('.mapview').dataset.same = 'yes'));
    await openPanel(page);
    await until(page, () => !!document.querySelector('.save-go'));
    // Slow enough to see it run.
    keel.fault({ on: (e) => e.path === '/v1/upload', then: 'slow', delayMs: 700 });
    keel.fault({ on: (e) => e.path === '/bulk/', then: 'slow', delayMs: 500 });
    await page.evaluate(() => {
      window.steps = [];
      new MutationObserver(() => window.steps.push(document.querySelector('.save-step-words')?.textContent)).observe(document.querySelector('.save-step-words'), { childList: true, characterData: true, subtree: true });
    });
    await page.click('.save-go', { clickCount: 2, delay: 5 });
    await page.evaluate(() => document.querySelector('.save-go')?.click());
    // It asks for the PIN: that is the first stop.
    await until(page, () => /PIN/.test(document.querySelector('.save-line')?.textContent ?? ''));
    check('the world’s PIN is asked in the panel, and Give up stands there with what it does', (await text(page, '.save-line')) === 'This world asks for a PIN before it saves.' && (await acts(page)).join() === 'Save with this PIN,Close,Give up' && (await text(page, '.save-stands')) === 'Nothing of this map is known to be in Sikelia.' && /takes the map, its regions and lines and its picture out of Sikelia/.test(await text(page, '#give-up-words')), await text(page, '.save-dialog'));
    await next(page, '.save-cancel');
    await kept(page);
    const freed = await draft(page);
    check('closed at the PIN with nothing sent, the map is as it was and in no world yet', freed.world === null && freed.half === false && JSON.stringify(freed.sketches) === JSON.stringify(was.sketches) && writes(keel).every((e) => e.path === '/media/ticket'), freed);
    await openPanel(page);
    await until(page, () => !!document.querySelector('.save-go') && document.querySelector('#save-world').value !== '');
    check('opened again, the world picked before is still picked', (await page.inputValue('#save-world')) === SIK);
    await next(page, '.save-go');
    await until(page, () => /PIN/.test(document.querySelector('.save-line')?.textContent ?? ''));
    await page.fill('#save-pin', '1111');
    await next(page, '.save-with-pin');
    await panelRests(page);
    check('a wrong PIN says so', (await text(page, '.save-line')) === 'That PIN is not right. Type it again.' && (await page.inputValue('#save-pin')) === '', await text(page, '.save-line'));
    await page.fill('#save-pin', PIN);
    // The very same press twice over, before the page has drawn anything of the first.
    await sleep(520);
    await page.evaluate(() => {
      const b = document.querySelector('.save-with-pin');
      b.click();
      b.click();
    });
    await until(page, () => /picture/.test(document.querySelector('.save-step-words')?.textContent ?? ''));
    check('while it runs, its step and how far, and no other press', (await text(page, '.save-step-words')) === 'Step 1 of 3: sending the picture.' && (await shown(page, '.save-progress')) && (await acts(page)).length === 0, [await text(page, '.save-step-words'), await acts(page)]);
    await page.evaluate(() => {
      window.shut = 0;
      document.querySelector('.save-dialog').addEventListener('close', () => window.shut++);
    });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+z');
    check('Escape does not close it, not for a moment, and no act is taken on the map', (await page.evaluate(() => window.shut)) === 0 && (await page.locator('.save-dialog[open]').count()) === 1 && JSON.stringify((await draft(page))?.zones) === JSON.stringify(was.zones), await draft(page));
    check('it is saved', await inWorld(page), await text(page, '.save-dialog'));
    await sleep(300);
    const steps = await page.evaluate(() => [...new Set(window.steps)]);
    check('it said each step', ['Step 1 of 3: sending the picture.', 'Step 2 of 3: sending the map, 14 of 14.', 'Step 3 of 3: reading the map back.'].every((s) => steps.includes(s)), steps);
    const bad = whole(keel, was);
    check('one map is in the world, whole, each thing once and where it was drawn', bad.length === 0, bad);
    check('its elements are what was chosen', keel.rows(SIK, 'institution').map((r) => r.name).join() === 'Windy Mill' && keel.rows(SIK, 'location').filter((r) => r.name === 'Saltmarsh').length === 2);
    const n = (p) => calls(keel).filter((e) => e.path === p && e.m === 'POST').length;
    check('Save pressed twice is one save', n('/v1/upload') === 1 && n('/bulk/') === 1, [n('/media/ticket'), n('/v1/upload'), n('/bulk/')]);
    const sent = Buffer.from([...keel.media.values()][0].body);
    check('B5 the picture sent has none of the camera’s words', !/SPYCAMERA|Exif|E4\.53/.test(sent.toString('latin1')) && sent.length > 500, sent.length);
    check('B1 the file’s name is nowhere in what was sent', !w.reqs.some((q) => /photo\.jpg/.test(`${q.url} ${q.body?.toString('latin1') ?? ''}`)));
    // Point 7.
    const after = await page.evaluate(() => ({ same: document.querySelector('.mapview').dataset.same, search: location.search, sel: window.__mapper.selection, name: document.querySelector('.map-name').textContent }));
    check('the bar says where it is, and the address is the world’s', (await savedIn(page)) === 'Saved in Sikelia' && after.search === `?world=${SIK}&map=${was.id}` && after.name === 'photo' && !(await page.locator('.save-map').count()), [await text(page, '.quiet-row'), after]);
    check('the view did not move, the map was not drawn anew, and the selection is kept', after.same === 'yes' && JSON.stringify(await cam(page)) === JSON.stringify(view) && after.sel.join() === picked.join() && picked.length === 1 && (await text(page, '.zone-card .el-name'))?.startsWith('The Fen'), [after, view, await cam(page), picked]);
    check('nothing of it is left on the computer', !(await keepsHere(page)).includes(was.id));
    const before = writes(keel).length;
    const s0 = was.sketches[0];
    await page.keyboard.press('Escape');
    await drag(page, [s0.x, s0.y], [s0.x + 100, s0.y + 60]);
    await until(page, () => !window.__mapper.board.queued);
    const p = keel.row(SIK, 'pin', s0.id);
    check('an act on it saves, as on any other map', writes(keel).length === before + 1 && near([[p.x, p.y]], [[s0.x + 100, s0.y + 60]]) && (await page.evaluate(() => window.__mapper.board.undo)) === `Undo moving Saltmarsh back to ${s0.x}, ${s0.y}`, [p, await page.evaluate(() => window.__mapper.board)]);
    await page.goBack();
    await page.waitForSelector('.home-head');
    check('Back leads where the map was started from', !(await page.locator('.draft-card').count()));
    check('save: no console errors', w.errors.length === 0, w.errors.slice(0, 2));
    await w.ctx.close();
  });

  // moment. The points fill one after the other, beside the words; nothing waits for it (the look's third point).
  await part('moment', async () => {
    for (const still of [false, true]) {
      const w = await session({ ...DESK, reducedMotion: still ? 'reduce' : 'no-preference' });
      const { page } = w;
      const how = still ? 'with less motion' : 'with motion';
      await newFromHome(w, 'Moment.png');
      for (const [i, n] of ['One', 'Two', 'Three', 'Four', 'Five'].entries()) await sketch(page, n, 300 + 120 * i, 400);
      await page.keyboard.press('Escape');
      await kept(page);
      const ids = (await draft(page)).sketches.map((k) => k.id);
      await openPanel(page);
      await useKey(page);
      await until(page, () => !!document.querySelector('.save-go'));
      // Every frame from the save on: which points are hollow, what stands beside the name, how high the bar is, where the map is.
      await page.evaluate((press) => {
        window.frames_ = [];
        const tick = () => {
          const m = window.__mapper;
          if (m.board?.on) {
            const top = document.querySelector('.top').getBoundingClientRect();
            const hollow = m.hollow;
            window.frames_.push({ t: performance.now(), hollow: hollow.length, order: hollow.join(), by: document.querySelector('.kind').textContent, bar: top.height, cam: JSON.stringify(m.camera), quiet: getComputedStyle(document.querySelector('.saved-in')).visibility });
            // A press on the last point, while it is still hollow.
            if (window.frames_.length === 2 && press) {
              const at = m.screenOf(m.pins().at(-1).id);
              window.pressed = { hollow: hollow.length };
              const c = document.querySelector('canvas.surface-flat');
              for (const type of ['pointerdown', 'pointerup']) c.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: at.x, clientY: at.y, pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0, buttons: type === 'pointerdown' ? 1 : 0 }));
              window.pressed.selected = m.selection.length;
            }
          }
          if (!window.frames_.length || performance.now() - window.frames_[0].t < 1600) requestAnimationFrame(tick);
          else window.over = true;
        };
        tick();
      }, !still);
      await next(page, '.save-go');
      await until(page, () => !!document.querySelector('#save-pin')?.offsetParent || window.over, null, 20_000);
      if (await shown(page, '#save-pin')) {
        await page.fill('#save-pin', PIN);
        await next(page, '.save-with-pin');
      }
      await until(page, () => window.over, null, 20_000);
      const f = await page.evaluate(() => window.frames_);
      const seen = [...new Set(f.map((x) => x.hollow))];
      const spoke = f.filter((x) => x.by === '\u2713 Saved in Sikelia');
      const long = spoke.length ? spoke.at(-1).t - spoke[0].t : 0;
      if (still) check(`the moment ${how}: the points are simply filled`, seen.join() === '0', seen);
      else {
        const ends = f.find((x) => x.hollow === 0);
        check(`the moment ${how}: the points fill one after the other, in under a second`, seen[0] >= 4 && seen.every((n, i) => !i || n < seen[i - 1]) && seen.length >= 4 && seen.at(-1) === 0 && ends.t - f[0].t < 1000, [seen, ends && ends.t - f[0].t]);
        check(`the moment ${how}: a press during it is taken`, await page.evaluate(() => window.pressed.hollow > 0 && window.pressed.selected === 1 && window.__mapper.selection.length === 1), await page.evaluate(() => window.pressed));
      }
      check(`the moment ${how}: Saved in stands beside the name with a tick, then in the quiet line alone`, long > 600 && long < 1100 && spoke[0].quiet === 'hidden' && f.at(-1).by === 'a picture' && f.at(-1).quiet === 'visible' && (await text(page, '.saved-in')) === 'Saved in Sikelia', [long, f.at(-1)]);
      check(`the moment ${how}: the bar keeps its height, and the map does not move`, new Set(f.map((x) => x.bar)).size === 1 && new Set(f.map((x) => x.cam)).size === 1, [...new Set(f.map((x) => `${x.bar} ${x.cam}`))]);
      const rims = await page.evaluate((k) => k.every((i) => window.__mapper.pins().some((p) => p.id === `pin:${i}`)), ids);
      check(`the moment ${how}: every one of them is on the map`, rims && w.errors.length === 0, w.errors);
      await w.ctx.close();
    }
  });

  // new. A world made for the map: once, its PIN, its answer lost.
  await part('new', async () => {
    const w = await session(DESK, { npWorlds: true }, 'np');
    const { page, keel } = w;
    await newFromHome(w);
    await furnish(page);
    const was = await draft(page);
    await openPanel(page);
    await signIn(page);
    await drawn(page);
    await until(page, () => document.querySelectorAll('#save-world option').length === 1);
    check('a person with no world is offered a new one', (await page.inputValue('#save-world')) === 'new' && (await shown(page, '#save-world-name')), await text(page, '.save-dialog'));
    await page.click('.save-go');
    check('it wants a name', (await text(page, '.save-line')) === 'Name the new world.', await text(page, '.save-line'));
    await page.fill('#save-world-name', 'Marshland');
    check('the sentence names it', (await text(page, '.save-will'))?.startsWith('Save puts this Map into Marshland, with 2 new Locations'), await text(page, '.save-will'));
    await page.click('.save-go');
    await until(page, () => !!document.querySelector('#save-pin')?.offsetParent);
    check('an account’s first world asks for a new PIN, and says what it is for', /4 digits/.test((await text(page, '.save-pin label')) ?? '') && keel.worlds.size === 0, await text(page, '.save-dialog'));
    await page.fill('#save-pin', '12');
    await next(page, '.save-go');
    await panelRests(page);
    check('one that is none is said', (await text(page, '.save-line')) === 'Type 4 digits, from 1000 to 9999.' && keel.worlds.size === 0, await text(page, '.save-line'));
    keel.fault({ on: (e) => e.m === 'POST' && /\/account\/worlds\/?$/.test(e.path), then: 'lose' });
    await page.fill('#save-pin', '4321');
    await next(page, '.save-go');
    await panelRests(page);
    check('its answer lost: the panel says it is looked for first', keel.worlds.size === 1 && /not known whether the world was made/.test((await text(page, '.save-line')) ?? ''), await text(page, '.save-line'));
    check('and asks for no PIN a second time', !(await shown(page, '#save-pin')));
    await next(page, '.save-go', { clickCount: 2, delay: 5 });
    const ok = await inWorld(page);
    const wid = [...keel.worlds.keys()][0];
    check('pressed again there is one world, and the map is in it', ok && keel.worlds.size === 1 && whole(keel, was, wid).length === 0 && (await savedIn(page)) === 'Saved in Marshland', [ok, keel.worlds.size, ok && whole(keel, was, wid), await text(page, '.save-dialog')]);

    // Its answer lost, and then another name typed: the first may be there too, and that is said.
    w.account = 'own';
    w.keel = makeKeel();
    await newFromHome(w, 'Two names.png');
    await openPanel(page);
    await signIn(page);
    await drawn(page);
    await until(page, () => document.querySelectorAll('#save-world option').length > 2);
    await page.selectOption('#save-world', 'new');
    await page.fill('#save-world-name', 'Marshland');
    const creates = () => w.keel.log.filter((e) => e.m === 'POST' && /\/account\/worlds\/?$/.test(e.path));
    w.keel.fault({ on: (e) => e.m === 'POST' && /\/account\/worlds\/?$/.test(e.path), then: 'late' });
    await next(page, '.save-go');
    await panelRests(page);
    check('nothing is said of another world while the name is the same', !(await shown(page, '.save-also')));
    await page.fill('#save-world-name', 'Marshlands');
    await page.selectOption('#save-world', SIK);
    await page.selectOption('#save-world', 'new');
    check('another name: the first may have been made too', (await text(page, '.save-also')) === 'A world called Marshland may have been made too.', await text(page, '.save-dialog'));
    await page.fill('#save-world-name', 'Marshland');
    await next(page, '.save-go');
    await until(page, () => !!document.querySelector('#save-pin')?.offsetParent || !window.__mapper.draft, null, 20_000);
    w.keel.land();
    const named = [...w.keel.worlds.values()].filter((x) => x.name === 'Marshland').length;
    check('sent again it is the same create, so one carried out late makes no second world', named === 1 && creates().length === 2 && !!creates()[0].idem && creates()[0].idem === creates()[1].idem && creates()[0].body === creates()[1].body, [named, creates().map((e) => [e.idem, e.body])]);
    check('new: no console errors', w.errors.length === 0, w.errors.slice(0, 2));
    await w.ctx.close();
  });

  // cut. A Save cut at each of its calls in turn, its answer lost or never sent, and pressed again (B4).
  await part('cut', async () => {
    const w = await session();
    const { page } = w;
    await newFromHome(w);
    await furnish(page);
    const was = await draft(page);
    const snap = await page.evaluate(() => new Promise((ok) => {
      indexedDB.open('mapper-drafts').onsuccess = (e) => {
        const db = e.target.result;
        const t = db.transaction(['drafts', 'pictures']);
        const out = {};
        for (const s of ['drafts', 'pictures']) t.objectStore(s).getAll().onsuccess = (g) => (out[s] = g.target.result[0]);
        t.oncomplete = async () => {
          db.close();
          const p = out.pictures;
          const b = new Uint8Array(p instanceof Blob ? await p.arrayBuffer() : p.bytes);
          ok({ draft: out.drafts, type: p.type, bytes: [...b] });
        };
      };
    }));
    /** The same map, never saved, in a world that has none. */
    const again = async () => {
      w.keel = makeKeel();
      await page.goto(`${PROD}/signin/none`);
      await page.evaluate((s) => new Promise((ok) => {
        indexedDB.open('mapper-drafts').onsuccess = (e) => {
          const db = e.target.result;
          const t = db.transaction(['drafts', 'pictures'], 'readwrite');
          t.objectStore('drafts').put(s.draft, s.draft.draft.id);
          t.objectStore('pictures').put({ type: s.type, bytes: new Uint8Array(s.bytes).buffer }, s.draft.draft.id);
          t.oncomplete = () => (db.close(), ok());
        };
      }), snap);
      await page.goto(`${PROD}/?draft=${was.id}&save=1`);
      await page.waitForSelector('.save-dialog');
      await useKey(page);
      await until(page, () => !!document.querySelector('.save-go'));
    };
    const cells = [];
    for (const how of ['lose', 'drop']) {
      for (let n = 1; n < 30; n++) {
        await again();
        const { keel } = w;
        let k = 0;
        let cut = null;
        keel.fault({ on: (e) => e.m !== 'OPTIONS' && ++k === n && ((cut = `${e.m} ${e.path}`), true), then: how });
        await page.click('.save-go');
        await until(page, () => (!window.__mapper.draft && !!window.__mapper.board?.on) || (!!document.querySelector('.save-dialog .save-acts button') && document.querySelector('.save-step-words').hidden), null, 25_000);
        const stopped = !!(await draft(page));
        // The calls after the last of the save's own read the world for the page: cut there, the map opens all the same.
        const said = stopped ? { line: await text(page, '.save-line'), stands: await text(page, '.save-stands'), acts: (await acts(page)).join() } : null;
        const bad = [];
        if (stopped) {
          if (said.line !== 'The save was cut off before OnlyWorlds answered. Press Save again: nothing is saved twice.') bad.push(`words ${said.line}`);
          if (said.acts !== 'Save,Close,Give up') bad.push(`presses ${said.acts}`);
          const there = !!keel.row(SIK, 'map', was.id);
          if (there && !/may be in Sikelia already/.test(said.stands)) bad.push(`stands ${said.stands}`);
          await next(page, '.save-go');
        }
        if (!(await inWorld(page))) bad.push(`not saved: ${await text(page, '.save-dialog')}`);
        else {
          await sleep(60);
          bad.push(...whole(keel, was));
          if ((await savedIn(page)) !== 'Saved in Sikelia') bad.push(`bar ${await text(page, '.quiet-row')}`);
        }
        cells.push({ how, n, cut, stopped, bad });
        if (!cut) break;
      }
    }
    const did = cells.filter((c) => c.cut);
    const names = new Set(did.filter((c) => c.stopped).map((c) => c.cut));
    check('B4 a Save cut at each call in turn and pressed again ends in one whole map', did.length > 20 && did.every((c) => !c.bad.length), did.filter((c) => c.bad.length).slice(0, 4));
    check('B4 each kind of call was among them', ['GET /me/', 'POST /media/ticket', 'POST /v1/upload', 'POST /bulk/', 'GET /map/', 'GET /pin/', 'GET /marker/'].every((c) => names.has(c) || names.has(c.replace(/\/$/, ''))), [...names]);
    if (process.env.SHOW) for (const c of cells) console.log(`       ${c.how} ${c.n} ${c.cut ?? 'nothing cut'}${c.stopped ? '' : ' (went on)'}`);
    check('cut: no console errors', w.errors.length === 0, w.errors.slice(0, 2));
    await w.ctx.close();
  });

  // stops. Every other way a save stops: its words, where the map stands, and the press that goes on.
  await part('stops', async () => {
    const w = await session();
    const { page } = w;
    const start = async (o = {}) => {
      w.keel = makeKeel(o);
      await newFromHome(w, 'Stops.png');
      await furnish(page);
      await openPanel(page);
      await useKey(page);
      await until(page, () => !!document.querySelector('.save-go'));
      return draft(page);
    };
    const go = async (sel = '.save-go') => {
      await next(page, sel);
      await panelRests(page);
      await settle();
    };
    const state = async () => ({ line: await text(page, '.save-line'), stands: await text(page, '.save-stands'), acts: (await acts(page)).join() });

    let was = await start();
    // Somebody moves a thing between the two presses.
    w.keel.fault({ on: (e) => e.m === 'GET' && e.path === '/pin/', then: 'drop' });
    await go();
    w.keel.patchDirect(SIK, 'pin', was.sketches[0].id, { x: 11 });
    await go();
    let s = await state();
    check('changed by somebody: said once, with Save, and the thing to be shown', /was changed in Sikelia since, so the map there is not as you drew it/.test(s.line ?? '') && s.acts === 'Show it on the map,Save,Close,Give up', s);
    await page.click('.save-show');
    await settle();
    check('Show it on the map does', (await page.locator('.save-dialog').count()) === 0 && (await page.inputValue('#sketch-rename')) === 'Saltmarsh');
    check('and the bar says that the map is half there', (await text(page, '.draft-where')) === 'Half saved in Sikelia', await text(page, '.draft-where'));
    // An undo now is of the drawing alone: what the save has sent stays known.
    await page.keyboard.press('Escape');
    await page.click('.undo');
    await settle();
    check('Undo after a stop takes back the drawing, never the save’s own record', (await draft(page)).zones.join() === 'The Fen' && (await draft(page)).half === true, await draft(page));
    await page.click('.redo');
    await settle();
    await openPanel(page);
    await until(page, () => !!document.querySelector('.save-go'));
    await go();
    check('Save again leaves theirs as it is, and ends in one map', (await inWorld(page)) && world(w.keel, was.id).maps.length === 1 && w.keel.row(SIK, 'pin', was.sketches[0].id).x === 11 && world(w.keel, was.id).pins.length === 2, [await state(), world(w.keel, was.id).pins]);
    check('and the page says that it did', /changed in Sikelia meanwhile, and is left as it is there/.test((await text(page, '.status')) ?? ''), await text(page, '.status'));

    was = await start();
    w.keel.fault({ on: (e) => e.m === 'GET' && e.path === '/zone/', then: () => void w.keel.deleteDirect(SIK, 'zone', world(w.keel, was.id).zones.find((z) => z.name === 'The Fen').id) });
    await go();
    s = await state();
    check('taken out since: said, and Save puts it back', /taken out of Sikelia since.*Press Save again to put it back/.test(s.line ?? ''), s);
    await go();
    check('put back', (await inWorld(page)) && whole(w.keel, was).length === 0, whole(w.keel, was));

    was = await start({ change: (spec) => (spec.worlds[0].ticketsPerDay = 0) });
    await go();
    s = await state();
    check('a day’s pictures used up: said, and nothing of the map is there', /all the pictures it takes in a day/.test(s.line ?? '') && s.stands === 'Nothing of this map is known to be in Sikelia.', s);
    await page.click('.save-cancel');

    was = await start({ change: (spec) => (spec.worlds[0].imageRoom = 0) });
    await go();
    check('no room on the account is said', /no room left for this picture/.test((await state()).line ?? ''), await state());
    await page.click('.save-cancel');

    // Given up.
    was = await start();
    w.keel.fault({ on: (e) => e.m === 'GET' && e.path === '/zone/', then: 'drop' });
    await go();
    s = await state();
    check('in a stopped panel too, Save alone is strong', (await strongIn(page)) === 'Save', await strongIn(page));
    check('a stop half way says that part of the map may be there', s.stands === 'Part of this map may be in Sikelia already. Save finishes it; Give up takes it out.' && !!w.keel.row(SIK, 'map', was.id), s);
    await next(page, '.save-give-up');
    await until(page, () => /now\. It is still in this browser/.test(document.querySelector('.save-line')?.textContent ?? ''), null, 20_000);
    s = await state();
    const left = world(w.keel, was.id);
    check('Give up takes it out, and names what stays', !left.map && !left.pins.length && !left.markers.length && w.keel.media.size === 0 && w.keel.rows(SIK, 'zone').length === 0 && s.line === 'Nothing of this map is in Sikelia now. It is still in this browser. “Saltmarsh” and “Windy Mill” stay in Sikelia.' && s.acts === 'Save,Cancel', [s, left.pins.length, w.keel.media.size]);
    check('the map is on this computer as it was', JSON.stringify((await draft(page)).sketches.map((k) => k.name)) === JSON.stringify(was.sketches.map((k) => k.name)) && (await text(page, '.draft-where')) === 'Only in this browser');
    await go();
    check('and can be saved after all, with nothing doubled', (await inWorld(page)) && whole(w.keel, was).length === 0 && w.keel.rows(SIK, 'location').filter((l) => l.name === 'Windy Mill').length === 2, whole(w.keel, was));

    // The Location it is of has left the world.
    w.keel = makeKeel();
    await page.goto(`${PROD}/`);
    await page.fill('#world-key', KEY);
    await page.click('.key-form .open-key');
    await page.waitForSelector('#world-pin', { state: 'visible' });
    await page.fill('#world-pin', PIN);
    await page.click('.key-form .open-pin');
    await page.click(`.map-row[data-map="${ISLE}"]`);
    await until(page, () => window.__mapper.scene?.complete && !!window.__mapper.board?.on);
    await sleep(300);
    await press(page, 1080, 560);
    await page.click('.map-of-location');
    await page.waitForSelector('.drop-frame');
    await file(page, 'drop');
    await drawn(page);
    await kept(page);
    was = await draft(page);
    w.keel.deleteDirect(SIK, 'location', L.coast);
    await openPanel(page);
    await go();
    s = await state();
    check('its Location gone: said, with the press that takes it off', /The Location this map belongs to is no longer in Sikelia/.test(s.line ?? '') && s.acts.startsWith('Take it off the map,Save'), s);
    await next(page, '.save-fix');
    await go();
    check('taken off, it saves', (await inWorld(page)) && !w.keel.row(SIK, 'map', was.id).location && w.keel.row(SIK, 'map', was.id).parent_map === ISLE, await state());
    check('and the path over its name leads to the map it lies in', (await text(page, '.path-step')) === 'The Isle', await text(page, '.path'));

    // A key that only reads, and one that ends under the save.
    w.keel = makeKeel();
    await newFromHome(w, 'Keys.png');
    await openPanel(page);
    await useKey(page, READ_KEY, null);
    await until(page, () => /only reads/.test(document.querySelector('.save-dialog .key-form .error')?.textContent ?? ''));
    check('a key that only reads is said to', /only reads/.test((await text(page, '.save-dialog .key-form .error')) ?? '') && writes(w.keel).length === 0, await text(page, '.save-dialog'));
    await useKey(page);
    await until(page, () => !!document.querySelector('.save-go'));
    w.keel.keys[KEY].revoked = true;
    await go();
    s = await state();
    check('a key no longer taken: said, and a way in is asked for again', /did not accept this key/.test(s.line ?? '') && (await shown(page, '.save-sign')), s);
    w.keel.keys[KEY].revoked = false;
    await useKey(page);
    await until(page, () => !!document.querySelector('.save-go'));
    await go();
    check('with a key again it goes on', await inWorld(page), await state());

    // The computer keeps no note of the save.
    was = await start();
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...a) {
        const r = put.apply(this, a);
        this.transaction.abort();
        return r;
      };
    });
    await go();
    s = await state();
    check('a computer that keeps no note of it: asked before anything is sent', /cannot keep a note of what is sent/.test(s.line ?? '') && s.acts.startsWith('Go on,Close') && writes(w.keel).length === 0, s);
    await go('.save-go-on');
    check('Go on does', (await inWorld(page)) && whole(w.keel, was).length === 0, await state());
    check('stops: no console errors', w.errors.length === 0, w.errors.slice(0, 2));
    await w.ctx.close();
  });

  // away. The save goes on after its page is left; the sign-in ends under an open map; another tab.
  await part('away', async () => {
    const w = await session();
    const { page } = w;
    await newFromHome(w);
    await furnish(page);
    const was = await draft(page);
    await openPanel(page);
    await useKey(page);
    await until(page, () => !!document.querySelector('.save-go'));
    w.keel.fault({ on: (e) => e.path === '/v1/upload', then: 'slow', delayMs: 2500 });
    await page.click('.save-go');
    await sleep(300);
    await page.goBack();
    await page.waitForSelector('.leave-dialog');
    check('leaving while it saves asks first', /still being saved/.test((await text(page, '#leave-words')) ?? ''), await text(page, '#leave-words'));
    await page.click('.leave-go');
    await page.waitForSelector('.draft-card');
    check('left, its card says that it is being saved, and offers nothing', (await text(page, '.draft-acts')) === 'It is being saved.', await text(page, '.draft-card'));
    check('it ends in one map all the same, and leaves the list', (await until(page, () => !document.querySelector('.draft-card'), null, 15_000)) && whole(w.keel, was).length === 0, whole(w.keel, was));
    await page.goForward();
    check('the old address leads to the map in its world', await until(page, (m) => location.search.includes(`map=${m}`), was.id), await page.evaluate(() => location.search));

    // Two tabs on one map.
    w.keel = makeKeel();
    await newFromHome(w, 'Two tabs.png');
    await sketch(page, 'One', 300, 300);
    await kept(page);
    const other = w.watch(await w.ctx.newPage());
    await other.goto(page.url());
    await drawn(other);
    await sketch(other, 'Two', 500, 300);
    await kept(other);
    await sketch(page, 'Three', 700, 300);
    await until(page, () => /another tab/.test(document.querySelector('.board-status')?.textContent ?? ''));
    check('a tab that is behind another is told, and takes no more acts', (await shown(page, '.open-again')) && !(await shown(page, '.board-retry')) && (await page.locator('.draw-press').isDisabled()), await text(page, '.board-status'));
    check('and that what was done here since is not kept', (await text(page, '.board-status'))?.startsWith('This map was changed, saved or deleted in another tab. Open it again to go on. Your last change here is not kept.'), await text(page, '.board-status'));
    // Leaving says the same, and no more: the map itself is kept, as the other tab has it.
    await page.click('.back');
    await page.waitForSelector('.leave-dialog');
    check('leaving asks for that change alone', (await text(page, '#leave-words')) === 'Your last change here is not kept.', await text(page, '#leave-words'));
    await page.click('.leave-stay');
    await next(page, '.open-again');
    await page.waitForSelector('.leave-dialog');
    check('Open it again names what goes, and asks', (await text(page, '#leave-words')) === 'The other tab does not have what you did here: placing Three. Opening the map again drops it.' && (await text(page, '.leave-go')) === 'Open it again', await text(page, '.leave-dialog'));
    await page.click('.leave-stay');
    await settle();
    check('Stay leaves it on the screen', (await draft(page)).sketches.length === 2 && (await draft(page)).sketches[1].name === 'Three', (await draft(page)).sketches);
    await next(page, '.open-again');
    await next(page, '.leave-go');
    await until(page, () => window.__mapper.draft?.sketches.length === 2 && !window.__mapper.draft.notKept);
    check('Open it again shows it as the other tab has it', (await draft(page))?.sketches.map((k) => k.name).join() === 'One,Two', await draft(page));
    // The other tab saves it whole; this one, behind it, claims nothing of where it is.
    await openPanel(page);
    await useKey(page);
    await openPanel(other);
    await useKey(other);
    await until(other, () => !!document.querySelector('.save-go'));
    await next(other, '.save-go');
    await inWorld(other);
    await next(page, '.save-go');
    await panelRests(page);
    check('saved by the other tab: said, with Open it again alone, and no word of what is in the world', /another tab/.test((await text(page, '.save-line')) ?? '') && (await acts(page)).join() === 'Open it again,Close' && !(await shown(page, '.save-stands')) && w.keel.rows(SIK, 'map').length === 2, [await text(page, '.save-dialog'), await acts(page)]);
    await other.close();

    // A world still being read for a map that was left: the page that is there by then keeps its own.
    w.keel = makeKeel();
    await page.goto(`${PROD}/`);
    await signIn(page, '.signin');
    await page.click(`.world-card[data-world="${SIK}"] a`);
    await page.click('.new-map-open');
    await next(page, '.new-map-picture');
    await page.waitForSelector('.drop-frame');
    await file(page, 'drop', PNG, 'Slow.png');
    await drawn(page);
    const slow = (await draft(page)).id;
    await page.goto(`${PROD}/`);
    await signIn(page, '.signin');
    const reads = (k) => calls(w.keel).filter((e) => e.path === '/world/' && e.q.includes(k)).length;
    const had = reads(LONG);
    w.keel.fault({ on: (e) => e.path === '/world/' && e.q.includes(SIK), then: 'slow', delayMs: 1500 });
    await page.click(`[data-draft="${slow}"] .draft-open`);
    await drawn(page);
    await page.click('.back');
    await page.click(`.world-card[data-world="${LONG}"] a`);
    await page.waitForSelector('.new-map-open', { timeout: 15_000 });
    await sleep(1800);
    await page.click('.new-map-open');
    await next(page, '.new-map-picture');
    await page.waitForSelector('.drop-frame');
    check('a world read for a map that was left does not take the place of the one open now', reads(LONG) === had + 1 && w.errors.length === 0, [reads(LONG) - had, w.errors]);

    // The sign-in ends under an open map: the map stays, and Save asks for a way in again.
    await newFromHome(w, 'Ends.png');
    await sketch(page, 'One', 300, 300);
    await openPanel(page);
    await signIn(page);
    await drawn(page);
    await until(page, () => document.querySelectorAll('#save-world option').length > 2);
    await page.selectOption('#save-world', SIK);
    w.keel.endToken(w.token);
    await next(page, '.save-go');
    await panelRests(page);
    check('the sign-in ended: the map stays as it is, and the panel asks to sign in again', (await draft(page))?.sketches.length === 1 && (await shown(page, '.save-signin .signin')) && /sign-in ended/i.test((await text(page, '.save-line')) ?? ''), await text(page, '.save-dialog'));
    check('away: no console errors', w.errors.length === 0, w.errors.slice(0, 2));
    await w.ctx.close();
  });

  // list. The home's list: three maps, a half-saved one, one saved whose copy is left, the question before a delete (point 8).
  await part('list', async () => {
    const w = await session();
    const { page } = w;
    await newFromHome(w, 'First isle.png');
    await furnish(page);
    await openPanel(page);
    await useKey(page);
    await until(page, () => !!document.querySelector('.save-go'));
    w.keel.fault({ on: (e) => e.m === 'GET' && e.path === '/zone/', then: 'drop' });
    await page.click('.save-go');
    await panelRests(page);
    await page.click('.save-cancel');
    const first = (await draft(page)).id;
    await page.click('.back');
    await page.waitForSelector('.draft-card');
    // One of a world, by its page.
    await page.goto(`${PROD}/`);
    await signIn(page, '.signin');
    await page.click(`.world-card[data-world="${SIK}"] a`);
    await page.click('.new-map-open');
    await sleep(600);
    await page.click('.new-map-picture');
    await page.waitForSelector('.drop-frame');
    await file(page, 'drop', PNG, 'Second isle.png');
    await drawn(page);
    const second = (await draft(page)).id;
    await newFromHome(w, 'Third isle.png');
    const third = (await draft(page)).id;
    // The second is saved, and its copy could not be deleted: marked as done.
    await page.evaluate((k) => new Promise((ok) => {
      indexedDB.open('mapper-drafts').onsuccess = (e) => {
        const db = e.target.result;
        const t = db.transaction('drafts', 'readwrite');
        const s = t.objectStore('drafts');
        s.get(k).onsuccess = (g) => {
          const row = g.target.result;
          row.draft.save = { world: row.draft.world.id, picture: { sent: true, url: null }, sent: {}, done: true };
          s.put(row, k);
        };
        t.oncomplete = () => (db.close(), ok());
      };
    }), second);
    await page.goto(`${PROD}/`);
    const drew = await until(page, () => document.querySelectorAll('.draft-card canvas').length === 3);
    // Read off the canvas: a card whose picture could not be read keeps its ring, and one drawn empty has a single colour.
    const colours = await page.evaluate(() => [...document.querySelectorAll('.draft-card canvas')].map((c) => {
      const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      const seen = new Set();
      for (let i = 0; i < data.length; i += 4 * 97) if (data[i + 3] === 255) seen.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
      return seen.size;
    }));
    check('the small picture is really drawn on every card', drew && colours.length === 3 && colours.every((n) => n > 5), [drew, colours]);
    const card = (k) => page.evaluate((x) => [...document.querySelectorAll(`[data-draft="${x}"] :is(.wc-name, .wc-role, .wc-maps, button)`)].map((e) => e.innerText).join(' | '), k);
    await shot(page, 'desk-1689-home-three');
    const cards = [await card(third), await card(second), await card(first)];
    check('each says its name, when it was changed, and its world', (await text(page, '#drafts-h')) === 'In this browser' && /^Third isle \| Changed today at \d\d:\d\d \| Open \| Delete from this browser$/.test(cards[0]), cards);
    check('a half-saved map says so', /Half saved in .*Open it to finish/.test(cards[2]) && /\| Open \|/.test(cards[2]), cards[2]);
    check('signed out, one that is saved names no private world: its map there, and the copy to delete', /^Second isle \| Saved in a world of yours\. \| Changed today at \d\d:\d\d \| Open it there \| Delete this copy$/.test(cards[1]), cards[1]);
    const sort = await page.evaluate(() => {
      const [h, s, g] = ['.demos h2', '.demos .sort', '.demos .wgrid'].map((q) => document.querySelector(q).getBoundingClientRect());
      return { line: Math.abs(h.y + h.height / 2 - (s.y + s.height / 2)), right: s.right - g.right, under: g.top - s.bottom, bars: document.querySelectorAll('.sort').length };
    });
    check('the sort stands on the line of the heading it sorts, at its right', sort.line < 4 && Math.abs(sort.right) < 2 && sort.under >= 0 && sort.bars === 1, sort);
    const order = await page.evaluate(() => [...document.querySelectorAll('.draft-card')].map((c) => c.dataset.draft));
    check('the last changed first', order[0] === third && order.length === 3, order);
    // Its own press there, signed out: the map's address, where the page asks for a way in.
    await page.click(`[data-draft="${second}"] .draft-there`);
    await until(page, () => /Sign in to open this world/.test(document.querySelector('h1')?.textContent ?? ''));
    check('Open it there goes to the map’s address, which asks for the sign-in or the key', (await page.evaluate(() => location.search)) === `?world=${SIK}&map=${second}` && (await shown(page, '.signin')) && (await shown(page, '#world-key')), await page.evaluate(() => location.search));
    await page.goto(`${PROD}/`);
    await signIn(page, '.signin');
    await until(page, () => /Sikelia/.test([...document.querySelectorAll('.draft-card .wc-role')].map((e) => e.textContent).join()));
    check('signed in, the cards name the world, and nothing of its name is kept', /Saved in Sikelia\./.test(await card(second)) && /Half saved in Sikelia\. Open it to finish\./.test(await card(first)) && !(await keepsHere(page)).includes('Sikelia'), [await card(second), await card(first)]);
    await until(page, () => document.querySelectorAll('.draft-card canvas').length === 3);
    await shot(page, 'desk-1689-home-signed-in');
    await page.goto(`${PROD}/`);
    await until(page, () => document.querySelectorAll('.draft-card canvas').length === 3);
    await page.click(`[data-draft="${third}"] .draft-delete`);
    check('Delete asks once, and says what is lost', (await text(page, '.draft-ask p')) === 'Delete “Third isle” from this browser? It is in no world, so it cannot be brought back.', await text(page, '.draft-ask'));
    await page.keyboard.press('Escape');
    check('Escape is no', !(await page.locator('.draft-ask').count()) && (await page.locator('.draft-card').count()) === 3);
    await next(page, `[data-draft="${third}"] .draft-delete`);
    await next(page, '.draft-delete-yes');
    await until(page, () => document.querySelectorAll('.draft-card').length === 2);
    check('Delete deletes that one, its picture too', !(await keepsHere(page)).includes(third));
    await page.goto(`${PROD}/?draft=${third}`);
    await until(page, () => /not in this browser/.test(document.querySelector('.status-page')?.textContent ?? ''));
    check('its address says that it is not here, and leads home', /This map is not in this browser/.test((await text(page, '.status-page')) ?? '') && (await page.locator('.status-page a').count()) === 1, await text(page, '.status-page'));
    await page.goto(`${PROD}/?draft=${second}`);
    await until(page, () => /Saved in/.test(document.querySelector('.status-page')?.textContent ?? ''));
    check('the saved one’s address offers its map in the world, and the delete', (await page.locator('.status-page a').count()) === 1 && (await text(page, '.status-page button')) === 'Delete this copy', await text(page, '.status-page'));
    check('list: no console errors', w.errors.length === 0, w.errors.slice(0, 2));
    await w.ctx.close();
  });

  // tied. A map belongs to a world once something of it may be there, never by a choice in the panel; and there is a way out of that.
  await part('tied', async () => {
    const w = await session();
    const { page } = w;
    const worldsAsked = async () => {
      await until(page, () => document.querySelectorAll('#save-world option').length > 2);
      return (await shown(page, '.save-where')) && page.evaluate(() => [...document.querySelectorAll('#save-world option')].map((o) => o.value).filter(Boolean).length);
    };
    await newFromHome(w, 'Tied.png');
    await furnish(page);
    const was = await draft(page);
    await openPanel(page);
    await signIn(page);
    await drawn(page);
    await worldsAsked();
    await page.selectOption('#save-world', SIK);
    await next(page, '.save-go');
    await panelRests(page);
    check('stopped at the PIN with nothing sent', (await shown(page, '#save-pin')) && writes(w.keel).filter((e) => e.path !== '/media/ticket').length === 0 && w.keel.media.size === 0, await text(page, '.save-dialog'));
    await page.click('.save-cancel');
    await openPanel(page);
    check('closed, every world can be chosen', (await worldsAsked()) >= 3, await text(page, '.save-dialog'));
    // The page goes away with the panel at its PIN: the choice was written down by then.
    await page.selectOption('#save-world', SIK);
    await next(page, '.save-go');
    await panelRests(page);
    for (const how of ['a reload', 'a closed tab']) {
      const at = how === 'a reload' ? page : w.watch(await w.ctx.newPage());
      if (at === page) await page.reload();
      else await at.goto(page.url());
      await drawn(at);
      await openPanel(at);
      await signIn(at);
      await drawn(at);
      await until(at, () => document.querySelectorAll('#save-world option').length > 2);
      check(`after ${how} too`, (await shown(at, '.save-where')) && !(await shown(at, '.save-let-go')), await text(at, '.save-dialog'));
      if (at !== page) await at.close();
    }
    await page.selectOption('#save-world', LONG);
    await next(page, '.save-go');
    await panelRests(page);
    await page.fill('#save-pin', PIN);
    await next(page, '.save-with-pin');
    check('and it is saved in the other', (await inWorld(page)) && whole(w.keel, was, LONG).length === 0 && !w.keel.row(SIK, 'map', was.id), whole(w.keel, was, LONG));

    // Refused, or given up, and then the page loaded again: nothing of it is there, so it can go anywhere.
    for (const how of ['a refusal', 'a give up']) {
      w.keel = makeKeel({ change: (spec) => how === 'a refusal' && (spec.worlds[0].imageRoom = 0) });
      await newFromHome(w, `After ${how}.png`);
      await sketch(page, 'One', 300, 300);
      await openPanel(page);
      await signIn(page);
      await drawn(page);
      await worldsAsked();
      await page.selectOption('#save-world', SIK);
      await next(page, '.save-go');
      await panelRests(page);
      if (how === 'a give up') w.keel.fault({ on: (e) => e.m === 'GET' && e.path === '/pin/', then: 'drop' });
      await page.fill('#save-pin', PIN);
      await next(page, '.save-with-pin');
      await panelRests(page);
      const said = [await text(page, '.save-line')];
      if (how === 'a give up') {
        said.push(w.keel.rows(SIK, 'map').length);
        await next(page, '.save-give-up');
        await until(page, () => /Nothing of this map is in Sikelia now/.test(document.querySelector('.save-line')?.textContent ?? ''), null, 20_000);
        said.push(await text(page, '.save-line'));
      }
      await page.reload();
      await drawn(page);
      await openPanel(page);
      await signIn(page);
      await drawn(page);
      const n = await worldsAsked();
      check(`after ${how} and a reload every world can be chosen`, (how === 'a refusal' ? /no room left/.test(said[0] ?? '') : said[1] === 2 && /Nothing of this map/.test(said[2] ?? '')) && n >= 3 && !(await shown(page, '.save-let-go')), [said, n, await text(page, '.save-dialog')]);
    }

    // Half saved, and its world is then deleted: the way out stands in the same panel.
    w.keel = makeKeel();
    await newFromHome(w, 'World gone.png');
    await sketch(page, 'One', 300, 300);
    await openPanel(page);
    await signIn(page);
    await drawn(page);
    await worldsAsked();
    await page.selectOption('#save-world', SIK);
    await next(page, '.save-go');
    await panelRests(page);
    await page.fill('#save-pin', PIN);
    w.keel.fault({ on: (e) => e.m === 'GET' && e.path === '/pin/', then: 'drop' });
    await next(page, '.save-with-pin');
    await panelRests(page);
    w.keel.worlds.delete(SIK);
    await next(page, '.save-go');
    await panelRests(page);
    check('its world deleted: said, with the way out beside it', /World not found/.test((await text(page, '.save-line')) ?? '') && (await acts(page)).includes('Let go of this world'), [await text(page, '.save-line'), await acts(page)]);
    await w.ctx.close();

    // Half saved in a world this person is then taken out of.
    const c = await session(DESK, {}, 'co');
    const q = c.page;
    await q.goto(`${PROD}/`);
    await signIn(q, '.signin');
    await q.click(`.world-card[data-world="${TEAM}"] a`);
    await q.click('.new-map-open');
    await next(q, '.new-map-picture');
    await q.waitForSelector('.drop-frame');
    await file(q, 'drop', PNG, 'Lost way.png');
    await drawn(q);
    await until(q, () => document.querySelectorAll('.board-row').length > 0);
    await q.locator('.board-row', { hasText: 'Dee' }).click();
    await press(q, 700, 200);
    await settle();
    await q.keyboard.press('Escape');
    await furnish(q);
    const half = await draft(q);
    await openPanel(q);
    check('a map with something of its world on it is asked for no other', !(await shown(q, '.save-where')) && !(await shown(q, '.save-let-go')), await text(q, '.save-dialog'));
    c.keel.fault({ on: (e) => e.m === 'GET' && e.path === '/pin/', then: 'drop' });
    await next(q, '.save-go');
    await panelRests(q);
    if (await shown(q, '#save-pin')) {
      await q.fill('#save-pin', CO_PIN);
      await next(q, '.save-with-pin');
      await panelRests(q);
    }
    check('half saved there', !!c.keel.row(TEAM, 'map', half.id) && /^Half saved in Teamhold/.test((await text(q, '.draft-where')) ?? ''), [await text(q, '.save-dialog'), await text(q, '.draft-where')]);
    delete c.keel.worlds.get(TEAM).members.co;
    await q.reload();
    await drawn(q);
    await openPanel(q);
    check('only signed out, no way out is offered: their world may be well', (await shown(q, '.save-signin')) && !(await shown(q, '.save-let-go')), await acts(q));
    await signIn(q);
    await drawn(q);
    await until(q, () => !!document.querySelector('.save-let-go'));
    const GONE = 'This map belongs to Teamhold, and you can’t save there now. Sign in as its owner or a co-builder, or use its key.';
    const FREE = 'Can’t get back in? Let go of Teamhold, and the map can go to another world.';
    const first = [await text(q, '.save-sign p'), await text(q, '#let-go-words')];
    check('its way in gone: the panel says so, and has a way out', first.join('|') === [GONE, FREE].join('|') && (await acts(q)).join() === 'Cancel,Let go of this world' && !/Save finishes it/.test((await text(q, '.save-stands')) ?? ''), [first, await text(q, '.save-dialog'), await acts(q)]);
    await shotWide(q, 'let-go');
    await next(q, '.save-let-go');
    const ask = await text(q, '.save-let-go-q');
    check('asked once: what they keep first, then what stays there', ask === 'Let go of Teamhold? The map stays in this browser and can go to another world. What was already sent stays in Teamhold and can’t be taken out from here. Dee becomes a sketch element.' && (await acts(q)).join() === 'Let go,Cancel', [ask, await acts(q)]);
    check('and while it asks, the question stands alone', (await panelSays(q)) === `Save to my world|${ask}|Let go|Cancel`, await panelSays(q));
    await shotWide(q, 'let-go-asked-one');
    await next(q, '.save-let-go-no');
    check('Cancel keeps it as it was', (await acts(q)).join() === 'Cancel,Let go of this world' && (await draft(q)).id === half.id && (await text(q, '.save-sign p')) === GONE && (await shown(q, '.save-stands')), [await acts(q), await text(q, '.save-dialog')]);
    await next(q, '.save-let-go');
    await next(q, '.save-let-go-yes');
    await until(q, (i) => window.__mapper.draft && window.__mapper.draft.id !== i, half.id);
    await drawn(q);
    await kept(q);
    const free = await draft(q);
    const near1 = (a, b) => near([a], [b]);
    check('let go: the same drawing, in no world, its placed element a sketch element', !free.world && !free.half && free.pins.length === 0 && free.sketches.map((s) => s.name).sort().join() === 'Dee,Saltmarsh,Windy Mill' && near1(...['x', 'y'].reduce((o, k) => [[...o[0], free.sketches.find((s) => s.name === 'Dee')[k]], [...o[1], half.pins[0][k]]], [[], []])) && free.zones.join() === half.zones.join(), free);
    check('the tied one is gone from this browser, and the address is the new one’s', !(await keepsHere(q)).includes(half.id) && (await q.evaluate(() => location.search)) === `?draft=${free.id}`, await q.evaluate(() => location.search));
    check('nothing there was touched', !!c.keel.row(TEAM, 'map', half.id));
    // Free: it is saved in a new world of their own, under ids nobody holds.
    await openPanel(q);
    await until(q, () => document.querySelectorAll('#save-world option').length > 0);
    await q.selectOption('#save-world', 'new');
    await q.fill('#save-world-name', 'Freehold');
    await next(q, '.save-go');
    await panelRests(q);
    if (await shown(q, '#save-pin')) {
      await q.fill('#save-pin', CO_PIN);
      await next(q, '.save-with-pin');
    }
    const saved = await inWorld(q);
    const wid = [...c.keel.worlds.values()].find((x) => x.name === 'Freehold')?.id;
    check('and it is saved in another world', saved && c.keel.rows(wid, 'map').length === 1 && c.keel.rows(wid, 'pin').length === 3 && c.keel.rows(wid, 'character').map((r) => r.name).join() === 'Dee', [saved, await text(q, '.save-dialog')]);
    check('tied: no console errors', w.errors.length + c.errors.length === 0, [...w.errors, ...c.errors].slice(0, 2));
    await c.ctx.close();

    // Tied by what stands on it alone, nothing sent: three elements of a public world, and one of a private world, whose name this page does not hold.
    for (const how of ['public', 'private']) {
      const t = await session(DESK, { change: (spec) => {
        const team = spec.worlds.find((x) => x.id === TEAM);
        team.public = how === 'public';
        if (how === 'public') team.rows.character.push({ id: id(61), name: 'Fay' }, { id: id(62), name: 'Gus' });
      } }, 'co');
      const p = t.page;
      await p.goto(`${PROD}/`);
      await signIn(p, '.signin');
      await p.click(`.world-card[data-world="${TEAM}"] a`);
      await p.click('.new-map-open');
      await next(p, '.new-map-picture');
      await p.waitForSelector('.drop-frame');
      await file(p, 'drop', PNG, 'Of others.png');
      await drawn(p);
      await until(p, () => document.querySelectorAll('.board-row').length > 0);
      for (const [name, x] of how === 'public' ? [['Dee', 300], ['Fay', 600], ['Gus', 800]] : [['Dee', 300]]) {
        await p.locator('.board-row', { hasText: name }).click();
        await press(p, x, 500);
        await settle();
        await p.keyboard.press('Escape');
      }
      await kept(p);
      delete t.keel.worlds.get(TEAM).members.co;
      await p.reload();
      await drawn(p);
      await openPanel(p);
      await signIn(p);
      await drawn(p);
      await until(p, () => !!document.querySelector('.save-let-go'));
      await next(p, '.save-let-go');
      const q3 = await text(p, '.save-let-go-q');
      check(`let go of a ${how} world with nothing sent: ${how === 'public' ? 'the first is named and the rest counted' : 'an element whose name is not here is said by its type'}`, q3 === (how === 'public' ? 'Let go of Teamhold? The map stays in this browser and can go to another world. Dee and 2 others become sketch elements.' : 'Let go of this world? The map stays in this browser and can go to another world. The Character becomes a sketch element.'), q3);
      await shotWide(p, how === 'public' ? 'let-go-asked-three' : 'let-go-asked-no-name');
      const tiedId = (await draft(p)).id;
      await next(p, '.save-let-go-yes');
      await until(p, (i) => window.__mapper.draft && window.__mapper.draft.id !== i, tiedId);
      await kept(p);
      const names = (await draft(p)).sketches.map((s) => s.name).sort().join();
      check(`and so it goes on, ${how === 'public' ? 'each by its name' : 'with no name of the private world in the browser'}`, how === 'public' ? names === 'Dee,Fay,Gus' : names === 'Character' && !/Dee|Teamhold/.test(await keepsHere(p)), names);
      check(`let go, ${how}: no console errors`, t.errors.length === 0, t.errors.slice(0, 2));
      await t.ctx.close();
    }
  });

  // silent. Save in a tab that does not know yet that another has changed the map, its worlds still to be read.
  await part('silent', async () => {
    const w = await session();
    const { page } = w;
    await newFromHome(w, 'Silent.png');
    await sketch(page, 'One', 300, 300);
    await openPanel(page);
    await signIn(page);
    await drawn(page);
    await until(page, () => document.querySelectorAll('#save-world option').length > 2);
    await page.selectOption('#save-world', SIK);
    const other = w.watch(await w.ctx.newPage());
    await other.goto(page.url());
    await drawn(other);
    await sketch(other, 'Two', 500, 300);
    await kept(other);
    w.keel.fault({ on: (e) => e.path === '/world/', then: 'slow', delayMs: 600 });
    await next(page, '.save-go');
    await panelRests(page);
    const said = [await text(page, '.save-line'), (await acts(page)).join()];
    check('the press says that another tab was there, and what goes on', /^This map was changed, saved or deleted in another tab\. Open it again to go on\./.test(said[0] ?? '') && said[1] === 'Open it again,Close' && !(await shown(page, '.save-stands')) && writes(w.keel).length === 0, said);
    await page.click('.save-cancel');
    check('Save can still be pressed on the map, and says the same', await page.locator('.save-map').isEnabled());
    await next(page, '.save-map');
    await page.waitForSelector('.save-dialog');
    check('and it does', /another tab/.test((await text(page, '.save-line')) ?? '') && (await acts(page)).join() === 'Open it again,Close', [await text(page, '.save-line'), await acts(page)]);
    // Nothing was drawn here since: nothing is asked.
    await next(page, '.save-open-again');
    const asked = [];
    for (let i = 0; i < 20 && (await draft(page))?.sketches.length !== 2; i++) {
      if (await page.locator('.leave-dialog').count()) asked.push(await text(page, '#leave-words'));
      await sleep(50);
    }
    check('with nothing to lose, Open it again asks nothing', !asked.length && (await draft(page))?.sketches.map((k) => k.name).join() === 'One,Two', [asked, (await draft(page))?.sketches]);
    // The home has shown the map since: its save, still running, writes nothing over the other tab’s.
    w.keel = makeKeel();
    await newFromHome(w, 'Looked at.png');
    await sketch(page, 'One', 300, 300);
    await openPanel(page);
    await useKey(page);
    await until(page, () => !!document.querySelector('.save-go'));
    // The picture's answer is held back until the page was left, however long that takes a busy machine.
    let left;
    w.keel.fault({ on: (e) => e.path === '/v1/upload', until: new Promise((r) => (left = r)) });
    const mine = (await draft(page)).id;
    await next(page, '.save-go');
    await until(page, () => /sending the picture/.test(document.querySelector('.save-step-words')?.textContent ?? ''));
    await other.goto(`${PROD}/?draft=${mine}`);
    await drawn(other);
    await sketch(other, 'Two', 500, 300);
    await kept(other);
    await page.goBack();
    await page.waitForSelector('.leave-dialog');
    await page.click('.leave-go');
    await page.waitForSelector(`[data-draft="${mine}"] canvas`);
    left();
    await until(page, (m) => !!document.querySelector(`[data-draft="${m}"] .draft-open`), mine, 15_000);
    check('a save left running does not write over what another tab drew, though its home has shown the map', (await keepsHere(page)).includes('"Two"') && !w.keel.row(SIK, 'map', mine), [(await keepsHere(page)).includes('"Two"'), w.keel.row(SIK, 'map', mine)]);
    await other.close();
    check('silent: no console errors', w.errors.length === 0, w.errors.slice(0, 2));
    await w.ctx.close();
  });

  // nostore. A browser that keeps nothing: what is said, a key used, a held key, and the question before the map goes.
  await part('nostore', async () => {
    const keepsNothing = () => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (...a) {
        const r = put.apply(this, a);
        if (!window.takes) this.transaction.abort();
        return r;
      };
    };
    const w = await session();
    const { page } = w;
    await w.ctx.addInitScript(keepsNothing);
    await newFromHome(w, 'Nowhere.png');
    await furnish(page);
    const was = await draft(page);
    const TAB = 'This map is only in this tab: it goes when the tab is closed.';
    check('the bar says that it is in this tab alone', (await text(page, '.draft-where')) === 'Only in this tab', await text(page, '.draft-where'));
    await openPanel(page);
    const claims = async () => /(stays|is|kept|only) (still )?in this browser|on this computer/i.test((await text(page, 'body')) ?? '');
    const says = await panelSays(page);
    check('so does the panel, once and first, with the key that saves it from here open under it, and nothing says that the browser has it', says.startsWith('Save to my world|This map is only in this tab. A world key saves it from here.|World key|Show|Use this key|') && !(await shown(page, '.save-tab')) && (await shown(page, '#world-key')) && !(await claims()), says);
    check('signing in stands under it as a link that says what it costs', says.endsWith('|Sign in instead.|That leaves this page, and this map is lost.|Cancel') && (await page.evaluate(() => {
      const c = getComputedStyle(document.querySelector('.signin-instead'));
      return [c.textDecorationLine, c.backgroundColor, c.borderTopWidth].join('|');
    })) === 'underline|rgba(0, 0, 0, 0)|0px', says);
    check('who has no key yet is asked for one that writes, and makes it in a tab of its own', says.includes('|You need a write key (ow_w_) of a world you own or build. Make one in a new tab, then come back here. Saving also asks for your PIN.|') && (await page.getAttribute('#world-key', 'placeholder')) === 'ow_w_…' && !/ow_r_/.test(says), says);
    {
      // The page it opens is not played: it goes nowhere here, and that is enough.
      const [tab] = await Promise.all([w.ctx.waitForEvent('page', { timeout: 8000 }).catch(() => null), page.click('.save-dialog .key-form .hint a')]);
      await sleep(300);
      const d = await draft(page);
      check('that link leaves this page, its panel and its map where they are', !!tab && page.url().includes('maps.onlyworlds.com') && d?.id === was.id && d.zones.length === was.zones.length && (await shown(page, '.save-dialog')) && (await page.getAttribute('.save-dialog .key-form .hint a', 'href')) === 'https://www.onlyworlds.com/account/' && !(await page.locator('.leave-dialog').count()), [!!tab, page.url()]);
      await tab?.close();
    }
    await shotWide(page, 'only-in-this-tab');
    let asked = 0;
    await page.exposeFunction('sawLeave', () => void asked++);
    await page.evaluate(() => {
      window.neverLeft = true;
      new MutationObserver((l) => l.some((m) => [...m.addedNodes].some((n) => n.classList?.contains('leave-dialog'))) && window.sawLeave()).observe(document.body, { childList: true });
    });
    // The red press, whatever the key's answer is: found by its fill, never by its name.
    const marked = () => page.evaluate(() => {
      const fill = getComputedStyle(document.querySelector('.save-map')).backgroundColor;
      document.querySelectorAll('.is-red').forEach((b) => b.classList.remove('is-red'));
      const red = [...document.querySelectorAll('.save-dialog button')].filter((b) => b.offsetParent && getComputedStyle(b).backgroundColor === fill);
      red.forEach((b) => b.classList.add('is-red'));
      return red.map((b) => b.textContent).join();
    });
    const here = page.url();
    const stays = async () => {
      const d = await draft(page).catch(() => null);
      return asked === 0 && page.url() === here && (await page.evaluate(() => window.neverLeft === true).catch(() => false)) && d?.id === was.id && d.sketches.length === was.sketches.length && d.zones.length === was.zones.length && (await shown(page, '.save-dialog')) && !w.reqs.some((r) => /\/signin\/authorize/.test(r.url));
    };
    const redWith = async (key, said) => {
      if (await shown(page, '#world-key')) await page.fill('#world-key', key);
      const red = await marked();
      await next(page, '.is-red');
      await until(page, (s) => new RegExp(s).test(document.querySelector('.save-dialog')?.innerText ?? ''), said, 8000);
      return [red, await stays(), (await text(page, '.save-sign .error')) ?? ''];
    };
    const answers = [];
    for (const [what, key, said] of [['none', '', 'does not look like a world key'], ['no key at all', 'open sesame', 'does not look like a world key'], ['a wrong one', 'ow_w_nobody0000000000000000000000099', 'did not take this key'], ['one that only reads', READ_KEY, 'This key only reads']]) {
      const [red, ok, line] = await redWith(key, said);
      answers.push([what, red === 'Use this key' && ok && new RegExp(said).test(line), red, line]);
      if (!ok) break;
    }
    if (answers.every((a) => a[1])) {
      w.keel.fault({ on: (e) => e.m === 'GET' && e.path === '/world/', then: 'drop' });
      const [red, ok, line] = await redWith(KEY, 'OnlyWorlds|connection|reach');
      answers.push(['one with no answer', red === 'Use this key' && ok && !!line, red, line]);
    }
    check('the red press takes the key and never leaves the page: the map is there after every refusal', answers.length === 5 && answers.every((a) => a[1]), answers);
    await page.fill('#world-key', KEY);
    await next(page, '.open-key');
    await page.waitForSelector('#world-pin', { state: 'visible' });
    const pinRed = await marked();
    await shotWide(page, 'only-in-this-tab-pin');
    await page.fill('#world-pin', '9999');
    await next(page, '.open-pin');
    await until(page, () => /PIN/.test(document.querySelector('.save-sign .error')?.textContent ?? ''));
    check('with its PIN asked one press is red, and a wrong PIN leaves the page as little', pinRed === 'Open the world' && !!(await text(page, '.save-sign .error')) && (await stays()), [pinRed, await text(page, '.save-dialog')]);
    await page.fill('#world-pin', PIN);
    await next(page, '.open-pin');
    await page.waitForSelector('.save-sign', { state: 'hidden' });
    await until(page, () => !!document.querySelector('.save-go'));
    check('a key taken here raises no question about the map: nothing is left, and Save is the red press', (await stays()) && (await marked()) === 'Save', [asked, await marked()]);
    check('the panel says still that the map is in this tab alone', (await text(page, '.save-tab')) === TAB && !(await claims()), await text(page, '.save-dialog'));
    // Held, the key that pressed Save answers nothing that comes of it.
    await sleep(520);
    await page.focus('.save-go');
    for (let i = 0; i < 25; i++) {
      await page.keyboard.down('Enter');
      await sleep(40);
    }
    await page.keyboard.up('Enter');
    await panelRests(page);
    check('Enter held on Save stops at the question, and does not answer it', (await acts(page))[0] === 'Go on' && writes(w.keel).length === 0, [await acts(page), writes(w.keel).map((e) => e.path)]);
    check('a stop says it too', (await text(page, '.save-tab')) === TAB && !(await claims()), await text(page, '.save-dialog'));
    await page.click('.save-cancel');
    await sketch(page, 'More', 600, 640);
    for (const answer of ['stay', 'again']) {
      await page.goBack();
      await page.waitForSelector('.leave-dialog');
      check(`leaving asks, ${answer === 'stay' ? 'after a key was used' : 'and asks again after Stay'}`, (await text(page, '#leave-words')) === 'This map is only in this tab. If you leave this page now, it is lost.', await text(page, '#leave-words'));
      await page.click('.leave-stay');
      await until(page, () => /draft=/.test(location.search));
      await sleep(520);
    }
    if (which === 'chromium') {
      let tab = null;
      page.once('dialog', (d) => ((tab = d.type()), void d.dismiss().catch(() => {})));
      await page.evaluate(() => setTimeout(() => location.reload(), 0));
      for (let i = 0; i < 40 && !tab; i++) await sleep(50);
      check('so does the tab, closed or reloaded', tab === 'beforeunload', tab);
    }
    await openPanel(page);
    await until(page, () => !!document.querySelector('.save-go'));
    await next(page, '.save-go');
    await panelRests(page);
    await next(page, '.save-go-on');
    check('and Go on saves it', (await inWorld(page)) && w.keel.rows(SIK, 'map').some((m) => m.id === was.id) && world(w.keel, was.id).pins.length === 3, await text(page, '.save-dialog'));
    check('nostore: no console errors', w.errors.length === 0, w.errors.slice(0, 2));
    await w.ctx.close();

    // The browser takes the map after all while the panel stands open: signing in loses nothing now, and comes first again.
    const s = await session();
    await s.ctx.addInitScript(keepsNothing);
    await newFromHome(s, 'Taken.png');
    await sketch(s.page, 'One', 300, 300);
    await openPanel(s.page);
    await s.page.evaluate(() => ((window.takes = true), document.querySelector('.board-retry').click()));
    const turned = await until(s.page, () => !!document.querySelector('.save-signin .signin'), null, 5000);
    check('the browser has it after all: the panel turns with it, the way in it was not', turned && /^Sign in to save this map .* It stays in this browser meanwhile\.$/.test((await text(s.page, '.save-sign p')) ?? '') && (await strongIn(s.page)) === 'Sign in with OnlyWorlds', await text(s.page, '.save-dialog'));
    await s.page.click('.save-cancel');
    // The link: asked once, Stay keeps the map and the panel, and Leave does what it said.
    await newFromHome(s, 'Lost.png');
    await sketch(s.page, 'One', 300, 300);
    await openPanel(s.page);
    const mine = (await draft(s.page)).id;
    await next(s.page, '.signin-instead');
    await s.page.waitForSelector('.leave-dialog');
    const words = await text(s.page, '#leave-words');
    await s.page.click('.leave-stay');
    await sleep(300);
    check('Sign in instead asks, and Stay keeps the map and its panel', words === 'This map is only in this tab. If you leave this page now, it is lost.' && (await draft(s.page))?.id === mine && (await shown(s.page, '.save-dialog #world-key')) && !s.reqs.some((r) => /\/signin\/authorize/.test(r.url)), words);
    await next(s.page, '.signin-instead');
    await s.page.waitForSelector('.leave-dialog');
    await s.page.click('.leave-go');
    const back = await until(s.page, () => window.__mapper?.signedIn === true, null, 20_000);
    await sleep(300);
    check('and Leave signs in, asked once, with the map gone as it said', back && !(await draft(s.page)) && /This map is not in this browser/.test((await text(s.page, 'main')) ?? ''), await text(s.page, 'main'));
    check('nostore, the link: no console errors', s.errors.length === 0, s.errors.slice(0, 2));
    await s.ctx.close();
  });

  // two. Sketch elements waiting in one world, and a map of another opened, and saved.
  await part('two', async () => {
    const w = await session();
    const { page } = w;
    // Every navigation from here on is the page's own: another load would forget the sketch elements by itself.
    await page.goto(`${PROD}/`);
    await signIn(page, '.signin');
    await page.click(`.world-card[data-world="${TEAM}"] a`);
    await page.click('.crumb a');
    await page.click(`.world-card[data-world="${LONG}"] a`);
    await page.click('.new-map-open');
    await next(page, '.new-map-picture');
    await page.waitForSelector('.drop-frame');
    await file(page, 'drop', PNG, 'Of another.png');
    await drawn(page);
    await sketch(page, 'Reedbed', 300, 300);
    await kept(page);
    const other = (await draft(page)).id;
    await page.click('.back');
    await page.waitForSelector('.home-head, .world-page');
    if (!(await page.locator('.home-head').count())) await page.click('.crumb a');
    await page.click(`.world-card[data-world="${SIK}"] a`);
    await page.click(`.map-row[data-map="${ISLE}"]`);
    await until(page, () => window.__mapper.scene?.complete && !!window.__mapper.board?.on);
    await sleep(300);
    await sketch(page, 'Not yet anything', 300, 300);
    const names = () => page.evaluate(() => window.__mapper.board?.sketches?.map((k) => k.name).join() ?? null);
    check('a sketch element stands on a map of one world', /Not yet anything/.test((await names()) ?? ''), await names());
    const home = async () => {
      await page.click('.crumb a, .back');
      await sleep(200);
      if (!(await page.locator('.home-head').count())) await page.click('.crumb a');
      await page.waitForSelector('.home-head');
    };
    await home();
    await page.click(`[data-draft="${other}"] .draft-open`);
    await drawn(page);
    await sleep(500);
    check('a map of another world opens with nothing asked', !(await page.locator('.leave-dialog').count()) && (await draft(page)).id === other);
    const isle = async () => {
      await home();
      await page.click(`.world-card[data-world="${SIK}"] a`);
      await page.click(`.map-row[data-map="${ISLE}"]`);
      await until(page, () => window.__mapper.scene?.complete && !!window.__mapper.board?.on);
      await sleep(300);
    };
    await isle();
    check('and the sketch element of the first is still there', /Not yet anything/.test((await names()) ?? ''), await names());
    await home();
    await page.click(`[data-draft="${other}"] .draft-open`);
    await drawn(page);
    await sleep(500);
    await openPanel(page);
    await until(page, () => !!document.querySelector('.save-go'));
    await next(page, '.save-go');
    await page.waitForSelector('.leave-dialog');
    check('its Save asks first, for what would go of the first world', /sketch element/.test((await text(page, '#leave-words')) ?? ''), await text(page, '#leave-words'));
    await page.click('.leave-stay');
    await panelRests(page);
    check('Stay sends nothing, and says why', (await text(page, '.save-line')) === 'Nothing was sent: changes in another world are still waiting there.' && writes(w.keel).length === 0, await text(page, '.save-line'));
    await next(page, '.save-go');
    await page.waitForSelector('.leave-dialog');
    await next(page, '.leave-go');
    await panelRests(page);
    if (await shown(page, '#save-pin')) {
      await page.fill('#save-pin', PIN);
      await next(page, '.save-with-pin');
    }
    check('Leave goes on, and the map is in its world', (await inWorld(page)) && !!w.keel.row(LONG, 'map', other), await text(page, '.save-dialog'));
    check('two: no console errors', w.errors.length === 0, w.errors.slice(0, 2));
    await w.ctx.close();

    // A map of one world, sketch elements waiting in a second, and a key pasted that opens a third, or only reads.
    const LONG_KEY = 'ow_w_owner000000000000000000000077';
    const TEAM_READ = 'ow_r_reader00000000000000000000078';
    const c = await session(DESK, { change: (spec) => Object.assign(spec.keys, { [LONG_KEY]: { world: LONG, scope: 'write', kind: 'owner', role: 'owner', account: 'own' }, [TEAM_READ]: { world: TEAM, scope: 'read', kind: 'person', role: 'co_builder', account: 'co' } }) }, 'co');
    const q = c.page;
    await q.goto(`${PROD}/`);
    await signIn(q, '.signin');
    await q.click(`.world-card[data-world="${TEAM}"] a`);
    await q.click('.new-map-open');
    await next(q, '.new-map-picture');
    await q.waitForSelector('.drop-frame');
    await file(q, 'drop', PNG, 'Of the team.png');
    await drawn(q);
    await until(q, () => document.querySelectorAll('.board-row').length > 0);
    await q.locator('.board-row', { hasText: 'Dee' }).click();
    await press(q, 700, 200);
    await settle();
    await q.keyboard.press('Escape');
    await kept(q);
    const team = (await draft(q)).id;
    // A reload signs out. The second world is opened by its key.
    await q.goto(`${PROD}/`);
    await q.fill('#world-key', KEY);
    await q.click('.open-key');
    await q.waitForSelector('#world-pin', { state: 'visible' });
    await q.fill('#world-pin', PIN);
    await q.click('.open-pin');
    await q.waitForSelector('.world-page');
    await q.click(`.map-row[data-map="${ISLE}"]`);
    await until(q, () => window.__mapper.scene?.complete && !!window.__mapper.board?.on);
    await sleep(300);
    await sketch(q, 'Not yet anything', 300, 300);
    await q.click('.crumb a, .back');
    await sleep(200);
    if (!(await q.locator('.home-head').count())) await q.click('.crumb a');
    await q.waitForSelector('.home-head');
    await q.click(`[data-draft="${team}"] .draft-open`);
    await drawn(q);
    await openPanel(q);
    check('signed out, the panel asks to sign in, and does not offer to let go of the world', (await shown(q, '.save-signin')) && !(await shown(q, '.save-let-go')), await acts(q));
    for (const [what, key, pin, said] of [['of another world', LONG_KEY, PIN, `This key opens the world “${LONG_NAME}”, not the one this map belongs to.`], ['that only reads', TEAM_READ, null, 'This key only reads. Saving needs a write key (it starts with ow_w_).']]) {
      if (!(await shown(q, '.save-dialog #world-key'))) await q.click('.save-key summary');
      await q.fill('.save-dialog #world-key', key);
      await next(q, '.save-dialog .open-key');
      if (pin) {
        await q.waitForSelector('.save-dialog #world-pin', { state: 'visible' });
        await q.fill('.save-dialog #world-pin', pin);
        await next(q, '.save-dialog .open-pin');
      }
      const answered = await until(q, () => !!document.querySelector('.leave-dialog') || !document.querySelector('.save-dialog .key-form .error')?.hidden, null, 6000);
      const asked = (await q.locator('.leave-dialog').count()) > 0;
      if (asked) await q.click('.leave-stay');
      check(`a key ${what} is refused with nothing asked about the other world`, answered && !asked && (await text(q, '.save-dialog .key-form .error')) === said, [asked, await text(q, '.save-dialog .key-form .error')]);
      check('and then the way out of the world is offered', (await acts(q)).includes('Let go of this world'), await acts(q));
    }
    await next(q, '.save-cancel');
    await q.click('.back');
    await q.waitForSelector('.home-head');
    await q.fill('#world-id', TEAM);
    await q.press('#world-id', 'Enter');
    await until(q, () => !!document.querySelector('.leave-dialog'), null, 5000);
    check('and the sketch element of the other world is still there: going on to a third asks about it', /sketch element/.test((await text(q, '#leave-words')) ?? ''), await text(q, '#leave-words'));
    check('two, by key: no console errors', c.errors.length === 0, c.errors.slice(0, 2));
    await c.ctx.close();
  });

  // late. A save that ends while "Leave?" stands open, and one that a sign-out would cut.
  await part('late', async () => {
    const w = await session();
    const { page } = w;
    const saving = async (name, delayMs) => {
      w.keel = makeKeel();
      await newFromHome(w, name);
      await furnish(page);
      const was = await draft(page);
      await openPanel(page);
      await useKey(page);
      await until(page, () => !!document.querySelector('.save-go'));
      w.keel.fault({ on: (e) => e.path === '/v1/upload', then: 'slow', delayMs });
      await next(page, '.save-go');
      await until(page, () => /sending the picture/.test(document.querySelector('.save-step-words')?.textContent ?? ''));
      return was;
    };
    for (const leave of [true, false]) {
      const was = await saving(leave ? 'Late, left.png' : 'Late, stayed.png', 900);
      await page.goBack();
      await page.waitForSelector('.leave-dialog');
      for (let i = 0; i < 200 && !w.keel.rows(SIK, 'marker').length; i++) await sleep(50);
      await sleep(900);
      check(`${leave ? 'Leave' : 'Stay'}: the page waits for the answer, with the save ended behind it`, whole(w.keel, was).length === 0 && (await shown(page, '.leave-dialog')) && !(await page.evaluate((m) => location.search.includes(`map=${m}`), was.id)), await page.evaluate(() => location.search));
      await page.click(leave ? '.leave-go' : '.leave-stay');
      if (leave) {
        check('then it leaves to where it was going', (await until(page, () => !!document.querySelector('.home-head'))) && (await page.evaluate(() => location.search)) === '', await page.evaluate(() => location.search));
        check('and the map is not in the list any more', await until(page, () => !document.querySelector('.draft-card')));
      } else {
        check('then the page is the map’s in its world, at its own address', (await inWorld(page)) && (await page.evaluate(() => location.search)) === `?world=${SIK}&map=${was.id}`, await page.evaluate(() => location.search));
        await page.reload();
        await page.waitForSelector('.home-head, .signin, .mapview');
        check('which a reload finds', !/not in this browser/.test((await text(page, 'body')) ?? ''));
      }
    }
    // Signed out in the middle of a save whose page was left.
    w.keel = makeKeel();
    await page.goto(`${PROD}/`);
    await signIn(page, '.signin');
    await page.click('.new-from-picture');
    await page.waitForSelector('.drop-frame');
    await file(page, 'drop', PNG, 'Signed out.png');
    await drawn(page);
    await sleep(400);
    await furnish(page);
    const was = await draft(page);
    await openPanel(page);
    await until(page, () => document.querySelectorAll('#save-world option').length > 2);
    await page.selectOption('#save-world', SIK);
    await next(page, '.save-go');
    await panelRests(page);
    await page.fill('#save-pin', PIN);
    w.keel.fault({ on: (e) => e.path === '/v1/upload', then: 'slow', delayMs: 3500 });
    await next(page, '.save-with-pin');
    await until(page, () => /sending the picture/.test(document.querySelector('.save-step-words')?.textContent ?? ''));
    await page.goBack();
    await page.waitForSelector('.leave-dialog');
    await page.click('.leave-go');
    await page.waitForSelector('.signout');
    await next(page, '.signout');
    await page.waitForSelector('.leave-dialog', { timeout: 4000 }).catch(() => {});
    check('Sign out while a map is being saved asks first', (await text(page, '#leave-words')) === 'A map is still being saved: only part of it is saved if you sign out now.' && (await text(page, '.leave-go')) === 'Sign out', await text(page, '#leave-words'));
    if (await page.locator('.leave-dialog').count()) await page.click('.leave-stay');
    check('Stay lets it end, whole', (await until(page, () => !document.querySelector('.draft-card'), null, 15_000)) && whole(w.keel, was).length === 0, whole(w.keel, was));
    check('late: no console errors', w.errors.length === 0, w.errors.slice(0, 2));
    await w.ctx.close();
  });

  // small. Two maps of one name, a second picture, several at once, a long name, the browser asked to keep the first, a stop mended by hand.
  await part('small', async () => {
    const w = await session();
    const { page } = w;
    await w.ctx.addInitScript(() => {
      // (Not every engine here has it: the other parts walk the page without.)
      if (!navigator.storage) Object.defineProperty(navigator, 'storage', { value: {} });
      navigator.storage.persist = async () => (sessionStorage.setItem('asked', String(Number(sessionStorage.getItem('asked') ?? 0) + 1)), true);
    });
    const names = [];
    const notes = [];
    for (let i = 0; i < 3; i++) {
      await newFromHome(w, 'Isle of Mist.png');
      names.push((await draft(page)).name);
      notes.push([await text(page, '.forgets'), await text(page, '.status')]);
      if (i) continue;
      await sketch(page, 'One', 300, 300);
      await kept(page);
      notes[0].push(await text(page, '.forgets'));
    }
    const FORGETS = `${which === 'webkit' ? 'Safari forgets this map after seven days without a visit here, a private window when you close it.' : 'A private window forgets this map when you close it.'} Save to my world keeps it.`;
    check('beside where the first map is, and no other, the page says how long a browser keeps it, until the next act', notes[0][0] === FORGETS && !/private window/.test(notes[0][1] ?? '') && !notes[0][2] && !notes.slice(1).flat().some((n) => /private window/.test(n ?? '')), notes);
    check('maps of one name are told apart from the start', names.join() === 'Isle of Mist,Isle of Mist 2,Isle of Mist 3', names);
    check('the browser is asked once to keep what is here, at the first map', (await page.evaluate(() => sessionStorage.getItem('asked'))) === '1', await page.evaluate(() => sessionStorage.getItem('asked')));
    await file(page, 'drop', PARENT, 'Another.png');
    await settle();
    check('a second picture let fall says one line, and changes nothing', (await text(page, '.status')) === 'This map has its picture. To use another, start a new map.' && (await draft(page)).name === 'Isle of Mist 3', await text(page, '.status'));
    await press(page, 300, 300, { clickCount: 2 });
    await page.waitForSelector('#sketch-name');
    await page.evaluate(() => document.querySelector('#sketch-name').select());
    await page.keyboard.insertText('n'.repeat(300));
    await page.keyboard.press('Enter');
    await kept(page);
    check('the line goes with the next act', !/has its picture/.test((await text(page, '.status')) ?? ''), await text(page, '.status'));
    check('a sketch element’s name stops where OnlyWorlds’ own names do', (await draft(page)).sketches[0].name.length === 255 && (await page.getAttribute('#sketch-rename', 'maxlength')) === '255', (await draft(page)).sketches[0].name.length);
    // Several at once.
    await page.goto(`${PROD}/`);
    await page.click('.new-from-picture');
    await page.waitForSelector('.drop-frame');
    await page.evaluate(([a, b]) => {
      const dt = new DataTransfer();
      for (const [n, b64] of [['One.png', a], ['Two.png', b]]) dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], n, { type: 'image/png' }));
      const e = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt });
      if (!e.dataTransfer) Object.defineProperty(e, 'dataTransfer', { value: dt });
      document.querySelector('.drop-frame').dispatchEvent(e);
    }, [PNG.toString('base64'), PARENT.toString('base64')]);
    await drawn(page);
    check('of several pictures the first is used, and that is said', (await draft(page)).name === 'One' && (await text(page, '.status')) === 'Only the first picture was used: a map has one.', [(await draft(page)).name, await text(page, '.status')]);
    // An element gone from the world: taken off by hand, the old stop is not said again.
    await page.goto(`${PROD}/`);
    await page.fill('#world-key', KEY);
    await page.click('.key-form .open-key');
    await page.waitForSelector('#world-pin', { state: 'visible' });
    await page.fill('#world-pin', PIN);
    await page.click('.key-form .open-pin');
    await page.click('.new-map-open');
    await next(page, '.new-map-picture');
    await page.waitForSelector('.drop-frame');
    await file(page, 'drop', PNG, 'Ben.png');
    await drawn(page);
    await until(page, () => document.querySelectorAll('.board-row').length > 0);
    await page.locator('.board-row', { hasText: 'Ben' }).click();
    await press(page, 700, 500);
    await kept(page);
    w.keel.deleteDirect(SIK, 'character', C.ben);
    await openPanel(page);
    await next(page, '.save-go');
    await panelRests(page);
    check('an element gone from the world is said, and the map is not called half saved', /“Ben” is no longer in Sikelia/.test((await text(page, '.save-line')) ?? '') && (await text(page, '.draft-where')) === 'Only in this browser' && (await text(page, '.save-stands')) === 'Not saved yet: only the picture is known to have been sent to Sikelia.', [await text(page, '.save-dialog'), await text(page, '.draft-where')]);
    await page.click('.save-cancel');
    await page.click('.back');
    await page.waitForSelector('.home-head, .world-page');
    if (!(await page.locator('.home-head').count())) await page.click('.crumb a');
    await page.waitForSelector('.draft-card');
    const card = await page.evaluate(() => [...document.querySelectorAll('.draft-card')].find((c) => /Ben/.test(c.textContent))?.innerText ?? '');
    check('nor is it in the list', /Not saved yet\./.test(card) && !/Half saved/.test(card), card);
    await page.locator('.draft-card', { hasText: 'Ben' }).locator('.draft-open').click();
    await drawn(page);
    await openPanel(page);
    await until(page, () => !!document.querySelector('.save-go'));
    await next(page, '.save-go');
    await panelRests(page);
    await page.click('.save-cancel');
    await press(page, 700, 500);
    await page.click('.take-off');
    await next(page, '.take-off-yes');
    await kept(page);
    await openPanel(page);
    check('mended by hand, the stop is not said again', !(await shown(page, '.save-line')), await text(page, '.save-line'));
    await next(page, '.save-go');
    check('and it saves', await inWorld(page), await text(page, '.save-dialog'));
    check('small: no console errors', w.errors.length === 0, w.errors.slice(0, 2));
    await w.ctx.close();
  });

  // phone. One line where a new map would start, after all that can be done there (point 9).
  await part('phone', async () => {
    const w = await session(PHONE);
    const { page } = w;
    const LINE = 'You can look at your worlds’ maps here. A new one from a picture is made at a computer.';
    const SHORT = 'A map from a picture is made at a computer.';
    const last = (sel, of) => page.evaluate(([a, b]) => {
      const mine = document.querySelector(a).getBoundingClientRect();
      return [...document.querySelectorAll(b)].filter((e) => e.offsetParent && !e.matches(a)).every((e) => e.getBoundingClientRect().bottom <= mine.top + 1);
    }, [sel, of]);
    await page.goto(`${PROD}/`);
    await page.waitForSelector('.made-at-computer');
    check('the home says what can be done here first, then that a new map is made at a computer', (await text(page, '.drafts .made-at-computer')) === LINE && !(await page.locator('.new-from-picture').count()), await text(page, '.drafts'));
    check('and that stands under every press of the page', await last('.made-at-computer', '.home button, .home a, .home input'));
    check('nothing is wider than the phone', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await shot(page, 'phone-390-home');
    await page.locator('.made-at-computer').scrollIntoViewIfNeeded();
    await shot(page, 'phone-390-home-foot');
    await signIn(page, '.signin');
    await page.tap(`.world-card[data-world="${SIK}"] a`);
    await page.tap('.new-map-open');
    check('New map in a world says it under the plan', (await text(page, '.new-map .made-at-computer')) === SHORT && (await last('.made-at-computer', '.new-map button, .new-map input')) && (await shown(page, '#new-map-name')) && !(await page.locator('.new-map-picture').count()));
    await page.tap(`.map-row[data-map="${ISLE}"]`);
    await until(page, () => window.__mapper.scene?.complete && !!window.__mapper.board?.on);
    await sleep(300);
    const p = await at(page, 1080, 560);
    await page.touchscreen.tap(p.x, p.y);
    await page.waitForSelector('.make-map-of');
    check('and a Location’s card', (await text(page, '.make-map-of')) === SHORT, await text(page, '.make-map-of'));
    await page.goto(`${PROD}/?new=picture`);
    await page.waitForSelector('.made-at-computer');
    check('and the page itself, come to by its address', (await text(page, '.made-at-computer')) === LINE && !(await page.locator('.drop-frame').count()));
    check('phone: no console errors', w.errors.length === 0, w.errors.slice(0, 2));
    await w.ctx.close();
  });

  // The pictures: a map with things on it, the panel with a long name, a stopped save.
  if (shots && !only) {
    const w = await session();
    const { page } = w;
    await newFromHome(w, 'Isle of Mist.png');
    await furnish(page);
    await sketch(page, 'The Drowned Inn', 600, 560);
    await page.keyboard.press('Escape');
    await sleep(300);
    await shot(page, 'desk-1689-three-and-a-region');
    await openPanel(page);
    await signIn(page);
    await drawn(page);
    await until(page, () => document.querySelectorAll('#save-world option').length > 2);
    await page.selectOption('#save-world', LONG);
    await sleep(500);
    await shot(page, 'desk-1689-save-long-name');
    await page.setViewportSize(LAPTOP.viewport);
    await sleep(300);
    await shot(page, 'laptop-1366-save-long-name');
    const fits = await page.evaluate(() => {
      const d = document.querySelector('.save-dialog').getBoundingClientRect();
      const s = document.querySelector('.save-go').getBoundingClientRect();
      return d.top >= 0 && d.bottom <= innerHeight && s.bottom <= innerHeight && s.top >= 0 && document.querySelector('.save-dialog').scrollWidth <= Math.ceil(d.width);
    });
    check('on a laptop’s page the panel and its Save are whole, with a long name', fits);
    await page.setViewportSize(DESK.viewport);
    w.keel.fault({ on: (e) => e.path === '/bulk/', then: 'lose' });
    await page.click('.save-go');
    await panelRests(page);
    await page.fill('#save-pin', PIN);
    await next(page, '.save-with-pin');
    await panelRests(page);
    await sleep(300);
    await shot(page, 'desk-1689-save-stopped');
    await page.click('.save-cancel');
    const bar = await page.evaluate(() => {
      const [t, s] = ['.top', '.save-map'].map((q) => document.querySelector(q).getBoundingClientRect());
      return s.width > 80 && s.right <= t.right && s.bottom <= t.bottom;
    });
    check('in the bar a long name gives way to Save, never Save to it', bar && /^Half saved in The Long Reach/.test((await text(page, '.draft-where')) ?? ''));
    await openPanel(page);
    await next(page, '.save-go');
    await inWorld(page);
    await sleep(150);
    await shot(page, 'desk-1689-saved-moment');
    await sleep(1200);
    await shot(page, 'desk-1689-saved');
    await w.ctx.close();
  }
}

// Alone: node walk/picture-b.mjs [chromium|webkit]
if (process.argv[1]?.replace(/\\/g, '/').endsWith('walk/picture-b.mjs')) {
  const named = process.argv[2];
  const watchdog = setTimeout(() => {
    console.error('picture-b: watchdog, 900 s');
    process.exit(2);
  }, 900_000);
  let failed = 0;
  for (const [which, engine] of [['chromium', chromium], ['webkit', webkit]]) {
    if (named && named !== which) continue;
    const browser = await engine.launch();
    let checks = 0;
    const fails = [];
    const check = (label, ok, detail = '') => {
      checks++;
      if (process.env.SHOW) console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${detail && !ok ? `: ${detail}` : ''}`);
      if (!ok) fails.push(`${label}${detail ? `: ${detail}` : ''}`);
    };
    await ownPictureWalk({ browser, which, check, dist: process.env.MAPPER_DIST ?? 'dist', only: process.env.PART?.split(',') ?? null, shots: process.env.SHOTS ?? null });
    // A close that never ends (Playwright's Windows WebKit does so now and then) must not swallow the count.
    await Promise.race([browser.close(), sleep(20_000)]);
    console.log(`picture-b ${which}: ${checks - fails.length} of ${checks} checks passed`);
    for (const f of fails) console.log(`  FAIL ${f.slice(0, 1200)}`);
    failed += fails.length;
  }
  clearTimeout(watchdog);
  process.exit(failed ? 1 : 0);
}
