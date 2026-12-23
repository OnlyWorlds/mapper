// The page's sentences that depend on what was read. Plain words, no markup: every one is set as
// a text node.
import type { OwMapSpace } from '@onlyworlds/sdk';
import type { Scene } from './scene';

export function plural(n: number, one: string, many = one + 's'): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
}

const OUT_WORDS: Record<string, (n: number) => string> = {
  no_point: (n) => `${plural(n, 'row')} without a whole x and y`,
  no_markers: (n) => `${plural(n, 'region or line', 'regions or lines')} with no placed point`,
  dangling: (n) => `${plural(n, 'point')} whose region, line or map was not served`,
  no_map: (n) => `${plural(n, 'pin')} whose map was not served`,
};

/**
 * What the map reading left aside, in one line, said only when the Map's reads are complete
 * (until then a Marker whose Zone is still being read would count as broken). Null when there is
 * nothing to say, or nothing to say yet.
 */
export function outLine(scene: Pick<Scene, 'complete' | 'out'>): string | null {
  if (!scene.complete || !scene.out) return null;
  const out = scene.out as OwMapSpace['out'];
  const parts = (Object.keys(OUT_WORDS) as (keyof typeof out)[])
    .filter((k) => (out[k] ?? 0) > 0)
    .map((k) => OUT_WORDS[k](out[k]!));
  return parts.length ? `Not drawn: ${parts.join(', ')}.` : null;
}

export type StepState = 'waiting' | 'running' | 'done' | 'failed';

export interface ReadStep {
  name: string;
  state: StepState;
  /** Requests this step has made so far. */
  calls: number;
}

/**
 * "Reading Zones, read 3 of 4." while a step runs; null when every step is done. While a retry
 * waits (a 429) it says what still waits, never a count that reads as done: "Reading elements: 4 of
 * 4 asked, waiting to read again."
 */
export function progressLine(steps: readonly ReadStep[], waiting = false): string | null {
  const i = steps.findIndex((s) => s.state !== 'done');
  if (i < 0) return null;
  const s = steps[i];
  if (s.state === 'failed') return null;
  if (waiting) return `Reading ${s.name}: ${i + 1} of ${steps.length} asked, waiting to read again.`;
  return `Reading ${s.name}, read ${i + 1} of ${steps.length}.`;
}

/** A map's regions and its lines, each kind it has; one with neither says so once: "1 region · 2 lines", "0 regions". */
function outlineWords(c: Pick<Scene['counts'], 'zones' | 'regions'>): string[] {
  const lines = c.zones - c.regions;
  return [...(c.regions || !lines ? [plural(c.regions, 'region')] : []), ...(lines ? [plural(lines, 'line')] : [])];
}

/** The elements placed on the map, then its regions and lines, then the links drawn between them. */
export function countsLine(c: Scene['counts']): string {
  return [plural(c.placed, 'element'), ...outlineWords(c), plural(c.lines, 'link line')].join(' · ');
}

/** How far a Map's reads have come: its Pins all read, its Zones all read, a read stopped by a failure. */
export interface ReadSoFar {
  pins: boolean;
  zones: boolean;
  stopped: boolean;
}

/** The element's name until its body is read, and once every read has landed and it was not served. */
export const NOT_READ_YET = 'Not read yet';
export const NOT_SEEN = 'An element this reader cannot see';
/** A body served with an empty name: read and seen, so never said as one this reader cannot see. */
export const NO_NAME = 'An element with no name';

/**
 * What an element is called: its name; else, for a body served with no name, NO_NAME; else
 * NOT_READ_YET while the Map's reads have not all landed, and NOT_SEEN only once they have.
 */
export function nameWords(info: { name: string | null; served: boolean }, complete: boolean): string {
  if (info.name) return info.name;
  if (info.served) return NO_NAME;
  return complete ? NOT_SEEN : NOT_READ_YET;
}

/**
 * The count line while a Map's reads have not all landed: only what is counted whole is said as a
 * count, and the rest is said as still being read (or not read yet, when a failure stopped the read).
 * Zones come with their own read; elements are known once Pins and Zones are; link lines only at the end.
 */
export function partialCountsLine(c: Scene['counts'], so: ReadSoFar): string {
  const rest = so.stopped ? 'not read yet' : 'still being read';
  if (!so.pins) return `${plural(c.placed, 'element')} so far · regions, lines and links ${rest}`;
  if (!so.zones) return `${plural(c.placed, 'element')} · regions, lines and links ${rest}`;
  return [plural(c.placed, 'element'), ...outlineWords(c), `links ${rest}`].join(' · ');
}

/** An unsaved layout has no Pins or Zones of its own: its elements and link lines only. */
export function elementsLine(c: Scene['counts']): string {
  return [plural(c.elements, 'element'), plural(c.lines, 'link line')].join(' · ');
}
