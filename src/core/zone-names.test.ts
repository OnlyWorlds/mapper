import { describe, expect, it } from 'vitest';
import { zoneItem } from './scene';
import type { ZoneItem } from './types';
import { placeZoneNames, SpotCache, type NamesView } from './zone-names';

const zone = (id: string, name: string | null, points: [number, number][], shape: 'polygon' | 'line' = 'polygon'): ZoneItem => ({ ...zoneItem({ zone: id, map: 'm', shape, points: points.map(([x, y]) => [x, y, 0]) }, [0, 0]), name });
const box = (x: number, y: number, w: number, h: number): [number, number][] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
/** One pixel to a unit, the map's y running up; 7 pixels to a letter. */
const view = (o: Partial<NamesView> = {}): NamesView => ({ scale: 1, toScreen: (x, y) => [x, 1000 - y], w: 1000, h: 1000, measure: (t) => t.length * 7, height: 16, taken: [], dots: [], max: 20, ...o });
const place = (zones: ZoneItem[], o: Partial<NamesView> = {}) => placeZoneNames(zones, view(o), new SpotCache());

describe('the names of regions', () => {
  it('stand at their one spot, and nowhere when the text does not fit there', () => {
    const big = zone('a', 'Fenmere', box(100, 100, 200, 100));
    const [n] = place([big]);
    expect(n.text).toBe('Fenmere');
    expect(Math.hypot(n.x - 200, n.y - 150)).toBeLessThan(60);
    expect(n.rect[2] - n.rect[0]).toBe(7 * 7 + 6);
    expect(place([zone('b', 'Fenmere', box(100, 100, 50, 100))])).toEqual([]);
    expect(place([zone('c', 'Fenmere', box(100, 100, 200, 14))])).toEqual([]);
    // Wide enough by its box alone, and not where the name would stand.
    expect(place([zone('d', 'Fenmere', [[100, 100], [160, 100], [160, 106], [106, 106], [106, 160], [100, 160]])])).toEqual([]);
    // Nearer, the same region has the room.
    expect(place([zone('b', 'Fenmere', box(100, 100, 50, 100))], { scale: 2, toScreen: (x, y) => [x * 2, 1000 - y * 2] })).toHaveLength(1);
  });
  it('a line has its name at the middle of its length, when it is as long as the text', () => {
    expect(place([zone('r', 'Mill road', [[100, 100], [300, 100]], 'line')])[0]).toMatchObject({ x: 200 });
    expect(place([zone('r', 'Mill road', [[100, 100], [140, 100]], 'line')])).toEqual([]);
  });
  /** The least distance from a box to a line, on screen. */
  const off = (rect: readonly number[], points: readonly (readonly [number, number])[]) => {
    let least = Infinity;
    for (let i = 1; i < points.length; i++) for (let t = 0; t <= 1; t += 1 / 400) {
      const x = points[i - 1][0] + t * (points[i][0] - points[i - 1][0]);
      const y = 1000 - (points[i - 1][1] + t * (points[i][1] - points[i - 1][1]));
      least = Math.min(least, Math.hypot(Math.max(rect[0] - x, 0, x - rect[2]), Math.max(rect[1] - y, 0, y - rect[3])));
    }
    return least;
  };
  it('a line’s name stands just above it, clear of its ring, on a level, a sloping and a bent stretch', () => {
    for (const points of [[[100, 100], [300, 100]], [[100, 100], [300, 160]], [[100, 160], [300, 100]], [[100, 100], [200, 160], [300, 100]], [[100, 160], [200, 100], [300, 160]]] as [number, number][][]) {
      const [n] = place([zone('r', 'Mill road', points, 'line')]);
      const d = off(n.rect, points);
      expect(d, JSON.stringify(points)).toBeGreaterThanOrEqual(5);
      expect(d, JSON.stringify(points)).toBeLessThanOrEqual(8);
      // Above: the line at the name's middle is under it.
      const mid = 1000 - (points.length === 3 ? points[1][1] : (points[0][1] + points[1][1]) / 2);
      expect(n.rect[3], JSON.stringify(points)).toBeLessThan(mid);
      expect(Math.abs((n.rect[0] + n.rect[2]) / 2 - 200)).toBeLessThan(1);
    }
  });
  it('on a stretch steeper than 45 degrees it stands beside the line, at the height of its middle', () => {
    for (const points of [[[200, 100], [200, 300]], [[180, 100], [220, 300]], [[220, 100], [180, 300]]] as [number, number][][]) {
      const [n] = place([zone('r', 'Mill road', points, 'line')]);
      const d = off(n.rect, points);
      expect(d).toBeGreaterThanOrEqual(5);
      expect(d).toBeLessThanOrEqual(8);
      expect(n.rect[0]).toBeGreaterThan(200);
      expect(n.y).toBeCloseTo(200, 0);
    }
  });
  it('a line’s name takes its other side where the first is taken or its own line comes back there, and is never on it', () => {
    const level: [number, number][] = [[100, 100], [300, 100]];
    const [up] = place([zone('r', 'Mill road', level, 'line')]);
    const [down] = place([zone('r', 'Mill road', level, 'line')], { taken: [up.rect] });
    expect(down.rect[1]).toBeGreaterThan(900);
    expect(off(down.rect, level)).toBeGreaterThanOrEqual(5);
    const steep: [number, number][] = [[200, 100], [200, 300]];
    const [right] = place([zone('r', 'Mill road', steep, 'line')]);
    expect(place([zone('r', 'Mill road', steep, 'line')], { taken: [right.rect] })[0].rect[2]).toBeLessThan(200);
    // Its middle lies on the lower of two legs with no room between them: the name goes under.
    const back: [number, number][] = [[100, 112], [390, 112], [390, 100], [90, 100], [90, 88], [100, 88]];
    const [n] = place([zone('r', 'Mill road', back, 'line')]);
    if (n) expect(off(n.rect, back)).toBeGreaterThanOrEqual(5);
  });
  it('one that may stand outside is placed first, inside where it fits and else just above its outline, then below', () => {
    const small = zone('s', 'The Fen', box(400, 400, 35, 28));
    expect(place([small])).toEqual([]);
    const outside = new Set([small.id]);
    const [n] = place([small], { outside });
    expect(n.rect[3]).toBeLessThanOrEqual(1000 - 428 - 5);
    expect(n.rect[3]).toBeGreaterThanOrEqual(1000 - 428 - 8);
    expect((n.rect[0] + n.rect[2]) / 2).toBeCloseTo(417.5, 0);
    expect(place([small], { outside, taken: [n.rect] })[0].rect[1]).toBeGreaterThanOrEqual(1000 - 400 + 5);
    const roomy = zone('s', 'The Fen', box(400, 400, 200, 100));
    expect(place([roomy], { outside })[0].rect).toEqual(place([roomy])[0].rect);
    // A larger one's name would take its place: the one that is selected comes first.
    const large = zone('l', 'Outer', box(300, 380, 235, 140));
    const alone = place([large])[0].rect;
    expect(place([large, zone('s', 'The Fen', box(alone[0], 1000 - alone[1] - 40, 35, 28))], { outside })[0].text).toBe('The Fen');
  });
  it('give way to a Pin, to a Pin’s name and to the page’s boxes: one height up, one down, then two, and then no name', () => {
    const z = zone('a', 'Fenmere', box(100, 100, 200, 100));
    const [{ rect, y }] = place([z]);
    /** How many of its heights from its spot the name stands with these rows taken; null for no name. */
    const step = (rows: number[]) => {
      const got = place([z], { taken: rows.map((r) => [rect[2] - 2, rect[1] - 16 * r + 2, rect[2] + 40, rect[3] - 16 * r - 2]) });
      return got.length ? Math.round((got[0].y - y) / 16) : null;
    };
    expect([step([]), step([0]), step([0, 1]), step([0, 1, -1]), step([0, 1, -1, 2]), step([0, 1, -1, 2, -2])]).toEqual([0, 1, -1, 2, -2, null]);
    expect(place([z], { taken: [[rect[2] + 1, rect[1], rect[2] + 40, rect[3]]] })[0].y).toBe(y);
    // A Pin on the spot itself: the name stands over it.
    expect(place([z], { dots: [{ anchor: 'p', sx: (rect[0] + rect[2]) / 2, sy: (rect[1] + rect[3]) / 2, r: 4.5 }] })[0].y).toBe(y + 16);
  });
  it('is never moved to where it does not fit', () => {
    // Room for one line of text at the spot, and none above or below it.
    const z = zone('a', 'F', box(100, 100, 20, 20));
    const [{ rect }] = place([z]);
    expect(place([z], { taken: [rect] })).toEqual([]);
  });
  it('one with no name says nothing, and of two that meet the larger region’s stands', () => {
    expect(place([zone('a', null, box(100, 100, 200, 100))])).toEqual([]);
    const got = place([zone('small', 'Inner', box(150, 140, 100, 20)), zone('large', 'Outer', box(100, 100, 200, 100))]);
    expect(got.map((n) => n.text)).toEqual(['Outer']);
  });
  it('a spot is looked for again only when the points change', () => {
    const c = new SpotCache();
    const a = c.get(zone('a', 'A', box(0, 0, 100, 100)));
    expect(c.get(zone('a', 'A', box(0, 0, 100, 100)))).toBe(a);
    expect(c.get(zone('a', 'A', box(300, 0, 100, 100)))!.x).toBeGreaterThan(300);
  });
});
