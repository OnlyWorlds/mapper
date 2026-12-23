import { describe, expect, it } from 'vitest';
import { inside } from './hit';
import { nameFits, nameSpot } from './outline-name';
import type { XY } from './outline';

const p = (...pts: [number, number][]): XY[] => pts.map(([x, y]) => ({ x, y }));
const square = p([0, 0], [100, 0], [100, 100], [0, 100]);
/** A bay open to the right: the mean of its points lies in the bay, outside it. */
const bay = p([0, 0], [100, 0], [100, 20], [20, 20], [20, 80], [100, 80], [100, 100], [0, 100]);

describe('where a name stands', () => {
  it('in a square, is its middle', () => {
    const s = nameSpot('polygon', square)!;
    expect(Math.hypot(s.x - 50, s.y - 50)).toBeLessThan(2);
    expect(s.room).toBeGreaterThan(48);
  });
  it('is nearest the middle where many spots have as much room, so a name with room there fits', () => {
    for (const [w, h] of [[400, 60], [60, 400], [200, 20], [1000, 100]]) {
      const long = p([0, 0], [w, 0], [w, h], [0, h]);
      const s = nameSpot('polygon', long)!;
      expect(Math.hypot(s.x - w / 2, s.y - h / 2), `${w} by ${h}`).toBeLessThan(2);
      expect(s.room).toBeGreaterThan(Math.min(w, h) * 0.48);
    }
    const long = p([0, 0], [400, 0], [400, 60], [0, 60]);
    expect(nameFits('polygon', long, nameSpot('polygon', long)!, 90, 16)).toBe(true);
    // A band that leans, and one that is even but for a wide end: the end has more room, so it stands there.
    const leans = nameSpot('polygon', p([0, 0], [300, 300], [260, 340], [-40, 40]))!;
    expect(Math.hypot(leans.x - 130, leans.y - 170)).toBeLessThan(6);
    expect(nameSpot('polygon', p([0, 20], [300, 20], [300, 0], [400, 0], [400, 100], [300, 100], [300, 80], [0, 80]))!.x).toBeGreaterThan(330);
  });
  it('is inside a region that bends round', () => {
    const s = nameSpot('polygon', bay)!;
    expect(inside(bay.map((q) => [q.x, q.y]), s.x, s.y)).toBe(true);
    expect(s.room).toBeGreaterThan(9.5);
  });
  it('is the middle of a line’s length, not its middle point', () => {
    expect(nameSpot('line', p([0, 0], [10, 0], [20, 0], [100, 0]))).toEqual({ x: 50, y: 0, room: 0 });
    expect(nameSpot('line', p([5, 5]))).toEqual({ x: 5, y: 5, room: 0 });
  });
  it('is on a region with no area, and nowhere with no point', () => {
    expect(nameSpot('polygon', p([0, 0], [50, 0], [100, 0]))).toEqual({ x: 50, y: 0, room: 0 });
    expect(nameSpot('polygon', [])).toBeNull();
  });
  it('comes quickly for a long coast and a sliver', () => {
    const coast = Array.from({ length: 600 }, (_, i) => ({ x: 1000 + (700 + 200 * Math.sin(i * 7)) * Math.cos(i / 95.5), y: 1000 + (700 + 200 * Math.sin(i * 7)) * Math.sin(i / 95.5) }));
    const t = performance.now();
    expect(nameSpot('polygon', coast)!.room).toBeGreaterThan(300);
    expect(nameSpot('polygon', p([0, 0], [8000, 3], [8000, 4], [0, 1]))!.room).toBeGreaterThan(0);
    expect(performance.now() - t).toBeLessThan(500);
  });
});

describe('whether a name fits', () => {
  it('in a region, when the box is inside it with no edge through it', () => {
    expect(nameFits('polygon', square, { x: 50, y: 50 }, 90, 20)).toBe(true);
    expect(nameFits('polygon', square, { x: 50, y: 50 }, 110, 20)).toBe(false);
    expect(nameFits('polygon', square, { x: 90, y: 50 }, 40, 20)).toBe(false);
    expect(nameFits('polygon', square, { x: 150, y: 50 }, 4, 4)).toBe(false);
  });
  it('not when an edge runs through the box while its corners are inside', () => {
    const notch = p([0, 0], [100, 0], [100, 100], [52, 100], [50, 45], [48, 100], [0, 100]);
    expect(nameFits('polygon', notch, { x: 50, y: 40 }, 60, 30)).toBe(false);
    expect(nameFits('polygon', notch, { x: 50, y: 25 }, 60, 30)).toBe(true);
  });
  it('on a line, when the line is as long as the text', () => {
    const l = p([0, 0], [30, 0], [30, 40]);
    expect(nameFits('line', l, { x: 30, y: 5 }, 70, 12)).toBe(true);
    expect(nameFits('line', l, { x: 30, y: 5 }, 71, 12)).toBe(false);
  });
});
