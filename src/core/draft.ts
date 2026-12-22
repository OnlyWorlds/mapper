// A map made on this computer and not yet in a world: its picture's size, its Pins, sketches, Zones
// and Markers, and the world it was started in, if any. Every function here is pure: it answers a new
// draft, or the very draft it was handed when the act is not possible (so `after === before` says
// "nothing happened", and an earlier draft held is an undo). Every id is made here, at the moment the
// thing is made, and is the id its row has in the world later: a save sent twice names the same rows.
// Points are whole numbers counted from the picture's bottom left, kept inside its frame.
import { ELEMENT_TYPES } from '@onlyworlds/sdk';
import { clampDrop } from './board';
import { isId } from './rows';

/** The gap between two Markers' `order`, so a point put between them later finds a whole number free. */
export const ORDER_STEP = 100;
/** The fewest points an outline keeps. */
export const MIN_POINTS = { polygon: 3, line: 2 } as const;

export interface DraftWorld {
  id: string;
  name: string | null;
  /** A private world's names are never kept on the computer (see `keptForm`). */
  private: boolean;
}

/** An element of the world, placed. `name` is null when it is not known here (read it again by its id). */
export interface PlacedElement {
  id: string;
  type: string;
  name: string | null;
}

export interface DraftPin {
  id: string;
  element: PlacedElement;
  x: number;
  y: number;
}

/** A name at a point, of no element yet: saved, it is a new element of `type` and the Pin that places it. */
export interface DraftSketch {
  /** The id of the Pin it becomes. */
  id: string;
  /** The id of the element it becomes. */
  element: string;
  name: string;
  /** The element type it is saved as; null until one is chosen. */
  type: string | null;
  x: number;
  y: number;
}

export interface DraftZone {
  id: string;
  name: string;
  shape: 'polygon' | 'line';
  /** The person's own kind for it. */
  supertype: string | null;
  color: string | null;
  opacity: number | null;
}

export interface DraftMarker {
  id: string;
  zone: string;
  x: number;
  y: number;
  order: number;
}

/** What a save has already put on the wire, kept so that a save cut short can be pressed again. */
export interface DraftSave {
  /** The one world this map goes to, from the first press on. */
  world: string;
  /** Whether the picture was ever sent, and its address once it is known. */
  picture: { sent: boolean; url: string | null };
  /** Each row ever sent, by id: its type, and its body as it was first sent. */
  sent: Record<string, { type: string; body: Record<string, unknown> }>;
}

export interface Draft {
  v: 1;
  /** The Map's id. */
  id: string;
  name: string;
  /** The pixels of the picture kept, and so the Map's width and height: never changed after. */
  width: number;
  height: number;
  picture: { type: string; bytes: number };
  world: DraftWorld | null;
  /** The Location this is a map of, and the Map it was opened from, by id. */
  location: string | null;
  parent: string | null;
  pins: DraftPin[];
  sketches: DraftSketch[];
  zones: DraftZone[];
  markers: DraftMarker[];
  /** When it was made and last changed, in milliseconds. */
  made: number;
  changed: number;
  save: DraftSave | null;
}

export interface Made {
  draft: Draft;
  /** The new thing's id, or null when nothing was made. */
  id: string | null;
}

export interface DraftStart {
  name: string;
  /** The picture made ready (`readyPicture`): its size is the map's. */
  picture: { width: number; height: number; type: string; bytes: number };
  world?: DraftWorld | null;
  location?: string | null;
  parent?: string | null;
}

const TYPES: ReadonlySet<string> = new Set(ELEMENT_TYPES);
/** Types that make up a map itself: a sketch never becomes one. */
const MAP_TYPES: ReadonlySet<string> = new Set(['map', 'pin', 'marker', 'zone']);
const newId = () => crypto.randomUUID();

/** A sketch can be saved as this type. */
export function canBecome(type: string): boolean {
  return TYPES.has(type) && !MAP_TYPES.has(type);
}

