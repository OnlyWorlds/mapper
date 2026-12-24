// What an edit writes: the difference between two states as rows to create, fields to change and rows
// to remove, and the same turned round, so an undo is another difference. Pure: the writer sends
// `writes` in its order and ties each patch and delete to the change_seq it last read, which no
// difference holds (an undo's rows have a newer one than the rows it was made from).
//
// A removed row comes back under its own id. onlyworlds.com takes a create of an id it deleted from the
// world's owner, a co-builder and whoever deleted it (anyone else is told `id_deleted`), and this page
// writes for owners and co-builders. So an earlier act on the same Zone
// or Marker can still be undone after it, and a link back to it can be put again. What the server
// clears at a delete does not come back with the row: other elements' links to it, its files, its
// review marks. (`known_of` is not one of them: the server works it out for each reader from the links on
// their Character, serves it on a row that reader sees only in part, and takes it from nobody.)
//
// The writes go one at a time, and any of them may be the last that lands. So they are ordered for an
// outline to read right after each: the points in their order, none lost, each new one in its place.
import { byOrder, freshOrders, ORDER_MAX, ORDER_STEP, readOutline, sameOutline, type Outline, type Vertex } from './outline';
import { goesBack, known, whole } from './rows';
import type { Row } from './types';

type Kind = 'zone' | 'marker';
type Fields = Record<string, unknown>;

/** The fields of one row that change: what each was, and what it becomes. */
export interface Patch {
  type: Kind;
  id: string;
  from: Fields;
  to: Fields;
}

export interface Difference {
  /** Rows to create, each with its `type`: the Zone before its Markers. */
  create: readonly Row[];
  /** In the order to send: those that number an outline afresh are together, the rest beside them. */
  patch: readonly Patch[];
  /** Rows to remove, as they are when their turn comes: the Markers before their Zone. */
  remove: readonly Row[];
  /** It takes another back: its writes are that one's, each turned round, from the last to the first. */
  back: boolean;
}

/** One request's worth, in the order to send. */
export type Write =
  | { op: 'create'; type: Kind; id: string; body: Fields }
  | { op: 'patch'; type: Kind; id: string; fields: Fields }
  | { op: 'delete'; type: Kind; id: string };

/**
 * A row as it can be created again: its type and all it held but what the server keeps to itself (a field
 * this page does not know goes too), and `hidden` when it was hidden (else it would come back shown).
 */
function kept(type: Kind, row: Row): Row {
  const out: Row = { type, id: row.id };
  for (const [k, v] of Object.entries(row)) if (goesBack(k)) out[k] = v;
  if (row.hidden === true) out.hidden = true;
  return out;
}

/** An outline's Markers as rows, in its order. */
function markerRows(o: Outline): Row[] {
  return o.points.map((p) => {
    const row: Row = p.row ? kept('marker', p.row) : { type: 'marker', id: p.id, name: '', zone: o.zone, map: o.map };
    row.x = p.x;
    row.y = p.y;
    if (!p.row || p.order !== whole(p.row.order)) row.order = p.order;
    return row;
  });
}

/** Whether a patch gives a Marker its number. */
const numbers = (p: Patch) => 'order' in p.to;

/**
 * The patches that number an outline, in the order to send. A Marker going up is sent before the ones
 * ahead of it in the outline (from the last to the first), so it lands past every one still to come and
 * short of those already sent. One with no number reads after all that have one, so those are sent from
 * the first to the last: each joins the end of the numbered ones, ahead of the rest. So is one going
 * down, which only numbers from 0 again bring.
 */
function walked(patches: readonly Patch[]): Patch[] {
  const by = [...patches].sort((a, b) => byOrder({ id: a.id, order: whole(a.to.order) }, { id: b.id, order: whole(b.to.order) }));
  const up = (p: Patch) => {
    const from = whole(p.from.order);
    return from !== null && (whole(p.to.order) ?? 0) > from;
  };
  return [...by.filter(up).reverse(), ...by.filter((p) => !up(p))];
}

