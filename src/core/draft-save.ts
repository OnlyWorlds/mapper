// What saving a draft map writes, and how its answers are read. Pure: the runner (work/save-draft.ts)
// sends what this file plans.
//
// The rows go up in one order: the Map, its Zones, the elements its sketches become, then the Pins, then
// the Markers. Each row names only rows before it (or elements the world already has), so wherever the
// list is cut into batches, a batch's links are answered by the batch itself or by one already written.
//
// A batch is `atomic` and `create_only`: all of it is written or none. A batch sent again is answered row
// by row: 409 `id_conflict` for a row whose id is held, and 201 for one that WOULD have been made, though
// nothing was. So a batch with any refusal wrote nothing, a held row of ours is a row already saved once a
// read finds it in this world, and what is left is sent again as a batch of its own (`readBatch`).
//
// Whose a value in the world is, is read from the record of what was sent (`SentRow`): one this draft sent
// at some time is its own and may be written over; any other is somebody else's and is never touched
// (`readRow`, `touched`).
import { ELEMENT_LABELS, FIELD_SCHEMA } from '@onlyworlds/sdk';
import type { Draft, DraftSave, SentRow } from './draft';
import type { Row } from './types';
import { plural } from './words';

/** The server's own cap on a batch's rows, and a body size under its 2.5 MB (2,621,440 bytes). */
export const BATCH_ROWS = 1000;
export const BATCH_BYTES = 2_500_000;

export interface SaveItem {
  type: string;
  element: { id: string } & Record<string, unknown>;
}

/** What is still to be settled before a draft can be saved: a world, or a type for each sketch. */
export function saveNeeds(d: Draft): { world: boolean; types: number } {
  return { world: d.world === null, types: d.sketches.filter((s) => s.type === null).length };
}

/** Every row of the map, in the order they are written. */
export function saveItems(d: Draft, imageUrl: string): SaveItem[] {
  const out: SaveItem[] = [];
  out.push({ type: 'map', element: { id: d.id, name: d.name, image_url: imageUrl, width: d.width, height: d.height, ...(d.location ? { location: d.location } : {}), ...(d.parent ? { parent_map: d.parent } : {}) } });
  for (const z of d.zones) {
    out.push({ type: 'zone', element: { id: z.id, name: z.name, shape: z.shape, ...(z.supertype ? { supertype: z.supertype } : {}), ...(z.color ? { atlas_color: z.color } : {}), ...(z.opacity !== null ? { atlas_opacity: z.opacity } : {}) } });
  }
  for (const s of d.sketches) if (s.type) out.push({ type: s.type, element: { id: s.element, name: s.name } });
  for (const p of d.pins) out.push({ type: 'pin', element: { id: p.id, name: p.element.name ?? '', map: d.id, element_type: p.element.type, element_id: p.element.id, x: p.x, y: p.y } });
  for (const s of d.sketches) if (s.type) out.push({ type: 'pin', element: { id: s.id, name: s.name, map: d.id, element_type: s.type, element_id: s.element, x: s.x, y: s.y } });
  for (const k of d.markers) out.push({ type: 'marker', element: { id: k.id, name: '', map: d.id, zone: k.zone, x: k.x, y: k.y, order: k.order } });
  return out;
}

const utf8 = new TextEncoder();

/** The list cut into batches in its own order: at most `rows` rows and `bytes` bytes of body each. */
export function batchesOf(items: readonly SaveItem[], rows = BATCH_ROWS, bytes = BATCH_BYTES): SaveItem[][] {
  /** The body around the rows: its keys, brackets and flags. */
  const around = 64;
  const out: SaveItem[][] = [];
  let now: SaveItem[] = [];
  let size = around;
  for (const it of items) {
    const n = utf8.encode(JSON.stringify(it)).length + 1;
    if (now.length && (now.length >= rows || size + n > bytes)) {
      out.push(now);
      now = [];
      size = around;
    }
    now.push(it);
    size += n;
  }
  if (now.length) out.push(now);
  return out;
}

