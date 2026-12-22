import { mapSpace } from '@onlyworlds/sdk';
import { describe, expect, it } from 'vitest';
import {
  ascending, canRemove, changeShape, insertPoint, landing, movePoint, moveShape, nearestEdge, ORDER_MAX, readOutline, removePoint, sameOutline, snapPoints, type Outline, type Shape, type Snap,
} from './outline';
import { zoneItem } from './scene';
import type { Row } from './types';

const FRAME = { w: 1000, h: 800 };
const zone = (shape?: unknown): Row => ({ type: 'zone', id: 'z', shape });
const mk = (id: string, x: number, y: number, order?: unknown): Row => ({ type: 'marker', id, zone: 'z', map: 'm', x, y, order });
/** An outline of points a, b, c… numbered 0, 100, 200… unless `orders` says otherwise. */
const of = (shape: Shape, pts: [number, number][], orders?: unknown[]): Outline =>
  readOutline(zone(shape), pts.map(([x, y], i) => mk(String.fromCharCode(97 + i), x, y, orders ? orders[i] : i * 100)), 'm');
const ids = (o: Outline) => o.points.map((p) => p.id).join('');
const at = (o: Outline) => o.points.map((p) => [p.x, p.y]);
const orders = (o: Outline) => o.points.map((p) => p.order);
const never = () => {
  throw new Error('no id is asked for');
};
const snap = (points: [number, number][], extra: Partial<Snap> = {}): Snap => ({ points, px: 10, scale: 1, free: false, ...extra });
const square = of('polygon', [[100, 100], [300, 100], [300, 300], [100, 300]]);
const road = of('line', [[0, 0], [100, 0], [100, 100]]);

describe('an outline is read as the standard reads it', () => {
  it('goes by order, one with no whole order last, ties by id in code point order', () => {
    const rows = [mk('b', 1, 1, 5), mk('a', 2, 2, 5), mk('B', 3, 3, 5), mk('d', 4, 4), mk('c', 5, 5, 1.5), mk('e', 6, 6, -7)];
    const o = readOutline(zone(), rows, 'm');
    expect(ids(o)).toBe('eBabcd');
    const sdk = mapSpace([{ type: 'map', id: 'm' }, zone(), ...rows]).zones[0];
    expect(sdk.points.map(([x, y]) => [x, y])).toEqual(at(o));
  });
  it('passes over other Zones, other Maps and Markers with no whole point', () => {
    const o = readOutline(zone('line'), [mk('a', 1, 1, 0), { ...mk('b', 2, 2, 1), map: 'other' }, { ...mk('c', 3, 3, 2), zone: 'other' }, mk('d', 1.5, 2, 3), mk('e', 4, 4, 4)], 'm');
    expect(ids(o)).toBe('ae');
  });
  it('is a region unless the Zone says exactly "line"', () => {
    for (const w of [undefined, null, '', 'Line', 'polygon', 'circle']) expect(readOutline(zone(w), [], 'm').shape).toBe('polygon');
    expect(readOutline(zone('line'), [], 'm').shape).toBe('line');
  });
});

