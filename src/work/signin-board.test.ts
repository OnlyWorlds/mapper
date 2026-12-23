// The board for a sign-in: its writes on a key the sign-in makes at the first act, the PIN by role,
// the account with no PIN, the end of the sign-in and the order of its revokes.
import { describe, expect, it, vi } from 'vitest';
import { keelFetch, playedKeel } from '../../walk/keel.mjs';
import { KEY_REFUSED_LINE, PIN_PERSON_ASK_LINE, PIN_REQUIRED_LINE, PIN_WRONG_LINE, SIGN_IN_AGAIN_LINE } from '../core/board';
import { revokeToken } from '../auth/account';
import type { Outline } from '../core/outline';
import { WorldStore } from '../core/store';
import { ReadQueue } from '../net/api';
import { WriteClient } from '../net/write';
import { Board, type BoardOptions } from './board';
import { revokeAfter, revokeKeysWithoutToken } from './ending';
import { Minter } from './mint';

const W = '0195e200-0000-7000-8000-000000000001';
const MAP = '0195e200-0000-7000-8000-000000000002';
const ADA = '0195e200-0000-7000-8000-000000000003';
const BEN = '0195e200-0000-7000-8000-000000000004';
const BASE = 'https://www.onlyworlds.com/api/v2';
const WORLD_PIN = '2468';
const CO_PIN = '1357';

type Who = 'own' | 'co' | 'nopin';

function setup({ who = 'own' as Who, worldPin = null as string | null, opts = {} as BoardOptions, onEnded = null as ((b: Board) => void) | null } = {}) {
  const keel = playedKeel({
    worlds: [{
      id: W, name: 'Signed world', pin: worldPin, owner: 'own',
      members: { co: { role: 'co_builder', membership: 'mem-co' }, nopin: { role: 'co_builder', membership: 'mem-np' } },
      rows: { map: [{ id: MAP, name: 'Plan', width: 2000, height: 2000 }], character: [{ id: ADA, name: 'Ada' }, { id: BEN, name: 'Ben' }] },
    }],
    accounts: { co: { pin: CO_PIN }, own: { pin: worldPin } },
  });
  const t = keel.newToken(who);
  const fetch = keelFetch(keel);
  const ended = vi.fn();
  let made: Board | null = null;
  const minter = new Minter({ session: { token: t.token }, onEnded: () => (ended(), onEnded && made && onEnded(made)), fetch, timeoutMs: 2000 });
  const q = new ReadQueue();
  const client = new WriteClient({ key: { key: () => minter.key(W, q), forget: (id) => minter.forget(W, id) }, pin: null, queue: q, baseUrl: BASE, fetch, timeoutMs: 2000 });
  const store = new WorldStore();
  store.put('map', keel.rows(W, 'map'));
  store.put('character', keel.rows(W, 'character'));
  const world = { store, pinCounts: new Map<string, number>([[MAP, 0]]), elements: new Map<string, unknown>(), meta: { counts: { types: { pin: 0, map: 1 } as Record<string, unknown> } } };
  const person = who !== 'own';
  const onOff = vi.fn();
  const board = new Board(client, world, { pin: null, person, signedIn: true, askFirst: person, onOff, ...opts });
  made = board;
  board.open();
  const idle = async () => {
    for (let i = 0; i < 400 && board.unconfirmed && !board.ask; i++) await new Promise((r) => setTimeout(r, 5));
  };
  return { keel, t, minter, client, board, idle, ended, onOff, store };
}
const el = (id: string, name: string) => ({ id, type: 'character', name });
const pinPosts = (keel: ReturnType<typeof playedKeel>) => keel.log.filter((e) => e.m === 'POST' && e.path === '/pin/');
const mints = (keel: ReturnType<typeof playedKeel>) => keel.log.filter((e) => e.m === 'POST' && e.path.endsWith('/keys'));
const meCalls = (keel: ReturnType<typeof playedKeel>) => keel.log.filter((e) => e.path.replace(/\/$/, '') === '/me');

