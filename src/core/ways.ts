// The ways between a world's Maps: into a place's own Map (a Map names the Location it is a map of in
// `location`), and back up through the Maps this one stands in (`parent_map`). Pure readings of the
// Maps as served; and the rule for a second press, which goes to what the first press was on.
import { siblingOrder } from './map-order';
import { linkId, str, whole } from './rows';
import type { Row } from './types';

export const NO_MAP_NAME = 'A map with no name';

/** A Map's name as the page says it. */
export function mapName(row: Row | undefined): string {
  return str(row, 'name') ?? NO_MAP_NAME;
}

/**
 * Each Location that a served Map is a map of, and those Maps' ids in the world's own order for maps
 * side by side (`hierarchy`, then name, then id). The Map now open is left out: it is no way in from
 * itself.
 */
export function mapsOfPlaces(maps: readonly Row[], openId: string): Map<string, string[]> {
  const found = new Map<string, Row[]>();
  for (const m of maps) {
    const place = m.id === openId ? null : linkId(m.location);
    if (!place) continue;
    const list = found.get(place);
    if (list) list.push(m);
    else found.set(place, [m]);
  }
  const key = (m: Row) => ({ id: m.id, name: str(m, 'name') ?? '', parent: null, hierarchy: whole(m.hierarchy) });
  return new Map([...found].map(([place, rows]) => [place, rows.sort((a, b) => siblingOrder(key(a), key(b))).map((m) => m.id)]));
}

export interface Step {
  id: string;
  name: string;
}

/**
 * The Maps this one stands in, the outermost first, this one left out. It ends at a Map with no
 * parent, at a parent this reader is not served, and at a Map already passed (a loop).
 */
export function pathTo(maps: readonly Row[], id: string): Step[] {
  const byId = new Map(maps.map((m) => [m.id, m]));
  const passed = new Set([id]);
  const up: Step[] = [];
  let at = linkId(byId.get(id)?.parent_map);
  while (at !== null && !passed.has(at)) {
    const row = byId.get(at);
    if (!row) break;
    passed.add(at);
    up.push({ id: at, name: mapName(row) });
    at = linkId(row.parent_map);
  }
  return up.reverse();
}

/** A second press this soon after the first, and this near it, is the second half of a double press. */
export const DOUBLE_MS = 500;
export const DOUBLE_PX = 24;

/**
 * A double click on a button: its second half counts only on that same button. Where the first half put
 * something else under the pointer (another page, a card, a list, Redo where Undo stood), the second is
 * no press on it, whatever the first one opened and however late that was drawn. A press that began on the
 * map says what stood round it (`there`): a second on one of those is a press of its own.
 */
export class SecondHalf {
  private was: { on: unknown; x: number; y: number; t: number; there?: ReadonlySet<unknown> } | null = null;

  /** A press was made on this button or link (null: on anything else, whose double presses are its own). */
  pressed(on: unknown | null, x: number, y: number, t: number, there?: ReadonlySet<unknown>): void {
    this.was = on === null ? null : { on, x, y, t, there };
  }

  /** That press ended here, and did what it does. One that went farther than a double press may slip was a drag, and has no second half. */
  ended(x: number, y: number, t: number): void {
    if (!this.was) return;
    if (Math.hypot(x - this.was.x, y - this.was.y) > DOUBLE_PX) this.was = null;
    else Object.assign(this.was, { x, y, t });
  }

  /** Whether a press here is the second half of that one, come to lie on something else. */
  astray(on: unknown | null, x: number, y: number, t: number): boolean {
    const w = this.was;
    return !!w && w.on !== on && !w.there?.has(on) && t - w.t <= DOUBLE_MS && Math.hypot(x - w.x, y - w.y) <= DOUBLE_PX;
  }
}

/**
 * A double press on a place. The first press can move the view (the card opens, and the Pin is kept
 * clear of it), so the second is read against the first press's own place on screen and what that
 * press was on, never against what lies under it by then.
 */
export class DoublePress {
  private was: { on: string | null; x: number; y: number; t: number; downAgain: boolean } | null = null;

  /** A press landed, on this place (null: on none, so no second press goes in). */
  first(on: string | null, x: number, y: number, t: number): void {
    this.was = { on, x, y, t, downAgain: false };
  }

  /**
   * A pointer went down: a click from here on is a new press, not the first one's own. Answers whether
   * it may be the second half of a double press on a place; its time then runs from here, so a second
   * press held a moment still counts.
   */
  down(x: number, y: number, t: number): boolean {
    const w = this.was;
    if (!w) return false;
    w.downAgain = true;
    if (w.on === null || !this.near(x, y, t)) return false;
    w.t = t;
    return true;
  }

  private near(x: number, y: number, t: number): boolean {
    const w = this.was;
    return !!w && t - w.t <= DOUBLE_MS && Math.hypot(x - w.x, y - w.y) <= DOUBLE_PX;
  }

  /**
   * This press as the second: the place the first was on, or null when it is a press of its own.
   * `under` is what lies under it now: the same place counts too, where the view moved it.
   */
  second(x: number, y: number, t: number, under: string | null = null): string | null {
    const w = this.was;
    if (!w || w.on === null || !(this.near(x, y, t) || (under === w.on && t - w.t <= DOUBLE_MS))) return null;
    this.was = null;
    return w.on;
  }

  /** The click a tap itself leaves behind, landing on the card that tap opened: no press at all. */
  leftover(x: number, y: number, t: number): boolean {
    return this.near(x, y, t) && !this.was!.downAgain;
  }
}
