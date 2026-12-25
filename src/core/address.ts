// The address is history, and only a person's press or gesture writes it.
//   ?world=<id>                         a world's Maps
//   &map=<id>                           a Map opened by a press (pushState, so Back returns)
//   &type=<type>&element=<id>           one element's Maps; its first Map is not written
//   &at=<x>,<y>,<span>                  the camera, written by replaceState only at the end of the
//                                       person's own gesture, never for a camera the page moved
//   &view=flat                          a layout map with a depth drawn flat, by a press on Flat
//                                       (replaceState; a press on 3D drops it; the 3D camera is
//                                       never written, and `at`, a flat camera, is read only flat)
//   &layout=by-links-3d                 the world laid out by its links in 3D, here and unsaved
//                                       (pushState, so Back returns to the world's maps); it counts
//                                       only with `world` and no `map`, `element` or `type`, `at` is
//                                       never read or written on it, and `view=flat` rides beside it
//   ?draft=<id>                         a map that is only on this computer; `&save=1`, with its Save
//                                       panel open (where a sign-in started from it comes back to; dropped
//                                       once read). Its camera is never written. Saved, the same entry
//                                       becomes its map's in the world (`become`)
//   ?new=picture                        the page a map from a picture starts on; with `world`, in that
//                                       world, and `&location=<id>&in=<map id>` of a Location, in a map
//   &measure=1                          the measure readout
//   ?sort=maps                          the home's worlds, most maps first (replaceState by a press
//                                       on the home's sort; read only on the home, with no `world`)
// A press that writes the address first cancels a pending `at`, and an `at` write checks that the
// entry it writes still shows the Map whose camera it holds; on an entry that shows its Map without
// naming it (the element view's first Map), the write names it, so a reload opens the same Map.
// `at` writes are metered (a burst of BURST, then RATE a second: at most 50 in 10 s, where WebKit
// refuses more than 100 history writes), a write past the meter waits its turn, and a refused write
// is dropped, never thrown. When `element` and `at` are both present,
// `at` wins and the element is still marked.
import type { At } from './camera';

export interface Address {
  world: string | null;
  type: string | null;
  element: string | null;
  map: string | null;
  at: At | null;
  measure: boolean;
  /** `flat` when a press asked a layout map with a depth to be drawn flat; absent or null otherwise. */
  view?: 'flat' | null;
  /** The world laid out by its links in 3D, unsaved: its page of its own; absent or null otherwise. */
  layout?: Layout | null;
  /** The home's order, most maps first: only on the home (no `world`); absent or null for A to Z. */
  sort?: 'maps' | null;
  /** A map kept on this computer only, by its id: no `world` beside it. */
  draft?: string | null;
  /** With `draft`: its Save panel is open. */
  save?: boolean;
  /** A new map from a picture is being started; in a world, `location` and `parent` say what it is a map of and lies in. */
  fresh?: 'picture' | null;
  location?: string | null;
  parent?: string | null;
}

/** The one layout the mapper makes itself (unsaved): the SDK's `by-links-3d`. */
export type Layout = 'by-links-3d';

export const EMPTY: Address = { world: null, type: null, element: null, map: null, at: null, measure: false };

export function parseAt(v: string | null): At | null {
  if (!v) return null;
  const parts = v.split(',');
  if (parts.length !== 3) return null;
  const [x, y, span] = parts.map(Number);
  if (![x, y, span].every(Number.isFinite) || span <= 0) return null;
  return { x, y, span };
}

export function parseAddress(search: string): Address {
  const q = new URLSearchParams(search);
  const get = (k: string) => {
    const v = q.get(k);
    return v && v.trim() ? v.trim() : null;
  };
  const world = get('world');
  const type = get('type')?.toLowerCase() ?? null;
  const element = get('element');
  const map = get('map');
  const layout: Layout | null = world && !map && !element && !type && get('layout') === 'by-links-3d' ? 'by-links-3d' : null;
  const draft = world ? null : get('draft');
  const fresh = !draft && !map && !element && !type && !layout && get('new') === 'picture' ? 'picture' : null;
  return {
    world,
    type,
    element,
    map,
    // The layout's picture has no camera in the address: an `at` beside it is not read.
    at: layout ? null : parseAt(get('at')),
    measure: q.get('measure') === '1',
    view: q.get('view') === 'flat' ? 'flat' : null,
    layout,
    sort: !world && !draft && !fresh && get('sort') === 'maps' ? 'maps' : null,
    ...(draft ? { draft, save: get('save') === '1' } : {}),
    ...(fresh ? { fresh, location: world ? get('location') : null, parent: world ? get('in') : null } : {}),
  };
}

