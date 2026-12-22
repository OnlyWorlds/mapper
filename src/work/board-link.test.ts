// The board's stage 2 against the played keel: sketches (page memory only), a sketch made an element
// and placed (two writes, the second only once the first landed), a line between two elements (a
// single link set, a list's add through the links route, under If-Match), their undos and refusals, and
// a Relation when no field fits.
import { describe, expect, it } from 'vitest';
import { keelFetch, playedKeel } from '../../walk/keel.mjs';
import {
  elsewhereWords, holderGoneWords, madeMapGoneWords, madeNotPlacedWords, notMadeWords, oldGoneWords, otherGoneWords, relationMadeWords, sketchesDroppedWords, staysWords, tooManyLinksWords, undoWords,
} from '../core/board';
import { offerSheet, relationPlan, type End } from '../core/link';
import { seqOf, WorldStore } from '../core/store';
import type { Row } from '../core/types';
import { ReadQueue } from '../net/api';
import { WriteClient } from '../net/write';
import { Board, type BoardOptions } from './board';

const W = '0195e100-0000-7000-8000-000000000001';
const MAP = '0195e100-0000-7000-8000-000000000002';
const ADA = '0195e100-0000-7000-8000-000000000003';
const BEN = '0195e100-0000-7000-8000-000000000004';
const HARBOUR = '0195e100-0000-7000-8000-000000000005';
const MILL = '0195e100-0000-7000-8000-000000000006';
const CAT = '0195e100-0000-7000-8000-000000000007';
const OWNER = 'ow_w_owner000000000000000000000000';
const BASE = 'https://www.onlyworlds.com/api/v2';
const FRAME = { w: 2000, h: 2000 };

function setup({ linkBar = 5000, wrap = (f: typeof fetch) => f, opts = {} as BoardOptions } = {}) {
  const keel = playedKeel({
    worlds: [{
      id: W, name: 'Link world', linkBar, rows: {
        map: [{ id: MAP, name: 'Plan', width: 2000, height: 2000 }],
        character: [{ id: ADA, name: 'Ada' }, { id: BEN, name: 'Ben' }],
        location: [{ id: HARBOUR, name: 'the Harbour', founders: [] }, { id: MILL, name: 'the Mill' }],
        creature: [{ id: CAT, name: 'the Cat' }],
      },
    }],
    keys: { [OWNER]: { world: W, scope: 'write', kind: 'owner', role: 'owner', account: 'acc-owner' } },
  });
  const client = new WriteClient({ key: OWNER, pin: null, queue: new ReadQueue(), baseUrl: BASE, fetch: wrap(keelFetch(keel)), timeoutMs: 2000 });
  const store = new WorldStore();
  for (const t of ['map', 'character', 'location', 'creature']) store.put(t, keel.rows(W, t));
  const lists = new Map<string, Row[]>([['character', keel.rows(W, 'character')]]);
  const world = { store, pinCounts: new Map<string, number>([[MAP, 0]]), elements: new Map<string, unknown>(), meta: { counts: { types: { pin: 0, map: 1, character: 2, relation: 0 } as Record<string, unknown> } }, lists };
  const board = new Board(client, world, opts);
  board.open();
  let reread = 0;
  board.rereadPins = () => void reread++;
  const idle = async () => {
    for (let i = 0; i < 400 && board.unconfirmed && !board.ask; i++) await new Promise((r) => setTimeout(r, 5));
  };
  const end = (id: string): End => ({ id, type: store.typeOf(id)!, name: String(store.get(id)?.name) });
  return { keel, client, store, world, board, idle, end, reread: () => reread };
}

