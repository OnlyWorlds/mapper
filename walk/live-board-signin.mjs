// The signed-in board, walked live after the flight: the FLOWN mapper at https://maps.onlyworlds.com
// (the only origin that offers Sign in) against real keel, on one crew account, at a desk.
//   1. The walk's own token (a password sign-in, never printed), the account's worlds read on it, and
//      one world the account owns chosen; a write key of the walk's own is minted on it for the
//      teardown, its id recorded; three Characters seeded on that key to place (a crew world may hold
//      no elements), each recorded by its id before it is sent.
//   2. Sign in on the mapper through keel's sign-in page (the login typed, never printed) and its
//      consent page when asked; the world opened from its card.
//   3. New map (the world's PIN typed where it is asked); three elements placed, one moved, its move
//      undone. The key the sign-in made is recorded by its id as the page receives it. Then a fourth Character
//      with no Pin, from its own page: a press on the map opens it chosen, and the next press puts it down.
//   4. Reload: signed out (the first sign-in's token, revoked as the page left, and the key bound to it,
//      read back and said: best effort, never counted). Sign in again (no consent page now), the map opened: the board
//      as it was left. One change (a move, then its undo), so this sign-in makes its own key.
//   5. Sign out, from the home. Read back with the walk's own calls: that key answers 401 on /me, and
//      that token 401 on /account.
// In a finally: the Pins, the Map and the seeded Characters, deleted by their recorded ids on the
// walk's key and read back gone; every key and token the page made, still live, revoked by its recorded id and read
// back 401; the walk's key, then its token, revoked by id and read back 401. Every id is written to
// .scratch/live-board-signin-ids.json as it is made, so a walk cut short leaves its record.
//
//   CREW_WALK_<X>_LOGIN=… CREW_WALK_<X>_PASSWORD=… [CREW_WALK_<X>_PIN=…] [LIVE_WORLD=<id>] node walk/live-board-signin.mjs <b|c|d> [chromium|firefox]
//
// CREW_WALK_<X>_PIN is the account's PIN (its worlds' PIN), typed only where the page asks for it and sent on
// the walk's own writes; X is the letter in upper case, and the values come from outside the repository (the
// team's walk-accounts runner sets them), read from the environment, never printed. LIVE_WORLD names the world (one the
// account owns); without it, the first the account owns. MAPPER_URL reads another host (Sign in is
// offered only on maps.onlyworlds.com). Claim the account first, as the crew's other walks do.
//
// LIVE_PLAYED=1 walks the same steps against the played keel (walk/keel.mjs: its account routes, a
// played sign-in page and consent page) and this build (dist, or MAPPER_DIST) served as
// https://maps.onlyworlds.com inside the browser, nothing reaching any server: the script's own check.
//   LIVE_PLAYED=1 [LIVE_PLAYED_CONSENTED=1] node walk/live-board-signin.mjs [chromium|firefox]
// (LIVE_PLAYED_CONSENTED=1: the played keel remembers an earlier consent, as keel does for `mapper`.)
import { chromium, firefox } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { OwV2Client } from '@onlyworlds/sdk';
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
    console.error('usage: node walk/live-board-signin.mjs <b|c|d> [chromium|firefox], with CREW_WALK_<X>_LOGIN and _PASSWORD set; or LIVE_PLAYED=1');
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
const RECORD = '.scratch/live-board-signin-ids.json';
const made = { world: null, characters: [], map: null, pins: [], pageKeys: [], pageTokens: [], walkKey: null, walkToken: null };
const keep = () => writeFileSync(RECORD, JSON.stringify(made, null, 2));
keep();
/** Secrets by id, in memory only: the page's keys and tokens (for their read-back), the walk's own. */
const secret = { keys: new Map(), tokens: new Map(), walkKey: null, walkToken: null };

