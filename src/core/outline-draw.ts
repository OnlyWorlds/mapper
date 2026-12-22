// A region or a road being drawn, as a state that is never edited in place: each act answers the next
// state, and one that does nothing answers the state it was given. Nothing here has an id or an order
// until the drawing is done (`drawn`), so a cancelled one leaves nothing behind.
import { freshOrders, landing, MIN_POINTS, reach, type Outline, type Shape, type Size, type Snap, type XY } from './outline';
import { isPress, noRepeats, trace } from './outline-trace';

export interface Drawing {
  shape: Shape;
  frame: Size;
  points: readonly XY[];
  /** How many points stood before each act that added some: a press adds one, a stroke many. */
  acts: readonly number[];
  state: 'drawing' | 'done' | 'cancelled';
}

/** What a press is read by: the snap points and the scale, and how near the first point closes a region. */
export interface Aim extends Snap {
  /** The first point's radius in screen pixels. */
  closePx: number;
}

export function startDrawing(shape: Shape, frame: Size): Drawing {
  return { shape, frame, points: [], acts: [], state: 'drawing' };
}

const same = (a: XY, b: XY) => a.x === b.x && a.y === b.y;
const near = (a: XY, b: XY, r: number) => Math.hypot(a.x - b.x, a.y - b.y) <= r;

/** Whether it has the points its shape needs, so Enter or the button finishes it. */
export function canFinish(d: Drawing): boolean {
  return d.state === 'drawing' && d.points.length >= MIN_POINTS[d.shape];
}

/** Done, when it has its fewest points; else as it was. */
export function finish(d: Drawing): Drawing {
  return canFinish(d) ? { ...d, state: 'done' } : d;
}

export function cancel(d: Drawing): Drawing {
  return d.state === 'drawing' ? { ...d, points: [], acts: [], state: 'cancelled' } : d;
}

/** Whether a press here means the region's first point: near it on screen, or landing on it. */
function onFirst(d: Drawing, at: XY, aim: Aim): boolean {
  if (d.shape !== 'polygon' || d.points.length < 2) return false;
  return near(at, d.points[0], reach(aim.closePx, aim.scale)) || same(landing(at, d.frame, aim), d.points[0]);
}

/** Whether a press here closes the region, for the first point to light up. */
export function wouldClose(d: Drawing, at: XY, aim: Aim): boolean {
  return canFinish(d) && onFirst(d, at, aim);
}

/**
 * A press: a point where it lands, or the region closed when it is on the first point. Nothing happens
 * on the last point again (a double press), nor on the first while the region has too few to close.
 */
export function press(d: Drawing, at: XY, aim: Aim): Drawing {
  if (d.state !== 'drawing' || !Number.isFinite(at.x) || !Number.isFinite(at.y)) return d;
  if (onFirst(d, at, aim)) return finish(d);
  const p = landing(at, d.frame, aim);
  if (d.points.length && same(p, d.points[d.points.length - 1])) return d;
  return { ...d, points: [...d.points, p], acts: [...d.acts, d.points.length] };
}

/**
 * A traced stroke, on from the last point: its ends snap as a press does. One that hardly moved is a
 * press. A region's stroke that ends on the first point (its own, when it began the drawing) closes it.
 */
export function stroke(d: Drawing, raw: readonly XY[], aim: Aim): Drawing {
  if (d.state !== 'drawing' || !raw.length) return d;
  if (isPress(raw, aim.scale)) return press(d, raw[0], aim);
  const line = trace(raw, d.frame, aim.scale);
  if (line.length < 2) return press(d, raw[0], aim);
  line[0] = landing(line[0], d.frame, aim);
  line[line.length - 1] = landing(line[line.length - 1], d.frame, aim);
  // Begun on the last point: the stroke goes on from it.
  if (d.points.length && near(line[0], d.points[d.points.length - 1], reach(aim.closePx, aim.scale))) line.shift();
  let points = noRepeats([...d.points, ...line]);
  const closes = onFirst({ ...d, points }, points[points.length - 1], aim);
  if (closes) points = points.slice(0, -1);
  // A region never ends where it begins: its last edge runs back to the first point.
  while (d.shape === 'polygon' && points.length > 1 && same(points[points.length - 1], points[0])) points = points.slice(0, -1);
  if (points.length <= d.points.length) return closes ? finish(d) : d;
  const next: Drawing = { ...d, points, acts: [...d.acts, d.points.length] };
  return closes ? finish(next) : next;
}

/** The last act taken back: a press's point, or a whole stroke. */
export function undoLast(d: Drawing): Drawing {
  if (d.state !== 'drawing' || !d.acts.length) return d;
  return { ...d, points: d.points.slice(0, d.acts[d.acts.length - 1]), acts: d.acts.slice(0, -1) };
}

/** A finished drawing as an outline of new Markers, numbered 0, 100, 200…; null until it is done. */
export function drawn(d: Drawing, zone: string, map: string, newId: () => string): Outline | null {
  if (d.state !== 'done') return null;
  const orders = freshOrders(d.points.length);
  return { zone, map, shape: d.shape, word: d.shape, points: d.points.map((p, i) => ({ id: newId(), x: p.x, y: p.y, order: orders[i], row: null })) };
}
