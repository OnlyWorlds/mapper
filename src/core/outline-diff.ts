// What an edit writes: the difference between two states as rows to create, fields to change and rows
// to remove, and the same turned round, so an undo is another difference. Pure: the writer sends
// `writes` in its order and ties each patch and delete to the change_seq it last read, which no
// difference holds (an undo's rows have a newer one than the rows it was made from).
//
// A removed row comes back under its own id. onlyworlds.com takes a create of an id it deleted: the
// check is on the rows that live, never on the record of deletes. So an earlier act on the same Zone
// or Marker can still be undone after it, and a link back to it can be put again. What the server
// clears at a delete does not come back with the row: other elements' links to it, its files, its
// review marks.
import { isOwnField } from '@onlyworlds/sdk';
import { byOrder, readOutline, sameOutline, type Outline } from './outline';
import { whole } from './rows';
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
  /** The Zone's before its Markers'. */
  patch: readonly Patch[];
  /** Rows to remove, as they were: the Markers before their Zone. */
  remove: readonly Row[];
}

/** One request's worth, in the order to send. */
export type Write =
  | { op: 'create'; type: Kind; id: string; body: Fields }
  | { op: 'patch'; type: Kind; id: string; fields: Fields }
  | { op: 'delete'; type: Kind; id: string };