// ---- the played keel, its sign-in pages, and the host
const PW = '0196d0c4-0000-7000-8000-000000000001';
const keel = PLAYED
  ? playedKeel({
      worlds: [{
        id: PW, name: 'Walker’s harbour', owner: 'walker', pin: PLAYED_PIN,
        // As the crew's walk world is kept: no Characters (the walk seeds its own), one Location, so the list opens on another type.
        rows: { map: [], location: [{ id: '0196d0c4-0000-7000-8000-000000000200', name: 'Harbour' }] },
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
  // The Pins and the Map, on the walk's key, each read back gone.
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
    const chars = [];
    for (const id of made.characters) {
      const d = await direct('DELETE', `/character/${id}/`, { key: secret.walkKey });
      chars.push([id, d.status, (await direct('GET', `/character/${id}/`, { key: secret.walkKey })).status]);
    }
    if (chars.length) check('teardown: every Character the walk seeded deleted by id and read back gone', chars.every((r) => r[2] === 404 || r[2] === 410), JSON.stringify(chars));
  } else if (made.map || made.pins.length || made.characters.length) check('teardown: the walk has a key to delete what it made', false, `left: map ${made.map}, pins ${made.pins.join(', ')}, characters ${made.characters.join(', ')}`);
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
  // Three Characters of the walk's own to place (the world may hold none), each recorded by its id
  // before it is sent, so a lost answer is torn down too.
  const SEED = ['Ada', 'Ben', 'Cy'];
  for (const name of SEED) {
    const id = crypto.randomUUID();
    made.characters.push(id);
    keep();
    const c = await direct('POST', '/character/', { key: secret.walkKey, body: { id, name } });
    if (c.status !== 201) throw new Error(`the Character ${name} was not made (${c.status})`);
  }
  check('three Characters seeded on the walk’s key, each recorded by its id', made.characters.length === 3);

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
  // Each key's `bound`, as its mint answered it.
  const boundOf = new Map();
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
    if (m === 'POST' && /\/account\/worlds\/[^/]+\/keys\/?$/.test(u)) {
      const b = await r.json().catch(() => null);
      if (typeof b?.id === 'string' && typeof b?.key === 'string') {
        secret.keys.set(b.id, b.key);
        boundOf.set(b.id, b.bound);
        made.pageKeys.push(b.id);
        keep();
      }
    }
  });
  const shot = (name) => page.screenshot({ path: `.scratch/live/board-signin-${which}-${name}.png` }).catch(() => {});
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

  // ---- 2. sign in, the world from its card
  await page.goto(`${BASE}/`);
  await page.waitForSelector('.home-head', { timeout: 30_000 });
  const first = await signIn(1);
  const in1 = await signedInNow(1);
  // The consent page comes once per person: keel keeps the consent through the token's revoke and end.
  check('signed in through keel’s mapper entry', in1.ok, `sign-in page ${first.signInPage}, consent page ${first.consent ? 'shown (1), Continue pressed' : 'not shown (0): an earlier consent is remembered'}${in1.ok ? '' : `; ${in1.why}`}`);
  await openWorld();
  check('the owner’s world offers New map, and no key is made before a change', (await page.locator('.new-map-open').count()) === 1 && made.pageKeys.length === 0);

  // ---- 3. New map; three placed, one moved, its move undone
  await page.click('.new-map-open');
  const name = `Board walk ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
  await page.fill('#new-map-name', name);
  await page.click('.make-map');
  // A world with a PIN asks for it in the form (nothing was written yet).
  const asked = await Promise.race([
    page.waitForSelector('.new-map-form .pin-ask:not([hidden])', { timeout: 30_000 }).then(() => true),
    until((n) => window.__mapper?.scene?.complete === true && document.querySelector('.map-name')?.textContent === n, name, 30_000).then(() => false),
  ]).catch(() => false);
  if (asked) {
    if (!PIN) throw new Error('New map asks for the world’s PIN: set CREW_WALK_<X>_PIN');
    await page.fill('#new-map-pin', PIN);
    await page.click('.new-map-form .pin-save');
  }
  await until((n) => window.__mapper?.scene?.complete === true && document.querySelector('.map-name')?.textContent === n, name, 60_000);
  made.map = new URL(page.url()).searchParams.get('map');
  keep();
  const mapRead = made.map ? await direct('GET', `/map/${made.map}/`, { key: secret.walkKey }) : { status: 0 };
  check('New map: a Map 2000 by 2000 in the world, its page a board, on a key the sign-in made', mapRead.status === 200 && mapRead.json?.width === 2000 && (await board())?.on === true && made.pageKeys.length === 1, `${mapRead.status}, ${asked ? 'its PIN asked in the form' : 'no PIN asked'}, ${made.pageKeys.length} key(s) made`);
  await shot('made');

  // The list on Characters, and the walk's three by their ids (the world's own elements left alone).
  await page.selectOption('#board-type', 'character');
  const seeded = await until((ids) => ids.every((id) => !!document.querySelector(`.board-row[data-el="${id}"]`)), made.characters);
  if (!seeded) throw new Error('the seeded Characters are not in the list');
  const spots = [[400, 1400], [800, 1400], [1200, 1400]];
  for (let i = 0; i < 3; i++) {
    const row = page.locator(`.board-row[data-el="${made.characters[i]}"]`);
    await row.scrollIntoViewIfNeeded();
    const b = await row.boundingBox();
    await drag({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, await screenOf(spots[i][0], spots[i][1]));
    await settle();
    for (const p of await pinsDrawn()) {
      const id = p.id.replace(/^pin:/, '');
      if (!made.pins.includes(id)) made.pins.push(id);
    }
    keep();
  }
  const placed = await Promise.all(made.pins.map((id) => direct('GET', `/pin/${id}/`, { key: secret.walkKey })));
  check('three placed: three Pins in the world, each where it was dropped', made.pins.length === 3 && placed.every((r, i) => r.status === 200 && Math.abs(r.json.x - spots[i][0]) <= 6 && Math.abs(r.json.y - spots[i][1]) <= 6), JSON.stringify(placed.map((r) => [r.status, r.json?.x, r.json?.y])));
  const pinKeys = new Set(made.pageKeys);
  check('every write went on the one key the sign-in made', made.pageKeys.length === 1 && pinKeys.size === 1, `${made.pageKeys.length} key(s)`);
  check('the key the sign-in made is bound to its token (the mint answered `bound: true`)', boundOf.get(made.pageKeys[0]) === true, String(boundOf.get(made.pageKeys[0])));

  // Move the second, then undo the move.
  await drag(await screenOf(spots[1][0], spots[1][1]), await screenOf(spots[1][0] + 150, spots[1][1] - 300));
  await settle();
  const moved = await direct('GET', `/pin/${made.pins[1]}/`, { key: secret.walkKey });
  check('one moved', moved.status === 200 && Math.abs(moved.json.x - spots[1][0] - 150) <= 6 && Math.abs(moved.json.y - spots[1][1] + 300) <= 6, JSON.stringify([moved.json?.x, moved.json?.y]));
  const undoWords = (await board())?.undo ?? '';
  await page.click('.board-bar .undo');
  await settle();
  const undone = await direct('GET', `/pin/${made.pins[1]}/`, { key: secret.walkKey });
  check('its move undone: the Pin back where it was dropped', undoWords.startsWith('Undo moving ') && undone.status === 200 && Math.abs(undone.json.x - spots[1][0]) <= 6 && Math.abs(undone.json.y - spots[1][1]) <= 6, `${undoWords} -> ${JSON.stringify([undone.json?.x, undone.json?.y])}`);
  check('nothing refused', !(await board())?.status, (await board())?.status ?? '');
  await shot('three');

  // ---- 3b. from an element's own page: it has no Pin, a press on the map opens it chosen, the next puts it down
  const late = crypto.randomUUID();
  made.characters.push(late);
  keep();
  const lateMade = await direct('POST', '/character/', { key: secret.walkKey, body: { id: late, name: 'Dov' } });
  if (lateMade.status !== 201) throw new Error(`the Character Dov was not made (${lateMade.status})`);
  await page.evaluate((q) => { window.history.pushState(null, '', q); window.dispatchEvent(new PopStateEvent('popstate')); }, `/?world=${made.world}&type=character&element=${late}`);
  await page.waitForSelector(`.element-maps .map-row[data-map="${made.map}"]`, { timeout: 30_000 });
  check('an element with no Pin: its page says a press on a map places it', (await page.locator('.place-on-a-map').count()) === 1);
  await shot('no-pin');
  await page.click(`.element-maps .map-row[data-map="${made.map}"]`);
  await until(() => window.__mapper?.scene?.complete === true && window.__mapper?.board?.on === true);
  const chosen = await until((id) => document.querySelector('.board-row')?.dataset.el === id && document.querySelector('.board-row').getAttribute('aria-pressed') === 'true', late, 20_000);
  check('the map opens with it chosen, first in the list', chosen);
  await shot('chosen');
  const at = await screenOf(1000, 500);
  await page.mouse.click(at.x, at.y);
  await settle();
  for (const p of await pinsDrawn()) {
    const id = p.id.replace(/^pin:/, '');
    if (!made.pins.includes(id)) made.pins.push(id);
  }
  keep();
  const put = made.pins.length === 4 ? await direct('GET', `/pin/${made.pins[3]}/`, { key: secret.walkKey }) : { status: `${made.pins.length} Pins` };
  check('one press puts it down: one Pin more in the world, where it was pressed', put.status === 200 && Math.abs(put.json.x - 1000) <= 6 && Math.abs(put.json.y - 500) <= 6, JSON.stringify([put.status, put.json?.x, put.json?.y]));

  // ---- 4. reload: signed out; sign in again; the board as it was left
  const asLeft = Object.fromEntries((await pinsDrawn()).map((p) => [p.id.replace(/^pin:/, ''), [Math.round(p.x), Math.round(p.y)]]));
  await page.reload();
  await page.waitForFunction(() => !!window.__mapper, null, { timeout: 30_000 });
  check('a reload is signed out', (await page.evaluate(() => window.__mapper.signedIn)) === false);
  // The first sign-in's token is revoked as the page leaves, and its key with it (bound to the token):
  // one request, keepalive, best effort (a page that leaves can lose it; the README's known gap). Read
  // back in that order: the token first, waited for until it reads 401 (the keepalive DELETE is not
  // waited for by the page, so a read sent before it lands still answers 200), then its bound key at
  // 0, 5 and 30 s, which keel revokes in the same commit as the token. A token still live after 8 s
  // means the leaving request was lost: said, not counted; the teardown takes back by id what is live.
  const firstToken = await until401(() => tokenStatus(secret.tokens.get(made.pageTokens[0])));
  if (firstToken === 401) {
    const firstKeyKey = secret.keys.get(made.pageKeys[0]);
    const reads = [await keyStatus(firstKeyKey)];
    await sleep(5000);
    reads.push(await keyStatus(firstKeyKey));
    await sleep(25000);
    reads.push(await keyStatus(firstKeyKey));
    check("after the reload, the leaving page's token reads 401, and its bound key reads 401 at 0, 5 and 30 s after", reads.every((s) => s === 401), JSON.stringify(reads));
  } else {
    note(`after the reload, the first sign-in's token still reads ${firstToken} after 8 s (the leaving page's revoke was lost: the teardown takes it and its key back by id)`);
  }
  await page.goto(`${BASE}/`);
  await page.waitForSelector('.home-head', { timeout: 30_000 });
  const second = await signIn(2);
  const in2 = await signedInNow(2);
  check('signed in again, straight through (no sign-in page, no consent page)', in2.ok && second.signInPage === 0 && second.consent === 0, `${JSON.stringify(second)}${in2.ok ? '' : `; ${in2.why}`}`);
  await openWorld(made.map);
  const again = Object.fromEntries((await pinsDrawn()).map((p) => [p.id.replace(/^pin:/, ''), [Math.round(p.x), Math.round(p.y)]]));
  check('the board as it was left: the same three Pins where they stood', JSON.stringify(Object.keys(again).sort()) === JSON.stringify(made.pins.slice().sort()) && made.pins.every((id) => JSON.stringify(again[id]) === JSON.stringify(asLeft[id])), JSON.stringify(again));
  check('no key made by reading the board again', made.pageKeys.length === 1, `${made.pageKeys.length} key(s)`);
  await shot('again');
  // A change in this sign-in makes its own key: the third Pin moved, then the move undone.
  const third = made.pins[2];
  const at3 = again[third];
  await drag(await screenOf(at3[0], at3[1]), await screenOf(at3[0] - 200, at3[1] - 200));
  await settle();
  await page.click('.board-bar .undo');
  await settle();
  const back3 = await direct('GET', `/pin/${third}/`, { key: secret.walkKey });
  check('a change in the second sign-in makes its own key, and its undo puts the Pin back', made.pageKeys.length === 2 && back3.status === 200 && back3.json?.x === at3[0] && back3.json?.y === at3[1], `${made.pageKeys.length} key(s), ${JSON.stringify([back3.json?.x, back3.json?.y])}`);

  // ---- 5. sign out from the home; the key and the tokens read back 401
  await page.click('button.back');
  await page.waitForSelector('.world-page', { timeout: 30_000 });
  await page.click('.crumb a');
  await page.waitForSelector('button.signout', { timeout: 30_000 });
  await page.click('button.signout');
  const out = await until((t) => (document.querySelector('.home .said')?.textContent ?? '').startsWith(t), SIGNED_OUT, 30_000);
  check('Sign out says the sign-in is removed', out, await page.locator('.home .said').textContent().catch(() => ''));
  // Sign out revokes the token, which takes the key bound to it, then the key by its id: both read back 401.
  const keyBack = await until401(() => keyStatus(secret.keys.get(made.pageKeys[1])));
  check('after Sign out, the key that sign-in made reads back 401', keyBack === 401, String(keyBack));
  const tokBack = await until401(() => tokenStatus(secret.tokens.get(made.pageTokens[1])));
  check('after Sign out, its token reads back 401', tokBack === 401, String(tokBack));
  check('no page error', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  check('the walk ran to its end', false, String(e?.message ?? e).split(String.fromCharCode(10))[0]);
} finally {
  clearTimeout(watchdog);
  await cleanup().catch((e) => check('teardown ran', false, String(e?.message ?? e)));
}
console.log(`live-board-signin${PLAYED ? ' (played)' : ''} ${which}: ${failures ? `${failures} failed` : 'all passed'}`);
process.exit(failures ? 1 : 0);
