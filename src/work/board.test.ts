import { describe, expect, it } from 'vitest';
import { keelFetch, playedKeel } from '../../walk/keel.mjs';
import { NOT_CONFIRMED_LINE, PIN_ASK_LINE, PIN_WRONG_LINE, elsewhereWords, goneWords } from '../core/board';
import { seqOf, WorldStore } from '../core/store';
import { ReadQueue } from '../net/api';
import { LostAnswer, WriteClient, writeFetch } from '../net/write';
import { Board } from './board';

const W = '0195e000-0000-7000-8000-000000000001';
const MAP = '0195e000-0000-7000-8000-000000000002';
const ADA = '0195e000-0000-7000-8000-000000000003';
const BEN = '0195e000-0000-7000-8000-000000000004';
const OWNER = 'ow_w_owner000000000000000000000000';
const BASE = 'https://www.onlyworlds.com/api/v2';

function setup({ pin = null as string | null, worldPin = null as string | null } = {}) {
  const keel = playedKeel({
    worlds: [{ id: W, name: 'Board world', pin: worldPin, rows: { map: [{ id: MAP, name: 'Plan', width: 2000, height: 2000 }], character: [{ id: ADA, name: 'Ada' }, { id: BEN, name: 'Ben' }] } }],
    keys: { [OWNER]: { world: W, scope: 'write', kind: 'owner', role: 'owner', account: 'acc-owner' } },
  });
  const client = new WriteClient({ key: OWNER, pin, queue: new ReadQueue(), baseUrl: BASE, fetch: keelFetch(keel), timeoutMs: 2000 });
  const store = new WorldStore();
  store.put('map', keel.rows(W, 'map'));
  store.put('character', keel.rows(W, 'character'));
  const world = { store, pinCounts: new Map<string, number>([[MAP, 0]]), elements: new Map<string, unknown>(), meta: { counts: { types: { pin: 0, map: 1 } as Record<string, unknown> } } };
  const board = new Board(client, world);
  board.open();
  const idle = async () => {
    for (let i = 0; i < 200 && board.unconfirmed; i++) await new Promise((r) => setTimeout(r, 5));
  };
  return { keel, client, store, world, board, idle };
}

describe('the write fetch', () => {
  it('a 429 of the PIN wall comes back at once, never waited out or sent again', async () => {
    let calls = 0;
    const f = writeFetch({ fetch: async () => (calls++, new Response(JSON.stringify({ error: { code: 'rate_limited', param: 'API-Pin' } }), { status: 429, headers: { 'retry-after': '900' } })) });
    const res = await f('https://x/api/v2/pin/', { method: 'POST', body: '{}' });
    expect(res.status).toBe(429);
    expect(calls).toBe(1);
  });
  it('a 429 of the budget is waited out and sent again', async () => {
    let calls = 0;
    const waits: number[] = [];
    const f = writeFetch({ onWait: (n) => waits.push(n), fetch: async () => (++calls === 1 ? new Response('{}', { status: 429, headers: { 'retry-after': '1' } }) : new Response('{"ok":1}', { status: 200 })) });
    const res = await f('https://x/api/v2/pin/', { method: 'POST', body: '{}' });
    expect(res.status).toBe(200);
    expect(calls).toBe(2);
    expect(waits).toEqual([1, 0]);
  });
  it('a second send under one Idempotency-Key sends the first bytes', async () => {
    const sent: unknown[] = [];
    const f = writeFetch({ fetch: async (_i, init) => (sent.push(init?.body), new Response('{}', { status: 201 })) });
    await f('https://x', { method: 'POST', headers: { 'Idempotency-Key': 'k1' }, body: '{"a":1,"b":2}' });
    await f('https://x', { method: 'POST', headers: { 'Idempotency-Key': 'k1' }, body: '{"b":2,"a":1}' });
    expect(sent).toEqual(['{"a":1,"b":2}', '{"a":1,"b":2}']);
  });
  it('takes no page signal: a caller’s abort never stops a write', async () => {
    const f = writeFetch({ fetch: async (_i, init) => (expect(init?.signal).toBeDefined(), new Response('{}', { status: 200 })) });
    const page = new AbortController();
    page.abort();
    const res = await f('https://x', { method: 'PATCH', body: '{}', signal: page.signal });
    expect(res.status).toBe(200);
  });
  it('an answer past the time limit is lost', async () => {
    const c = new WriteClient({ key: OWNER, pin: null, queue: new ReadQueue(), baseUrl: BASE, timeoutMs: 50, fetch: (_i, init) => new Promise((_r, rej) => init?.signal?.addEventListener('abort', () => rej(init.signal!.reason))) });
    await expect(c.get('pin', ADA)).rejects.toBeInstanceOf(LostAnswer);
  });
});