describe('sketches', () => {
  it('are made, moved and deleted in page memory: nothing is sent', () => {
    const { board, client } = setup();
    const k = board.addSketch(MAP, '  Ada  ', 100, 200)!;
    expect(k.name).toBe('Ada');
    expect(board.addSketch(MAP, '   ', 1, 1)).toBeNull();
    board.moveSketch(MAP, k.id, 300, 400);
    expect(board.sketchesOn(MAP)).toEqual([{ id: k.id, name: 'Ada', x: 300, y: 400 }]);
    expect(board.holdsOnLeave).toBe(true);
    expect(board.canUndo).toBe(false);
    board.deleteSketch(MAP, k.id);
    expect(board.sketchesOn(MAP)).toEqual([]);
    expect(client.calls).toBe(0);
  });
  it('a Map no longer a board, or gone, drops them, said once; leaving the world drops them', () => {
    const { board } = setup();
    board.addSketch(MAP, 'A', 1, 1);
    board.addSketch(MAP, 'B', 2, 2);
    expect(board.dropSketches(MAP, 'board')).toBe(2);
    expect(board.status).toBe(sketchesDroppedWords(2, 'board'));
    expect(sketchesDroppedWords(1, 'gone')).toBe('1 sketch element was dropped: this map is no longer in the world.');
    board.addSketch(MAP, 'C', 3, 3);
    board.abandon();
    expect(board.sketchCount()).toBe(0);
  });
  it('a promote on a Map known gone sends nothing and drops the sketches', () => {
    const { board, client } = setup();
    const k = board.addSketch(MAP, 'Ada', 1, 1)!;
    board.mapGone(MAP);
    expect(board.sketchCount()).toBe(0);
    board.sketches.set(MAP, [k]);
    expect(board.promote(MAP, k.id, 'character', FRAME)).toBe(false);
    expect(client.calls).toBe(0);
    expect(board.status).toBe(sketchesDroppedWords(1, 'gone'));
  });
});

