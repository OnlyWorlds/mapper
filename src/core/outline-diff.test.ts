import { kindFaults } from '@onlyworlds/sdk';
import { describe, expect, it } from 'vitest';
import { applied, difference, inverse, isEmpty, stands, unmoved, writes, zoneChanged, zoneMade, zoneRemoved } from './outline-diff';
import { changeShape, insertPoint, ORDER_MAX, movePoint, readOutline, removePoint, type Outline } from './outline';
import type { Row } from './types';

const FRAME = { w: 1000, h: 800 };
/** The keys the server keeps on every body, which it refuses or drops when they are sent. */
const served = { created_at: 't', updated_at: 't', change_seq: 7, created_by: null, changed_by: null, changed_via: 'api', changed_client: 'mapper', doors: null };
const zone: Row = { type: 'zone', id: 'z', name: 'The Fens', shape: 'polygon', supertype: 'Marsh', atlas_color: '#123456', linked_zones: ['y'], ...served };
const mk = (id: string, x: number, y: number, order: unknown, extra: object = {}): Row => ({ type: 'marker', id, name: '', zone: 'z', map: 'm', x, y, z: null, order, ...served, ...extra });
const markers = [mk('a', 100, 100, 0, { description: 'the ford', z: 4 }), mk('b', 300, 100, 100), mk('c', 300, 300, 200), mk('d', 100, 300, 300)];
const rows = [zone, ...markers];
const before = readOutline(zone, markers, 'm');
const read = (all: readonly Row[]): Outline => readOutline(all.find((r) => r.id === 'z')!, all.filter((r) => r.type === 'marker'), 'm');
const own = ({ created_at, updated_at, change_seq, created_by, changed_by, changed_via, changed_client, doors, ...r }: Row) => r;

describe('the difference between two states of an outline', () => {
  it('is nothing for no change', () => {
    expect(isEmpty(difference(before, before))).toBe(true);
    expect(isEmpty(difference(before, movePoint(movePoint(before, 'a', { x: 5, y: 5 }, FRAME, null), 'a', { x: 100, y: 100 }, FRAME, null)))).toBe(true);
  });
  it('patches only the fields that changed', () => {
    expect(writes(difference(before, movePoint(before, 'b', { x: 310, y: 100 }, FRAME, null)))).toEqual([{ op: 'patch', type: 'marker', id: 'b', fields: { x: 310 } }]);
  });
  it('sends what is new, then what changes, then what goes', () => {
    let o = insertPoint(before, { x: 200, y: 100 }, FRAME, () => 'n').outline;
    o = removePoint(movePoint(changeShape(o, 'line'), 'c', { x: 320, y: 330 }, FRAME, null), 'a');
    expect(writes(difference(before, o))).toEqual([
      { op: 'create', type: 'marker', id: 'n', body: { id: 'n', name: '', zone: 'z', map: 'm', x: 200, y: 100, order: 50 } },
      { op: 'patch', type: 'zone', id: 'z', fields: { shape: 'line' } },
      { op: 'patch', type: 'marker', id: 'c', fields: { x: 320, y: 330 } },
      { op: 'delete', type: 'marker', id: 'a' },
    ]);
  });
  it('is refused between two outlines', () => {
    expect(() => difference(before, { ...before, map: 'other' })).toThrow();
  });
});

/** The outline a, b, c, d with these numbers stored. */
const numbered = (orders: unknown[]) => read([zone, ...markers.map((m, i) => ({ ...m, order: orders[i] }))]);
const put = (o: Outline, x: number, y: number, id = 'n') => insertPoint(o, { x, y }, FRAME, () => id).outline;
const said = (o: Outline, after: Outline) => writes(difference(o, after)).map((w) => `${w.op} ${w.id}${w.op === 'delete' ? '' : ` ${(w.op === 'create' ? w.body : w.fields).order}`}`);