export function formatAddress(a: Address): string {
  const q = new URLSearchParams();
  if (a.world) q.set('world', a.world);
  else if (a.draft) {
    q.set('draft', a.draft);
    if (a.save) q.set('save', '1');
  }
  if (a.fresh && !a.draft && !a.map && !a.element) {
    q.set('new', 'picture');
    if (a.world && a.location) q.set('location', a.location);
    if (a.world && a.parent) q.set('in', a.parent);
  }
  if (a.type) q.set('type', a.type);
  if (a.element) q.set('element', a.element);
  if (a.map) q.set('map', a.map);
  const layout = a.layout === 'by-links-3d' && a.world && !a.map && !a.element && !a.type;
  if (layout) q.set('layout', 'by-links-3d');
  if (a.view === 'flat') q.set('view', 'flat');
  if (a.at && !layout) q.set('at', `${Math.round(a.at.x)},${Math.round(a.at.y)},${Math.round(a.at.span)}`);
  if (a.measure) q.set('measure', '1');
  if (a.sort === 'maps' && !a.world) q.set('sort', 'maps');
  const s = q.toString().replace(/%2C/g, ',');
  return s ? `?${s}` : '?';
}

/** What the page keeps on each history entry it writes or marks. */
export interface EntryState {
  mapper: 1;
  /** The Map this entry shows, written or not (the element view's first Map is shown, not written). */
  map: string | null;
  /** How many entries this page pushed before this one: Back stays inside the page when it is above 0. */
  depth: number;
  /**
   * Written on the entry a world page's press opens (a map, the 3D layout): the world and where the
   * person was on its page. Read when that entry is left by the history, so Back (and Back again after
   * Forward) returns to the same place; an entry reached from anywhere else carries none.
   */
  back?: { world: string; place: Place };
  /** The address of the entry this one was pushed from (its search string): the back control names where it goes. */
  from?: string;
}

/** The address a press left for this entry, or null: read from the entry's state, never trusted beyond parsing. */
export function fromAddress(state: EntryState | null): Address | null {
  const f = state?.from;
  return typeof f === 'string' ? parseAddress(f) : null;
}

/** Where a person was on a world's page when they pressed into a map: Back brings them there again. */
export interface Place {
  /** The parts unfolded past their first rows: `maps`, `layouts`. */
  open: string[];
  /** The map whose row was pressed, or null. */
  row: string | null;
  /** The page's scroll from the top, in CSS pixels. */
  y: number;
  /** The pressed row's top in the window, in CSS pixels, or null: Back stands the row there again. */
  top?: number | null;
  /** The press was "Draw one now": Back gives the focus to it again. */
  draw?: boolean;
}

/** The place a left entry carries back to `world`'s page, or null: only an entry a press on that page opened carries one. */
export function backPlace(left: unknown, world: string): Place | null {
  const b = entry(left)?.back;
  if (!b || typeof b !== 'object' || b.world !== world) return null;
  const p = b.place;
  if (!p || typeof p !== 'object' || !Array.isArray(p.open) || !Number.isFinite(p.y)) return null;
  return { open: p.open.filter((x): x is string => typeof x === 'string'), row: typeof p.row === 'string' ? p.row : null, y: p.y, top: Number.isFinite(p.top) ? p.top : null, draw: p.draw === true };
}

export interface HistoryLike {
  readonly state: unknown;
  pushState(data: unknown, unused: string, url?: string | URL | null): void;
  replaceState(data: unknown, unused: string, url?: string | URL | null): void;
}

export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
  now(): number;
}

const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  now: () => performance.now(),
};

/** `at` writes the meter lets through at once, and how many a second it gives back. */
export const BURST = 10;
export const RATE = 4;

function entry(v: unknown): EntryState | null {
  return v && typeof v === 'object' && (v as EntryState).mapper === 1 ? (v as EntryState) : null;
}

export class AddressWriter {
  private pending: { handle: unknown } | null = null;
  private tokens = BURST;
  private filledAt: number | null = null;
  /** Each write, for a walk or a test to read. */
  readonly log: { how: 'push' | 'replace'; url: string }[] = [];

  constructor(
    private hist: HistoryLike,
    private search: () => string,
    private timers: Timers = realTimers,
  ) {}

  current(): Address {
    return parseAddress(this.search());
  }

  /** The Map the current entry shows: its state's when the page marked it, else its `map`. */
  shownMap(): string | null {
    const e = entry(this.hist.state);
    return e ? e.map : this.current().map;
  }

  depth(): number {
    return entry(this.hist.state)?.depth ?? 0;
  }

  /** This entry's state as the page wrote it, or null: kept by the page to know, at a Back, which entry was left. */
  state(): EntryState | null {
    const e = entry(this.hist.state);
    return e ? { ...e } : null;
  }

  cancelPending(): void {
    if (this.pending) this.timers.clear(this.pending.handle);
    this.pending = null;
  }

  get hasPending(): boolean {
    return this.pending !== null;
  }