export function newDraft(s: DraftStart, at = Date.now()): Draft {
  const world = s.world ?? null;
  return {
    v: 1,
    id: newId(),
    name: s.name.trim(),
    width: s.picture.width,
    height: s.picture.height,
    picture: { type: s.picture.type, bytes: s.picture.bytes },
    world,
    // A place and a parent are a world's own rows: without the world there are none.
    location: world ? s.location ?? null : null,
    parent: world ? s.parent ?? null : null,
    pins: [],
    sketches: [],
    zones: [],
    markers: [],
    made: at,
    changed: at,
    save: null,
  };
}

const frameOf = (d: Draft) => ({ w: d.width, h: d.height });

function change(d: Draft, part: Partial<Draft>, at: number): Draft {
  return { ...d, ...part, changed: at };
}

/** One row of a list changed by id; the same draft when there is none, or nothing in it differs. */
function edit<K extends 'pins' | 'sketches' | 'zones' | 'markers'>(d: Draft, list: K, id: string, part: Partial<Draft[K][number]>, at: number): Draft {
  const rows = d[list] as (Draft[K][number])[];
  const row = rows.find((r) => r.id === id);
  if (!row) return d;
  if (Object.entries(part).every(([k, v]) => (row as unknown as Record<string, unknown>)[k] === v)) return d;
  return change(d, { [list]: rows.map((r) => (r === row ? { ...r, ...part } : r)) } as Partial<Draft>, at);
}

function without<K extends 'pins' | 'sketches'>(d: Draft, list: K, id: string, at: number): Draft {
  const rows = d[list] as (Draft[K][number])[];
  return rows.some((r) => r.id === id) ? change(d, { [list]: rows.filter((r) => r.id !== id) } as Partial<Draft>, at) : d;
}

export function renameMap(d: Draft, name: string, at = Date.now()): Draft {
  const n = name.trim();
  return n === d.name ? d : change(d, { name: n }, at);
}

/**
 * The world this map belongs to: chosen at the save for a map started in none, or learned again (its
 * name, whether it is private). Never another world once it places a world's elements, names a place or
 * a parent in it, or has begun to be saved there.
 */
export function setWorld(d: Draft, world: DraftWorld, at = Date.now()): Draft {
  const held = d.save?.world ?? (d.pins.length || d.location || d.parent ? d.world?.id : null) ?? null;
  if (held && held !== world.id) return d;
  return change(d, { world: { ...world } }, at);
}

// ---- Pins: the world's own elements, so only in a map started in a world

export function addPin(d: Draft, element: PlacedElement, x: number, y: number, at = Date.now()): Made {
  if (!d.world || !TYPES.has(element.type) || !isId(element.id)) return { draft: d, id: null };
  const [px, py] = clampDrop(x, y, frameOf(d));
  const pin: DraftPin = { id: newId(), element: { id: element.id, type: element.type, name: element.name }, x: px, y: py };
  return { draft: change(d, { pins: [...d.pins, pin] }, at), id: pin.id };
}

export function movePin(d: Draft, id: string, x: number, y: number, at = Date.now()): Draft {
  const [px, py] = clampDrop(x, y, frameOf(d));
  return edit(d, 'pins', id, { x: px, y: py }, at);
}

export function removePin(d: Draft, id: string, at = Date.now()): Draft {
  return without(d, 'pins', id, at);
}

/** Placed elements whose names are not known here, by type: what to read again after a reload. */
export function unnamed(d: Draft): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const { element: e } of d.pins) {
    if (e.name !== null) continue;
    const l = out.get(e.type) ?? [];
    if (!l.includes(e.id)) l.push(e.id);
    out.set(e.type, l);
  }
  return out;
}

/** Names read again, by element id: for showing. It is no change to the map (`changed` stays). */
export function withNames(d: Draft, names: ReadonlyMap<string, string>): Draft {
  if (!d.pins.some((p) => names.has(p.element.id) && names.get(p.element.id) !== p.element.name)) return d;
  return { ...d, pins: d.pins.map((p) => (names.has(p.element.id) ? { ...p, element: { ...p.element, name: names.get(p.element.id)! } } : p)) };
}

