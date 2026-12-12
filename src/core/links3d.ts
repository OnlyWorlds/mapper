// The world laid out by its links in 3D, here and unsaved (`by-links-3d`, the SDK's
// `layoutByLinks3d`). Pure: the answer in, a made-up Map and its Pins out, shaped as a save would
// write them, so the mapper's own builder draws them; the words for each state; the count of what is
// new. The reads, the worker and the device's hold are the page's.
import { roundHalfEven } from '@onlyworlds/sdk';
import { COUNT_CEILING } from './unplaced';
import { linkId } from './rows';
import { plural } from './words';
import type { Row } from './types';

/** The method's word, written on the made-up Map as a save writes it. */
export const LAYOUT_METHOD = 'by-links-3d';

/**
 * The made-up Map's id and the start of its Pins' ids: not an id, so it can never be read or named
 * as one (it never reaches the address or a request).
 */
export const MADE_UP_MAP = 'by-links-3d';

/** Pins have their own read, with this ceiling: past it the layout runs with no plate. */
export const PIN_CEILING = 10_000;

/** What the worker answers for one press. */
export interface Links3dAnswer {
  /** The placed elements only: a node the method does not place is in `unplaced`, never here. */
  ids: string[];
  /** x, y, z of `ids[i]` at `3 * i`, as the method answered them (not rounded, not moved): read by id through `ids`. */
  points: Float64Array;
  /** How the method placed `ids[i]` ('map' for an element at its Pin on the plate). */
  how: string[];
  /** The method's `group` for `ids[i]`: the centre it stands with, or null (the floor reads it). */
  group: (string | null)[];
  /** The elements not placed (linked to no other and on no plate), by id: the mapper draws them on its floor. */
  unplaced: string[];
  /** The elements of this answer whose id is not in the hold handed in (R1.1). */
  fresh: number;
  /** The hold was used (handed in and not refused). */
  heldUsed: boolean;
  /** The method refused the hold (its code), and the press laid out from nothing. */
  refused: HoldRefusal | null;
  /** Milliseconds in the worker: the graph and the layout. */
  ms: number;
}

/** The method's four refusals of a hold (the codes are read in the worker only: refusal.ts). */
export type HoldRefusal = 'held-not-object' | 'held-not-point' | 'held-box' | 'held-unit';

/**
 * Which picture a press drew: kept only when the hold kept something (a hold that shares no id with
 * the answer is a fresh picture); old when the kept picture was made by an earlier version of the
 * method (dropped, never handed in); lost when the hold could not be read or the method refused it.
 */
export function pictureFrom(answer: Pick<Links3dAnswer, 'heldUsed' | 'fresh' | 'ids' | 'refused'>, hold: 'held' | 'none' | 'lost' | 'no-store' | 'old'): 'nothing' | 'kept' | 'lost' | 'old' {
  if (answer.heldUsed && answer.fresh < answer.ids.length) return 'kept';
  if (hold === 'old') return 'old';
  return hold === 'lost' || answer.refused ? 'lost' : 'nothing';
}

/**
 * The world's Maps and Pins as the method reads them for the plate: each with its type, a Pin's
 * `map` the id it names (served as an id or an expanded object). `pins` null: no Pin was read (past
 * their ceiling), no plate. The press reads no Markers, so none is handed: a Map with no written size
 * is measured from its Pins alone, where the method would measure it from its Markers too.
 */
export function spaceOf(maps: readonly Row[], pins: readonly Row[] | null): Row[] {
  return [...maps.map((m) => ({ ...m, type: 'map' })), ...(pins ?? []).map((p) => ({ ...p, type: 'pin', map: linkId(p.map) ?? p.map }))];
}

/** Each point rounded with the SDK's own rounding, in the answer's frame (what the hold keeps). */
export function roundPoints(points: ArrayLike<number>): Float64Array {
  const out = new Float64Array(points.length);
  for (let i = 0; i < points.length; i++) out[i] = roundHalfEven(points[i]) + 0; // + 0: never a -0
  return out;
}

/**
 * The count of what is new: the answer's ids not in the hold handed in. Never the method's `held`
 * false, which a pinned element always is.
 */
export function newCount(ids: readonly string[], held: { has(id: string): boolean } | null): number {
  if (!held) return ids.length;
  let n = 0;
  for (const id of ids) if (!held.has(id)) n++;
  return n;
}

/**
 * The answer as a save would write it: one Pin per node (its element id kept), at the rounded point
 * less the per-axis minimum, so the picture starts at 0, 0, 0; the Map's width, height and depth the
 * extent on each axis, at least 1 (a one- or two-element world is still a layout with a depth).
 * `typeOf` gives each element's type for its Pin.
 */
