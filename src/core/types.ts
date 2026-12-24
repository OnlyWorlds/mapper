// The shapes the scene list is made of. Every pixel the map draws comes from a Scene's items
// (the list) or from the view pass (labels placed, hover, selection, marks), never anywhere else.
import type { Span } from './dates';
import type { Tone } from './tones';

/** A served body, as the API serves it: an object with a string id. */
export type Row = { id: string; [k: string]: unknown };

/** The item kinds. A Marker is no kind: it is a vertex of its Zone's item. */
export type ItemKind = 'picture' | 'zone' | 'pin' | 'line' | 'label';

interface ItemBase {
  /** Made from served ids only: `pin:<id>`, `zone:<zone>@<map>`, `line:<a>~<b>`, `picture:<map>`, `label:<anchor>`. */
  id: string;
  kind: ItemKind;
  /** The element the item stands for, or null (a picture, a line, a Pin placing nothing). */
  element: string | null;
  /** The Map whose frame the geometry was written in (the ground's for a ground item). */
  source: string;
  /** Where the source frame sits in the opened Map's frame: [0, 0] for the Map's own items. */
  offset: [number, number];
  /** A drawing key: items of one style draw in one batch. */
  style: string;
}

export interface PictureItem extends ItemBase {
  kind: 'picture';
  url: string;
  /** In the opened Map's frame: x, y (bottom-left), width, height. */
  rect: [number, number, number, number];
}

export interface ZoneItem extends ItemBase {
  kind: 'zone';
  element: string;
  shape: 'polygon' | 'line';
  /** In the opened Map's frame, the outline's order as the format has it. */
  points: [number, number][];
  bbox: [number, number, number, number];
  /** A polygon's area in Map units (0 for a line). */
  area: number;
  /** What its supertype (then subtype) says it is, as a colour's tone (`tones.ts`); null keeps today's colour. */
  tone?: Tone | null;
  /** The Zone's own name, for the map; null when it has none or was not served. */
  name?: string | null;
  /** The colour and the opacity a person gave it (`zone-look.ts`), or null. */
  colour?: string | null;
  opacity?: number | null;
  /** Its supertype and subtype in the card's words ("Territory · Settled", or "River" where the supertype is only a shape word), or null. */
  said?: string | null;
  /** When it is there, by its own dates (`dates.ts`); absent when it has none. */
  span?: Span;
}

export interface PinItem extends ItemBase {
  kind: 'pin';
  pin: string;
  elementType: string | null;
  x: number;
  y: number;
  z: number;
  /** Its element is a Location that other Maps are maps of: their ids, in order. Absent when there is none. */
  opens?: string[];
  /** When its element is there, by that element's dates; absent when it has none, or was not served. */
  span?: Span;
}

export interface LineEdge {
  source: string;
  field: string;
  target: string;
}

export interface LineItem extends ItemBase {
  kind: 'line';
  element: null;
  /** The two elements, a < b in code point order. */
  a: string;
  b: string;
  /** The Pin items drawn at each end. */
  aPin: string;
  bPin: string;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** The two Pins' heights, for the 3D view (flat never reads them). */
  az: number;
  bz: number;
  edges: LineEdge[];
  /** On a board: the phrase of its first link, standing at end `a` or `b` (core/link.ts `linePhrase`). */
  phrase?: { text: string; at: 'a' | 'b' };
}

export interface LabelItem extends ItemBase {
  kind: 'label';
  /** The item the label stands beside, and answers the pointer as. */
  anchor: string;
  text: string;
  /** The element's degree in this Map's graph: higher shows first, ties by text. */
  rank: number;
  x: number;
  y: number;
}

export type Item = PictureItem | ZoneItem | PinItem | LineItem | LabelItem;

/** What a body read gives a name for: the element's name and type as served, or nothing seen. */
export interface ElementInfo {
  id: string;
  type: string | null;
  name: string | null;
  /** Served with `hidden: true`. */
  hidden: boolean;
  /** Served as a stub (`known_of: true`). */
  knownOf: boolean;
  /** Its body is held: read and served, with or without a name. */
  served: boolean;
}