describe('a signed-in owner', () => {
  it('on a world with no PIN: the first act makes one key, every write goes on it, and no PIN is sent', async () => {
    const { keel, board, idle } = setup();
    expect(mints(keel)).toHaveLength(0);
    board.place(MAP, el(ADA, 'Ada'), 100, 100);
    board.place(MAP, el(BEN, 'Ben'), 300, 300);
    await idle();
    expect(mints(keel)).toHaveLength(1);
    const key = keel.minted[0].key;
    expect(pinPosts(keel).map((e) => [e.key, e.pin])).toEqual([[key, null], [key, null]]);
    expect(keel.rows(W, 'pin')).toHaveLength(2);
    // No write goes on the token.
    expect(keel.log.filter((e) => e.m !== 'GET' && e.bearer && !e.path.startsWith('/account/'))).toHaveLength(0);
  });

  it('moves and undoes on the same key', async () => {
    const { keel, board, idle } = setup();
    const id = board.place(MAP, el(ADA, 'Ada'), 100, 100);
    await idle();
    expect(board.move(id, 400, 400)).toBe(true);
    await idle();
    expect(board.undoLast()).toBe(true);
    await idle();
    expect(keel.row(W, 'pin', id)).toMatchObject({ x: 100, y: 100 });
    expect(new Set(keel.log.filter((e) => e.key).map((e) => e.key)).size).toBe(1);
  });

  it('on a world with a PIN: asked at the first write’s 401, the PIN checked once by /me, the same act sent again with the same body and key', async () => {
    const { keel, board, idle } = setup({ worldPin: WORLD_PIN });
    board.place(MAP, el(ADA, 'Ada'), 100, 100);
    board.place(MAP, el(BEN, 'Ben'), 300, 300);
    await idle();
    // Signed in, the owner's PIN is named as the person's own: one name per road.
    expect(board.ask?.text).toBe(PIN_PERSON_ASK_LINE);
    expect(board.ask?.error).toBeNull();
    // One write sent and answered 401; the act behind it waits, unsent.
    expect(pinPosts(keel)).toHaveLength(1);
    expect(board.busy.size).toBe(2);
    await board.submitPin(WORLD_PIN);
    await idle();
    const me = meCalls(keel);
    expect(me.map((e) => e.pin)).toEqual([WORLD_PIN]);
    const posts = pinPosts(keel);
    expect(posts).toHaveLength(3);
    expect(posts[1].idem).toBe(posts[0].idem);
    expect(posts[1].body).toBe(posts[0].body);
    expect(posts[1].key).toBe(posts[0].key);
    expect(posts[1].pin).toBe(WORLD_PIN);
    expect(keel.rows(W, 'pin')).toHaveLength(2);
    expect(mints(keel)).toHaveLength(1);
  });

  it('a wrong PIN: said, checked once, never sent on a write', async () => {
    const { keel, board, idle } = setup({ worldPin: WORLD_PIN });
    board.place(MAP, el(ADA, 'Ada'), 100, 100);
    await idle();
    await board.submitPin('0000');
    expect(board.ask?.error).toBe(PIN_WRONG_LINE);
    await board.submitPin('0000');
    expect(meCalls(keel)).toHaveLength(1);
    expect(pinPosts(keel).filter((e) => e.pin === '0000')).toHaveLength(0);
  });
});