describe('the numbers of an outline', () => {
  it('stay, a new point taking the one halfway, or a step past the last', () => {
    expect(said(before, put(before, 300, 180))).toEqual(['create n 150']);
    expect(said(before, put(before, 100, 200))).toEqual(['create n 400']);
    expect(said(before, put(put(before, 300, 160), 300, 220, 'o'))).toEqual(['create n 133', 'create o 166']);
  });
  it('are given above the highest stored where none is left between: to the points after it alone, from the last to the first', () => {
    const atlas = numbered([0, 1, 2, 3]);
    expect(said(atlas, put(atlas, 300, 180))).toEqual(['patch d 300', 'patch c 200', 'create n 100']);
    expect(said(atlas, put(atlas, 100, 200))).toEqual(['create n 103']);
    const high = numbered([200, 201, 202, 300]);
    expect(said(high, put(high, 300, 180))).toEqual(['patch d 600', 'patch c 500', 'create n 400']);
  });
  it('carry a moved point’s place, and a point to be removed keeps its place until it goes', () => {
    const atlas = numbered([0, 1, 2, 3]);
    const o = removePoint(movePoint(put(atlas, 300, 180), 'd', { x: 90, y: 310 }, FRAME, null), 'c');
    expect(writes(difference(atlas, o))).toEqual([
      { op: 'patch', type: 'marker', id: 'd', fields: { x: 90, y: 310, order: 300 } },
      { op: 'patch', type: 'marker', id: 'c', fields: { order: 200 } },
      expect.objectContaining({ op: 'create', id: 'n' }),
      { op: 'delete', type: 'marker', id: 'c' },
    ]);
  });
  const untidy: [string, unknown[]][] = [['missing', [null, null, null, null]], ['repeated', [5, 5, 5, 5]], ['mixed', [7, 7, null, 'x']]];
  it.each(untidy)('stay however untidy when a point is moved or removed, there and back: %s', (_, orders) => {
    const o = numbered(orders);
    const moved = difference(o, movePoint(o, 'b', { x: 310, y: 90 }, FRAME, null));
    expect(writes(moved)).toEqual([{ op: 'patch', type: 'marker', id: 'b', fields: { x: 310, y: 90 } }]);
    expect(writes(inverse(moved))).toEqual([{ op: 'patch', type: 'marker', id: 'b', fields: { x: 300, y: 100 } }]);
    const removed = difference(o, removePoint(o, 'b'));
    expect(writes(removed)).toEqual([{ op: 'delete', type: 'marker', id: 'b' }]);
    expect(writes(inverse(removed))).toMatchObject([{ op: 'create', id: 'b', body: { x: 300, y: 100 } }]);
  });
  it('missing or repeated are given to the points in a new one’s way alone, missing ones from the first to the last', () => {
    const [none, same, mixed] = untidy.map(([, orders]) => numbered(orders));
    expect(said(none, put(none, 300, 180))).toEqual(['patch a 0', 'patch b 100', 'create n 200']);
    expect(said(same, put(same, 300, 180))).toEqual(['patch d 300', 'patch c 200', 'create n 100']);
    expect(said(mixed, put(mixed, 200, 100))).toEqual(['patch b 200', 'create n 100']);
    expect(said(mixed, put(mixed, 300, 180))).toEqual(['create n 107']);
    expect(said(mixed, put(mixed, 200, 300))).toEqual(['patch c 100', 'create n 200']);
  });
  it('start from 0 again only when they would pass the largest the server stores', () => {
    const last = ORDER_MAX - 47; // 2147483600: five numbers above it would end past the largest
    const full = numbered([10, 11, 12, last]);
    expect(said(full, put(full, 200, 100))).toEqual(['patch c 300', 'patch b 200', 'patch a 0', 'patch d 400', 'create n 100']);
    const fits = numbered([10, 11, 12, last - 500]);
    expect(said(fits, put(fits, 200, 100))[0]).toBe(`patch d ${last - 100}`);
  });
});

describe('the difference turned round', () => {
  const after = removePoint(insertPoint(changeShape(before, 'line'), { x: 200, y: 100 }, FRAME, () => 'n').outline, 'a');
  it('sends the same writes turned round, from the last to the first', () => {
    const atlas = numbered([0, 1, 2, 3]);
    const there = difference(atlas, removePoint(put(atlas, 300, 180), 'c'));
    const w = writes(there).map((x) => `${x.op} ${x.id}`);
    const turned: Record<string, string> = { create: 'delete', delete: 'create', patch: 'patch' };
    expect(writes(inverse(there)).map((x) => `${x.op} ${x.id}`)).toEqual(w.reverse().map((x) => x.replace(/^\w+/, (op) => turned[op])));
  });
  const d = difference(before, after);
  it('brings the rows back as they were, a removed one with all it held', () => {
    const back = applied(applied(rows, d), inverse(d));
    expect(back.map(own).sort((a, b) => (a.id < b.id ? -1 : 1))).toEqual(rows.map(own).sort((a, b) => (a.id < b.id ? -1 : 1)));
    expect(writes(inverse(d))[0]).toMatchObject({ op: 'create', id: 'a', body: { description: 'the ford', z: 4, order: 0 } });
  });
  it('twice is itself', () => {
    expect(inverse(inverse(d))).toEqual(d);
  });
});