describe('where a point lands', () => {
  it('is rounded and clamped to the frame', () => {
    expect(landing({ x: 10.6, y: 20.4 }, FRAME, null)).toEqual({ x: 11, y: 20 });
    expect(landing({ x: -5, y: 900 }, FRAME, null)).toEqual({ x: 0, y: 800 });
    expect(landing({ x: 2000, y: 5 }, { w: 1000.7, h: 800 }, null)).toEqual({ x: 1000, y: 5 });
  });
  it('snaps to the nearest point of another Zone within the radius, which is one on screen', () => {
    const others = snap([[100, 100], [106, 100]]);
    expect(landing({ x: 104, y: 100 }, FRAME, others)).toEqual({ x: 106, y: 100 });
    expect(landing({ x: 120, y: 100 }, FRAME, others)).toEqual({ x: 120, y: 100 });
    expect(landing({ x: 120, y: 100 }, FRAME, { ...others, scale: 0.5 })).toEqual({ x: 106, y: 100 });
    expect(landing({ x: 112, y: 100 }, FRAME, { ...others, scale: 4 })).toEqual({ x: 112, y: 100 });
  });
  it('goes free when it is let go', () => {
    expect(landing({ x: 104, y: 100 }, FRAME, snap([[106, 100]], { free: true }))).toEqual({ x: 104, y: 100 });
  });
  it('never snaps to a point outside the frame', () => {
    expect(landing({ x: 998, y: 100 }, FRAME, snap([[1003, 100]]))).toEqual({ x: 998, y: 100 });
  });
  it('takes its snap points from every Zone but the one in hand', () => {
    const item = (z: string, pts: [number, number, number][]) => zoneItem({ zone: z, map: 'm', shape: 'line', points: pts }, [0, 0]);
    expect(snapPoints([item('z', [[1, 1, 0]]), item('y', [[2, 2, 0], [3, 3, 0]])], 'z')).toEqual([[2, 2], [3, 3]]);
  });
});

describe('a point put into an edge', () => {
  it('goes into the nearest edge, on the edge, numbered halfway', () => {
    const { outline, id } = insertPoint(square, { x: 310, y: 180 }, FRAME, () => 'n');
    expect(id).toBe('n');
    expect(ids(outline)).toBe('abncd');
    expect(outline.points[2]).toMatchObject({ x: 300, y: 180, order: 150, row: null });
    expect(orders(outline)).toEqual([0, 100, 150, 200, 300]);
  });
  it('goes after the last point on the edge that closes a region, and a line has no such edge', () => {
    const r = insertPoint(square, { x: 100, y: 200 }, FRAME, () => 'n').outline;
    expect(ids(r)).toBe('abcdn');
    expect(orders(r)).toEqual([0, 100, 200, 300, 400]);
    expect(nearestEdge('line', road.points, { x: 40, y: 45 })).toMatchObject({ index: 0, distance: 45 });
    expect(nearestEdge('polygon', road.points, { x: 40, y: 45 })?.index).toBe(2);
  });
  it('numbers the outline afresh where no whole number is left', () => {
    const o = of('line', [[0, 0], [100, 0], [200, 0]], [0, 1, 2]);
    const r = insertPoint(o, { x: 50, y: 0 }, FRAME, () => 'n').outline;
    expect(ids(r)).toBe('anbc');
    expect(orders(r)).toEqual([0, 100, 200, 300]);
    const top = of('polygon', [[0, 0], [100, 0], [100, 100]], [0, 1, ORDER_MAX - 5]);
    expect(orders(insertPoint(top, { x: 50, y: 50 }, FRAME, () => 'n').outline)).toEqual([0, 100, 200, 300]);
  });
  it('is nothing on an end of the edge, or with no edge near enough', () => {
    expect(insertPoint(square, { x: 90, y: 90 }, FRAME, never).outline).toBe(square);
    expect(insertPoint(square, { x: 200, y: 130 }, FRAME, never, 20).outline).toBe(square);
    expect(insertPoint(of('line', [[5, 5]]), { x: 9, y: 9 }, FRAME, never).outline.points).toHaveLength(1);
  });
});

describe('an outline whose orders cannot be kept', () => {
  it.each([
    ['missing', [undefined, undefined, undefined, undefined], 'abcd'],
    ['repeated', [3, 3, 1, 1], 'cdab'],
    ['not whole', [0.5, '2', 4, 7], 'cdab'],
  ])('is numbered afresh in the order it was read, at its first change: %s', (_, given, read) => {
    const o = of('polygon', [[100, 100], [300, 100], [300, 300], [100, 300]], given);
    expect(ids(o)).toBe(read);
    const moved = movePoint(o, 'a', { x: 120, y: 90 }, FRAME, null);
    expect(ids(moved)).toBe(read);
    expect(orders(moved)).toEqual([0, 100, 200, 300]);
    expect(orders(removePoint(o, read[0]))).toEqual([0, 100, 200]);
    const grown = insertPoint(o, { x: (o.points[0].x + o.points[1].x) / 2, y: (o.points[0].y + o.points[1].y) / 2 }, FRAME, () => 'n').outline;
    expect(ids(grown)).toBe(read[0] + 'n' + read.slice(1));
    expect(ascending(grown.points)).toBe(true);
  });
});