describe('a sketch made an element, then placed', () => {
  it('writes the element, then its Pin only once the element landed, then is on Undo; undo takes back the Pin only', async () => {
    const { board, keel, store, world, idle } = setup();
    const k = board.addSketch(MAP, 'Wren', 500.4, 2600)!;
    expect(board.promote(MAP, k.id, 'character', FRAME)).toBe(true);
    expect(board.sketchCount()).toBe(0);
    // Both saving: the element's id and the Pin's.
    expect(board.busy.size).toBe(2);
    await idle();
    const writes = keel.log.filter((r) => r.m === 'POST');
    expect(writes.map((r) => r.path)).toEqual(['/character/', '/pin/']);
    const el = JSON.parse(writes[0].body!);
    const pin = JSON.parse(writes[1].body!);
    expect(Object.keys(el).sort()).toEqual(['id', 'name']);
    expect(el.name).toBe('Wren');
    expect(pin).toEqual({ id: pin.id, name: 'Wren', map: MAP, element_type: 'character', element_id: el.id, x: 500, y: 2000 });
    expect(writes[0].idem).toBeTruthy();
    expect(writes[1].idem).toBeTruthy();
    expect(writes[1].at).toBeGreaterThanOrEqual(writes[0].at);
    expect(store.get(el.id)?.name).toBe('Wren');
    expect(world.lists.get('character')!.some((r) => r.id === el.id)).toBe(true);
    expect(world.pinCounts.get(MAP)).toBe(1);
    expect(board.busy.size).toBe(0);
    expect(board.undoTop).toMatchObject({ act: 'promote', pin: pin.id, name: 'Wren' });
    expect(undoWords(board.undoTop!)).toBe('Undo placing Wren');
    expect(board.undoLast()).toBe(true);
    await idle();
    expect(keel.row(W, 'pin', pin.id)).toBeNull();
    expect(keel.row(W, 'character', el.id)?.name).toBe('Wren');
    expect(board.status).toBe(staysWords('Wren'));
    expect(keel.log.filter((r) => r.m === 'DELETE').map((r) => r.path)).toEqual([`/pin/${pin.id}/`]);
  });
  it('step 1 refused: nothing is made, the sketch stays with words, and no Try again', async () => {
    const { board, keel, idle } = setup();
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/character/', then: { status: 400, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: { code: 'invalid_request', message: 'No.' } }) } });
    const k = board.addSketch(MAP, 'Wren', 10, 10)!;
    board.promote(MAP, k.id, 'character', FRAME);
    await idle();
    expect(board.sketchesOn(MAP).map((s) => s.name)).toEqual(['Wren']);
    expect(board.status).toBe(notMadeWords('Wren'));
    expect(board.statusRetry).toBe(false);
    expect(keel.log.filter((r) => r.path === '/pin/')).toHaveLength(0);
    expect(board.busy.size).toBe(0);
  });
  it('step 2 refused after step 1 landed: the element stays, the line offers Place it at the sketch’s place, nothing on Undo', async () => {
    const { board, keel, store, idle } = setup();
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/pin/', then: { status: 400, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: { code: 'invalid_request', message: 'No.' } }) } });
    const k = board.addSketch(MAP, 'Wren', 640, 480)!;
    board.promote(MAP, k.id, 'character', FRAME);
    await idle();
    const made = keel.rows(W, 'character').find((r) => r.name === 'Wren')!;
    expect(made).toBeTruthy();
    expect(store.get(made.id)).toBeTruthy();
    expect(board.sketchCount()).toBe(0);
    expect(board.drafts.size).toBe(0);
    expect(board.madeLine).toMatchObject({ words: madeNotPlacedWords('Wren'), mapId: MAP, place: { mapId: MAP, el: { id: made.id, type: 'character', name: 'Wren' }, x: 640, y: 480 } });
    expect(board.undoTop).toBeNull();
    const id = board.placeMade();
    await idle();
    expect(keel.row(W, 'pin', id)).toMatchObject({ element_id: made.id, x: 640, y: 480 });
    expect(board.madeLine).toBeNull();
  });
  it('placed another way after step 2 was refused: the line that offered Place it is over', async () => {
    const { board, keel, idle } = setup();
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/pin/', then: { status: 400, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: { code: 'invalid_request', message: 'No.' } }) } });
    const k = board.addSketch(MAP, 'Wren', 640, 480)!;
    board.promote(MAP, k.id, 'character', FRAME);
    await idle();
    board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 1, 1);
    await idle();
    expect(board.madeLine).not.toBeNull();
    board.place(MAP, board.madeLine!.place!.el, 10, 10);
    await idle();
    expect(board.madeLine).toBeNull();
    expect(board.placeMade()).toBe('');
  });
  it('step 2 refused because the Map is gone: said, no press, and the Map known gone', async () => {
    const { board, keel, idle } = setup();
    const k = board.addSketch(MAP, 'Wren', 1, 1)!;
    board.addSketch(MAP, 'Other', 5, 5);
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/pin/', then: () => (keel.deleteDirect(W, 'map', MAP), null) });
    board.promote(MAP, k.id, 'character', FRAME);
    await idle();
    expect(board.madeLine).toMatchObject({ words: madeMapGoneWords('Wren'), mapId: MAP, place: null, mapGone: true });
    expect(board.mapsGone.has(MAP)).toBe(true);
    expect(board.sketchCount()).toBe(0);
  });
  it('step 1 dropped unsent (the PIN not given): the sketch is a sketch again', async () => {
    const keel = playedKeel({ worlds: [{ id: W, pin: '1234', rows: { map: [{ id: MAP, name: 'Plan' }] } }], keys: { [OWNER]: { world: W, scope: 'write', kind: 'owner', role: 'owner', account: 'a' } } });
    const client = new WriteClient({ key: OWNER, pin: null, queue: new ReadQueue(), baseUrl: BASE, fetch: keelFetch(keel), timeoutMs: 2000 });
    const store = new WorldStore();
    const board = new Board(client, { store, pinCounts: new Map(), elements: new Map(), meta: { counts: null } });
    board.open();
    const k = board.addSketch(MAP, 'Wren', 1, 1)!;
    board.promote(MAP, k.id, 'character', FRAME);
    for (let i = 0; i < 400 && !board.ask; i++) await new Promise((r) => setTimeout(r, 5));
    expect(board.ask).not.toBeNull();
    board.cancelPin();
    expect(board.sketchesOn(MAP).map((s) => s.name)).toEqual(['Wren']);
    expect(board.busy.size).toBe(0);
    expect(keel.rows(W, 'character')).toHaveLength(0);
  });
  it('step 1 lost past settling stays as an unsettled create, never a sketch again, and settles on Try again', async () => {
    let lose = 2;
    const { board, keel, idle } = setup({ wrap: (f) => async (i, init) => {
      const url = String(typeof i === 'string' ? i : (i as Request).url);
      if (lose > 0 && /\/character\//.test(url)) {
        lose--;
        if ((init?.method ?? 'GET') === 'POST') await f(i, init);
        throw new TypeError('Failed to fetch');
      }
      return f(i, init);
    } });
    const k = board.addSketch(MAP, 'Wren', 1, 1)!;
    board.promote(MAP, k.id, 'character', FRAME);
    for (let i = 0; i < 400 && !board.statusRetry; i++) await new Promise((r) => setTimeout(r, 5));
    expect(board.pending().unsettled).toBe(1);
    expect(board.statusRetry).toBe(true);
    expect(board.sketchCount()).toBe(0);
    expect(board.busy.size).toBe(2);
    board.retry();
    await idle();
    expect(keel.rows(W, 'character').filter((r) => r.name === 'Wren')).toHaveLength(1);
    expect(keel.rows(W, 'pin')).toHaveLength(1);
    expect(board.busy.size).toBe(0);
  });
});

