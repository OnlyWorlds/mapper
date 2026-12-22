import { describe, expect, it } from 'vitest';
import { cancel, canFinish, drawn, finish, press, startDrawing, stroke, undoLast, wouldClose, type Aim, type Drawing } from './outline-draw';
import type { Shape, XY } from './outline';

const FRAME = { w: 1000, h: 800 };
const aim = (extra: Partial<Aim> = {}): Aim => ({ points: [], px: 10, closePx: 12, scale: 1, free: false, ...extra });
const draw = (shape: Shape, pts: [number, number][], a = aim()): Drawing => pts.reduce((d, [x, y]) => press(d, { x, y }, a), startDrawing(shape, FRAME));
const at = (d: Drawing) => d.points.map((p) => [p.x, p.y]);
const along = (pts: [number, number][], step = 4): XY[] => pts.slice(1).flatMap(([x, y], i) => {
  const [px, py] = pts[i];
  const n = Math.ceil(Math.hypot(x - px, y - py) / step);
  return Array.from({ length: n }, (_, k) => ({ x: px + (k * (x - px)) / n, y: py + (k * (y - py)) / n }));
}).concat({ x: pts[pts.length - 1][0], y: pts[pts.length - 1][1] });

describe('drawing by presses', () => {
  it('adds a point where each press lands, whole and inside the frame', () => {
    expect(at(draw('line', [[10.4, 20.6], [-30, 900], [1200, 5]]))).toEqual([[10, 21], [0, 800], [1000, 5]]);
  });
  it('never edits the state it was given', () => {
    const one = draw('line', [[1, 1]]);
    press(one, { x: 9, y: 9 }, aim());
    expect(at(one)).toEqual([[1, 1]]);
  });
  it('closes a region on its first point, within the radius on screen', () => {
    const d = draw('polygon', [[100, 100], [300, 100], [300, 300]]);
    expect(wouldClose(d, { x: 108, y: 105 }, aim())).toBe(true);
    expect(press(d, { x: 108, y: 105 }, aim())).toMatchObject({ state: 'done', points: d.points });
    expect(press(d, { x: 108, y: 105 }, aim({ scale: 4 })).points).toHaveLength(4);
    expect(press(d, { x: 140, y: 100 }, aim({ scale: 0.25 })).state).toBe('done');
  });
  it('takes a press on the first point as nothing while the region has two', () => {
    const d = draw('polygon', [[100, 100], [300, 100]]);
    expect(press(d, { x: 101, y: 100 }, aim())).toBe(d);
  });
  it('never closes a line: it can come back to its start', () => {
    expect(at(draw('line', [[100, 100], [300, 100], [300, 300], [100, 100]]))).toHaveLength(4);
  });
  it('takes a double press once', () => {
    expect(at(draw('line', [[100, 100], [200, 200], [200, 200]]))).toHaveLength(2);
  });
  it('snaps to another Zone, and not when let go', () => {
    const others = { points: [[205, 100]] as [number, number][] };
    expect(at(draw('line', [[100, 100], [200, 101]], aim(others)))[1]).toEqual([205, 100]);
    expect(at(draw('line', [[100, 100], [200, 101]], aim({ ...others, free: true })))[1]).toEqual([200, 101]);
  });
  it('closes when the press snaps onto the first point', () => {
    const a = aim({ points: [[100, 100]], px: 30, closePx: 5 });
    expect(press(draw('polygon', [[100, 100], [300, 100], [300, 300]], a), { x: 120, y: 100 }, a).state).toBe('done');
  });
});

describe('ending a drawing', () => {
  it('finishes a region at 3 points and a line at 2, not before', () => {
    const two: [number, number][] = [[1, 1], [50, 1]];
    expect(finish(draw('polygon', two)).state).toBe('drawing');
    expect(finish(draw('line', two)).state).toBe('done');
    expect(canFinish(draw('polygon', [...two, [50, 50]]))).toBe(true);
    expect(finish(draw('line', [[1, 1]])).state).toBe('drawing');
  });
  it('leaves nothing when cancelled, and takes no act after an end', () => {
    const c = cancel(draw('line', [[1, 1], [50, 1]]));
    expect(c).toMatchObject({ state: 'cancelled', points: [] });
    expect(drawn(c, 'z', 'm', () => 'n')).toBeNull();
    const done = finish(draw('line', [[1, 1], [50, 1]]));
    for (const next of [press(done, { x: 90, y: 90 }, aim()), stroke(done, along([[1, 1], [90, 90]]), aim()), undoLast(done), cancel(done), finish(done)]) expect(next).toBe(done);
  });
  it('gives new Markers numbered 0, 100, 200, each with an id', () => {
    let n = 0;
    const o = drawn(finish(draw('polygon', [[1, 1], [50, 1], [50, 50]])), 'z', 'm', () => `n${n++}`)!;
    expect(o).toMatchObject({ zone: 'z', map: 'm', shape: 'polygon', word: 'polygon' });
    expect(o.points.map((p) => [p.id, p.order])).toEqual([['n0', 0], ['n1', 100], ['n2', 200]]);
    expect(drawn(draw('polygon', [[1, 1]]), 'z', 'm', () => 'n')).toBeNull();
  });
});

describe('undo while drawing', () => {
  it('takes back the last point, down to none', () => {
    const d = draw('line', [[1, 1], [50, 1]]);
    expect(at(undoLast(d))).toEqual([[1, 1]]);
    const none = undoLast(undoLast(d));
    expect(at(none)).toEqual([]);
    expect(undoLast(none)).toBe(none);
  });
  it('takes back a stroke whole', () => {
    const d = stroke(draw('line', [[10, 10]]), along([[10, 10], [200, 10], [200, 200], [400, 200]]), aim());
    expect(d.points.length).toBeGreaterThan(3);
    expect(at(undoLast(d))).toEqual([[10, 10]]);
  });
});

describe('a stroke in a drawing', () => {
  it('goes on from the last point without repeating it', () => {
    const d = stroke(draw('line', [[10, 10]]), along([[13, 12], [200, 12]]), aim());
    expect(at(d)).toEqual([[10, 10], [200, 12]]);
  });
  it('closes a region when it ends where the region began', () => {
    const d = stroke(startDrawing('polygon', FRAME), along([[100, 100], [300, 100], [300, 300], [100, 300], [102, 106]]), aim());
    expect(d.state).toBe('done');
    expect(at(d)).toEqual([[100, 100], [300, 100], [300, 300], [100, 300]]);
  });
  it('snaps at both ends', () => {
    const d = stroke(startDrawing('line', FRAME), along([[100, 100], [300, 100]]), aim({ points: [[95, 100], [305, 104]] }));
    expect(at(d)).toEqual([[95, 100], [305, 104]]);
  });
  it('that hardly moved is a press', () => {
    expect(at(stroke(startDrawing('line', FRAME), [{ x: 10, y: 10 }, { x: 12, y: 11 }, { x: 15, y: 10 }], aim()))).toEqual([[10, 10]]);
  });
});