/** A row as it can be created again: its own fields and its type, and `hidden` when it was hidden (else it would come back shown). */
function kept(type: Kind, row: Row): Row {
  const out: Row = { type, id: row.id };
  for (const [k, v] of Object.entries(row)) if (isOwnField(type, k)) out[k] = v;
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

const becomes = (p: Patch) => ({ id: p.id, order: whole(p.to.order) });

/**
 * The patches in the order to send: the Zone's, then the Markers', so that a run stopped anywhere
 * leaves the points that stay in their right order. One going up is sent before those below it, one
 * going down after them; a Marker whose order stays as it is can go at any time.
 */
function arranged(patches: readonly Patch[]): Patch[] {
  const zone = patches.filter((p) => p.type === 'zone');
  const markers = patches.filter((p) => p.type === 'marker').sort((a, b) => (a.id < b.id ? -1 : 1));
  const placed = markers.filter((p) => !('order' in p.to));
  const numbered = markers.filter((p) => 'order' in p.to).sort((a, b) => byOrder(becomes(a), becomes(b)));
  const up = (p: Patch) => {
    const from = whole(p.from.order);
    const to = whole(p.to.order);
    return from !== null && (to === null || to > from);
  };
  return [...zone, ...numbered.filter(up).reverse(), ...numbered.filter((p) => !up(p)), ...placed];
}

/** Rows with the Zone first, the Markers after it in the outline's order. */
function zoneFirst(rows: readonly Row[]): Row[] {
  const key = (r: Row) => ({ id: r.id, order: whole(r.order) });
  return [...rows.filter((r) => r.type === 'zone'), ...rows.filter((r) => r.type !== 'zone').sort((a, b) => byOrder(key(a), key(b)))];
}

function make(create: readonly Row[], patch: readonly Patch[], remove: readonly Row[]): Difference {
  return { create: zoneFirst(create), patch: arranged(patch), remove: zoneFirst(remove).reverse() };
}

/** Nothing to write. */
export function isEmpty(d: Difference): boolean {
  return !d.create.length && !d.patch.length && !d.remove.length;
}

/** What turns one state of an outline into another: its Markers, and the Zone's `shape` when it changed. */
export function difference(before: Outline, after: Outline): Difference {
  if (before.zone !== after.zone || before.map !== after.map) throw new Error('a difference is between two states of one outline');
  const was = new Map(before.points.map((p) => [p.id, p]));
  const is = new Set(after.points.map((p) => p.id));
  const patch: Patch[] = [];
  if (before.word !== after.word) patch.push({ type: 'zone', id: after.zone, from: { shape: before.word ?? null }, to: { shape: after.word ?? null } });
  for (const p of after.points) {
    const old = was.get(p.id);
    if (!old) continue;
    const from: Fields = {};
    const to: Fields = {};
    for (const k of ['x', 'y', 'order'] as const) {
      if (old[k] === p[k]) continue;
      from[k] = old[k];
      to[k] = p[k];
    }
    if (Object.keys(to).length) patch.push({ type: 'marker', id: p.id, from, to });
  }
  const made = markerRows({ ...after, points: after.points.filter((p) => !was.has(p.id)) });
  const gone = markerRows({ ...before, points: before.points.filter((p) => !is.has(p.id)) });
  return make(made, patch, gone);
}

/** A new Zone with its outline: `fields` is what the person said of it (its name, its kind, its colour). */
export function zoneMade(fields: Fields, o: Outline): Difference {
  return make([{ name: '', ...fields, type: 'zone', id: o.zone, shape: o.shape }, ...markerRows(o)], [], []);
}

/** Fields of the Zone itself (its name, kind, colour, opacity), those that change. A field it had no value for goes back to null. */
export function zoneChanged(zone: Row, fields: Fields): Difference {
  const from: Fields = {};
  const to: Fields = {};
  for (const [k, v] of Object.entries(fields)) {
    if ((zone[k] ?? null) === (v ?? null)) continue;
    from[k] = zone[k] ?? null;
    to[k] = v ?? null;
  }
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

/** The difference that takes this one back. */
export function inverse(d: Difference): Difference {
  return make(d.remove, d.patch.map((p) => ({ type: p.type, id: p.id, from: p.to, to: p.from })), d.create);
}

/** The requests, in order: what is new, then what changes, then what goes. */
export function writes(d: Difference): Write[] {
  return [
    ...d.create.map(({ type, ...body }): Write => ({ op: 'create', type: type as Kind, id: body.id as string, body })),
    ...d.patch.map((p): Write => ({ op: 'patch', type: p.type, id: p.id, fields: p.to })),
    ...d.remove.map((r): Write => ({ op: 'delete', type: r.type as Kind, id: r.id })),
  ];
}

/** Rows as they are once a difference is written, to draw before the answer comes. */
export function applied(rows: readonly Row[], d: Difference): Row[] {
  const gone = new Set([...d.remove, ...d.create].map((r) => r.id));
  const to = new Map(d.patch.map((p) => [p.id, p.to]));
  return [...rows.filter((r) => !gone.has(r.id)).map((r) => (to.has(r.id) ? { ...r, ...to.get(r.id) } : r)), ...d.create];
}

/** A field's value as text, one that says nothing (missing, null, empty text, an empty list) as none. */
function said(v: unknown): string | null {
  return v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) ? null : JSON.stringify(v);
}

/**
 * Whether a difference still stands on these rows: what it changes is as it was then, what it removes
 * is there with its own fields as they were, and what it creates is not there. An undo that no longer
 * stands would write over another person's change.
 */
export function stands(rows: readonly Row[], d: Difference): boolean {
  // An `order` that is no whole number was read as none.
  const was = (row: Row, k: string) => said(k === 'order' ? whole(row[k]) : row[k]);
  const now = new Map(rows.map((r) => [r.id, r]));
  return d.create.every((r) => !now.has(r.id))
    && d.patch.every((p) => now.has(p.id) && Object.keys(p.from).every((k) => was(now.get(p.id)!, k) === said(p.from[k])))
    && d.remove.every((r) => {
      const row = now.get(r.id);
      if (!row) return false;
      const is = kept(r.type as Kind, row);
      return Object.keys({ ...is, ...r }).every((k) => said(is[k]) === said(r[k]));
    });
}

/** Whether a Zone's outline on a Map is still the one an edit began from, by the rows as they are now. */
export function unmoved(before: Outline, zone: Row | null, markers: readonly Row[]): boolean {
  return zone !== null && sameOutline(before, readOutline(zone, markers, before.map));
}
