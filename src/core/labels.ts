// Labels where they fit: the candidates in the list's order (most linked first, ties by name),
// placed greedily in screen space, at most `max`, none over another, none over another point's dot,
// and none under the page's own boxes over the map (the card or the List, the zoom column); beside
// the point first, then above or below it; chosen again when the camera rests
// and when those boxes open, close or change size.
import type { PlacedLabel } from './hit';

export interface LabelCandidate {
  anchor: string;
  text: string;
  /** The anchor's place on screen, CSS pixels. */
  sx: number;
  sy: number;
  /** This anchor's own gap to its text, where it is drawn wider than the rest (a near icon in 3D). */
  gap?: number;
}

export interface PlaceOptions {
  w: number;
  h: number;
  max: number;
  /** The text's height in CSS pixels. */
  font: number;
  /** The gap between the point and the text. */
  gap: number;
  /**
   * Boxes over the map, [x0, y0, x1, y1] in the same CSS pixels: a name never runs under one. A name
   * whose right side would reach one takes the next side clear; when no side is clear it is left out.
   */
  avoid?: readonly (readonly number[])[];
  /**
   * Every point drawn on the map, the candidates' own included: a name never runs over another point,
   * so each name reads as its own point's. `r` is the point's drawn radius in CSS pixels.
   */
  dots?: readonly Dot[];
  /**
   * Anchors whose name is shown even where every side runs over another point (a pressed Pin): on the
   * first side clear of other points if there is one, else on the first side clear of names and boxes.
   */
  keep?: ReadonlySet<string>;
}

export interface Dot {
  anchor: string;
  sx: number;
  sy: number;
  r: number;
  /** A pressed or marked Pin: kept clear even by the names a crowded map places over other points. */
  firm?: boolean;
}

export interface Placed extends PlacedLabel {
  text: string;
  /** Which side of the point the text sits: beside it first, then above or below, centred. */
  side: 'right' | 'left' | 'above' | 'below';
  /** The text's middle below the point, CSS pixels (0 beside it, negative above). */
  dy: number;
  /** From the point to the text beside it, CSS pixels. */
  gap: number;
}

function overlaps(a: readonly number[], b: readonly number[]): boolean {
  return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
}

/** Clear of a dot: the box's nearest point stands at least a pixel outside the dot's rim. */
function overDot(rect: readonly number[], d: Dot): boolean {
  const cx = Math.max(rect[0], Math.min(d.sx, rect[2]));
  const cy = Math.max(rect[1], Math.min(d.sy, rect[3]));
  return Math.hypot(cx - d.sx, cy - d.sy) < d.r + 1;
}

/**
 * The dots in square cells, so each box asks only the dots near it, and stops at the first it runs over.
 * Keys are numbers (a cell's column times a large odd stride plus its row), never strings, at every rest.
 * The few dots wider than half a cell (a near icon, a ring) are asked one by one, so one of them never
 * widens every box's search. `firm` asks only the firm dots.
 */
const CELL = 24;
const STRIDE = 1_000_003;
function dotGrid(dots: readonly Dot[]): (rect: readonly number[], own: string, firm: boolean) => boolean {
  const cells = new Map<number, Dot[]>();
  const wide: Dot[] = [];
  for (const d of dots) {
    if (d.r > CELL / 2) {
      wide.push(d);
      continue;
    }
    const k = Math.floor(d.sx / CELL) * STRIDE + Math.floor(d.sy / CELL);
    const list = cells.get(k);
    if (list) list.push(d);
    else cells.set(k, [d]);
  }
  const reach = CELL / 2 + 1;
  return (rect, own, firm) => {
    for (const d of wide) if (d.anchor !== own && (!firm || d.firm) && overDot(rect, d)) return true;
    for (let i = Math.floor((rect[0] - reach) / CELL); i <= Math.floor((rect[2] + reach) / CELL); i++)
      for (let j = Math.floor((rect[1] - reach) / CELL); j <= Math.floor((rect[3] + reach) / CELL); j++) {
        const list = cells.get(i * STRIDE + j);
        if (list) for (const d of list) if (d.anchor !== own && (!firm || d.firm) && overDot(rect, d)) return true;
      }
    return false;
  };
}

/**
 * The candidates in their order, except that where Pins stand within `within` pixels of each other and
 * one of them is a Location, the Location's name is tried first: on a map the place is the name a reader
 * looks for in a cluster. A name steps back only behind a Location at most `window` places below it (the
 * names a view may show), so a Location ranked far down never sinks a top name out of reach. Each other
 * candidate keeps its rank against everyone outside its cluster. Pass only the candidates in view.
 */
