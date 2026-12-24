// A difference cut short: what of it is in the world after some of its writes, as a difference of its own
// (so it can be taken back alone), and in words a person reads. And a slice with the outlines being
// written drawn as they will be.
import { applied, type Difference, type Write } from './outline-diff';
import { linkId } from './rows';
import type { Slice } from './slice';
import type { Row } from './types';

const key = (w: Pick<Write, 'op' | 'id'>) => `${w.op} ${w.id}`;

/** The part of a difference these writes are (some of its own, in its order). */
export function partOf(d: Difference, done: readonly Write[]): Difference {
  const has = new Set(done.map(key));
  return {
    create: d.create.filter((r) => has.has(`create ${r.id}`)),
    patch: d.patch.filter((p) => has.has(`patch ${p.id}`)),
    remove: d.remove.filter((r) => has.has(`delete ${r.id}`)),
    back: d.back,
  };
}

/** What of a difference these writes leave to do, as a difference of its own. */
export function restOf(d: Difference, done: readonly Write[]): Difference {
  const has = new Set(done.map(key));
  return {
    create: d.create.filter((r) => !has.has(`create ${r.id}`)),
    patch: d.patch.filter((p) => !has.has(`patch ${p.id}`)),
    remove: d.remove.filter((r) => !has.has(`delete ${r.id}`)),
    back: d.back,
  };
}

interface Tally {
  made: number;
  moved: number;
  gone: number;
}

/** What some writes do to an outline as it is seen: a number given to a point shows nothing, so it is not said. */
function tally(sends: readonly Write[]): Tally {
  const points = sends.filter((w) => w.type === 'marker');
  return {
    made: points.filter((w) => w.op === 'create').length,
    moved: points.filter((w) => w.op === 'patch' && ('x' in w.fields || 'y' in w.fields)).length,
    gone: points.filter((w) => w.op === 'delete').length,
  };
}

const list = (parts: readonly string[]) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);

/**
 * Which part of an act is in the world and which is not, by its points: "In the world from your change:
 * 2 of 3 moved points and 1 of 1 new points." Of an undo, what is taken back. Null when nothing of it shows.
 */
export function partWords(all: readonly Write[], done: readonly Write[], undoes = false): string | null {
  const [a, d] = [tally(all), tally(done)];
  // An undo takes a new point out and brings a removed one back.
  const said = ([['moved', 'moved'], ['made', undoes ? 'removed' : 'new'], ['gone', undoes ? 'new' : 'removed']] as const)
    .filter(([k]) => a[k] > 0)
    .map(([k, word]) => `${d[k]} of ${a[k]} ${word} point${a[k] === 1 ? '' : 's'}`);
  return d.made + d.moved + d.gone > 0 && said.length ? `${undoes ? 'Taken back of your change' : 'In the world from your change'}: ${list(said)}.` : null;
}

/** Of an act that takes the whole region away: how many of its points are gone. Null when none is. */
export function goneWords(all: readonly Write[], done: readonly Write[]): string | null {
  const [a, d] = [tally(all).gone, tally(done).gone];
  if (!d) return null;
  if (d < a) return `${d} of the ${a} points it had ${d === 1 ? 'is' : 'are'} gone from the world.`;
  return a === 1 ? 'The one point it had is gone from the world.' : `The ${a} points it had are gone from the world.`;
}

/** An outline being written, drawn as it will be before the answers come. */
export interface ZoneDraft {
  zone: string;
  map: string;
  d: Difference;
}

/** The slice with the outlines being written drawn over what was read. */
export function withZoneDrafts(slice: Slice, drafts: readonly ZoneDraft[]): Slice {
  const mine = drafts.filter((x) => x.map === slice.mapId);
  if (!mine.length) return slice;
  let zones: Row[] = slice.zones;
  let markers: Row[] = slice.markers;
  for (const { d } of mine) {
    zones = applied(zones, { ...d, create: d.create.filter((r) => r.type === 'zone') });
    markers = applied(markers, { ...d, create: d.create.filter((r) => r.type === 'marker' && r.map === slice.mapId) });
  }
  // A Zone whose Markers are going stands on no point: left out with them, so it is never counted as broken.
  const named = new Set(markers.map((m) => linkId(m.zone)));
  return { ...slice, markers, zones: zones.filter((z) => named.has(z.id)) };
}