export interface BatchSlot {
  status: number;
  id?: string | null;
  error?: { code?: string; message?: string; param?: string | null };
}

/** The rows a map is made of. Any other row a save makes is an element of the world, and stays in it. */
export function isMapRow(type: string): boolean {
  return type === 'map' || type === 'zone' || type === 'pin' || type === 'marker';
}

export type BatchReading =
  /** Every row was written. */
  | { is: 'written' }
  /** Nothing was written: these rows' ids are held already. Read them, and send the rest again. */
  | { is: 'held'; held: SaveItem[] }
  /** Nothing was written: this row was refused for what it says. */
  | { is: 'refused'; item: SaveItem | null; error: BatchSlot['error'] | null }
  /** No answer of the server's: what became of the batch is not known. */
  | { is: 'unread' };

/**
 * A batch's answer. A refusal that is not a held id comes first: the batch can never land as it stands. Of
 * several, the first in the order sent is named (a row refused brings down the rows that link to it, and
 * those come after it).
 */
export function readBatch(items: readonly SaveItem[], answer: { errors: boolean; items: readonly BatchSlot[] }): BatchReading {
  if (typeof answer?.errors !== 'boolean' || !Array.isArray(answer.items) || answer.items.length !== items.length) return { is: 'unread' };
  if (!answer.errors) return { is: 'written' };
  const held: SaveItem[] = [];
  for (let i = 0; i < items.length; i++) {
    const s = answer.items[i];
    if (!s?.error) continue;
    if (s.status === 409 && s.error.code === 'id_conflict') held.push(items[i]);
    else return { is: 'refused', item: items[i], error: s.error };
  }
  return held.length ? { is: 'held', held } : { is: 'refused', item: null, error: null };
}

// ---- a save pressed again after the draft was changed

/** A row as its first send is remembered: the Pin of an element already in the world without its name. */
export function sentForm(it: SaveItem, d: Pick<Draft, 'sketches'>): SentRow {
  const body: Record<string, unknown> = { ...it.element };
  if (it.type === 'pin' && !d.sketches.some((s) => s.id === it.element.id)) delete body.name;
  return { type: it.type, body };
}

/** The fields that say where a row lies: its links, its place, and the Map's picture and size. */
const PLACE = new Set(['map', 'zone', 'element_type', 'element_id', 'location', 'parent_map', 'x', 'y', 'order', 'image_url', 'width', 'height']);
const LINKS = new Set(['map', 'zone', 'element_type', 'element_id', 'location', 'parent_map']);

/** A value as it is compared: a field unset, empty or not there is null. */
function plain(v: unknown): unknown {
  return v === undefined || v === '' || (Array.isArray(v) && !v.length) ? null : v;
}

/** The world's value is one this draft sent. */
function isOurs(was: SentRow, k: string, v: unknown): boolean {
  return plain(was.body[k]) === v || !!was.also?.[k]?.some((o) => plain(o) === v);
}

/** The record of a row about to be sent, or written over: what it was, and beside it each value that goes now. */
export function sending(it: SaveItem, d: Pick<Draft, 'sketches'>, was?: SentRow): SentRow {
  const form = sentForm(it, d);
  if (!was) return form;
  const also: Record<string, unknown[]> = { ...was.also };
  for (const k of new Set([...Object.keys(was.body), ...Object.keys(form.body)])) {
    const v = plain(form.body[k]);
    if (!isOurs(was, k, v)) also[k] = [...(also[k] ?? []), v];
  }
  return Object.keys(also).length ? { ...was, also } : was;
}

/** The record after a write of these fields was answered. The row's own new seq moves what was told with it. */
export function written(was: SentRow, patch: Record<string, unknown>, seq: number | null): SentRow {
  const also = Object.fromEntries(Object.entries(was.also ?? {}).filter(([k]) => !(k in patch)));
  const { also: _, ...rest } = was;
  return { ...rest, body: { ...was.body, ...patch }, ...(Object.keys(also).length ? { also } : {}), ...(was.told && seq !== null ? { told: { ...was.told, seq } } : {}) };
}