describe('a promote cut short', () => {
  it('a sign-out while the element is on the wire: no Pin is sent, and the late words reach the page', async () => {
    const late: string[] = [];
    const { board, keel } = setup({ opts: { onMadeAfterEnd: (w) => late.push(w), worldName: 'Saltmere' } });
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/character/', then: null, delayMs: 100 });
    const k = board.addSketch(MAP, 'Wren', 10, 10)!;
    board.promote(MAP, k.id, 'character', FRAME);
    await new Promise((r) => setTimeout(r, 20));
    expect(board.end('Sign in again to keep placing.')).toBe(0);
    await board.idle();
    await new Promise((r) => setTimeout(r, 150));
    expect(keel.rows(W, 'character').filter((r) => r.name === 'Wren')).toHaveLength(1);
    expect(keel.rows(W, 'pin')).toHaveLength(0);
    expect(late).toEqual(['Wren was made in Saltmere, but not placed on its map. Sign in again to place it.']);
    expect(board.madeLine).toMatchObject({ words: madeNotPlacedWords('Wren', true), mapId: MAP, place: null, byEnd: true });
    expect(board.homeLine()).toBe(late[0]);
  });
  it('the home says a made line the end set, or one not yet seen; never one the board showed, never its list words', async () => {
    const { board, keel, idle } = setup({ opts: { worldName: 'Saltmere' } });
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/pin/', then: { status: 400, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: { code: 'invalid_request', message: 'No.' } }) } });
    const k = board.addSketch(MAP, 'Wren', 10, 10)!;
    board.promote(MAP, k.id, 'character', FRAME);
    await idle();
    // Not yet seen on the board: the home says it, in its own words, naming the world.
    expect(board.homeLine()).toBe('Wren was made in Saltmere, but not placed on its map. Sign in again to place it.');
    board.madeSeen();
    board.open();
    expect(board.madeLine).toBeNull();
    // A second one, seen on the board before the end: not said again at the home.
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/pin/', then: { status: 400, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: { code: 'invalid_request', message: 'No.' } }) } });
    const k2 = board.addSketch(MAP, 'Gull', 10, 10)!;
    board.promote(MAP, k2.id, 'character', FRAME);
    await idle();
    board.madeSeen();
    board.end('Sign in again to keep placing.');
    expect(board.homeLine()).toBeNull();
  });
  it('a sign-out with the promote queued: the sketch comes back before the sketches are counted', async () => {
    const { board, keel } = setup();
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/pin/', then: null, delayMs: 200 });
    board.place(MAP, { id: BEN, type: 'character', name: 'Ben' }, 5, 5);
    const k = board.addSketch(MAP, 'Wren', 10, 10)!;
    board.promote(MAP, k.id, 'character', FRAME);
    expect(board.sketchCount()).toBe(0);
    board.end('Sign in again to keep placing.');
    expect(board.sketchCount()).toBe(1);
    await board.idle();
    expect(keel.rows(W, 'character').filter((r) => r.name === 'Wren')).toHaveLength(0);
  });
  it('a Leave while the element is on the wire: no Pin is queued; the element stays made and unplaced', async () => {
    const { board, keel } = setup();
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/character/', then: null, delayMs: 100 });
    const k = board.addSketch(MAP, 'Wren', 10, 10)!;
    board.promote(MAP, k.id, 'character', FRAME);
    await new Promise((r) => setTimeout(r, 20));
    board.abandon();
    await board.idle();
    await new Promise((r) => setTimeout(r, 150));
    expect(keel.rows(W, 'character').filter((r) => r.name === 'Wren')).toHaveLength(1);
    expect(keel.rows(W, 'pin')).toHaveLength(0);
    expect(board.madeLine?.words).toBe(madeNotPlacedWords('Wren'));
  });
  it('Place it with the tools off takes no act and keeps the line', async () => {
    const { board, keel, idle } = setup();
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/pin/', then: { status: 400, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: { code: 'invalid_request', message: 'No.' } }) } });
    const k = board.addSketch(MAP, 'Wren', 10, 10)!;
    board.promote(MAP, k.id, 'character', FRAME);
    await idle();
    expect(board.madeLine?.place).not.toBeNull();
    board.off = 'The tools are off.';
    expect(board.placeMade()).toBe('');
    expect(board.madeLine?.words).toBe(madeNotPlacedWords('Wren'));
    expect(keel.rows(W, 'pin')).toHaveLength(0);
  });
});

