// The world store: every body read, by id, as served. Bodies are kept for the tab across Maps, so
// a second Map never reads an element again. A row's version moves only when its body changed,
// which is what a derived graph is kept against.
//
// A row is never replaced by one whose `change_seq` is lower (a read that started before a write
// lands after it, or the element page puts back the Pins it read earlier). A row taken out (a Pin
// taken off its map, or answered 404 or 410) is remembered as gone at its last seq, so a stale read
// of it never brings it back; only a row with a higher seq does.
import { linkId } from './rows';
import type { Row } from './types';

/** keel's `change_seq` as it served the row: a whole number, else null (a row without one is never written to). */
export function seqOf(row: Row | null | undefined): number | null {
  const v = row?.change_seq;
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null;
}

export class WorldStore {
  private rows = new Map<string, Row>();
  private type = new Map<string, string>();
  private ver = new Map<string, number>();
  private json = new Map<string, string>();
  private byMap = { pin: new Map<string, Set<string>>(), marker: new Map<string, Set<string>>() };
  private n = 0;
  /** Ids taken out, at their last seq known (-1 when none was): a row of one comes back only with a higher seq. */
  private gone = new Map<string, number>();
  /** Ids asked for by id and not served: this reader cannot see them (or they are not there). */
  readonly unseen = new Set<string>();

  /** Keep rows of one type; answers how many were new or changed. */
  put(type: string, rows: readonly Row[]): number {
    let changed = 0;
    for (const r of rows) {
      if (!r || typeof r.id !== 'string' || !r.id) continue;
      const seq = seqOf(r);
      const g = this.gone.get(r.id);
      if (g !== undefined) {
        if (seq === null || seq <= g) continue;
        this.gone.delete(r.id);
      }
      const old = this.rows.get(r.id);
      const oldSeq = seqOf(old);
      if (oldSeq !== null && seq !== null && seq < oldSeq) continue;
      const j = JSON.stringify(r);
      if (this.json.get(r.id) === j) continue;
      if (old && (type === 'pin' || type === 'marker')) this.unindex(type, old);
      this.rows.set(r.id, r);
      this.type.set(r.id, type);
      this.json.set(r.id, j);
      this.ver.set(r.id, ++this.n);
      this.unseen.delete(r.id);
      if (type === 'pin' || type === 'marker') this.index(type, r);
      changed++;
    }
    return changed;
  }

  /**
   * Take a row out (a take out, a 404, a 410) and remember it as gone at `seq` (a 410's
   * `change_seq`), else at the last seq held. Answers whether a row was held.
   */
  remove(id: string, seq: number | null = null): boolean {
    const old = this.rows.get(id);
    const last = seqOf(old);
    const at = Math.max(seq ?? -1, last ?? -1, this.gone.get(id) ?? -1);
    this.gone.set(id, at);
    if (!old) return false;
    const t = this.type.get(id);
    if (t === 'pin' || t === 'marker') this.unindex(t, old);
    this.rows.delete(id);
    this.type.delete(id);
    this.json.delete(id);
    this.ver.delete(id);
    this.n++;
    return true;
  }

  /** Whether this id was taken out, and no newer row of it has come since. */
  isGone(id: string): boolean {
    return this.gone.has(id);
  }

  private index(type: 'pin' | 'marker', r: Row) {
    const m = linkId(r.map);
    if (!m) return;
    let s = this.byMap[type].get(m);
    if (!s) this.byMap[type].set(m, (s = new Set()));
    s.add(r.id);
  }

  private unindex(type: 'pin' | 'marker', r: Row) {
    const m = linkId(r.map);
    if (m) this.byMap[type].get(m)?.delete(r.id);
  }

  get(id: string): Row | undefined {
    return this.rows.get(id);
  }

  has(id: string): boolean {
    return this.rows.has(id);
  }

  typeOf(id: string): string | undefined {
    return this.type.get(id);
  }

  /** The store's own counter for a row: it moves on any change to that row's body (never keel's seq). */
  version(id: string): number {
    return this.ver.get(id) ?? 0;
  }

  ofType(type: string): Row[] {
    const out: Row[] = [];
    for (const [id, t] of this.type) if (t === type) out.push(this.rows.get(id)!);
    return out;
  }

  /** The Pins or Markers held whose `map` names this Map. */
  onMap(type: 'pin' | 'marker', mapId: string): Row[] {
    const s = this.byMap[type].get(mapId);
    return s ? [...s].map((id) => this.rows.get(id)!) : [];
  }

  /** The rows held that link to this id, in any field, each with its type. */
  linkingTo(id: string): { type: string; row: Row }[] {
    const out: { type: string; row: Row }[] = [];
    for (const [rid, row] of this.rows) {
      if (rid !== id && Object.values(row).some((v) => v === id || (Array.isArray(v) && v.includes(id)))) out.push({ type: this.type.get(rid)!, row });
    }
    return out;
  }

  get size(): number {
    return this.rows.size;
  }
}