describe('a signed-in co-builder', () => {
  it('is asked for their own PIN before the first write: nothing is written to learn it', async () => {
    const { keel, board, idle } = setup({ who: 'co' });
    board.place(MAP, el(ADA, 'Ada'), 100, 100);
    await idle();
    expect(board.ask?.text).toBe(PIN_PERSON_ASK_LINE);
    expect(mints(keel)).toHaveLength(1);
    expect(pinPosts(keel)).toHaveLength(0);
    await board.submitPin(CO_PIN);
    await idle();
    expect(meCalls(keel).map((e) => e.pin)).toEqual([CO_PIN]);
    expect(pinPosts(keel).map((e) => e.pin)).toEqual([CO_PIN]);
    expect(keel.rows(W, 'pin')).toHaveLength(1);
  });

  it('New map asks for the PIN in its form before the Map is sent', async () => {
    const { keel, board } = setup({ who: 'co' });
    const got = await board.makeMap('Docks', 2000);
    expect('pin' in got && got.pin.text).toBe(PIN_PERSON_ASK_LINE);
    expect(keel.log.filter((e) => e.m === 'POST' && e.path === '/map/')).toHaveLength(0);
    expect(await board.checkPin(CO_PIN)).toBeNull();
    const again = await board.makeMap('Docks', 2000, 'attempt' in got ? got.attempt : undefined, 'send');
    expect('row' in again).toBe(true);
  });

  it('whose account has no PIN: the mint’s pin_required turns the tools off with the contract’s words', async () => {
    const { keel, board, idle, onOff } = setup({ who: 'nopin' });
    board.place(MAP, el(ADA, 'Ada'), 100, 100);
    board.place(MAP, el(BEN, 'Ben'), 300, 300);
    await idle();
    expect(board.off).toBe(PIN_REQUIRED_LINE);
    expect(board.status).toBe(PIN_REQUIRED_LINE);
    expect(onOff).toHaveBeenCalledWith(PIN_REQUIRED_LINE);
    expect(board.busy.size).toBe(0);
    expect(board.drafts.size).toBe(0);
    expect(board.ask).toBeNull();
    expect(pinPosts(keel)).toHaveLength(0);
    // The tools stay off: nothing more is taken, nothing more minted.
    expect(board.place(MAP, el(ADA, 'Ada'), 500, 500)).toBe('');
    expect(await board.makeMap('Docks', 2000)).toEqual({ words: PIN_REQUIRED_LINE });
    expect(mints(keel)).toHaveLength(1);
  });

  // A drawing whose key could not be made waits for Try again; nothing of it was ever sent.
  const triangle = (zone = '0195e200-0000-7000-8000-0000000000f0'): Outline => ({
    zone, map: MAP, shape: 'polygon', word: 'polygon',
    points: [[1, 1], [9, 1], [9, 9]].map(([x, y], i) => ({ id: `${zone.slice(0, -1)}${i + 1}`, x, y, order: null, row: null })),
  });
  async function unanswered(who: Who) {
    const s = setup({ who });
    let off = true;
    // Each mint, and the look for the key it may have made, gets no answer.
    for (let i = 0; i < 12; i++) s.keel.fault({ on: (r) => off && r.path.includes('/keys'), then: 'drop' });
    const ends: string[] = [];
    expect(s.board.zones.draw(triangle(), { name: 'Reach' }, (e) => ends.push(e))).toBe(true);
    await s.board.idle();
    expect([ends, s.board.statusRetry]).toEqual([['waits'], true]);
    off = false;
    s.keel.clearFaults();
    return { ...s, ends };
  }

  it('told only at the second try, the first unanswered: a waiting drawing ends, and its form with it', async () => {
    const { keel, board, ends } = await unanswered('nopin');
    board.retry();
    await board.idle();
    expect([board.off, board.status, board.statusRetry]).toEqual([PIN_REQUIRED_LINE, PIN_REQUIRED_LINE, false]);
    expect(ends).toEqual(['waits', 'not']);
    expect([board.zones.held(triangle().zone), board.zones.drafts.length, board.busy.size, board.unconfirmed]).toEqual([false, 0, 0, false]);
    expect(keel.rows(W, 'zone')).toHaveLength(0);
  });

  it('told at another act’s try: a drawing still waiting ends too', async () => {
    const { board, ends } = await unanswered('nopin');
    board.place(MAP, el(ADA, 'Ada'), 100, 100);
    await board.idle();
    expect([ends, board.unconfirmed, board.busy.size]).toEqual([['waits', 'not'], false, 0]);
  });

  it('the PIN not given to a drawing that had waited for its key: it ends, unsent', async () => {
    const { keel, board, ends } = await unanswered('co');
    board.retry();
    await board.idle();
    expect(board.ask).not.toBeNull();
    board.cancelPin();
    expect([ends, board.unconfirmed, board.statusRetry, keel.rows(W, 'zone').length]).toEqual([['waits', 'not'], false, false, 0]);
  });

  it('one that may be in the world is not dropped with the tools: it still waits, and its form is told', async () => {
    const { keel, board, onOff } = setup();
    const ends: string[] = [];
    // It lands, unheard, and its key is no longer taken; the next one asked for meets an account with no PIN.
    keel.fault({ on: (r) => r.path.startsWith('/bulk'), then: 'lose' });
    keel.fault({ on: (r) => r.m === 'GET' && !!r.key, then: { status: 401, headers: { 'content-type': 'application/json' }, body: '{"error":{"code":"key_revoked","message":"x"}}' } });
    keel.fault({ on: (r) => r.path.endsWith('/keys') && keel.minted.length === 1, then: { status: 409, headers: { 'content-type': 'application/json' }, body: '{"error":{"code":"pin_required","message":"x"}}' } });
    board.zones.draw(triangle(), { name: 'Reach' }, (e) => ends.push(e));
    await board.idle();
    expect(ends).toEqual(['waits']);
    board.retry();
    await board.idle();
    expect(onOff).toHaveBeenCalledTimes(1);
    expect([ends, board.unconfirmed, board.statusRetry, keel.rows(W, 'zone').length]).toEqual([['waits', 'waits'], true, true, 1]);
  });

  it('a board made off (an earlier world told this sign-in its account has no PIN) takes no act', async () => {
    const { keel, board } = setup({ who: 'nopin', opts: { off: PIN_REQUIRED_LINE } });
    expect(board.place(MAP, el(ADA, 'Ada'), 100, 100)).toBe('');
    expect(mints(keel)).toHaveLength(0);
  });
});