describe('Undo never names a Pin taken off', () => {
  it('from the press on Undo names neither its place nor the links of its element; they leave when it lands', async () => {
    const { board, store, end, idle } = setup();
    const pa = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    await idle();
    const ph = board.place(MAP, { id: HARBOUR, type: 'location', name: 'the Harbour' }, 300, 300);
    await idle();
    const offer = offerSheet({ start: end(ADA), other: end(HARBOUR), rowOf: (id) => store.get(id), nameOf: () => null, busy: () => false }).groups[0].offers.find((o) => o.field === 'birthplace')!;
    board.link(offer);
    await idle();
    expect(undoWords(board.undoTop!)).toBe('Undo linking Ada and the Harbour');
    expect(board.takeOut(pa)).toBe(true);
    // At the press, before the delete has landed: Undo names nothing of Ada's, and its entries wait.
    expect(board.unconfirmed).toBe(true);
    expect(undoWords(board.undoTop!)).toBe('Undo placing the Harbour');
    expect(board.undo.entries()).toHaveLength(3);
    await idle();
    expect(board.undo.entries().map((e) => undoWords(e))).toEqual(['Undo placing the Harbour', 'Undo taking Ada off']);
    expect(store.has(pa)).toBe(false);
    expect(undoWords(board.undoTop!)).toBe('Undo taking Ada off');
    expect(board.undo.entries()[0].pin).toBe(ph);
  });
  it('a link to the other end goes too (the element taken off is the one the link names)', async () => {
    const { board, store, end, idle } = setup();
    board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    await idle();
    const ph = board.place(MAP, { id: HARBOUR, type: 'location', name: 'the Harbour' }, 300, 300);
    await idle();
    const offer = offerSheet({ start: end(ADA), other: end(HARBOUR), rowOf: (id) => store.get(id), nameOf: () => null, busy: () => false }).groups[0].offers.find((o) => o.field === 'birthplace')!;
    board.link(offer);
    await idle();
    board.takeOut(ph);
    expect(undoWords(board.undoTop!)).toBe('Undo placing Ada');
    await idle();
    expect(board.undo.entries().map((e) => undoWords(e))).toEqual(['Undo placing Ada', 'Undo taking the Harbour off']);
  });
  it('undo acts on the entry Undo names: the label and the act never part', async () => {
    const { board, keel, idle } = setup();
    board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    await idle();
    const ph = board.place(MAP, { id: HARBOUR, type: 'location', name: 'the Harbour' }, 300, 300);
    await idle();
    // A stand-in hidden entry above the named one (as one on its way off is): the act must take the named.
    const named = board.undoTop!;
    expect(undoWords(named)).toBe('Undo placing the Harbour');
    const offing = (board as unknown as { offing: Set<string> }).offing;
    const ghost = { act: 'place' as const, pin: 'pin-on-its-way-off', name: 'Ghost' };
    board.undo.push(ghost);
    offing.add(ghost.pin);
    expect(board.undoTop).toBe(named);
    expect(board.undoLast()).toBe(true);
    await idle();
    expect(keel.row(W, 'pin', ph)).toBeNull();
    expect(board.undo.entries()).toContain(ghost);
    expect(board.undo.entries()).not.toContain(named);
    offing.delete(ghost.pin);
  });
  it('a take off refused keeps its entries, named again by Undo', async () => {
    const { board, keel, store, end, idle } = setup();
    const pa = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    await idle();
    board.place(MAP, { id: HARBOUR, type: 'location', name: 'the Harbour' }, 300, 300);
    await idle();
    const offer = offerSheet({ start: end(ADA), other: end(HARBOUR), rowOf: (id) => store.get(id), nameOf: () => null, busy: () => false }).groups[0].offers.find((o) => o.field === 'birthplace')!;
    board.link(offer);
    await idle();
    keel.fault({ on: (r) => r.m === 'DELETE', then: { status: 400, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: { code: 'invalid_request', message: 'No.' } }) } });
    board.takeOut(pa);
    expect(undoWords(board.undoTop!)).toBe('Undo placing the Harbour');
    await idle();
    expect(store.has(pa)).toBe(true);
    expect(board.undo.entries()).toHaveLength(3);
    expect(undoWords(board.undoTop!)).toBe('Undo linking Ada and the Harbour');
    expect(board.canUndo).toBe(true);
  });
  it('both Pins of one element taken off together: its links leave too (a Pin being taken off keeps nothing)', async () => {
    const { board, store, end, idle } = setup();
    const a1 = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 100, 100);
    await idle();
    const a2 = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 900, 900);
    await idle();
    board.place(MAP, { id: HARBOUR, type: 'location', name: 'the Harbour' }, 300, 300);
    await idle();
    const offer = offerSheet({ start: end(ADA), other: end(HARBOUR), rowOf: (id) => store.get(id), nameOf: () => null, busy: () => false }).groups[0].offers.find((o) => o.field === 'birthplace')!;
    board.link(offer);
    await idle();
    // One of two taken off: Ada keeps a Pin, so her link stays on Undo.
    board.takeOut(a1);
    await idle();
    expect(board.undo.entries().map((e) => undoWords(e)).slice(-2)).toEqual(['Undo linking Ada and the Harbour', 'Undo taking Ada off']);
    // Both at once: the second is on its way when the first lands, so neither keeps the link.
    const b1 = board.place(MAP, { id: ADA, type: 'character', name: 'Ada' }, 500, 500);
    await idle();
    board.takeOut(a2);
    board.takeOut(b1);
    expect(undoWords(board.undoTop!)).toBe('Undo taking Ada off');
    await idle();
    expect(board.undo.entries().map((e) => undoWords(e))).toEqual(['Undo placing the Harbour', 'Undo taking Ada off', 'Undo taking Ada off', 'Undo taking Ada off']);
  });
});

