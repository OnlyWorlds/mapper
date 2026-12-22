// A Zone's outline as it is edited: its Markers read as the standard reads them, and each change
// answered as a new outline. Pure: nothing is edited in place, nothing is sent, and an edit that
// changes nothing answers the outline it was given, so `after === before` says "nothing to do".
//   Every point an edit puts down is a whole number inside the Map's frame, from its bottom left.
//   A point keeps its Marker's id; a new one is named by the function the caller passes.
//   A region never falls under 3 points, a line never under 2.
// Drawing a new one is outline-draw.ts, what an edit writes is outline-diff.ts.
import { clampDrop } from './board';
import { segDist } from './hit';
import { cp, whole } from './rows';
import type { Frame } from './scene';
import type { Row, ZoneItem } from './types';

export type Shape = 'polygon' | 'line';
export type Size = Pick<Frame, 'w' | 'h'>;
export interface XY {
  x: number;
  y: number;
}

/** The fewest points each shape holds. */
export const MIN_POINTS: Readonly<Record<Shape, number>> = { polygon: 3, line: 2 };
/** The step between two points' `order` in an outline numbered here. */
export const ORDER_STEP = 100;
/** The largest whole number the server stores for `order`. */
export const ORDER_MAX = 2147483647;

/** One point of an outline: its Marker. */
export interface Vertex extends XY {
  id: string;
  /** The Marker's `order`, or null when it has no whole one. */
  order: number | null;
  /** The Marker as served (its other fields come back with it when its removal is undone); null for a new one. */
  row: Row | null;
}

/** A Zone's outline on one Map. */
export interface Outline {
  zone: string;
  map: string;
  shape: Shape;
  /** The Zone's own `shape` as its row has it (missing, or another word, reads as polygon). */
  word: unknown;
  /** In the outline's order. */
  points: readonly Vertex[];
}

/** Other Zones' points a point may snap to, and how near: a radius on screen, and the camera's scale. */
export interface Snap {
  points: readonly (readonly [number, number])[];
  /** The radius in screen pixels. */
  px: number;
  /** Screen pixels per Map unit. */
  scale: number;
  /** Let go: nothing snaps (Alt held). */
  free: boolean;
}

/** A radius on screen as Map units. */
export function reach(px: number, scale: number): number {
  return px > 0 && scale > 0 ? px / scale : 0;
}

const finite = (p: XY) => Number.isFinite(p.x) && Number.isFinite(p.y);

/** The standard's order of an outline: `order` ascending, one with none after every one that has it, ties by id. */
export function byOrder(a: { id: string; order: number | null }, b: { id: string; order: number | null }): number {
  if (a.order !== null && b.order !== null && a.order !== b.order) return a.order - b.order;
  if ((a.order === null) !== (b.order === null)) return a.order === null ? 1 : -1;
  return cp(a.id, b.id);
}

/**
 * A Zone's outline on one Map, from Markers as served (any others among them are passed over, and one
 * with no whole x and y is no point). Of two rows with one id the last is read, as the standard reads them.
 */
export function readOutline(zone: Row, markers: readonly Row[], mapId: string): Outline {
  const rows = new Map(markers.map((m) => [m.id, m]));
  const points: Vertex[] = [];
  for (const m of rows.values()) {
    if (m.zone !== zone.id || m.map !== mapId) continue;
    const x = whole(m.x);
    const y = whole(m.y);
    if (x === null || y === null) continue;
    points.push({ id: m.id, x, y, order: whole(m.order), row: m });
  }
  points.sort(byOrder);
  return { zone: zone.id, map: mapId, shape: zone.shape === 'line' ? 'line' : 'polygon', word: zone.shape, points };
}

/** Whether two states are one outline: the same Markers at the same places in the same order, and the same shape. */
export function sameOutline(a: Outline, b: Outline): boolean {
  return a.zone === b.zone && a.map === b.map && a.shape === b.shape && a.points.length === b.points.length
    && a.points.every((p, i) => p.id === b.points[i].id && p.x === b.points[i].x && p.y === b.points[i].y && p.order === b.points[i].order);
}

/** The points other Zones offer to snap to, from the scene's items: every Zone's but the one in hand. */
export function snapPoints(zones: readonly Pick<ZoneItem, 'element' | 'points'>[], except: string | null): [number, number][] {
  return zones.filter((z) => z.element !== except).flatMap((z) => z.points);
}

/**
 * Where a point lands: on the nearest snap point within the radius, else where it is, rounded and
 * clamped to the frame. A snap point that is not a whole number inside the frame is not one.
 */
export function landing(at: XY, frame: Size, snap: Snap | null): XY {
  let best: XY | null = null;
  if (snap && !snap.free) {
    let near = reach(snap.px, snap.scale);
    for (const [x, y] of snap.points) {
      const d = Math.hypot(x - at.x, y - at.y);
      if (d > near || (best && d === near)) continue;
      const [ix, iy] = clampDrop(x, y, frame);
      if (ix !== x || iy !== y) continue;
      best = { x, y };
      near = d;
    }
  }
  if (best) return best;
  const [x, y] = clampDrop(at.x, at.y, frame);
  return { x, y };
}

/** Numbers for `n` points in a row: 0, 100, 200… */
export function freshOrders(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i * ORDER_STEP);
}

