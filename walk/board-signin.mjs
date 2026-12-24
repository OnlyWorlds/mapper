// The board for a sign-in, played: Sign in with OnlyWorlds through keel's `mapper` entry, then the
// board on a key the sign-in makes at its first change, against walk/keel.mjs (keel's write rules and
// its account routes: the worlds list with each row's role, a world read on the token, the mint, its
// lookup by Idempotency-Key, the key's revoke by id, the token's revoke, `pin_required`). Playwright
// serves https://maps.onlyworlds.com from a build under the host's own rules (walk/host.mjs), so the
// sign-in is offered and comes back; nothing reaches the real server.
//   npm run build && node walk/board-signin.mjs [chromium|firefox]
// A desk in Chromium and Firefox, and the touch phone in Chromium. MAPPER_DIST serves another build
// (a control), SHOW=1 prints every check, PARTS=owner,pin only those parts.
import { chromium, firefox } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { hostFor } from './host.mjs';
import { playedKeel } from './keel.mjs';
import { engineOwn, engineOwnError } from './engine-lines.mjs';

const PROD = 'https://maps.onlyworlds.com';
const CALLBACK = `${PROD}/signin/callback`;
const PIN_ASK = 'Type your OnlyWorlds PIN to save changes in this world.';
const PIN_PERSON_ASK = 'Type your OnlyWorlds PIN to save changes in this world.';
const PIN_REQUIRED = 'Set a PIN on your OnlyWorlds account to save maps in worlds you help build. Once it is set, sign out here and sign in again.';
const KEY_END = 'Your sign-in ended, so the mapper signed you out. Sign in again to go on.';
const ENDED = 'Your sign-in ended on OnlyWorlds, so the mapper is signed out. Sign in again to go on.';
const SIGNED_OUT = 'Signed out, and the sign-in is removed from your OnlyWorlds account.';
const SIGNING_OUT_WAITS = 'Signing out once your last change has finished…';
const DROPPED_OUT = 'A change was not saved: you signed out before it was sent. Sign in again to keep placing.';
const HOW = 'Signed in, the mapper reads your worlds, and can make a key to save maps in a world you own or build.';

const sid = (n) => `0196c0b3-0000-7000-8000-${String(n).padStart(12, '0')}`;
const OWN_W = sid(1); // the owner's, no PIN
const PIN_W = sid(2); // the owner's, with a PIN
const TEAM_W = sid(3); // another's, with members: a co-builder, a contributor, a guest, a co-builder with no account PIN
const PLAN = { [OWN_W]: sid(10), [PIN_W]: sid(11), [TEAM_W]: sid(12) };
const C = (w, n) => `${w.slice(0, 24)}${String(100 + n).padStart(12, '0')}`;
const NAMES = ['Ada', 'Ben', 'Cy', 'Dee'];
const WORLD_PIN = '2468';
/** An owner's write key for Teamhold (another account's world): pasted while signed in as another. */
const TEAM_KEY = 'ow_w_teamowner00000000000000000000000001';
const CO_PIN = '1357';

