// A traced stroke as the few points that carry its shape: the hand's wobble is averaged out, sharp
// corners and both ends stay where they were drawn, and what is left is thinned until it is at most
// TRACE_MAX points. Every distance here is one on screen, so a stroke keeps the detail it was seen at.
import { segDist } from './hit';
import { reach, type Size, type XY } from './outline';

/** The most points one stroke leaves. */
export const TRACE_MAX = 60;
/** A stroke that goes no farther than this from its start (screen pixels) is a press. */
export const TRACE_MIN_PX = 8;
/** How far (screen pixels) the line may lie from the points kept for it. */
const TOLERANCE_PX = 3;
/** A corner is a turn of at least this much between the ways in and out, each measured over CORNER_PX. */
const CORNER_TURN = Math.PI / 3;
const CORNER_PX = 12;
/** A sample is averaged with at most this many on each side, none farther along the stroke than SMOOTH_PX. */
const SMOOTH_SIDE = 3;
const SMOOTH_PX = 10;

/** The length of the stroke up to each sample. */
function lengths(p: readonly XY[]): number[] {
  const s = [0];
  for (let i = 1; i < p.length; i++) s.push(s[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y));
  return s;
}

/** The samples where the stroke turns sharply, one for each turn, the sharpest TRACE_MAX - 2 of them, in order. */
function corners(p: readonly XY[], s: readonly number[], span: number): number[] {
  const turns: { i: number; turn: number }[] = [];
  let a = 0;
  let b = 0;
  for (let i = 1; i < p.length - 1; i++) {
    if (s[i] < span || s[s.length - 1] - s[i] < span) continue;
    while (s[i] - s[a + 1] >= span) a++;
    while (s[b] - s[i] < span) b++;
    const inX = p[i].x - p[a].x, inY = p[i].y - p[a].y, outX = p[b].x - p[i].x, outY = p[b].y - p[i].y;
    const turn = Math.abs(Math.atan2(inX * outY - inY * outX, inX * outX + inY * outY));
    if (turn >= CORNER_TURN) turns.push({ i, turn });
  }
  turns.sort((x, y) => y.turn - x.turn || x.i - y.i);
  const kept: number[] = [];
  for (const { i } of turns) {
    if (kept.length === TRACE_MAX - 2) break;
    if (kept.every((k) => Math.abs(s[k] - s[i]) >= span)) kept.push(i);
  }
  return kept.sort((x, y) => x - y);
}

/** The samples from `a` to `b` averaged along the stroke, both ends as they are. */
function smooth(p: readonly XY[], s: readonly number[], a: number, b: number, span: number): XY[] {
  const out: XY[] = [];
  for (let i = a; i <= b; i++) {
    let r = Math.min(SMOOTH_SIDE, i - a, b - i);
    while (r > 0 && (s[i + r] - s[i] > span || s[i] - s[i - r] > span)) r--;
    let x = 0;
    let y = 0;
    for (let k = i - r; k <= i + r; k++) {
      x += p[k].x;
      y += p[k].y;
    }
    out.push(r ? { x: x / (2 * r + 1), y: y / (2 * r + 1) } : p[i]);
  }
  return out;
}

/** The points of a run that lie farther than `tolerance` from the line the kept ones make, and its ends. */
function thin(p: readonly XY[], tolerance: number): XY[] {
  const keep = new Set([0, p.length - 1]);
  const todo: [number, number][] = [[0, p.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop()!;
    let far = tolerance;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const d = segDist(p[i].x, p[i].y, p[a].x, p[a].y, p[b].x, p[b].y);
      if (d > far) {
        far = d;
        at = i;
      }
    }
    if (at < 0) continue;
    keep.add(at);
    todo.push([a, at], [at, b]);
  }
  return p.filter((_, i) => keep.has(i));
}

/** The points with each one that repeats the one before it left out. */
export function noRepeats(points: readonly XY[]): XY[] {
  return points.filter((p, i) => i === 0 || p.x !== points[i - 1].x || p.y !== points[i - 1].y);
}

/** Whether a stroke is only a press: it never went TRACE_MIN_PX from where it began. */
export function isPress(raw: readonly XY[], scale: number): boolean {
  const near = reach(TRACE_MIN_PX, scale);
  return raw.every((p) => Math.hypot(p.x - raw[0].x, p.y - raw[0].y) < near);
}

/**
 * A stroke's raw samples (Map units, at `scale` screen pixels to one) as at most TRACE_MAX points:
 * whole numbers inside the frame, no two neighbours equal, the first and last where the stroke began
 * and ended.
 */
export function trace(raw: readonly XY[], frame: Size, scale: number): XY[] {
  const w = Math.floor(frame.w);
  const h = Math.floor(frame.h);
  const p = noRepeats(
    raw.filter((q) => Number.isFinite(q.x) && Number.isFinite(q.y)).map((q) => ({ x: Math.min(w, Math.max(0, q.x)), y: Math.min(h, Math.max(0, q.y)) })),
  );
  const unit = scale > 0 && Number.isFinite(scale) ? 1 / scale : 1;
  let kept: XY[] = p;
  if (p.length > 2) {
    const s = lengths(p);
    const pins = [0, ...corners(p, s, CORNER_PX * unit), p.length - 1];
    const runs = pins.slice(1).map((b, i) => smooth(p, s, pins[i], b, SMOOTH_PX * unit));
    let tolerance = TOLERANCE_PX * unit;
    do {
      // Each run starts on the point the one before it ended on.
      kept = runs.flatMap((r, i) => thin(r, tolerance).slice(i ? 1 : 0));
      tolerance *= 1.25;
    } while (kept.length > TRACE_MAX);
  }
  return noRepeats(kept.map((q) => ({ x: Math.round(q.x), y: Math.round(q.y) })));
}
