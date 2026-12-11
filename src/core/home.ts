// The home's pure part: what a world on the home holds (its maps and its layouts, counted apart,
// and the picture its card leads with, drawn only as media's small copy), the cards' two orders,
// and what a world on the account's list is to the person.
import type { OwAccountWorld } from '@onlyworlds/sdk';
import { readMap } from './kinds';
import { byName, isId, linkId, whole } from './rows';
import type { Row } from './types';
import type { ReaderRung } from './scene';
import { plural } from './words';

/** The media host, the one host whose pictures have a small copy. */
export const MEDIA_ORIGIN = 'https://media.onlyworlds.com';
/** The small copy's one option set: one width (a card's 2x), so the host's count of copies stays small. */
export const SMALL_OPTIONS = 'width=480,format=auto';

/**
 * The small copy of a picture on the media host, or null: only `https://media.onlyworlds.com/<path>`
 * with no credentials, port, query or fragment, and a path not already under `/cdn-cgi/`. Never the
 * picture itself.
 */
export function smallPicture(url: string | null | undefined): string | null {
  if (typeof url !== 'string' || url.includes('?') || url.includes('#')) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.origin !== MEDIA_ORIGIN || u.username || u.password || u.port || u.search || u.hash) return null;
  const path = u.pathname;
  // The host's own paths are refused however they are spelled: decoded, empty segments collapsed.
  let plain: string;
  try {
    plain = decodeURIComponent(path).replace(/[/\\]+/g, '/');
  } catch {
    return null;
  }
  if (plain === '/' || /^\/cdn-cgi(\/|$)/i.test(plain)) return null;
  return `${MEDIA_ORIGIN}/cdn-cgi/image/${SMALL_OPTIONS}${path}`;
}

/**
 * The home's order of a world's maps: the top maps first (no `parent_map`, or one that names a Map
 * this reader is not served), then by `hierarchy` (a whole number, smaller first; none last), then
 * by name, then by id.
 */
export function homeOrder(maps: readonly Row[]): Row[] {
  const ids = new Set(maps.map((m) => m.id));
  const top = (m: Row) => {
    const p = linkId(m.parent_map);
    return !p || !ids.has(p) ? 0 : 1;
  };
  const tier = (m: Row) => whole(m.hierarchy) ?? Number.POSITIVE_INFINITY;
  const name = (m: Row) => (typeof m.name === 'string' ? m.name : '');
  return [...maps].sort((a, b) => top(a) - top(b) || tier(a) - tier(b) || byName(name(a), name(b)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** What a world holds, as its card on the home says it. */
export interface WorldCount {
  /** Maps someone drew or pictured: the kinds `picture` and `plan`. */
  maps: number;
  /** Maps worked out from the world's links: the kinds `layout` and `layout3d`. */
  layouts: number;
  /** The first pictured map's picture (`https:`) in the home's order, or null: drawn only as `smallPicture`. */
  cover: string | null;
  /** The read stopped before the end of the list: the words say "at least". */
  cut?: boolean;
}

/** A world's maps, counted by kind, and the picture its card leads with. A row with no id is not counted. */
export function worldCount(maps: readonly Row[], cut = false): WorldCount {
  const served = maps.filter((m) => m && isId(m.id));
  let n = 0;
  let layouts = 0;
  let cover: string | null = null;
  for (const m of homeOrder(served)) {
    const r = readMap(m, served);
    if (r.kind === 'layout' || r.kind === 'layout3d') layouts++;
    else n++;
    if (cover === null && r.kind === 'picture') cover = r.picture;
  }
  return cut ? { maps: n, layouts, cover, cut } : { maps: n, layouts, cover };
}

// The counts are what this reader is served, never the world's: a world can hold maps a reader cannot see.
export const NONE_WORDS = 'No maps you can see yet';
export const COUNTING_WORDS = 'Counting maps…';
export const WAITING_WORDS = 'Waiting to count';
export const NOT_COUNTED_WORDS = 'Not counted';

/** The maps line, one shape on every card: "3 maps · 2 layouts", "2 maps · 0 layouts"; with neither, that this reader sees none. */
export function countWords(c: Pick<WorldCount, 'maps' | 'layouts' | 'cut'>): string {
  if (!c.maps && !c.layouts) return NONE_WORDS;
  const parts = `${plural(c.maps, 'map')} · ${plural(c.layouts, 'layout')}`;
  return c.cut ? `At least ${parts}` : parts;
}

/** The home's two orders: A to Z (the default), and most maps first. */
export type HomeSort = 'az' | 'maps';

export interface Sortable {
  id: string;
  name: string;
  /** The world's count, `failed` when its read failed, null while it is read. */
  count: Pick<WorldCount, 'maps' | 'layouts'> | 'failed' | null;
}

/** A to Z as a person reads it (case and accents aside, numbers in number order: World 9 before World 10), then the id. */
export function byWorldName(a: Pick<Sortable, 'id' | 'name'>, b: Pick<Sortable, 'id' | 'name'>): number {
  return (a.name ?? '').localeCompare(b.name ?? '', undefined, { sensitivity: 'base', numeric: true }) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** A to Z (`byWorldName`). */
export function nameOrder<T extends Pick<Sortable, 'id' | 'name'>>(items: readonly T[]): T[] {
  return [...items].sort(byWorldName);
}

/**
 * Most maps first: maps, then layouts, then A to Z. A world whose read failed goes last, after a
 * world with none. Null while any card is still read: the order waits, so it changes once.
 */
export function mostMapsOrder<T extends Sortable>(items: readonly T[]): T[] | null {
  if (items.some((w) => w.count === null)) return null;
  const az = nameOrder(items);
  const at = new Map(az.map((w, i) => [w, i] as const));
  const failed = (w: T) => (w.count === 'failed' ? 1 : 0);
  const c = (w: T) => (w.count && w.count !== 'failed' ? w.count : { maps: 0, layouts: 0 });
  return az.slice().sort((a, b) => failed(a) - failed(b) || c(b).maps - c(a).maps || c(b).layouts - c(a).layouts || at.get(a)! - at.get(b)!);
}

/** The Most maps choice's words: while cards are still counted, how many have landed. */
export function mostMapsWords(landed: number, of: number): string {
  return landed < of ? `Most maps · counting ${landed.toLocaleString('en-US')} of ${of.toLocaleString('en-US')}` : 'Most maps';
}

/** The role in words, as a world's card says it. */
export function roleWords(w: Pick<OwAccountWorld, 'role' | 'member_role'>): string {
  if (w.role === 'owner') return 'yours';
  const r = typeof w.member_role === 'string' ? w.member_role.replace(/_/g, '-') : '';
  return r ? `a member (${r})` : 'a member';
}

/**
 * How a world on the account's list is read: the owner reads the whole world, a member reads what
 * the server serves the member (the guest rung over the served bodies, as a pasted key's reading).
 * Never asked of `/me`, which an account token cannot call.
 */
export function rungOf(w: Pick<OwAccountWorld, 'role'>): ReaderRung {
  return w.role === 'owner' ? 'owner' : 'guest';
}

/** Owned, then joined; each A to Z (`byWorldName`). */
export function accountOrder<T extends Pick<OwAccountWorld, 'id' | 'name' | 'role'>>(worlds: readonly T[]): T[] {
  const rank = (w: T) => (w.role === 'owner' ? 0 : 1);
  return [...worlds].sort((a, b) => rank(a) - rank(b) || byWorldName(a, b));
}