// ---- sketches

/** A sketch at a point; an empty name makes nothing. */
export function addSketch(d: Draft, name: string, x: number, y: number, at = Date.now()): Made {
  const n = name.trim();
  if (!n) return { draft: d, id: null };
  const [sx, sy] = clampDrop(x, y, frameOf(d));
  const s: DraftSketch = { id: newId(), element: newId(), name: n, type: null, x: sx, y: sy };
  return { draft: change(d, { sketches: [...d.sketches, s] }, at), id: s.id };
}

export function moveSketch(d: Draft, id: string, x: number, y: number, at = Date.now()): Draft {
  const [sx, sy] = clampDrop(x, y, frameOf(d));
  return edit(d, 'sketches', id, { x: sx, y: sy }, at);
}

export function renameSketch(d: Draft, id: string, name: string, at = Date.now()): Draft {
  const n = name.trim();
  return n ? edit(d, 'sketches', id, { name: n }, at) : d;
}

/** Whether a sketch's element has been sent as a type already: that type then stays (an element has one for good). */
function typeHeld(d: Draft, s: DraftSketch): boolean {
  return !!d.save?.sent[s.element];
}

export function setSketchType(d: Draft, id: string, type: string, at = Date.now()): Draft {
  const s = d.sketches.find((k) => k.id === id);
  return s && canBecome(type) && !typeHeld(d, s) ? edit(d, 'sketches', id, { type }, at) : d;
}

/** Every sketch with no type yet takes this one, at once. */
export function typeSketches(d: Draft, type: string, at = Date.now()): Draft {
  if (!canBecome(type) || !d.sketches.some((s) => s.type === null)) return d;
  return change(d, { sketches: d.sketches.map((s) => (s.type === null ? { ...s, type } : s)) }, at);
}

export function removeSketch(d: Draft, id: string, at = Date.now()): Draft {
  return without(d, 'sketches', id, at);
}

// ---- Zones and their Markers

/** A Zone's Markers in the outline's order. */
export function outlineOf(d: Draft, zone: string): DraftMarker[] {
  return d.markers.filter((k) => k.zone === zone).sort((a, b) => a.order - b.order);
}

/** A region or a road, with its points in order: nothing is made of too few points. */
export function addZone(d: Draft, shape: 'polygon' | 'line', points: readonly (readonly [number, number])[], look: Partial<Omit<DraftZone, 'id' | 'shape'>> = {}, at = Date.now()): Made {
  if (points.length < MIN_POINTS[shape]) return { draft: d, id: null };
  const zone: DraftZone = { id: newId(), name: look.name?.trim() ?? '', shape, supertype: look.supertype ?? null, color: look.color ?? null, opacity: look.opacity ?? null };
  const markers = points.map(([x, y], i) => {
    const [mx, my] = clampDrop(x, y, frameOf(d));
    return { id: newId(), zone: zone.id, x: mx, y: my, order: i * ORDER_STEP };
  });
  return { draft: change(d, { zones: [...d.zones, zone], markers: [...d.markers, ...markers] }, at), id: zone.id };
}

export function changeZone(d: Draft, id: string, look: Partial<Omit<DraftZone, 'id' | 'shape'>>, at = Date.now()): Draft {
  const part: Partial<DraftZone> = {};
  if (look.name !== undefined) part.name = look.name.trim();
  if (look.supertype !== undefined) part.supertype = look.supertype;
  if (look.color !== undefined) part.color = look.color;
  if (look.opacity !== undefined) part.opacity = look.opacity;
  return edit(d, 'zones', id, part, at);
}

/**
 * A Zone's whole outline as an edit leaves it: a point with an id keeps it, one without is new. Refused
 * when too few points are left, or when two share an `order` (an outline's order would be a guess).
 */