export function locationsFirst<T extends LabelCandidate>(cands: readonly T[], isLocation: (c: T) => boolean, within: number, window: number): T[] {
  const key = cands.map((_, i) => i);
  // The Locations in cells `within` wide: a candidate asks only the nine cells round it.
  const cell = Math.max(1, within);
  const locs = new Map<number, number[]>();
  const at = (x: number, y: number) => Math.floor(x / cell) * STRIDE + Math.floor(y / cell);
  cands.forEach((c, j) => {
    if (!isLocation(c)) return;
    const k = at(c.sx, c.sy);
    const list = locs.get(k);
    if (list) list.push(j);
    else locs.set(k, [j]);
  });
  if (!locs.size) return [...cands];
  cands.forEach((c, i) => {
    if (isLocation(c)) return;
    const cx = Math.floor(c.sx / cell), cy = Math.floor(c.sy / cell);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const j of locs.get((cx + dx) * STRIDE + cy + dy) ?? []) {
          const d = cands[j];
          if (j > i && j - i <= window && Math.hypot(d.sx - c.sx, d.sy - c.sy) <= within) key[i] = Math.max(key[i], j + 0.5);
        }
  });
  return cands.map((c, i) => [c, key[i]] as const).sort((a, b) => a[1] - b[1]).map(([c]) => c);
}

export function placeLabels(cands: readonly LabelCandidate[], measure: (text: string) => number, o: PlaceOptions): Placed[] {
  const out: Placed[] = [];
  const half = o.font / 2 + 2;
  const hits = o.dots?.length ? dotGrid(o.dots) : null;
  const sides = (c: LabelCandidate): [[number, number, number, number], Placed['side'], number][] => {
    const tw = measure(c.text) + 6;
    const gap = c.gap ?? o.gap;
    const up = gap + half;
    return [
      [[c.sx + gap, c.sy - half, c.sx + gap + tw, c.sy + half], 'right', 0],
      [[c.sx - gap - tw, c.sy - half, c.sx - gap, c.sy + half], 'left', 0],
      [[c.sx - tw / 2, c.sy - up - half, c.sx + tw / 2, c.sy - up + half], 'above', -up],
      [[c.sx - tw / 2, c.sy + up - half, c.sx + tw / 2, c.sy + up + half], 'below', up],
    ];
  };
  // `dots`: clear of every other point, or (a pressed Pin's name, a crowded map's fill) of the firm ones.
  const fits = (c: LabelCandidate, rect: readonly number[], dots: 'all' | 'firm') =>
    !(rect[0] < 0 || rect[2] > o.w || rect[1] < 0 || rect[3] > o.h) &&
    !out.some((p) => overlaps(p.rect, rect)) &&
    !o.avoid?.some((b) => overlaps(b, rect)) &&
    !hits?.(rect, c.anchor, dots === 'firm');
  const inView = (c: LabelCandidate) => !(c.sx < 0 || c.sy < 0 || c.sx > o.w || c.sy > o.h);
  const placed = new Set<string>();
  const put = (c: LabelCandidate, pick: [[number, number, number, number], Placed['side'], number] | undefined) => {
    if (!pick) return;
    out.push({ anchor: c.anchor, text: c.text, rect: pick[0], side: pick[1], dy: pick[2], gap: c.gap ?? o.gap });
    placed.add(c.anchor);
  };
  for (const c of cands) {
    if (out.length >= o.max) break;
    if (!inView(c)) continue;
    const tries = sides(c);
    put(c, tries.find(([rect]) => fits(c, rect, 'all')) ?? (o.keep?.has(c.anchor) ? tries.find(([rect]) => fits(c, rect, 'firm')) : undefined));
  }
  // A map too crowded for names clear of every point (more names in view than it may show, thousands of
  // Pins at Fit) is never left with fewer than half its names: the highest ranked fill to half, over
  // other points as before them, never over a pressed or marked one. A map with room keeps every name clear.
  const floor = Math.floor(o.max / 2);
  if (hits && out.length < floor && cands.filter(inView).length >= o.max) {
    for (const c of cands) {
      if (out.length >= floor) break;
      if (placed.has(c.anchor) || !inView(c)) continue;
      put(c, sides(c).find(([rect]) => fits(c, rect, 'firm')));
    }
  }
  return out;
}
