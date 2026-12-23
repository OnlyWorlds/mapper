// Where a Zone's name stands on the map: in a region, the inner point farthest from its edges, and where
// many are as far (a region of even width), the one nearest its middle; on a line, the middle of its length. And whether the text has room there. All in Map units: the screen
// divides its pixels by the scale first.
import { inside, segDist } from './hit';
import { boxOf, type Shape, type XY } from './outline';

export interface NameSpot extends XY {
  /** How far the nearest edge of a region is from here (0 on a line). */
  room: number;
}

/** How near the best a region's spot is, as a share of the region's shorter side. */
const PRECISION = 1 / 100;
/** At most this many spots are measured, and no more than EDGES edges in all: a longer outline gets a rougher spot, in time. */
const LOOKS = 6000;
const EDGES = 2e7;

/** The middle of a line's length. */
function middle(p: readonly XY[]): XY {
  let half = 0;
  for (let i = 1; i < p.length; i++) half += Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y) / 2;
  for (let i = 1; i < p.length; i++) {
    const len = Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y);
    if (len > 0 && half <= len) {
      const t = half / len;
      return { x: p[i - 1].x + t * (p[i].x - p[i - 1].x), y: p[i - 1].y + t * (p[i].y - p[i - 1].y) };
    }
    half -= len;
  }
  return { x: p[p.length - 1].x, y: p[p.length - 1].y };
}

/** Where the name stands, or null for an outline with no point. A region with no area is read as its line. */
export function nameSpot(shape: Shape, points: readonly XY[]): NameSpot | null {
  if (!points.length) return null;
  const { x0, y0, x1, y1 } = boxOf(points);
  const side = Math.min(x1 - x0, y1 - y0);
  if (shape === 'line' || points.length < 3 || !(side > 0)) return { ...middle(points), room: 0 };

  // Squares over the region, the most promising looked into first and cut in four, until none can hold
  // a spot better than the best by more than the precision.
  const ring = points.map((p) => [p.x, p.y] as [number, number]);
  const depth = (x: number, y: number) => {
    let d = Infinity;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) d = Math.min(d, segDist(x, y, ring[j][0], ring[j][1], ring[i][0], ring[i][1]));
    return inside(ring, x, y) ? d : -d;
  };
  type Square = { x: number; y: number; h: number; most: number };
  const queue: Square[] = [];
  let left = Math.min(LOOKS, EDGES / ring.length);
  const best: NameSpot = { x: 0, y: 0, room: 0 };
  const look = (x: number, y: number, h: number) => {
    left--;
    const d = depth(x, y);
    if (d > best.room) Object.assign(best, { x, y, room: d });
    const most = d + h * Math.SQRT2;
    if (most <= best.room + side * PRECISION) return;
    let lo = 0;
    let hi = queue.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (queue[mid].most < most) lo = mid + 1;
      else hi = mid;
    }
    queue.splice(lo, 0, { x, y, h, most });
  };
  const cell = Math.max(side, Math.max(x1 - x0, y1 - y0) / 32);
  for (let x = x0; x < x1; x += cell) for (let y = y0; y < y1; y += cell) look(x + cell / 2, y + cell / 2, cell / 2);
  while (left > 0 && queue.length) {
    const c = queue.pop()!;
    if (c.most <= best.room + side * PRECISION) break;
    const h = c.h / 2;
    for (const [sx, sy] of [[-h, -h], [h, -h], [-h, h], [h, h]]) look(c.x + sx, c.y + sy, h);
  }
  if (!(best.room > 0)) return { ...middle(points), room: 0 };

  // Of all the spots with as much room, to the same precision, the one nearest the middle of the region's box:
  // squares again, the nearest looked into first, until none can hold a nearer one.
  const enough = best.room - side * PRECISION;
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  let far = Math.hypot(best.x - mx, best.y - my);
  const near = (s: { x: number; y: number; h: number }) => Math.max(0, Math.hypot(s.x - mx, s.y - my) - s.h * Math.SQRT2);
  const open: Square[] = [{ x: mx, y: my, h: Math.max(x1 - x0, y1 - y0) / 2, most: 0 }];
  left = Math.min(LOOKS, EDGES / ring.length) / 2;
  while (left-- > 0 && open.length) {
    let i = 0;
    for (let k = 1; k < open.length; k++) if (near(open[k]) < near(open[i])) i = k;
    const [c] = open.splice(i, 1);
    if (near(c) >= far) break;
    const d = depth(c.x, c.y);
    if (d + c.h * Math.SQRT2 < enough) continue;
    const at = Math.hypot(c.x - mx, c.y - my);
    if (d >= enough && at < far) {
      Object.assign(best, { x: c.x, y: c.y, room: d });
      far = at;
    }
    if (c.h <= (side * PRECISION) / 2) continue;
    const h = c.h / 2;
    for (const [sx, sy] of [[-h, -h], [h, -h], [-h, h], [h, h]]) open.push({ x: c.x + sx, y: c.y + sy, h, most: 0 });
  }
  return best;
}

/** Whether the segment enters the open box. */
function crosses(a: XY, b: XY, x0: number, y0: number, x1: number, y1: number): boolean {
  let t0 = 0;
  let t1 = 1;
  for (const [p, d, lo, hi] of [[a.x, b.x - a.x, x0, x1], [a.y, b.y - a.y, y0, y1]]) {
    if (d === 0) {
      if (p <= lo || p >= hi) return false;
      continue;
    }
    const u = (lo - p) / d;
    const v = (hi - p) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
  }
  return t0 < t1;
}

/**
 * Whether a text box of this width and height, centred on the spot, has room: in a region, when it
 * lies inside with no edge through it; on a line, when the line is at least as long as the text.
 */
export function nameFits(shape: Shape, points: readonly XY[], at: XY, width: number, height: number): boolean {
  if (shape === 'line') {
    let len = 0;
    for (let i = 1; i < points.length; i++) len += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    return len > 0 && len >= width;
  }
  if (points.length < 3 || !inside(points.map((p) => [p.x, p.y] as [number, number]), at.x, at.y)) return false;
  const x0 = at.x - width / 2, x1 = at.x + width / 2, y0 = at.y - height / 2, y1 = at.y + height / 2;
  return points.every((p, i) => !crosses(p, points[(i + 1) % points.length], x0, y0, x1, y1));
}