export function madeUp(ids: readonly string[], rounded: ArrayLike<number>, typeOf: (id: string) => string | null): { map: Row; pins: Row[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < ids.length; i++) {
    for (let k = 0; k < 3; k++) {
      const v = rounded[3 * i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  const extent = (k: number) => (ids.length ? Math.max(1, max[k] - min[k]) : 1);
  const map: Row = {
    id: MADE_UP_MAP,
    type: 'map',
    name: HEAD,
    width: extent(0),
    height: extent(1),
    depth: extent(2),
    x_layout: { method: LAYOUT_METHOD },
  };
  const pins: Row[] = ids.map((id, i) => ({
    id: `${MADE_UP_MAP}:${id}`,
    type: 'pin',
    map: MADE_UP_MAP,
    element_id: id,
    element_type: typeOf(id),
    x: rounded[3 * i] - min[0] + 0,
    y: rounded[3 * i + 1] - min[1] + 0,
    z: rounded[3 * i + 2] - min[2] + 0,
  }));
  return { map, pins };
}

// ---- the words

/** The page's head, and the made-up Map's name. */
export const HEAD = 'By links, in 3D (not saved)';
/** The bar's kind word on this view: "not saved" is said once, in the title. */
export const KIND_WORDS = 'a layout · 3D';
export const OFFER_BUTTON = 'Draw one now';
export const OFFER_WORDS = 'In 3D, from the elements you can see; the mapper writes nothing to the world.';
export const UNSAVED_LINE = 'To keep a layout, save one in Atlas.';
/** Under the List: a public world's picture is kept on this device. */
export const KEPT_DEVICE_LINE = 'This device keeps the picture, so the next press draws it the same while the method stays the same, and places only what is new.';
/** Under the List: an account's or a key's picture is kept in the page's memory only. */
export const KEPT_PAGE_LINE = 'This page keeps the picture while it is open, so the next press draws it the same while the method stays the same, and places only what is new.';
export const AGAIN_BUTTON = 'Lay out again from nothing';
export const LOST_LINE = 'No kept picture could be used, so this one was laid out from nothing.';
/** A picture kept by an earlier version of the method: dropped, said once. */
export const OLD_LINE = 'The layout method has changed since the picture you last saw here, so that picture was dropped and this one was laid out from nothing.';
export const NO_STORE_LINE = 'This browser keeps no storage for the mapper here, so the picture is not kept: the next press lays it out from nothing.';
export const NOT_KEPT_LINE = 'This picture could not be kept on this device, so the next press lays it out from nothing.';
export const NO_PLATE_LINE = `The world’s map was too large to use (more than ${PIN_CEILING.toLocaleString('en-US')} pins), so this picture has no plate: its pinned elements are laid out with the rest.`;
export const EMPTY_LINE = 'Nothing to lay out for you here.';
export const FAILED_LINE = 'This world could not be laid out.';
export const STOPPED_LINE = 'Stopped. Nothing was drawn.';
export const CANCEL_BUTTON = 'Cancel';
export const START_BUTTON = 'Lay out';

/**
 * How many stand on the floor: the elements the method does not place (linked to no other and on no
 * plate), drawn by the mapper beside the picture. Said in the slot the 2D layout maps' count takes;
 * nothing at 0.
 */
export function floorWords3d(n: number): string | null {
  if (n <= 0) return null;
  const one = n === 1;
  return `${n.toLocaleString('en-US')} ${one ? 'element links' : 'elements link'} to nothing here, so ${one ? 'it stands' : 'they stand'} beside the picture.`;
}

/** The line under the picture: which picture it drew. */
export function keptWords(fresh: number): string {
  return `Kept the picture you last saw here; ${fresh.toLocaleString('en-US')} placed new.`;
}

/** Above the ceiling: said where the press would be, and on the page itself for a shared link. */
export function ceilingWords3d(): string {
  return `This world holds more than ${COUNT_CEILING.toLocaleString('en-US')} elements you can see, too many for the mapper to lay out here.`;
}

/** From this many served elements the press says, before it is pressed, that drawing takes a while. */
export const LONG_AT = 8_000;

/**
 * Said under the press for a world of LONG_AT elements or more (the served total of the types the
 * press reads), only what was measured: Sikelia's 8,901 took 75 to 92 s from press to picture on one
 * run and 15 s on another, the only size measured near a minute.
 */
export function longWords3d(total: number | null): string | null {
  if (total === null || total < LONG_AT) return null;
  return `This world has ${total.toLocaleString('en-US')} elements you can see: drawing them can take a minute or more.`;
}

/** When this tab read the world: a press uses that reading, a reload reads again. */
export function readAtWords(at: Date): string {
  const hh = String(at.getHours()).padStart(2, '0');
  const mm = String(at.getMinutes()).padStart(2, '0');
  return `Read at ${hh}:${mm}; a reload reads again.`;
}

/** The running line while the world is read. */
export function readingWords(n: number, seconds: number): string {
  return `Reading what you can see of the world: ${plural(n, 'element')} so far, ${seconds} s.`;
}

/** The running line while the worker lays it out: the rows read (the graph may draw fewer), and time, with no promise of speed. */
export function layingWords(n: number, seconds: number): string {
  return `Laying out the ${plural(n, 'element')} read, ${seconds} s so far.`;
}