describe('the board’s writes against the played keel', () => {
  it('a place lands: the store, the counts, ownSeq and Undo learn it', async () => {
    const { board, store, world, idle } = setup();
    const id = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 200);
    expect(board.busy.has(id)).toBe(true);
    await idle();
    expect(store.get(id)?.x).toBe(100);
    expect(board.ownSeq.get(id)).toBe(seqOf(store.get(id)));
    expect(world.pinCounts.get(MAP)).toBe(1);
    expect(board.undoTop).toMatchObject({ act: 'place', name: 'Ada' });
    expect(board.drafts.size).toBe(0);
  });

  it('a move sends the seq read, and a 412 shows the Pin as it is now', async () => {
    const { board, store, keel, idle } = setup();
    const id = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 200);
    await idle();
    keel.patchDirect(W, 'pin', id, { x: 900, y: 900 }); // a second hand
    board.move(id, 300, 300);
    await idle();
    expect(store.get(id)?.x).toBe(900);
    expect(board.status).toBe(elsewhereWords('Ada'));
    expect(board.undo.entries().some((e) => e.pin === id)).toBe(false);
  });

  it('place, move, undo the move, undo the place: the Pin leaves the world, no false 412', async () => {
    const { board, store, keel, idle } = setup();
    const id = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 200);
    await idle();
    board.move(id, 300, 300);
    await idle();
    expect(board.undoLast()).toBe(true);
    await idle();
    expect(store.get(id)?.x).toBe(100);
    expect(board.undoLast()).toBe(true);
    await idle();
    expect(board.status).toBeNull();
    expect(keel.row(W, 'pin', id)).toBeNull();
    expect(store.has(id)).toBe(false);
  });

  it('undo refuses without sending when someone wrote since', async () => {
    const { board, keel, store, idle } = setup();
    const id = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 200);
    await idle();
    store.put('pin', [keel.patchDirect(W, 'pin', id, { x: 5 })]);
    const before = keel.writes.length;
    expect(board.undoLast()).toBe(false);
    expect(keel.writes.length).toBe(before);
    expect(board.status).toBe(elsewhereWords('Ada', true));
  });

  it('a take out of a Pin deleted elsewhere: gone, and said', async () => {
    const { board, keel, store, idle } = setup();
    const id = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 200);
    await idle();
    keel.deleteDirect(W, 'pin', id);
    board.takeOut(id);
    await idle();
    expect(store.has(id)).toBe(false);
    expect(board.status).toBe(goneWords('Ada'));
  });

  it('a lost create is settled by the read: one Pin, not two', async () => {
    const { board, keel, store, idle } = setup();
    keel.fault({ on: (r) => r.m === 'POST', then: 'lose' });
    const id = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 200);
    await idle();
    expect(keel.rows(W, 'pin')).toHaveLength(1);
    expect(store.get(id)).toBeDefined();
    expect(board.undoTop?.act).toBe('place');
  });

  it('a lost create answered 404, then idempotency_in_flight, then landed: the resend sends the first bytes', async () => {
    const { board, keel, idle } = setup();
    keel.fault({ on: (r) => r.m === 'POST', then: 'drop' });
    let resend = 0;
    keel.fault({ on: (r) => r.m === 'POST' && ++resend === 1, then: { status: 409, headers: { 'content-type': 'application/json', 'retry-after': '1' }, body: JSON.stringify({ error: { code: 'idempotency_in_flight' } }) } });
    const id = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 200);
    await idle();
    const posts = keel.log.filter((r) => r.m === 'POST');
    expect(posts.length).toBe(3);
    expect(new Set(posts.map((p) => p.body)).size).toBe(1);
    expect(new Set(posts.map((p) => p.idem)).size).toBe(1);
    expect(keel.row(W, 'pin', id)).not.toBeNull();
  }, 10_000);

  it('a lost move that landed counts as landed: the undo of the place below it is not refused', async () => {
    const { board, keel, store, idle } = setup();
    const id = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 200);
    await idle();
    keel.fault({ on: (r) => r.m === 'PATCH', then: 'lose' });
    board.move(id, 400, 400);
    await idle();
    expect(board.status).toBeNull();
    expect(store.get(id)?.x).toBe(400);
    board.undoLast(); // the move
    await idle();
    board.undoLast(); // the place
    await idle();
    expect(board.status).toBeNull();
    expect(keel.row(W, 'pin', id)).toBeNull();
  });

  it('a lost patch that did not land: said, drawn as found', async () => {
    const { board, keel, store, idle } = setup();
    const id = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 200);
    await idle();
    keel.fault({ on: (r) => r.m === 'PATCH', then: 'drop' });
    board.move(id, 400, 400);
    await idle();
    expect(board.status).toBe(NOT_CONFIRMED_LINE);
    expect(store.get(id)?.x).toBe(100);
  });

  it('an owner key with no PIN on a world with one: the act is held, the PIN checked once, the same act sent again', async () => {
    const { board, keel, store, idle } = setup({ worldPin: '4321' });
    const id = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 200);
    await idle();
    expect(board.ask?.text).toBe(PIN_ASK_LINE);
    expect(board.busy.has(id)).toBe(true);
    expect(keel.counted).toBe(0); // the missing PIN is not counted
    await board.submitPin('1111');
    expect(board.ask?.error).toBe(PIN_WRONG_LINE);
    expect(keel.counted).toBe(1);
    await board.submitPin('1111'); // refused once: never sent again
    expect(keel.counted).toBe(1);
    await board.submitPin('4321');
    await idle();
    expect(board.ask).toBeNull();
    expect(store.get(id)?.x).toBe(100);
    const posts = keel.log.filter((r) => r.m === 'POST');
    expect(posts.length).toBe(2);
    expect(posts[0].body).toBe(posts[1].body);
    expect(keel.log.filter((r) => r.path === '/me/').length).toBe(2);
  });

  it('a New map is made with its size and lands in the store and the counts', async () => {
    const { board, store, world, keel } = setup();
    const got = await board.makeMap('Harbour', 2000);
    expect('row' in got).toBe(true);
    if (!('row' in got)) return;
    expect(keel.row(W, 'map', got.row.id)).toMatchObject({ name: 'Harbour', width: 2000, height: 2000 });
    expect(store.typeOf(got.row.id)).toBe('map');
    expect(world.pinCounts.get(got.row.id)).toBe(0);
    expect(world.meta.counts.types.map).toBe(2);
  });
});
