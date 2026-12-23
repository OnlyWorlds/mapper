// The names of regions and lines on a map: each at its spot (`nameSpot`), or one or two of the text's own
// heights above or below it where that is taken, drawn only where it fits (`nameFits`), and never where it would meet a Pin, a Pin's name, another region's name or a box of the
// page. Pins' names are placed first, so theirs win.
import type { Dot } from './labels';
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
}

/** Where a name is tried, in its own heights from its spot, up first: the middle, then one step each way, then two. */
const STEPS = [0, 1, -1, 2, -2];

const over = (a: readonly number[], b: readonly number[]) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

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

/** The names that stand on the map now, the largest regions first, then lines. */
export function placeZoneNames(zones: readonly ZoneItem[], v: NamesView, spots: SpotCache): ZoneName[] {
  const out: ZoneName[] = [];
  const big = [...zones].filter((z) => z.name).sort((a, b) => b.area - a.area || (a.id < b.id ? -1 : 1));
  for (const z of big) {
    if (out.length >= v.max) break;
    const width = v.measure(z.name!) + 6;
    // Too small on screen for its name wherever it would stand: its spot is not looked for.
    const [x0, y0, x1, y1] = z.bbox;
    if (z.shape === 'polygon' ? (x1 - x0) * v.scale < width || (y1 - y0) * v.scale < v.height : Math.hypot(x1 - x0, y1 - y0) === 0) continue;
    const [ax, ay] = v.toScreen(x0, y1);
    const [bx, by] = v.toScreen(x1, y0);
    if (bx < 0 || by < 0 || ax > v.w || ay > v.h) continue;
    const spot = spots.get(z);
    if (!spot) continue;
    const ring = z.points.map(([x, y]) => ({ x, y }));
    const free = (rect: ZoneName['rect']) => rect[0] >= 0 && rect[1] >= 0 && rect[2] <= v.w && rect[3] <= v.h
      && !v.taken.some((t) => over(rect, t)) && !out.some((o) => over(rect, o.rect))
      && !v.dots.some((d) => Math.hypot(Math.max(rect[0], Math.min(d.sx, rect[2])) - d.sx, Math.max(rect[1], Math.min(d.sy, rect[3])) - d.sy) < d.r + 1);
    for (const step of STEPS) {
      const at = { x: spot.x, y: spot.y + (step * v.height) / v.scale };
      if (!nameFits(z.shape, ring, at, width / v.scale, v.height / v.scale)) continue;
      const [sx, sy] = v.toScreen(at.x, at.y);
      const rect: ZoneName['rect'] = [sx - width / 2, sy - v.height / 2, sx + width / 2, sy + v.height / 2];
      if (!free(rect)) continue;
      out.push({ anchor: z.id, text: z.name!, x: at.x, y: at.y, rect });
      break;
    }
  }
  return out;
}
