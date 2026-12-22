// Made-up outlines by the hundred, from a seeded generator, held to what must always be true of them.
import { mapSpace } from '@onlyworlds/sdk';
import { describe, expect, it } from 'vitest';
import { segDist } from './hit';
import { applied, difference, inverse, stands, writes, zoneMade, zoneRemoved, type Difference } from './outline-diff';
import { cancel, drawn, finish, press, startDrawing, stroke, undoLast, type Aim } from './outline-draw';
import { nameFits, nameSpot } from './outline-name';
import { changeShape, insertPoint, MIN_POINTS, movePoint, moveShape, nearestEdge, ORDER_MAX, readOutline, removePoint, type Outline, type Shape, type Size, type Snap } from './outline';
import { trace, TRACE_MAX } from './outline-trace';
import type { Row } from './types';

const RUNS = 400;

/** The same numbers for the same seed (mulberry32). */
function dice(seed: number) {
  let s = seed;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const whole = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));
  const one = <T>(of: readonly T[]): T => of[whole(0, of.length - 1)];
  const id = () => `${one(['a', 'B', 'z', '0', 'é'])}${whole(0, 1e9).toString(36)}`;
  return { next, whole, one, id };
}
type Dice = ReturnType<typeof dice>;

interface Made {
  frame: Size;
  zone: Row;
  markers: Row[];
  rows: Row[];
}

/** A Zone's rows on Map m as a world may hold them, tidy or not, with other rows among them. */
function world(d: Dice): Made {
  const frame = { w: d.whole(20, 4000), h: d.whole(20, 4000) };
  const shape = d.one<unknown>(['polygon', 'line', 'line', undefined, 'Line', '']);
  const zone: Row = { type: 'zone', id: 'zone', name: 'Z', shape };
  const orders = d.one<(i: number) => unknown>([
    (i) => i, (i) => i * 100, (i) => i * 100, () => undefined, () => 7, () => d.whole(-3, 3), (i) => (d.next() < 0.3 ? null : i), () => d.one([1.5, '2', 3, 4]),
    (i) => ORDER_MAX - 3000 + i, (i) => (i < 4 ? i : ORDER_MAX - 100 + i),
  ]);
  const n = d.whole(shape === 'line' ? 2 : 3, 40);
  const markers: Row[] = Array.from({ length: n }, (_, i) => ({ type: 'marker', id: d.id(), name: '', zone: 'zone', map: 'm', x: d.whole(0, frame.w), y: d.whole(0, frame.h), order: orders(i), description: `p${i}` }));
  const extra: Row[] = [
    { type: 'marker', id: 'no-point', name: '', zone: 'zone', map: 'm', x: null, y: 3, order: 1 },
    { type: 'marker', id: 'other-zone', name: '', zone: 'zone2', map: 'm', x: 1, y: 1, order: 1 },
    { type: 'zone', id: 'zone2', name: 'Y' },
  ];
  const map: Row = { type: 'map', id: 'm', width: frame.w, height: frame.h };
  return { frame, zone, markers, rows: [map, zone, ...markers, ...extra].sort(() => d.next() - 0.5) };
}

const ascending = (points: readonly { order: number | null }[]) => points.every((p, i) => p.order !== null && (i === 0 || p.order > points[i - 1].order!));
const sdkPoints = (rows: readonly Row[]) => mapSpace(rows).zones.find((z) => z.zone === 'zone' && z.map === 'm');
const read = (rows: readonly Row[]) => readOutline(rows.find((r) => r.id === 'zone')!, rows.filter((r) => r.type === 'marker'), 'm');
const xy = (o: Outline) => o.points.map((p) => [p.x, p.y]);
const inFrame = (pts: readonly { x: number; y: number }[], f: Size) => pts.every((p) => Number.isInteger(p.x) && Number.isInteger(p.y) && p.x >= 0 && p.y >= 0 && p.x <= f.w && p.y <= f.h);
/** Rows by id with only what they say: a missing field and a null one are the same. */
const said = (rows: readonly Row[]) => Object.fromEntries(rows.map((r) => [r.id, Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null && v !== undefined).sort())]));

