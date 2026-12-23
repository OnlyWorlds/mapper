// Regions and lines on the board's queue, against the played server (walk/keel.mjs).
import { describe, expect, it } from 'vitest';
import { keelFetch, playedKeel } from '../../walk/keel.mjs';
import { elsewhereWords, redoWords, undoWords, SIGN_IN_AGAIN_LINE } from '../core/board';
import { movePoint, moveShape, insertPoint, readOutline, removePoint, type Outline } from '../core/outline';
import { drawn, finish, press, startDrawing, type Aim } from '../core/outline-draw';
import { zoneRemoved } from '../core/outline-diff';
import { WorldStore } from '../core/store';
import type { Row } from '../core/types';
import { zoneBackAlreadyWords, zoneGoneWords, zoneMapGoneWords } from '../core/zone-words';
import { ReadQueue } from '../net/api';
import { WriteClient } from '../net/write';
import { Board } from './board';
import type { ZoneEnd } from './zones';

const id = (n: number) => `0195e000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [W, MAP, OTHER, FEN, BEN, PIN] = [1, 2, 3, 4, 5, 6].map(id);
const OWNER = 'ow_w_owner000000000000000000000000';
const FRAME = { w: 2000, h: 2000 };
const mk = (n: number, x: number, y: number, order: number, more: object = {}): Row => ({ id: id(n), name: '', zone: FEN, map: MAP, x, y, order, ...more });
const SQUARE = [mk(20, 100, 100, 0, { description: 'the ford' }), mk(21, 300, 100, 1), mk(22, 300, 300, 2), mk(23, 100, 300, 3)];
const headers = { 'content-type': 'application/json' };
const fails = (status: number, code: string, more: object = {}, h: object = {}) => ({ status, headers: { ...headers, ...h }, body: JSON.stringify({ error: { code, message: 'x', ...more } }) });

function setup({ worldPin = null as string | null, markers = SQUARE, zone = {} as object, extraFields = {} as Record<string, string[]>, wrap = (f: typeof fetch) => f } = {}) {
  const keel = playedKeel({
    extraFields,
    worlds: [{ id: W, name: 'World', pin: worldPin, rows: {
      map: [{ id: MAP, name: 'Isle', ...{ width: 2000, height: 2000 } }, { id: OTHER, name: 'Far', width: 900, height: 900 }],
      character: [{ id: BEN, name: 'Ben' }],
      zone: [{ id: FEN, name: 'The Fen', shape: 'polygon', supertype: 'Marsh', ...zone }],
      marker: markers, pin: [{ id: PIN, name: '', map: MAP, element_type: 'character', element_id: BEN, x: 50, y: 60 }],
    } }],
    keys: { [OWNER]: { world: W, scope: 'write', kind: 'owner', role: 'owner', account: 'acc' } },
  });
  const store = new WorldStore();
  for (const t of ['map', 'character', 'zone', 'marker', 'pin']) store.put(t, keel.rows(W, t));
  const world = { store, pinCounts: new Map([[MAP, 1]]), elements: new Map<string, unknown>(), lists: new Map<string, Row[]>([['zone', keel.rows(W, 'zone')]]), meta: { counts: { types: { pin: 1, zone: 1, marker: markers.length } as Record<string, unknown> } } };
  const board = new Board(new WriteClient({ key: OWNER, pin: null, queue: new ReadQueue(), baseUrl: 'https://www.onlyworlds.com/api/v2', fetch: wrap(keelFetch(keel)), timeoutMs: 2000 }), world);
  board.open();
  const idle = async () => {
    for (let i = 0; i < 1500 && (board.unconfirmed && !board.ask && !board.statusRetry); i++) await new Promise((r) => setTimeout(r, 4));
  };
  /** The outline as the world has it, in its order; and as the page holds it. */
  const outlineOf = (rows: Row[], zone: string): Outline | null => {
    const z = keel.row(W, 'zone', zone);
    return z ? readOutline(z, rows, MAP) : null;
  };
  const there = (zone = FEN) => outlineOf(keel.rows(W, 'marker'), zone)?.points.map((p) => [p.x, p.y]) ?? null;
  const here = (zone = FEN): Outline => readOutline(store.get(zone)!, store.onMap('marker', MAP), MAP);
  const sent = () => keel.log.filter((r) => r.m !== 'GET').map((r) => `${r.m} ${r.path.split('/')[1]}`);
  const clear = () => void (keel.log.length = 0);
  const undo = async () => (board.undoLast(), idle());
  const redo = async () => (board.redoLast(), idle());
  const ask = () => zoneRemoved(keel.row(W, 'zone', FEN)!, keel.rows(W, 'marker').filter((m) => m.zone === FEN), MAP);
  return { keel, store, world, board, idle, there, here, sent, clear, undo, redo, ask };
}

const aim: Aim = { points: [], px: 0, closePx: 1, scale: 1, free: true };
/** A region drawn by presses. */
function draw(points: [number, number][], shape: 'polygon' | 'line' = 'polygon', zone = crypto.randomUUID()): Outline {
  let d = startDrawing(shape, FRAME);
  for (const [x, y] of points) d = press(d, { x, y }, aim);
  return drawn(finish(d), zone, MAP, () => crypto.randomUUID())!;
}
const TRIANGLE: [number, number][] = [[500, 500], [700, 500], [600, 700]];

describe('a region drawn', () => {
  it('is one batch: the Zone, then its Markers, its shape always written, and lands with what the page needs to change it', async () => {
    const { board, keel, world, idle, there, sent, store } = setup();
    const o = draw(TRIANGLE);
    const ends: ZoneEnd[] = [];
    expect(board.zones.draw(o, { name: 'Thorn', supertype: 'Forest', atlas_color: '#8a58c4', atlas_opacity: 0.4 }, (e) => ends.push(e))).toBe(true);
    // Drawn as it will be before the answer comes.
    expect(board.zones.drafts).toHaveLength(1);
    expect(board.busy.has(o.zone)).toBe(true);
    await idle();
    expect(sent()).toEqual(['POST bulk']);
    const body = JSON.parse(keel.log.find((r) => r.m === 'POST')!.body!);
    expect([body.atomic, body.create_only, body.items.map((i: { type: string }) => i.type)]).toEqual([true, true, ['zone', 'marker', 'marker', 'marker']]);
    expect(keel.row(W, 'zone', o.zone)).toMatchObject({ name: 'Thorn', shape: 'polygon', supertype: 'Forest', atlas_color: '#8a58c4', atlas_opacity: 0.4 });
    expect(there(o.zone)).toEqual(TRIANGLE);
    expect(keel.rows(W, 'marker').filter((m) => m.zone === o.zone).map((m) => m.order)).toEqual([0, 100, 200]);
    expect(store.get(o.zone)?.change_seq).toEqual(expect.any(Number));
    expect([world.meta.counts.types.zone, world.meta.counts.types.marker, world.lists.get('zone')!.length]).toEqual([2, 7, 2]);
    expect([ends, board.zones.drafts.length, board.busy.size, board.status, board.saves]).toEqual([['landed'], 0, 0, null, 1]);
    expect(undoWords(board.undoTop!)).toBe('Undo drawing Thorn');
  });

  it('a line keeps its shape, and one of over 999 points goes on in a second batch, the Zone in the first', async () => {
    const { board, keel, idle, there } = setup();
    const many = Array.from({ length: 1500 }, (_, i) => [i, i % 2] as [number, number]);
    const o = draw(many, 'line');
    board.zones.draw(o, { name: 'The long road' });
    await idle();
    const sizes = keel.log.filter((r) => r.path.startsWith('/bulk')).map((r) => JSON.parse(r.body!).items.map((i: { type: string }) => i.type)).map((t: string[]) => [t.length, t[0], t.filter((x) => x === 'zone').length]);
    expect(sizes).toEqual([[1000, 'zone', 1], [501, 'marker', 0]]);
    expect(keel.row(W, 'zone', o.zone)!.shape).toBe('line');
    expect(there(o.zone)).toEqual(many);
  });

  it('a lost answer is settled by a read, landed or not: one region, never two', async () => {
    for (const then of ['lose', 'drop', 'gateway'] as const) {
      const { board, keel, idle, there, sent } = setup();
      keel.fault({ on: (r: { path: string }) => r.path.startsWith('/bulk'), then });
      const o = draw(TRIANGLE);
      board.zones.draw(o, { name: 'Thorn' });
      await idle();
      expect(there(o.zone), then).toEqual(TRIANGLE);
      expect(keel.rows(W, 'zone')).toHaveLength(2);
      expect(sent(), then).toEqual(then === 'drop' ? ['POST bulk', 'POST bulk'] : ['POST bulk']);
      expect(board.status).toBeNull();
    }
  });

  it('a batch that lands late, after it was looked for and sent again, makes no second region and changes nothing', async () => {
    for (const when of ['before the second send', 'after it'] as const) {
      const { board, keel, idle, there } = setup();
      keel.fault({ on: (r: { path: string }) => r.path.startsWith('/bulk'), then: 'late' });
      if (when === 'before the second send') keel.fault({ on: (r: { path: string }) => r.path.startsWith('/bulk'), then: () => { keel.land(); return null; } });
      const o = draw(TRIANGLE);
      board.zones.draw(o, { name: 'Thorn' });
      await idle();
      keel.land();
      expect([board.status, there(o.zone), keel.rows(W, 'zone').length, keel.rows(W, 'marker').length], when).toEqual([null, TRIANGLE, 2, 7]);
    }
  });

  it('with the answer and its read lost it waits, says so, and Try again makes the same one', async () => {
    let off = false;
    const { board, keel, idle, there } = setup({ wrap: (f) => async (i, init) => { if (off) throw new TypeError('Failed to fetch'); return f(i, init); } });
    keel.fault({ on: (r: { path: string }) => r.path.startsWith('/bulk'), then: () => { off = true; return null; } });
    const o = draw(TRIANGLE);
    const ends: ZoneEnd[] = [];
    // The write lands, and then nothing answers: not its own read, not the next one.
    board.zones.draw(o, { name: 'Thorn' }, (e) => ends.push(e));
    await idle();
    expect(board.status).toBe('The region is saved, and could not be read back. Check your connection and try again.');
    expect([ends, board.statusRetry, board.unconfirmed, board.zones.drafts.length]).toEqual([['waits'], true, true, 1]);
    off = false;
    board.retry();
    await idle();
    expect([ends, board.status, there(o.zone)]).toEqual([['waits', 'landed'], null, TRIANGLE]);
    expect(keel.rows(W, 'zone')).toHaveLength(2);
  });

  it('never reached the server: the words of the house, and nothing drawn is lost', async () => {
    let off = true;
    const { board, idle, there } = setup({ wrap: (f) => async (i, init) => { if (off) throw new TypeError('Failed to fetch'); return f(i, init); } });
    const o = draw(TRIANGLE);
    board.zones.draw(o, { name: 'Thorn' });
    await idle();
    expect(board.status).toBe('Could not save the region. Check your connection and try again.');
    expect(there(o.zone)).toBeNull();
    off = false;
    board.retry();
    await idle();
    expect(there(o.zone)).toEqual(TRIANGLE);
  });

  it('is held for the PIN with nothing written, and goes once it is given; not given, it is not saved', async () => {
    const { board, idle, there, keel } = setup({ worldPin: '4321' });
    const o = draw(TRIANGLE);
    board.zones.draw(o, { name: 'Thorn' });
    await idle();
    expect(board.ask).not.toBeNull();
    await board.submitPin('4321');
    await idle();
    expect(there(o.zone)).toEqual(TRIANGLE);
    const s = setup({ worldPin: '4321' });
    const ends: ZoneEnd[] = [];
    s.board.zones.draw(draw(TRIANGLE), { name: 'Thorn' }, (e) => ends.push(e));
    await s.idle();
    s.board.cancelPin();
    expect([ends, s.board.zones.drafts.length, s.keel.rows(W, 'zone').length]).toEqual([['not'], 0, 1]);
    expect(keel.rows(W, 'zone')).toHaveLength(2);
  });

  it('on a map that has left the world it is not saved, and the words say why', async () => {
    const { board, keel, idle } = setup();
    keel.deleteDirect(W, 'map', MAP);
    board.zones.draw(draw(TRIANGLE), { name: 'Thorn' });
    await idle();
    expect(board.status).toBe(zoneMapGoneWords('Thorn'));
    expect(keel.rows(W, 'zone')).toHaveLength(1);
  });
});

describe('an outline changed', () => {
  it('is sent write by write, each patch and delete on the seq just read, never as a batch', async () => {
    const { board, keel, idle, here, there } = setup();
    const before = here();
    let o = insertPoint(before, { x: 200, y: 100 }, FRAME, () => id(90)).outline;
    o = removePoint(movePoint(o, id(22), { x: 400, y: 400 }, FRAME, null), id(20));
    // Its rows were written since the page read them, with nothing of the outline changed: the seqs are read again.
    const seq = keel.patchDirect(W, 'marker', id(22), { description: 'a new word' }).change_seq;
    expect(board.zones.outline(before, o)).toBe(true);
    await idle();
    expect(there()).toEqual([[200, 100], [300, 100], [400, 400], [100, 300]]);
    const writes = keel.log.filter((r) => r.m !== 'GET');
    expect(writes.some((r) => r.path.startsWith('/bulk'))).toBe(false);
    for (const r of writes) expect(r.m === 'POST' ? r.idem : r.ifMatch, `${r.m} ${r.path}`).toMatch(r.m === 'POST' ? /./ : /^"\d+"$/);
    expect(writes.find((r) => r.m === 'PATCH' && r.path.includes(id(22)) && r.body!.includes('400'))!.ifMatch).not.toBe(`"${before.points[2].row!.change_seq}"`);
    expect(seq).toBeGreaterThan(before.points[2].row!.change_seq as number);
    expect(here().points.map((p) => [p.x, p.y])).toEqual(there());
    expect(undoWords(board.undoTop!)).toBe('Undo changing the outline of The Fen');
  });

  it('changed by someone since it began: nothing is sent, and it is shown as it is now', async () => {
    const { board, keel, idle, here, there, sent } = setup();
    const before = here();
    keel.patchDirect(W, 'marker', id(23), { x: 90 });
    board.zones.outline(before, movePoint(before, id(20), { x: 5, y: 5 }, FRAME, null));
    await idle();
    expect(sent()).toEqual([]);
    expect(board.status).toBe(elsewhereWords('The Fen'));
    expect(there()).toEqual([[100, 100], [300, 100], [300, 300], [90, 300]]);
    expect(here().points.map((p) => [p.x, p.y])).toEqual(there());
    expect([board.undoTop, board.busy.size]).toEqual([null, 0]);
  });

  it('refused half way: it stops, nothing of theirs is written over, the part of it in the world is said, and Undo takes that part back', async () => {
    const { board, keel, idle, here, there, undo } = setup();
    const before = here();
    const moved = moveShape(before, { x: 10, y: 0 }, FRAME);
    // Someone moves the third point while the second is being written.
    let n = 0;
    keel.fault({ on: (r: { m: string }) => r.m === 'PATCH' && ++n === 2, then: () => { keel.patchDirect(W, 'marker', id(22), { x: 999, y: 999 }); return null; } });
    board.zones.outline(before, moved);
    await idle();
    expect(there()).toEqual([[110, 100], [310, 100], [999, 999], [100, 300]]);
    expect(here().points.map((p) => [p.x, p.y])).toEqual(there());
    expect(board.status).toBe('Someone changed The Fen while your change was being saved, so the rest was not sent. It is shown as it is now. In the world from your change: 2 of 4 moved points.');
    await undo();
    expect(there()).toEqual([[100, 100], [300, 100], [999, 999], [100, 300]]);
  });

  it('deleted by someone meanwhile: said, and it leaves the map', async () => {
    const { board, keel, idle, here, store, world } = setup();
    const before = here();
    for (const m of SQUARE) keel.deleteDirect(W, 'marker', m.id);
    keel.deleteDirect(W, 'zone', FEN);
    board.zones.outline(before, movePoint(before, id(20), { x: 5, y: 5 }, FRAME, null));
    await idle();
    expect(board.status).toBe(zoneGoneWords('The Fen'));
    expect([store.has(FEN), store.onMap('marker', MAP).length, world.lists.get('zone')!.length]).toEqual([false, 0, 0]);
  });

  it('a lost answer in the middle is looked for, and no write goes twice', async () => {
    for (const then of ['lose', 'drop'] as const) for (const m of ['POST', 'PATCH', 'DELETE']) {
      const { board, keel, idle, here, there } = setup();
      const before = here();
      let o = insertPoint(before, { x: 100, y: 200 }, FRAME, () => id(90)).outline;
      o = removePoint(movePoint(o, id(21), { x: 310, y: 90 }, FRAME, null), id(22));
      keel.fault({ on: (r: { m: string }) => r.m === m, then });
      board.zones.outline(before, o);
      await idle();
      expect(there(), `${then} ${m}`).toEqual([[100, 100], [310, 90], [100, 300], [100, 200]]);
      expect(board.status).toBeNull();
      expect(keel.log.filter((r) => r.m === m), `${then} ${m}`).toHaveLength(then === 'lose' ? 1 : 2);
    }
  });

  it('a server that cannot answer now keeps the change, and Try again sends the rest of it', async () => {
    const { board, keel, idle, here, there } = setup();
    const before = here();
    let n = 0;
    keel.fault({ on: (r: { m: string }) => r.m === 'PATCH' && ++n === 3, then: fails(500, 'internal') });
    board.zones.outline(before, moveShape(before, { x: 10, y: 0 }, FRAME));
    await idle();
    expect(board.status).toBe('The Fen was not saved: OnlyWorlds could not answer. Try again. In the world from your change: 2 of 4 moved points.');
    expect([board.statusRetry, board.zones.held(FEN)]).toEqual([true, true]);
    board.retry();
    await idle();
    expect(there()).toEqual([[110, 100], [310, 100], [310, 300], [110, 300]]);
    expect(keel.log.filter((r) => r.m === 'PATCH')).toHaveLength(5);
    expect(undoWords(board.undoTop!)).toBe('Undo changing the outline of The Fen');
  });

  it('of 200 points says how far it is, holds other acts on that region back, and waits out the server’s own limit', async () => {
    const ring = Array.from({ length: 200 }, (_, i) => mk(1000 + i, Math.round(1000 + 500 * Math.cos(i / 32)), Math.round(1000 + 500 * Math.sin(i / 32)), i));
    const { board, keel, idle, here, there } = setup({ markers: ring });
    const said = new Set<string>();
    board.on(() => board.zones.savingLine && said.add(board.zones.savingLine));
    const before = here();
    let n = 0;
    keel.fault({ on: (r: { m: string }) => r.m === 'PATCH' && ++n === 60, then: fails(429, 'rate_limited', {}, { 'retry-after': '1' }) });
    board.zones.outline(before, moveShape(before, { x: 7, y: 7 }, FRAME));
    expect(board.zones.held(FEN)).toBe(true);
    expect(board.zones.fields(FEN, MAP, { name: 'Other' }, 'name')).toBe(false);
    expect(board.zones.outline(before, moveShape(before, { x: 9, y: 9 }, FRAME))).toBe(false);
    // A Pin takes its act meanwhile, behind it.
    expect(board.move(PIN, 70, 70)).toBe(true);
    await idle();
    expect(there()!.every(([x, y], i) => x === (ring[i].x as number) + 7 && y === (ring[i].y as number) + 7)).toBe(true);
    expect(said.has('Saving the outline, 40 of 200')).toBe(true);
    expect(board.zones.savingLine).toBeNull();
    expect(keel.row(W, 'pin', PIN)!.x).toBe(70);
  }, 20_000);

  it('a change that changes nothing sends nothing', () => {
    const { board, here } = setup();
    expect(board.zones.outline(here(), here())).toBe(false);
    expect(board.unconfirmed).toBe(false);
  });
});

describe('the fields of a region', () => {
  it('are saved one at a time on the seq read, two in a row too, and go back one by one', async () => {
    const { board, keel, idle, sent, undo } = setup();
    expect(board.zones.fields(FEN, MAP, { name: 'Fenmere' }, 'name')).toBe(true);
    // The next one may be left before the first has landed.
    expect(board.zones.fields(FEN, MAP, { atlas_color: '#c93a34' }, 'colour')).toBe(true);
    await idle();
    expect(sent()).toEqual(['PATCH zone', 'PATCH zone']);
    expect(keel.log.filter((r) => r.m === 'PATCH').every((r) => /^"\d+"$/.test(r.ifMatch ?? ''))).toBe(true);
    expect(keel.row(W, 'zone', FEN)).toMatchObject({ name: 'Fenmere', atlas_color: '#c93a34', supertype: 'Marsh' });
    expect(undoWords(board.undoTop!)).toBe('Undo changing the colour of Fenmere');
    await undo();
    expect(keel.row(W, 'zone', FEN)!.atlas_color).toBeNull();
    expect(undoWords(board.undoTop!)).toBe('Undo renaming The Fen');
    await undo();
    expect(keel.row(W, 'zone', FEN)!.name).toBe('The Fen');
    expect(board.status).toBeNull();
  });

  it('changed by someone since the page read it: theirs stays, and it is said', async () => {
    const { board, keel, idle } = setup();
    keel.patchDirect(W, 'zone', FEN, { name: 'Theirs' });
    board.zones.fields(FEN, MAP, { supertype: 'Bog' }, 'kind');
    await idle();
    expect(keel.row(W, 'zone', FEN)).toMatchObject({ name: 'Theirs', supertype: 'Marsh' });
    expect(board.status).toBe(elsewhereWords('The Fen'));
  });

  it('a link that Zone holds can still be taken back after its name changed here', async () => {
    const { board, keel, idle, undo } = setup();
    keel.worlds.get(W)!.rows.get('phenomenon')!.set(id(77), { id: id(77), name: 'Mist', type: 'phenomenon', change_seq: 1 });
    board.link({ holder: { id: FEN, type: 'zone', name: 'The Fen' }, other: { id: id(77), type: 'phenomenon', name: 'Mist' }, field: 'phenomena', kind: 'multi_link' } as never);
    await idle();
    board.zones.fields(FEN, MAP, { name: 'Fenmere' }, 'name');
    await idle();
    await undo();
    await undo();
    expect(keel.row(W, 'zone', FEN)).toMatchObject({ name: 'The Fen', phenomena: [] });
    expect(board.status).toBeNull();
  });
});

describe('a region deleted', () => {
  it('its Markers go first, then the Zone, each on its seq; Undo brings it back under its own ids, with all it held', async () => {
    const { board, keel, idle, there, ask, undo, redo, world } = setup();
    const was = [keel.row(W, 'zone', FEN), ...keel.rows(W, 'marker')].map((r) => ({ ...r!, change_seq: 0, created_by: null, changed_client: null }));
    expect(ask().elsewhere).toBe(0);
    expect(board.zones.remove(FEN, MAP, ask().difference)).toBe(true);
    await idle();
    const del = keel.log.filter((r) => r.m === 'DELETE');
    expect(del.map((r) => r.path.split('/')[1])).toEqual(['marker', 'marker', 'marker', 'marker', 'zone']);
    expect(del.every((r) => /^"\d+"$/.test(r.ifMatch ?? ''))).toBe(true);
    expect([keel.row(W, 'zone', FEN), keel.rows(W, 'marker').length, world.meta.counts.types.zone, world.lists.get('zone')!.length]).toEqual([null, 0, 0, 0]);
    expect(undoWords(board.undoTop!)).toBe('Undo deleting The Fen');
    await undo();
    expect([keel.row(W, 'zone', FEN), ...keel.rows(W, 'marker')].map((r) => ({ ...r!, change_seq: 0, created_by: null, changed_client: null })).sort((a, b) => (a.id < b.id ? -1 : 1))).toEqual(was.sort((a, b) => (a.id < b.id ? -1 : 1)));
    expect(redoWords(board.redoTop!.name, (board.redoTop as { zone?: never }).zone)).toBe('Redo deleting The Fen');
    await redo();
    expect(there()).toBeNull();
    await undo();
    expect(there()).toEqual([[100, 100], [300, 100], [300, 300], [100, 300]]);
    expect(board.status).toBeNull();
  });

  it('comes back with a field this page does not know, on it and on its points; one the server keeps to itself is left out, and it can still be deleted again', async () => {
    const known = setup({ zone: { climate: { wet: true } }, markers: [{ ...SQUARE[0], depth_note: 'deep' }, ...SQUARE.slice(1)], extraFields: { zone: ['climate'], marker: ['depth_note'] } });
    known.board.zones.remove(FEN, MAP, known.ask().difference);
    await known.idle();
    await known.undo();
    expect([known.keel.row(W, 'zone', FEN)!.climate, known.keel.row(W, 'marker', id(20))!.depth_note]).toEqual([{ wet: true }, 'deep']);
    const { board, keel, idle, undo, redo, there, ask } = setup({ zone: { seen_count: 9 }, markers: SQUARE.map((m) => ({ ...m, seen_count: 1 })) });
    board.zones.remove(FEN, MAP, ask().difference);
    await idle();
    await undo();
    expect([board.status, there()?.length, 'seen_count' in keel.row(W, 'zone', FEN)!]).toEqual([null, 4, false]);
    await redo();
    expect([board.status, keel.row(W, 'zone', FEN)]).toEqual([null, null]);
  });

  it('a point taken out comes back with such a field too, or without it where the server will not have it', async () => {
    for (const extraFields of [{ marker: ['depth_note'] }, {}] as Record<string, string[]>[]) {
      const { board, keel, idle, here, undo, there } = setup({ markers: [{ ...SQUARE[0], depth_note: 'deep' }, ...SQUARE.slice(1)], extraFields });
      board.zones.outline(here(), removePoint(here(), id(20)));
      await idle();
      await undo();
      expect([board.status, there()?.length, keel.row(W, 'marker', id(20))!.depth_note]).toEqual([null, 4, extraFields.marker ? 'deep' : undefined]);
    }
  });

  it('what the server clears with it, the links to it, is no one’s change: the rows that held one can be changed and taken back as before', async () => {
    const { board, keel, idle, ask, undo, store } = setup();
    // Another region linked to it, and a Pin that places it, both put there on this board.
    const o = draw(TRIANGLE);
    board.zones.draw(o, { name: 'Thorn', linked_zones: [FEN] });
    await idle();
    const pin = board.place(MAP, { id: FEN, type: 'zone', name: 'The Fen' }, 200, 200);
    await idle();
    board.zones.remove(FEN, MAP, ask().difference);
    await idle();
    expect([keel.row(W, 'zone', o.zone)!.linked_zones, keel.row(W, 'pin', pin)!.element_id]).toEqual([[], null]);
    expect([store.get(o.zone)!.change_seq, store.get(pin)!.change_seq]).toEqual([keel.row(W, 'zone', o.zone)!.change_seq, keel.row(W, 'pin', pin)!.change_seq]);
    board.zones.fields(o.zone, MAP, { name: 'Thornmere' }, 'name');
    await idle();
    expect([board.status, keel.row(W, 'zone', o.zone)!.name]).toEqual([null, 'Thornmere']);
    await undo();
    await undo();
    expect(keel.row(W, 'zone', FEN)).not.toBeNull();
    await undo();
    expect([board.status, keel.row(W, 'pin', pin)]).toEqual([null, null]);
  });

  it('someone’s own change to such a row is still theirs: an undo of a Pin moved meanwhile is refused', async () => {
    const { board, keel, idle, ask, undo } = setup();
    const pin = board.place(MAP, { id: FEN, type: 'zone', name: 'The Fen' }, 200, 200);
    await idle();
    keel.patchDirect(W, 'pin', pin, { x: 777 });
    board.zones.remove(FEN, MAP, ask().difference);
    await idle();
    await undo();
    await undo();
    expect(keel.row(W, 'pin', pin)).toMatchObject({ x: 777 });
    expect(board.status).toMatch(/was changed somewhere else/);
  });

  it('on another map too: only this map’s points go, and the Zone stays with the rest', async () => {
    const { board, keel, idle, ask, undo } = setup({ markers: [...SQUARE, mk(30, 5, 5, 0, { map: OTHER }), mk(31, 9, 5, 1, { map: OTHER })] });
    expect(ask().elsewhere).toBe(2);
    board.zones.remove(FEN, MAP, ask().difference);
    await idle();
    expect(keel.row(W, 'zone', FEN)).not.toBeNull();
    expect(keel.rows(W, 'marker').map((m) => m.id)).toEqual([id(30), id(31)]);
    await undo();
    expect(keel.rows(W, 'marker')).toHaveLength(6);
  });

  it('this page’s own changes on their way are no one else’s: deleted all the same, and Undo has them', async () => {
    const { board, keel, idle, ask, undo } = setup();
    const asked = ask().difference;
    board.zones.fields(FEN, MAP, { name: 'Fenmere' }, 'name');
    board.zones.fields(FEN, MAP, { atlas_color: '#c93a34' }, 'colour');
    expect(board.zones.remove(FEN, MAP, asked)).toBe(true);
    await idle();
    expect([board.status, keel.row(W, 'zone', FEN)]).toEqual([null, null]);
    await undo();
    expect(keel.row(W, 'zone', FEN)).toMatchObject({ name: 'Fenmere', atlas_color: '#c93a34' });
  });

  it('someone else’s change to it since the question is still theirs: nothing goes', async () => {
    const { board, keel, idle, ask, sent } = setup();
    const asked = ask().difference;
    keel.patchDirect(W, 'zone', FEN, { name: 'Theirs' });
    board.zones.remove(FEN, MAP, asked);
    await idle();
    expect(sent()).toEqual([]);
    expect(board.status).toBe(elsewhereWords('The Fen', 'deleted'));
  });

  it('a point added since the question was asked is not taken with it: nothing goes', async () => {
    const { board, keel, idle, ask, sent } = setup();
    const asked = ask().difference;
    keel.handle({ method: 'POST', url: 'https://www.onlyworlds.com/api/v2/marker/', headers: { 'api-key': OWNER }, body: JSON.stringify({ id: id(40), name: '', zone: FEN, map: MAP, x: 1, y: 1, order: 9 }) });
    keel.log.length = 0;
    board.zones.remove(FEN, MAP, asked);
    await idle();
    expect(sent()).toEqual([]);
    expect(board.status).toBe(elsewhereWords('The Fen', 'deleted'));
  });
});

describe('undo and redo, on the board’s own list', () => {
  it('one press takes back the last act whatever it was, and redo does a region’s again', async () => {
    const { board, keel, idle, here, there, undo, redo } = setup();
    const a = here();
    board.zones.outline(a, movePoint(a, id(20), { x: 50, y: 50 }, FRAME, null));
    await idle();
    board.move(PIN, 400, 400);
    await idle();
    const o = draw(TRIANGLE);
    board.zones.draw(o, { name: 'Thorn' });
    await idle();
    board.zones.fields(o.zone, MAP, { name: 'Thornmere' }, 'name');
    await idle();
    await undo();
    expect(keel.row(W, 'zone', o.zone)!.name).toBe('Thorn');
    await undo();
    expect([keel.row(W, 'zone', o.zone), keel.rows(W, 'marker').length]).toEqual([null, 4]);
    await undo();
    expect(keel.row(W, 'pin', PIN)).toMatchObject({ x: 50, y: 60 });
    await undo();
    expect(there()![0]).toEqual([100, 100]);
    expect(board.undoTop).toBeNull();
    // Every region's act again, in the order they were made.
    await redo();
    expect(there()![0]).toEqual([50, 50]);
    await redo();
    expect(there(o.zone)).toEqual(TRIANGLE);
    await redo();
    expect(keel.row(W, 'zone', o.zone)!.name).toBe('Thornmere');
    expect(board.redoTop).toBeNull();
    // A new act ends redo.
    await undo();
    expect(board.redoTop).not.toBeNull();
    board.move(PIN, 9, 9);
    expect(board.redoTop).toBeNull();
    await idle();
  });

  it('an undo never writes over a newer change: it is refused unsent, and said', async () => {
    const { board, keel, idle, here, there, sent, clear, undo } = setup();
    const a = here();
    board.zones.outline(a, movePoint(a, id(20), { x: 50, y: 50 }, FRAME, null));
    await idle();
    keel.patchDirect(W, 'marker', id(20), { x: 7, y: 7 });
    clear();
    await undo();
    expect(sent()).toEqual([]);
    expect(there()![0]).toEqual([7, 7]);
    expect(board.status).toBe(elsewhereWords('The Fen', 'undone'));
    expect(here().points[0]).toMatchObject({ x: 7, y: 7 });
    expect([board.undoTop, board.redoTop]).toEqual([null, null]);
  });

  it('a change of someone’s to another point leaves the undo standing', async () => {
    const { board, keel, idle, here, there, undo } = setup();
    const a = here();
    board.zones.outline(a, movePoint(a, id(20), { x: 50, y: 50 }, FRAME, null));
    await idle();
    keel.patchDirect(W, 'marker', id(22), { x: 700, y: 700 });
    await undo();
    expect(there()).toEqual([[100, 100], [300, 100], [700, 700], [100, 300]]);
  });

  it('put back by someone else first: theirs stays', async () => {
    const { board, keel, idle, ask, undo } = setup();
    board.zones.remove(FEN, MAP, ask().difference);
    await idle();
    keel.handle({ method: 'POST', url: 'https://www.onlyworlds.com/api/v2/zone/', headers: { 'api-key': OWNER }, body: JSON.stringify({ id: FEN, name: 'Theirs' }) });
    await undo();
    expect(keel.row(W, 'zone', FEN)!.name).toBe('Theirs');
    expect(keel.rows(W, 'marker')).toHaveLength(0);
    expect(board.status).toBe(zoneBackAlreadyWords('The Fen'));
  });

  it('an undo the server refuses for now goes on when it can, and one it refuses for good is kept', async () => {
    const { board, keel, idle, here, there, undo } = setup();
    const a = here();
    board.zones.outline(a, movePoint(a, id(20), { x: 50, y: 50 }, FRAME, null));
    await idle();
    keel.fault({ on: (r: { m: string }) => r.m === 'PATCH', then: fails(403, 'permission_denied') });
    await undo();
    expect(there()![0]).toEqual([50, 50]);
    expect(undoWords(board.undoTop!)).toBe('Undo changing the outline of The Fen');
    keel.fault({ on: (r: { m: string }) => r.m === 'PATCH', then: fails(503, 'unavailable') });
    await undo();
    expect(there()![0]).toEqual([100, 100]);
  });
});

describe('what ends the board ends these acts', () => {
  it('a sign-in that ends half way through: the write on the wire finishes, no other goes, and it is counted', async () => {
    let board: Board | null = null;
    let dropped = -1;
    const s = setup();
    board = s.board;
    const before = s.here();
    let n = 0;
    s.keel.fault({ on: (r: { m: string }) => r.m === 'PATCH' && ++n === 2, then: () => { expect(board!.pending().cut).toBe(1); dropped = board!.end(SIGN_IN_AGAIN_LINE); return null; } });
    board.zones.outline(before, moveShape(before, { x: 10, y: 0 }, FRAME));
    await board.idle();
    expect(s.sent()).toEqual(['PATCH marker', 'PATCH marker']);
    // Counted by its own words, not as "a change".
    expect([dropped, board.lost]).toEqual([0, ['Your changes to the outline of The Fen were saved only in part.']]);
    expect([board.zones.drafts.length, board.busy.size, board.unconfirmed]).toEqual([0, 0, false]);
    expect(board.status).toBe('The Fen was not saved: the sign-in ended first. Sign in again to keep placing. In the world from your change: 2 of 4 moved points.');
    expect(board.zones.draw(draw(TRIANGLE), { name: 'Thorn' })).toBe(false);
  });

  it('a key no longer taken: said as for a Pin, and nothing more is sent', async () => {
    const { board, keel, idle, here, there } = setup();
    keel.keys[OWNER].revoked = true;
    const a = here();
    board.zones.outline(a, movePoint(a, id(20), { x: 50, y: 50 }, FRAME, null));
    await idle();
    expect(board.status).toBe('The Fen was not saved: OnlyWorlds did not accept this key. Open the world again with a write key.');
    expect(there()![0]).toEqual([100, 100]);
    expect(board.busy.size).toBe(0);
  });

  it('leaving the map lets a save go on, and puts nothing on the next page’s Undo', async () => {
    const { board, idle, here, there } = setup();
    const a = here();
    board.zones.outline(a, moveShape(a, { x: 10, y: 0 }, FRAME));
    board.leave();
    board.open();
    await idle();
    expect(there()![0]).toEqual([110, 100]);
    expect(board.undoTop).toBeNull();
  });
});
