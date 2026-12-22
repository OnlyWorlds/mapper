import { describe, expect, it } from 'vitest';
import { segDist } from './hit';
import { trace, TRACE_MAX } from './outline-trace';
import type { XY } from './outline';

const FRAME = { w: 1000, h: 1000 };
const line = (a: XY, b: XY, n: number) => Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }));
const off = (p: XY, l: XY[]) => Math.min(...l.slice(1).map((b, i) => segDist(p.x, p.y, l[i].x, l[i].y, b.x, b.y)));

describe('a traced stroke', () => {
  it('straight, is its two ends', () => {
    expect(trace(line({ x: 10.2, y: 10 }, { x: 400, y: 90.7 }, 80), FRAME, 1)).toEqual([{ x: 10, y: 10 }, { x: 400, y: 91 }]);
  });
  it('keeps a sharp corner where it was drawn', () => {
    const raw = [...line({ x: 100, y: 100 }, { x: 300, y: 100 }, 50), ...line({ x: 300, y: 100 }, { x: 300, y: 400 }, 75)];
    expect(trace(raw, FRAME, 1)).toEqual([{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 400 }]);
  });
  it('keeps a point by a corner that fell between two samples', () => {
    const raw = [...line({ x: 100, y: 100 }, { x: 297, y: 100 }, 50), ...line({ x: 300, y: 103 }, { x: 300, y: 400 }, 75)];
    expect(Math.min(...trace(raw, FRAME, 1).map((p) => Math.hypot(p.x - 300, p.y - 100)))).toBeLessThan(5);
  });
  it('loses the wobble of a hand', () => {
    const raw = line({ x: 100, y: 500 }, { x: 700, y: 500 }, 200).map((p, i) => ({ x: p.x, y: p.y + (i % 2 ? 3.4 : -3.4) * (i > 0 && i < 200 ? 1 : 0) }));
    expect(trace(raw, FRAME, 1)).toHaveLength(2);
  });
  it('stays by the line that was drawn', () => {
    const raw = Array.from({ length: 300 }, (_, i) => ({ x: 100 + i * 2, y: 500 + 120 * Math.sin(i / 30) }));
    const t = trace(raw, FRAME, 1);
    expect(t.length).toBeLessThan(40);
    for (const p of raw) expect(off(p, t)).toBeLessThan(5);
  });
  it('keeps more when seen closer', () => {
    const raw = Array.from({ length: 400 }, (_, i) => ({ x: 500 + 40 * Math.cos(i / 64), y: 500 + 40 * Math.sin(i / 64) }));
    expect(trace(raw, FRAME, 8).length).toBeGreaterThan(trace(raw, FRAME, 1).length);
  });
  it('is at most 60 points, however rough and however many corners', () => {
    const zigzag = Array.from({ length: 200 }, (_, i) => line({ x: i * 5, y: i % 2 ? 900 : 100 }, { x: (i + 1) * 5, y: i % 2 ? 100 : 900 }, 40)).flat();
    const t = trace(zigzag, FRAME, 1);
    expect(t.length).toBeLessThanOrEqual(TRACE_MAX);
    expect(t.length).toBeGreaterThan(40);
    expect(t[0]).toEqual({ x: 0, y: 100 });
    expect(t[t.length - 1]).toEqual({ x: 1000, y: 100 });
  });
  it('stays inside the frame, and repeats no neighbour', () => {
    const t = trace(line({ x: -80, y: 500 }, { x: 1200, y: 1300 }, 100), FRAME, 1);
    for (const p of t) expect(p.x >= 0 && p.x <= 1000 && p.y >= 0 && p.y <= 1000).toBe(true);
    const tiny = trace(line({ x: 5.1, y: 5.1 }, { x: 5.4, y: 5.4 }, 10), FRAME, 40);
    expect(tiny).toEqual([{ x: 5, y: 5 }]);
  });
  it('takes a stroke of nothing, and a number that is none', () => {
    expect(trace([], FRAME, 1)).toEqual([]);
    expect(trace([{ x: NaN, y: 1 }, { x: 3, y: 4 }], FRAME, 1)).toEqual([{ x: 3, y: 4 }]);
    expect(trace(line({ x: 0, y: 0 }, { x: 90, y: 0 }, 9), FRAME, Infinity).length).toBeGreaterThan(1);
  });
});
