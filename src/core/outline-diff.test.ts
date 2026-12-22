import { kindFaults } from '@onlyworlds/sdk';
import { describe, expect, it } from 'vitest';
import { applied, difference, inverse, isEmpty, stands, unmoved, writes, zoneChanged, zoneMade, zoneRemoved } from './outline-diff';
import { changeShape, insertPoint, movePoint, readOutline, removePoint, type Outline } from './outline';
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
  it('renumbers so that a run stopped anywhere leaves the points in their order', () => {
    for (const orders of [[5, 5, 5, 5], [null, null, null, null], [1, 150, 150, 900], [900, 901, 902, 903], [-4, -4, 250, null]]) {
      let now = [zone, ...markers.map((m, i) => ({ ...m, order: orders[i] }))] as Row[];
      const o = read(now);
      const d = difference(o, movePoint(o, 'b', { x: 301, y: 100 }, FRAME, null));
      for (const way of [d, inverse(d)]) {
        for (const w of writes(way)) {
          if (w.op !== 'patch') throw new Error('only patches here');
          now = now.map((r) => (r.id === w.id ? { ...r, ...w.fields } : r));
          expect(read(now).points.map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
        }
      }
    }
  });
});

describe('the difference turned round', () => {
  const after = removePoint(insertPoint(changeShape(before, 'line'), { x: 200, y: 100 }, FRAME, () => 'n').outline, 'a');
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
