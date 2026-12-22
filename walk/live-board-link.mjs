// The board's stage 2, walked live after the flight (its done-when): the FLOWN mapper at
// https://maps.onlyworlds.com against real keel, on one crew account's own world, at a desk, in Chromium.
//   1. The walk's own token (a password sign-in, never printed) and one world the account owns; a write
//      key of the walk's own minted on it, its id recorded; on that key the walk's own board seeded: a
//      plan, two Locations, each placed on it (every id recorded before it is sent).
//   2. Sign in on the mapper through keel's sign-in page and its consent page when asked; the world
//      opened from its card, the walk's plan opened as a board.
//   3. New sketch, named; Make it an element, a Character: the element, then its Pin, read back.
//   4. Link to… from the Character to a Location: the offer is exactly linkFields('character',
//      'location'); birthplace chosen, read back from the API.
//   5. Link to… from one Location to the other: five offered.
//   6. Sign out, from the home.
// In a finally: the Pins, the Map, then every element seeded or made (the Character, the Locations, a
// Relation if one was made), deleted by their recorded ids on the walk's key and read back gone (the
// links go with the elements that hold them); every key and token the page made, still live, revoked by
// its recorded id and read back 401; the walk's key, then its token. Every id is written to
// .scratch/live-board-link-ids.json as it is made.
//
//   CREW_WALK_<X>_LOGIN=… CREW_WALK_<X>_PASSWORD=… [CREW_WALK_<X>_PIN=…] [LIVE_WORLD=<id>] node walk/live-board-link.mjs <b|c|d> [chromium|firefox]
//
// CREW_WALK_<X>_PIN, LIVE_WORLD and MAPPER_URL as in walk/live-board-signin.mjs; claim the account first.
// LIVE_PLAYED=1 walks the same steps against the played keel and this build (dist, or MAPPER_DIST) served
// as https://maps.onlyworlds.com inside the browser, nothing reaching any server: the script's own check.
//   LIVE_PLAYED=1 node walk/live-board-link.mjs [chromium|firefox]
import { chromium, firefox } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { linkFields, OwV2Client } from '@onlyworlds/sdk';
import { hostFor } from './host.mjs';
import { playedKeel } from './keel.mjs';

const args = process.argv.slice(2);
const which = args.includes('firefox') ? 'firefox' : 'chromium';
const PLAYED = process.env.LIVE_PLAYED === '1';
const PROD = 'https://maps.onlyworlds.com';
const BASE = PLAYED ? PROD : (process.env.MAPPER_URL ?? PROD).replace(/\/+$/, '');
const HOST = new URL(BASE).hostname;
const API = 'https://www.onlyworlds.com/api/v2';
const SIGNED_OUT = 'Signed out, and the sign-in is removed from your OnlyWorlds account.';
const PLAYED_PIN = '2468';
const tag = `${PLAYED ? 'played ' : ''}${which}`;

// ---- the account: from the environment (live; set from outside the repository, never printed), or a played one
let login = 'walker@played.example';
let password = 'played';
let PIN = PLAYED ? PLAYED_PIN : null;
if (!PLAYED) {
  const letter = args.map((a) => /^(crew-walk-)?([bcd])$/.exec(a)?.[2]).find(Boolean);
  if (!letter) {
    console.error('usage: node walk/live-board-link.mjs <b|c|d> [chromium|firefox], with CREW_WALK_<X>_LOGIN and _PASSWORD set; or LIVE_PLAYED=1');
    process.exit(2);
  }
  const env = (k) => process.env[`CREW_WALK_${letter.toUpperCase()}_${k}`];
  for (const k of ['LOGIN', 'PASSWORD']) {
    if (!env(k)) {
      console.error(`set CREW_WALK_${letter.toUpperCase()}_${k}: the team's walk-accounts runner sets it, from outside the repository`);
      process.exit(2);
    }
  }
  login = env('LOGIN');
  password = env('PASSWORD');
  PIN = env('PIN') || null;
}
const signInAs = login.includes('@') ? { email: login } : { username: login };