export interface RowReading {
  /** What to write: the draft's own later change, or a link a delete has emptied. */
  patch: Record<string, unknown>;
  /** Fields the world has otherwise than drawn, by no write of this draft's: to be told. */
  changed: string[];
  /** Fields somebody else has changed that are left as they are: told before, or no part of what was drawn. */
  theirs: string[];
}

/**
 * A row of the draft held against the world's. A name, a kind or a colour somebody else changed is theirs
 * and no more is said, unless the person changed that same field too. `standing`: the rows links go to that
 * are there and have been all along, so that a link to one was emptied by somebody, and not by a delete.
 */
export function readRow(was: SentRow, now: Record<string, unknown>, row: Row, standing: ReadonlySet<string> = new Set()): RowReading {
  const out: RowReading = { patch: {}, changed: [], theirs: [] };
  for (const k of new Set([...Object.keys(was.body), ...Object.keys(was.also ?? {}), ...Object.keys(now)])) {
    if (k === 'id' || (k === 'name' && !('name' in was.body))) continue;
    const is = plain(now[k]);
    const v = plain(row[k]);
    if (v === is) continue;
    const told = !!was.told && was.told.seq === row.change_seq && k in was.told.ours;
    const cleared = v === null && LINKS.has(k) && !standing.has(String(now[k === 'element_type' ? 'element_id' : k]));
    if (cleared || isOurs(was, k, v) || (was.unknown && PLACE.has(k))) out.patch[k] = is;
    // The person knows of it: left as it was drawn, theirs stays; changed here since, the person's goes in.
    else if (told && plain(was.told!.ours[k]) === is) out.theirs.push(k);
    else if (told) out.patch[k] = is;
    else if (PLACE.has(k) || was.unknown || is !== plain(was.body[k])) out.changed.push(k);
    else out.theirs.push(k);
  }
  // The two halves of a Pin's element are written together or not at all.
  if ('element_id' in out.patch || 'element_type' in out.patch) for (const k of ['element_type', 'element_id']) out.patch[k] = plain(now[k]);
  return out;
}

/** What a row's empty links go to by the drawing, where the world has none: to be looked for before they are set again. */
export function emptied(now: Record<string, unknown>, row: Row): { id: string; type: string }[] {
  const to: Record<string, unknown> = { map: 'map', parent_map: 'map', zone: 'zone', location: 'location', element_id: now.element_type };
  return Object.entries(to).flatMap(([k, type]) => (typeof now[k] === 'string' && now[k] && typeof type === 'string' && plain(row[k]) === null ? [{ id: now[k] as string, type }] : []));
}

/** Keys of a served row that are the server's own, not a tool's. */
const SERVED = /^x_(served|review)_/;

/** Who writes: the key's membership in the world (null for its owner; undefined where it is not said). */
export interface Hand {
  by: string | null | undefined;
}
/** This tool's name on what it writes. */
const TOOL = 'mapper';

/**
 * Whether anyone but this draft has written on a row since: the last write was another member's or another
 * tool's (where the world says so: a delete's clean-up of links leaves that as it was), or there is a value
 * this draft never sent, or a field filled that it left empty. A link emptied is a delete's doing, and
 * nobody's writing. A placed element's Pin renamed is seen by its writer only: that name is not remembered.
 */
export function touched(was: SentRow, row: Row, hand?: Hand): boolean {
  if (hand?.by !== undefined && row.changed_by !== undefined && row.changed_by !== hand.by) return true;
  if (row.changed_client !== undefined && row.changed_client !== TOOL) return true;
  const own = Object.keys(row).filter((k) => /^(x|atlas|shadow)_/.test(k) && !SERVED.test(k));
  for (const k of new Set([...Object.keys(FIELD_SCHEMA[was.type as keyof typeof FIELD_SCHEMA] ?? {}), ...own, ...Object.keys(was.body)])) {
    if (k === 'id' || (k === 'name' && !('name' in was.body))) continue;
    const v = plain(row[k]);
    if (v === null && (LINKS.has(k) || plain(was.body[k]) === null)) continue;
    if (!isOurs(was, k, v)) return true;
  }
  return false;
}