/** One change by hand, anywhere, inside the frame or out of it. */
function change(d: Dice, o: Outline, frame: Size): Outline {
  const at = () => ({ x: d.next() * frame.w * 1.6 - frame.w * 0.3, y: d.next() * frame.h * 1.6 - frame.h * 0.3 });
  const p = d.one(o.points);
  const snap: Snap = { points: [[3, 3], [frame.w + 5, 2], [frame.w, frame.h]], px: 40, scale: 0.5, free: d.next() < 0.5 };
  switch (d.whole(0, 5)) {
    case 0: case 1: return insertPoint(o, at(), frame, d.id).outline;
    case 2: return movePoint(o, p.id, at(), frame, snap);
    case 3: return removePoint(o, p.id);
    case 4: return moveShape(o, at(), frame);
    default: return changeShape(o, d.one<Shape>(['polygon', 'line']));
  }
}

const runs = Array.from({ length: RUNS }, (_, i) => i + 1);

describe(`${RUNS} made-up outlines`, () => {
  it('are read as the SDK reads them', () => {
    for (const seed of runs) {
      const { rows } = world(dice(seed));
      const o = read(rows);
      const sdk = sdkPoints(rows)!;
      expect({ shape: o.shape, points: xy(o) }, `seed ${seed}`).toEqual({ shape: sdk.shape, points: sdk.points.map(([x, y]) => [x, y]) });
    }
  });

  it('after any run of changes, hold their frame and their fewest points', () => {
    for (const seed of runs) {
      const d = dice(seed);
      const w = world(d);
      let o = read(w.rows);
      for (let i = 0; i < 12; i++) {
        o = change(d, o, w.frame);
        expect(inFrame(o.points, w.frame), `seed ${seed}: inside the frame`).toBe(true);
        expect(o.points.length, `seed ${seed}`).toBeGreaterThanOrEqual(MIN_POINTS[o.shape]);
        expect(new Set(o.points.map((p) => p.id)).size).toBe(o.points.length);
      }
    }
  });

  it('take a difference to what the SDK then reads, and its inverse back', () => {
    for (const seed of runs) {
      const d = dice(seed);
      const w = world(d);
      const before = read(w.rows);
      let after = before;
      for (let i = d.whole(1, 8); i > 0; i--) after = change(d, after, w.frame);
      const diff = difference(before, after);
      expect(stands(w.rows, diff), `seed ${seed}`).toBe(true);
      const rows = applied(w.rows, diff);
      const sdk = sdkPoints(rows)!;
      expect({ shape: sdk.shape, points: sdk.points.map(([x, y]) => [x, y]) }, `seed ${seed}`).toEqual({ shape: after.shape, points: xy(after) });
      const back = inverse(diff);
      expect(stands(rows, back), `seed ${seed}`).toBe(true);
      // An order that was no whole number is gone from a patched row: it reads as none, as it did.
      expect(sdkPoints(applied(rows, back)), `seed ${seed}`).toEqual(sdkPoints(w.rows));
      expect(inverse(back), `seed ${seed}`).toEqual(diff);
    }
  });

  // Each write of each act is a reading of its own, some 15,000 in all: 150 outlines, and time to spare.
  it('read right after every single write, there, back and there again', { timeout: 30_000 }, () => {
    let afresh = 0;
    let fromZero = 0;
    let untidy = 0;
    for (const seed of runs.slice(0, 150)) {
      const d = dice(seed);
      const w = world(d);
      // Every Marker told apart by its z, which the SDK hands on with its point.
      const mark = new Map<string, number>();
      const marked = (rows: readonly Row[]) => rows.map((r) => {
        if (r.type !== 'marker') return r;
        if (!mark.has(r.id)) mark.set(r.id, mark.size + 1);
        return { ...r, z: mark.get(r.id) };
      });
      let rows = marked(w.rows);
      /** One act's writes, each cut looked at, from one state to another. */
      const send = (diff: Difference, from: Outline, to: Outline, what: string) => {
        const say = `seed ${seed}, ${what}`;
        const must = (held: boolean, why: string) => {
          if (!held) expect.fail(`${say}: ${why}`);
        };
        const inOrder = (now: readonly string[], list: readonly string[]) => {
          const place = new Map(list.map((id, i) => [id, i]));
          const seen = now.flatMap((id) => place.get(id) ?? []);
          return seen.every((p, i) => i === 0 || p > seen[i - 1]);
        };
        const old = from.points.map((p) => p.id);
        const next = to.points.map((p) => p.id);
        const spot = new Set([...from.points, ...to.points].map((p) => `${p.id} ${p.x} ${p.y}`));
        let deleted = false;
        for (const x of writes(diff)) {
          if (x.op === 'delete') {
            deleted = true;
            rows = rows.filter((r) => r.id !== x.id);
          } else if (x.op === 'create') rows = [...rows, ...marked([{ ...x.body, id: x.id, type: x.type }])];
          else rows = rows.map((r) => (r.id === x.id ? { ...r, ...x.fields } : r));
          const names = [...mark.keys()];
          const points = sdkPoints(rows)!.points.map(([px, py, z]) => ({ id: names[z - 1], px, py }));
          const now = points.map((p) => p.id);
          must(inOrder(now, old), 'the old points in their order');
          must(inOrder(now, next), 'the wanted points in theirs');
          must(deleted || old.every((id) => now.includes(id)), 'no old point missing');
          must(points.every((p) => spot.has(`${p.id} ${p.px} ${p.py}`)), 'each point where it was or where it goes');
        }
        const end = sdkPoints(rows)!;
        expect({ shape: end.shape, points: end.points.map(([x, y]) => [x, y]) }, `${say}: the end`).toEqual({ shape: to.shape, points: xy(to) });
      };
      const states = [read(rows)];
      const acts: Difference[] = [];
      for (let a = 0; a < 3; a++) {
        const from = states[a];
        let to = from;
        for (let i = d.whole(1, 5); i > 0; i--) to = change(d, to, w.frame);
        const diff = difference(from, to);
        const sent = writes(diff);
        const gone = new Set(diff.remove.map((r) => r.id));
        const once = sent.filter((x) => !gone.has(x.id)).map((x) => x.id);
        expect(new Set(once).size, `seed ${seed}: no Marker that stays is written twice`).toBe(once.length);
        const given = diff.patch.filter((p) => 'order' in p.to).map((p) => p.to.order as number);
        if (given.length) {
          const high = Math.max(...from.points.map((p) => p.order ?? -Infinity), -1);
          const room = high + 100 * (from.points.length + diff.create.length) <= ORDER_MAX;
          afresh++;
          if (Math.min(...given) <= high) {
            fromZero++;
            expect(room, `seed ${seed}: numbered above the highest stored`).toBe(false);
          }
        }
        send(diff, from, to, `act ${a}`);
        acts.push(diff);
        states.push(read(rows));
        if (ascending(from.points)) expect(ascending(states[a + 1].points), `seed ${seed}: orders that ascend still do`).toBe(true);
        if (!diff.create.length) {
          expect(given.length, `seed ${seed}: no new point, no number given`).toBe(0);
          const was = new Map(from.points.map((p) => [p.id, p]));
          const moved = to.points.filter((p) => p.x !== was.get(p.id)!.x || p.y !== was.get(p.id)!.y).length;
          expect(sent.length, `seed ${seed}: a write for each change`).toBe(moved + diff.remove.length + (from.word === to.word ? 0 : 1));
          if (!ascending(from.points)) untidy++;
        }
        expect(writes(inverse(diff)).length, `seed ${seed}: an undo writes as much`).toBe(sent.length);
      }
      for (let a = 2; a >= 0; a--) send(inverse(acts[a]), states[a + 1], states[a], `undo of act ${a}`);
      for (let a = 0; a < 3; a++) send(inverse(inverse(acts[a])), states[a], states[a + 1], `redo of act ${a}`);
    }
    expect(untidy).toBeGreaterThan(30);
    expect(afresh).toBeGreaterThan(50);
    expect(fromZero).toBeGreaterThan(5);
  });

  it('come back whole after the Zone is removed', () => {
    for (const seed of runs) {
      const w = world(dice(seed));
      const gone = zoneRemoved(w.zone, w.rows.filter((r) => r.type === 'marker'), 'm').difference;
      const rows = applied(w.rows, gone);
      expect(rows.some((r) => r.id === 'zone' || r.zone === 'zone'), `seed ${seed}`).toBe(false);
      expect(said(applied(rows, inverse(gone))), `seed ${seed}`).toEqual(said(w.rows));
    }
  });

  it('keep every distance between their points when moved whole', () => {
    for (const seed of runs) {
      const d = dice(seed);
      const w = world(d);
      const o = read(w.rows);
      const m = moveShape(o, { x: (d.next() - 0.5) * 3 * w.frame.w, y: (d.next() - 0.5) * 3 * w.frame.h }, w.frame);
      expect(inFrame(m.points, w.frame), `seed ${seed}`).toBe(true);
      const from = (q: Outline) => q.points.map((p) => [p.id, p.x - q.points[0].x, p.y - q.points[0].y]);
      expect(from(m), `seed ${seed}`).toEqual(from(o));
    }
  });

  it('have a name’s place inside them, and a small box there fits', () => {
    for (const seed of runs) {
      const w = world(dice(seed));
      const o = read(w.rows);
      const s = nameSpot(o.shape, o.points)!;
      if (o.shape === 'line' || s.room === 0) continue;
      expect(nameFits('polygon', o.points, s, s.room, s.room), `seed ${seed}`).toBe(true);
      expect(nameFits('polygon', o.points, s, w.frame.w * 2, 1), `seed ${seed}`).toBe(false);
    }
  });
});

