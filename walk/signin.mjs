// Sign in with OnlyWorlds and the home, played. Playwright serves https://maps.onlyworlds.com from a
// build under the host's own rules (walk/host.mjs: the callback page, _headers, 404 for an unknown
// path) and plays keel: the authorize and consent pages, the token exchange, the account's worlds,
// world reads on the token, the token's revoke, and a token that ends (401). keel's `maps` entry
// keeps consent through revokes (consent_outlives_tokens), so a second sign-in goes straight
// through. Nothing reaches the real server. What it cannot see: the host's own rules beyond
// host.mjs, and real keel (the live walk, once the client is live).
//   npm run build && node walk/signin.mjs [chromium|firefox]      (both viewports)
// The played walk (walk/played.mjs) runs it as its section `signin`. MAPPER_DIST serves another build.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { fixtureCounts } from './fixture-counts.mjs';
import { hostFor } from './host.mjs';
import { keyOf, MOPPETOPIA as M, M_MAP } from './worlds.mjs';
import { engineOwn, engineOwnError } from './engine-lines.mjs';

const PROD = 'https://maps.onlyworlds.com';
const CALLBACK = `${PROD}/signin/callback`;
const OTHER = 'https://elsewhere.example';
const ENDED = 'Your sign-in ended on OnlyWorlds, so the mapper is signed out. Sign in again to go on.';
const LEFT = 'You left the page, so the mapper signed you out.';
const SIGNED_OUT = 'Signed out, and the sign-in is removed from your OnlyWorlds account.';
const ALREADY = 'That sign-in is no longer waiting here';
const NO_STORAGE = 'This browser keeps no storage for the mapper';
// The home's cards, and the rows a build before them drew, so a control build fails each check, not the wait.
const HOME_CARDS = '.demos .world-card, .demos .world-row';
const MINE_CARDS = '.mine .world-card, .mine .world-row';