/** Both states' points in one row: a new one stands right after the point it follows, a removed one where it was. */
function together(before: Outline, after: Outline): Vertex[] {
  const place = new Map(before.points.map((p, i) => [p.id, i]));
  // Removed ones ahead of the first that stays come first, so a new point there still has a neighbour on each side.
  const stays = new Set(after.points.map((p) => p.id));
  const first = before.points.findIndex((p) => stays.has(p.id));
  let next = first < 0 ? before.points.length : first;
  const out: Vertex[] = before.points.slice(0, next);
  for (const p of after.points) {
    const i = place.get(p.id);
    if (i === undefined) out.push(p);
    else {
      if (i < next) throw new Error('a difference keeps the points that stay in their order');
      while (next <= i) out.push(before.points[next++]);
    }
  }
  return [...out, ...before.points.slice(next)];
}

/** The first multiple of 100 past a number, 0 past none. */
const past = (n: number) => (n === -Infinity ? 0 : (Math.floor(n / ORDER_STEP) + 1) * ORDER_STEP);

/**
 * The numbers an edit gives. Only a new point asks for one: halfway between its neighbours (evenly, for
 * several in one gap), or a step on where the next has none or there is no next. Where that cannot be,
 * the stored points in its way are numbered with it, all above the highest number there is, in steps of
 * 100, and the rest stay as they are:
 *   no whole number left between its neighbours: the numbered points after it;
 *   the point before it has no number: the points with none, up to the last new one.
 * From 0, and from the first point, only when those would pass the largest number the server stores.
 */
function given(all: readonly Vertex[], stored: ReadonlySet<string>): Map<string, number> {
  const out = new Map<string, number>();
  let high = -Infinity;
  let last = -1;
  all.forEach((p, i) => {
    if (p.order !== null && p.order > high) high = p.order;
    if (p.order !== null || !stored.has(p.id)) last = i;
  });
  let from = -1;
  for (let i = 0, end = 0; i < all.length && from < 0; i = end + 1) {
    end = i;
    while (end < all.length && !stored.has(all[end].id)) end++;
    if (end === i) continue;
    const gap = end - i + 1;
    const next = end < all.length ? all[end].order : null;
    const before = i > 0 ? all[i - 1].order : next === null ? -ORDER_STEP : next - ORDER_STEP * gap;
    if (before === null) from = all.findIndex((p) => stored.has(p.id) && p.order === null);
    else {
      const width = next === null ? ORDER_STEP * gap : next - before;
      if (width < gap || before < -ORDER_MAX || before + width > ORDER_MAX) from = i;
      else for (let k = 1; k < gap; k++) out.set(all[i + k - 1].id, before + Math.floor((width * k) / gap));
    }
  }
  if (from < 0) return out;
  for (const n of out.values()) if (n > high) high = n;
  let n = past(high);
  if (n + ORDER_STEP * (last - from) > ORDER_MAX) n = from = 0;
  for (let i = from; i <= last; i++, n += ORDER_STEP) out.set(all[i].id, n);
  return out;
}

/** Rows with the Zone first, the Markers after it in the outline's order. */
function zoneFirst(rows: readonly Row[]): Row[] {
  const key = (r: Row) => ({ id: r.id, order: whole(r.order) });
  return [...rows.filter((r) => r.type === 'zone'), ...rows.filter((r) => r.type !== 'zone').sort((a, b) => byOrder(key(a), key(b)))];
}

function make(create: readonly Row[], patch: readonly Patch[], remove: readonly Row[]): Difference {
  return { create: zoneFirst(create), patch, remove: zoneFirst(remove).reverse(), back: false };
}

/** Nothing to write. */
export function isEmpty(d: Difference): boolean {
  return !d.create.length && !d.patch.length && !d.remove.length;
}