/** A hand's stroke: a walk that turns, now and then sharply, with a wobble. */
function scrawl(d: Dice, frame: Size) {
  let x = d.next() * frame.w;
  let y = d.next() * frame.h;
  let way = d.next() * 7;
  const step = Math.max(frame.w, frame.h) / d.whole(50, 400);
  return Array.from({ length: d.whole(2, 900) }, () => {
    way += d.next() < 0.03 ? d.next() * 4 : (d.next() - 0.5) * 0.6;
    x += Math.cos(way) * step;
    y += Math.sin(way) * step;
    return { x, y };
  });
}

describe(`${RUNS} made-up drawings`, () => {
  it('trace to at most 60 whole points inside the frame, no two neighbours equal', () => {
    let most = 0;
    for (const seed of runs) {
      const d = dice(seed);
      const frame = { w: d.whole(20, 4000), h: d.whole(20, 4000) };
      const raw = scrawl(d, frame);
      const t = trace(raw, frame, d.one([0.1, 0.5, 1, 4, 30]));
      most = Math.max(most, t.length);
      expect(t.length, `seed ${seed}`).toBeLessThanOrEqual(TRACE_MAX);
      expect(inFrame(t, frame), `seed ${seed}`).toBe(true);
      expect(t.some((p, i) => i > 0 && p.x === t[i - 1].x && p.y === t[i - 1].y), `seed ${seed}`).toBe(false);
      const end = (p: { x: number; y: number }) => ({ x: Math.round(Math.min(frame.w, Math.max(0, p.x))), y: Math.round(Math.min(frame.h, Math.max(0, p.y))) });
      expect([t[0], t[t.length - 1]], `seed ${seed}`).toEqual([end(raw[0]), end(raw[raw.length - 1])]);
    }
    expect(most).toBe(TRACE_MAX);
  });

  it('of presses, strokes and undos end in an outline the SDK reads as drawn', () => {
    let done = 0;
    for (const seed of runs) {
      const d = dice(seed);
      const frame = { w: d.whole(200, 4000), h: d.whole(200, 4000) };
      const shape = d.one<Shape>(['polygon', 'line']);
      const aim: Aim = { points: [[50, 50], [frame.w + 9, 9]], px: 10, closePx: 12, scale: d.one([0.25, 1, 4]), free: d.next() < 0.3 };
      let s = startDrawing(shape, frame);
      for (let i = d.whole(1, 12); i > 0; i--) {
        const was = s;
        const k = d.next();
        if (k < 0.65) s = press(s, { x: d.next() * frame.w * 1.2, y: d.next() * frame.h * 1.2 }, aim);
        else if (k < 0.85) s = undoLast(s);
        else s = stroke(s, scrawl(d, frame), aim);
        if (k < 0.65 && s.points.length > was.points.length) expect(undoLast(s), `seed ${seed}`).toEqual(was);
        expect(inFrame(s.points, frame), `seed ${seed}`).toBe(true);
      }
      s = finish(s);
      const o = drawn(s, 'zone', 'm', d.id);
      expect(o !== null, `seed ${seed}`).toBe(s.state === 'done');
      if (!o) {
        expect(s.points.length, `seed ${seed}`).toBeLessThan(MIN_POINTS[shape]);
        expect(cancel(s).points).toEqual([]);
        continue;
      }
      done++;
      expect(ascending(o.points)).toBe(true);
      const ring = shape === 'polygon' ? [...o.points, o.points[0]] : o.points;
      expect(ring.some((p, i) => i > 0 && segDist(p.x, p.y, ring[i - 1].x, ring[i - 1].y, ring[i - 1].x, ring[i - 1].y) === 0), `seed ${seed}: equal neighbours`).toBe(false);
      const rows = applied([{ type: 'map', id: 'm' }], zoneMade({ name: 'New' }, o));
      expect(sdkPoints(rows)!.points.map(([x, y]) => [x, y]), `seed ${seed}`).toEqual(xy(o));
      expect(applied(rows, inverse(zoneMade({ name: 'New' }, o)))).toEqual([{ type: 'map', id: 'm' }]);
    }
    expect(done).toBeGreaterThan(RUNS / 2);
  });
});

