// The builder: the opened Map's slice and the reader in, the scene list out. Pure: it reads only its
// input, draws nothing and is never edited in place. It runs again when a read lands, never when
// the camera moves. Map space, layouts and links are the SDK's readers' (`mapSpace`, `worldGraph`,
// `degreeOf`), never read here.
import { degreeOf, groupOf, mapSpace, worldGraph, type ElementType, type OwLensReader, type OwMapSpace, type OwWorldGraph } from '@onlyworlds/sdk';
import { BOARD_SIZE } from './board';
import { elementSpan, isDated, spanShownAt } from './dates';
import { Grid } from './hit';
import { linePhrase, type End } from './link';
import type { MapReading } from './kinds';
import { cp, byName, str } from './rows';
import type { Slice } from './slice';
import { kindWords, toneOf, type Tone } from './tones';
import { placedOn } from './unplaced';
import { zoneColour, zoneOpacity } from './zone-look';
import { mapsOfPlaces } from './ways';
import type { Item, LabelItem, LineEdge, LineItem, PictureItem, PinItem, Row, ZoneItem } from './types';

/** Who reads: the public (keyless), the owner, or any other key, read over its served set. */
export type ReaderRung = 'public' | 'owner' | 'guest';

/**
 * The lens reader for a rung, over the bodies as served. A guest's `whole` is the served ids
 * without `known_of: true`, its `known_of` the ids with it.
 */
export function readerFor(rung: ReaderRung, bodies: readonly Row[]): OwLensReader {
  if (rung === 'public') return { rung: 'public' };
  if (rung === 'owner') return { rung: 'owner' };
  const whole: string[] = [];
  const known: string[] = [];
  for (const b of bodies) (b.known_of === true ? known : whole).push(b.id);
  return { rung: 'guest', whole, known_of: known };
}

export interface BuildInput {
  slice: Slice;
  reading: MapReading;
  ground: MapReading | null;
  rung: ReaderRung;
  /** Every read of the Map has landed: the `out` line and the labels wait for this. */
  complete: boolean;
  /** The picture's natural size, for a Map with no written size. */
  pictureSize: { w: number; h: number } | null;
  /** A row's version in the store (moves when its body changes): what the kept graph is checked against. */
  versionOf: (id: string) => number;
  /**
   * A board's writer, who keeps the world (the owner, or a co-builder): the graph brings back hidden and
   * proposed ends, so a link to one stays drawn once it lands, and each line carries its phrase.
   */
  keeper?: 'owner' | 'co-builder' | null;
}

export interface Frame {
  w: number;
  h: number;
  /** Where the size came from (`plan`: a plan's own frame, at least BOARD_SIZE on an axis with no written size). */
  from: 'written' | 'picture' | 'points' | 'none' | 'plan';
}

export interface Scene {
  mapId: string;
  frame: Frame;
  items: Item[];
  byId: Map<string, Item>;
  /** Each element's Pin and Zone items on this Map. */
  byElement: Map<string, string[]>;
  grid: Grid;
  /** `mapSpace`'s `out` for this Map, said only when its reads are complete; null until then. */
  out: OwMapSpace['out'] | null;
  complete: boolean;
  /** `placed`: the elements with a Pin here, each once. `zones` counts the regions and the lines, `regions` the first alone. */
  counts: { pins: number; placed: number; zones: number; regions: number; elements: number; lines: number; labels: number };
  /** The Map's own z_max as `mapSpace` read it, for a z past the depth. */
  zMax: number | null;
  /** Milliseconds the derive took. */
  ms: number;
  /** The ids this Map's Pins stand for, from `mapSpace`'s pins (the default layouts page's `placed`). */
  placed: string[];
}

/**
 * What a kept graph is checked against: the bodies' ids in order, each with the store's own version
 * of it (which moves on any change to its body), folded into two 32-bit hashes. A removed row, a
 * row added, or a stub that became whole each change it; a sum of versions could collide.
 */