/** Whether every point has an `order` and each is above the one before. */
export function ascending(points: readonly { order: number | null }[]): boolean {
  return points.every((p, i) => p.order !== null && (i === 0 || p.order > (points[i - 1].order ?? Infinity)));
}

/** The outline with these points, numbered afresh when their orders do not ascend. */
function settled(o: Outline, points: readonly Vertex[]): Outline {
  if (ascending(points)) return { ...o, points };
  const orders = freshOrders(points.length);
  return { ...o, points: points.map((p, i) => (p.order === orders[i] ? p : { ...p, order: orders[i] })) };
}

/** The whole number halfway between two (a step on from the last when `b` is null), or null past the largest. With none left between, it repeats `a`, and the outline is numbered afresh for it. */
function orderBetween(a: number | null, b: number | null): number | null {
  if (a === null) return null;
  const mid = b === null ? a + ORDER_STEP : a + Math.floor((b - a) / 2);
  return mid <= ORDER_MAX ? mid : null;
}

export interface Edge {
  /** The edge runs from this point to the next; on a region the last one runs back to the first. */
  index: number;
  distance: number;
  /** The place on the edge nearest the point asked about. */
  foot: XY;
}

/** The edge nearest a point (the first of equals), or null when the outline has none. */
export function nearestEdge(shape: Shape, points: readonly XY[], at: XY): Edge | null {
  if (points.length < 2 || !finite(at)) return null;
  let best: Edge | null = null;
  const n = shape === 'polygon' ? points.length : points.length - 1;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const distance = segDist(at.x, at.y, a.x, a.y, b.x, b.y);
    if (best && distance >= best.distance) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / len)) : 0;
    best = { index: i, distance, foot: { x: a.x + t * dx, y: a.y + t * dy } };
  }
  return best;
}

/**
 * A new point on the edge nearest `at`, on the edge itself, so the shape stays as it is until the
 * point is moved. Nothing changes when no edge is within `within` Map units, or when the place falls
 * on one of the edge's own ends. `id` is the new point's, for the drag that follows.
 */
export function insertPoint(o: Outline, at: XY, frame: Size, newId: () => string, within = Infinity): { outline: Outline; id: string | null } {
  const e = nearestEdge(o.shape, o.points, at);
  if (!e || e.distance > within) return { outline: o, id: null };
  const a = o.points[e.index];
  const b = o.points[(e.index + 1) % o.points.length];
  const p = landing(e.foot, frame, null);
  if ((p.x === a.x && p.y === a.y) || (p.x === b.x && p.y === b.y)) return { outline: o, id: null };
  const next = o.points[e.index + 1] as Vertex | undefined;
  const id = newId();
  // A next point with no order leaves no number between: the whole outline is numbered afresh.
  const order = next && next.order === null ? null : orderBetween(a.order, next ? next.order : null);
  const points = [...o.points.slice(0, e.index + 1), { id, ...p, order, row: null }, ...o.points.slice(e.index + 1)];
  return { outline: settled(o, points), id };
}

/** One point moved, landing as a drawn one does (snapped, else rounded and clamped to the frame). */
export function movePoint(o: Outline, id: string, to: XY, frame: Size, snap: Snap | null): Outline {
  const i = o.points.findIndex((p) => p.id === id);
  if (i < 0 || !finite(to)) return o;
  const p = landing(to, frame, snap);
  if (p.x === o.points[i].x && p.y === o.points[i].y) return o;
  return settled(o, o.points.map((v, k) => (k === i ? { ...v, ...p } : v)));
}

/** Whether a point can go: the shape keeps its fewest points. */
export function canRemove(o: Outline): boolean {
  return o.points.length > MIN_POINTS[o.shape];
}

/** One point taken out; nothing changes when the shape would fall under its fewest points. */
export function removePoint(o: Outline, id: string): Outline {
  if (!canRemove(o) || !o.points.some((p) => p.id === id)) return o;
  return settled(o, o.points.filter((p) => p.id !== id));
}

/**
 * How far along one axis a shape may go of the way asked: to the frame's edge and no farther. One
 * that already stands past an edge never goes farther out, and is not pulled in.
 */
function room(by: number, lo: number, hi: number, size: number): number {
  const min = Math.min(0, -lo);
  const max = Math.max(0, Math.floor(size) - hi);
  return Math.min(max, Math.max(min, Math.round(by)));
}

/** The whole shape moved: the movement is clamped, never a point, so its form is kept at the frame's edge. */
export function moveShape(o: Outline, by: XY, frame: Size): Outline {
  if (!o.points.length || !finite(by)) return o;
  const xs = o.points.map((p) => p.x);
  const ys = o.points.map((p) => p.y);
  const dx = room(by.x, Math.min(...xs), Math.max(...xs), frame.w);
  const dy = room(by.y, Math.min(...ys), Math.max(...ys), frame.h);
  if (!dx && !dy) return o;
  return settled(o, o.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })));
}

/** A region made a line, or a line a region; nothing changes when it has too few points for it. */
export function changeShape(o: Outline, shape: Shape): Outline {
  if (o.shape === shape || o.points.length < MIN_POINTS[shape]) return o;
  return { ...o, shape, word: shape };
}
