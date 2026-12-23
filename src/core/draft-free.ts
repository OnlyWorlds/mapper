// What ties a map on this browser to one world, and the way out of that tie. A map belongs to a world once
// something of it may be there, or while it stands on something of that world's: an element placed, the
// Location it is of, the map it lies in. A world chosen for a save that sent nothing ties nothing. Pure.
import { canBecome, type Draft, type DraftSketch } from './draft';

export function tied(d: Draft): boolean {
  return !!d.world && (d.save !== null || d.pins.length > 0 || !!d.location || !!d.parent);
}

/**
 * The map let go of its world: the same drawing under new ids, since the old ones may be held there and an id
 * is taken once. An element of that world placed on it becomes a sketch element of its kind, by its name, or
 * by its kind where its name is not known here, or is a private world's, which is never kept in the browser.
 */
export function freed(d: Draft, at = Date.now()): Draft {
  const id = () => crypto.randomUUID();
  const zones = new Map(d.zones.map((z) => [z.id, id()]));
  const placed = d.pins.map(({ element: e, x, y }): DraftSketch => ({ id: id(), element: id(), name: (!d.world?.private && e.name) || `${e.type.charAt(0).toUpperCase()}${e.type.slice(1)}`, type: canBecome(e.type) ? e.type : null, x, y }));
  return {
    v: 1,
    id: id(),
    name: d.name,
    width: d.width,
    height: d.height,
    picture: { ...d.picture },
    world: null,
    location: null,
    parent: null,
    pins: [],
    sketches: [...placed, ...d.sketches.map((s) => ({ ...s, id: id(), element: id() }))],
    zones: d.zones.map((z) => ({ ...z, id: zones.get(z.id)! })),
    markers: d.markers.map((k) => ({ ...k, id: id(), zone: zones.get(k.zone)! })),
    made: d.made,
    changed: at,
    save: null,
  };
}

/** A name that is told apart from those there: "Isle of Mist", then "Isle of Mist 2". */
export function apart(name: string, taken: readonly string[]): string {
  const has = new Set(taken);
  if (!has.has(name)) return name;
  for (let n = 2; ; n++) if (!has.has(`${name} ${n}`)) return `${name} ${n}`;
}