describe('a point moved', () => {
  it('lands snapped, clamped and whole, and keeps its id and order', () => {
    const r = movePoint(square, 'b', { x: 1200.4, y: 99.6 }, FRAME, null);
    expect(r.points[1]).toMatchObject({ id: 'b', x: 1000, y: 100, order: 100 });
    expect(movePoint(square, 'b', { x: 395, y: 95 }, FRAME, snap([[400, 100]])).points[1]).toMatchObject({ x: 400, y: 100 });
    expect(square.points[1]).toMatchObject({ x: 300, y: 100 });
  });
  it('is nothing at the same place, for an id it does not have, or with no number to go to', () => {
    expect(movePoint(square, 'b', { x: 300.2, y: 100 }, FRAME, null)).toBe(square);
    expect(movePoint(square, 'q', { x: 1, y: 1 }, FRAME, null)).toBe(square);
    expect(movePoint(square, 'b', { x: NaN, y: 1 }, FRAME, null)).toBe(square);
  });
});

describe('a point removed', () => {
  it('leaves a region at least 3 points and a line at least 2', () => {
    const three = removePoint(square, 'b');
    expect(ids(three)).toBe('acd');
    expect(canRemove(three)).toBe(false);
    expect(removePoint(three, 'a')).toBe(three);
    const two = removePoint(road, 'a');
    expect(ids(two)).toBe('bc');
    expect(removePoint(two, 'b')).toBe(two);
  });
});

describe('the whole shape moved', () => {
  it('goes by whole numbers, every point alike', () => {
    expect(at(moveShape(square, { x: 10.4, y: -20.6 }, FRAME))).toEqual([[110, 79], [310, 79], [310, 279], [110, 279]]);
  });
  it('stops at the edge of the frame with its form kept', () => {
    expect(at(moveShape(square, { x: -500, y: 5000 }, FRAME))).toEqual([[0, 600], [200, 600], [200, 800], [0, 800]]);
  });
  it('past the edge already, goes no farther out and is not pulled in', () => {
    const out = of('line', [[-50, 10], [100, 10]]);
    expect(moveShape(out, { x: -5, y: 0 }, FRAME)).toBe(out);
    expect(at(moveShape(out, { x: 20, y: 0 }, FRAME))).toEqual([[-30, 10], [120, 10]]);
  });
});

describe('a shape changed', () => {
  it('writes the word, and a line of 2 points is no region', () => {
    expect(changeShape(square, 'line')).toMatchObject({ shape: 'line', word: 'line' });
    expect(changeShape(road, 'polygon')).toMatchObject({ shape: 'polygon', word: 'polygon' });
    const two = removePoint(road, 'a');
    expect(changeShape(two, 'polygon')).toBe(two);
    expect(changeShape(square, 'polygon')).toBe(square);
  });
});

describe('two states of an outline', () => {
  it('are the same by Markers, places, orders and shape', () => {
    expect(sameOutline(square, of('polygon', [[100, 100], [300, 100], [300, 300], [100, 300]]))).toBe(true);
    expect(sameOutline(square, movePoint(square, 'a', { x: 101, y: 100 }, FRAME, null))).toBe(false);
    expect(sameOutline(square, changeShape(square, 'line'))).toBe(false);
    expect(sameOutline(square, removePoint(square, 'a'))).toBe(false);
  });
});