const wid = (w, n) => `${w}-${w.slice(0, 4)}-7${w.slice(0, 3)}-8${w.slice(0, 3)}-${String(n).padStart(12, '0')}`;
const SALT = '11111111-1111-7111-8111-111111111111'; // owned, private: two maps, an element on none
const JOIN = '22222222-2222-7222-8222-222222222222'; // joined as a contributor, private
const BETA = '33333333-3333-7333-8333-333333333333'; // owned, no maps
const OLD = '44444444-4444-7444-8444-444444444444'; // on the list, but its maps answer 404 now
const S1 = wid('11111111', 1); // Harbour plan, a top map
const S2 = wid('11111111', 2); // Old town, under the Harbour plan
const NOPIN = wid('11111111', 30); // an element no Pin places
const ODD = wid('11111111', 40); // placed by a Pin whose element_type is "account": a stranger's word, never a path
const J1 = wid('22222222', 1);
const WORLDS = [
  { id: JOIN, name: 'Alpha Shared', role: 'collaborator', member_role: 'contributor', public_read: false, keys: [] },
  { id: SALT, name: 'Saltmere Coast', role: 'owner', public_read: false, keys: [] },
  { id: OLD, name: 'Old Guild', role: 'collaborator', member_role: 'guest', public_read: false, keys: [] },
  { id: M, name: 'Moppetopia', role: 'owner', public_read: true, keys: [] },
  { id: BETA, name: 'beta', role: 'owner', public_read: false, keys: [] },
];
const MANY = Array.from({ length: 40 }, (_, i) => ({ id: `55555555-5555-7555-8555-${String(i + 1).padStart(12, '0')}`, name: `World ${String(i + 1).padStart(2, '0')}`, role: i % 3 ? 'owner' : 'collaborator', member_role: i % 3 ? undefined : 'contributor', public_read: false, keys: [] }));
const SALT_ROWS = {
  map: [{ id: S2, type: 'map', name: 'Old town', width: 600, height: 400, parent_map: S1, hierarchy: 1 }, { id: S1, type: 'map', name: 'Harbour plan', width: 1000, height: 800, hierarchy: 0 }],
  pin: [
    { id: wid('11111111', 10), type: 'pin', name: 'pin', map: S1, element_type: 'location', element_id: wid('11111111', 20), x: 100, y: 100 },
    { id: wid('11111111', 11), type: 'pin', name: 'pin', map: S1, element_type: 'location', element_id: wid('11111111', 21), x: 300, y: 200 },
    { id: wid('11111111', 12), type: 'pin', name: 'pin', map: S1, element_type: 'account', element_id: ODD, x: 500, y: 300 },
  ],
  location: [{ id: wid('11111111', 20), type: 'location', name: 'Saltmere', partner: wid('11111111', 21) }, { id: wid('11111111', 21), type: 'location', name: 'Gull Rock' }, { id: NOPIN, type: 'location', name: 'The Drowned Bell' }],
};
const PLAYED = {
  [SALT]: SALT_ROWS,
  [JOIN]: { map: [{ id: J1, type: 'map', name: 'Shared chart', width: 500, height: 500 }], pin: [], location: [] },
  [BETA]: { map: [], pin: [], location: [] },
};
for (const w of MANY) PLAYED[w.id] = { map: [{ id: w.id.replace(/-5555-7555/, '-6666-7666'), type: 'map', name: `${w.name} chart`, width: 400, height: 300 }], pin: [], location: [] };
// Section H's worlds: names a person orders by number (Map 9 before Map 10), one whose read fails once
// at the server, one whose read fails once on the network, and one shared.
const hw = (n) => wid('99999999', n);
const HARD = [
  { id: hw(1), name: 'Atlas', role: 'owner', public_read: false, keys: [] },
  { id: hw(2), name: 'Brook', role: 'owner', public_read: false, keys: [] },
  { id: hw(3), name: 'Cove', role: 'owner', public_read: false, keys: [] },
  { id: hw(4), name: 'Map 10', role: 'owner', public_read: false, keys: [] },
  { id: hw(5), name: 'Map 9', role: 'owner', public_read: false, keys: [] },
  { id: hw(6), name: 'Shore', role: 'collaborator', member_role: 'contributor', public_read: false, keys: [] },
];
for (const w of HARD) PLAYED[w.id] = { map: [{ id: w.id.replace(/0000000000(\d\d)$/, '0000000001$1'), type: 'map', name: `${w.name} chart`, width: 400, height: 300 }], pin: [], location: [] };
/** The 3D layout's kept pictures on this device: their keys, and a planted one. */
const holdKeys = (page) => page.evaluate(() => new Promise((ok) => {
  const req = indexedDB.open('mapper-holds');
  req.onerror = () => ok(null);
  req.onsuccess = () => {
    const d = req.result;
    if (!d.objectStoreNames.contains('times')) {
      d.close();
      return ok([]);
    }
    const g = d.transaction('times').objectStore('times').getAllKeys();
    g.onsuccess = () => {
      d.close();
      ok(g.result.map(String).sort());
    };
    g.onerror = () => ok(null);
  };
}));
const plantHold = (page, key) => page.evaluate((k) => new Promise((ok) => {
  const req = indexedDB.open('mapper-holds', 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore('points');
    req.result.createObjectStore('times');
  };
  req.onsuccess = () => {
    const d = req.result;
    const tx = d.transaction(['points', 'times'], 'readwrite');
    tx.objectStore('points').put({ v: 1, key: k, at: Date.now(), ids: ['x'], xyz: new Float64Array([0, 0, 0]) }, k);
    tx.objectStore('times').put(Date.now(), k);
    tx.oncomplete = () => {
      d.close();
      ok(true);
    };
  };
}), key);
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const waitFor = async (pred, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (pred()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return pred();
};

/**
 * The sign-in sections for one viewport. `check(label, ok, detail)` counts; `shot(name)` names a
 * screenshot file. Each scenario runs in a fresh context of its own.
 */
export async function signinWalk({ browser, which, vp, opts, check, dist = 'dist', fx, only = null }) {
  const host = hostFor(dist);
  const phone = vp === 'phone';
  mkdirSync('.scratch/shots', { recursive: true });
  let shotN = 0;

  async function session(worlds = WORLDS, { noStorage = false } = {}) {
    // WALK_SCHEME=dark takes the shots in the dark theme.
    const ctx = await browser.newContext({ ...opts, colorScheme: process.env.WALK_SCHEME === 'dark' ? 'dark' : 'light' });
    if (noStorage) {
      await ctx.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } });
      });
    }
    // Each request the page sends that is not a GET, with keepalive, kept across an unload.
    await ctx.addInitScript(() => {
      const real = window.fetch;
      window.fetch = (input, init) => {
        const m = init?.method ?? 'GET';
        if (m !== 'GET') {
          try {
            localStorage.setItem('__walk_fetch', `${localStorage.getItem('__walk_fetch') ?? ''}${m} ${String(input)} keepalive=${init?.keepalive} | `);
          } catch {
            /* a context with no storage */
          }
        }
        return real(input, init);
      };
    });
    const page = await ctx.newPage();
    const errors = [];
    const consoleText = [];
    page.on('pageerror', (e) => engineOwnError(which, e) || errors.push(String(e)));
    page.on('console', (m) => {
      consoleText.push(m.text());
      if (m.type() === 'error' && !engineOwn(which, m.text()) && !/^Failed to load resource|CORS request did not succeed/.test(m.text())) errors.push(m.text());
      if (/Content Security Policy|Content-Security-Policy/i.test(m.text()) && !engineOwn(which, m.text())) errors.push(m.text());
    });
    const keel = {
      tokens: new Map(), minted: 0, consent: false, consentShown: 0, authorized: 0, calls: [], challenge: '', code: '', worlds,
      holdToken: false, releaseToken: null, tokenAsked: 0, delayMs: 0, open: 0, most: 0, offList: [], failOnce: new Map(),
      // Mints asked (each one), the keys made, and whether the account has no PIN (a member's write key then waits).
      mints: [], keysMade: [], noPin: false,
    };
    const live = () => [...keel.tokens.values()].filter((t) => !t.revoked);
    await ctx.route('https://www.onlyworlds.com/**', async (r) => {
      const req = r.request();
      const u = new URL(req.url());
      const m = req.method();
      const hd = req.headers();
      const bearer = (hd.authorization ?? '').replace(/^Bearer /, '') || null;
      const call = { m, path: u.pathname, q: u.search, world: u.searchParams.get('world'), bearer, at: Date.now() };
      keel.calls.push(call);
      const cors = { 'access-control-allow-origin': PROD, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'Retry-After, RateLimit-Remaining, RateLimit-Reset' };
      const send = async (a) => {
        keel.open++;
        keel.most = Math.max(keel.most, keel.open);
        try {
          if (keel.delayMs && m === 'GET') await new Promise((res) => setTimeout(res, keel.delayMs));
          await r.fulfill(a);
        } catch {
          /* the page aborted it: a late answer to nobody */
        } finally {
          keel.open--;
        }
      };
      const json = (status, body) => send({ status, contentType: 'application/json', headers: cors, body: body === null ? '' : JSON.stringify(body) });
      if (m === 'OPTIONS') return r.fulfill({ status: 204, headers: cors, body: '' });
      if (u.pathname === '/signin/authorize') {
        keel.authorized++;
        keel.challenge = u.searchParams.get('code_challenge');
        keel.code = `c0de-${keel.authorized}`;
        const state = u.searchParams.get('state');
        const back = `${CALLBACK}?code=${keel.code}&state=${state}`;
        const cancel = `${CALLBACK}?error=access_denied&state=${state}`;
        const ok = u.searchParams.get('client_id') === 'mapper' && u.searchParams.get('redirect_uri') === CALLBACK && u.searchParams.get('code_challenge_method') === 'S256';
        if (!ok) return r.fulfill({ status: 400, contentType: 'text/html', body: '<p>unknown client</p>' });
        // keel answers at once when consent exists (a 302 in keel; a replace here), else its consent page.
        if (keel.consent) return r.fulfill({ status: 200, contentType: 'text/html', headers: { 'cache-control': 'no-store' }, body: `<script>location.replace(${JSON.stringify(back)})</script>` });
        keel.consentShown++;
        return r.fulfill({ status: 200, contentType: 'text/html', headers: { 'cache-control': 'no-store' }, body: `<!doctype html><title>Consent</title><h1>Maps wants to read your worlds and save maps in them</h1><a id="go" href=${JSON.stringify(back)}>Continue</a> <a id="no" href=${JSON.stringify(cancel)}>Cancel</a>` });
      }
      if (u.pathname === '/api/v2/auth/token') {
        keel.tokenAsked++;
        if (keel.holdToken) {
          keel.holdToken = false;
          await new Promise((res) => (keel.releaseToken = res));
        }
        const b = JSON.parse(req.postData());
        const ok = b.grant_type === 'authorization_code' && b.code === keel.code && b.client_id === 'mapper' && b.redirect_uri === CALLBACK && b64url(createHash('sha256').update(b.code_verifier).digest()) === keel.challenge;
        if (!ok) return json(400, { error: { code: 'invalid_grant', message: 'KEEL TEXT' } });
        keel.code = '';
        keel.consent = true;
        const n = ++keel.minted;
        const token = `ow_a_${String(n).repeat(40)}`;
        keel.tokens.set(token, { id: `tok-${n}`, revoked: false });
        return json(200, { token, token_id: `tok-${n}`, token_type: 'bearer', expires_at: new Date(Date.now() + 6 * 3600e3).toISOString(), account: { id: 'acc-1', username: 'wren' } });
      }
      const p = u.pathname.replace('/api/v2', '');
      const t = bearer ? keel.tokens.get(bearer) : null;
      if (bearer && (!t || t.revoked)) return json(401, { error: { code: t ? 'key_revoked' : 'invalid_credentials', message: 'Revoked.' } });
      // A world key's mint, its lookup by Idempotency-Key and its revoke by id (the `mapper` entry's plain
      // token can mint). A member's write key while their account has no PIN is 409 pin_required.
      const keysAt = p.match(/^\/account\/worlds\/([^/]+)\/keys(?:\/([^/]+))?\/?$/);
      if (keysAt) {
        const row = keel.worlds.find((w) => w.id === decodeURIComponent(keysAt[1]));
        if (!t || !row) return json(404, { error: { code: 'not_found' } });
        if (m === 'POST' && !keysAt[2]) {
          const idem = hd['idempotency-key'] ?? null;
          keel.mints.push({ world: row.id, idem });
          if (row.role !== 'owner' && keel.noPin) return json(409, { error: { code: 'pin_required', message: 'KEEL TEXT' } });
          const id = `key-${keel.mints.length}`;
          const key = `ow_w_minted${String(keel.mints.length).padStart(30, '0')}`;
          keel.keysMade.push({ id, key, world: row.id, idem, revoked: false });
          return json(201, { id, name: '', last4: key.slice(-4), scope: 'WRITE', last_used_at: null, revoked: false, key, kept: false });
        }
        if (m === 'GET' && keysAt[2] === 'made') {
          const k = keel.keysMade.find((x) => x.world === row.id && x.idem === u.searchParams.get('key'));
          return k ? json(200, { id: k.id, name: '', last4: k.key.slice(-4), scope: 'WRITE', last_used_at: null, revoked: k.revoked, kept: false }) : json(404, { error: { code: 'not_found' } });
        }
        if (m === 'DELETE' && keysAt[2]) {
          const k = keel.keysMade.find((x) => x.world === row.id && x.id === decodeURIComponent(keysAt[2]));
          if (!k) return json(404, { error: { code: 'not_found' } });
          k.revoked = true;
          return json(204, null);
        }
        return json(405, { error: { code: 'method_not_allowed' } });
      }
      if (m === 'DELETE' && p.startsWith('/account/tokens/')) {
        const tid = decodeURIComponent(p.split('/')[3]);
        if (!t || t.id !== tid) return json(404, { error: { code: 'not_found' } });
        t.revoked = true;
        void live; // keel keeps the maps client's consent through revokes
        return json(204, null);
      }
      if (p === '/account/worlds' || p === '/account/worlds/') return t ? json(200, { data: keel.worlds }) : json(401, { error: { code: 'authentication_failed' } });
      if (m !== 'GET') return json(405, { error: { code: 'method_not_allowed' } });
      const world = call.world;
      // A world off the account's list must never be read with the token.
      if (bearer && world && !keel.worlds.some((w) => w.id === world)) keel.offList.push(world);
      if (world === OLD) return json(404, { error: { code: 'not_found', message: 'World not found.' } });
      if (m === 'GET' && p.startsWith('/map') && keel.failOnce.has(world)) {
        const how = keel.failOnce.get(world);
        keel.failOnce.delete(world);
        if (how === 'network') return r.abort('failed');
        // Never answered: the page's own time limit ends it.
        if (how === 'hang') return;
        return json(500, { error: { code: 'server_error', message: 'Played.' } });
      }
      const rows = PLAYED[world];
      if (rows) {
        if (!bearer) return json(404, { error: { code: 'not_found', message: 'World not found.' } });
        const type = p.split('/')[1];
        const one = p.split('/')[2];
        if (type === 'world') {
          const meta = keel.worlds.find((w) => w.id === world);
          return json(200, { id: world, name: meta?.name ?? 'Untitled', counts: { total: 0, types: Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v.length])) } });
        }
        let list = rows[type] ?? [];
        if (one) {
          const row = list.find((x) => x.id === one);
          return row ? json(200, row) : json(404, { error: { code: 'not_found' } });
        }
        const ids = u.searchParams.get('ids');
        if (ids) list = list.filter((x) => ids.split(',').includes(x.id));
        const mapF = u.searchParams.get('map');
        if (mapF) list = list.filter((x) => x.map === mapF);
        const el = u.searchParams.get('element');
        if (el) list = list.filter((x) => x.element_id === el);
        return json(200, { data: list, has_more: false, next_cursor: null });
      }
      const hit = fx.api[keyOf(req.url())];
      if (hit) return send({ status: hit.status, contentType: hit.type, headers: cors, body: hit.body });
      return json(404, { error: { code: 'not_found', message: 'not played' } });
    });
    await ctx.route('https://media.onlyworlds.com/**', (r) => {
      const url = r.request().url();
      const md = fx.media[url.startsWith('https://media.onlyworlds.com/cdn-cgi/image/') ? 'https://media.onlyworlds.com/worlds/moppetopia/maps/moppetopia.webp' : url];
      return md ? r.fulfill({ status: 200, contentType: md.type, headers: { 'access-control-allow-origin': '*' }, body: readFileSync(`.scratch/fixtures/media/${md.file}`) }) : r.fulfill({ status: 404, body: '' });
    });
    await ctx.route(`${PROD}/**`, (r) => {
      const u = new URL(r.request().url());
      const a = host.answer(u.pathname + u.search);
      return r.fulfill({ status: a.status, headers: a.headers, body: a.body });
    });
    await ctx.route(`${OTHER}/**`, (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Elsewhere</title><p>elsewhere</p>' }));
    const shot = (name) => page.screenshot({ path: `.scratch/shots/signin-${which}-${vp}-${String(++shotN).padStart(2, '0')}-${name}.png`, fullPage: true });
    return { ctx, page, keel, errors, consoleText, shot };
  }

  /** Mark the document, so a wait can tell a new page from the one the press left. */
  const mark = (page) => page.evaluate(() => (window.__old = true)).catch(() => {});
  /** A wait that says which step it was when it times out. */
const step = async (label, p) => {
  try {
    return await p;
  } catch (e) {
    throw new Error(`${label}: ${String(e?.message ?? e).split('\n')[0]}`);
  }
};
const settled = (page) => page.waitForFunction(() => !window.__old && !!window.__mapper && location.hostname === 'maps.onlyworlds.com' && !location.pathname.startsWith('/signin') && !document.body.innerText.includes('Signing in…'), null, { timeout: 15_000 });

  /** Press Sign in (the first one on the page), take keel's consent page when it comes, and wait for the mapper again. */
  async function signIn(page, { consent = 'continue' } = {}) {
    await mark(page);
    await page.getByRole('button', { name: 'Sign in with OnlyWorlds' }).first().click();
    await page.waitForFunction(() => !window.__old && (!!document.querySelector('#go') || (!!window.__mapper && !document.body.innerText.includes('Signing in…'))), null, { timeout: 15_000 });
    if (await page.locator('#go').count()) {
      await mark(page);
      await page.click(consent === 'cancel' ? '#no' : '#go');
    }
    await settled(page);
  }

  const mineNames = (page) => page.locator('.mine .wc-name').allTextContents();
  // A year range in a name keeps a non-breaking hyphen (U+2011): read back as a plain one.
  const demoNames = (page) => page.locator('.demos .wc-name').allTextContents().then((n) => n.map((x) => x.replace(/\u2011/g, '-')));
  const signedIn = (page) => page.evaluate(() => window.__mapper.signedIn);
  const tokenOf = (keel, n = 0) => [...keel.tokens.keys()][n];
  /** Everything a walk can read of the page, for the token: storage, the address, the walk window. */
  const exposed = (page) =>
    page.evaluate(() => {
      const m = window.__mapper;
      const view = {};
      for (const k of Object.keys(Object.getOwnPropertyDescriptors(m))) {
        try {
          view[k] = typeof m[k] === 'function' ? null : m[k];
        } catch {
          view[k] = 'threw';
        }
      }
      return { local: { ...localStorage }, session: { ...sessionStorage }, href: location.href, title: document.title, mapper: JSON.stringify(view), html: document.documentElement.outerHTML };
    });
  const leftRevoke = async (label, page, keel, token, how) => {
    const tid = keel.tokens.get(token)?.id;
    const sent = await page.evaluate(() => localStorage.getItem('__walk_fetch') ?? '');
    await page.evaluate(() => localStorage.removeItem('__walk_fetch'));
    check(`${label}: on ${how} the page sends its token's revoke, keepalive`, sent.includes(`DELETE https://www.onlyworlds.com/api/v2/account/tokens/${tid} keepalive=true`), sent.trim() || 'nothing');
    const landed = await waitFor(() => keel.tokens.get(token)?.revoked === true, 4000);
    // Chromium's routing never sees a keepalive request that outlives its page; Firefox's does.
    if (which === 'firefox') check(`${label}: keel takes the revoke on ${how}`, landed);
  };
  const section = async (name, fn) => {
    if (only && !only.includes(name) && !only.includes('signin')) return;
    try {
      await fn();
    } catch (e) {
      // The first lines name what was waited for (Playwright's second line is the locator).
      check(`${vp} signin section ${name} ran to its end`, false, String(e?.message ?? e).split('\n').slice(0, 3).join(' ').slice(0, 400));
    }
  };

  // A. A stranger's home: the demo worlds from the page itself (no read at all) as a grid of cards,
  // the ways in, the sign-in's long words folded, and a card that opens its world's page by a push,
  // Back to the home.
  await section('A', async () => {
    const { ctx, page, keel, errors, shot } = await session();
    await page.goto(`${PROD}/`);
    await page.waitForSelector(HOME_CARDS);
    const L = `${vp} stranger's home`;
    check(`${L}: the two demo worlds as cards, A to Z`, (await demoNames(page)).join('|') === 'Moppetopia|Sikelia', (await demoNames(page)).join('|'));
    // The played media host makes no small copy here (its recording holds the pictures whole), so every
    // cover gives way to the world's initial in its ring.
    await page.waitForFunction(() => [...document.querySelectorAll('.home .wc-cover img')].every((i) => i.complete), null, { timeout: 10_000 }).catch(() => {});
    const covers = await page.$$eval('.demos .world-card', (cs) => cs.map((c) => `${(c.querySelector('.wc-cover img')?.getAttribute('src') ?? '-').replace('https://media.onlyworlds.com/cdn-cgi/image/width=480,format=auto/', '')}/${c.querySelector('.wc-maps')?.textContent ?? ''}`));
    const fc = (await fixtureCounts(fx)).byId;
    const want = `worlds/moppetopia/maps/moppetopia-space-v2.webp/${fc[M].line}|worlds/sikelia/maps/sikelia-world-f9bd4f3e-ext500.webp/${fc['49501a68-179b-4a3c-8eaf-7f46f73d5fd2'].line}`;
    check(`${L}: each card leads with its small copy and says its maps and its layouts, as the recorded worlds hold them`, covers.join('|') === want, covers.join('|'));
    check(`${L}: no map cards on the home`, (await page.locator('.map-card, .cards').count()) === 0);
    check(`${L}: nothing is read from OnlyWorlds`, keel.calls.length === 0, keel.calls.map((c) => c.path).join(', '));
    check(`${L}: no picture on the home but the covers' small copies`, (await page.locator('.home img').count()) === (await page.locator('.home .wc-cover img').count()));
    check(`${L}: Sign in stands at the head's right, How sign-in works under the head`, (await page.locator('.home-head .account button.signin').count()) === 1 && (await page.locator('.home-head ~ details.how').count()) === 1);
    const press = await page.evaluate(() => { const b = document.querySelector('button.signin'); if (!b) return null; const c = getComputedStyle(b); return { bg: c.backgroundColor, edge: c.borderTopColor, ink: c.color }; });
    check(`${L}: Sign in, the page's one way in, takes the filled rung`, !!press && press.bg === press.edge && /^rgb\(/.test(press.bg) && press.ink !== press.bg, JSON.stringify(press));
    check(`${L}: Sign in with OnlyWorlds is offered on the registered origin, with the id and the key`, (await page.getByRole('button', { name: 'Sign in with OnlyWorlds' }).count()) === 1 && (await page.locator('#world-id').count()) === 1 && (await page.locator('#world-key').count()) === 1);
    const how = page.locator('.home > details.how');
    const folded = (await how.count()) === 1 && (await how.locator('summary').textContent()) === 'How sign-in works' && !(await how.locator('p').isVisible());
    if (await how.count()) await how.locator('summary').click();
    check(`${L}: the sign-in's long words fold behind "How sign-in works", which opens them in place`, folded && (await how.locator('p').isVisible().catch(() => false)) && (await how.locator('p').textContent()).includes('make a key to save maps in a world you own or build') && (await page.locator('.ways > p.hint').count()) === 0);
    check(`${L}: How sign-in works says it plainly`, (await how.locator('p').textContent().catch(() => '')) === 'Signed in, the mapper reads your worlds, and can make a key to save maps in a world you own or build. It makes that key at your first change in the world, and removes it when you sign out. Your sign-in is kept in this page’s memory. It is removed when you sign out, and ends by itself before six hours are up. A reload asks you to sign in again.', await how.locator('p').textContent().catch(() => ''));
    const widths = await page.evaluate(() => ({ page: document.scrollingElement.scrollWidth, vw: innerWidth, lefts: new Set([...document.querySelectorAll('.demos .world-card')].map((c) => Math.round(c.getBoundingClientRect().left))).size }));
    check(`${L}: the page never scrolls sideways`, widths.page <= widths.vw, JSON.stringify(widths));
    check(`${L}: the cards stand ${phone ? 'in one column on a phone' : 'side by side at a desk'}`, phone ? widths.lefts === 1 : widths.lefts === 2, JSON.stringify(widths));
    await shot('stranger-home');
    const h0 = await page.evaluate(() => history.length);
    const card = page.locator(`.demos .world-card[data-world="${M}"] a.wc-link`);
    if (await card.count()) await card.click();
    await page.waitForSelector('.map-row', { timeout: 30_000 }).catch(() => {});
    check(`${L}: a card opens its world's page by a push`, (await page.evaluate(() => location.search)) === `?world=${M}` && (await page.evaluate(() => history.length)) === h0 + 1, await page.evaluate(() => location.search));
    check(`${L}: the demo world is read without a sign-in`, keel.calls.length > 0 && keel.calls.every((c) => c.bearer === null));
    await page.goBack();
    await page.waitForSelector(HOME_CARDS);
    check(`${L}: Back returns to the home`, (await page.evaluate(() => location.pathname + location.search)) === '/' && (await demoNames(page)).length === 2);
    check(`${L}: no page error`, errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close().catch(() => {});
  });

  // B. The round trip with keel's consent page: the exchange first and alone, the address replaced,
  // the token in memory only; the home of the person's worlds, each read on the token.
  await section('B', async () => {
    const { ctx, page, keel, errors, consoleText, shot } = await session();
    const L = `${vp} signed in`;
    await page.goto(`${PROD}/`);
    await page.waitForSelector(HOME_CARDS);
    keel.holdToken = true;
    await mark(page);
    await page.getByRole('button', { name: 'Sign in with OnlyWorlds' }).click();
    await page.waitForSelector('#go', { timeout: 15_000 });
    check(`${L}: the first sign-in shows keel's consent page`, keel.consentShown === 1);
    const callbackAnswer = page.waitForResponse((r) => r.url().startsWith(CALLBACK), { timeout: 15_000 });
    await page.click('#go');
    const cb = await callbackAnswer;
    const cbh = await cb.allHeaders();
    check(`${L}: the callback page as the host serves it: 200, never cached, exactly one Referrer-Policy and it is no-referrer`, cb.status() === 200 && cbh['cache-control'] === 'no-store' && cbh['referrer-policy'] === 'no-referrer', JSON.stringify({ status: cb.status(), cache: cbh['cache-control'], referrer: cbh['referrer-policy'] }));
    await waitFor(() => keel.tokenAsked === 1, 10_000);
    await page.waitForTimeout(400);
    const during = await page.evaluate(() => ({ text: document.body.innerText, href: location.href, buttons: document.querySelectorAll('main button, main a, main input').length }));
    const before = keel.calls.filter((c) => c.path !== '/signin/authorize' && c.path !== '/api/v2/auth/token' && c.m !== 'OPTIONS');
    check(`${L}: on the callback the exchange runs first and alone, "Signing in…" with nothing to press`, before.length === 0 && during.text.includes('Signing in…') && during.buttons === 0, JSON.stringify({ before: before.map((c) => c.path), during }));
    check(`${L}: the callback's address is replaced at once, its code gone`, during.href === `${PROD}/`, during.href);
    keel.releaseToken();
    await settled(page);
    await page.waitForSelector(MINE_CARDS);
    const token = tokenOf(keel);
    check(`${L}: the home says who is signed in, offers Sign out, and no second Sign in`, (await page.textContent('.home-head .who', { timeout: 5000 }).catch(() => '')) === 'Signed in as wren' && (await page.getByRole('button', { name: 'Sign out' }).count()) === 1 && (await page.getByRole('button', { name: 'Sign in with OnlyWorlds' }).count()) === 0);
    const how = page.locator('.home > details.how');
    check(`${L}: the sign-in's long words fold behind "How sign-in works" under the head`, (await how.count()) === 1 && !(await how.locator('p').isVisible()) && ((await how.locator('p').textContent({ timeout: 5000 }).catch(() => '')) ?? '').includes('make a key to save maps in a world you own or build'));
    check(`${L}: the person's worlds, owned then joined, each A to Z`, (await mineNames(page)).join('|') === 'beta|Moppetopia|Saltmere Coast|Alpha Shared|Old Guild', (await mineNames(page)).join('|'));
    const split = await page.evaluate(() => ['own', 'shared'].map((k) => `${document.querySelector(`.mine .home-section.${k} > h2`)?.textContent}:${document.querySelectorAll(`.mine .home-section.${k} .wgrid > .world-card`).length}`).join('|'));
    check(`${L}: two sections, as the dashboard splits them: Your worlds, then Shared with you`, split === 'Your worlds:3|Shared with you:2', split);
    const roles = await page.locator('.mine .wc-role').allTextContents();
    check(`${L}: a shared card says what the world is to them; an own card has no role line, its heading says it`, roles.join('|') === 'a member (contributor)|a member (guest)' && (await page.locator('.mine .own .wc-role').count()) === 0, roles.join('|'));
    // Every card is on screen, so every card's maps are read now, in turn, with no scroll.
    await page.waitForFunction(() => document.querySelectorAll('.mine .wc-maps:not(.progress):not([hidden]), .mine .wc-fail.failure:not([hidden])').length >= 5, null, { timeout: 15_000 }).catch(() => {});
    const rows = await page.$$eval('.mine .world-card', (els) => els.map((e) => ({ name: e.querySelector('.wc-name')?.textContent, maps: e.querySelector('.wc-maps:not([hidden])')?.textContent ?? null, fail: e.querySelector('.wc-fail:not([hidden])')?.textContent ?? null, ring: e.querySelector('.wc-cover .wring')?.textContent ?? null })));
    const row = (n) => rows.find((r) => r.name === n) ?? {};
    check(`${L}: a world with nothing this reader sees says so in the count line's own shape`, row('beta').maps === '0 maps · 0 layouts' && row('beta').ring === 'B', JSON.stringify(row('beta')));
    check(`${L}: each world's card is one link into its page`, (await page.locator('.mine .world-card a.wc-link').count()) === rows.length && rows.length === 5 && (await page.locator(`.mine .world-card[data-world="${OLD}"] a.wc-link`).getAttribute('href').catch(() => null)) === '/?world=' + OLD, String(await page.locator('.mine .world-card a.wc-link').count()));
    const oldFail = await page.locator(`.mine .world-card[data-world="${OLD}"] .wc-fail`).getAttribute('role').catch(() => null);
    check(`${L}: a world on the list it can no longer read says so on its card, a quiet status with no Try again, never "no maps"`, row('Old Guild').fail === 'You no longer have access to this world. Ask its owner to add you again.' && oldFail === 'status' && (await page.locator(`.mine .world-card[data-world="${OLD}"] .retry`).count()) === 0, `${oldFail} ${JSON.stringify(row('Old Guild'))}`);
    // The failure's words stand in the card's text column, directly under the role line.
    const errAt = await page.evaluate((id) => {
      const c = document.querySelector(`.mine .world-card[data-world="${id}"]`);
      const role = c?.querySelector('.wc-role')?.getBoundingClientRect();
      const name = c?.querySelector('.wc-name')?.getBoundingClientRect();
      const words = [...(c?.querySelectorAll('.wc-maps, .wc-fail') ?? [])].find((e) => !e.hidden && e.getBoundingClientRect().width > 2 && e.textContent.startsWith('You no longer'))?.getBoundingClientRect();
      return role && name && words ? { left: Math.round(words.left - name.left), gap: Math.round(words.top - role.bottom) } : null;
    }, OLD);
    check(`${L}: a card's failure stands in its text column, directly under its role line`, !!errAt && Math.abs(errAt.left) <= 1 && errAt.gap >= 0 && errAt.gap <= 10, JSON.stringify(errAt));
    check(`${L}: the count line in one shape: a world of two plans says 2 maps · 0 layouts, its cover the ring`, row('Saltmere Coast').maps === '2 maps · 0 layouts' && row('Saltmere Coast').ring === 'S', JSON.stringify(row('Saltmere Coast')));
    check(`${L}: the demo section keeps its one name signed in`, (await page.locator('#demos-h').textContent().catch(() => '')) === 'Public worlds to try');
    check(`${L}: a demo world the person owns is shown once, in their own section, with its own count`, (await demoNames(page)).join('|') === 'Sikelia' && row('Moppetopia').maps === '2 maps · 1 layout', `${(await demoNames(page)).join('|')} ${JSON.stringify(row('Moppetopia'))}`);
    // The cover path is one: the person's own Moppetopia card shows the small copy its demo card shows signed out.
    await page.waitForFunction(() => [...document.querySelectorAll('.mine .wc-cover img')].every((i) => i.complete), null, { timeout: 10_000 }).catch(() => {});
    const ownCover = await page.evaluate((id) => { const i = document.querySelector(`.mine .world-card[data-world="${id}"] .wc-cover img`); return i ? { src: i.getAttribute('src'), loaded: i.complete && i.naturalWidth > 0 } : null; }, M);
    check(`${L}: a signed-in card leads with the same small copy as signed out`, ownCover?.src === 'https://media.onlyworlds.com/cdn-cgi/image/width=480,format=auto/worlds/moppetopia/maps/moppetopia-space-v2.webp' && ownCover.loaded === true, JSON.stringify(ownCover));
    const reads = keel.calls.filter((c) => c.m === 'GET' && c.path.startsWith('/api/v2/'));
    check(`${L}: every read carries the token as the bearer`, reads.length > 0 && reads.every((c) => c.bearer === token), reads.filter((c) => c.bearer !== token).map((c) => c.path + c.q).join(', '));
    check(`${L}: the account's worlds are read once, each card's maps once, never a /me`, reads.filter((c) => c.path === '/api/v2/account/worlds').length === 1 && reads.filter((c) => c.path === '/api/v2/map/').length === 5 && !reads.some((c) => c.path.includes('/me')), reads.map((c) => c.path).join(', '));
    check(`${L}: the home's reads run one at a time`, keel.most <= 1, `${keel.most} at once`);
    const ex = await exposed(page);
    check(`${L}: the token is in no storage, not the address, not the walk window, not the page`, !JSON.stringify(ex).includes(token) && Object.keys(ex.session).length === 0, Object.keys(ex.local).join(','));
    check(`${L}: the record and its stamp are gone after the return`, Object.keys(ex.local).filter((k) => k.startsWith('ow_signin') || k.startsWith('mapper.signin')).length === 0, Object.keys(ex.local).join(','));
    check(`${L}: the token is in no console line`, !consoleText.some((t) => t.includes(token)));
    await shot('signed-in-home');

    // M5: the demo world on the account's list is read with the token from its own card and from a
    // link, and the Maps list the home read is handed to the world's page.
    const n0 = keel.calls.length;
    const saltCard = page.locator(`.mine .world-card[data-world="${SALT}"] a.wc-link`);
    if (await saltCard.count()) await saltCard.click();
    await page.waitForSelector('.map-row', { timeout: 15_000 }).catch(() => {});
    const saltPage = await page.evaluate(() => location.search);
    // A person's pace: a press at the same place within half a second is the second half of a double click.
    await page.waitForTimeout(550);
    if (await page.locator('.map-row:has(.row-name:text-is("Harbour plan"))').count()) await page.click('.map-row:has(.row-name:text-is("Harbour plan"))');
    await page.waitForFunction(() => window.__mapper.scene?.complete, null, { timeout: 15_000 }).catch(() => {});
    const salt = keel.calls.slice(n0).filter((c) => c.world === SALT);
    check(`${L}: an own world's card opens its page on the token, its Maps list not read again, its map one press on`, saltPage === `?world=${SALT}` && salt.length > 0 && salt.every((c) => c.bearer === token) && !salt.some((c) => c.path === '/api/v2/map/') && (await page.textContent('.map-name').catch(() => '')) === 'Harbour plan', `${saltPage} ${salt.map((c) => c.path).join(', ')}`);
    // Back past the map and the world's page (a control build stayed home: no Back to take).
    if (saltPage.startsWith('?world=')) {
      await page.goBack();
      await page.goBack();
    }
    await page.waitForSelector(MINE_CARDS);
    const n1 = keel.calls.length;
    await page.fill('#world-id', M);
    await page.click('.open-form button[type=submit]');
    await page.waitForSelector('.map-row');
    const mop = keel.calls.slice(n1).filter((c) => c.world === M);
    check(`${L}: the demo world on the list, opened by its id, is read on the token as its owner`, mop.length > 0 && mop.every((c) => c.bearer === token) && (await page.textContent('main')).includes('Signed in, as the world’s owner.') && !(await page.textContent('main')).includes('Read with your sign-in'), mop.map((c) => `${c.path} ${c.bearer ? 'token' : 'keyless'}`).join(', '));
    await page.goBack();
    await page.waitForSelector(MINE_CARDS);
    const joinCard = page.locator(`.mine .world-card[data-world="${JOIN}"] a.wc-link`);
    if (await joinCard.count()) await joinCard.click();
    else await page.click(`.mine .world-row[data-world="${JOIN}"] .map-card.all`); // a control build's row
    await page.waitForSelector('.map-row');
    check(`${L}: a joined world reads as a member, from the list's role`, (await page.textContent('main')).includes('Read with your sign-in, as a member (contributor).') && !keel.calls.some((c) => c.path.includes('/me')));
    // A world with neither maps nor layouts: each part says so, and the 3D press is still offered.
    await page.evaluate((u) => {
      history.pushState(null, '', u);
      dispatchEvent(new PopStateEvent('popstate'));
    }, `/?world=${BETA}`);
    await page.waitForSelector('.status-page, .maps-part', { timeout: 15_000 });
    await page.waitForFunction(() => document.querySelector('.maps-part .empty, main .note'), null, { timeout: 15_000 }).catch(() => {});
    const bare = await page.evaluate(() => ({ maps: document.querySelector('.maps-part .empty')?.textContent ?? null, layouts: document.querySelector('.layouts-part .empty')?.textContent ?? null, press: !!document.querySelector('.layouts-part button.links3d-press') }));
    check(`${L}: a world of its own with no maps says so in both parts (its Maps what to do, as a writer sees every map) and still offers the press`, bare.maps === 'No maps in this world yet. Make one with New map.' && bare.layouts === 'No layouts in this world yet. Save one in Atlas, or press Draw one now to see one here.' && bare.press, JSON.stringify(bare));
    // An element no Pin places keeps its line, with the world's maps under it, one press into any.
    await page.evaluate((u) => {
      history.pushState(null, '', u);
      dispatchEvent(new PopStateEvent('popstate'));
    }, `/?world=${SALT}&type=location&element=${NOPIN}`);
    await page.waitForSelector('.element-maps .map-row');
    const el = await page.evaluate(() => ({ text: document.querySelector('main').innerText, rows: [...document.querySelectorAll('.element-maps .row-name')].map((e) => e.textContent) }));
    check(`${vp} an element on no map keeps its line and lists the world's maps`, el.text.includes('The Drowned Bell') && el.text.includes('No pin places this element on any map this reader can see.') && el.rows.join('|') === 'Harbour plan|Old town', JSON.stringify(el));
    // The same pace: this row stands where the last page's press was.
    await page.waitForTimeout(550);
    await page.click('.element-maps .map-row:has(.row-name:text-is("Old town"))');
    await page.waitForFunction(() => window.__mapper.scene?.complete, null, { timeout: 15_000 });
    check(`${vp} one press opens any of them`, (await page.textContent('.map-name')) === 'Old town' && (await page.evaluate(() => location.search)) === `?world=${SALT}&map=${S2}`);
    // A Pin's element_type is never a request path: "account" on the token reads no account route,
    // neither on the map nor the long way (an element address with no type).
    await page.evaluate((u) => {
      history.pushState(null, '', u);
      dispatchEvent(new PopStateEvent('popstate'));
    }, `/?world=${SALT}&element=${ODD}`);
    await page.waitForSelector('.status-page .error, .status-page .failure, .element-head, .element-maps', { timeout: 15_000 }).catch(() => {});
    await page.waitForTimeout(300);
    const acct = keel.calls.filter((c) => c.path.startsWith('/api/v2/account') && c.path !== '/api/v2/account/worlds' && c.m !== 'DELETE');
    check(`${L}: a Pin's element_type "account" never becomes a request on the token`, acct.length === 0 && (await page.textContent('.status-page')).includes('This address has no type, and no pin this reader can see places this element'), acct.map((c) => c.path + c.q).join(', ') || (await page.textContent('.status-page')));
    check(`${L}: no world off the account's list was read with the token`, keel.offList.length === 0, keel.offList.join(', '));
    await page.evaluate(() => {
      history.pushState(null, '', '/');
      dispatchEvent(new PopStateEvent('popstate'));
    });
    await page.waitForSelector(MINE_CARDS);
    if (phone) {
      const w = await page.evaluate(() => ({ page: document.scrollingElement.scrollWidth, vw: innerWidth }));
      check(`${L}: the page never scrolls sideways on a phone`, w.page <= w.vw, JSON.stringify(w));
    }

    // The world laid out in 3D as the account: its picture is kept in the page's memory only, never
    // on the device, so nothing of it outlives the page (a close, a reload) or reaches another tab.
    const ownKey = `${SALT}|owner|account:wren`;
    const pubKey = `${M}|public|public`;
    const to = (u) => page.evaluate((x) => {
      history.pushState(null, '', x);
      dispatchEvent(new PopStateEvent('popstate'));
    }, u);
    await to(`/?world=${SALT}&layout=by-links-3d`);
    await page.waitForFunction(() => !!window.__mapper.links3d && window.__mapper.scene?.complete, null, { timeout: 30_000 });
    await page.waitForTimeout(300);
    const first = await page.evaluate(() => window.__mapper.links3d.from);
    await plantHold(page, pubKey);
    const held = await holdKeys(page);
    check(`${L}: the world laid out in 3D as the account writes nothing of it to the device`, JSON.stringify(held) === JSON.stringify([pubKey]), JSON.stringify(held));
    // Said under the List, with how the picture was made.
    await page.click('.bar button[aria-controls="panel"]');
    const said3d = (await page.locator('.maplist .about').count()) ? await page.locator('.maplist .about').innerText() : '';
    await page.click('.bar button[aria-controls="panel"]');
    check(`${L}: and says under the List that this page keeps the layout, not this device`, said3d.includes('This page keeps the layout while it is open') && !said3d.includes('This device keeps'), said3d.slice(0, 300));
    // Away and back in the same page: the account's picture is kept still.
    await to(`/?world=${SALT}`);
    await page.waitForSelector('.links3d-offer button.links3d-press', { timeout: 15_000 });
    await to(`/?world=${SALT}&layout=by-links-3d`);
    await page.waitForFunction(() => window.__mapper.links3d?.from === 'kept' && window.__mapper.scene?.complete, null, { timeout: 30_000 }).catch(() => {});
    const again = await page.evaluate(() => window.__mapper.links3d?.from);
    check(`${L}: a second press in the same page keeps the account's picture still`, first === 'nothing' && again === 'kept', `${first} then ${again}`);
    await to('/');
    await page.waitForSelector(MINE_CARDS);

    // Sign out: the token removed by its id with itself as the bearer, the answer the read-back.
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.waitForSelector('.said:has-text("Signed out")', { timeout: 15_000 });
    await page.waitForTimeout(300);
    const afterOut = await holdKeys(page);
    check(`${L}: Sign out drops every kept 3D picture but the public's`, JSON.stringify(afterOut) === JSON.stringify([pubKey]), JSON.stringify(afterOut));
    const del = keel.calls.filter((c) => c.m === 'DELETE');
    check(`${L}: Sign out deletes the token by its id, the token the bearer, one call`, del.length === 1 && del[0].path === '/api/v2/account/tokens/tok-1' && del[0].bearer === token && !keel.calls.some((c) => c.path === '/api/v2/account/tokens/' && c.m === 'GET'));
    check(`${L}: and says it is removed, with the shared-computer line`, (await page.textContent('.said')).startsWith(SIGNED_OUT) && (await page.textContent('.said')).includes('sign out of onlyworlds.com too'));
    check(`${L}: the home is a stranger's again`, (await page.locator('.mine').count()) === 0 && (await demoNames(page)).length === 2 && (await page.getByRole('button', { name: 'Sign in with OnlyWorlds' }).count()) === 1);
    // A reload keeps the public's picture and never wrote the account's.
    await page.reload();
    await page.waitForSelector(HOME_CARDS);
    await page.waitForTimeout(300);
    const afterLoad = await holdKeys(page);
    check(`${L}: after a reload the device holds the public's picture and nothing of the account's`, JSON.stringify(afterLoad) === JSON.stringify([pubKey]) && !afterLoad.includes(ownKey), JSON.stringify(afterLoad));
    check(`${L}: no page error`, errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close().catch(() => {});
  });

  // C. Back after a sign-in through the consent page, a consented sign-in (no new history entry),
  // a reload, a page from the back/forward cache, and a token that lands while the page leaves.
  await section('C', async () => {
    const { ctx, page, keel, errors } = await session();
    const L = `${vp} leaving`;
    await page.goto(`${PROD}/`);
    await signIn(page);
    await page.waitForSelector(MINE_CARDS);
    const t1 = tokenOf(keel, 0);
    await mark(page);
    await page.goBack();
    await page.waitForFunction(() => !window.__old && (location.hostname === 'www.onlyworlds.com' || (!!window.__mapper && !document.body.innerText.includes('Signing in…'))), null, { timeout: 15_000 });
    if (page.url().startsWith('https://www.onlyworlds.com/')) {
      check(`${L}: Back met keel's page, nothing traded`, keel.minted === 1);
    } else {
      const said = (await page.textContent('.said').catch(() => '')) ?? '';
      check(`${L}: Back into a used sign-in says so plainly, never "another tab"`, said.startsWith(ALREADY) && !said.includes('another tab') && keel.minted === 1, said);
      check(`${L}: and offers Sign in again, signed out`, (await page.getByRole('button', { name: 'Sign in with OnlyWorlds' }).count()) === 1 && !(await signedIn(page)));
    }
    await leftRevoke(L, page, keel, t1, 'Back');

    // A sign-in with consent kept: keel answers at once, and the round trip adds no history entry.
    await page.goto(`${PROD}/`);
    await step('the home after a fresh load', page.waitForSelector(HOME_CARDS));
    const h0 = await page.evaluate(() => history.length);
    await signIn(page);
    await page.waitForSelector(MINE_CARDS);
    const h1 = await page.evaluate(() => history.length);
    check(`${L}: a consented sign-in leaves for keel by replace: no new history entry`, keel.consentShown === 1 && h1 === h0 && (await signedIn(page)), `${h0} -> ${h1}, consent shown ${keel.consentShown}`);

    // A reload asks again, and the token is revoked as the page goes.
    const t2 = tokenOf(keel, keel.minted - 1);
    await page.reload({ waitUntil: 'commit' });
    await step('the home after a reload', page.waitForSelector(HOME_CARDS));
    check(`${L}: a reload is signed out`, !(await signedIn(page)) && (await page.locator('.mine').count()) === 0 && (await page.getByRole('button', { name: 'Sign in with OnlyWorlds' }).count()) === 1);
    await leftRevoke(L, page, keel, t2, 'a reload');

    // Leaving for another site and coming Back.
    await signIn(page);
    await page.waitForSelector(MINE_CARDS);
    const t3 = tokenOf(keel, keel.minted - 1);
    await page.goto(`${OTHER}/`);
    await page.goBack();
    await step('the home after Back from another site', page.waitForSelector(HOME_CARDS, { timeout: 15_000 }));
    check(`${L}: Back from another site is signed out`, !(await signedIn(page)));
    await leftRevoke(L, page, keel, t3, 'leaving for another site');

    // The back/forward cache's own branch (Playwright's pages never take it): played by a synthetic
    // pagehide and pageshow with persisted, a claim about the handler, not about an engine's cache.
    await signIn(page);
    await page.waitForSelector(MINE_CARDS);
    const t4 = tokenOf(keel, keel.minted - 1);
    await page.evaluate(() => {
      dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    await page.waitForSelector(`.said:has-text("${LEFT}")`, { timeout: 15_000 });
    check(`${L}: a page back from the cache signs out and says why`, !(await signedIn(page)) && (await page.locator('.mine').count()) === 0);
    check(`${L}: the token it held is revoked`, await waitFor(() => keel.tokens.get(t4)?.revoked === true));

    // A token whose exchange ends after the page began to leave is revoked on arrival.
    await page.evaluate(() => localStorage.removeItem('__walk_fetch'));
    keel.holdToken = true;
    const asked = keel.tokenAsked;
    await mark(page);
    await page.getByRole('button', { name: 'Sign in with OnlyWorlds' }).click();
    await waitFor(() => keel.tokenAsked > asked, 10_000);
    await page.waitForFunction(() => !window.__old && document.body.innerText.includes('Signing in…'), null, { timeout: 10_000 });
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })));
    keel.releaseToken();
    const t5 = await (async () => {
      await waitFor(() => keel.minted >= 5, 5000);
      return tokenOf(keel, keel.minted - 1);
    })();
    check(`${L}: a token that lands while the page leaves is revoked on arrival`, await waitFor(() => keel.tokens.get(t5)?.revoked === true), `minted ${keel.minted}`);
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: false })));
    await page.waitForSelector(`.said:has-text("${LEFT}")`, { timeout: 15_000 });
    check(`${L}: and the page is signed out, saying why`, !(await signedIn(page)));
    check(`${L}: no page error`, errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close().catch(() => {});
  });

  // D. The sign-in ends mid-session (revoked in Account settings): one line, never a failure per row;
  // the home redraws as a stranger's in place; a map page on the token goes to the home.
  await section('D', async () => {
    const { ctx, page, keel, errors, shot } = await session(MANY);
    const L = `${vp} a member of many worlds`;
    await page.goto(`${PROD}/`);
    await signIn(page);
    await page.waitForSelector(MINE_CARDS);
    const mapReads = () => keel.calls.filter((c) => c.path === '/api/v2/map/').length;
    const split = await page.evaluate(() => ['own', 'shared'].map((k) => `${document.querySelector(`.mine .home-section.${k} > h2`)?.textContent}:${document.querySelectorAll(`.mine .home-section.${k} .world-card`).length}`).join('|'));
    check(`${L}: the 40 worlds stand in two sections, yours then shared with you`, split === 'Your worlds:26|Shared with you:14', split);
    // Every card is on the page at once, so every card is read now: one read at a time, no scroll.
    await waitFor(() => mapReads() === 40, 15_000);
    check(`${L}: every card's maps are read in turn with no scroll, one read at a time`, mapReads() === 40 && keel.most <= 1 && (await page.evaluate(() => scrollY)) === 0, `${mapReads()} reads, ${keel.most} at once`);
    await page.waitForFunction(() => document.querySelectorAll('.mine .wc-maps:not(.progress)').length === 40, null, { timeout: 10_000 }).catch(() => {});
    check(`${L}: and each card says its count`, (await page.locator('.mine .wc-maps:text-is("1 map · 0 layouts")').count()) === 40);
    const find = page.locator('#find-world');
    const shownCards = () => page.evaluate(() => [...document.querySelectorAll('.home .world-card')].filter((c) => !c.hidden && c.closest('.home-section') && !c.closest('.home-section').hidden).map((c) => c.querySelector('.wc-name')?.textContent));
    let found = [];
    let none = '';
    let cleared = 0;
    if (await find.count()) {
      await find.fill('world 0');
      found = await shownCards();
      await find.fill('zzz');
      none = (await page.locator('.find .no-match').textContent().catch(() => '')) ?? '';
      await page.locator('.find .clear-find').click().catch(() => {});
      cleared = (await shownCards()).length;
    }
    check(`${L}: past twelve worlds, Find a world keeps the cards whose name holds its words, sections and order kept`, found.join('|') === 'World 02|World 03|World 05|World 06|World 08|World 09|World 01|World 04|World 07', JSON.stringify(found));
    check(`${L}: a find with no match says so, with Clear, which brings every card back`, none === 'No world matches “zzz”.' && cleared === 42, `${none} / ${cleared} after Clear`);
    // A world opened from a find, then Back: the find is still there, as the sort is.
    let kept = { value: null, shown: [] };
    if (await find.count()) {
      await find.fill('world 0');
      await page.locator('.mine .world-card:not([hidden]) a.wc-link').first().click();
      await page.waitForSelector('.map-row', { timeout: 15_000 }).catch(() => {});
      await page.goBack();
      await page.waitForSelector(MINE_CARDS);
      await page.waitForTimeout(300);
      kept = { value: await find.inputValue().catch(() => null), shown: await shownCards() };
    }
    check(`${L}: a world opened from a find, then Back, keeps the find`, kept.value === 'world 0' && kept.shown.length === 9, JSON.stringify(kept));
    if (await find.count()) await find.fill('');
    await shot('many-worlds');
    // The token ends: the next read on it answers 401.
    await page.evaluate(() => window.scrollTo(0, 0));
    keel.tokens.get(tokenOf(keel)).revoked = true;
    const n0 = keel.calls.length;
    await page.fill('#world-id', MANY[3].id);
    await page.click('.open-form button[type=submit]');
    await page.waitForSelector(`.said:has-text("${ENDED}")`, { timeout: 15_000 });
    const after = keel.calls.slice(n0).filter((c) => c.bearer);
    check(`${L}: a 401 on the token ends the sign-in with one line`, (await page.locator(`.said:has-text("${ENDED}")`).count()) === 1 && (await page.locator('.failure, .world-status.failure').count()) === 0, await page.textContent('main'));
    check(`${L}: the map page on the token goes to the home, a stranger's`, (await page.evaluate(() => location.search)) === '' && !(await signedIn(page)) && (await page.locator('.mine').count()) === 0 && (await page.getByRole('button', { name: 'Sign in with OnlyWorlds' }).count()) === 1);
    check(`${L}: nothing more is read on the token after its 401`, after.length === 1, after.map((c) => c.path).join(', '));
    check(`${L}: no page error`, errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close().catch(() => {});
  });

  // E. A 401 while the home reads its rows; Sign out with reads in flight.
  await section('E', async () => {
    const { ctx, page, keel, errors } = await session(MANY);
    const L = `${vp} the home's reads`;
    await page.goto(`${PROD}/`);
    keel.delayMs = 300;
    await signIn(page);
    await page.waitForSelector(MINE_CARDS);
    await waitFor(() => keel.calls.some((c) => c.path === '/api/v2/map/'), 5000);
    keel.tokens.get(tokenOf(keel)).revoked = true;
    await page.waitForSelector(`.said:has-text("${ENDED}")`, { timeout: 15_000 });
    check(`${L}: a 401 mid-home ends the sign-in once, in place, never a failure per row`, (await page.locator(`.said:has-text("${ENDED}")`).count()) === 1 && (await page.locator('.world-status.failure, .failure').count()) === 0 && (await page.locator('.mine').count()) === 0 && (await demoNames(page)).length === 2 && (await page.evaluate(() => location.pathname + location.search)) === '/');
    const n401 = keel.calls.filter((c) => c.bearer).length;
    await page.waitForTimeout(800);
    check(`${L}: and no read on the token follows`, keel.calls.filter((c) => c.bearer).length === n401);

    // Sign out while rows are being read: the reads stop first, the revoke is sent, nothing paints after.
    await signIn(page);
    await page.waitForSelector(MINE_CARDS);
    await waitFor(() => keel.open > 0, 5000);
    const t = tokenOf(keel, keel.minted - 1);
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.waitForSelector('.said:has-text("Signed out")', { timeout: 15_000 });
    const del = keel.calls.findIndex((c) => c.m === 'DELETE' && c.bearer === t);
    const later = keel.calls.slice(del + 1).filter((c) => c.bearer === t && c.m === 'GET');
    await page.waitForTimeout(800);
    check(`${L}: Sign out with reads in flight stops them, revokes, and nothing paints after`, del >= 0 && later.length === 0 && (await page.locator('.mine').count()) === 0 && (await page.textContent('.said')).startsWith(SIGNED_OUT), `${later.length} reads after the revoke`);
    keel.delayMs = 0;
    check(`${L}: no page error`, errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close().catch(() => {});
  });

  // G. Most maps on the signed-in home while its cards still count: the choice says how many have
  // landed, the order waits and changes once when the last count lands (a failed read last), the
  // address keeps sort=maps, and Back from a world keeps the order.
  await section('G', async () => {
    const { ctx, page, keel, errors } = await session();
    const L = `${vp} most maps`;
    await page.goto(`${PROD}/`);
    // Each read answers late, so the press lands while the first section's cards still count.
    keel.delayMs = 1200;
    await signIn(page);
    await page.waitForSelector(MINE_CARDS, { timeout: 15_000 });
    const own = () => page.evaluate(() => [...document.querySelectorAll('.mine .own .wc-name')].map((e) => e.textContent).join('|'));
    const shared = () => page.evaluate(() => [...document.querySelectorAll('.mine .shared .wc-name')].map((e) => e.textContent).join('|'));
    // Every order each grid shows, as the page draws it.
    await page.evaluate(() => {
      window.__orders = { own: [], shared: [] };
      for (const k of ['own', 'shared']) {
        const g = document.querySelector(`.mine .${k} .wgrid`);
        if (!g) continue;
        const note = () => window.__orders[k].push([...g.querySelectorAll('.wc-name')].map((e) => e.textContent).join('|'));
        note();
        new MutationObserver(note).observe(g, { childList: true });
      }
    });
    const mapReads = () => keel.calls.filter((c) => c.path === '/api/v2/map/').length;
    const most = page.locator('.sort button.sort-maps');
    const before = mapReads();
    if (await most.count()) await most.click();
    // The label and the order read in one look, so no count lands between them.
    const { label, orderWhile } = await page.evaluate(() => ({ label: document.querySelector('.sort button.sort-maps')?.textContent ?? '', orderWhile: [...document.querySelectorAll('.mine .own .wc-name')].map((e) => e.textContent).join('|') }));
    check(`${L}: pressed while cards still count, the choice says how many have landed`, before < 5 && /^Most maps · counting [0-4] of 5$/.test(label), `${label} (${before} read)`);
    check(`${L}: and the order waits, A to Z, until the last count lands`, orderWhile === 'beta|Moppetopia|Saltmere Coast', orderWhile);
    const lines = await page.evaluate(() => [...document.querySelectorAll('.mine .wc-maps:not([hidden])')].map((e) => e.textContent));
    check(`${L}: a card in the queue says "Waiting to count" until its read starts; one card counts at a time`, lines.filter((t) => t === 'Waiting to count').length >= 1 && lines.filter((t) => t === 'Counting maps…').length <= 1, lines.join(' | '));
    // A keyboard on a card while its section reorders: the focus stays on that card.
    const betaLink = page.locator('.mine .own .world-card:has(.wc-name:text-is("beta")) a.wc-link');
    if (await betaLink.count()) await betaLink.focus();
    const short = phone ? { width: 390, height: 400 } : null;
    if (short) {
      await page.setViewportSize(short);
      await betaLink.evaluate((el) => el.scrollIntoView({ block: 'end' })).catch(() => {});
    }
    await waitFor(() => mapReads() === 5, 15_000);
    await page.waitForFunction(() => document.querySelectorAll('.mine .wc-maps.progress:not([hidden])').length === 0, null, { timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(300);
    const orders = await page.evaluate(() => window.__orders);
    const changes = (list) => list.filter((o, i) => i > 0 && o !== list[i - 1]).length;
    check(`${L}: then the world with the most maps comes first (maps, then layouts), a failed read last`, (await own()) === 'Moppetopia|Saltmere Coast|beta' && (await shared()) === 'Alpha Shared|Old Guild' && (await most.textContent().catch(() => '')) === 'Most maps', `${await own()} / ${await shared()}`);
    check(`${L}: the order changed once, never card by card`, changes(orders.own) === 1 && changes(orders.shared) === 0, JSON.stringify(orders));
    const focused = await page.evaluate(() => ({ tag: document.activeElement?.tagName ?? null, card: document.activeElement?.closest('.world-card')?.querySelector('.wc-name')?.textContent ?? null }));
    check(`${L}: a card focused while its section reorders keeps the focus`, focused.tag === 'A' && focused.card === 'beta', JSON.stringify(focused));
    const seen = await page.evaluate(() => { const r = document.activeElement?.getBoundingClientRect(); return r ? { top: Math.round(r.top), bottom: Math.round(r.bottom), h: innerHeight } : null; });
    check(`${L}: and the moved card comes into view`, !!seen && seen.top >= 0 && seen.bottom <= seen.h, JSON.stringify(seen));
    if (short) await page.setViewportSize(opts.viewport);
    check(`${L}: the address keeps sort=maps`, (await page.evaluate(() => location.search)) === '?sort=maps', await page.evaluate(() => location.search));
    keel.delayMs = 0;
    const salt = page.locator(`.mine .world-card[data-world="${SALT}"] a.wc-link`);
    if (await salt.count()) {
      await salt.click();
      await page.waitForSelector('.map-row', { timeout: 15_000 });
      await page.goBack();
      await page.waitForSelector(MINE_CARDS);
      await page.waitForTimeout(300);
      check(`${L}: Back from a world keeps the order, at once (the counts kept for the tab)`, (await page.evaluate(() => location.search)) === '?sort=maps' && (await own()) === 'Moppetopia|Saltmere Coast|beta' && (await shared()) === 'Alpha Shared|Old Guild', `${await page.evaluate(() => location.search)}: ${await own()} / ${await shared()}`);
    } else check(`${L}: Back from a world keeps the order, at once (the counts kept for the tab)`, false, 'no card');
    check(`${L}: no page error`, errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close().catch(() => {});
  });

  // H. Counting that meets trouble: A to Z by number (Map 9 before Map 10); a server's failure on one
  // card (a quiet status, Try again, the focus kept on the card when it is replaced); a network failure
  // that stops its section, said once at the section's head, the rest "Not counted", the other section
  // going on; the head's one Try again resumes them.
  await section('H', async () => {
    const { ctx, page, keel, errors } = await session(HARD);
    const L = `${vp} counting trouble`;
    keel.failOnce.set(hw(1), 'server');
    keel.failOnce.set(hw(2), 'network');
    await page.goto(`${PROD}/`);
    await signIn(page);
    await page.waitForSelector(MINE_CARDS);
    const ownNames = () => page.evaluate(() => [...document.querySelectorAll('.mine .own .wc-name')].map((e) => e.textContent).join('|'));
    check(`${L}: A to Z reads numbers as numbers: Map 9 before Map 10`, (await ownNames()) === 'Atlas|Brook|Cove|Map 9|Map 10', await ownNames());
    const mapReads = (id) => keel.calls.filter((c) => c.path === '/api/v2/map/' && (!id || c.world === id)).length;
    await waitFor(() => mapReads(hw(6)) === 1, 15_000);
    await page.waitForTimeout(300);
    const look = () => page.evaluate(() => ({
      head: document.querySelector('.mine .own .section-status:not([hidden])')?.textContent ?? null,
      heads: document.querySelectorAll('.mine .section-status:not([hidden])').length,
      retries: document.querySelectorAll('.mine .own .retry').length,
      cards: Object.fromEntries([...document.querySelectorAll('.mine .world-card')].map((c) => [c.querySelector('.wc-name')?.textContent, c.querySelector('.wc-maps:not([hidden])')?.textContent ?? c.querySelector('.wc-fail:not([hidden])')?.textContent ?? null])),
      atlasRole: document.querySelector('.mine .world-card .wc-fail:not([hidden])')?.getAttribute('role') ?? null,
    }));
    const v = await look();
    const readsAfter = [hw(3), hw(4), hw(5)].map((id) => mapReads(id));
    check(`${L}: a server's failure says so on its card, a quiet status with Try again`, (v.cards.Atlas ?? '').startsWith('OnlyWorlds could not answer the maps read (500).') && v.atlasRole === 'status', JSON.stringify(v));
    check(`${L}: a network failure stops its section: said once at its head with one Try again, the rest "Not counted", nothing more read there`,
      (v.head ?? '').startsWith('The maps read did not reach OnlyWorlds.') && v.heads === 1 && ['Brook', 'Cove', 'Map 9', 'Map 10'].every((n) => v.cards[n] === 'Not counted') && readsAfter.every((n) => n === 0), `${JSON.stringify(v)} reads ${readsAfter}`);
    check(`${L}: the other section goes on counting`, v.cards.Shore === '1 map · 0 layouts', JSON.stringify(v.cards));
    // Try again on the card, by keyboard: the press is replaced, and the focus stays on that card.
    const atlasRetry = page.locator('.mine .world-card:has(.wc-name:text-is("Atlas")) .retry');
    if (await atlasRetry.count()) {
      await atlasRetry.focus();
      await page.keyboard.press('Enter');
    }
    await waitFor(() => mapReads(hw(1)) === 2, 10_000);
    await page.waitForTimeout(300);
    const atlas = await page.evaluate(() => ({ line: document.querySelector('.mine .world-card .wc-maps:not([hidden])')?.textContent ?? null, tag: document.activeElement?.tagName ?? null, card: document.activeElement?.closest('.world-card')?.querySelector('.wc-name')?.textContent ?? null }));
    check(`${L}: the card's Try again counts it, and the focus stays on the card`, atlas.line === '1 map · 0 layouts' && atlas.tag === 'A' && atlas.card === 'Atlas', JSON.stringify(atlas));
    // The section's one Try again resumes the rest. Cove's read then never answers: its time limit (30 s)
    // fails Cove's card alone, with its own Try again, and the section goes on to Map 9 and Map 10.
    keel.failOnce.set(hw(3), 'hang');
    const headRetry = page.locator('.mine .own .section-status .retry');
    if (await headRetry.count()) await headRetry.click();
    await waitFor(() => [hw(2), hw(3), hw(4), hw(5)].every((id) => mapReads(id) >= 1), 45_000);
    await page.waitForTimeout(500);
    const after = await look();
    check(`${L}: the section's Try again resumes the rest, and each is counted`, after.heads === 0 && ['Atlas', 'Brook', 'Map 9', 'Map 10', 'Shore'].every((n) => after.cards[n] === '1 map · 0 layouts') && keel.most <= 1, JSON.stringify(after));
    const coveRetry = page.locator('.mine .world-card:has(.wc-name:text-is("Cove")) .retry');
    check(`${L}: a time limit fails only that world's card, with its own Try again, never the section`, (after.cards.Cove ?? '').startsWith('The maps read did not finish in 30 s.') && (await coveRetry.count()) === 1 && after.heads === 0, JSON.stringify(after));
    if (await coveRetry.count()) await coveRetry.click();
    await waitFor(() => mapReads(hw(3)) === 2, 10_000);
    await page.waitForTimeout(300);
    check(`${L}: and its Try again counts it`, (await look()).cards.Cove === '1 map · 0 layouts', JSON.stringify((await look()).cards));
    check(`${L}: no page error`, errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close().catch(() => {});
  });

  // F. The edges: Cancel, a world not public offers Sign in back to it, the stale record swept, no storage.
  await section('F', async () => {
    const { ctx, page, keel, errors, shot } = await session();
    const L = `${vp} edges`;
    await page.goto(`${PROD}/`);
    await signIn(page, { consent: 'cancel' });
    await page.waitForSelector('.said', { timeout: 15_000 });
    check(`${L}: Cancel says nothing changed, trades nothing, leaves nothing stored`, (await page.textContent('.said')) === 'Sign-in cancelled: nothing changed.' && !keel.calls.some((c) => c.path === '/api/v2/auth/token') && Object.keys((await exposed(page)).local).filter((k) => !k.startsWith('__walk')).length === 0);

    await page.goto(`${PROD}/?world=${SALT}&map=${S1}`);
    await page.waitForSelector('.key-form');
    check(`${L}: a world that is not public offers Sign in back to it`, (await page.textContent('main')).includes('If this world is yours or you joined it, sign in to open it as yourself.') && (await page.getByRole('button', { name: 'Sign in with OnlyWorlds' }).count()) === 1);
    await shot('not-public');
    await signIn(page);
    await page.waitForFunction(() => window.__mapper.scene?.complete, null, { timeout: 15_000 });
    check(`${L}: the sign-in returns to that world's map, read on the token`, (await page.evaluate(() => location.pathname + location.search)) === `/?world=${SALT}&map=${S1}` && (await page.textContent('.map-name')) === 'Harbour plan');
    // The owner's plan is a board, and the sign-in makes its key at the first change, never sooner.
    check(`${L}: the owner's plan opens as a board, and no key is made before a change`, (await page.evaluate(() => window.__mapper.board?.on === true)) && keel.mints.length === 0, `${JSON.stringify(await page.evaluate(() => window.__mapper.board))} mints ${keel.mints.length}`);

    await page.goto(`${PROD}/`);
    await page.evaluate(() => localStorage.setItem('ow_signin:mapper', '{"state":"s","verifier":"v","redirectUri":"x"}'));
    await page.reload({ waitUntil: 'commit' });
    await page.waitForSelector(HOME_CARDS);
    check(`${L}: a record with no stamp is swept at load`, (await page.evaluate(() => localStorage.getItem('ow_signin:mapper'))) === null);
    await page.evaluate(() => {
      localStorage.setItem('ow_signin:mapper', '{"state":"s","verifier":"v","redirectUri":"x"}');
      localStorage.setItem('mapper.signin.at', String(Date.now() - 2 * 3600e3));
    });
    await page.reload({ waitUntil: 'commit' });
    await page.waitForSelector(HOME_CARDS);
    check(`${L}: a record older than an hour is swept at load`, (await page.evaluate(() => localStorage.getItem('ow_signin:mapper') ?? localStorage.getItem('mapper.signin.at'))) === null);
    check(`${L}: no page error`, errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close().catch(() => {});

    // Sent here to bring a picture (onlyworlds.com's page for a new world does it): signing in comes back to where one is dropped.
    const np = await session();
    await np.page.goto(`${PROD}/?world=${SALT}&new=picture`);
    await np.page.waitForSelector('.key-form');
    await signIn(np.page);
    // On a phone that page says a map from a picture is made at a computer.
    const dropped = vp === 'phone' ? '.intro .made-at-computer' : '.drop-page.with-list';
    await np.page.waitForSelector(dropped, { timeout: 15_000 }).catch(() => {});
    check(`${L}: somebody sent to bring a picture comes back to where one is dropped, in that world`, (await np.page.locator(dropped).count()) === 1 && (await np.page.evaluate(() => location.pathname + location.search)) === `/?world=${SALT}&new=picture`, np.page.url());
    check(`${L}: and no page error there`, np.errors.length === 0, np.errors.slice(0, 2).join(' | '));
    await np.ctx.close().catch(() => {});

    const ns = await session(WORLDS, { noStorage: true });
    await ns.page.goto(`${PROD}/`);
    await ns.page.waitForSelector(HOME_CARDS);
    await ns.page.getByRole('button', { name: 'Sign in with OnlyWorlds' }).click();
    await ns.page.waitForSelector(`.said:has-text("${NO_STORAGE}")`, { timeout: 10_000 });
    check(`${L}: a browser with no storage is told so, and nothing leaves for keel`, ns.keel.authorized === 0 && ns.page.url() === `${PROD}/`);
    await ns.ctx.close().catch(() => {});
  });
}

// Run alone: both viewports in one engine.
if (process.argv[1]?.endsWith('signin.mjs')) {
  const { chromium, firefox } = await import('@playwright/test');
  const which = process.argv[2] === 'firefox' ? 'firefox' : 'chromium';
  const FX = '.scratch/fixtures/api.json';
  if (!existsSync(FX)) {
    console.error('No fixtures: run `node walk/record.mjs` after a build first.');
    process.exit(2);
  }
  const fx = JSON.parse(readFileSync(FX, 'utf8'));
  const browser = await (which === 'firefox' ? firefox : chromium).launch();
  const watchdog = setTimeout(() => {
    console.error('signin: watchdog, 600 s');
    process.exit(2);
  }, 600_000);
  let checks = 0;
  const fails = [];
  const check = (label, ok, detail = '') => {
    checks++;
    if (process.env.SHOW) console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${which} ${label}${detail ? `: ${detail}` : ''}`);
    if (!ok) fails.push(`${which} ${label}${detail ? `: ${detail}` : ''}`);
  };
  const only = process.env.SECTIONS ? process.env.SECTIONS.split(',') : null;
  for (const [vp, opts] of [
    ['desk', { viewport: { width: 1440, height: 900 } }],
    ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 3, ...(which === 'chromium' ? { isMobile: true } : {}) }],
  ]) {
    await signinWalk({ browser, which, vp, opts, check, dist: process.env.MAPPER_DIST ?? 'dist', fx, only });
  }
  clearTimeout(watchdog);
  await browser.close();
  console.log(`signin ${which}: ${checks - fails.length} of ${checks} checks passed`);
  for (const f of fails) console.log(`  FAIL ${f}`);
  process.exit(fails.length ? 1 : 0);
}