describe('the key keel no longer takes', () => {
  it('a 401 on the minted key: the act is refused in words, the key forgotten, and the next act makes another', async () => {
    const { keel, board, idle } = setup();
    board.place(MAP, el(ADA, 'Ada'), 100, 100);
    await idle();
    const first = keel.minted[0];
    first.revoked = true;
    keel.keys[first.key] && Object.assign(keel.keys[first.key], { revoked: true });
    board.place(MAP, el(BEN, 'Ben'), 300, 300);
    await idle();
    expect(board.status).toBe(`Ben was not saved: ${KEY_REFUSED_LINE}`);
    board.place(MAP, el(BEN, 'Ben'), 300, 300);
    await idle();
    expect(mints(keel)).toHaveLength(2);
    expect(keel.rows(W, 'pin')).toHaveLength(2);
  });
});

describe('a page that leaves', () => {
  // App's pageHidden sends the token's revoke alone (the board-signin walk reads its requests); here,
  // what keel does with it: every key the sign-in made is bound to the token and goes with it.
  const run = async (tabs: 1 | 2, bound: boolean) => {
    const { keel, t, minter, board, idle } = setup();
    const other = tabs === 2 ? keel.newToken('own') : null;
    if (bound) {
      board.place(MAP, el(ADA, 'Ada'), 100, 100);
      await idle();
      expect(minter.held()).toHaveLength(1);
    } else {
      // A key minted as the mapper did before it bound its keys: the same body without `bound`.
      const body = { scope: 'write', name: 'Maps, signed in', keep: false };
      await keelFetch(keel)(`${BASE}/account/worlds/${W}/keys`, { method: 'POST', headers: { Authorization: `Bearer ${t.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    }
    expect(await revokeToken({ token: t.token, tokenId: t.id }, { fetchImpl: keelFetch(keel) })).toBe('revoked');
    return keel.liveKeys().map((k) => (k.token === other?.token ? 'other tab' : 'own'));
  };

  it('a sign-in with no token id: its token’s revoke sends nothing, so each key goes by its id, keepalive, before the call returns', () => {
    const sent: string[] = [];
    const f = ((url: string, init: RequestInit) => {
      sent.push(`${init.method} ${url.replace(BASE, '')} keepalive=${init.keepalive}`);
      return new Promise<Response>(() => {});
    }) as unknown as typeof fetch;
    const keys = [{ world: W, id: 'key-1' }, { world: W, id: 'key-2' }];
    expect(revokeKeysWithoutToken({ token: 'ow_a_t', tokenId: 'tok-9' }, keys, { fetchImpl: f })).toBe(0);
    expect(sent).toEqual([]);
    expect(revokeKeysWithoutToken({ token: 'ow_a_t', tokenId: null }, keys, { fetchImpl: f })).toBe(2);
    expect(sent).toEqual([`DELETE /account/worlds/${W}/keys/key-1 keepalive=true`, `DELETE /account/worlds/${W}/keys/key-2 keepalive=true`]);
  });

  it('one tab: the token’s revoke takes the key', async () => {
    expect(await run(1, true)).toEqual([]);
  });

  it('two tabs signed in as the same person: the bound key goes with its own token, never to the other tab', async () => {
    expect(await run(2, true)).toEqual([]);
    // An unbound key would have passed to the other tab's token and stayed live there.
    expect(await run(2, false)).toEqual(['other tab']);
  });
});

describe('the played keel’s `bound`', () => {
  const mint = async (body: unknown) => {
    const { keel, t } = setup();
    const res = await keelFetch(keel)(`${BASE}/account/worlds/${W}/keys`, { method: 'POST', headers: { Authorization: `Bearer ${t.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json(), live: keel.liveKeys().length };
  };

  it('refused beside keep, as keel refuses it: 422 naming bound, no key made', async () => {
    const out = await mint({ scope: 'write', keep: true, bound: true });
    expect(out).toMatchObject({ status: 422, live: 0, body: { error: { code: 'invalid_request', param: 'bound' } } });
  });

  it('taken beside keep: false, and said on the row', async () => {
    const out = await mint({ scope: 'write', keep: false, bound: true });
    expect(out).toMatchObject({ status: 201, live: 1, body: { kept: false, bound: true, ended: false, revoked: false } });
  });

  it('a bound that is not true or false is refused', async () => {
    expect((await mint({ bound: 'yes' })).status).toBe(422);
  });
});

describe('the sign-in’s end, and sign-out’s order', () => {
  it('end: every act not sent is dropped, the write in flight finishes, and nothing more is sent on the key', async () => {
    const { keel, board, client } = setup();
    board.place(MAP, el(ADA, 'Ada'), 100, 100);
    await new Promise((r) => setTimeout(r, 30));
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/pin/', then: null, delayMs: 150 });
    board.place(MAP, el(BEN, 'Ben'), 300, 300);
    await new Promise((r) => setTimeout(r, 30));
    const id3 = board.place(MAP, el(ADA, 'Ada'), 600, 600);
    expect(board.end(SIGN_IN_AGAIN_LINE)).toBe(1);
    expect(board.busy.has(id3)).toBe(false);
    expect(client.ended).toBe(true);
    await board.idle();
    // Ada and Ben landed (Ben was on the wire); the third never left.
    expect(keel.rows(W, 'pin')).toHaveLength(2);
    expect(pinPosts(keel)).toHaveLength(2);
    expect(board.place(MAP, el(BEN, 'Ben'), 1, 1)).toBe('');
    expect(board.status).toBe(SIGN_IN_AGAIN_LINE);
  });

  it('sign-out’s order: the mint and the write in flight first, then the token, then the key by its id', async () => {
    const { keel, t, minter, board } = setup();
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/pin/', then: null, delayMs: 150 });
    board.place(MAP, el(ADA, 'Ada'), 100, 100);
    board.place(MAP, el(BEN, 'Ben'), 300, 300);
    await new Promise((r) => setTimeout(r, 60));
    // Ada's write is on the wire: Sign out says it waits for it.
    expect(board.writing).toBe(true);
    const dropped = board.end(SIGN_IN_AGAIN_LINE);
    expect(dropped).toBe(1);
    const at = keel.log.length;
    const out = await revokeAfter({ s: { token: t.token, tokenId: t.id }, minter, boards: [board], dropped }, { fetchImpl: keelFetch(keel) });
    expect(board.writing).toBe(false);
    const after = keel.log.slice(at).map((e) => `${e.m} ${e.path}`);
    expect(after).toEqual([`DELETE /account/tokens/${t.id}`, `DELETE /account/worlds/${W}/keys/key-1`]);
    // The token's revoke took the bound key; the key's own revoke after it is a 401, never said.
    expect(out).toEqual({ keys: [{ id: 'key-1', out: 'unconfirmed' }], token: 'revoked' });
    // Ada's write landed before the key went.
    expect(keel.rows(W, 'pin')).toHaveLength(1);
    expect(keel.liveKeys()).toHaveLength(0);
    expect(keel.tokens.get(t.token)?.revoked).toBe(true);
  });

  it('sign-out whose token revoke is lost: the key by its id after it is revoked all the same', async () => {
    const { keel, t, minter, board, idle } = setup();
    board.place(MAP, el(ADA, 'Ada'), 100, 100);
    await idle();
    // Twice: the revoke is sent once more without keepalive when the first fails.
    for (let i = 0; i < 2; i++) keel.fault({ on: (r) => r.m === 'DELETE' && r.path.startsWith('/account/tokens/'), then: 'drop' });
    const out = await revokeAfter({ s: { token: t.token, tokenId: t.id }, minter, boards: [board], dropped: 0 }, { fetchImpl: keelFetch(keel) });
    expect(out).toEqual({ keys: [{ id: 'key-1', out: 'revoked' }], token: 'unconfirmed' });
    expect(keel.liveKeys()).toHaveLength(0);
  });

  it('sign-out with a mint in flight: the act waiting for its key is dropped and counted; the mint lands, and its key goes with the token', async () => {
    const { keel, t, minter, board } = setup();
    keel.fault({ on: (r) => r.m === 'POST' && r.path.endsWith('/keys'), then: null, delayMs: 150 });
    board.place(MAP, el(ADA, 'Ada'), 100, 100);
    await new Promise((r) => setTimeout(r, 40));
    // A key being made is no change being written: Sign out says only "Signing out…".
    expect(board.writing).toBe(false);
    expect(board.end(SIGN_IN_AGAIN_LINE)).toBe(1);
    const out = await revokeAfter({ s: { token: t.token, tokenId: t.id }, minter, boards: [board], dropped: 1 }, { fetchImpl: keelFetch(keel) });
    expect(board.busy.size).toBe(0);
    expect(out.token).toBe('revoked');
    expect(out.keys).toHaveLength(1);
    expect(pinPosts(keel)).toHaveLength(0);
    expect(keel.liveKeys()).toHaveLength(0);
  });

  it('a token ended at the mint, the page ending the board then: the act waiting for its key counts as dropped', async () => {
    let counted = -1;
    // The page's answer to the 401, as the app's endSession gives it: the board ended at once.
    const { keel, t, board, idle } = setup({ onEnded: (b) => (counted = b.end(SIGN_IN_AGAIN_LINE)) });
    keel.endToken(t.token);
    board.place(MAP, el(ADA, 'Ada'), 100, 100);
    await idle();
    expect(counted).toBe(1);
    expect(board.busy.size).toBe(0);
    expect(pinPosts(keel)).toHaveLength(0);
  });

  it('a token ended mid-board (a 401 at the mint): the page is told once, and the act is dropped', async () => {
    const { keel, t, board, idle, ended } = setup();
    keel.endToken(t.token);
    board.place(MAP, el(ADA, 'Ada'), 100, 100);
    await idle();
    expect(ended).toHaveBeenCalledTimes(1);
    expect(board.busy.size).toBe(0);
    expect(pinPosts(keel)).toHaveLength(0);
  });
});
