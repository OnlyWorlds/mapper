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
import { ELEMENT_LABELS } from '@onlyworlds/sdk';
import type { Draft, DraftSave } from './draft';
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

export type BatchReading =
  /** Every row was written. */
  | { is: 'written' }
  /** Nothing was written: these rows' ids are held already. Read them, and send the rest again. */
  | { is: 'held'; held: SaveItem[] }
  /** Nothing was written: this row was refused for what it says. */
  | { is: 'refused'; item: SaveItem | null; error: BatchSlot['error'] | null };

/**
 * A batch's answer. A refusal that is not a held id comes first: the batch can never land as it stands. Of
 * several, the first in the order sent is named (a row refused brings down the rows that link to it, and
 * those come after it).
 */
export function readBatch(items: readonly SaveItem[], answer: { errors: boolean; items: readonly BatchSlot[] }): BatchReading {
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
export function sentForm(it: SaveItem, d: Pick<Draft, 'sketches'>): DraftSave['sent'][string] {
  const body: Record<string, unknown> = { ...it.element };
  if (it.type === 'pin' && !d.sketches.some((s) => s.id === it.element.id)) delete body.name;
  return { type: it.type, body };
}

/**
 * What the person changed on a row since it was first sent, where the world's row does not have it yet:
 * the fields to patch. Nothing for a row left as it was, so a change someone else made to it stays.
 */
export function changedSince(sent: Record<string, unknown>, now: Record<string, unknown>, row: Row): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(sent), ...Object.keys(now)])) {
    if (k === 'id' || (k === 'name' && !('name' in sent))) continue;
    const was = sent[k] ?? null;
    const is = now[k] ?? null;
    if (was !== is && (row[k] ?? null) !== is) out[k] = is;
  }
  return out;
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
  for (const s of d.sketches) made.set(s.type ?? '', (made.get(s.type ?? '') ?? 0) + 1);
  return {
    pins: d.pins.length + d.sketches.length,
    regions: d.zones.filter((z) => z.shape === 'polygon').length,
    roads: d.zones.filter((z) => z.shape === 'line').length,
    made,
    rows: 1 + d.zones.length + d.pins.length + 2 * d.sketches.length + d.markers.length,
  };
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
