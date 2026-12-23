// The names of regions and lines on a map. A region's stands at its spot (`nameSpot`), or one or two of the
// text's own heights above or below it where that is taken. A line's stands just above the middle of its
// length, clear of the ring a selected one wears, or beside it where it runs steeper than 45 degrees; where
// that is taken, on its other side. Each is drawn only where it fits (`nameFits`), and never where it would
// meet a Pin, a Pin's name, another region's name or a box of the page. Pins' names are placed first, so theirs win.
import type { Dot } from './labels';
import { segDist } from './hit';
import { nameFits, nameSpot, type NameSpot } from './outline-name';
import type { ZoneItem } from './types';

/** A name placed: its spot in the Map's frame (it follows the camera), and its box on screen when it was placed. */
export interface ZoneName {
  anchor: string;
  text: string;
  x: number;
  y: number;
  rect: [number, number, number, number];
}

export interface NamesView {
  /** Screen pixels per Map unit. */
  scale: number;
  toScreen: (x: number, y: number) => [number, number];
  w: number;
  h: number;
  /** A text's width in pixels. */
  measure: (text: string) => number;
  /** The text's height in pixels. */
  height: number;
  /** Boxes already taken: Pins' names, and the page's own. */
  taken: readonly (readonly number[])[];
  dots: readonly Dot[];
  max: number;
  /** Placed before the others, and just outside its outline where it has no room inside: a selected one on a phone. */
  outside?: ReadonlySet<string>;
}

type Rect = ZoneName['rect'];
type Point = readonly [number, number];

/** Where a name is tried, in its own heights from its spot, up first: the middle, then one step each way, then two. */
const STEPS = [0, 1, -1, 2, -2];
/** From the middle of an outline's stroke to the name beside it, in pixels: past the ring of a selected one (view/render.ts). */
const CLEAR = 6;

const over = (a: readonly number[], b: readonly number[]) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** The part of a box a segment passes through, or null. */
function within([ax, ay]: Point, [bx, by]: Point, r: readonly number[]): [Point, Point] | null {
  let t0 = 0;
  let t1 = 1;
  for (const [p, d, lo, hi] of [[ax, bx - ax, r[0], r[2]], [ay, by - ay, r[1], r[3]]]) {
    if (d === 0) {
      if (p < lo || p > hi) return null;
      continue;
    }
    t0 = Math.max(t0, Math.min((lo - p) / d, (hi - p) / d));
    t1 = Math.min(t1, Math.max((lo - p) / d, (hi - p) / d));
  }
  return t0 <= t1 ? [[ax + t0 * (bx - ax), ay + t0 * (by - ay)], [ax + t1 * (bx - ax), ay + t1 * (by - ay)]] : null;
}

/** How far a segment stands from a box: 0 where it touches it. */
function away(a: Point, b: Point, r: Rect): number {
  if (within(a, b, r)) return 0;
  const toBox = ([x, y]: Point) => Math.hypot(Math.max(r[0] - x, 0, x - r[2]), Math.max(r[1] - y, 0, y - r[3]));
  return Math.min(toBox(a), toBox(b), ...[[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]].map(([x, y]) => segDist(x, y, a[0], a[1], b[0], b[1])));
}

/** The point so far along a line, and the segment it lies on. */
function along(p: readonly Point[], far: number): { at: Point; i: number } {
  let left = Math.max(0, far);
  for (let i = 1; i < p.length; i++) {
    const len = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    if (len > 0 && left <= len) return { at: [p[i - 1][0] + (left / len) * (p[i][0] - p[i - 1][0]), p[i - 1][1] + (left / len) * (p[i][1] - p[i - 1][1])], i };
    left -= len;
  }
  return { at: p[p.length - 1], i: p.length - 1 };
}

/** The line each way from a point of it, for as long as it stays in a band of the screen. */
function stretch(p: readonly Point[], { at, i }: { at: Point; i: number }, band: Rect): [Point, Point][] {
  const out: [Point, Point][] = [];
  for (const rest of [p.slice(i), p.slice(0, i).reverse()]) {
    let from = at;
    for (const to of rest) {
      const part = within(from, to, band);
      if (!part) break;
      out.push(part);
      if (to[0] < band[0] || to[0] > band[2] || to[1] < band[1] || to[1] > band[3]) break;
      from = to;
    }
  }
  return out;
}

/** The boxes a name may stand in beside what is drawn there: on the first side, on the other, and each a height farther. */
function beside(segs: readonly (readonly [Point, Point])[], [cx, cy]: Point, width: number, height: number, steep: boolean): Rect[] {
  const out: Rect[] = [];
  const ways: Point[] = steep ? [[1, 0], [-1, 0]] : [[0, -1], [0, 1]];
  for (const [dx, dy] of ways) {
    const edge = Math.max(...segs.flat().map(([x, y]) => (x - cx) * dx + (y - cy) * dy));
    let far = edge + CLEAR + (steep ? width : height) / 2;
    const box = (d: number): Rect => [cx + dx * d - width / 2, cy + dy * d - height / 2, cx + dx * d + width / 2, cy + dy * d + height / 2];
    // At a slope the nearest of it is a corner's, nearer than straight up or across.
    for (let i = 0; i < 6; i++) {
      const d = Math.min(...segs.map(([a, b]) => away(a, b, box(far))));
      if (d >= CLEAR - 0.1) break;
      far += (CLEAR - d) * 1.1;
    }
    out.push(box(far));
  }
  return [...out, ...out.map((r, i): Rect => { const [dx, dy] = ways[i]; return [r[0] + dx * height, r[1] + dy * height, r[2] + dx * height, r[3] + dy * height]; })];
}

