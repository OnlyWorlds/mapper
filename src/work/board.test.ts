import { describe, expect, it } from 'vitest';
import { keelFetch, playedKeel } from '../../walk/keel.mjs';
import { formAsk, NOT_CONFIRMED_LINE, NOT_CONFIRMED_UNREAD_LINE, PIN_ASK_LINE, PIN_PERSON_ASK_LINE, PIN_WRONG_LINE, elsewhereWords, goneWords } from '../core/board';
import { seqOf, WorldStore } from '../core/store';
import { ReadQueue } from '../net/api';
import { LostAnswer, WriteClient, writeFetch } from '../net/write';
import { Board, type BoardOptions } from './board';

const W = '0195e000-0000-7000-8000-000000000001';
const MAP = '0195e000-0000-7000-8000-000000000002';
const ADA = '0195e000-0000-7000-8000-000000000003';
const BEN = '0195e000-0000-7000-8000-000000000004';
const OWNER = 'ow_w_owner000000000000000000000000';
const BASE = 'https://www.onlyworlds.com/api/v2';

function setup({ pin = null as string | null, worldPin = null as string | null, wrap = (f: typeof fetch) => f, opts = {} as BoardOptions } = {}) {
  const keel = playedKeel({
    worlds: [{ id: W, name: 'Board world', pin: worldPin, rows: { map: [{ id: MAP, name: 'Plan', width: 2000, height: 2000 }], character: [{ id: ADA, name: 'Ada' }, { id: BEN, name: 'Ben' }] } }],
    keys: { [OWNER]: { world: W, scope: 'write', kind: 'owner', role: 'owner', account: 'acc-owner' } },
  });
  const client = new WriteClient({ key: OWNER, pin, queue: new ReadQueue(), baseUrl: BASE, fetch: wrap(keelFetch(keel)), timeoutMs: 2000 });
  const store = new WorldStore();
  store.put('map', keel.rows(W, 'map'));
  store.put('character', keel.rows(W, 'character'));
  const world = { store, pinCounts: new Map<string, number>([[MAP, 0]]), elements: new Map<string, unknown>(), meta: { counts: { types: { pin: 0, map: 1 } as Record<string, unknown> } } };
  const board = new Board(client, world, { pin, ...opts });
  board.open();
  const idle = async () => {
    for (let i = 0; i < 400 && board.unconfirmed && !board.ask; i++) await new Promise((r) => setTimeout(r, 5));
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
    expect(board.status).toBe(elsewhereWords('Ada', 'taken off'));
  });

  it('a take out of a Pin deleted elsewhere: keel answers 204, and it just leaves', async () => {
    const { board, keel, store, idle } = setup();
    const id = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 200);
    await idle();
    keel.deleteDirect(W, 'pin', id);
    board.takeOut(id);
    await idle();
    expect(store.has(id)).toBe(false);
    expect(board.status).toBeNull();
  });

  it('a move of a Pin deleted elsewhere: keel answers 404, gone, and said', async () => {
    const { board, keel, store, idle } = setup();
    const id = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 200);
    await idle();
    keel.deleteDirect(W, 'pin', id);
    board.move(id, 300, 300);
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

describe('round two: the seq seen, the PIN kept refused, a gateway, a create settled later, a word kept', () => {
  it('a queued move sends the seq the person saw; another hand read in since is never overwritten', async () => {
    let gate: (() => void) | null = null;
    let holdNext = false;
    const wrap = (f: typeof fetch) => (async (i: RequestInfo | URL, init?: RequestInit) => {
      if (holdNext && init?.method === 'PATCH') {
        holdNext = false;
        await new Promise<void>((r) => (gate = r));
      }
      return f(i, init);
    }) as typeof fetch;
    const { board, store, keel, idle } = setup({ wrap });
    const a = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    const b = board.place(MAP, { id: BEN, type: 'character', name: 'Ben' }, 200, 200);
    await idle();
    holdNext = true;
    board.move(a, 150, 150);
    await new Promise((r) => setTimeout(r, 20));
    board.move(b, 300, 300, board.seen(b));
    const other = keel.patchDirect(W, 'pin', b, { x: 1500, y: 1500 });
    store.put('pin', [other]);
    gate!();
    await idle();
    expect(keel.log.filter((r) => r.m === 'PATCH' && r.path.includes(b))).toHaveLength(0);
    expect(keel.row(W, 'pin', b)?.x).toBe(1500);
    expect(board.status).toBe(elsewhereWords('Ben'));
  });

  it('a take out sends the seq seen at its press', async () => {
    let gate: (() => void) | null = null;
    let holdNext = false;
    const wrap = (f: typeof fetch) => (async (i: RequestInfo | URL, init?: RequestInit) => {
      if (holdNext && init?.method === 'PATCH') {
        holdNext = false;
        await new Promise<void>((r) => (gate = r));
      }
      return f(i, init);
    }) as typeof fetch;
    const { board, store, keel, idle } = setup({ wrap });
    const a = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    const b = board.place(MAP, { id: BEN, type: 'character', name: 'Ben' }, 200, 200);
    await idle();
    holdNext = true;
    board.move(a, 150, 150);
    await new Promise((r) => setTimeout(r, 20));
    board.takeOut(b);
    store.put('pin', [keel.patchDirect(W, 'pin', b, { x: 1500 })]);
    gate!();
    await idle();
    expect(keel.log.filter((r) => r.m === 'DELETE')).toHaveLength(0);
    expect(keel.row(W, 'pin', b)).not.toBeNull();
    expect(board.status).toBe(elsewhereWords('Ben', 'taken off'));
  });

  it('a PIN the board was built with and keel refused is never sent again, and the page forgets it', async () => {
    const forgot: (string | null)[] = [];
    const { board, keel } = setup({ pin: '1111', worldPin: '4321', opts: { onPin: (p) => forgot.push(p) } });
    board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    for (let i = 0; i < 100 && !board.ask; i++) await new Promise((r) => setTimeout(r, 5));
    expect(board.ask?.error).toBe(PIN_WRONG_LINE);
    const counted = keel.counted;
    await board.submitPin('1111');
    expect(keel.counted).toBe(counted);
    expect(forgot).toEqual([null]);
  });

  it('a refused set shared with the key form: a PIN refused there is never sent by the board', async () => {
    const refused = new Set(['9999']);
    const { board, keel } = setup({ worldPin: '4321', opts: { refused } });
    board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    for (let i = 0; i < 100 && !board.ask; i++) await new Promise((r) => setTimeout(r, 5));
    await board.submitPin('9999');
    expect(board.ask?.error).toBe(PIN_WRONG_LINE);
    expect(keel.log.filter((r) => r.path === '/me/')).toHaveLength(0);
  });

  it('a co-builder is asked for their own PIN, in B9’s words', async () => {
    const { board } = setup({ pin: '1111', worldPin: '4321', opts: { person: true } });
    board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    for (let i = 0; i < 100 && !board.ask; i++) await new Promise((r) => setTimeout(r, 5));
    expect(board.ask?.text).toBe(PIN_PERSON_ASK_LINE);
  });

  it('a 504 on a create that landed is settled by a read: one Pin, never a second', async () => {
    let first = true;
    const wrap = (f: typeof fetch) => (async (i: RequestInfo | URL, init?: RequestInit) => {
      const res = await f(i, init);
      if (first && init?.method === 'POST') {
        first = false;
        return new Response('<html>504 Gateway Time-out</html>', { status: 504 });
      }
      return res;
    }) as typeof fetch;
    const { board, keel, store, idle } = setup({ wrap });
    const id = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    await idle();
    expect(store.has(id)).toBe(true);
    expect(board.status).toBeNull();
    expect(keel.rows(W, 'pin').filter((p) => p.element_id === ADA)).toHaveLength(1);
  });

  it('a 502 on a patch that landed is settled by a read: counted as landed, no false 412 next', async () => {
    let once = true;
    const wrap = (f: typeof fetch) => (async (i: RequestInfo | URL, init?: RequestInit) => {
      const res = await f(i, init);
      if (once && init?.method === 'PATCH') {
        once = false;
        return new Response('<html>502</html>', { status: 502 });
      }
      return res;
    }) as typeof fetch;
    const { board, store, idle } = setup({ wrap });
    const id = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    await idle();
    board.move(id, 400, 400);
    await idle();
    expect(board.status).toBeNull();
    board.move(id, 500, 500);
    await idle();
    expect(board.status).toBeNull();
    expect(store.get(id)?.x).toBe(500);
  });

  it('a lost create whose read is lost too stays drawn as saving, and Try again settles it once', async () => {
    let down = true;
    const wrap = (f: typeof fetch) => (async (i: RequestInfo | URL, init?: RequestInit) => {
      const res = await f(i, init);
      if (down) throw new TypeError('Failed to fetch');
      return res;
    }) as typeof fetch;
    const { board, keel, store, idle } = setup({ wrap });
    const id = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    for (let i = 0; i < 200 && !board.status; i++) await new Promise((r) => setTimeout(r, 5));
    expect(board.busy.has(id)).toBe(true);
    expect(board.drafts.has(id)).toBe(true);
    expect(board.statusRetry).toBe(true);
    expect(board.unconfirmed).toBe(true);
    down = false;
    board.retry();
    await idle();
    expect(store.has(id)).toBe(true);
    expect(board.busy.has(id)).toBe(false);
    expect(keel.rows(W, 'pin').filter((p) => p.element_id === ADA)).toHaveLength(1);
    expect(keel.log.filter((r) => r.m === 'POST')).toHaveLength(1);
  });

  it('a lost patch whose read is lost too says the map could not be read again', async () => {
    let down = false;
    const wrap = (f: typeof fetch) => (async (i: RequestInfo | URL, init?: RequestInit) => {
      if (down) throw new TypeError('Failed to fetch');
      return f(i, init);
    }) as typeof fetch;
    const { board, idle } = setup({ wrap });
    const id = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    await idle();
    down = true;
    board.move(id, 300, 300);
    await idle();
    expect(board.status).toBe(NOT_CONFIRMED_UNREAD_LINE);
  });

  it('a New map whose answer and read are lost keeps its id, key and bytes: pressed again, one Map', async () => {
    let down = true;
    const wrap = (f: typeof fetch) => (async (i: RequestInfo | URL, init?: RequestInit) => {
      const res = await f(i, init);
      if (down) throw new TypeError('Failed to fetch');
      return res;
    }) as typeof fetch;
    const { board, keel } = setup({ wrap });
    const first = await board.makeMap('Harbour', 2000);
    expect('attempt' in first && first.attempt).toBeTruthy();
    down = false;
    const again = await board.makeMap('Harbour', 2000, 'attempt' in first ? first.attempt : undefined);
    expect('row' in again).toBe(true);
    expect(keel.rows(W, 'map').filter((m) => m.name === 'Harbour')).toHaveLength(1);
    expect(keel.log.filter((r) => r.m === 'POST')).toHaveLength(1);
  });

  it('a New map on a world with a PIN is never held: the PIN is asked, then the same create is sent again', async () => {
    const { board, keel } = setup({ worldPin: '4321' });
    const first = await board.makeMap('Harbour', 2000);
    expect('pin' in first).toBe(true);
    if (!('pin' in first)) return;
    expect(first.pin.text).toBe(PIN_ASK_LINE);
    await new Promise((r) => setTimeout(r, 0));
    expect(board.unconfirmed).toBe(false);
    expect(board.ask).toBeNull();
    expect(await board.checkPin('1111')).toBe(PIN_WRONG_LINE);
    expect(await board.checkPin('4321')).toBeNull();
    const again = await board.makeMap('Harbour', 2000, first.attempt, 'send');
    expect('row' in again).toBe(true);
    const posts = keel.log.filter((r) => r.m === 'POST');
    expect(posts).toHaveLength(2);
    expect(posts[0].body).toBe(posts[1].body);
    expect(posts[0].idem).toBe(posts[1].idem);
    expect(keel.rows(W, 'map').filter((m) => m.name === 'Harbour')).toHaveLength(1);
    expect(keel.counted).toBe(1);
  });

  it('a New map behind a Pin act held for the PIN waits its turn: answering sends the held act, then the Map', async () => {
    const { board, keel, idle } = setup({ worldPin: '4321' });
    board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    for (let i = 0; i < 200 && !board.ask; i++) await new Promise((r) => setTimeout(r, 5));
    const made = board.makeMap('Harbour', 2000);
    expect(board.waitingForPin).toBe(true);
    expect(board.pending()).toMatchObject({ forPin: 2, queued: 0 });
    await board.submitPin('4321');
    const got = await made;
    await idle();
    expect('row' in got).toBe(true);
    const paths = keel.log.filter((r) => r.m === 'POST' && r.pin === '4321').map((r) => r.path);
    expect(paths).toEqual(['/pin/', '/map/']);
  });

  it('New map pressed while a Pin write is on the wire that then meets the PIN: the board’s ask is there for the form (gate 3 P8)', async () => {
    let gate: (() => void) | null = null;
    const wrap = (f: typeof fetch) => (async (i: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST' && gate === null) await new Promise<void>((r) => (gate = r));
      return f(i, init);
    }) as typeof fetch;
    const { board, keel } = setup({ worldPin: '4321', wrap });
    board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    await new Promise((r) => setTimeout(r, 20));
    expect(board.waitingForPin).toBe(false); // what the form sees at its submit
    let settled = false;
    const made = board.makeMap('Quay', 2000).then((got) => ((settled = true), got));
    const seen: (string | null)[] = [];
    const off = board.on(() => seen.push(formAsk(null, board.ask)?.ask.text ?? null));
    gate!();
    for (let i = 0; i < 200 && !board.ask; i++) await new Promise((r) => setTimeout(r, 5));
    expect(settled).toBe(false);
    expect(seen).toContain(PIN_ASK_LINE);
    await board.submitPin('4321');
    const got = await made;
    off();
    expect('row' in got).toBe(true);
    expect(keel.log.filter((r) => r.m === 'POST' && r.pin === '4321').map((r) => r.path)).toEqual(['/pin/', '/map/']);
  });

  /**
   * An unsettled create on the queue behind an act held for the PIN (gate 3 R3's own case): Ada's
   * create lost twice; Ben's create on the wire for 300 ms, then "Incorrect PIN"; a third act
   * enqueued meanwhile puts Ada's settle (lost again first) on the queue behind Ben's.
   */
  async function unsettledQueuedBehindHeld() {
    const s = setup({ worldPin: '4321', pin: '4321' });
    s.keel.fault({ on: (r) => r.m === 'POST', then: 'lose' });
    s.keel.fault({ on: (r) => r.m === 'GET' && r.path.startsWith('/pin/'), then: 'drop' });
    const a = s.board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    for (let i = 0; i < 200 && !s.board.statusRetry; i++) await new Promise((r) => setTimeout(r, 5));
    expect(s.board.pending().unsettled).toBe(1);
    s.keel.fault({ on: (r) => r.m === 'GET' && r.path.startsWith('/pin/'), then: 'drop' });
    s.keel.fault({ on: (r) => r.m === 'POST', then: { status: 401, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: { code: 'invalid_credentials', param: 'API-Pin', message: 'Incorrect PIN.' } }), delayMs: 300 } });
    s.board.place(MAP, { id: BEN, type: 'character', name: 'Ben' }, 200, 200);
    for (let i = 0; i < 200 && !s.board.pending().inFlight; i++) await new Promise((r) => setTimeout(r, 1));
    await new Promise((r) => setTimeout(r, 30));
    s.board.place(MAP, { id: BEN, type: 'character', name: 'Ben' }, 300, 300);
    // Ada's settle is on the queue now, not waiting apart.
    expect(s.board.pending()).toEqual({ inFlight: true, forPin: 0, queued: 1, unsettled: 1 });
    for (let i = 0; i < 400 && !s.board.ask; i++) await new Promise((r) => setTimeout(r, 5));
    expect(s.board.pending()).toEqual({ inFlight: false, forPin: 2, queued: 0, unsettled: 1 });
    return { ...s, a };
  }

  it('Leave that lands back on the same world keeps a working board: an unsettled create on the queue kept once with Try again, the dropped acts said (gate 3 R3, R6)', async () => {
    const { board, keel, a } = await unsettledQueuedBehindHeld();
    board.abandon();
    expect(board.busy.has(a)).toBe(true);
    expect(board.pending()).toEqual({ inFlight: false, forPin: 0, queued: 0, unsettled: 1 });
    expect(board.status).toBe('2 changes were not saved: you chose to leave before they were sent.');
    expect(board.statusRetry).toBe(true);
    // A second Leave on the same board, and a PIN cancel after it: still kept once.
    board.abandon();
    board.cancelPin();
    expect(board.pending().unsettled).toBe(1);
    // Nothing is sent by itself after Leave.
    const n = keel.log.length;
    await new Promise((r) => setTimeout(r, 200));
    expect(keel.log.length).toBe(n);
    board.retry();
    for (let i = 0; i < 400 && board.unconfirmed; i++) await new Promise((r) => setTimeout(r, 5));
    expect(board.busy.has(a)).toBe(false);
    expect(keel.rows(W, 'pin').filter((p) => p.element_id === ADA)).toHaveLength(1);
    expect(keel.log.filter((r) => r.m === 'POST' && r.path === '/pin/' && JSON.parse(String(r.body)).element_id === ADA)).toHaveLength(1);
  }, 30_000);

  it('pending and abandon: what is on the wire finishes, queued and held acts are dropped unsent', async () => {
    let gate: (() => void) | null = null;
    const wrap = (f: typeof fetch) => (async (i: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST' && !gate) await new Promise<void>((r) => (gate = r));
      return f(i, init);
    }) as typeof fetch;
    const { board, keel, idle } = setup({ wrap });
    const a = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    await new Promise((r) => setTimeout(r, 20));
    const b = board.place(MAP, { id: BEN, type: 'character', name: 'Ben' }, 200, 200);
    expect(board.pending()).toEqual({ inFlight: true, forPin: 0, queued: 1, unsettled: 0 });
    board.abandon();
    expect(board.busy.has(b)).toBe(false);
    gate!();
    await idle();
    expect(keel.row(W, 'pin', a)).not.toBeNull();
    expect(keel.row(W, 'pin', b)).toBeNull();
    expect(keel.log.filter((r) => r.m === 'POST')).toHaveLength(1);
  });

  it('an unsettled create is never dropped by a PIN ask cancelled (gate 2 P6)', async () => {
    const { board, keel } = setup({ worldPin: '4321', pin: '4321' });
    keel.fault({ on: (r) => r.m === 'POST', then: 'lose' });
    keel.fault({ on: (r) => r.m === 'GET' && r.path.startsWith('/pin/'), then: 'drop' });
    keel.fault({ on: (r) => r.m === 'GET' && r.path.startsWith('/pin/'), then: 'drop' });
    const a = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    for (let i = 0; i < 200 && !board.statusRetry; i++) await new Promise((r) => setTimeout(r, 5));
    keel.fault({ on: (r) => r.m === 'POST', then: { status: 401, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: { code: 'invalid_credentials', param: 'API-Pin', message: 'Incorrect PIN.' } }) } });
    board.place(MAP, { id: BEN, type: 'character', name: 'Ben' }, 200, 200);
    for (let i = 0; i < 400 && !board.ask; i++) await new Promise((r) => setTimeout(r, 5));
    board.place(MAP, { id: BEN, type: 'character', name: 'Ben' }, 300, 300);
    board.cancelPin();
    expect(board.busy.has(a)).toBe(true);
    expect(board.unconfirmed).toBe(true);
    expect(board.pending().unsettled).toBe(1);
    // The kept create keeps its Try again.
    expect(board.statusRetry).toBe(true);
  }, 30_000);

  it('a PIN cancel that keeps an unsettled create from the queue keeps its Try again (gate 3 R5)', async () => {
    const { board, a } = await unsettledQueuedBehindHeld();
    board.cancelPin();
    expect(board.busy.has(a)).toBe(true);
    expect(board.pending()).toEqual({ inFlight: false, forPin: 0, queued: 0, unsettled: 1 });
    expect(board.statusRetry).toBe(true);
  }, 30_000);

  it('Leave with nothing to drop (only an unsettled create) says no new word and keeps its Try again', async () => {
    const { board, keel } = setup();
    keel.fault({ on: (r) => r.m === 'POST', then: 'lose' });
    keel.fault({ on: (r) => r.m === 'GET' && r.path.startsWith('/pin/'), then: 'drop' });
    board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    for (let i = 0; i < 200 && !board.statusRetry; i++) await new Promise((r) => setTimeout(r, 5));
    const word = board.status;
    expect(word).toMatch(/not confirmed/);
    board.abandon();
    expect(board.status).toBe(word);
    expect(board.statusRetry).toBe(true);
    expect(board.pending().unsettled).toBe(1);
  }, 30_000);

  it('a word said while away from the board is kept when it opens again', async () => {
    let gate: (() => void) | null = null;
    const wrap = (f: typeof fetch) => (async (i: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PATCH') await new Promise<void>((r) => (gate = r));
      return f(i, init);
    }) as typeof fetch;
    const { board, keel, idle } = setup({ wrap });
    const a = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    await idle();
    board.move(a, 300, 300);
    await new Promise((r) => setTimeout(r, 20));
    board.leave();
    keel.patchDirect(W, 'pin', a, { x: 7 });
    gate!();
    await idle();
    const said = board.status;
    board.open();
    expect(said).toBe(elsewhereWords('Ada'));
    expect(board.status).toBe(said);
    board.shown();
    board.open();
    expect(board.status).toBeNull();
  });
});