describe('what the page keeps of a promote and of the type', () => {
  it('a promote names its Pin and element for the page to select; a refused one names none', () => {
    const { board } = setup();
    const k = board.addSketch(MAP, 'Wren', 10, 10)!;
    expect(board.promote(MAP, k.id, 'character', FRAME)).toBe(true);
    expect(board.promoted?.pin).toBeTruthy();
    expect(board.drafts.has(board.promoted!.pin)).toBe(true);
    expect(board.promote(MAP, 'no-such-sketch', 'character', FRAME)).toBe(false);
    expect(board.promoted).toBeNull();
  });
  it('the type last used is the world board’s, none at first', () => {
    const { board } = setup();
    expect(board.lastType).toBeNull();
  });
});

describe('a line between two elements', () => {
  it('a single link set under If-Match on the seq at the choice, read back, then undone back to its old value', async () => {
    const { board, keel, store, end, idle } = setup();
    keel.patchDirect(W, 'character', ADA, { birthplace: MILL });
    store.put('character', [keel.row(W, 'character', ADA)!]);
    const offer = offerSheet({ start: end(ADA), other: end(HARBOUR), rowOf: (id) => store.get(id), nameOf: (id) => String(store.get(id)?.name ?? ''), busy: (id) => board.busy.has(id) }).groups[0].offers.find((o) => o.field === 'birthplace')!;
    expect(offer.replaces).toBe('Ada’s birthplace is the Mill now: choosing this replaces it.');
    const was = seqOf(store.get(ADA));
    expect(board.link(offer)).toBe(true);
    expect(board.busy.has(ADA)).toBe(true);
    expect(board.linkDrafts.size).toBe(1);
    await idle();
    const patch = keel.log.find((r) => r.m === 'PATCH')!;
    expect(patch.ifMatch).toBe(`"${was}"`);
    expect(JSON.parse(patch.body!)).toEqual({ birthplace: HARBOUR });
    expect(keel.row(W, 'character', ADA)?.birthplace).toBe(HARBOUR);
    expect(board.linkDrafts.size).toBe(0);
    expect(undoWords(board.undoTop!)).toBe('Undo linking Ada and the Harbour');
    board.undoLast();
    await idle();
    expect(keel.row(W, 'character', ADA)?.birthplace).toBe(MILL);
  });
  it('a list’s add goes through the links route under If-Match, and its undo removes only that id', async () => {
    const { board, keel, store, end, idle } = setup();
    keel.patchDirect(W, 'location', HARBOUR, { founders: [BEN] });
    store.put('location', [keel.row(W, 'location', HARBOUR)!]);
    const offer = offerSheet({ start: end(ADA), other: end(HARBOUR), rowOf: (id) => store.get(id), nameOf: () => null, busy: () => false }).groups[1].offers[0];
    expect(offer.field).toBe('founders');
    board.link(offer);
    await idle();
    const post = keel.log.find((r) => r.m === 'POST' && r.path.endsWith('/links/founders'))!;
    expect(post.path).toBe(`/location/${HARBOUR}/links/founders`);
    expect(JSON.parse(post.body!)).toEqual({ add: [ADA] });
    expect(post.ifMatch).toBeTruthy();
    expect(keel.row(W, 'location', HARBOUR)?.founders).toEqual([BEN, ADA]);
    board.undoLast();
    await idle();
    const undo = keel.log.filter((r) => r.path.endsWith('/links/founders'))[1];
    expect(JSON.parse(undo.body!)).toEqual({ remove: [ADA] });
    expect(keel.row(W, 'location', HARBOUR)?.founders).toEqual([BEN]);
  });
  it('one act per element on the holder: a second offer to a busy holder takes no act', async () => {
    const { board, store, end, idle, keel } = setup();
    const sheet = () => offerSheet({ start: end(ADA), other: end(HARBOUR), rowOf: (id) => store.get(id), nameOf: () => null, busy: (id) => board.busy.has(id) });
    const first = sheet().groups[1].offers[0];
    expect(board.link(first)).toBe(true);
    // The Harbour holds the write now; Ada is free, but an offer held by the Harbour is off and refused.
    expect(sheet().groups[1].offers[0].busy).toBeTruthy();
    expect(sheet().groups[0].offers.every((o) => o.busy === null)).toBe(true);
    expect(board.link({ ...first, field: 'founders' })).toBe(false);
    await idle();
    expect(keel.log.filter((r) => r.m === 'POST')).toHaveLength(1);
  });
  it('an already-linked offer does nothing', () => {
    const { board, store, end, keel } = setup();
    keel.patchDirect(W, 'character', ADA, { birthplace: HARBOUR });
    store.put('character', [keel.row(W, 'character', ADA)!]);
    const offer = offerSheet({ start: end(ADA), other: end(HARBOUR), rowOf: (id) => store.get(id), nameOf: () => null, busy: () => false }).groups[0].offers.find((o) => o.field === 'birthplace')!;
    expect(offer.linked).toBe(true);
    expect(board.link(offer)).toBe(false);
  });
  it('refusals: a 412 shows the row as it is now; the other gone; the holder gone; too many links', async () => {
    {
      const { board, keel, store, end, idle } = setup();
      const offer = offerSheet({ start: end(ADA), other: end(HARBOUR), rowOf: (id) => store.get(id), nameOf: () => null, busy: () => false }).groups[0].offers[0];
      board.link(offer);
      keel.patchDirect(W, 'character', ADA, { name: 'Ada' });
      // The write is queued: the store does not know of the other hand, so it is sent and keel answers 412.
      await idle();
      expect(board.status).toBe(elsewhereWords('Ada', 'linked'));
      expect(seqOf(store.get(ADA))).toBe(keel.row(W, 'character', ADA)!.change_seq);
    }
    {
      const { board, keel, store, end, idle, world, reread } = setup();
      const offer = offerSheet({ start: end(ADA), other: end(HARBOUR), rowOf: (id) => store.get(id), nameOf: () => null, busy: () => false }).groups[0].offers[0];
      keel.deleteDirect(W, 'location', HARBOUR);
      board.link(offer);
      await idle();
      expect(board.status).toBe(otherGoneWords('the Harbour'));
      expect(store.get(HARBOUR)).toBeUndefined();
      expect(world.pinCounts.get(MAP)).toBe(0);
      expect(reread()).toBe(1);
    }
    {
      const { board, keel, store, end, idle, world } = setup();
      const offer = offerSheet({ start: end(ADA), other: end(HARBOUR), rowOf: (id) => store.get(id), nameOf: () => null, busy: () => false }).groups[0].offers[0];
      keel.deleteDirect(W, 'character', ADA);
      board.link(offer);
      await idle();
      expect(board.status).toBe(holderGoneWords('Ada'));
      expect(store.get(ADA)).toBeUndefined();
      expect(world.lists.get('character')!.some((r) => r.id === ADA)).toBe(false);
      expect(world.pinCounts.get(MAP)).toBe(0);
    }
    {
      const { board, store, end, idle, keel } = setup({ linkBar: 0 });
      const offer = offerSheet({ start: end(ADA), other: end(HARBOUR), rowOf: (id) => store.get(id), nameOf: () => null, busy: () => false }).groups[1].offers[0];
      board.link(offer);
      await idle();
      expect(board.status).toBe(tooManyLinksWords('the Harbour'));
      expect(keel.row(W, 'location', HARBOUR)?.founders).toEqual([]);
    }
  });
  it('undo of a replace whose old value was deleted since: said, and nothing changes', async () => {
    const { board, keel, store, end, idle } = setup();
    keel.patchDirect(W, 'character', ADA, { birthplace: MILL });
    store.put('character', [keel.row(W, 'character', ADA)!]);
    const offer = offerSheet({ start: end(ADA), other: end(HARBOUR), rowOf: (id) => store.get(id), nameOf: () => null, busy: () => false }).groups[0].offers.find((o) => o.field === 'birthplace')!;
    board.link(offer);
    await idle();
    keel.deleteDirect(W, 'location', MILL);
    board.undoLast();
    await idle();
    expect(board.status).toBe(oldGoneWords('the Mill', 'Ada', 'birthplace'));
    expect(keel.row(W, 'character', ADA)?.birthplace).toBe(HARBOUR);
  });
  it('a link to a proposed element lands like any other', async () => {
    const { board, keel, store, end, idle } = setup();
    keel.patchDirect(W, 'location', MILL, { x_review_proposed: { by: 'mem-seat' } });
    store.put('location', [keel.row(W, 'location', MILL)!]);
    const offer = offerSheet({ start: end(ADA), other: end(MILL), rowOf: (id) => store.get(id), nameOf: () => null, busy: () => false }).groups[0].offers[0];
    expect(offer.proposed).toBe(true);
    board.link(offer);
    await idle();
    expect(keel.row(W, 'character', ADA)?.[offer.field]).toBe(MILL);
  });
});

describe('a Relation when no field fits', () => {
  it('Character with Creature: one Relation, each id in its type’s list, not placed, said, no undo', async () => {
    const { board, keel, end, idle } = setup();
    const plan = relationPlan(end(ADA), end(CAT))!;
    board.makeRelation('Ada and the Cat', plan);
    await idle();
    const rel = keel.rows(W, 'relation');
    expect(rel).toHaveLength(1);
    expect(rel[0]).toMatchObject({ name: 'Ada and the Cat', characters: [ADA], creatures: [CAT] });
    expect(rel[0].actor).toBeUndefined();
    expect(board.status).toBe(relationMadeWords('Ada and the Cat'));
    expect(board.undoTop).toBeNull();
    expect(keel.rows(W, 'pin')).toHaveLength(0);
  });
  it('two of one type: both ids in the one list', async () => {
    const { board, keel, end, idle } = setup();
    const plan = relationPlan(end(ADA), end(BEN))!;
    expect(plan.lists).toEqual({ characters: [ADA, BEN] });
    board.makeRelation('Ada and Ben', plan);
    await idle();
    expect(keel.rows(W, 'relation')[0].characters).toEqual([ADA, BEN]);
  });
});
