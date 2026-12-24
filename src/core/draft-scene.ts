// A draft map as the rows it will be in its world, so that one builder and one view draw a map of either
// kind: the same Pins, Zones and Markers under the same ids, before and after its save. Pure.
import type { Draft, DraftMarker, DraftPin, DraftZone } from './draft';
import { KIND_WORDS, readMap, type MapReading } from './kinds';
import type { Slice } from './slice';
import type { Row } from './types';

/** What a draft's picture is called where a map in a world has an address. It is never asked for: the picture is held. */
export const heldUrl = (id: string): string => `draft:${id}`;

export function zoneRow(z: DraftZone): Row {
  return { id: z.id, type: 'zone', name: z.name, shape: z.shape, supertype: z.supertype, atlas_color: z.color, atlas_opacity: z.opacity, start_date: z.start ?? null, end_date: z.end ?? null };
}

export function markerRow(d: Pick<Draft, 'id'>, k: DraftMarker): Row {
  return { id: k.id, type: 'marker', name: '', map: d.id, zone: k.zone, x: k.x, y: k.y, order: k.order };
}

export function pinRow(d: Pick<Draft, 'id'>, p: DraftPin): Row {
  return { id: p.id, type: 'pin', name: p.element.name ?? '', map: d.id, element_type: p.element.type, element_id: p.element.id, x: p.x, y: p.y };
}

function mapRow(d: Draft): Row {
  return { id: d.id, type: 'map', name: d.name, width: d.width, height: d.height };
}

/** The draft as a map with a picture, read as any other is. */
export function draftReading(d: Draft): MapReading {
  const row = mapRow(d);
  return { ...readMap(row, [row]), kind: 'picture', words: KIND_WORDS.picture, picture: heldUrl(d.id) };
}

/**
 * What the builder is handed. `bodyOf`: an element's own row where the page holds it (its links are drawn
 * then); else what the draft knows of it, its type and its name. The sketches are the board's to draw.
 */
export function draftSlice(d: Draft, bodyOf: (id: string) => Row | undefined = () => undefined): Slice {
  const bodies = new Map<string, Row>();
  for (const { element: e } of d.pins) if (!bodies.has(e.id)) bodies.set(e.id, { ...(bodyOf(e.id) ?? { id: e.id, name: e.name ?? '' }), type: e.type });
  return {
    mapId: d.id,
    groundId: null,
    maps: [mapRow(d)],
    pins: d.pins.map((p) => pinRow(d, p)),
    markers: d.markers.map((k) => markerRow(d, k)),
    zones: d.zones.map(zoneRow),
    bodies: [...bodies.values()],
    pinned: [...bodies.keys()],
  };
}