/** The order rows are taken out in: nothing goes before what links to it. */
const OUT_ORDER = ['marker', 'pin', 'zone'];

/** Rows sent and since taken off the draft, in the order they are deleted. */
export function takenOff(sent: DraftSave['sent'], items: readonly SaveItem[]): { id: string; type: string }[] {
  const now = new Set(items.map((i) => i.element.id));
  return outOrder(Object.entries(sent).filter(([id]) => !now.has(id)).map(([id, s]) => ({ id, type: s.type })));
}

export function outOrder(rows: readonly { id: string; type: string }[]): { id: string; type: string }[] {
  const at = (t: string) => (t === 'map' ? OUT_ORDER.length + 1 : OUT_ORDER.includes(t) ? OUT_ORDER.indexOf(t) : OUT_ORDER.length);
  return [...rows].sort((a, b) => at(a.type) - at(b.type));
}

// ---- the picture's name on the media host

const EXT: Record<string, string> = { 'image/webp': 'webp', 'image/jpeg': 'jpg' };

/** The object's name: the Map's own id, so a picture sent twice is one picture. */
export function pictureKey(world: string, map: string, type: string): string {
  return `u/${world}/${map}.${EXT[type] ?? 'webp'}`;
}

// ---- the words

export interface SaveCounts {
  pins: number;
  regions: number;
  roads: number;
  /** New elements, by type; '' for sketches with no type chosen yet. */
  made: Map<string, number>;
  /** Every row written. */
  rows: number;
}

export function saveCounts(d: Draft): SaveCounts {
  const made = new Map<string, number>();
  // One an earlier save left in this world is placed there, not made.
  const fresh = d.sketches.filter((s) => !d.left?.[s.element] || d.left[s.element].world !== d.world?.id);
  for (const s of fresh) made.set(s.type ?? '', (made.get(s.type ?? '') ?? 0) + 1);
  return {
    pins: d.pins.length + d.sketches.length,
    regions: d.zones.filter((z) => z.shape === 'polygon').length,
    roads: d.zones.filter((z) => z.shape === 'line').length,
    made,
    rows: 1 + d.zones.length + d.pins.length + d.sketches.length + fresh.length + d.markers.length,
  };
}

/** The words for new elements that stay in a world when the map, or their sketch, goes. Null: there are none. */
export function staysWords(names: readonly string[], world: string | null): string | null {
  if (!names.length) return null;
  const said = names.slice(0, 3).map((n) => (n ? `“${n}”` : 'an element with no name'));
  const more = names.length - said.length;
  const list = more ? `${said.join(', ')} and ${more.toLocaleString('en-US')} more` : said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}` : said[0];
  return `${list[0].toUpperCase()}${list.slice(1)} ${names.length === 1 ? 'stays' : 'stay'} in ${world ?? 'the world'}.`;
}

/** What a save will write, said before it: "a map, 12 pins, 3 regions, 2 roads". What there is none of is left out. */
export function saveWords(d: Draft): string {
  const c = saveCounts(d);
  const parts = ['a map'];
  if (c.pins) parts.push(plural(c.pins, 'pin'));
  if (c.regions) parts.push(plural(c.regions, 'region'));
  if (c.roads) parts.push(plural(c.roads, 'road'));
  for (const [t, n] of c.made) parts.push(`${n.toLocaleString('en-US')} new ${typeName(t, n)}`);
  return parts.join(', ');
}

function typeName(type: string, n: number): string {
  if (!type) return n === 1 ? 'element' : 'elements';
  return (n === 1 ? type : (ELEMENT_LABELS as Record<string, string>)[type] ?? type).toLowerCase();
}

/** Said beside it, whatever the world: the picture's address opens for anyone. */
export const PICTURE_OPEN_LINE = 'Anyone who has the picture’s address can open it, even when the world is private.';