describe('a Zone made and removed', () => {
  it('is created before its Markers, its shape always written', () => {
    const w = writes(zoneMade({ name: 'New', supertype: 'Realm', shape: 'no' }, { ...before, points: before.points.map((p) => ({ ...p, row: null })) }));
    expect(w[0]).toEqual({ op: 'create', type: 'zone', id: 'z', body: { id: 'z', name: 'New', supertype: 'Realm', shape: 'polygon' } });
    expect(w.slice(1).map((x) => x.id)).toEqual(['a', 'b', 'c', 'd']);
    for (const x of w) if (x.op === 'create') expect(kindFaults(x.type, x.body)).toEqual([]);
  });
  it('goes after its Markers, one with no point or no Map among them', () => {
    const { difference: d, elsewhere } = zoneRemoved(zone, [...markers, mk('e', 1, 1, null, { x: null }), mk('f', 1, 1, 0, { map: null }), mk('g', 1, 1, 0, { zone: 'other' })], 'm');
    expect(elsewhere).toBe(0);
    const w = writes(d);
    expect(w.map((x) => x.id).slice(0, -1).sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(w[w.length - 1]).toEqual({ op: 'delete', type: 'zone', id: 'z' });
  });
  it('stays, with its Markers there, when it is on another Map too', () => {
    const { difference: d, elsewhere } = zoneRemoved(zone, [...markers, mk('e', 1, 1, 0, { map: 'other' })], 'm');
    expect(elsewhere).toBe(1);
    expect(writes(d).map((x) => x.id).sort()).toEqual(['a', 'b', 'c', 'd']);
  });
  it('comes back under the same ids, the Zone first, with no key the server refuses', () => {
    const w = writes(inverse(zoneRemoved(zone, markers, 'm').difference));
    expect(w.map((x) => `${x.op} ${x.id}`)).toEqual(['create z', 'create a', 'create b', 'create c', 'create d']);
    expect(w[0]).toMatchObject({ body: { name: 'The Fens', supertype: 'Marsh', atlas_color: '#123456', linked_zones: ['y'] } });
    for (const x of w) if (x.op === 'create') for (const k of ['type', ...Object.keys(served)]) expect(x.body).not.toHaveProperty(k);
  });
  it('comes back without `known_of`, which the server refuses in a write', () => {
    expect(writes(inverse(zoneRemoved({ ...zone, known_of: true }, markers, 'm').difference))[0]).not.toHaveProperty('body.known_of');
  });
  it('comes back with a field this page does not know, on it and on its points', () => {
    const w = writes(inverse(zoneRemoved({ ...zone, climate: 'wet' }, [{ ...markers[0], depth_note: 'deep' }], 'm').difference));
    expect(w.map((x) => 'body' in x && x.body)).toMatchObject([{ climate: 'wet' }, { depth_note: 'deep', description: 'the ford' }]);
  });
  it('a key the server serves of its own on a new row does not stop its undo; one that was there and changed does', () => {
    const d = zoneMade({ name: 'New' }, { ...before, points: before.points.map((p) => ({ ...p, row: null })) });
    const made = applied([], d);
    expect(stands(made.map((r) => ({ ...r, seen_count: 3 })), inverse(d))).toBe(true);
    const gone = zoneRemoved({ ...zone, climate: 'wet' }, markers, 'm').difference;
    expect(stands([{ ...zone, climate: 'dry' }, ...markers], gone)).toBe(false);
  });
  it('comes back hidden when it was hidden', () => {
    expect(writes(inverse(zoneRemoved({ ...zone, hidden: true }, markers, 'm').difference))[0]).toMatchObject({ body: { hidden: true } });
  });
});

describe('a Zone’s own fields', () => {
  it('are written when they change, and go back', () => {
    const d = zoneChanged(zone, { name: 'The Fens', atlas_color: '#abcdef', atlas_opacity: 0.4 });
    expect(writes(d)).toEqual([{ op: 'patch', type: 'zone', id: 'z', fields: { atlas_color: '#abcdef', atlas_opacity: 0.4 } }]);
    expect(writes(inverse(d))).toEqual([{ op: 'patch', type: 'zone', id: 'z', fields: { atlas_color: '#123456', atlas_opacity: null } }]);
    expect(isEmpty(zoneChanged(zone, { name: 'The Fens' }))).toBe(true);
  });
});

describe('another person’s change meanwhile', () => {
  const d = difference(before, removePoint(movePoint(before, 'b', { x: 310, y: 100 }, FRAME, null), 'a'));
  const undo = inverse(d);
  const after = applied(rows, d);
  it('leaves an act and its undo standing when nothing of theirs is touched', () => {
    expect(stands(rows, d)).toBe(true);
    expect(stands(after, undo)).toBe(true);
    expect(stands(after.map((r) => (r.id === 'c' ? { ...r, x: 1 } : r)), undo)).toBe(true);
  });
  it('is seen where a point was moved, removed or put back', () => {
    expect(stands(after.map((r) => (r.id === 'b' ? { ...r, x: 1 } : r)), undo)).toBe(false);
    expect(stands(after.filter((r) => r.id !== 'b'), undo)).toBe(false);
    expect(stands([...after, markers[0]], undo)).toBe(false);
    expect(stands(rows.map((r) => (r.id === 'a' ? { ...r, description: 'the bridge' } : r)), d)).toBe(false);
  });
  it('is no change when the server fills in what a new Marker left out', () => {
    const made = difference(before, insertPoint(before, { x: 200, y: 100 }, FRAME, () => 'n').outline);
    const now = applied(rows, made).map((r) => (r.id === 'n' ? { ...r, ...served, description: '', z: null } : r));
    expect(stands(now, inverse(made))).toBe(true);
  });
  it('shows in the outline as a whole: a point of theirs added is a change', () => {
    expect(unmoved(before, zone, markers)).toBe(true);
    expect(unmoved(before, zone, [...markers, mk('t', 5, 5, 150)])).toBe(false);
    expect(unmoved(before, null, markers)).toBe(false);
    expect(unmoved(before, { ...zone, name: 'Renamed' }, markers)).toBe(true);
  });
});