/** Where a line's name may stand on screen, the best first: never nearer to any of the line than its ring. */
function besideLine(p: readonly Point[], width: number, height: number): Rect[] {
  let whole = 0;
  for (let i = 1; i < p.length; i++) whole += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
  const mid = along(p, whole / 2);
  const [a, b] = [along(p, whole / 2 - width / 2).at, along(p, whole / 2 + width / 2).at];
  const steep = Math.abs(b[1] - a[1]) > Math.abs(b[0] - a[0]);
  const [x, y] = mid.at;
  const band: Rect = steep ? [-Infinity, y - height / 2, Infinity, y + height / 2] : [x - width / 2, -Infinity, x + width / 2, Infinity];
  const near = stretch(p, mid, band);
  return beside(near.length ? near : [[mid.at, mid.at]], mid.at, width, height, steep)
    .filter((r) => p.every((q, i) => !i || away(p[i - 1], q, r) >= CLEAR - 1));
}

/** Where a region's name may stand outside it: just above its outline, or just below. */
function besideRegion(p: readonly Point[], width: number, height: number): Rect[] {
  const xs = p.map((q) => q[0]);
  const ys = p.map((q) => q[1]);
  const mid: Point = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const band: Rect = [mid[0] - width / 2, -Infinity, mid[0] + width / 2, Infinity];
  const segs = p.map((q, i) => within(q, p[(i + 1) % p.length], band)).filter((s): s is [Point, Point] => !!s);
  return segs.length ? beside(segs, mid, width, height, false).slice(0, 2) : [];
}

/** Each outline's spot, kept until its points change: finding one looks at many places. */
export class SpotCache {
  private kept = new Map<string, { points: readonly (readonly [number, number])[]; shape: string; spot: NameSpot | null }>();

  get(z: Pick<ZoneItem, 'id' | 'shape' | 'points'>): NameSpot | null {
    const k = this.kept.get(z.id);
    if (k && k.shape === z.shape && samePoints(k.points, z.points)) return k.spot;
    const spot = nameSpot(z.shape, z.points.map(([x, y]) => ({ x, y })));
    this.kept.set(z.id, { points: z.points, shape: z.shape, spot });
    return spot;
  }
}

export function samePoints(a: readonly (readonly [number, number])[], b: readonly (readonly [number, number])[]): boolean {
  return a === b || (a.length === b.length && a.every((p, i) => p[0] === b[i][0] && p[1] === b[i][1]));
}

/** The names that stand on the map now: the largest regions first, then lines, and before them all what may stand outside. */
export function placeZoneNames(zones: readonly ZoneItem[], v: NamesView, spots: SpotCache): ZoneName[] {
  const out: ZoneName[] = [];
  const isOut = (z: ZoneItem) => v.outside?.has(z.id) === true;
  const big = [...zones].filter((z) => z.name).sort((a, b) => Number(isOut(b)) - Number(isOut(a)) || b.area - a.area || (a.id < b.id ? -1 : 1));
  for (const z of big) {
    if (out.length >= v.max) break;
    const width = v.measure(z.name!) + 6;
    // Too small on screen for its name wherever it would stand: its spot is not looked for.
    const [x0, y0, x1, y1] = z.bbox;
    const small = (x1 - x0) * v.scale < width || (y1 - y0) * v.scale < v.height;
    if (z.shape === 'polygon' ? small && !isOut(z) : Math.hypot(x1 - x0, y1 - y0) === 0) continue;
    const [ax, ay] = v.toScreen(x0, y1);
    const [bx, by] = v.toScreen(x1, y0);
    if (bx < 0 || by < 0 || ax > v.w || ay > v.h) continue;
    const ring = z.points.map(([x, y]) => ({ x, y }));
    const free = (rect: Rect) => rect[0] >= 0 && rect[1] >= 0 && rect[2] <= v.w && rect[3] <= v.h
      && !v.taken.some((t) => over(rect, t)) && !out.some((o) => over(rect, o.rect))
      && !v.dots.some((d) => Math.hypot(Math.max(rect[0], Math.min(d.sx, rect[2])) - d.sx, Math.max(rect[1], Math.min(d.sy, rect[3])) - d.sy) < d.r + 1);
    const drawn = () => z.points.map(([x, y]) => v.toScreen(x, y));
    let rects: Rect[] = [];
    if (z.shape === 'line') {
      if (nameFits(z.shape, ring, ring[0], width / v.scale, v.height / v.scale)) rects = besideLine(drawn(), width, v.height);
    } else {
      const spot = small ? null : spots.get(z);
      if (spot) {
        for (const step of STEPS) {
          const at = { x: spot.x, y: spot.y + (step * v.height) / v.scale };
          if (!nameFits(z.shape, ring, at, width / v.scale, v.height / v.scale)) continue;
          const [sx, sy] = v.toScreen(at.x, at.y);
          rects.push([sx - width / 2, sy - v.height / 2, sx + width / 2, sy + v.height / 2]);
        }
      }
      if (isOut(z)) rects.push(...besideRegion(drawn(), width, v.height));
    }
    const rect = rects.find(free);
    if (!rect) continue;
    // Kept in the Map's frame, so it follows the camera until it rests again.
    const [ox, oy] = v.toScreen(x0, y0);
    const at = { x: x0 + ((rect[0] + rect[2]) / 2 - ox) / v.scale, y: y0 - ((rect[1] + rect[3]) / 2 - oy) / v.scale };
    out.push({ anchor: z.id, text: z.name!, x: at.x, y: at.y, rect });
  }
  return out;
}