describe('an outline of 200,000 points, as a world may hold', () => {
  const n = 200_000;
  const frame = { w: 100_000, h: 100_000 };
  const zone: Row = { type: 'zone', id: 'zone', shape: 'polygon' };
  const markers: Row[] = Array.from({ length: n }, (_, i) => ({
    type: 'marker', id: `p${i}`, zone: 'zone', map: 'm', order: i,
    x: Math.round(50_000 + 40_000 * Math.cos((i / n) * 2 * Math.PI)), y: Math.round(50_000 + 40_000 * Math.sin((i / n) * 2 * Math.PI)),
  }));
  it('is read, moved, searched, named and written in good time', { timeout: 30_000 }, () => {
    const t = performance.now();
    const o = readOutline(zone, markers, 'm');
    expect(o.points).toHaveLength(n);
    const m = moveShape(o, { x: 99_999, y: 7 }, frame);
    expect(m.points[0]).toMatchObject({ x: 100_000, y: 50_007 });
    expect(nearestEdge('polygon', o.points, { x: 50_000, y: 95_000 })!.distance).toBeCloseTo(5_000, 0);
    const s = nameSpot('polygon', o.points)!;
    expect(s.room).toBeGreaterThan(39_000);
    expect(nameFits('polygon', o.points, s, 1000, 200)).toBe(true);
    const spent = performance.now() - t;
    expect(writes(difference(o, removePoint(o, `p${n - 1}`)))).toHaveLength(1);
    expect(applied(markers, difference(o, m))).toHaveLength(n);
    expect(spent).toBeLessThan(6_000);
  });
});
