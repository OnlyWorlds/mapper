import { describe, expect, it } from 'vitest';
import { movePoint, insertPoint, moveShape, readOutline, removePoint } from './outline';
import { applied, difference, inverse, stands, writes, zoneRemoved, zoneMade } from './outline-diff';
import { goneWords, partOf, partWords, withZoneDrafts } from './outline-part';
import type { Slice } from './slice';
import type { Row } from './types';

const FRAME = { w: 1000, h: 1000 };
const zone: Row = { type: 'zone', id: 'z', name: 'Fen', shape: 'polygon' };
const markers: Row[] = [[100, 100], [300, 100], [300, 300], [100, 300]].map(([x, y], i) => ({ type: 'marker', id: 'abcd'[i], name: '', zone: 'z', map: 'm', x, y, order: i }));
const before = readOutline(zone, markers, 'm');
const xy = (rows: readonly Row[]) => readOutline(zone, rows.filter((r) => r.type === 'marker'), 'm').points.map((p) => [p.x, p.y]);

describe('an act cut short', () => {
  it('is a difference of its own after any number of its writes: what it made is there, and it goes back alone', () => {
    let o = insertPoint(moveShape(before, { x: 10, y: 10 }, FRAME), { x: 210, y: 110 }, FRAME, () => 'n').outline;
    o = removePoint(o, 'c');
    const d = difference(before, o);
    const all = writes(d);
    expect(all.length).toBeGreaterThan(4);
    for (let n = 0; n <= all.length; n++) {
      const part = partOf(d, all.slice(0, n));
      expect(writes(part), `${n}`).toEqual(all.slice(0, n));
      const rows = applied([zone, ...markers], part);
      expect(stands(rows, inverse(part)), `${n}`).toBe(true);
      expect(xy(applied(rows, inverse(part))), `${n}`).toEqual(xy(markers));
    }
    expect(partOf(d, all)).toEqual(d);
  });
  it('says which part of it is in the world, by its points, and nothing for numbers alone', () => {
    const all = writes(difference(before, removePoint(moveShape(before, { x: 10, y: 0 }, FRAME), 'a')));
    expect(partWords(all, all.slice(0, 2))).toBe('In the world from your change: 2 of 3 moved points and 0 of 1 removed point.');
    expect(partWords(all, [])).toBeNull();
    const one = writes(difference(before, insertPoint(before, { x: 200, y: 100 }, FRAME, () => 'n').outline));
    expect(one[0].op).toBe('patch');
    expect(partWords(one, one.slice(0, 1))).toBeNull();
    expect(partWords(one, one)).toBe('In the world from your change: 1 of 1 new point.');
  });
  it('of a whole region going, says how many of its points are gone', () => {
    const all = writes(zoneRemoved(zone, markers, 'm').difference);
    const gone = (n: number) => all.filter((w) => w.type === 'marker').slice(0, n);
    expect([0, 1, 3, 4].map((n) => goneWords(all, gone(n)))).toEqual([null, '1 of the 4 points it had is gone from the world.', '3 of the 4 points it had are gone from the world.', 'The 4 points it had are gone from the world.']);
    const one = gone(1);
    expect(goneWords(one, one)).toBe('The one point it had is gone from the world.');
  });
});

describe('a map with outlines being written', () => {
  const slice: Slice = { mapId: 'm', groundId: null, maps: [], pins: [], markers, zones: [zone], bodies: [], pinned: [] };
  it('draws each as it will be, and only on its own map', () => {
    const d = difference(before, movePoint(before, 'a', { x: 5, y: 5 }, FRAME, null));
    expect(xy(withZoneDrafts(slice, [{ zone: 'z', map: 'm', d }]).markers)[0]).toEqual([5, 5]);
    expect(withZoneDrafts(slice, [{ zone: 'z', map: 'other', d }])).toBe(slice);
    const made = withZoneDrafts(slice, [{ zone: 'y', map: 'm', d: zoneMade({ name: 'New' }, { ...before, zone: 'y', points: before.points.map((p) => ({ ...p, id: `${p.id}2`, row: null })) }) }]);
    expect([made.zones.map((z) => z.name), made.markers.length]).toEqual([['Fen', 'New'], 8]);
  });
  it('leaves out one being deleted, the Zone with its points', () => {
    const got = withZoneDrafts(slice, [{ zone: 'z', map: 'm', d: zoneRemoved(zone, markers, 'm').difference }]);
    expect([got.zones, got.markers]).toEqual([[], []]);
  });
});