/**
 * What turns one state of an outline into another: its Markers, and the Zone's `shape` when it changed.
 * `before` holds the numbers as stored, in whatever state: the outline reads in one order all the same,
 * so a point moved is one patch and one removed is one delete. Only a new point may need others numbered
 * (`given`), one that is to be removed too, so it keeps its place until it goes.
 */
export function difference(before: Outline, after: Outline): Difference {
  if (before.zone !== after.zone || before.map !== after.map) throw new Error('a difference is between two states of one outline');
  const shape: Patch[] = before.word === after.word ? [] : [{ type: 'zone', id: after.zone, from: { shape: before.word ?? null }, to: { shape: after.word ?? null } }];
  const stored = new Map(before.points.map((p) => [p.id, p]));
  const is = new Map(after.points.map((p) => [p.id, p]));
  const all = together(before, after);
  if (all.every((p) => stored.has(p.id) && is.has(p.id) && is.get(p.id)!.x === p.x && is.get(p.id)!.y === p.y)) return make([], shape, []);
  const order = given(all, new Set(stored.keys()));
  const patch: Patch[] = [];
  for (const old of before.points) {
    const p = { ...(is.get(old.id) ?? old), order: order.get(old.id) ?? old.order };
    const from: Fields = {};
    const to: Fields = {};
    for (const k of ['x', 'y', 'order'] as const) {
      if (old[k] === p[k]) continue;
      from[k] = old[k];
      to[k] = p[k];
    }
    if (Object.keys(to).length) patch.push({ type: 'marker', id: p.id, from, to });
  }
  const rows = (points: readonly Vertex[]) => markerRows({ ...after, points: points.map((p) => ({ ...p, order: order.get(p.id) ?? p.order })) });
  return make(
    rows(after.points.filter((p) => !stored.has(p.id))),
    [...walked(patch.filter(numbers)), ...shape, ...patch.filter((p) => !numbers(p))],
    rows(before.points.filter((p) => !is.has(p.id))),
  );
}

/** A new Zone with its outline, numbered 0, 100, 200…: `fields` is what the person said of it (its name, its kind, its colour). */
export function zoneMade(fields: Fields, o: Outline): Difference {
  const orders = freshOrders(o.points.length);
  return make([{ name: '', ...fields, type: 'zone', id: o.zone, shape: o.shape }, ...markerRows({ ...o, points: o.points.map((p, i) => ({ ...p, order: orders[i] })) })], [], []);
}

/** A Zone's two dates: one thing, so a change to one is written with the other as it was. */
export const ZONE_DATES = ['start_date', 'end_date'] as const;

/**
 * Fields of the Zone itself (its name, kind, colour, opacity, dates), those that change. A field it had no value
 * for goes back to null. `whole`: fields that go together, all of them written when one changes, so that an undo
 * still stands only while none of them is anybody else's.
 */
export function zoneChanged(zone: Row, fields: Fields, whole: readonly string[] = []): Difference {
  const from: Fields = {};
  const to: Fields = {};
  for (const [k, v] of Object.entries(fields)) {
    if ((zone[k] ?? null) === (v ?? null)) continue;
    from[k] = zone[k] ?? null;
    to[k] = v ?? null;
  }
  if (Object.keys(to).length) for (const k of whole) if (!(k in to)) from[k] = to[k] = zone[k] ?? null;
  return make([], Object.keys(to).length ? [{ type: 'zone', id: zone.id, from, to }] : [], []);
}

/**
 * A Zone taken off a Map. `markers` is every Marker that names the Zone, on any Map (the caller reads
 * them all first: the Markers of the open Map alone would let the Zone go from under another). When
 * none stands on another Map the Zone goes with its Markers, those with no point or no Map too;
 * else only this Map's go, and `elsewhere` counts the ones that stay.
 */
export function zoneRemoved(zone: Row, markers: readonly Row[], mapId: string): { difference: Difference; elsewhere: number } {
  const own = [...new Map(markers.map((m) => [m.id, m])).values()].filter((m) => m.zone === zone.id);
  const onOther = own.filter((m) => typeof m.map === 'string' && m.map !== '' && m.map !== mapId);
  const gone = onOther.length ? own.filter((m) => m.map === mapId) : own;
  const rows = gone.map((m) => kept('marker', m));
  if (!onOther.length) rows.push(kept('zone', zone));
  return { difference: make([], [], rows), elsewhere: onOther.length };
}