function makeKeel(more = {}) {
  const world = (id, name, extra) => ({
    id, name, ...extra,
    rows: { map: [{ id: PLAN[id], name: 'Harbour plan', width: 2000, height: 2000 }], character: NAMES.map((n, i) => ({ id: C(id, i), name: n })), ...more[id] },
  });
  return playedKeel({
    worlds: [
      world(OWN_W, 'Saltmere', { owner: 'own' }),
      world(PIN_W, 'Pinfold', { owner: 'own', pin: WORLD_PIN }),
      world(TEAM_W, 'Teamhold', { owner: 'boss', members: { co: { role: 'co_builder', membership: 'mem-co' }, con: { role: 'contributor', membership: 'mem-con' }, gst: { role: 'guest', membership: 'mem-gst' }, np: { role: 'co_builder', membership: 'mem-np' } } }),
    ],
    keys: { [TEAM_KEY]: { world: TEAM_W, scope: 'write', kind: 'owner', role: 'owner', account: 'boss' } },
    accounts: { own: { pin: WORLD_PIN }, co: { pin: CO_PIN }, con: { pin: '1111' }, gst: { pin: '2222' }, np: { pin: null } },
    cors: { 'access-control-allow-origin': PROD, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' },
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function boardSigninWalk({ browser, which, vp, opts, check, dist = 'dist', only = null }) {
  const phone = vp === 'phone';
  if (phone && which !== 'chromium') return;
  const host = hostFor(dist);
  mkdirSync('.scratch/shots', { recursive: true });
  let shotN = 0;

  /** A context with the played keel: `account` is who signs in; `expires` the token's end (ms from the exchange) or null; `tokenId: false` an exchange that names no token id. */
  async function session({ account, expires = 6 * 3600e3, clock = false, tokenId = true, rows = {} } = {}) {
    const keel = makeKeel(rows);
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    if (clock) await page.clock.install({ time: Date.now() });
    const errors = [];
    page.on('pageerror', (e) => engineOwnError(which, e) || errors.push(String(e)));
    page.on('console', (m) => {
      if (m.type() === 'error' && !engineOwn(which, m.text()) && !/^Failed to load resource|CORS request did not succeed|net::ERR_FAILED/.test(m.text())) errors.push(m.text());
    });
    const asked = { client: null, scope: undefined, tokens: [] };
    await ctx.route('https://www.onlyworlds.com/**', async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      if (u.pathname === '/signin/authorize') {
        asked.client = u.searchParams.get('client_id');
        asked.scope = u.searchParams.get('scope');
        const back = `${CALLBACK}?code=c0de-${account}&state=${u.searchParams.get('state')}`;
        // keel answers at once when consent exists: a replace here. The build before leg B asks another id: let it sign in too, so its board checks fail on their own.
        const ok = (asked.client === 'mapper' || asked.client === 'worlds-only-maps') && u.searchParams.get('redirect_uri') === CALLBACK;
        return route.fulfill({ status: ok ? 200 : 400, contentType: 'text/html', headers: { 'cache-control': 'no-store' }, body: ok ? `<script>location.replace(${JSON.stringify(back)})</script>` : '<p>unknown client</p>' });
      }
      if (u.pathname === '/api/v2/auth/token' && req.method() === 'POST') {
        const t = keel.newToken(account);
        asked.tokens.push(t);
        const at = await page.evaluate(() => Date.now()).catch(() => Date.now());
        return route.fulfill({
          status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': PROD },
          body: JSON.stringify({ token: t.token, token_id: tokenId ? t.id : undefined, token_type: 'bearer', expires_at: expires === null ? null : new Date(at + expires).toISOString(), account: { id: `acc-${account}`, username: account } }),
        });
      }
      const a = keel.handle({ method: req.method(), url: req.url(), headers: req.headers(), body: req.postData() });
      if (a.abort) return route.abort('failed').catch(() => {});
      if (a.hang) return;
      const go = () => route.fulfill({ status: a.status, headers: a.headers, body: a.body }).catch(() => {});
      if (a.delayMs) setTimeout(go, a.delayMs);
      else return go();
    });
    await ctx.route(`${PROD}/**`, (r) => {
      const u = new URL(r.request().url());
      const a = host.answer(u.pathname + u.search);
      return r.fulfill({ status: a.status, headers: a.headers, body: a.body });
    });
    const snap = (name) => page.screenshot({ path: `.scratch/shots/board-signin-${which}-${vp}-${String(++shotN).padStart(2, '0')}-${name}.png` }).catch(() => {});
    return { keel, ctx, page, errors, snap, asked };
  }

  const L = (s) => `${vp} signed-in board ${s}`;
  const part = async (name, fn) => {
    if (only && !only.includes(name)) return;
    try {
      await fn();
    } catch (e) {
      check(L(`part ${name} ran to its end`), false, String(e?.message ?? e).split('\n').slice(0, 2).join(' ').slice(0, 400));
    }
  };
  const until = (page, fn, arg, ms = 10_000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 50 }).then(() => true, () => false);
  const text = async (page, sel) => ((await page.locator(sel).count()) ? (await page.locator(sel).first().innerText()).trim() : null);
  const board = (page) => page.evaluate(() => window.__mapper.board);
  const idle = (page, ms = 15_000) => until(page, () => !window.__mapper?.board?.queued || !!window.__mapper?.board?.ask, null, ms);
  /** The PIN answered: the ask gone and every write settled. */
  const settledPin = (page, ms = 15_000) => until(page, () => !window.__mapper?.board?.ask && !window.__mapper?.board?.queued, null, ms);
  const screenOf = (page, x, y) => page.evaluate(([a, b]) => window.__mapper.pointOf(a, b, 0), [x, y]);

  /** Open a world's plan by its address, then Sign in from the page that offers it: the sign-in comes back to it. */
  async function signInTo(page, world) {
    await page.goto(`${PROD}/?world=${world}&map=${PLAN[world]}`);
    await page.getByRole('button', { name: 'Sign in with OnlyWorlds' }).first().click();
    await page.waitForFunction(() => !!window.__mapper?.signedIn && window.__mapper?.scene?.complete === true, null, { timeout: 20_000 });
    await until(page, () => !window.__mapper?.board?.queued, null, 5000);
  }
  async function dragRow(page, name, x, y) {
    let b = null;
    for (let i = 0; i < 5 && !b; i++) {
      const row = page.locator('.board-row', { hasText: name }).first();
      await row.scrollIntoViewIfNeeded().catch(() => {});
      b = await row.boundingBox().catch(() => null);
      if (!b) await sleep(100);
    }
    if (!b) throw new Error(`no row ${name} to drag`);
    const to = await screenOf(page, x, y);
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(b.x + b.width / 2 + ((to.x - b.x - b.width / 2) * i) / 8, b.y + b.height / 2 + ((to.y - b.y - b.height / 2) * i) / 8);
    await page.mouse.up();
  }
  async function dragPin(page, from, to) {
    const a = await screenOf(page, from.x, from.y);
    const z = await screenOf(page, to.x, to.y);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(a.x + ((z.x - a.x) * i) / 8, a.y + ((z.y - a.y) * i) / 8);
    await page.mouse.up();
  }
  /** Place an element: dragged at a desk, chosen and placed by Enter on a phone. */
  async function place(page, name, x, y) {
    if (!phone) return dragRow(page, name, x, y);
    if (!(await board(page))?.listOpen) await page.click('.board-toggle');
    await until(page, () => document.querySelectorAll('.board-row').length > 0);
    await page.locator('.board-row', { hasText: name }).first().tap();
    await page.locator('.board-row[aria-pressed="true"]').press('Enter');
  }
  const pinsOf = (keel, world) => keel.rows(world, 'pin');
  const mintsOf = (keel) => keel.log.filter((e) => e.m === 'POST' && /\/account\/worlds\/[^/]+\/keys\/?$/.test(e.path));
  const pinPosts = (keel) => keel.log.filter((e) => e.m === 'POST' && e.path === '/pin/');
  const meCalls = (keel) => keel.log.filter((e) => e.path.replace(/\/$/, '') === '/me');
  /** Back to the world page, then its crumb to the home: a press each, so the sign-in stays. */
  async function toHome(page) {
    await page.click('button.back');
    await page.waitForSelector('.world-page', { timeout: 10_000 });
    await page.click('.crumb a');
    await page.waitForSelector('.home-head', { timeout: 10_000 });
  }

  await part('owner', async () => {
    const { keel, ctx, page, errors, snap, asked } = await session({ account: 'own' });
    await signInTo(page, OWN_W);
    check(L('the sign-in goes through the mapper entry, asking no scope (the whole account’s)'), asked.client === 'mapper' && asked.scope === null, `${asked.client} ${asked.scope}`);
    const b0 = await board(page);
    check(L('the owner’s plan opens as a board, and no key is made before a change'), b0?.on === true && mintsOf(keel).length === 0, `${JSON.stringify(b0)} mints ${mintsOf(keel).length}`);
    if (!phone) await page.waitForSelector('.board-row', { timeout: 10_000 });
    await place(page, 'Ada', 500, 500);
    await idle(page);
    await place(page, 'Ben', 900, 900);
    await idle(page);
    const ada = pinsOf(keel, OWN_W).find((p) => p.element_id === C(OWN_W, 0));
    const key = keel.minted[0]?.key;
    check(L('two placed: one key made at the first change, every write on it, no PIN sent'), pinsOf(keel, OWN_W).length === 2 && mintsOf(keel).length === 1 && pinPosts(keel).every((e) => e.key === key && e.pin === null), `${pinsOf(keel, OWN_W).length} pins, ${mintsOf(keel).length} mints`);
    const mintBody = JSON.parse(mintsOf(keel)[0]?.body ?? '{}');
    check(L('the mint asks a write key not kept past the token, named by the tool and the browser (never a secret or a person)'), mintBody.scope === 'write' && mintBody.keep === false && /^Maps, signed in on (Chrome|Firefox|Safari)$/.test(mintBody.name ?? '') && keel.minted[0]?.name === mintBody.name, mintsOf(keel)[0]?.body);
    check(L('no write goes on the token'), keel.log.filter((e) => e.m !== 'GET' && e.m !== 'OPTIONS' && e.bearer && !e.path.startsWith('/account/')).length === 0);
    if (!phone && ada) {
      await dragPin(page, { x: ada.x, y: ada.y }, { x: ada.x + 200, y: ada.y - 150 });
      await idle(page);
      const moved = keel.row(OWN_W, 'pin', ada.id);
      check(L('a Pin moved on the key'), Math.abs(moved.x - ada.x - 200) <= 6 && Math.abs(moved.y - ada.y + 150) <= 6, JSON.stringify([moved.x, moved.y]));
      const u = await board(page);
      check(L('Undo names the move, and where it goes back to'), u?.undo === `Undo moving Ada back to ${ada.x}, ${ada.y}`, u?.undo);
      await page.click('.undo');
      await idle(page);
      const back = keel.row(OWN_W, 'pin', ada.id);
      check(L('Undo takes the move back on the same key'), back.x === ada.x && back.y === ada.y && new Set(keel.log.filter((e) => e.key).map((e) => e.key)).size === 1, JSON.stringify([back.x, back.y]));
    }
    await snap('owner');
    check(L('no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });


  // notes1. The world page's head says who is signed in, with Sign out, as the home's does; its Sign
  // out signs out from there.
  await part('worldhead', async () => {
    const { ctx, page, errors } = await session({ account: 'own' });
    await signInTo(page, OWN_W);
    await page.click('button.back');
    await page.waitForSelector('.world-page', { timeout: 10_000 });
    const head = await page.evaluate(() => {
      const a = document.querySelector('.world-page .world-head .account');
      return { who: a?.querySelector('.who')?.textContent ?? null, out: a?.querySelector('button.signout')?.textContent ?? null, crumb: !!document.querySelector('.world-page .world-head .crumb a'), top: a ? Math.round(a.getBoundingClientRect().top) : null };
    });
    if (phone) {
      const tall = await page.evaluate(() => Math.round(document.querySelector('.world-page .world-head button.signout')?.getBoundingClientRect().height ?? 0));
      check(L('on a phone the world page’s Sign out is 44 px tall or more'), tall >= 44, `${tall} px`);
    }
    check(L('the world page’s head says "Signed in as …" with Sign out, as the home does'), /^Signed in as \S+/.test(head.who ?? '') && head.out === 'Sign out' && head.crumb && head.top !== null && head.top < 120, JSON.stringify(head));
    await page.click('.world-page .world-head button.signout');
    const out = await until(page, () => !window.__mapper?.signedIn && !!document.querySelector('.home-head'), null, 15_000);
    check(L('Sign out on the world page signs out and lands on the home'), out && errors.length === 0, errors.join(' | '));
    await ctx.close();
  });


  // Sign out with a change still waiting (held for the PIN) asks first, as Sign in does: Stay keeps the
  // sign-in and the change; Leave signs out.
  if (!phone) await part('signout-asks', async () => {
    const { ctx, page, errors } = await session({ account: 'own' });
    await signInTo(page, PIN_W);
    await page.waitForSelector('.board-row', { timeout: 10_000 });
    await place(page, 'Ada', 500, 500);
    await until(page, (t) => window.__mapper.board?.ask === t, PIN_ASK);
    await page.click('button.back');
    await page.waitForSelector('.world-page .world-head button.signout', { timeout: 10_000 });
    await page.click('.world-page .world-head button.signout');
    const asked = await page.waitForSelector('dialog.leave-dialog[open]', { timeout: 5000 }).then(() => true, () => false);
    check(L('Sign out with a change waiting asks first, as Sign in does'), asked && (await page.evaluate(() => !!window.__mapper?.signedIn)));
    const words = asked ? await page.evaluate(() => ({ said: document.querySelector('#leave-words')?.textContent ?? '', go: document.querySelector('dialog.leave-dialog .leave-go')?.textContent ?? '' })) : null;
    check(L('its dialog says "if you sign out", and its press reads Sign out'), !!words && words.said.includes('not saved if you sign out.') && !words.said.includes('if you leave') && words.go === 'Sign out', JSON.stringify(words));
    if (asked) {
      await page.click('dialog.leave-dialog .leave-stay');
      await sleep(300);
      check(L('Stay keeps the sign-in'), await page.evaluate(() => !!window.__mapper?.signedIn));
      await page.click('.world-page .world-head button.signout');
      await page.waitForSelector('dialog.leave-dialog[open]', { timeout: 5000 });
      await page.click('dialog.leave-dialog .leave-go');
      const out = await until(page, () => !window.__mapper?.signedIn && !!document.querySelector('.home-head'), null, 15_000);
      check(L('Leave signs out'), out && errors.length === 0, errors.join(' | '));
    }
    await ctx.close();
  });


  // A pasted key's board while signed in: Sign out does not end it, so it never asks about it; its
  // waiting change goes on saving on the key after the sign-out.
  if (!phone) await part('signout-keyboard', async () => {
    const { keel, ctx, page, errors } = await session({ account: 'own' });
    await signInTo(page, OWN_W);
    await toHome(page);
    await page.fill('#world-key', TEAM_KEY);
    await page.click('.key-form .open-key');
    await page.waitForSelector('#world-pin', { state: 'visible', timeout: 10_000 });
    await page.click('.key-form .open-pin');
    await page.waitForSelector('.world-page .map-row', { timeout: 10_000 });
    await page.click(`button.map-row[data-map="${PLAN[TEAM_W]}"]`);
    await page.waitForSelector('.board-row', { timeout: 10_000 });
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/pin/', then: null, delayMs: 2000 });
    await place(page, 'Ada', 500, 500);
    await until(page, () => window.__mapper.board?.saving.length === 1);
    await place(page, 'Ben', 900, 900);
    await page.click('button.back');
    await page.waitForSelector('.world-page .world-head button.signout', { timeout: 10_000 });
    await page.click('.world-page .world-head button.signout');
    const asked = await page.waitForSelector('dialog.leave-dialog[open]', { timeout: 1500 }).then(() => true, () => false);
    const out = await until(page, () => !window.__mapper?.signedIn, null, 15_000);
    check(L('a pasted key’s board with changes waiting: Sign out does not ask, and signs out'), !asked && out, JSON.stringify({ asked, out }));
    for (let i = 0; i < 40 && pinsOf(keel, TEAM_W).length < 2; i++) await sleep(200);
    const saved = pinsOf(keel, TEAM_W).length;
    check(L('the key board’s changes go on saving on the key after the sign-out'), saved === 2 && errors.length === 0, `${saved} pins, ${errors.join(' | ')}`);
    await ctx.close();
  });


  // A write in flight alone: it finishes on its own, so Sign out asks nothing, and the write lands.
  if (!phone) await part('signout-inflight', async () => {
    const { keel, ctx, page, errors } = await session({ account: 'own' });
    await signInTo(page, OWN_W);
    await page.waitForSelector('.board-row', { timeout: 10_000 });
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/pin/', then: null, delayMs: 2000 });
    await place(page, 'Ada', 500, 500);
    await until(page, () => window.__mapper.board?.saving.length === 1);
    await page.click('button.back');
    await page.waitForSelector('.world-page .world-head button.signout', { timeout: 10_000 });
    await page.click('.world-page .world-head button.signout');
    const waits = await until(page, (t) => document.querySelector('.intro .progress')?.textContent === t, SIGNING_OUT_WAITS, 1500);
    const asked = await page.locator('dialog.leave-dialog[open]').count() > 0;
    check(L('while the write finishes, Sign out says it waits for it'), waits, await text(page, '.intro .progress'));
    const out = await until(page, () => !window.__mapper?.signedIn && !!document.querySelector('.home-head'), null, 15_000);
    check(L('Sign out with only a write in flight asks nothing, and the write lands before the key goes'), !asked && out && pinsOf(keel, OWN_W).length === 1 && errors.length === 0, JSON.stringify({ asked, out, pins: pinsOf(keel, OWN_W).length }));
    await ctx.close();
  });

  if (!phone) await part('how', async () => {
    const { ctx, page } = await session({ account: 'own' });
    await page.goto(`${PROD}/`);
    await page.waitForSelector('.home > details.how');
    await page.locator('.home > details.how summary').click();
    const words = await text(page, '.home > details.how p');
    check(L('How sign-in works says the sign-in reads your worlds and can make a key to save maps where you own or build'), !!words && words.startsWith(HOW) && !words.includes('never makes keys'), words);
    await ctx.close();
  });

  if (!phone) await part('pin', async () => {
    const { keel, ctx, page, errors } = await session({ account: 'own' });
    await signInTo(page, PIN_W);
    await page.waitForSelector('.board-row', { timeout: 10_000 });
    await place(page, 'Ada', 500, 500);
    const asked = await until(page, (t) => window.__mapper.board?.ask === t, PIN_ASK);
    check(L('an owner on a world with a PIN is asked at the first write’s 401, the act held'), asked && pinPosts(keel).length === 1 && (await board(page))?.saving.length === 1, `${(await board(page))?.ask} posts ${pinPosts(keel).length}`);
    await page.fill('#board-pin', WORLD_PIN);
    await page.click('.board-bar .pin-save');
    await settledPin(page);
    const posts = pinPosts(keel);
    check(L('the PIN checked once by /me, then the same act sent again with the same body and key'), meCalls(keel).map((e) => e.pin).join() === WORLD_PIN && posts.length === 2 && posts[1].idem === posts[0].idem && posts[1].body === posts[0].body && posts[1].key === posts[0].key && posts[1].pin === WORLD_PIN && pinsOf(keel, PIN_W).length === 1, `me ${meCalls(keel).length}, posts ${posts.length}`);
    check(L('no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });

  if (!phone) await part('cobuilder', async () => {
    const { keel, ctx, page, errors } = await session({ account: 'co' });
    await signInTo(page, TEAM_W);
    check(L('a co-builder’s plan opens as a board'), (await board(page))?.on === true);
    await page.waitForSelector('.board-row', { timeout: 10_000 });
    await place(page, 'Ada', 500, 500);
    const asked = await until(page, (t) => window.__mapper.board?.ask === t, PIN_PERSON_ASK);
    check(L('a co-builder is asked for their own PIN before the first write: nothing written to learn it'), asked && pinPosts(keel).length === 0 && mintsOf(keel).length === 1, `${(await board(page))?.ask} posts ${pinPosts(keel).length}`);
    await page.fill('#board-pin', CO_PIN);
    await page.click('.board-bar .pin-save');
    await settledPin(page);
    check(L('their PIN checked once by /me, and the Pin saved with it'), meCalls(keel).map((e) => e.pin).join() === CO_PIN && pinPosts(keel).map((e) => e.pin).join() === CO_PIN && pinsOf(keel, TEAM_W).length === 1);
    // A sign-in that can place Pins says so in the world's head.
    await page.click('button.back');
    await page.waitForSelector('.world-page .reader-note', { timeout: 10_000 });
    const coHead = (await page.textContent('.world-page .reader-note'))?.trim();
    check(L('a co-builder’s sign-in says "Signed in, as a co-builder." in the world’s head'), coHead === 'Signed in, as a co-builder.', coHead);
    check(L('no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });

  if (!phone) await part('readers', async () => {
    for (const who of ['con', 'gst']) {
      const { keel, ctx, page } = await session({ account: who });
      await signInTo(page, TEAM_W);
      const b = await board(page);
      const tools = await page.locator('.board-toggle, .board-list, .board-bar').count();
      check(L(`a ${who === 'con' ? 'contributor' : 'guest'} gets no board tools, and no key is made`), (!b || b.on === false) && tools === 0 && mintsOf(keel).length === 0, `${JSON.stringify(b)} tools ${tools}`);
      await page.click('button.back');
      await page.waitForSelector('.world-page', { timeout: 10_000 });
      check(L(`a ${who === 'con' ? 'contributor' : 'guest'} is offered no New map`), (await page.locator('.new-map-open').count()) === 0);
      const rHead = (await page.textContent('.world-page .reader-note').catch(() => null))?.trim() ?? null;
      check(L(`a ${who === 'con' ? 'contributor' : 'guest'} keeps the line that says it reads`), !!rHead && rHead.startsWith('Read with your sign-in, as a member'), rHead);
      await ctx.close();
    }
  });

  if (!phone) await part('lost', async () => {
    const { keel, ctx, page, errors } = await session({ account: 'own' });
    await signInTo(page, OWN_W);
    await page.waitForSelector('.board-row', { timeout: 10_000 });
    keel.fault({ on: (r) => r.m === 'POST' && /\/keys\/?$/.test(r.path), then: 'lose' });
    await place(page, 'Ada', 500, 500);
    await idle(page);
    const made = keel.log.filter((e) => e.path.endsWith('/keys/made'));
    const m = mintsOf(keel);
    check(L('a mint lost on the way back is settled by made: one key live, the other revoked by its id'), m.length === 2 && made.length === 1 && made[0].q === `?key=${m[0].idem}` && keel.liveKeys().length === 1 && keel.minted[0].revoked === true && keel.log.some((e) => e.m === 'DELETE' && e.path.endsWith(`/keys/${keel.minted[0].id}`)), `mints ${m.length}, made ${made.length}, live ${keel.liveKeys().length}`);
    check(L('and the Pin is saved on the live key'), pinsOf(keel, OWN_W).length === 1 && pinPosts(keel).every((e) => e.key === keel.liveKeys()[0]?.key));
    check(L('no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });

  await part('nopin', async () => {
    const { keel, ctx, page, snap } = await session({ account: 'np' });
    await signInTo(page, TEAM_W);
    if (!phone) await page.waitForSelector('.board-row', { timeout: 10_000 });
    await place(page, 'Ada', 500, 500);
    const off = await until(page, () => !window.__mapper.board?.on, null, 10_000);
    const notes = await page.locator('.map-notes, .notes, .note').allInnerTexts().catch(() => []);
    const said = (await page.locator('main').innerText()).includes(PIN_REQUIRED);
    check(L('a mint’s pin_required: the tools go off, said in the contract’s words'), off && said && (await page.locator('.board-toggle, .board-list').count()) === 0, `${JSON.stringify(await board(page))} ${notes.join(' | ').slice(0, 200)}`);
    check(L('nothing written, and nothing minted again'), pinPosts(keel).length === 0 && mintsOf(keel).length === 1 && pinsOf(keel, TEAM_W).length === 0);
    await snap('nopin');
    await ctx.close();
  });

  // What was drawn is not lost to an account with no PIN: it stays on the page, and is saved there once a PIN is set.
  if (!phone) await part('nopin-region', async () => {
    const pageLine = (what, press, stays) => `${what} not saved: your OnlyWorlds account has no PIN. Set one on onlyworlds.com, then press ${press} again. ${stays} here meanwhile.`;
    const DREW = pageLine('The region you drew is', 'Add to the map', 'It stays');
    const CHANGED = pageLine('Your changes to the outline of The Fen are', 'Done', 'They stay');
    const NO_PIN = { on: (r) => r.m === 'POST' && /\/keys\/?$/.test(r.path), then: { status: 409, headers: { 'content-type': 'application/json', 'access-control-allow-origin': PROD }, body: JSON.stringify({ error: { code: 'pin_required', message: 'x' } }) } };
    const tool = (page) => page.evaluate(() => window.__mapper.tool);
    const press = async (page, x, y) => { const p = await screenOf(page, x, y); await page.mouse.click(p.x, p.y); };
    const draw = async (page) => {
      await page.click('.draw-press');
      await page.click('.draw-row[data-shape="polygon"]');
      for (const [x, y] of [[600, 600], [1000, 620], [1020, 1000], [620, 980]]) await press(page, x, y);
      await page.keyboard.press('Enter');
      await page.fill('.zf-name', 'Thornmere');
      const { points } = await tool(page);
      await page.click('.zone-add');
      return points;
    };
    const said = (page) => text(page, '.board-status span');
    const zones = (keel) => keel.rows(TEAM_W, 'zone');
    const drew = (page, ms = 10_000) => until(page, (w) => document.querySelector('.board-status span')?.textContent === w && window.__mapper.tool?.k === 'naming' && !document.querySelector('.zone-add').disabled, DREW, ms);
    {
      const { keel, ctx, page, errors, snap } = await session({ account: 'np' });
      await signInTo(page, TEAM_W);
      const points = await draw(page);
      const stays = await drew(page);
      check(L('no PIN on the account: the region drawn stays, with its name, and the page says how to save it'), stays && JSON.stringify((await tool(page)).points) === JSON.stringify(points) && (await page.inputValue('.zf-name')) === 'Thornmere' && zones(keel).length === 0, `${await said(page)} ${JSON.stringify(await tool(page))}`);
      await snap('nopin-region');
      if (stays) {
        await page.click('.zone-add');
        await until(page, () => window.__mapper.tool?.k === 'naming' && !document.querySelector('.zone-discard').disabled);
        await sleep(400);
        check(L('pressed again with no PIN yet, it asks once more for a key and says the same'), (await drew(page)) && mintsOf(keel).length === 2);
        const asks = await page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
        await page.click('.zone-discard');
        await page.click('.discard-yes');
        const reads = await until(page, () => !window.__mapper.board?.on && !document.querySelector('.draw-press') && window.__mapper.scene?.complete);
        check(L('a reload asks about it, and once it is discarded the map is a reader’s, with the line that says why'), asks && reads && (await page.locator('main').innerText()).includes(PIN_REQUIRED), JSON.stringify([asks, reads]));
      }
      check(L('no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
      await ctx.close();
    }
    {
      // The PIN set meanwhile: the same press saves it. The form had been closed before the answer came.
      const { keel, ctx, page, errors } = await session({ account: 'co' });
      await signInTo(page, TEAM_W);
      keel.fault({ ...NO_PIN, then: { ...NO_PIN.then, delayMs: 5200 } });
      const points = await draw(page);
      await page.waitForFunction(() => document.querySelector('.zone-discard')?.textContent === 'Close' && !document.querySelector('.zone-discard').disabled, null, { timeout: 5000 });
      await page.click('.zone-discard');
      const back = await drew(page);
      check(L('a form closed before that answer opens again with it'), back && JSON.stringify((await tool(page)).points) === JSON.stringify(points), `${await said(page)} ${JSON.stringify(await tool(page))}`);
      if (back) {
        await page.click('.zone-add');
        await until(page, (t) => window.__mapper.board?.ask === t, PIN_PERSON_ASK);
        await page.fill('#board-pin', CO_PIN);
        await page.click('.board-bar .pin-save');
        await settledPin(page);
        await sleep(200);
      }
      check(L('and once a PIN is set, Add to the map saves it, without a new sign-in'), zones(keel).map((z) => z.name).join() === 'Thornmere' && (await tool(page)) === null && (await board(page))?.on === true && !(await page.locator('.board-status').isVisible()), JSON.stringify([zones(keel), await said(page)]));
      check(L('no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
      await ctx.close();
    }
    {
      // The map left before that answer: the world's page says it, and the map still has it.
      const { keel, ctx, page } = await session({ account: 'co' });
      await signInTo(page, TEAM_W);
      keel.fault({ ...NO_PIN, then: { ...NO_PIN.then, delayMs: 3000 } });
      const points = await draw(page);
      await page.click('button.back');
      const told = await until(page, () => /^The region you drew is not saved: your OnlyWorlds account has no PIN\. Open Harbour plan to try again\.$/m.test(document.querySelector('.world-page')?.innerText ?? ''));
      // It is in this page's memory only: what would drop it asks first, and says so.
      const reload = await page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
      await page.click('button.signout');
      const out = await page.waitForSelector('dialog.leave-dialog[open]', { timeout: 3000 }).then(() => text(page, '#leave-words'), () => null);
      if (out !== null) await page.click('.leave-stay');
      check(L('there a reload and Sign out ask before it is dropped'), reload && out === 'The region you drew, Thornmere, is not saved. If you sign out now, it is lost.', JSON.stringify([reload, out]));
      await page.click('.map-row');
      const back = await drew(page);
      check(L('the map left before that answer: the world’s page says it is not saved, and the map still has it'), told && back && JSON.stringify((await tool(page)).points) === JSON.stringify(points), JSON.stringify([told, back]));
      await ctx.close();
    }
    {
      // Another act turns the tools off while a region is being drawn: the drawing goes on, and can be named and tried.
      const { keel, ctx, page } = await session({ account: 'co' });
      await signInTo(page, TEAM_W);
      keel.fault({ ...NO_PIN, then: { ...NO_PIN.then, delayMs: 3000 } });
      await page.waitForSelector('.board-row', { timeout: 10_000 });
      await place(page, 'Ada', 500, 500);
      await page.click('.draw-press');
      await page.click('.draw-row[data-shape="polygon"]');
      for (const [x, y] of [[600, 600], [1000, 620]]) await press(page, x, y);
      await sleep(3500);
      const two = (await tool(page))?.points.length;
      await press(page, 1020, 1000);
      await page.keyboard.press('Enter');
      const k = (await tool(page))?.k;
      check(L('a Pin that turns the tools off leaves the region being drawn in hand'), two === 2 && k === 'naming', JSON.stringify([two, k]));
      await ctx.close();
    }
    {
      // The first try for a key is lost on the way, the next one refused for want of a PIN.
      const { keel, ctx, page } = await session({ account: 'co' });
      await signInTo(page, TEAM_W);
      for (let i = 0; i < 3; i++) keel.fault({ ...NO_PIN, then: 'drop' });
      const points = await draw(page);
      const waits = await until(page, () => !document.querySelector('.board-retry')?.hidden && !document.querySelector('.zone-add')?.disabled);
      keel.fault(NO_PIN);
      await sleep(500);
      await page.click('.zone-add');
      const back = await drew(page);
      check(L('a key lost and then refused for want of a PIN leaves the form with its presses'), waits && back && JSON.stringify((await tool(page)).points) === JSON.stringify(points), `${waits} ${await said(page)}`);
      if (back) {
        await sleep(500);
        await page.click('.zone-add');
        await until(page, (t) => window.__mapper.board?.ask === t, PIN_PERSON_ASK);
        await page.fill('#board-pin', CO_PIN);
        await page.click('.board-bar .pin-save');
        await settledPin(page);
        await sleep(200);
      }
      check(L('and it is saved once, when a PIN is set'), zones(keel).map((z) => z.name).join() === 'Thornmere' && (await tool(page)) === null, JSON.stringify(zones(keel).length));
      await ctx.close();
    }
    {
      const fen = sid(900);
      const at = [[600, 600], [1000, 600], [1000, 1000], [600, 1000]];
      const { keel, ctx, page, errors } = await session({ account: 'co', rows: { [TEAM_W]: { zone: [{ id: fen, name: 'The Fen', shape: 'polygon' }], marker: at.map(([x, y], i) => ({ id: sid(901 + i), name: '', map: PLAN[TEAM_W], zone: fen, x, y, order: i })) } } });
      await signInTo(page, TEAM_W);
      keel.fault(NO_PIN);
      await press(page, 800, 850);
      await page.click('.zone-reshape');
      const a = await screenOf(page, 600, 600);
      await page.mouse.move(a.x, a.y);
      await page.mouse.down();
      await page.mouse.move(a.x - 40, a.y + 10, { steps: 5 });
      await page.mouse.up();
      const { points } = await tool(page);
      await page.click('.tool-done');
      const back = await until(page, (w) => document.querySelector('.board-status span')?.textContent === w && window.__mapper.tool?.k === 'shaping', CHANGED);
      check(L('a changed outline stays in hand in the same way'), back && JSON.stringify((await tool(page)).points) === JSON.stringify(points) && JSON.stringify(points[0]) !== JSON.stringify(at[0]), `${await said(page)} ${JSON.stringify(await tool(page))}`);
      if (back) {
        // Slower than a double press, whose second half presses nothing here.
        await sleep(500);
        await page.click('.tool-done');
        await until(page, (t) => window.__mapper.board?.ask === t, PIN_PERSON_ASK);
        await page.fill('#board-pin', CO_PIN);
        await page.click('.board-bar .pin-save');
        await settledPin(page);
        await sleep(200);
      }
      const m = keel.row(TEAM_W, 'marker', sid(901));
      check(L('and Done saves it once a PIN is set'), JSON.stringify([m.x, m.y]) === JSON.stringify(points[0]) && (await tool(page)) === null, JSON.stringify([m.x, m.y, points[0]]));
      check(L('no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
      await ctx.close();
    }
    {
      // The key is taken back half way through an outline, and the next is refused for want of a PIN: the rest of it
      // waits, on a map whose tools are off.
      const fen = sid(900);
      const at = [[600, 600], [1000, 600], [1000, 1000], [600, 1000]];
      const { keel, ctx, page, errors } = await session({ account: 'co', rows: { [TEAM_W]: { zone: [{ id: fen, name: 'The Fen', shape: 'polygon' }], marker: at.map(([x, y], i) => ({ id: sid(901 + i), name: '', map: PLAN[TEAM_W], zone: fen, x, y, order: i })) } } });
      await signInTo(page, TEAM_W);
      await press(page, 800, 850);
      await page.click('.zone-reshape');
      for (const [x, y] of at.slice(0, 2)) {
        const a = await screenOf(page, x, y);
        await page.mouse.move(a.x, a.y);
        await page.mouse.down();
        await page.mouse.move(a.x, a.y - 30, { steps: 5 });
        await page.mouse.up();
      }
      const { points } = await tool(page);
      let n = 0;
      keel.fault({ on: (r) => r.m === 'PATCH' && ++n === 2, then: { status: 401, headers: NO_PIN.then.headers, body: JSON.stringify({ error: { code: 'invalid_api_key', message: 'x' } }) } });
      await page.click('.tool-done');
      await until(page, (t) => window.__mapper.board?.ask === t, PIN_PERSON_ASK);
      await page.fill('#board-pin', CO_PIN);
      await page.click('.board-bar .pin-save');
      const retry = () => until(page, () => { const b = document.querySelector('.board-retry'); return !!b && b.offsetParent !== null; });
      const half = await retry();
      keel.fault(NO_PIN);
      if (half) await page.click('.board-retry');
      const line = 'A change here is not finished: your OnlyWorlds account has no PIN. Set one on onlyworlds.com, then press Try again.';
      const waits = (await until(page, (w) => document.querySelector('.board-status span')?.textContent === w, line)) && (await retry());
      check(L('an outline half saved when the tools go off keeps its Try again'), half && waits, `${half} ${await said(page)}`);
      if (waits) await page.click('.board-retry');
      const now = () => [901, 902].map((k) => keel.row(TEAM_W, 'marker', sid(k))).map((m) => [m.x, m.y]);
      for (let i = 0; i < 50 && JSON.stringify(now()) !== JSON.stringify(points.slice(0, 2)); i++) await sleep(100);
      await settledPin(page);
      check(L('and it finishes the outline once a PIN is set, with the tools on again'), JSON.stringify(now()) === JSON.stringify(points.slice(0, 2)) && (await board(page))?.on === true && !(await page.locator('.board-status').isVisible()), JSON.stringify([now(), points, await said(page)]));
      check(L('no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
      await ctx.close();
    }
  });

  if (!phone) await part('keyend', async () => {
    const { keel, ctx, page, errors, asked } = await session({ account: 'own', clock: true });
    await signInTo(page, OWN_W);
    await page.waitForSelector('.board-row', { timeout: 10_000 });
    await place(page, 'Ada', 500, 500);
    await idle(page);
    const key = keel.minted[0];
    const before = keel.log.length;
    await page.clock.fastForward('05:49:00');
    await sleep(300);
    check(L('before its end (ten minutes before the token’s), nothing is revoked'), keel.log.length === before && (await page.evaluate(() => window.__mapper.signedIn)) === true);
    await page.clock.fastForward('01:01');
    const home = await until(page, (t) => document.querySelector('.home .said')?.textContent === t, KEY_END, 10_000);
    // The revokes go out once the home is drawn: waited for, up to a few seconds.
    for (let i = 0; i < 50 && keel.log.slice(before).filter((e) => e.m === 'DELETE').length < 2; i++) await sleep(100);
    const dels = keel.log.slice(before).filter((e) => e.m === 'DELETE').map((e) => e.path);
    check(L('at the key’s end: the token revoked, taking the key bound to it, then the key by its id'), !!key && dels.join() === [`/account/tokens/${asked.tokens[0]?.id}`, `/account/worlds/${OWN_W}/keys/${key.id}`].join() && key.revoked === true && key.bound === true, dels.join(', '));
    check(L('the page says the sign-in ended, at the home, signed out'), home && (await page.evaluate(() => window.__mapper.signedIn)) === false, await text(page, '.home .said'));
    check(L('no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });

  if (!phone) await part('signout', async () => {
    const { keel, ctx, page, errors, asked } = await session({ account: 'own' });
    await signInTo(page, OWN_W);
    await page.waitForSelector('.board-row', { timeout: 10_000 });
    // The first write held on the wire for two seconds; a second act waits behind it.
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/pin/', then: null, delayMs: 2500 });
    await place(page, 'Ada', 500, 500);
    await until(page, () => window.__mapper.board?.saving.length === 1);
    await sleep(300);
    await place(page, 'Ben', 900, 900);
    await toHome(page);
    const t0 = keel.log.length;
    await page.click('button.signout');
    // A change still waits: Sign out asks first, and Leave goes on with it.
    const askedFirst = await page.waitForSelector('dialog.leave-dialog[open]', { timeout: 3000 }).then(() => true, () => false);
    const said = askedFirst ? await page.evaluate(() => document.querySelector('#leave-words')?.textContent ?? '') : '';
    check(L('Sign out from the home with changes waiting asks first, saying only what it drops'), askedFirst && said === 'A change waiting to be sent is not saved if you sign out.', said);
    if (askedFirst) await page.click('dialog.leave-dialog .leave-go');
    const done = await until(page, (t) => (document.querySelector('.home .said')?.textContent ?? '').includes(t), SIGNED_OUT, 15_000);
    // The home's own reads (its cards' maps) go on meanwhile; the writes and revokes are what is read here.
    const after = keel.log.slice(t0).filter((e) => e.m !== 'OPTIONS' && e.m !== 'GET').map((e) => `${e.m} ${e.path}`);
    const key = keel.minted[0];
    // The write's answer is held 2.5 s on the way back: the token's revoke waits for it.
    const post = pinPosts(keel)[0];
    const del = keel.log.find((e) => e.m === 'DELETE' && e.path.startsWith('/account/tokens/'));
    const waited = !!post && !!del && del.at - post.at >= 2400;
    check(L('sign-out with a write in flight: the write finishes, then the token (its bound key with it), then the key by its id'), done && waited && after.join() === [`DELETE /account/tokens/${asked.tokens[0]?.id}`, `DELETE /account/worlds/${OWN_W}/keys/${key?.id}`].join() && pinsOf(keel, OWN_W).length === 1 && keel.liveKeys().length === 0, `${after.join(', ')}; the token's revoke ${del && post ? del.at - post.at : '?'} ms after the write`);
    check(L('the act still waiting is dropped, said with "Sign in again to keep placing."'), (await text(page, '.home .said'))?.startsWith(DROPPED_OUT) === true && pinPosts(keel).length === 1, await text(page, '.home .said'));
    check(L('no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });

  // leave. A page that leaves sends its token's revoke alone: every key the sign-in made is bound to
  // the token, so keel takes it with it, even while another tab of the mapper is signed in as the same
  // person (an unbound key would pass to that tab's token). Played by a synthetic pagehide (the page
  // stays, so every request is seen), then a pageshow from the back/forward cache, which revokes the
  // token at once, then signs out as Sign out does: the token once more after its waits, then the key.
  if (!phone) await part('leave', async () => {
    const { keel, ctx, page, errors, asked } = await session({ account: 'own' });
    await signInTo(page, OWN_W);
    await page.waitForSelector('.board-row', { timeout: 10_000 });
    await place(page, 'Ada', 500, 500);
    await idle(page);
    const key = keel.minted[0];
    check(L('leave: the key the sign-in made is bound to its token'), !!key && key.bound === true && key.keep === false, JSON.stringify(key && { bound: key.bound, keep: key.keep }));
    // Another tab of the mapper, signed in as the same person.
    keel.newToken('own');
    const t0 = keel.log.length;
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })));
    const tid = asked.tokens[0]?.id;
    for (let i = 0; i < 50 && !keel.log.slice(t0).some((e) => e.m === 'DELETE'); i++) await sleep(50);
    await sleep(300);
    const hidden = keel.log.slice(t0).filter((e) => e.m !== 'OPTIONS' && e.m !== 'GET').map((e) => `${e.m} ${e.path}`);
    check(L('leave: pagehide sends the token’s revoke alone'), hidden.join() === `DELETE /account/tokens/${tid}`, hidden.join(', ') || 'nothing');
    check(L('leave: the bound key goes with its token, never to the other tab'), key?.revoked === true && keel.liveKeys().length === 0, JSON.stringify(keel.liveKeys().map((k) => k.id)));
    const t1 = keel.log.length;
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
    await until(page, () => !window.__mapper?.signedIn, null, 10_000);
    await sleep(300);
    for (let i = 0; i < 50 && keel.log.slice(t1).filter((e) => e.m === 'DELETE').length < 3; i++) await sleep(50);
    const shown = keel.log.slice(t1).filter((e) => e.m !== 'OPTIONS' && e.m !== 'GET').map((e) => `${e.m} ${e.path}`);
    check(L('leave: back from the cache, the token’s revoke at once, then Sign out’s road: the token once more, then the key by its id'), shown.join() === [`DELETE /account/tokens/${tid}`, `DELETE /account/tokens/${tid}`, `DELETE /account/worlds/${OWN_W}/keys/${key?.id}`].join() && (await page.evaluate(() => window.__mapper.signedIn)) === false, shown.join(', ') || 'nothing');
    check(L('leave: no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });

  // leave-noid. An exchange that names no token id (keel always sends one; the page holds the case):
  // the token's revoke has nothing to send, so a leaving page sends each key's revoke by its id.
  if (!phone) await part('leave-noid', async () => {
    const { keel, ctx, page, errors } = await session({ account: 'own', tokenId: false });
    await signInTo(page, OWN_W);
    await page.waitForSelector('.board-row', { timeout: 10_000 });
    await place(page, 'Ada', 500, 500);
    await idle(page);
    const key = keel.minted[0];
    const t0 = keel.log.length;
    await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })));
    for (let i = 0; i < 50 && !keel.log.slice(t0).some((e) => e.m === 'DELETE'); i++) await sleep(50);
    await sleep(300);
    const hidden = keel.log.slice(t0).filter((e) => e.m !== 'OPTIONS' && e.m !== 'GET').map((e) => `${e.m} ${e.path}`);
    check(L('leave with no token id: pagehide sends the key’s revoke by its id, and it is revoked'), !!key && hidden.join() === `DELETE /account/worlds/${OWN_W}/keys/${key.id}` && key.revoked === true, hidden.join(', ') || 'nothing');
    check(L('leave with no token id: no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });

  // signout-sketch. A sketch is dropped by a sign-out, so Sign out asks first, saying so; Stay keeps it,
  // and a sign-out then says the sketch went.
  if (!phone) await part('signout-sketch', async () => {
    const { ctx, page, errors } = await session({ account: 'own' });
    await signInTo(page, OWN_W);
    await page.click('.new-sketch');
    await page.waitForSelector('#sketch-name', { state: 'visible', timeout: 5000 });
    await page.fill('#sketch-name', 'Kite');
    await page.press('#sketch-name', 'Enter');
    await until(page, () => window.__mapper.board.sketches.some((k) => k.name === 'Kite'));
    await toHome(page);
    await page.click('button.signout');
    const asked = await page.waitForSelector('dialog.leave-dialog[open]', { timeout: 3000 }).then(() => true, () => false);
    const words = asked ? await text(page, '#leave-words') : null;
    const press = asked ? await text(page, 'dialog.leave-dialog .leave-go') : null;
    check(L('Sign out with a sketch and nothing waiting asks first, saying the sketch goes'), asked && words === 'A sketch element is not kept. If you sign out now, it is lost.' && press === 'Sign out', JSON.stringify({ asked, words, press }));
    if (asked) await page.click('dialog.leave-dialog .leave-stay');
    await sleep(200);
    const stayed = await page.evaluate(() => window.__mapper.signedIn);
    check(L('Stay keeps the sign-in'), stayed === true);
    await page.click('button.signout');
    if (await page.waitForSelector('dialog.leave-dialog[open]', { timeout: 3000 }).then(() => true, () => false)) await page.click('dialog.leave-dialog .leave-go');
    const out = await until(page, (t) => (document.querySelector('.home .said')?.textContent ?? '').includes(t), '1 sketch element was dropped: you signed out.', 15_000);
    check(L('a sign-out then says the sketch was dropped'), out && (await text(page, '.home .said'))?.startsWith(SIGNED_OUT) === true, await text(page, '.home .said'));
    check(L('no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });

  // signout-other. Sign out asks about every board of the sign-in, not only the world on screen: a
  // create left unconfirmed on Saltmere's board is asked about from another world's page.
  if (!phone) await part('signout-other', async () => {
    const { keel, ctx, page, errors } = await session({ account: 'own' });
    await signInTo(page, OWN_W);
    await page.waitForSelector('.board-row', { timeout: 10_000 });
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/pin/', then: 'lose' });
    keel.fault({ on: (r) => r.m === 'GET' && r.path.startsWith('/pin/'), then: 'drop' });
    await place(page, 'Ada', 500, 500);
    await until(page, () => window.__mapper.board?.unsettled === 1, null, 15_000);
    await toHome(page);
    await page.click(`.mine .world-card[data-world="${PIN_W}"] a.wc-link`);
    if (await page.waitForSelector('dialog.leave-dialog[open]', { timeout: 3000 }).then(() => true, () => false)) await page.click('dialog.leave-dialog .leave-go');
    await page.waitForSelector('.world-page .world-head button.signout', { timeout: 10_000 });
    await page.click('.world-page .world-head button.signout');
    const asked = await page.waitForSelector('dialog.leave-dialog[open]', { timeout: 3000 }).then(() => true, () => false);
    const words = asked ? await text(page, '#leave-words') : null;
    check(L('Sign out from another world’s page asks about a change left unconfirmed on the first world’s board'), asked && words === 'A change could not be confirmed: if it was saved, the map shows it when you open it again.', JSON.stringify({ asked, words }));
    if (asked) await page.click('dialog.leave-dialog .leave-go');
    const out = await until(page, (t) => (document.querySelector('.home .said')?.textContent ?? '').includes(t), SIGNED_OUT, 15_000);
    check(L('and then signs out'), out, await text(page, '.home .said'));
    check(L('no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });

  // promote-out. A sketch made an element, signed out while the element is on the wire: the element is
  // made, its Pin never sent, and the home says it was made but not placed.
  if (!phone) await part('promote-out', async () => {
    const { keel, ctx, page, errors } = await session({ account: 'own' });
    await signInTo(page, OWN_W);
    await page.click('.new-sketch');
    await page.waitForSelector('#sketch-name', { state: 'visible', timeout: 5000 });
    await page.fill('#sketch-name', 'Wren');
    await page.press('#sketch-name', 'Enter');
    await until(page, () => window.__mapper.board.sketches.some((k) => k.name === 'Wren'));
    const k = (await board(page)).sketches.find((x) => x.name === 'Wren');
    const at = await screenOf(page, k.x, k.y);
    await page.mouse.click(at.x, at.y);
    await page.waitForSelector('.sketch-card .type-row[data-type="character"]', { timeout: 5000 });
    // The element's create held on the wire, so the sign-out comes while it is unanswered.
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/character/', then: null, delayMs: 2500 });
    await page.click('.sketch-card .type-row[data-type="character"]');
    await until(page, () => window.__mapper.board?.saving.length === 2);
    await toHome(page);
    await page.click('button.signout');
    if (await page.waitForSelector('dialog.leave-dialog[open]', { timeout: 3000 }).then(() => true, () => false)) await page.click('dialog.leave-dialog .leave-go');
    const said = await until(page, (t) => (document.querySelector('.home .said')?.textContent ?? '').includes(t), 'Wren was made in Saltmere, but not placed on its map. Sign in again to place it.', 15_000);
    const wren = keel.rows(OWN_W, 'character').filter((r) => r.name === 'Wren');
    check(L('signed out while a promote’s element is on the wire: the element made, its Pin never sent, the home says so'), said && wren.length === 1 && !pinsOf(keel, OWN_W).some((p) => p.element_id === wren[0]?.id), `${await text(page, '.home .said')} / ${wren.length} made, ${pinsOf(keel, OWN_W).length} pins`);
    check(L('no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });

  // A region being drawn, named or changed when the sign-in ends: the words that say so say what went with it.
  if (!phone) await part('drawn', async () => {
    const lost = 'The region you were drawing was not saved.';
    for (const [state, want] of [['drawing', lost], ['naming', lost], ['sent', lost], ['changing', 'Your changes to the outline of Fen were not saved.']]) for (const how of ['its key’s end', 'a refusal']) {
      if (state !== 'sent' && how === 'a refusal' && state !== 'changing') continue;
      if ((state === 'sent' || state === 'changing') && how !== 'a refusal') continue;
      const { keel, ctx, page, asked } = await session({ account: 'own', clock: true });
      const rows = keel.worlds.get(OWN_W).rows;
      rows.get('zone').set(sid(70), { id: sid(70), type: 'zone', name: 'Fen', shape: 'polygon', change_seq: 1 });
      [[200, 200], [600, 200], [600, 600], [200, 600]].forEach(([x, y], i) => rows.get('marker').set(sid(71 + i), { id: sid(71 + i), type: 'marker', name: '', map: PLAN[OWN_W], zone: sid(70), x, y, order: i, change_seq: 2 + i }));
      await signInTo(page, OWN_W);
      const click = async (x, y) => { const p = await screenOf(page, x, y); await page.mouse.click(p.x, p.y); };
      if (state === 'changing') {
        await click(400, 300);
        await page.click('.zone-reshape');
        await dragPin(page, { x: 200, y: 200 }, { x: 120, y: 120 });
      } else {
        await page.click('.draw-press');
        await page.click('.draw-row[data-shape="polygon"]');
        for (const q of [[900, 900], [1300, 900], [1300, 1300]]) { await click(...q); await page.clock.runFor(600); }
        if (state !== 'drawing') {
          await page.keyboard.press('Enter');
          await page.fill('.zf-name', 'Thornmere');
        }
      }
      if (how === 'a refusal') {
        keel.endToken(asked.tokens[0].token);
        await page.click(state === 'changing' ? '.tool-done' : '.zone-add');
      } else {
        await page.clock.fastForward('05:49:00');
        await page.clock.fastForward('01:01');
      }
      await until(page, () => !!document.querySelector('.home .said')?.textContent);
      const said = await text(page, '.home .said');
      check(L(`a sign-in that ends by ${how} while a region is ${state === 'sent' ? 'being added' : state} says it was not saved`), !!said?.includes(want) && keel.rows(OWN_W, 'zone').length === 1, String(said));
      await ctx.close();
    }
  });

  if (!phone) await part('ended', async () => {
    const { keel, ctx, page, errors, asked } = await session({ account: 'own' });
    await signInTo(page, OWN_W);
    await page.waitForSelector('.board-row', { timeout: 10_000 });
    await place(page, 'Ada', 500, 500);
    await idle(page);
    // The token ends on keel; the key it made still writes there. A read on the token meets the 401.
    keel.endToken(asked.tokens[0].token);
    const t0 = keel.log.length;
    await page.selectOption('#board-type', 'location');
    const home = await until(page, (t) => document.querySelector('.home .said')?.textContent === t, ENDED, 10_000);
    const onKey = keel.log.slice(t0).filter((e) => e.key);
    check(L('a token’s 401 mid-board: the sign-in ends, said once at the home'), home && (await page.evaluate(() => window.__mapper.signedIn)) === false, await text(page, '.home .said'));
    check(L('and nothing more is sent on the key'), onKey.length === 0, onKey.map((e) => `${e.m} ${e.path}`).join(', '));
    check(L('no page error'), errors.length === 0, errors.slice(0, 2).join(' | '));
    await ctx.close();
  });
}

// Alone: node walk/board-signin.mjs [chromium|firefox]
if (process.argv[1]?.replace(/\\/g, '/').endsWith('walk/board-signin.mjs')) {
  const which = process.argv[2] === 'firefox' ? 'firefox' : 'chromium';
  const engine = which === 'firefox' ? firefox : chromium;
  const only = process.env.PARTS ? process.env.PARTS.split(',') : null;
  const browser = await engine.launch();
  let checks = 0;
  const fails = [];
  const check = (label, ok, detail = '') => {
    checks++;
    if (process.env.SHOW) console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${which} ${label}${detail ? `: ${detail}` : ''}`);
    if (!ok) fails.push(`${which} ${label}${detail ? `: ${detail}` : ''}`);
  };
  const watchdog = setTimeout(() => {
    console.error('board-signin: watchdog, 540 s');
    process.exit(2);
  }, 540_000);
  for (const [vp, opts] of [
    ['desk', { viewport: { width: 1440, height: 900 } }],
    ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, deviceScaleFactor: 3, ...(which === 'chromium' ? { isMobile: true } : {}) }],
  ]) await boardSigninWalk({ browser, which, vp, opts, check, dist: process.env.MAPPER_DIST ?? 'dist', only });
  clearTimeout(watchdog);
  await browser.close();
  console.log(`board-signin ${which}: ${checks - fails.length} of ${checks} checks passed`);
  for (const f of fails) console.log(`  FAIL ${f}`);
  process.exit(fails.length ? 1 : 0);
}
