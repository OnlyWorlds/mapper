// The kinds of Map, as the list words them and the page draws them:
//   a picture        a plain Map with a picture: flat, its picture, Zones and Pins
//   a plan           a plain Map without one: flat on a blank frame of its width and height
//   a layout         a layout map without a depth: flat
//   a layout · 3D    a layout map with a depth: 3D, with a Flat button
// A plain Map with a depth is drawn flat, with one line naming its depth. Whether a Map is a layout
// map, and its ground, are `layoutOf`'s answer, never read here.
import { layoutOf } from '@onlyworlds/sdk';
import { httpsUrl, linkId, str, whole } from './rows';
import type { Row } from './types';

export type MapKind = 'picture' | 'plan' | 'layout' | 'layout3d';

export interface MapReading {
  id: string;
  name: string;
  kind: MapKind;
  /** The list's words for the kind. */
  words: string;
  /** The picture's address when it is `https:`, else null. */
  picture: string | null;
  /** True when the Map names a picture that is not on an `https:` address (never drawn). */
  pictureRefused: boolean;
  width: number | null;
  height: number | null;
  /** A whole, positive depth, else null. */
  depth: number | null;
  /** `layoutOf`'s method, or null for a plain Map. */
  layout: string | null;
  /** `layoutOf`'s ground: another served Map's id, or null. */
  ground: string | null;
  /** Where the ground sits: [margin, margin] when the method's own settings give a whole `margin`, else [0, 0]. */
  groundOffset: [number, number];
  /** True when the offset was read from `settings.margin`. */
  marginRead: boolean;
  /** The ground's height in 3D: the method's own `settings.ground_z` when whole, else 0. */
  groundZ: number;
  /** True when the height was read from `settings.ground_z`. */
  groundZRead: boolean;
  /** The Map it stands in (`parent_map`), as served: an id, or null. Whether that Map is served is the order's to read. */
  parent: string | null;
  /** Its place among the maps beside it (`hierarchy`), a whole number, else null. */
  hierarchy: number | null;
}

export const KIND_WORDS: Record<MapKind, string> = {
  picture: 'a picture',
  plan: 'a plan',
  layout: 'a layout',
  layout3d: 'a layout · 3D',
};

/** A 3D layout's subtitle as it is drawn now: its words in 3D, "· flat" in place of "· 3D" when drawn flat. */
export function kindWordsNow(words: string, threeD: boolean): string {
  return threeD ? words : words.replace(/ · 3D$/, ' · flat');
}

/** The one kind every row of a part is, else null (no rows, or rows of more than one kind). */
export function oneKind(rs: readonly Pick<MapReading, 'kind'>[]): MapKind | null {
  if (!rs.length) return null;
  const k = rs[0].kind;
  return rs.every((r) => r.kind === k) ? k : null;
}

/**
 * A part of a world's page says what its rows are in one line, with no hedge; when the line names
 * the rows' one kind, the rows drop it (`kindSaid`). A Maps part of more than one kind is drawn or
 * pictured; every layout is laid out from the links, in 3D when every one is.
 */
export function partLine(part: 'maps' | 'layouts', rs: readonly Pick<MapReading, 'kind'>[]): { line: string; kindSaid: boolean } {
  const k = oneKind(rs);
  if (part === 'maps') {
    if (k === 'picture') return { line: 'Each map is drawn on a picture.', kindSaid: true };
    if (k === 'plan') return { line: 'Each map is a plan, with no picture under it.', kindSaid: true };
    return { line: 'Maps drawn on a picture, and plans with none.', kindSaid: false };
  }
  if (!rs.length) return { line: 'Worked out from the world’s links.', kindSaid: false };
  if (k === 'layout3d') return { line: 'Each is laid out in 3D from the world’s links.', kindSaid: true };
  return { line: 'Each is laid out from the world’s links.', kindSaid: k === 'layout' };
}

export function readMap(map: Row, maps: readonly Row[], pins: readonly Row[] = []): MapReading {
  const lo = layoutOf(map, maps, pins);
  const raw = map.image_url;
  const picture = httpsUrl(raw);
  const pictureRefused = !picture && typeof raw === 'string' && raw.trim() !== '';
  const d = whole(map.depth);
  const depth = d !== null && d > 0 ? d : null;
  const kind: MapKind = lo.layout !== null ? (depth !== null ? 'layout3d' : 'layout') : picture ? 'picture' : 'plan';
  let margin: number | null = null;
  let groundZ: number | null = null;
  if (lo.layout !== null) {
    const xl = map.x_layout as { settings?: { margin?: unknown; ground_z?: unknown } } | undefined;
    margin = whole(xl?.settings?.margin);
    groundZ = whole(xl?.settings?.ground_z);
  }
  return {
    id: map.id,
    name: str(map, 'name') ?? 'A map with no name',
    kind,
    words: KIND_WORDS[kind],
    picture,
    pictureRefused,
    width: whole(map.width),
    height: whole(map.height),
    depth,
    layout: lo.layout,
    ground: lo.ground,
    groundOffset: margin !== null ? [margin, margin] : [0, 0],
    marginRead: margin !== null,
    groundZ: groundZ ?? 0,
    groundZRead: groundZ !== null,
    parent: linkId(map.parent_map),
    hierarchy: whole(map.hierarchy),
  };
}

/** A writer's board opens on a picture or a plan; a layout is worked out from the links, never placed by hand. */
export function takesPins(kind: MapKind): boolean {
  return kind === 'picture' || kind === 'plan';
}

/**
 * The lines between linked elements as a map opens: off, one press away, except on a plan opened as a
 * board, where they are the drawing.
 */
export function linesOnOpen(kind: MapKind, board: boolean): boolean {
  return board && kind === 'plan';
}

type Sized = Pick<MapReading, 'kind' | 'pictureRefused' | 'width' | 'height'>;

/**
 * Why no place on a Map that names a picture can be known, or null when it can: a place is counted in the
 * Map's written size, or, with neither side written, in the picture's own once it has loaded. One side
 * alone (or one not above 0) is read differently by each tool, and a picture that is never drawn gives
 * no size. `from`: where the drawn frame came from. A Map that names no picture has a frame of its own.
 */
export function placesUnknown(r: Sized, from: 'written' | 'picture' | 'points' | 'none' | 'plan'): 'waits' | 'refused' | 'half' | null {
  if (r.kind !== 'picture' && !r.pictureRefused) return null;
  const { width: w, height: h } = r;
  if (w !== null && w > 0 && h !== null && h > 0) return null;
  if (w !== null || h !== null) return 'half';
  if (r.pictureRefused) return 'refused';
  return from === 'picture' ? null : 'waits';
}

/**
 * The order an element's Maps are offered in, and the first one opened: a plain Map with a picture,
 * then a plain Map, then a layout map; within each, the most Pins (when counted), then the name.
 */
export function elementMapOrder(maps: readonly MapReading[], pinCount: (id: string) => number | null): MapReading[] {
  const rank = (k: MapKind) => (k === 'picture' ? 0 : k === 'plan' ? 1 : 2);
  return [...maps].sort((a, b) => {
    const r = rank(a.kind) - rank(b.kind);
    if (r) return r;
    const pa = pinCount(a.id) ?? -1;
    const pb = pinCount(b.id) ?? -1;
    if (pa !== pb) return pb - pa;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || (a.id < b.id ? -1 : 1);
  });
}