  /**
   * A press: a new entry. Any pending `at` is cancelled first; `at` never rides into the new entry.
   * `back`, from a world page's press, rides on the new entry for that page's place.
   */
  push(next: Address, shows: string | null = next.map, back?: EntryState['back']): void {
    this.cancelPending();
    const url = formatAddress({ ...next, at: next.at ?? null });
    const state: EntryState = { mapper: 1, map: shows, depth: this.depth() + 1, from: this.search(), ...(back ? { back } : {}) };
    this.hist.pushState(state, '', url);
    this.log.push({ how: 'push', url });
  }

  /**
   * This entry is another address from here on, and still the same place in the history: a page that starts
   * a map becomes the map's, and a map saved into a world becomes that world's.
   */
  become(next: Address): void {
    this.cancelPending();
    const url = formatAddress(next);
    const state: EntryState = { ...(entry(this.hist.state) ?? { depth: this.depth() }), mapper: 1, map: next.map };
    try {
      this.hist.replaceState(state, '', url);
    } catch {
      return; // refused by the engine: the page goes on under the old address
    }
    this.log.push({ how: 'replace', url });
  }

  /** This entry is where the page begins: another address, with nothing of the page's before it to go back to. */
  restart(next: Address): void {
    this.cancelPending();
    const url = formatAddress(next);
    const state: EntryState = { mapper: 1, map: next.map, depth: 0 };
    try {
      this.hist.replaceState(state, '', url);
    } catch {
      return; // refused by the engine: the page goes on under the old address
    }
    this.log.push({ how: 'replace', url });
  }

  /**
   * The page shows a Map on this entry without the address naming it (the element view's first
   * Map): kept on the entry's state, the address unchanged.
   */
  markShown(map: string | null): void {
    const state: EntryState = { ...(entry(this.hist.state) ?? { mapper: 1, depth: this.depth() }), mapper: 1, map };
    try {
      this.hist.replaceState(state, '', formatAddress(this.current()));
    } catch {
      /* refused by the engine: the entry keeps its old state */
    }
  }

  /**
   * A press on Flat or 3D for `map`: the same entry, `view=flat` set or dropped and `at` dropped
   * (the other view fits). A pending `at` is cancelled first; the entry must still show `map`, and
   * it is named, so a reload opens the same Map in the same view.
   */
  setView(map: string, flat: boolean): void {
    this.cancelPending();
    const now = this.current();
    // The layout's picture: its made-up Map is never named in the address; `layout` is the entry.
    if (!now.layout && this.shownMap() !== map) return;
    const url = formatAddress({ ...now, map: now.layout ? null : now.map ?? map, at: null, view: flat ? 'flat' : null });
    const state: EntryState = entry(this.hist.state) ?? { mapper: 1, map: now.layout ? null : map, depth: 0 };
    try {
      this.hist.replaceState(state, '', url);
    } catch {
      return; // refused by the engine: the view still changed on the page
    }
    this.log.push({ how: 'replace', url });
  }

  /**
   * A press on the home's sort: the same entry, `sort=maps` set or dropped, so Back to the home and a
   * shared link keep the order. Only on the home; a refused write is dropped.
   */
  setSort(sort: 'maps' | null): void {
    const now = this.current();
    if (now.world) return;
    const url = formatAddress({ ...now, sort });
    const state: EntryState = entry(this.hist.state) ?? { mapper: 1, map: null, depth: 0 };
    try {
      this.hist.replaceState(state, '', url);
    } catch {
      return;
    }
    this.log.push({ how: 'replace', url });
  }

  /**
   * The end of the person's own camera gesture on `map`: write `at` by replaceState, now or after
   * `delay` (the wheel's idle). The write checks the entry still shows that Map.
   */
  gestureEnded(map: string, at: At, delay = 0): void {
    this.cancelPending();
    // The layout's picture keeps no camera, flat or 3D.
    if (this.current().layout) return;
    const write = () => {
      this.pending = null;
      if (this.shownMap() !== map) return;
      const now = this.current();
      if (now.layout) return;
      const url = formatAddress({ ...now, map: now.map ?? map, at });
      const state: EntryState = entry(this.hist.state) ?? { mapper: 1, map, depth: 0 };
      this.fill();
      this.tokens = Math.max(0, this.tokens - 1);
      try {
        this.hist.replaceState(state, '', url);
      } catch {
        return; // refused (an engine's limit): the next gesture's end writes the camera
      }
      this.log.push({ how: 'replace', url });
    };
    this.fill();
    const wait = Math.max(delay, this.tokens >= 1 ? 0 : ((1 - this.tokens) * 1000) / RATE);
    if (wait <= 0) write();
    else this.pending = { handle: this.timers.set(write, wait) };
  }

  private fill(): void {
    const now = this.timers.now();
    if (this.filledAt !== null) this.tokens = Math.min(BURST, this.tokens + ((now - this.filledAt) * RATE) / 1000);
    this.filledAt = now;
  }
}
