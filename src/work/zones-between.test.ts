// What may happen between two steps of an act on a region or a line: somebody else, or this page's own write
// landing late. The played server (walk/keel.mjs) carries a write out when the test says so.
import { describe, expect, it } from 'vitest';
import { keelFetch, playedKeel } from '../../walk/keel.mjs';
import { elsewhereWords, SIGN_IN_AGAIN_LINE } from '../core/board';
import { insertPoint, movePoint, moveShape, readOutline, removePoint, type Outline } from '../core/outline';
import { zoneRemoved } from '../core/outline-diff';
import { WorldStore } from '../core/store';
import type { Row } from '../core/types';
import { deleteAsk, zoneBackAlreadyWords, zoneGoneWords } from '../core/zone-words';
import { Api, ReadQueue } from '../net/api';
import { WriteClient } from '../net/write';
import { Board } from './board';
import type { ZoneEnd } from './zones';

const id = (n: number) => `0195e000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [W, MAP, OTHER, FEN, ADA, PIN, MIST, THORN, THEIRS] = [1, 2, 3, 4, 5, 6, 7, 50, 40].map(id);
const OWNER = 'ow_w_owner000000000000000000000000';
const FRAME = { w: 2000, h: 2000 };
const mk = (n: number, x: number, y: number, order: number): Row => ({ id: id(n), name: '', zone: FEN, map: MAP, x, y, order });
const SQUARE = [mk(20, 100, 100, 0), mk(21, 300, 100, 100), mk(22, 300, 300, 200), mk(23, 100, 300, 300)];
const headers = { 'content-type': 'application/json' };
const fails = (status: number, code: string) => ({ status, headers, body: JSON.stringify({ error: { code, message: 'x' } }) });
const isBulk = (r: { path: string }) => r.path.startsWith('/bulk');

function setup() {
  const keel = playedKeel({
    worlds: [{ id: W, name: 'World', rows: {
      map: [{ id: MAP, name: 'Isle', width: 2000, height: 2000 }, { id: OTHER, name: 'Far', width: 900, height: 900 }],
      character: [{ id: ADA, name: 'Ada' }], phenomenon: [{ id: MIST, name: 'Mist' }],
      zone: [{ id: FEN, name: 'The Fen', shape: 'polygon', supertype: 'Marsh', phenomena: [MIST] }],
      marker: SQUARE, pin: [{ id: PIN, name: '', map: MAP, element_type: 'character', element_id: ADA, x: 50, y: 60 }],
    } }],
    keys: { [OWNER]: { world: W, scope: 'write', kind: 'owner', role: 'owner', account: 'acc' } },
  });
  const net = { off: false };
  const answer = keelFetch(keel);
  const fetch: typeof globalThis.fetch = async (i, init) => {
    if (net.off) throw new TypeError('Failed to fetch');
    return answer(i, init);
  };
  const store = new WorldStore();
  for (const t of ['map', 'character', 'phenomenon', 'zone', 'marker', 'pin']) store.put(t, keel.rows(W, t));
  const world = { store, pinCounts: new Map([[MAP, 1]]), elements: new Map<string, unknown>(), lists: new Map<string, Row[]>([['zone', keel.rows(W, 'zone')]]), meta: { counts: { types: { pin: 1, zone: 1, marker: 4 } as Record<string, unknown> } } };
  const queue = new ReadQueue();
  const board = new Board(new WriteClient({ key: OWNER, pin: null, queue, baseUrl: 'https://www.onlyworlds.com/api/v2', fetch, timeoutMs: 2000 }), world);
  board.open();
  const idle = () => board.idle();
  const here = (zone = FEN): Outline => readOutline(store.get(zone)!, store.onMap('marker', MAP), MAP);
  const there = (zone = FEN) => (keel.row(W, 'zone', zone) ? readOutline(keel.row(W, 'zone', zone)!, keel.rows(W, 'marker'), MAP).points.map((p) => [p.x, p.y]) : null);
  const ask = () => zoneRemoved(keel.row(W, 'zone', FEN)!, keel.rows(W, 'marker').filter((m) => m.zone === FEN), MAP).difference;
  /** Somebody else's row, straight into the world. */
  const put = (type: string, row: { id: string } & Record<string, unknown>) => {
    keel.worlds.get(W)!.rows.get(type)!.set(row.id, { type, change_seq: 1, ...row });
    keel.patchDirect(W, type, row.id, {});
  };
  const point = (o: object = {}) => put('marker', { id: THEIRS, name: 'Ben point', zone: FEN, map: MAP, x: 650, y: 650, order: 150, ...o });
  /** What the page reads before it asks (net/api.ts, backlinks). */
  const links = () => new Api({ world: W, key: OWNER, fetch }).backlinks('zone', FEN).then((l) => l.filter((r) => r.type !== 'marker'));
  const undo = async () => (board.undoLast(), idle());
  const redo = async () => (board.redoLast(), idle());
  const sent = () => keel.log.filter((r) => r.m !== 'GET').map((r) => `${r.m} ${r.path.split('/')[1]}`);
  /** The answer that matters is lost, and the page is cut off from then on. */
  const cutOff = (on: (r: { m: string; path: string }) => boolean, then: 'lose' | 'drop') => {
    let cut = false;
    keel.fault({ on: (r) => on(r) && (cut = true), then });
    keel.fault({ on: (r) => cut && r.m === 'GET', then: () => ((net.off = true), fails(503, 'unavailable')) });
  };
  const again = async () => {
    net.off = false;
    keel.clearFaults();
    board.retry();
    await idle();
  };
  return { keel, net, queue, store, board, idle, here, there, ask, put, point, links, undo, redo, sent, cutOff, again };
}
type S = ReturnType<typeof setup>;

const POINTS: [number, number][] = [[500, 500], [700, 500], [600, 700]];
const drawing = (points = POINTS, shape: 'polygon' | 'line' = 'polygon', from = 51): Outline => ({ zone: THORN, map: MAP, shape, word: shape, points: points.map(([x, y], i) => ({ id: id(from + i), x, y, order: null, row: null })) });
const thorn = (s: S, onEnd?: (e: ZoneEnd) => void) => s.board.zones.draw(drawing(), { name: 'Thorn' }, onEnd);
const marker = (s: S, n: number) => s.keel.row(W, 'marker', id(n));

describe('a region other people have used is not taken from under them', () => {
  it('by the undo of its drawing: a point of theirs on it, here or on another map', async () => {
    for (const map of [MAP, OTHER]) {
      const s = setup();
      thorn(s);
      await s.idle();
      s.point({ zone: THORN, map });
      await s.undo();
      expect(s.board.status).toBe(elsewhereWords('Thorn', 'undone'));
      expect([marker(s, 40)!.zone, s.there(THORN)!.length, s.sent().filter((x) => x.startsWith('DELETE'))]).toEqual([THORN, map === MAP ? 4 : 3, []]);
      expect(s.board.undoTop).toBeNull();
    }
  });

  it('by the redo of its delete', async () => {
    const s = setup();
    s.board.zones.remove(FEN, MAP, s.ask());
    await s.idle();
    await s.undo();
    s.point({ map: OTHER });
    await s.redo();
    expect([!!s.keel.row(W, 'zone', FEN), marker(s, 40)!.zone, s.there()!.length]).toEqual([true, FEN, 4]);
  });

  it('nor by an undo when an element links to it since: said, with the way that asks first', async () => {
    const s = setup();
    thorn(s);
    await s.idle();
    s.put('location', { id: id(60), name: 'Inn', zone: THORN });
    await s.undo();
    expect(s.board.status).toBe('Thorn was not undone: 1 element links to it now. Press Delete on its card to see what goes with it.');
    expect([s.keel.row(W, 'location', id(60))!.zone, s.there(THORN)!.length]).toEqual([THORN, 3]);
  });

  it('nor half way: a point put on it while its own points go keeps the region', async () => {
    const s = setup();
    let n = 0;
    s.keel.fault({ on: (r) => r.m === 'DELETE' && ++n === 2, then: () => (s.point(), null) });
    s.board.zones.remove(FEN, MAP, s.ask());
    await s.idle();
    expect([marker(s, 40)!.zone, !!s.keel.row(W, 'zone', FEN)]).toEqual([FEN, true]);
    expect(s.board.status).toBe('Someone changed The Fen while you were deleting it, so the rest was not sent. It is shown as it is now. The 4 points it had are gone from the world.');
    await s.undo();
    expect(s.there()).toHaveLength(5);
  });
});

it('a point somebody has written on is not taken out with its text', async () => {
  const s = setup();
  s.keel.patchDirect(W, 'marker', id(21), { name: 'The old gate', description: 'three pages' });
  s.board.zones.outline(s.here(), removePoint(s.here(), id(21)));
  await s.idle();
  expect([s.sent(), marker(s, 21)!.description, s.board.status]).toEqual([[], 'three pages', elsewhereWords('The Fen')]);
});

describe('this page’s own change landing late is not somebody else’s', () => {
  /** The nth change is held up; it lands right before it is sent again. */
  const slow = (s: S, nth: number) => {
    let n = 0;
    s.keel.fault({ on: (r) => r.m === 'PATCH' && ++n === nth, then: 'late' });
    s.keel.fault({ on: (r) => r.m === 'PATCH' && n >= nth, then: () => (s.keel.land(), null) });
  };
  it('a rename is saved, nothing is blamed, and Undo has it', async () => {
    const s = setup();
    slow(s, 1);
    s.board.zones.fields(FEN, MAP, { name: 'Fenmere' }, 'name');
    await s.idle();
    expect([s.board.status, s.keel.row(W, 'zone', FEN)!.name, s.board.undoTop?.zone?.what]).toEqual([null, 'Fenmere', 'name']);
    await s.undo();
    expect(s.keel.row(W, 'zone', FEN)!.name).toBe('The Fen');
  });
  it('an outline goes on to its end, and so does its undo', async () => {
    const s = setup();
    const was = s.there();
    slow(s, 2);
    s.board.zones.outline(s.here(), moveShape(s.here(), { x: 10, y: 0 }, FRAME));
    await s.idle();
    expect([s.board.status, s.there()]).toEqual([null, was!.map(([x, y]) => [x + 10, y])]);
    slow(s, 1);
    await s.undo();
    expect([s.board.status, s.there()]).toEqual([null, was]);
  });
});

describe('a new region is saved only when all of it is there', () => {
  async function waiting() {
    const s = setup();
    const ends: ZoneEnd[] = [];
    s.cutOff(isBulk, 'lose');
    thorn(s, (e) => ends.push(e));
    await s.idle();
    expect(ends).toEqual(['waits']);
    return { ...s, ends };
  }
  it('its Zone deleted before Try again: said, and none is made with no points', async () => {
    const s = await waiting();
    s.keel.deleteDirect(W, 'zone', THORN);
    await s.again();
    expect([s.board.status, s.keel.row(W, 'zone', THORN), s.board.saves, s.board.undoTop, s.ends]).toEqual([zoneGoneWords('Thorn'), null, 0, null, ['waits', 'not']]);
  });
  it('the form come back with it can add it again, whatever of it was deleted', async () => {
    for (const alone of [true, false]) {
      const s = await waiting();
      if (!alone) for (const n of [51, 52, 53]) s.keel.deleteDirect(W, 'marker', id(n));
      s.keel.deleteDirect(W, 'zone', THORN);
      await s.again();
      thorn(s);
      await s.idle();
      expect([s.board.status, s.there(THORN)], String(alone)).toEqual([null, POINTS]);
      // The points of the first try, on no region since its Zone went, went with it.
      expect(s.keel.rows(W, 'marker'), String(alone)).toHaveLength(7);
      await s.undo();
      expect([s.board.status, s.keel.row(W, 'zone', THORN)]).toEqual([null, null]);
    }
  });
  it('added again after its Zone alone was deleted: a point of the first try that somebody has used since is theirs', async () => {
    const s = await waiting();
    s.keel.deleteDirect(W, 'zone', THORN);
    await s.again();
    let n = 0;
    s.keel.fault({ on: (r) => isBulk(r) && ++n === 2, then: () => (s.keel.patchDirect(W, 'marker', id(52), { description: 'three pages' }), null) });
    thorn(s);
    await s.idle();
    expect([s.board.status, s.there(THORN), marker(s, 51), marker(s, 52)?.description, marker(s, 53)]).toEqual([null, POINTS, null, 'three pages', null]);
  });
  // Before Add is pressed again, so the page has read it: G1 of the third outside read.
  it.each([
    ['text', { description: 'three pages' }], ['a name', { name: 'The old gate' }], ['another place', { x: 9 }],
    ['another map', { map: OTHER }], ['another region', { zone: FEN }],
  ])('added again once somebody has given a point of the first try %s: the drawing goes in whole, and that point stays as it is', async (_, theirs) => {
    const s = await waiting();
    s.keel.deleteDirect(W, 'zone', THORN);
    await s.again();
    s.keel.patchDirect(W, 'marker', id(52), theirs);
    const was = marker(s, 52);
    thorn(s);
    await s.idle();
    expect([s.board.status, s.there(THORN), marker(s, 51), marker(s, 52), marker(s, 53)]).toEqual([null, POINTS, null, was, null]);
  });
  it('all of it deleted: it is not made again', async () => {
    const s = await waiting();
    for (const n of [51, 52, 53]) s.keel.deleteDirect(W, 'marker', id(n));
    s.keel.deleteDirect(W, 'zone', THORN);
    await s.again();
    expect([s.board.status, s.keel.row(W, 'zone', THORN), marker(s, 51)]).toEqual([zoneGoneWords('Thorn'), null, null]);
  });
  it('one of its points deleted: shown as it is, counted from the last read, and Undo takes back the rest', async () => {
    const s = await waiting();
    s.keel.deleteDirect(W, 'marker', id(52));
    await s.again();
    expect(s.board.status).toBe('Thorn was changed somewhere else since it was sent. It is shown as it is now. In the world from your change: 2 of 3 new points.');
    expect([s.there(THORN), s.board.saves]).toEqual([[[500, 500], [600, 700]], 0]);
    await s.undo();
    expect([s.keel.row(W, 'zone', THORN), marker(s, 51)]).toEqual([null, null]);
  });
  it('its map deleted: said, never counted as saved', async () => {
    const s = await waiting();
    s.keel.deleteDirect(W, 'map', MAP);
    await s.again();
    expect([s.board.status, s.board.saves]).toEqual(['Thorn is in the world, and this map no longer is: someone deleted it. Go back to the world’s maps.', 0]);
  });
  it('an answer that is not the server’s to a second batch is no save: it is looked for, and sent', async () => {
    const s = setup();
    let n = 0;
    s.keel.fault({ on: (r) => isBulk(r) && ++n === 2, then: { status: 200, headers, body: '{}' } });
    const many = Array.from({ length: 1200 }, (_, i) => [i, i % 2] as [number, number]);
    s.board.zones.draw(drawing(many, 'line', 5000), { name: 'Road' });
    await s.idle();
    expect([s.board.status, s.there(THORN)!.length]).toEqual([null, 1200]);
  }, 20_000);
  it('over 999 points, refused half way and added again under another name: it is this page’s own first half', async () => {
    const s = setup();
    let n = 0;
    s.keel.fault({ on: (r) => isBulk(r) && ++n === 2, then: fails(403, 'permission_denied') });
    const many = Array.from({ length: 1200 }, (_, i) => [i, i % 2] as [number, number]);
    const o = drawing(many, 'line', 5000);
    s.board.zones.draw(o, { name: 'Road', atlas_color: '#112233' });
    await s.idle();
    s.board.zones.draw(o, { name: 'The long road' });
    await s.idle();
    expect([s.board.status, s.there(THORN)!.length]).toEqual([null, 1200]);
    expect(s.keel.row(W, 'zone', THORN)).toMatchObject({ name: 'The long road', atlas_color: null });
    // One press takes back all of it, and none is left of the first try.
    await s.undo();
    expect([s.keel.row(W, 'zone', THORN), s.keel.rows(W, 'marker').length, s.board.undoTop, s.board.status]).toEqual([null, 4, null, null]);
  }, 60_000);
  it('that half renamed by somebody else is theirs', async () => {
    const s = setup();
    let n = 0;
    s.keel.fault({ on: (r) => isBulk(r) && ++n === 2, then: fails(403, 'permission_denied') });
    const o = drawing(Array.from({ length: 1001 }, (_, i) => [i, i % 2] as [number, number]), 'line', 5000);
    s.board.zones.draw(o, { name: 'Road' });
    await s.idle();
    s.keel.patchDirect(W, 'zone', THORN, { name: 'Theirs' });
    s.board.zones.draw(o, { name: 'The long road' });
    await s.idle();
    expect([s.board.status, s.keel.row(W, 'zone', THORN)!.name]).toEqual([zoneBackAlreadyWords('The long road'), 'Theirs']);
  }, 20_000);
});

describe('a new point on an outline', () => {
  /** Two points moved apart and one put in: writes of its own, not a batch. */
  const mixed = (o: Outline) => movePoint(insertPoint(o, { x: 200, y: 100 }, FRAME, () => id(90)).outline, id(23), { x: 90, y: 310 }, FRAME, null);
  const alone = (o: Outline) => insertPoint(o, { x: 200, y: 100 }, FRAME, () => id(90)).outline;
  it.each([['with a move', mixed], ['alone', alone]] as const)('%s, deleted by somebody before Try again, is not shown as saved', async (_how, change) => {
    for (const what of ['point', 'region']) {
      const s = setup();
      s.cutOff((r) => r.m === 'POST', 'lose');
      s.board.zones.outline(s.here(), change(s.here()));
      await s.idle();
      s.keel.deleteDirect(W, 'marker', id(90));
      if (what === 'region') {
        for (const m of SQUARE) s.keel.deleteDirect(W, 'marker', m.id);
        s.keel.deleteDirect(W, 'zone', FEN);
      }
      await s.again();
      expect(s.board.status, what).toMatch(what === 'region' ? /no longer in the world/ : /changed/);
      expect([s.store.has(id(90)), s.store.has(FEN), marker(s, 90)], what).toEqual([false, what === 'point', null]);
      // Known for gone at once: nothing of the act goes after it.
      expect(s.sent().filter((x) => x.startsWith('PATCH')), what).toEqual([]);
    }
  });
  it.each([['with a move', mixed], ['alone', alone]] as const)('%s, that waited, is not put into the form somebody gave the region meanwhile', async (_how, change) => {
    const s = setup();
    s.keel.fault({ on: (r) => r.m === 'POST', then: fails(500, 'internal') });
    s.board.zones.outline(s.here(), change(s.here()));
    await s.idle();
    expect(s.board.statusRetry).toBe(true);
    [20, 21, 22, 23].forEach((n, i) => s.keel.patchDirect(W, 'marker', id(n), { x: 1000 + 10 * i, y: 1500 - i * i, order: (3 - i) * 100 }));
    const theirs = s.there();
    await s.again();
    expect([s.there(), marker(s, 90)]).toEqual([theirs, null]);
    expect(s.board.status).toMatch(/changed/);
  });
  it('that waited goes in when nobody touched the outline', async () => {
    for (const change of [mixed, alone]) {
      const s = setup();
      s.cutOff((r) => r.m === 'POST', 'drop');
      s.board.zones.outline(s.here(), change(s.here()));
      await s.idle();
      await s.again();
      expect([s.board.status, s.there()!.length]).toEqual([null, 5]);
    }
  });
});

describe('what a delete takes with it', () => {
  it('is counted before the question, and one linked since stops it', async () => {
    const s = setup();
    s.keel.patchDirect(W, 'pin', PIN, { element_type: 'zone', element_id: FEN });
    s.put('location', { id: id(60), name: 'Inn', zone: FEN });
    const links = await s.links();
    expect(links.map((l) => l.id).sort()).toEqual([PIN, id(60)].sort());
    expect(deleteAsk('The Fen', 'polygon', 4, 0, links.length)).toBe('Delete The Fen and its 4 points? 2 elements link to it; those links go with it.');
    expect(deleteAsk('The Fen', 'polygon', 4, 0, 1)).toBe('Delete The Fen and its 4 points? 1 element links to it; that link goes with it.');
    s.put('location', { id: id(61), name: 'Mill', zone: FEN });
    s.board.zones.remove(FEN, MAP, s.ask(), links.map((l) => l.id));
    await s.idle();
    expect([s.board.status, s.there()!.length]).toEqual(['The Fen was not deleted: 1 more element links to it now. Press Delete on its card to see what goes with it.', 4]);
    s.board.zones.remove(FEN, MAP, s.ask(), (await s.links()).map((l) => l.id));
    await s.idle();
    expect(s.keel.row(W, 'zone', FEN)).toBeNull();
    await s.undo();
    expect([s.board.status, s.board.statusGood]).toEqual(['The Fen is back. 3 links to it did not come back.', true]);
  });
  it('one made by somebody else comes back as this person’s, and that is said', async () => {
    const s = setup();
    for (const r of [s.keel.worlds.get(W)!.rows.get('zone')!.get(FEN)!, s.store.get(FEN)!]) r.created_by = 'mem-ben';
    s.board.zones.remove(FEN, MAP, s.ask());
    await s.idle();
    await s.undo();
    expect(s.board.status).toBe('The Fen is back, as yours now.');
  });
});

describe('the region’s own delete, and somebody else right before it', () => {
  const zoneDelete = (r: { m: string; path: string }) => r.m === 'DELETE' && r.path.startsWith('/zone');
  const zoneDeletes = (s: S) => s.sent().filter((x) => x === 'DELETE zone').length;
  const look = (r: { m: string; path: string }) => r.path.includes('backlinks');
  const slowDown = { status: 429, headers: { ...headers, 'RateLimit-Reset': '1', 'Retry-After': '1' }, body: JSON.stringify({ error: { code: 'rate_limited', message: 'x' } }) };

  it('waits out the server’s budget before a second look, never after it', async () => {
    const s = setup();
    s.keel.fault({ on: zoneDelete, then: () => (s.point(), slowDown) });
    s.board.zones.remove(FEN, MAP, s.ask(), []);
    await s.idle();
    expect([!!s.keel.row(W, 'zone', FEN), marker(s, 40)!.zone, zoneDeletes(s)]).toEqual([true, FEN, 1]);
    expect(s.board.status).toMatch(/^Someone changed The Fen while you were deleting it/);
    // With nobody about, it goes after the wait.
    const t = setup();
    t.keel.fault({ on: zoneDelete, then: slowDown });
    t.board.zones.remove(FEN, MAP, t.ask(), []);
    await t.idle();
    expect([t.keel.row(W, 'zone', FEN), t.board.status, zoneDeletes(t)]).toEqual([null, null, 2]);
  });

  it('and where the second look is lost after that wait, no delete is out, and none is said to be', async () => {
    const s = setup();
    s.keel.fault({ on: zoneDelete, then: slowDown });
    s.keel.fault({ on: (r) => look(r) && zoneDeletes(s) === 1, then: () => ((s.net.off = true), fails(503, 'unavailable')) });
    s.board.zones.remove(FEN, MAP, s.ask(), []);
    await s.idle();
    expect(s.board.statusRetry).toBe(true);
    s.point();
    await s.again();
    expect([s.sent().filter((x) => x === 'PATCH zone'), s.board.status?.includes('so the rest was not sent')]).toEqual([[], true]);
  });

  it('is not held behind the page’s own reads after its look', async () => {
    const s = setup();
    let read: Promise<boolean> | null = null;
    // A read of the page queued while the look is on its way: it may wait out the budget, so it takes its turn after the delete.
    let n = 0;
    s.keel.fault({ on: (r) => look(r) && ++n === 2, then: () => ((read = s.queue.run(async () => !s.keel.row(W, 'zone', FEN))), null) });
    s.board.zones.remove(FEN, MAP, s.ask(), []);
    await s.idle();
    expect(await read).toBe(true);
  });

  /** The last delete goes unheard, and lands when it is told to; their point is on the region before it is looked at again. */
  const unheard = (s: S) => {
    s.keel.fault({ on: zoneDelete, then: 'late' });
    s.keel.fault({ on: (r) => look(r) && zoneDeletes(s) === 1, then: () => (s.point(), null) });
  };

  it('out and unheard with their point on it since, it can land no more: the region stays, and Undo is not undone by it', async () => {
    const s = setup();
    unheard(s);
    s.board.zones.remove(FEN, MAP, s.ask(), []);
    await s.idle();
    expect(s.board.status).toBe('Someone changed The Fen while you were deleting it, so it stays. The 4 points it had are gone from the world. Undo puts them back.');
    expect(s.keel.row(W, 'zone', FEN)!.name).toBe('The Fen');
    await s.undo();
    s.keel.land();
    expect([!!s.keel.row(W, 'zone', FEN), s.there()!.length, marker(s, 40)!.zone, s.board.status]).toEqual([true, 5, FEN, null]);
  });

  it('it landed all the same: that is said, what of theirs it left is said, and Undo brings the region back', async () => {
    const s = setup();
    unheard(s);
    s.keel.fault({ on: (r) => r.m === 'PATCH', then: () => (s.keel.land(), null) });
    s.board.zones.remove(FEN, MAP, s.ask(), []);
    await s.idle();
    expect([s.keel.row(W, 'zone', FEN), s.board.status]).toEqual([null, 'The Fen is deleted. Someone added a point to it meanwhile. That point is still in the world, but no region or line has it.']);
    await s.undo();
    expect([s.there()!.length, s.board.undoTop]).toEqual([4, null]);
  });

  // G2 of the third outside read: the calling back fails, and the delete lands before the page reads again.
  it.each(['drop', 'lose', 'refused'] as const)('it landed after a calling back that failed (%s): the page’s own delete, never somebody else’s, and Undo brings the region back', async (how) => {
    const s = setup();
    unheard(s);
    let called = false;
    // Only a calling back that did not get there leaves the delete its number.
    s.keel.fault({ on: (r) => r.m === 'PATCH' && (called = true), then: how === 'refused' ? fails(403, 'permission_denied') : how === 'drop' ? 'drop' : () => (s.keel.land(), fails(503, 'unavailable')) });
    s.keel.fault({ on: (r) => called && r.m === 'GET', then: () => (s.keel.land(), null) });
    s.board.zones.remove(FEN, MAP, s.ask(), []);
    await s.idle();
    expect([s.keel.row(W, 'zone', FEN), s.board.status]).toEqual([null, 'The Fen is deleted. Someone added a point to it meanwhile. That point is still in the world, but no region or line has it.']);
    await s.undo();
    expect([s.there()!.length, s.board.undoTop]).toEqual([4, null]);
  });

  it('somebody renames it between the last look and the calling back: their name stands, and so does the region', async () => {
    const s = setup();
    unheard(s);
    s.keel.fault({ on: (r) => r.m === 'PATCH', then: () => (s.keel.patchDirect(W, 'zone', FEN, { name: 'Marsh' }), null) });
    s.board.zones.remove(FEN, MAP, s.ask(), []);
    await s.idle();
    expect(s.board.status).toBe('Someone changed The Fen while you were deleting it, so it stays. The 4 points it had are gone from the world. Undo puts them back.');
    s.keel.land();
    expect(s.keel.row(W, 'zone', FEN)!.name).toBe('Marsh');
  });

  it('they delete it with their point while it is called back: that point is not said to be in the world', async () => {
    const s = setup();
    unheard(s);
    s.keel.fault({ on: (r) => r.m === 'PATCH', then: () => (s.keel.deleteDirect(W, 'marker', id(40)), s.keel.deleteDirect(W, 'zone', FEN), null) });
    s.board.zones.remove(FEN, MAP, s.ask(), []);
    await s.idle();
    expect([marker(s, 40), s.board.status]).toEqual([null, 'The Fen is deleted.']);
  });

  it('an answer to the calling back that moved no number stops nothing, and nothing is said to stay', async () => {
    const s = setup();
    unheard(s);
    s.keel.fault({ on: (r) => r.m === 'PATCH', then: () => ({ status: 200, headers, body: JSON.stringify(s.keel.row(W, 'zone', FEN)) }) });
    s.board.zones.remove(FEN, MAP, s.ask(), []);
    await s.idle();
    expect(s.board.status).toMatch(/so it may still go/);
  });

  it('it landed under a link made since: the element is named where there is one, and counted where there are more', async () => {
    for (const [names, words] of [[['Inn'], 'Inn was linked to it meanwhile, and that link is gone too.'], [[''], 'An element was linked to it meanwhile, and that link is gone too.'], [['Inn', 'Mill'], '2 elements were linked to it meanwhile, and those links are gone too.']] as const) {
      const s = setup();
      s.keel.fault({ on: zoneDelete, then: 'late' });
      s.keel.fault({ on: (r) => look(r) && zoneDeletes(s) === 1, then: () => (names.forEach((name, i) => s.put('location', { id: id(60 + i), name, zone: FEN })), null) });
      s.keel.fault({ on: (r) => r.m === 'PATCH', then: () => (s.keel.land(), null) });
      s.board.zones.remove(FEN, MAP, s.ask(), []);
      await s.idle();
      expect([s.keel.row(W, 'zone', FEN), s.board.status]).toEqual([null, `The Fen is deleted. ${words}`]);
    }
  });

  it('where even that goes unheard, it may still go, and the page says so', async () => {
    const s = setup();
    unheard(s);
    s.keel.fault({ on: (r) => r.m === 'PATCH', then: 'drop' });
    s.board.zones.remove(FEN, MAP, s.ask(), []);
    await s.idle();
    expect(s.board.status).toMatch(/^Someone changed The Fen while you were deleting it\. The last delete was sent and not answered, so it may still go/);
  });

  it('never sent, it is not said to have been: only the look before it was lost', async () => {
    const s = setup();
    let n = 0;
    s.keel.fault({ on: (r) => look(r) && ++n === 2, then: () => ((s.net.off = true), fails(503, 'unavailable')) });
    s.board.zones.remove(FEN, MAP, s.ask(), []);
    await s.idle();
    expect(s.board.statusRetry).toBe(true);
    s.point();
    await s.again();
    // Nothing is out, so there is nothing to call back, and the words say that the rest was not sent.
    expect([s.sent().filter((x) => x.endsWith(' zone')), !!s.keel.row(W, 'zone', FEN)]).toEqual([[], true]);
    expect(s.board.status).toBe('Someone changed The Fen while you were deleting it, so the rest was not sent. It is shown as it is now. The 4 points it had are gone from the world.');
  });

  it('an element linked since the question stops it, and is not called a change to the region: the person may have placed it', async () => {
    const s = setup();
    const asked = s.ask();
    s.board.place(MAP, { id: FEN, type: 'zone', name: 'The Fen' }, 200, 200);
    await s.idle();
    s.board.zones.remove(FEN, MAP, asked, []);
    await s.idle();
    expect([s.there()!.length, s.board.status]).toEqual([4, 'The Fen was not deleted: 1 element links to it now. Press Delete on its card to see what goes with it.']);
    s.board.zones.remove(FEN, MAP, asked, ['another']);
    await s.idle();
    expect(s.board.status).toBe('The Fen was not deleted: 1 more element links to it now. Press Delete on its card to see what goes with it.');
  });

  // Whichever of the points goes as the link is made, the last included: asked right before the region's own delete.
  it.each([1, 2, 3, 4])('a link made as point %i goes keeps the region, with no point left on it, and the words say how they come back', async (nth) => {
    const s = setup();
    let n = 0;
    s.keel.fault({ on: (r) => r.m === 'DELETE' && ++n === nth, then: () => (s.put('location', { id: id(60), name: 'Inn', zone: FEN }), null) });
    s.board.zones.remove(FEN, MAP, s.ask(), []);
    await s.idle();
    expect([s.keel.row(W, 'location', id(60))!.zone, s.there(), zoneDeletes(s)]).toEqual([FEN, [], 0]);
    expect(s.board.status).toBe('Someone changed The Fen while you were deleting it, so the rest was not sent. It is shown as it is now. The 4 points it had are gone from the world. Undo puts them back.');
    await s.undo();
    expect([s.there()!.length, s.board.status]).toEqual([4, null]);
  });

  it('so it is for the undo of a drawing, and there it is Redo that puts them back', async () => {
    const s = setup();
    thorn(s);
    await s.idle();
    s.keel.fault({ on: (r) => r.m === 'DELETE', then: () => (s.put('location', { id: id(60), name: 'Inn', zone: THORN }), null) });
    await s.undo();
    expect([s.there(THORN), s.board.status]).toEqual([[], 'Someone changed Thorn while your change was being undone, so the rest was not sent. It is shown as it is now. The 3 points it had are gone from the world. Redo puts them back.']);
    await s.redo();
    expect(s.there(THORN)).toEqual(POINTS);
  });
});

it('what somebody wrote, while an outline waited, on a point it was still to take out stays, and stops it', async () => {
  const s = setup();
  s.keel.fault({ on: (r) => r.m === 'POST', then: fails(500, 'internal') });
  s.board.zones.outline(s.here(), removePoint(insertPoint(s.here(), { x: 200, y: 100 }, FRAME, () => id(90)).outline, id(22)));
  await s.idle();
  s.keel.patchDirect(W, 'marker', id(22), { name: 'The old gate', description: 'three pages' });
  await s.again();
  expect([marker(s, 22)!.description, s.there()!.length, marker(s, 90), s.board.status]).toEqual(['three pages', 4, null, elsewhereWords('The Fen')]);
});

describe('an undo can always be finished or passed', () => {
  it('a region that linked to an element gone since comes back without that link, and says so', async () => {
    const s = setup();
    s.board.move(PIN, 400, 400);
    await s.idle();
    s.board.zones.remove(FEN, MAP, s.ask());
    await s.idle();
    s.keel.deleteDirect(W, 'phenomenon', MIST);
    await s.undo();
    expect([s.board.status, s.keel.row(W, 'zone', FEN)!.phenomena, s.there()!.length]).toEqual(['The Fen is back. It is without a link to what is no longer in the world.', [], 4]);
    // Done again, it goes as it is now; and the act under it can be taken back.
    await s.redo();
    expect(s.keel.row(W, 'zone', FEN)).toBeNull();
    await s.undo();
    await s.undo();
    expect(s.keel.row(W, 'pin', PIN)!.x).toBe(50);
  });
  it('stopped by their point on the region, it does not offer to finish what it cannot, and the act under it is next', async () => {
    const s = setup();
    s.board.move(PIN, 400, 400);
    await s.idle();
    thorn(s);
    await s.idle();
    s.keel.fault({ on: (r) => r.m === 'DELETE', then: () => (s.point({ zone: THORN }), null) });
    await s.undo();
    expect([s.board.status?.includes('Press Undo'), marker(s, 40)!.zone, s.board.undoTop?.act]).toEqual([false, THORN, 'move']);
  });
  it('a point it put back, unheard, and somebody took out again, is not put back a second time', async () => {
    const s = setup();
    s.board.zones.outline(s.here(), removePoint(s.here(), id(21)));
    await s.idle();
    s.cutOff(isBulk, 'lose');
    await s.undo();
    expect(marker(s, 21)).not.toBeNull();
    s.keel.deleteDirect(W, 'marker', id(21));
    await s.again();
    expect([marker(s, 21), s.board.status]).toEqual([null, elsewhereWords('The Fen', 'undone')]);
    // Never there, it is put back at Try again.
    const n = setup();
    n.board.zones.outline(n.here(), removePoint(n.here(), id(21)));
    await n.idle();
    n.cutOff(isBulk, 'drop');
    await n.undo();
    await n.again();
    expect([n.there()!.length, n.board.status]).toEqual([4, null]);
  });
  it('one the server will never take leaves the list', async () => {
    const s = setup();
    s.board.move(PIN, 400, 400);
    await s.idle();
    s.board.zones.fields(FEN, MAP, { name: 'Fenmere' }, 'name');
    await s.idle();
    s.keel.fault({ on: (r) => r.m === 'PATCH', then: fails(422, 'invalid_request') });
    await s.undo();
    expect(s.board.undoTop?.act).toBe('move');
  });
  it('stopped half way it says so, and Undo finishes it', async () => {
    const s = setup();
    const was = s.there();
    s.board.zones.outline(s.here(), moveShape(s.here(), { x: 10, y: 0 }, FRAME));
    await s.idle();
    let n = 0;
    s.keel.fault({ on: (r) => r.m === 'PATCH' && ++n === 3, then: () => (s.keel.patchDirect(W, 'marker', id(21), { description: 'a note' }), null) });
    await s.undo();
    expect(s.board.status).toBe('Someone changed The Fen while your change was being undone, so the rest was not sent. It is shown as it is now. Taken back of your change: 2 of 4 moved points. Press Undo to finish.');
    await s.undo();
    expect([s.board.status, s.there(), marker(s, 21)!.description, s.board.undoTop]).toEqual([null, was, 'a note', null]);
    await s.redo();
    await s.redo();
    expect(s.there()).toEqual(was!.map(([x, y]) => [x + 10, y]));
  });
});

it('Try again is offered for as long as something waits, whatever was said last', async () => {
  const s = setup();
  s.net.off = true;
  thorn(s);
  await s.idle();
  s.board.move(PIN, 400, 400);
  await s.idle();
  expect([s.board.unconfirmed, s.board.statusRetry]).toEqual([true, true]);
  await s.again();
  expect(s.there(THORN)).toEqual(POINTS);
});

it('a sign-in that ends with a drawing unconfirmed says that, not that it was not saved', async () => {
  const s = setup();
  s.cutOff(isBulk, 'lose');
  thorn(s);
  await s.idle();
  s.board.end(SIGN_IN_AGAIN_LINE);
  expect(s.board.lost).toEqual(['The region you were drawing was not confirmed: it may be in the world already.']);
  const never = setup();
  never.keel.fault({ on: isBulk, then: fails(429, 'quota_exceeded') });
  thorn(never);
  await never.idle();
  never.board.end(SIGN_IN_AGAIN_LINE);
  expect(never.board.lost).toEqual(['The region you were drawing was not saved.']);
});

// ---- the table: each call of each act cut, times what happens before the next step

const outlined = (o: Outline) => removePoint(movePoint(insertPoint(o, { x: 100, y: 200 }, FRAME, () => id(90)).outline, id(21), { x: 310, y: 90 }, FRAME, null), id(22));
const DO: Record<string, (s: S) => unknown> = {
  draw: (s) => thorn(s),
  outline: (s) => s.board.zones.outline(s.here(), outlined(s.here())),
  field: (s) => s.board.zones.fields(FEN, MAP, { name: 'Fenmere' }, 'name'),
  dates: (s) => s.board.zones.fields(FEN, MAP, { start_date: 100, end_date: 200 }, 'dates'),
  delete: (s) => s.board.zones.remove(FEN, MAP, s.ask()),
};
const ACTS = Object.keys(DO).flatMap((a) => [a, `undo ${a}`, `redo ${a}`]);
/** The board as it stands right before the act, a moved Pin under it on Undo; and the press that starts it. */
async function ready(act: string): Promise<{ s: S; go: () => void; zone: string }> {
  const s = setup();
  s.board.move(PIN, 400, 400);
  await s.idle();
  const [turn, of] = act.includes(' ') ? act.split(' ') : ['', act];
  const zone = of === 'draw' ? THORN : FEN;
  if (turn) {
    DO[of](s);
    await s.idle();
    if (turn === 'redo') await s.undo();
  }
  s.keel.log.length = 0;
  return { s, zone, go: turn === 'undo' ? () => void s.board.undoLast() : turn === 'redo' ? () => void s.board.redoLast() : () => void DO[of](s) };
}

/** Somebody else's doing. False: there is nothing yet, or no more, for it to be done to. */
const EVENTS: Record<string, (s: S, zone: string) => boolean> = {
  'nothing': () => true,
  'their point added': (s, zone) => !!s.keel.row(W, 'zone', zone) && (s.point({ zone }), true),
  'their text on a point': (s, zone) => onPoint(s, zone, 1, { name: 'The old gate', description: 'three pages' }),
  'a point moved': (s, zone) => onPoint(s, zone, 1, { x: 999, y: 998 }),
  'the region deleted': (s, zone) => {
    if (!s.keel.row(W, 'zone', zone)) return false;
    for (const m of s.keel.rows(W, 'marker')) if (m.zone === zone) s.keel.deleteDirect(W, 'marker', m.id);
    s.keel.deleteDirect(W, 'zone', zone);
    return true;
  },
  'its Zone alone deleted': (s, zone) => !!s.keel.row(W, 'zone', zone) && (s.keel.deleteDirect(W, 'zone', zone), true),
  'the map deleted': (s) => (s.keel.deleteDirect(W, 'map', MAP), true),
  'the linked element deleted': (s) => (s.keel.deleteDirect(W, 'phenomenon', MIST), true),
};
function onPoint(s: S, zone: string, n: number, change: object): boolean {
  const m = s.keel.rows(W, 'marker').filter((x) => x.zone === zone)[n];
  if (m) s.keel.patchDirect(W, 'marker', m.id, { ...change, by_ben: true });
  return !!m;
}

const same = (a: unknown, b: unknown) => (a ?? null) === (b ?? null);
/** What of the act is not in the world as it was to be. */
function lacks(s: S, d: import('../core/outline-diff').Difference): string {
  const at = (type: unknown, i: string) => s.keel.row(W, type as string, i);
  const out = [
    ...d.create.flatMap((r) => { const row = at(r.type, r.id); return !row ? [`no ${r.type}`] : ['map', 'zone', 'x', 'y', 'order', ...(r.type === 'zone' ? ['name'] : [])].filter((k) => k in r && !same(row[k], r[k])).map((k) => `${r.type}.${k}`); }),
    ...d.patch.flatMap((p) => { const row = at(p.type, p.id); return !row ? [`no ${p.type}`] : Object.entries(p.to).filter(([k, v]) => !same(row[k], v)).map(([k]) => `${p.type}.${k}`); }),
    ...d.remove.filter((r) => at(r.type, r.id)).map((r) => `${r.type} still there`),
  ];
  return [...new Set(out)].join(', ');
}
/** What of somebody else's is gone, or points at nothing by this page's doing. */
function hurt(s: S, event: string, ben: Row[]): string {
  const gone = ben.filter((b) => {
    const row = s.keel.row(W, 'marker', b.id);
    return !row || ['name', 'description', 'x', 'y'].some((k) => !same(row[k], b[k]) && (event !== 'their text on a point' || k === 'name' || k === 'description'));
  });
  if (gone.length) return 'theirs is deleted or written over';
  const loose = ben.filter((b) => !s.keel.row(W, 'zone', String(s.keel.row(W, 'marker', b.id)!.zone)));
  return loose.length ? 'their point belongs to no region' : '';
}

const rows: string[] = [];
let left = 0;
let unguarded = 0;
describe('points numbered as other tools number them, one answer lost and nobody about', () => {
  // 0, 1, 2, 3 is how Atlas numbers a new region: a point put between two of them numbers those after it afresh.
  const NUMBERS: Record<string, number[]> = { '0, 1, 2, 3': [0, 1, 2, 3], 'hundreds': [0, 100, 200, 300], 'all 0': [0, 0, 0, 0] };
  const at = (o: Outline, n: number) => o.points[n].id;
  const added = (o: Outline, edge = 0) => {
    const [p, q] = [o.points[edge], o.points[(edge + 1) % o.points.length]];
    let n = o.points.length;
    return insertPoint(o, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 + 5 }, FRAME, () => id(300 + n++)).outline;
  };
  const EDITS: Record<string, (o: Outline) => Outline> = {
    'a point put in': (o) => added(o),
    'one put in, the third taken out': (o) => removePoint(added(o), at(o, 2)),
    'one put in, the last taken out': (o) => removePoint(added(o), at(o, 3)),
    'one put in, the next moved': (o) => movePoint(added(o), at(o, 1), { x: 340, y: 60 }, FRAME, null),
    'two put in, one taken out': (o) => removePoint(added(added(o)), at(o, 2)),
    'the first taken out': (o) => removePoint(o, at(o, 0)),
  };
  const begin = (numbers: number[]) => {
    const s = setup();
    SQUARE.forEach((m, i) => {
      s.keel.patchDirect(W, 'marker', m.id, { order: numbers[i] });
      s.store.put('marker', [s.keel.row(W, 'marker', m.id)!]);
    });
    return s;
  };
  it.each(Object.keys(NUMBERS))('%s: the outline is saved, nobody is blamed, and Undo and Redo bring back each side of it', async (named) => {
    const bad: string[] = [];
    let cells = 0;
    for (const [what, edit] of Object.entries(EDITS)) for (const turn of ['done', 'undone', 'done again'] as const) for (const how of ['lose', 'drop', 'late'] as const) {
      for (let i = 0; ; i++) {
        const s = begin(NUMBERS[named]);
        const was = s.there();
        const o = s.here();
        const next = edit(o);
        const to = next.points.map((p) => [p.x, p.y]);
        const go = () => void s.board.zones.outline(o, next);
        if (turn !== 'done') { go(); await s.idle(); }
        if (turn === 'done again') await s.undo();
        s.keel.log.length = 0;
        let hit = false;
        s.keel.fault({ on: (r) => s.keel.log.length - 1 === i && (r.m !== 'GET' || how === 'drop') && (hit = true), then: how });
        if (turn === 'done') { go(); await s.idle(); } else await (turn === 'undone' ? s.undo() : s.redo());
        for (let k = 0; k < 4 && s.board.statusRetry; k++) { s.board.retry(); await s.idle(); }
        const calls = s.keel.log.length;
        s.keel.clearFaults();
        s.keel.land();
        if (i >= calls) break;
        if (!hit) continue;
        cells++;
        const where = `${what}, ${turn}, ${how} ${i}`;
        const [now, other] = turn === 'undone' ? [was, to] : [to, was];
        if (s.board.status) bad.push(`${where}: ${s.board.status}`);
        if (JSON.stringify(s.there()) !== JSON.stringify(now)) bad.push(`${where}: the world has ${JSON.stringify(s.there())}`);
        await (turn === 'undone' ? s.redo() : s.undo());
        if (JSON.stringify(s.there()) !== JSON.stringify(other)) bad.push(`${where}, then the other way: ${JSON.stringify(s.there())}`);
      }
    }
    expect(bad).toEqual([]);
    expect(cells).toBeGreaterThan(100);
  }, 60_000);
});

describe('an outline changed and then not saved', () => {
  const moved = (s: S) => movePoint(s.here(), id(20), { x: 60, y: 60 }, FRAME, null);
  const ends = () => { const got: [ZoneEnd, boolean][] = []; return { got, on: (e: ZoneEnd, whole: boolean) => void got.push([e, whole]) }; };
  it('is handed back whole when the key is refused, or the save is given up at the PIN', async () => {
    const s = setup();
    const e = ends();
    s.keel.fault({ on: (r) => r.m === 'PATCH', then: () => fails(403, 'forbidden') });
    s.board.zones.outline(s.here(), moved(s), e.on);
    await s.idle();
    expect(e.got).toEqual([['not', true]]);
  });
  it('is not handed back where somebody changed it, or where part of it is in the world', async () => {
    const s = setup();
    const e = ends();
    s.keel.patchDirect(W, 'marker', id(21), { x: 900 });
    s.board.zones.outline(s.here(), moved(s), e.on);
    await s.idle();
    expect(e.got).toEqual([['not', false]]);
    const t = setup();
    const f = ends();
    let n = 0;
    t.keel.fault({ on: (r) => r.m === 'PATCH' && ++n === 2, then: () => fails(403, 'forbidden') });
    t.board.zones.outline(t.here(), movePoint(moved(t), id(21), { x: 340, y: 60 }, FRAME, null), f.on);
    await t.idle();
    expect(f.got).toEqual([['not', false]]);
  });
});

describe('each call of each act cut, and something happening before the next step', () => {
  it.each(ACTS)('%s: never said saved while it is not, never at somebody’s cost, and Undo can be passed', async (act) => {
    const bad: string[] = [];
    const plain = await ready(act);
    plain.go();
    await plain.s.idle();
    expect(plain.s.board.status).toBeNull();
    const calls = plain.s.keel.log.map((r) => r.m);
    for (let i = 0; i < calls.length; i++) for (const how of ['lose', 'drop', 'late'] as const) for (const gap of ['at once', 'after a wait'] as const) for (const [event, happen] of Object.entries(EVENTS)) {
      if (calls[i] === 'GET' && how !== 'drop') continue;
      const { s, go, zone } = await ready(act);
      const { keel, board, net } = s;
      let ben: Row[] = [];
      let done = false;
      let happened = false;
      let gone = true;
      const event_ = () => {
        done = true;
        const before = new Set(keel.rows(W, 'marker').filter((m) => m.by_ben).map((m) => m.id));
        happened = happen(s, zone);
        ben = keel.rows(W, 'marker').filter((m) => (m.by_ben && !before.has(m.id)) || m.id === THEIRS);
      };
      const at = () => keel.log.length - 1;
      keel.fault({ on: () => at() === i, then: how });
      if (gap === 'at once') keel.fault({ on: () => at() > i, then: () => (event_(), null) });
      else keel.fault({ on: () => gone && at() > i, then: () => ((net.off = true), fails(503, 'unavailable')) });
      if (how === 'late') keel.fault({ on: (r) => at() > i && r.m !== 'GET', then: () => (keel.land(), null) });
      go();
      const d = board.zones.drafts[0].d;
      await s.idle();
      if (gap === 'after a wait') {
        if (!board.statusRetry) {
          left++;
          continue;
        }
        event_();
        net.off = gone = false;
      }
      if (!done || !happened) {
        left++;
        continue;
      }
      for (let k = 0; k < 4 && board.statusRetry; k++) {
        board.retry();
        await s.idle();
      }
      keel.clearFaults();
      keel.land();
      const status = board.status;
      const said = status === null || board.statusGood;
      const lack = lacks(s, d);
      const wrong: string[] = [];
      if (board.unconfirmed) wrong.push('it still waits');
      if (lack && said) wrong.push(`nothing said, and the world has: ${lack}`);
      if (event === 'nothing' && (lack || !said)) wrong.push(`with nobody about: ${lack || status}`);
      // Not to be guarded from here: the Zone's own delete, out and unheard, lands after their point is on it and
      // before the write that would call it back. The server ties a delete to the Zone's seq, which a new point does
      // not move. What became of their point is said.
      const open = how === 'late' && event === 'their point added' && i === calls.lastIndexOf('DELETE') && !keel.row(W, 'zone', zone) && /is deleted\. Someone added a point to it meanwhile/.test(status ?? '');
      if (open) unguarded++;
      const cost = open ? '' : hurt(s, event, ben);
      if (cost) wrong.push(cost);
      for (const r of d.create) if (s.store.has(r.id) && !keel.row(W, r.type as string, r.id)) wrong.push(`the page shows a ${r.type} that is not there`);
      const holds = [board.undoTop, board.redoTop].map((e) => (e ? (e.act === 'zone' ? e.zone!.what : e.act) : 'none')).join(' / ');
      // Every Undo in turn, then every Redo: none stands in the way of the next, and none costs anybody anything.
      for (const turn of ['undo', 'redo'] as const) {
        const top = () => (turn === 'undo' ? board.undoTop : board.redoTop);
        let presses = 0;
        for (; top() && presses < 9; presses++) await s[turn]();
        if (top()) wrong.push(`${turn} never ends: ${board.status}`);
        const after = open ? '' : hurt(s, event, ben);
        if (after) wrong.push(`after ${turn}: ${after}`);
        if (turn === 'undo' && event !== 'the map deleted' && keel.row(W, 'pin', PIN)!.x !== 50) wrong.push('the act under it was not taken back');
      }
      if (wrong.length) bad.push(`${how} ${i} ${calls[i]} ${gap}, ${event}: ${wrong.join('; ')}`);
      rows.push(`| ${act} | ${i + 1} ${calls[i]}, ${how} | ${event}, ${gap} | ${lack || 'as it was to be'} | ${status ?? 'nothing'} | ${holds}${open ? ' (their point is on no region)' : ''} |`);
    }
    expect(bad).toEqual([]);
  }, 120_000);

  it('the one thing left open stays the one, and the table is there when it is asked for', () => {
    expect(rows.length).toBeGreaterThan(700);
    expect(unguarded).toBe(6);
    if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.TABLE) console.log(`TABLE ${rows.length}, and ${left} left out\n${rows.join('\n')}`);
  });
});

describe('From and Until: each call cut, and something done before the next press', () => {
  const span = (s: S): [unknown, unknown] | null => {
    const z = s.keel.row(W, 'zone', FEN);
    return z && [z.start_date ?? null, z.end_date ?? null];
  };
  const page = (s: S): [unknown, unknown] | null => {
    const z = s.store.get(FEN);
    return z ? [z.start_date ?? null, z.end_date ?? null] : null;
  };
  /** There from 100 until 200, read by the page. */
  const begin = () => {
    const s = setup();
    s.keel.patchDirect(W, 'zone', FEN, { start_date: 100, end_date: 200 });
    s.store.put('zone', [s.keel.row(W, 'zone', FEN)!]);
    return s;
  };
  const set = (s: S, d: object) => s.board.zones.fields(FEN, MAP, d as Record<string, unknown>, 'dates');
  const WRITES: Record<string, { go: (s: S) => unknown; ready?: (s: S) => Promise<unknown>; to: [number | null, number | null]; back: [number | null, number | null] }> = {
    'From 150': { go: (s) => set(s, { start_date: 150 }), to: [150, 200], back: [100, 200] },
    'Until 180': { go: (s) => set(s, { end_date: 180 }), to: [100, 180], back: [100, 200] },
    'From emptied': { go: (s) => set(s, { start_date: null }), to: [null, 200], back: [100, 200] },
    'both, 300 to 400': { go: (s) => set(s, { start_date: 300, end_date: 400 }), to: [300, 400], back: [100, 200] },
    'undo of From 150': { ready: async (s) => (set(s, { start_date: 150 }), s.idle()), go: (s) => s.board.undoLast(), to: [100, 200], back: [150, 200] },
    'redo of From 150': { ready: async (s) => (set(s, { start_date: 150 }), await s.idle(), await s.undo()), go: (s) => s.board.redoLast(), to: [150, 200], back: [100, 200] },
  };
  /** What somebody else does, and what of theirs must then stand; or what the person does next. */
  const NEXT: Record<string, { do: (s: S) => unknown; theirs?: Record<string, unknown>; gone?: true; own?: true }> = {
    'nothing': { do: () => null },
    'their Until moved to 120': { do: (s) => s.keel.patchDirect(W, 'zone', FEN, { end_date: 120 }), theirs: { end_date: 120 } },
    'their From moved to 190': { do: (s) => s.keel.patchDirect(W, 'zone', FEN, { start_date: 190 }), theirs: { start_date: 190 } },
    'their name for it': { do: (s) => s.keel.patchDirect(W, 'zone', FEN, { name: 'Mire' }), theirs: { name: 'Mire' } },
    'a point of theirs moved': { do: (s) => s.keel.patchDirect(W, 'marker', id(21), { x: 999 }) },
    'the region deleted': { do: (s) => s.keel.deleteDirect(W, 'zone', FEN), gone: true },
    'the map deleted': { do: (s) => s.keel.deleteDirect(W, 'map', MAP) },
    'a second press: From 110': { do: (s) => set(s, { start_date: 110 }), own: true },
    'Undo pressed': { do: (s) => s.board.undoLast(), own: true },
  };
  const lines: string[] = [];
  const at = (v: [unknown, unknown] | null) => (v ? `${v[0] ?? 'open'} to ${v[1] ?? 'open'}` : 'no region');
  it.each(Object.keys(WRITES))('%s: never an end before its start, never over somebody else, and Undo takes back what the page says was done', async (what) => {
    const bad: string[] = [];
    const w = WRITES[what];
    for (const how of ['lose', 'drop', 'late'] as const) for (const [event, n] of Object.entries(NEXT)) for (const cut of ['the write', 'its look', 'the read after'] as const) {
      if (cut !== 'the write' && how !== 'drop') continue;
      const s = begin();
      await w.ready?.(s);
      const where = `${what}, ${cut} ${how}, ${event}`;
      let hit = false;
      if (cut === 'the write') s.keel.fault({ on: (r) => r.m === 'PATCH' && (hit = true), then: how });
      else {
        // The write is lost on its way back, and then the look for it, or what is read after that look, is cut.
        s.keel.fault({ on: (r) => r.m === 'PATCH', then: 'lose' });
        let reads = 0;
        s.keel.fault({ on: (r) => s.keel.log.some((x) => x.m === 'PATCH') && r.m === 'GET' && ++reads === (cut === 'its look' ? 1 : 2) && (hit = true), then: 'drop' });
      }
      // What happens, happens before anything else of the page's gets through.
      let done = false;
      if (!n.own) s.keel.fault({ on: () => hit && !done, then: () => ((done = true), n.do(s), null) });
      w.go(s);
      await s.idle();
      if (n.own || !done) n.do(s);
      await s.idle();
      for (let k = 0; k < 4 && s.board.statusRetry; k++) {
        s.board.retry();
        await s.idle();
      }
      s.keel.clearFaults();
      s.keel.land();
      const world = span(s);
      const said = s.board.status;
      const top = s.board.undoTop;
      const wrong: string[] = [];
      if (s.board.unconfirmed) wrong.push('it still waits');
      if (n.gone ? world : !world) wrong.push('the region is not as they left it');
      if (world && world[0] !== null && world[1] !== null && Number(world[1]) < Number(world[0]) && !n.theirs) wrong.push(`an end before its start: ${at(world)}`);
      for (const [k, v] of Object.entries(n.theirs ?? {})) if (s.keel.row(W, 'zone', FEN)![k] !== v) wrong.push(`theirs is written over: ${k}`);
      if (event === 'nothing' && (said || JSON.stringify(world) !== JSON.stringify(w.to))) wrong.push(`with nobody about: ${at(world)}, ${said}`);
      if (!said && !n.own && !n.theirs?.start_date && !n.theirs?.end_date && !n.gone && JSON.stringify(world) !== JSON.stringify(w.to)) wrong.push(`nothing said, and the world has ${at(world)}`);
      // Said not to be saved, or not undone, only where it is not: the date this act changed is not in the world.
      const mine = (['start_date', 'end_date'] as const).filter((_, i) => w.to[i] !== w.back[i]);
      if (world && /not saved|not undone/.test(said ?? '') && mine.every((k) => (s.keel.row(W, 'zone', FEN)![k] ?? null) === w.to[k === 'start_date' ? 0 : 1] && !(k in (n.theirs ?? {})))) wrong.push('said not to be in the world, and it is');
      const shows = page(s);
      if (how !== 'late' && !said && JSON.stringify(shows) !== JSON.stringify(world) && !(n.theirs && !done)) wrong.push(`the page has ${at(shows)}, the world ${at(world)}`);
      // Undo, once: it takes back its own act, or says that somebody changed the region.
      const undoes = top?.act === 'zone' ? 'Undo' : 'nothing to undo';
      if (top) await s.undo();
      const after = span(s);
      if (after && after[0] !== null && after[1] !== null && Number(after[1]) < Number(after[0]) && JSON.stringify(after) !== JSON.stringify(world)) wrong.push(`after Undo an end before its start: ${at(after)}`);
      for (const [k, v] of Object.entries(n.theirs ?? {})) if (s.keel.row(W, 'zone', FEN)![k] !== v) wrong.push(`Undo wrote over theirs: ${k}`);
      if (event === 'nothing' && what.startsWith('undo') === false && top && JSON.stringify(after) !== JSON.stringify(w.back)) wrong.push(`Undo gives ${at(after)}`);
      if (wrong.length) bad.push(`${where}: ${wrong.join('; ')}`);
      lines.push(`| ${what} | ${cut}, ${how} | ${event} | ${at(world)} | ${said ?? 'nothing'} | ${undoes === 'Undo' ? `${at(after)}${s.board.status ? `: ${s.board.status}` : ''}` : undoes} |`);
    }
    expect(bad).toEqual([]);
  }, 60_000);
  it('an undo of one date is refused once somebody has changed the other: together they could end before they start', async () => {
    const s = begin();
    set(s, { start_date: 50 });
    await s.idle();
    s.keel.patchDirect(W, 'zone', FEN, { end_date: 70 });
    s.store.put('zone', [s.keel.row(W, 'zone', FEN)!]);
    await s.undo();
    expect([span(s), s.board.status]).toEqual([[50, 70], elsewhereWords('The Fen', 'undone')]);
  });
  it('one date refused, and the other left meanwhile: neither is saved, and nobody else is blamed', async () => {
    for (const then of [fails(422, 'invalid_request'), fails(403, 'permission_error')]) {
      const s = begin();
      s.keel.fault({ on: (r) => r.m === 'PATCH', then });
      set(s, { start_date: 50 });
      set(s, { end_date: 340 });
      set(s, { end_date: 350 });
      await s.idle();
      expect(span(s)).toEqual([100, 200]);
      expect(s.board.status).toMatch(/^The Fen was not saved: .* The change you made after it was not saved either\.$/);
      expect([s.board.status!.includes('somewhere else'), s.board.undoTop, s.board.unconfirmed]).toEqual([false, null, false]);
      // Written again, they are saved.
      set(s, { start_date: 50, end_date: 340 });
      await s.idle();
      expect([span(s), s.board.status]).toEqual([[50, 340], null]);
    }
  });
  it('but where somebody did change it between the two, that is said', async () => {
    const s = begin();
    s.keel.fault({ on: (r) => r.m === 'PATCH', then: () => (s.keel.patchDirect(W, 'zone', FEN, { end_date: 700 }), s.store.put('zone', [s.keel.row(W, 'zone', FEN)!]), fails(422, 'invalid_request')) });
    set(s, { start_date: 50 });
    set(s, { end_date: 340 });
    await s.idle();
    expect([span(s), s.board.status]).toEqual([[100, 700], elsewhereWords('The Fen', 'saved')]);
  });
  it('the played server refuses a date past 32 bits, as the real one does', async () => {
    const s = begin();
    for (const [date, ok] of [[2147483648, false], [2147483647, true], [-2147483649, false], [-2147483648, true]] as const) {
      s.board.zones.fields(FEN, MAP, { start_date: null, end_date: date }, 'dates');
      await s.idle();
      expect([s.keel.row(W, 'zone', FEN)!.end_date === date, s.board.status === null], String(date)).toEqual([ok, ok]);
    }
  });
  it('one act writes the two dates and nothing else, tied to what was read', async () => {
    const s = begin();
    const seq = s.keel.row(W, 'zone', FEN)!.change_seq;
    set(s, { start_date: -5 });
    await s.idle();
    const [w] = s.keel.log.filter((r) => r.m !== 'GET');
    expect([w.m, w.path, JSON.parse(w.body!), w.ifMatch]).toEqual(['PATCH', `/zone/${FEN}/`, { start_date: -5, end_date: 200 }, `"${seq}"`]);
    expect(s.board.undoSaid).toBe('Undo changing the dates of The Fen');
  });
  it('the table, when it is asked for', () => {
    expect(lines.length).toBe(Object.keys(WRITES).length * Object.keys(NEXT).length * 5);
    if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.TABLE) console.log(`DATES ${lines.length}\n${lines.join('\n')}`);
  });
});