export function graphSig(rung: ReaderRung, bodies: readonly Row[], versionOf: (id: string) => number): string {
  const ids = bodies.map((b) => b.id).sort();
  let a = 0x811c9dc5;
  let b = 0x01000193;
  const mix = (s: string) => {
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193);
      b = Math.imul(b ^ c, 0x5bd1e995) ^ (b >>> 15);
    }
  };
  for (const id of ids) mix(`${id}:${versionOf(id)};`);
  return `${rung}|${ids.length}|${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

/** A graph kept per Map until one of its rows changes. */
export class GraphCache {
  private kept = new Map<string, { sig: string; graph: OwWorldGraph; degree: Record<string, number> }>();
  hits = 0;
  misses = 0;

  get(mapId: string, bodies: readonly Row[], rung: ReaderRung, versionOf: (id: string) => number, keeper: 'owner' | 'co-builder' | null = null) {
    const sig = `${keeper ?? ''}|${graphSig(rung, bodies, versionOf)}`;
    const k = this.kept.get(mapId);
    if (k && k.sig === sig) {
      this.hits++;
      return k;
    }
    this.misses++;
    const graph = keeper
      ? worldGraph({ elements: bodies }, { rung: keeper }, { hidden: true, proposed: true })
      : worldGraph({ elements: bodies }, readerFor(rung, bodies));
    const degree = degreeOf(graph);
    const v = { sig, graph, degree };
    this.kept.set(mapId, v);
    return v;
  }
}

function pinStyle(type: string | null): string {
  if (!type) return 'pin:none';
  try {
    return 'pin:' + groupOf(type as ElementType);
  } catch {
    return 'pin:none';
  }
}

/** A Pin's item, from `mapSpace`'s reading of that one row. */
export function pinItem(p: OwMapSpace['pins'][number], type: string | null): PinItem {
  return {
    id: `pin:${p.pin}`,
    kind: 'pin',
    element: p.element_id,
    elementType: type,
    pin: p.pin,
    source: p.map,
    offset: [0, 0],
    style: pinStyle(type),
    x: p.x,
    y: p.y,
    z: p.z,
  };
}

/** A Zone's outline on one Map, placed at that Map's offset in the opened frame. */
/**
 * What a Zone is, by its own words: its supertype and subtype, read for its tone and for its card. A
 * Zone that says neither keeps today's colour and says nothing.
 */
export function zoneWords(zone: Row | undefined): { tone: Tone | null; said: string | null } {
  return { tone: toneOf(zone?.supertype, zone?.subtype), said: kindWords(zone?.supertype, zone?.subtype) };
}

export function zoneItem(o: OwMapSpace['zones'][number], offset: [number, number], words: { tone: Tone | null; said: string | null } = { tone: null, said: null }): ZoneItem {
  const [ox, oy] = offset;
  const points = o.points.map(([x, y]) => [x + ox, y + oy] as [number, number]);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of points) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  let area = 0;
  if (o.shape === 'polygon') {
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) area += (points[j][0] + points[i][0]) * (points[j][1] - points[i][1]);
    area = Math.abs(area / 2);
  }
  return {
    id: `zone:${o.zone}@${o.map}`,
    kind: 'zone',
    element: o.zone,
    shape: o.shape,
    source: o.map,
    offset,
    style: `zone:${o.shape}`,
    points,
    bbox: [x0, y0, x1, y1],
    area,
    tone: words.tone,
    said: words.said,
  };
}

/** One line per unordered pair of elements, its edges kept for the card. */
export function lineItems(edges: readonly { source: string; field: string; target: string }[], pinOf: Map<string, PinItem>): LineItem[] {
  const pairs = new Map<string, LineEdge[]>();
  for (const e of edges) {
    if (e.source === e.target || !pinOf.has(e.source) || !pinOf.has(e.target)) continue;
    const [a, b] = cp(e.source, e.target) < 0 ? [e.source, e.target] : [e.target, e.source];
    const k = `${a}~${b}`;
    const list = pairs.get(k);
    const edge = { source: e.source, field: e.field, target: e.target };
    if (list) {
      if (!list.some((x) => x.source === edge.source && x.field === edge.field && x.target === edge.target)) list.push(edge);
    } else pairs.set(k, [edge]);
  }
  const out: LineItem[] = [];
  for (const [k, list] of [...pairs].sort((x, y) => cp(x[0], y[0]))) {
    const [a, b] = k.split('~');
    const pa = pinOf.get(a)!;
    const pb = pinOf.get(b)!;
    out.push({
      id: `line:${k}`,
      kind: 'line',
      element: null,
      a,
      b,
      aPin: pa.id,
      bPin: pb.id,
      source: pa.source,
      offset: [0, 0],
      style: 'line',
      ax: pa.x,
      ay: pa.y,
      bx: pb.x,
      by: pb.y,
      az: pa.z,
      bz: pb.z,
      edges: list,
    });
  }
  return out;
}

export function build(input: BuildInput, cache: GraphCache): Scene {
  const t0 = performance.now();
  const { slice, reading, ground } = input;
  const ms = mapSpace([...slice.maps, ...slice.pins, ...slice.markers, ...slice.zones]);
  const own = ms.maps.find((m) => m.id === slice.mapId) ?? null;

  // A written size is the frame only when both numbers are above 0. The map-space reading answers a written size as
  // written, 0 and below included, so such a Map is drawn as one with no size: its picture's size, else its points'
  // extent (measured here, since the reading answers the written number and measures only a missing one).
  let frame: Frame;
  const above0 = (n: number | null): n is number => n !== null && n > 0;
  // Always measured here, both slots: the reading keeps a written slot as written beside a measured missing one.
  const points = (): { w: number; h: number } | null => {
    let w = -Infinity, h = -Infinity;
    for (const p of ms.pins) if (p.map === slice.mapId) { w = Math.max(w, p.x); h = Math.max(h, p.y); }
    for (const o of ms.zones) if (o.map === slice.mapId) for (const [x, y] of o.points) { w = Math.max(w, x); h = Math.max(h, y); }
    return Number.isFinite(w) && Number.isFinite(h) ? { w, h } : null;
  };
  const measured = above0(reading.width) && above0(reading.height) ? null : points();
  if (above0(reading.width) && above0(reading.height)) frame = { w: reading.width, h: reading.height, from: 'written' };
  else if (input.pictureSize) frame = { w: input.pictureSize.w, h: input.pictureSize.h, from: 'picture' };
  // A plan (no picture, no layout) with no written size above 0 on an axis is framed, on that axis,
  // by the larger of the board's size and its points' extent: the same frame for every reader, so a
  // pasted key never reframes a Map, and a Pin placed near an edge never reshapes it.
  else if (reading.kind === 'plan') frame = {
    w: above0(reading.width) ? reading.width : Math.max(BOARD_SIZE, measured?.w ?? 0),
    h: above0(reading.height) ? reading.height : Math.max(BOARD_SIZE, measured?.h ?? 0),
    from: 'plan',
  };
  // Per slot: a written number above 0 stays, a missing one or one not above 0 is measured (as the reading measures a missing slot).
  else if (measured) frame = {
    w: above0(reading.width) ? reading.width : Math.max(1, measured.w),
    h: above0(reading.height) ? reading.height : Math.max(1, measured.h),
    from: 'points',
  };
  else frame = { w: 1000, h: 1000, from: 'none' };

  const items: Item[] = [];
  const bodyOf = new Map<string, Row>();
  for (const b of slice.bodies) bodyOf.set(b.id, b);

  // The ground's picture under everything, then the Map's own.
  if (ground && slice.groundId) {
    const g = ms.maps.find((m) => m.id === slice.groundId);
    const gw = ground.width ?? g?.width ?? null;
    const gh = ground.height ?? g?.height ?? null;
    if (ground.picture && gw && gh && gw > 0 && gh > 0) { // gw && gh: null too
      const [ox, oy] = reading.groundOffset;
      items.push({ id: `picture:${ground.id}`, kind: 'picture', element: null, source: ground.id, offset: [ox, oy], style: 'picture', url: ground.picture, rect: [ox, oy, gw, gh] } satisfies PictureItem);
    }
  }
  if (reading.picture) {
    items.push({ id: `picture:${reading.id}`, kind: 'picture', element: null, source: reading.id, offset: [0, 0], style: 'picture', url: reading.picture, rect: [0, 0, frame.w, frame.h] } satisfies PictureItem);
  }

  const zones: ZoneItem[] = [];
  const zoneRows = new Map(slice.zones.map((z) => [z.id, z]));
  for (const o of ms.zones) {
    const ground = !!slice.groundId && o.map === slice.groundId;
    if (o.map !== slice.mapId && !ground) continue;
    const row = zoneRows.get(o.zone);
    const z = zoneItem(o, ground ? reading.groundOffset : [0, 0], zoneWords(row));
    // Its name, and the look a person gave it: for every reader, not only one who may change it.
    z.name = str(row, 'name');
    z.colour = zoneColour(row?.atlas_color);
    z.opacity = zoneOpacity(row?.atlas_opacity);
    const when = elementSpan(row, 'zone');
    if (isDated(when)) z.span = when;
    zones.push(z);
  }
  items.push(...zones);

  const pins: PinItem[] = [];
  const places = mapsOfPlaces(slice.maps, slice.mapId);
  for (const p of ms.pins) {
    if (p.map !== slice.mapId) continue;
    const served = p.element_id ? bodyOf.get(p.element_id) : undefined;
    const type = served && typeof served.type === 'string' ? served.type : p.element_type;
    const pin = pinItem(p, type ? type.toLowerCase() : null);
    const opens = p.element_id ? places.get(p.element_id) : undefined;
    if (opens) pin.opens = opens;
    // An element this reader is not served has no date here, so its Pin is always shown.
    const when = elementSpan(served, pin.elementType);
    if (isDated(when)) pin.span = when;
    pins.push(pin);
  }

  const { graph, degree } = cache.get(slice.mapId, slice.bodies, input.rung, input.versionOf, input.keeper ?? null);
  const pinOf = new Map<string, PinItem>();
  for (const p of pins) if (p.element && !pinOf.has(p.element)) pinOf.set(p.element, p);
  const lines = lineItems(graph.edges, pinOf);
  // On a board each line says its first link (core/link.ts), at the end that phrase reads from.
  if (input.keeper) {
    const end = (id: string, pin: PinItem): End => ({ id, type: pin.elementType ?? '', name: str(bodyOf.get(id), 'name') ?? '' });
    for (const l of lines) {
      const ph = linePhrase(end(l.a, pinOf.get(l.a)!), end(l.b, pinOf.get(l.b)!), l.edges);
      if (ph) l.phrase = ph;
    }
  }
  items.push(...lines);
  items.push(...pins);

  const labels: LabelItem[] = [];
  if (input.complete) {
    for (const [el, p] of pinOf) {
      const text = str(bodyOf.get(el), 'name');
      if (!text) continue;
      labels.push({ id: `label:${p.id}`, kind: 'label', element: el, anchor: p.id, text, rank: degree[el] ?? 0, source: p.source, offset: [0, 0], style: 'label', x: p.x, y: p.y });
    }
    labels.sort((a, b) => b.rank - a.rank || byName(a.text, b.text) || cp(a.id, b.id));
    items.push(...labels);
  }

  return {
    mapId: slice.mapId,
    frame,
    ...listed(items, frame),
    out: input.complete ? ms.out : null,
    complete: input.complete,
    zMax: own?.z_max ?? null,
    ms: performance.now() - t0,
    placed: placedOn(slice.mapId, ms.pins),
  };
}

/** The list as the view reads it: by id, by element, by place, and counted. */
function listed(items: Item[], frame: Frame): Pick<Scene, 'items' | 'byId' | 'byElement' | 'grid' | 'counts'> {
  const byId = new Map<string, Item>();
  const byElement = new Map<string, string[]>();
  const placed = new Set<string>();
  const counts = { pins: 0, placed: 0, zones: 0, regions: 0, elements: 0, lines: 0, labels: 0 };
  for (const it of items) {
    byId.set(it.id, it);
    if (it.kind === 'line') counts.lines++;
    else if (it.kind === 'label') counts.labels++;
    else if (it.kind === 'pin') {
      counts.pins++;
      if (it.element) placed.add(it.element);
    } else if (it.kind === 'zone') {
      counts.zones++;
      if (it.shape === 'polygon') counts.regions++;
    }
    if ((it.kind === 'pin' || it.kind === 'zone') && it.element) {
      const l = byElement.get(it.element);
      if (l) l.push(it.id);
      else byElement.set(it.element, [it.id]);
    }
  }
  counts.placed = placed.size;
  counts.elements = byElement.size;
  return { items, byId, byElement, grid: new Grid(items, frame.w, frame.h), counts };
}

/**
 * The scene at a date (null: all dates, the very scene handed in): the Pins and Zones that are there then, the
 * names of those Pins and the link lines both ends of which are there. The frame stays the whole map's, so
 * nothing moves as the date does.
 */
export function sceneAt(scene: Scene, date: number | null): Scene {
  if (date === null) return scene;
  const off = new Set<string>();
  for (const it of scene.items) if ((it.kind === 'pin' || it.kind === 'zone') && it.span && !spanShownAt(it.span, date)) off.add(it.id);
  if (!off.size) return scene;
  const items = scene.items.filter((it) => (it.kind === 'line' ? !off.has(it.aPin) && !off.has(it.bPin) : it.kind === 'label' ? !off.has(it.anchor) : !off.has(it.id)));
  return { ...scene, ...listed(items, scene.frame) };
}