let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`[${tag}] ${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
};
const note = (line) => console.log(`[${tag}] ${line}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- the record: every id the walk or the page makes, written as it is made
mkdirSync('.scratch/live', { recursive: true });
const RECORD = '.scratch/live-board-link-ids.json';
const made = { world: null, elements: [], map: null, pins: [], pageKeys: [], pageTokens: [], walkKey: null, walkToken: null };
const keep = () => writeFileSync(RECORD, JSON.stringify(made, null, 2));
keep();
/** Secrets by id, in memory only: the page's keys and tokens (for their read-back), the walk's own. */
const secret = { keys: new Map(), tokens: new Map(), walkKey: null, walkToken: null };

// ---- the played keel, its sign-in pages, and the host
const PW = '0196d0c5-0000-7000-8000-000000000001';
const keel = PLAYED
  ? playedKeel({
      worlds: [{
        id: PW, name: 'Walker’s harbour', owner: 'walker', pin: PLAYED_PIN,
        // As the crew's walk world is kept: nothing the walk needs (it seeds its own Map, Locations and Pins).
        rows: { map: [], location: [{ id: '0196d0c5-0000-7000-8000-000000000200', name: 'Old harbour' }] },
      }],
      accounts: { walker: { pin: PLAYED_PIN } },
      cors: { 'access-control-allow-origin': PROD, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' },
    })
  : null;
// LIVE_PLAYED_CONSENTED=1: keel remembers an earlier consent for the entry, so no consent page comes.
const played = { loggedIn: false, consented: process.env.LIVE_PLAYED_CONSENTED === '1', loginPages: 0, consentPages: 0 };

/** One of the walk's own calls, on its token (`bearer`) or its key (`key`, with the PIN on a write). */
async function direct(method, path, { bearer = null, key = null, body } = {}) {
  const headers = { 'Content-Type': 'application/json', 'X-OW-Client': 'mapper-walk' };
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  if (key) headers['API-Key'] = key;
  if (key && method !== 'GET' && PIN) headers['API-Pin'] = PIN;
  const url = `${API}${path}`;
  if (keel) {
    const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    const a = keel.handle({ method, url, headers: lower, body: body === undefined ? null : JSON.stringify(body) });
    return { status: a.status, json: a.body ? JSON.parse(a.body) : null };
  }
  try {
    const r = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
    const t = await r.text();
    let json = null;
    try {
      json = t ? JSON.parse(t) : null;
    } catch {
      /* not JSON */
    }
    return { status: r.status, json };
  } catch (e) {
    return { status: `no answer (${String(e?.name ?? e)})`, json: null };
  }
}
/** A read-back that waits for a 401: a revoke may land a moment after the page moved on. */
async function until401(read, ms = 8000) {
  const end = Date.now() + ms;
  let s = await read();
  while (s !== 401 && Date.now() < end) {
    await sleep(500);
    s = await read();
  }
  return s;
}
const keyStatus = (key) => direct('GET', '/me', { key }).then((r) => r.status);
const tokenStatus = (token) => direct('GET', '/account', { bearer: token }).then((r) => r.status);

// ---- 1. the walk's own token and key
if (PLAYED) {
  const t = keel.newToken('walker', 'walk');
  secret.walkToken = t.token;
  made.walkToken = t.id;
} else {
  const w = await new OwV2Client({ client: 'mapper-walk', fetch: (i, init = {}) => fetch(i, { ...init, signal: AbortSignal.timeout(20_000) }) }).signInWithPassword({ ...signInAs, password, tokenName: 'mapper live board walk' });
  secret.walkToken = w.token;
  made.walkToken = w.id;
}
keep();

let browser = null;
let cleaned = false;
async function cleanup() {
  if (cleaned) return;
  cleaned = true;
  await browser?.close().catch(() => {});
  const wt = secret.walkToken;
  // The Pins, the Map, then every element (seeded and made, a Relation among them), on the walk's key,
  // each read back gone: deleting an element takes the links it holds and every link to it.
  if (secret.walkKey) {
    const out = [];
    for (const id of made.pins) {
      const d = await direct('DELETE', `/pin/${id}/`, { key: secret.walkKey });
      out.push([id, d.status, (await direct('GET', `/pin/${id}/`, { key: secret.walkKey })).status]);
    }
    if (made.map) {
      const d = await direct('DELETE', `/map/${made.map}/`, { key: secret.walkKey });
      out.push([made.map, d.status, (await direct('GET', `/map/${made.map}/`, { key: secret.walkKey })).status]);
    }
    check('teardown: every Pin and the Map the walk made deleted by id and read back gone', out.every((r) => r[2] === 404 || r[2] === 410), JSON.stringify(out));
    const els = [];
    for (const { type, id } of made.elements) {
      const d = await direct('DELETE', `/${type}/${id}/`, { key: secret.walkKey });
      els.push([type, id, d.status, (await direct('GET', `/${type}/${id}/`, { key: secret.walkKey })).status]);
    }
    if (els.length) check('teardown: every element the walk seeded or made deleted by id and read back gone', els.every((r) => r[3] === 404 || r[3] === 410), JSON.stringify(els));
  } else if (made.map || made.pins.length || made.elements.length) check('teardown: the walk has a key to delete what it made', false, `left: map ${made.map}, pins ${made.pins.join(', ')}, elements ${made.elements.map((e) => e.id).join(', ')}`);
  // The page's keys and tokens, still live, revoked by their recorded ids.
  for (const id of made.pageKeys) {
    const key = secret.keys.get(id);
    if (key && (await keyStatus(key)) === 401) continue;
    const d = await direct('DELETE', `/account/worlds/${made.world}/keys/${encodeURIComponent(id)}`, { bearer: wt });
    check(`teardown: the page's key ${id}, still live, revoked by its id and read back 401`, key ? (await until401(() => keyStatus(key))) === 401 : d.status === 204, `DELETE ${d.status}`);
  }
  for (const id of made.pageTokens) {
    const token = secret.tokens.get(id);
    if (token && (await tokenStatus(token)) === 401) continue;
    const d = await direct('DELETE', `/account/tokens/${encodeURIComponent(id)}`, { bearer: wt });
    check(`teardown: the page's token ${id}, still live, revoked by its id and read back 401`, token ? (await until401(() => tokenStatus(token))) === 401 : d.status === 204, `DELETE ${d.status}`);
  }
  // The walk's own key (a password sign-in's token never takes its keys), then its token.
  if (made.walkKey) {
    const d = await direct('DELETE', `/account/worlds/${made.world}/keys/${encodeURIComponent(made.walkKey)}`, { bearer: wt });
    check("teardown: the walk's key revoked by its id and read back 401", (await until401(() => keyStatus(secret.walkKey))) === 401, `DELETE ${d.status}`);
  }
  const d = await direct('DELETE', `/account/tokens/${encodeURIComponent(made.walkToken)}`, { bearer: wt });
  check("teardown: the walk's token revoked by its id and read back 401", (await until401(() => tokenStatus(wt))) === 401, `DELETE ${d.status}`);
}
const watchdog = setTimeout(async () => {
  console.log(`[${tag}] aborted: the watchdog, past 9 minutes`);
  await cleanup();
  process.exit(2);
}, 540_000);

try {
  // The world: one the account owns.
  const worlds = await direct('GET', '/account/worlds', { bearer: secret.walkToken });
  const list = Array.isArray(worlds.json?.data) ? worlds.json.data : Array.isArray(worlds.json) ? worlds.json : [];
  const own = list.filter((w) => w.role === 'owner');
  const world = own.find((w) => w.id === process.env.LIVE_WORLD) ?? (process.env.LIVE_WORLD ? null : own[0]);
  if (!world) throw new Error(`no world the account owns${process.env.LIVE_WORLD ? ' by LIVE_WORLD' : ''} (${list.length} listed)`);
  made.world = world.id;
  keep();
  note(`the world: ${world.name} (${world.id})`);
  const wk = await direct('POST', `/account/worlds/${world.id}/keys`, { bearer: secret.walkToken, body: { scope: 'write', name: 'mapper board walk: teardown' } });
  if (wk.status !== 201 || !wk.json?.id) throw new Error(`the walk's key was not made (${wk.status})`);
  made.walkKey = wk.json.id;
  secret.walkKey = wk.json.key;
  keep();
  // The walk's own board: a plan, two Locations of its own, each placed on it, every id recorded
  // before it is sent, so a lost answer is torn down too.
  const seed = async (type, body) => {
    const id = crypto.randomUUID();
    if (type === 'map') made.map = id;
    else if (type === 'pin') made.pins.push(id);
    else made.elements.push({ type, id });
    keep();
    const c = await direct('POST', `/${type}/`, { key: secret.walkKey, body: { id, ...body } });
    if (c.status !== 201) throw new Error(`the ${type} ${body.name} was not made (${c.status})`);
    return id;
  };
  const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
  await seed('map', { name: `Link walk ${stamp}`, width: 2000, height: 2000 });
  const HARBOUR = await seed('location', { name: 'Walk harbour' });
  const MILL = await seed('location', { name: 'Walk mill' });
  const AT = { harbour: [1200, 1000], mill: [1600, 1000] };
  await seed('pin', { name: 'Walk harbour', map: made.map, element_type: 'location', element_id: HARBOUR, x: AT.harbour[0], y: AT.harbour[1] });
  await seed('pin', { name: 'Walk mill', map: made.map, element_type: 'location', element_id: MILL, x: AT.mill[0], y: AT.mill[1] });
  check('the walk’s board seeded on its key: a plan, two Locations, each placed, every id recorded', made.elements.length === 2 && made.pins.length === 2 && !!made.map);

  // ---- the browser
  browser = await (which === 'firefox' ? firefox : chromium).launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  if (PLAYED) {
    const host = hostFor(process.env.MAPPER_DIST ?? 'dist');
    await ctx.route(`${PROD}/**`, (r) => {
      const u = new URL(r.request().url());
      const a = host.answer(u.pathname + u.search);
      return r.fulfill({ status: a.status, headers: a.headers, body: a.body });
    });
    await ctx.route('https://www.onlyworlds.com/**', async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      const page = (body) => route.fulfill({ status: 200, contentType: 'text/html', headers: { 'cache-control': 'no-store' }, body: `<!doctype html><title>OnlyWorlds</title>${body}` });
      // The login and Continue are answered by a page that goes on by replace, as keel's redirects do.
      const onTo = (next) => page(`<script>location.replace(${JSON.stringify(next)})</script>`);
      if (u.pathname === '/signin/login') {
        played.loggedIn = true;
        return onTo(u.searchParams.get('next'));
      }
      if (u.pathname === '/signin/authorize') {
        if (u.searchParams.get('client_id') !== 'mapper') return page('<h1>Unknown client</h1>');
        if (!played.loggedIn) {
          played.loginPages++;
          return page(`<h1>Sign in</h1><form method="get" action="/signin/login"><input type="hidden" name="next" value="${req.url().replace(/"/g, '&quot;')}"><input name="login"><input name="password" type="password"><button type="submit">Sign in</button></form>`);
        }
        const back = `${PROD}/signin/callback?code=c0de&state=${u.searchParams.get('state')}`;
        if (!played.consented) {
          played.consentPages++;
          return page(`<h1>Maps wants to read your worlds and save maps in them</h1><form method="get" action="/signin/consent"><input type="hidden" name="next" value="${back.replace(/"/g, '&quot;')}"><button name="decision" value="continue">Continue</button></form>`);
        }
        return page(`<script>location.replace(${JSON.stringify(back)})</script>`);
      }
      if (u.pathname === '/signin/consent') {
        played.consented = true;
        return onTo(u.searchParams.get('next'));
      }
      if (u.pathname === '/api/v2/auth/token' && req.method() === 'POST') {
        const t = keel.newToken('walker');
        return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': PROD }, body: JSON.stringify({ token: t.token, token_id: t.id, token_type: 'bearer', expires_at: new Date(Date.now() + 6 * 3600e3).toISOString(), account: { id: 'acc-walker', username: 'walker' } }) });
      }
      const a = keel.handle({ method: req.method(), url: req.url(), headers: req.headers(), body: req.postData() });
      if (a.abort) return route.abort('failed').catch(() => {});
      if (a.hang) return;
      return route.fulfill({ status: a.status, headers: a.headers, body: a.body }).catch(() => {});
    });
  }
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => {
    if (new URL(page.url()).hostname === HOST) errors.push(String(e?.message ?? e).split(String.fromCharCode(10))[0]);
  });
  page.on('console', (m) => {
    if (m.type() === 'error' && new URL(page.url()).hostname === HOST && !/^Failed to load resource|CORS request did not succeed/.test(m.text())) errors.push(m.text());
  });
  // Every token and key the page receives, by id as it lands: the values stay in memory, unprinted.
  page.on('response', async (r) => {
    const u = r.url().split('?')[0];
    const m = r.request().method();
    if (m === 'POST' && u === `${API}/auth/token`) {
      const b = await r.json().catch(() => null);
      if (typeof b?.token_id === 'string' && typeof b?.token === 'string') {
        secret.tokens.set(b.token_id, b.token);
        made.pageTokens.push(b.token_id);
        keep();
      }
    }
    const created = /\/api\/v2\/([a-z]+)\/?$/.exec(u);
    if (m === 'POST' && created && r.status() === 201 && created[1] !== 'auth') {
      const b = await r.json().catch(() => null);
      if (typeof b?.id === 'string') {
        if (created[1] === 'pin') made.pins.push(b.id);
        else if (created[1] !== 'map') made.elements.push({ type: created[1], id: b.id });
        keep();
      }
    }
    if (m === 'POST' && /\/account\/worlds\/[^/]+\/keys\/?$/.test(u)) {
      const b = await r.json().catch(() => null);
      if (typeof b?.id === 'string' && typeof b?.key === 'string') {
        secret.keys.set(b.id, b.key);
        made.pageKeys.push(b.id);
        keep();
      }
    }
  });
  const shot = (name) => page.screenshot({ path: `.scratch/live/board-link-${which}-${name}.png` }).catch(() => {});
  const until = (fn, arg, ms = 30_000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 100 }).then(() => true, () => false);
  const board = () => page.evaluate(() => window.__mapper.board);
  const pinsDrawn = () => page.evaluate(() => window.__mapper.pins());
  const screenOf = (x, y) => page.evaluate(([a, b]) => window.__mapper.pointOf(a, b, 0), [x, y]);
  const mark = () => page.evaluate(() => { window.__old = true; }).catch(() => {});
  async function drag(from, to) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 10, from.y + ((to.y - from.y) * i) / 10);
    await page.mouse.up();
  }
  /** Every write answered; a PIN the board asks for typed once (CREW_WALK_<X>_PIN), its answer waited for too. */
  async function settle() {
    for (let i = 0; i < 2; i++) {
      await until(() => !window.__mapper?.board?.queued || !!window.__mapper?.board?.ask, null, 60_000);
      const b = await board();
      if (!b?.ask) return;
      if (!PIN) throw new Error(`the board asks for a PIN ("${b.ask}"): set CREW_WALK_<X>_PIN`);
      await page.fill('#board-pin', PIN);
      await page.click('.board-bar .pin-save');
      await until(() => !window.__mapper?.board?.ask, null, 30_000);
    }
  }

  /** Sign in from the home, through keel's sign-in page (typed into) and its consent page, each when it comes. */
  async function signIn(n) {
    await mark();
    await page.getByRole('button', { name: 'Sign in with OnlyWorlds' }).first().click();
    const seen = { signInPage: 0, consent: 0 };
    for (let hop = 0; hop < 6; hop++) {
      const where = await page.waitForFunction((host) => {
        if (window.__old) return null;
        if (location.hostname === 'www.onlyworlds.com') {
          if (document.querySelector('input[name="login"]') && document.querySelector('input[name="password"]')) return 'signin';
          if (document.querySelector('button[name="decision"][value="continue"]')) return 'consent';
          return null;
        }
        if (location.hostname === host && window.__mapper && !location.pathname.startsWith('/signin') && !document.body.innerText.includes('Signing in…')) return 'mapper';
        return null;
      }, HOST, { timeout: 45_000, polling: 100 }).then((h) => h.jsonValue()).catch(() => {
        throw new Error(`sign-in ${n}: stuck at ${new URL(page.url()).hostname}${new URL(page.url()).pathname}`);
      });
      if (where === 'mapper') return seen;
      await mark();
      if (where === 'signin') {
        if (++seen.signInPage > 1) throw new Error(`sign-in ${n}: keel's sign-in page came back after the login`);
        await page.fill('input[name="login"]', login);
        await page.fill('input[name="password"]', password);
        await page.locator('form button[type="submit"]').first().click();
      } else {
        if (++seen.consent > 1) throw new Error(`sign-in ${n}: keel's consent page came back after Continue`);
        await page.locator('button[name="decision"][value="continue"]').click();
      }
    }
    throw new Error(`sign-in ${n}: not back on the mapper after six pages`);
  }
  /**
   * After a round trip: the page signed in and its token recorded (the n-th), waited for; when not, why,
   * in the page's own words (the home's line), never a secret.
   */
  async function signedInNow(n) {
    const ok = await until(() => window.__mapper?.signedIn === true, null, 20_000);
    const end = Date.now() + 10_000;
    while (made.pageTokens.length < n && Date.now() < end) await sleep(100);
    if (ok && made.pageTokens.length >= n) return { ok: true, why: '' };
    const said = (await page.locator('.said').allTextContents().catch(() => [])).filter(Boolean).join(' | ');
    return { ok: false, why: `signed in: ${ok}, tokens received: ${made.pageTokens.length}, at ${new URL(page.url()).pathname}, the page says: ${said || 'nothing'}` };
  }

  /** From the signed-in home, the world's card, then (when named) one of its maps. */
  async function openWorld(mapId = null) {
    await page.waitForSelector(`.mine .world-card[data-world="${made.world}"] a.wc-link`, { timeout: 30_000 });
    await page.click(`.mine .world-card[data-world="${made.world}"] a.wc-link`);
    await page.waitForSelector('.world-page', { timeout: 30_000 });
    if (!mapId) return;
    await page.click(`button.map-row[data-map="${mapId}"]`);
    await until(() => window.__mapper?.scene?.complete === true && window.__mapper?.board?.on === true);
  }

  // ---- 2. sign in, the world from its card, the walk's plan as a board
  await page.goto(`${BASE}/`);
  await page.waitForSelector('.home-head', { timeout: 30_000 });
  const first = await signIn(1);
  const in1 = await signedInNow(1);
  check('signed in through keel’s mapper entry', in1.ok, `sign-in page ${first.signInPage}, consent page ${first.consent ? 'shown, Continue pressed' : 'not shown'}${in1.ok ? '' : `; ${in1.why}`}`);
  await openWorld(made.map);
  check('the walk’s plan opens as a board, and no key is made before a change', (await board())?.on === true && made.pageKeys.length === 0);

  // ---- 3. a sketch, made a Character
  await page.click('.new-sketch');
  await page.waitForSelector('#sketch-name', { state: 'visible', timeout: 10_000 });
  await page.fill('#sketch-name', 'Walk wren');
  await page.press('#sketch-name', 'Enter');
  await until(() => window.__mapper.board.sketches.some((k) => k.name === 'Walk wren'));
  const sk = (await board()).sketches.find((k) => k.name === 'Walk wren');
  const at = await screenOf(sk.x, sk.y);
  await page.mouse.click(at.x, at.y);
  await page.waitForSelector('.sketch-card .type-row[data-type="character"]', { timeout: 10_000 });
  await page.click('.sketch-card .type-row[data-type="character"]');
  await settle();
  const wren = made.elements.find((e) => e.type === 'character');
  const wrenPin = made.pins[2];
  const wrenRead = wren ? await direct('GET', `/character/${wren.id}/`, { key: secret.walkKey }) : { status: 0 };
  const pinRead = wrenPin ? await direct('GET', `/pin/${wrenPin}/`, { key: secret.walkKey }) : { status: 0 };
  check('the sketch made a Character, then placed where it stood, both read back', wrenRead.status === 200 && wrenRead.json?.name === 'Walk wren' && pinRead.status === 200 && pinRead.json?.element_id === wren?.id && Math.abs(pinRead.json.x - sk.x) <= 1 && Math.abs(pinRead.json.y - sk.y) <= 1, JSON.stringify([wrenRead.status, pinRead.status, pinRead.json?.x, pinRead.json?.y, sk.x, sk.y]));
  await shot('promoted');

  // ---- 4. a line from the Character to a Location: exactly linkFields; birthplace chosen and read back
  /** Link to… from the element pinned at a point, to another element: the offers drawn. */
  async function offersFrom(xy, other) {
    if (await page.locator('.card .card-bar .close').isVisible().catch(() => false)) await page.click('.card .card-bar .close');
    const p = await screenOf(xy[0], xy[1]);
    await page.mouse.click(p.x, p.y);
    await page.waitForSelector('.card .link-to', { state: 'visible', timeout: 10_000 });
    await page.click('.card .link-to');
    await page.click(`.card .link-target[data-el="${other}"]`);
    await page.waitForSelector('.card .offer', { timeout: 10_000 });
    // A person's pace: within half a second a press where the target stood is the second half of a double click.
    await page.waitForTimeout(550);
    return page.evaluate(() => [...document.querySelectorAll('.card .offer')].map((b) => b.getAttribute('data-field')));
  }
  const offered = await offersFrom([pinRead.json?.x ?? sk.x, pinRead.json?.y ?? sk.y], HARBOUR);
  const wantCL = linkFields('character', 'location').map((f) => f.field);
  check('Character to Location offers exactly what linkFields gives', JSON.stringify(offered) === JSON.stringify(wantCL), `${offered.join(',')} / ${wantCL.join(',')}`);
  await page.click('.card .offer[data-field="birthplace"]');
  await settle();
  const linked = wren ? await direct('GET', `/character/${wren.id}/`, { key: secret.walkKey }) : { status: 0 };
  check('birthplace chosen, read back from the API', linked.status === 200 && linked.json?.birthplace === HARBOUR, JSON.stringify(linked.json?.birthplace));
  check('nothing refused', !(await board())?.status, (await board())?.status ?? '');
  await shot('linked');

  // ---- 5. a line from one Location to the other: five offered
  const five = await offersFrom(AT.harbour, MILL);
  check('Location to Location offers five', five.length === 5 && JSON.stringify(five) === JSON.stringify(linkFields('location', 'location').map((f) => f.field)), five.join(','));
  await page.click('.card .link-cancel');

  // ---- 6. sign out, from the home
  await page.click('button.back');
  await page.waitForSelector('.world-page', { timeout: 30_000 });
  await page.click('.crumb a');
  await page.waitForSelector('button.signout', { timeout: 30_000 });
  await page.click('button.signout');
  const out = await until((t) => (document.querySelector('.home .said')?.textContent ?? '').startsWith(t), SIGNED_OUT, 30_000);
  check('Sign out says the sign-in is removed', out, await page.locator('.home .said').textContent().catch(() => ''));
  check('no page error', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  check('the walk ran to its end', false, String(e?.message ?? e).split(String.fromCharCode(10))[0]);
} finally {
  clearTimeout(watchdog);
  await cleanup().catch((e) => check('teardown ran', false, String(e?.message ?? e)));
}
console.log(`live-board-link${PLAYED ? ' (played)' : ''} ${which}: ${failures ? `${failures} failed` : 'all passed'}`);
process.exit(failures ? 1 : 0);