/**
 * The difference that takes this one back, numbers and all, so the act before it can be taken back
 * after it. Since each state on the way there read right, each on the way back does.
 */
export function inverse(d: Difference): Difference {
  return {
    create: [...d.remove].reverse(),
    patch: d.patch.map((p) => ({ type: p.type, id: p.id, from: p.to, to: p.from })).reverse(),
    remove: [...d.create].reverse(),
    back: !d.back,
  };
}

/**
 * The requests, in order: the numbers when an outline is numbered afresh (a moved point's place with
 * its number), what is new, what else changes, what goes. An undo is the same from the end.
 */
export function writes(d: Difference): Write[] {
  const create = d.create.map(({ type, ...body }): Write => ({ op: 'create', type: type as Kind, id: body.id as string, body }));
  const patches = (of: readonly Patch[]) => of.map((p): Write => ({ op: 'patch', type: p.type, id: p.id, fields: p.to }));
  const remove = d.remove.map((r): Write => ({ op: 'delete', type: r.type as Kind, id: r.id }));
  const numbered = patches(d.patch.filter(numbers));
  const rest = patches(d.patch.filter((p) => !numbers(p)));
  return d.back ? [...create, ...rest, ...remove, ...numbered] : [...numbered, ...create, ...rest, ...remove];
}

/** Rows as they are once a difference is written, to draw before the answer comes. */
export function applied(rows: readonly Row[], d: Difference): Row[] {
  const made = new Set(d.create.map((r) => r.id));
  const gone = new Set(d.remove.map((r) => r.id));
  const to = new Map(d.patch.map((p) => [p.id, p.to]));
  return [...rows.filter((r) => !made.has(r.id)), ...d.create].filter((r) => !gone.has(r.id)).map((r) => (to.has(r.id) ? { ...r, ...to.get(r.id) } : r));
}

/** A field's value as text, one that says nothing (missing, null, empty text, an empty list) as none. */
function said(v: unknown): string | null {
  return v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) ? null : JSON.stringify(v);
}

/**
 * Whether a difference still stands on these rows: what it changes is as it was then, what it removes
 * is there with its own fields as they were, and what it creates is not there. An undo that no longer
 * stands would write over another person's change. A key this page does not know is compared only where
 * the difference holds it: on a row made here the server may serve one of its own.
 */
export function stands(rows: readonly Row[], d: Difference): boolean {
  // An `order` that is no whole number was read as none.
  const was = (row: Row, k: string) => said(k === 'order' ? whole(row[k]) : row[k]);
  const now = new Map(rows.map((r) => [r.id, r]));
  const made = new Set(d.create.map((r) => r.id));
  const numbered = new Set(d.patch.filter(numbers).map((p) => p.id));
  return d.create.every((r) => !now.has(r.id))
    // A row it both creates or removes and numbers is asked for once: its number is the patch's.
    && d.patch.every((p) => made.has(p.id) || (now.has(p.id) && Object.keys(p.from).every((k) => was(now.get(p.id)!, k) === said(p.from[k]))))
    && d.remove.every((r) => {
      const row = now.get(r.id);
      if (!row) return false;
      const is = kept(r.type as Kind, row);
      return Object.keys({ ...is, ...r }).every((k) => said(is[k]) === said(r[k]) || (!(k in r) && k !== 'type' && !known(r.type as Kind, k)) || (k === 'order' && numbered.has(r.id)));
    });
}

/** Whether a Zone's outline on a Map is still the one an edit began from, by the rows as they are now. */
export function unmoved(before: Outline, zone: Row | null, markers: readonly Row[]): boolean {
  return zone !== null && sameOutline(before, readOutline(zone, markers, before.map));
}