export function setOutline(d: Draft, zone: string, points: readonly { id?: string; x: number; y: number; order: number }[], at = Date.now()): Draft {
  const z = d.zones.find((k) => k.id === zone);
  if (!z || points.length < MIN_POINTS[z.shape] || new Set(points.map((p) => p.order)).size !== points.length) return d;
  const own = new Set(d.markers.filter((k) => k.zone === zone).map((k) => k.id));
  const next = points.map((p) => {
    const [x, y] = clampDrop(p.x, p.y, frameOf(d));
    return { id: p.id && own.has(p.id) ? p.id : newId(), zone, x, y, order: p.order };
  });
  return change(d, { markers: [...d.markers.filter((k) => k.zone !== zone), ...next] }, at);
}

export function moveMarker(d: Draft, id: string, x: number, y: number, at = Date.now()): Draft {
  const [mx, my] = clampDrop(x, y, frameOf(d));
  return edit(d, 'markers', id, { x: mx, y: my }, at);
}

/** One point taken out; an outline at its fewest keeps it. */
export function removeMarker(d: Draft, id: string, at = Date.now()): Draft {
  const m = d.markers.find((k) => k.id === id);
  const z = m && d.zones.find((k) => k.id === m.zone);
  if (!z || outlineOf(d, z.id).length <= MIN_POINTS[z.shape]) return d;
  return change(d, { markers: d.markers.filter((k) => k !== m) }, at);
}

/** A Zone goes with its Markers. */
export function removeZone(d: Draft, id: string, at = Date.now()): Draft {
  if (!d.zones.some((z) => z.id === id)) return d;
  return change(d, { zones: d.zones.filter((z) => z.id !== id), markers: d.markers.filter((k) => k.zone !== id) }, at);
}

// ---- what is kept on the computer

/**
 * The draft as it is written to the computer: only the fields named here, so nothing a caller hung on
 * it (a key, a PIN, a token) is ever written; and of a private world, the ids alone: neither its name
 * nor the name of an element it holds. A name typed on this map (its own, a sketch's, a zone's) stays.
 */
export function keptForm(d: Draft): Draft {
  const secret = d.world?.private ?? false;
  const all = d.save?.sent ?? {};
  const sent: DraftSave['sent'] = {};
  for (const [id, s] of Object.entries(all)) {
    const body = { ...s.body };
    // The Pin of an element already in the world repeats that element's name; a sketch's Pin, one typed here.
    if (s.type === 'pin' && !(String(body.element_id) in all)) delete body.name;
    sent[id] = { type: s.type, body };
  }
  return {
    v: 1,
    id: d.id,
    name: d.name,
    width: d.width,
    height: d.height,
    picture: { type: d.picture.type, bytes: d.picture.bytes },
    world: d.world ? { id: d.world.id, name: secret ? null : d.world.name, private: d.world.private } : null,
    location: d.location,
    parent: d.parent,
    pins: d.pins.map((p) => ({ id: p.id, element: { id: p.element.id, type: p.element.type, name: secret ? null : p.element.name }, x: p.x, y: p.y })),
    sketches: d.sketches.map((s) => ({ id: s.id, element: s.element, name: s.name, type: s.type, x: s.x, y: s.y })),
    zones: d.zones.map((z) => ({ id: z.id, name: z.name, shape: z.shape, supertype: z.supertype, color: z.color, opacity: z.opacity })),
    markers: d.markers.map((k) => ({ id: k.id, zone: k.zone, x: k.x, y: k.y, order: k.order })),
    made: d.made,
    changed: d.changed,
    save: d.save ? { world: d.save.world, picture: { sent: d.save.picture.sent, url: d.save.picture.url }, sent } : null,
  };
}

/** One draft in the home's list: what it is, without its picture. */
export interface DraftSummary {
  id: string;
  name: string;
  world: DraftWorld | null;
  width: number;
  height: number;
  pins: number;
  zones: number;
  changed: number;
  /** A save was begun and has not finished. */
  halfSaved: boolean;
}

export function summaryOf(d: Draft): DraftSummary {
  return { id: d.id, name: d.name, world: d.world, width: d.width, height: d.height, pins: d.pins.length + d.sketches.length, zones: d.zones.length, changed: d.changed, halfSaved: d.save !== null };
}
