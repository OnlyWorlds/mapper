// The board's acts on regions and lines: one drawn, its outline changed, its name, kind, colour or opacity
// changed, one deleted, and each of these taken back or done again. They go through the board's own queue
// (work/board.ts), so they wait for its key and its PIN, and end when it ends, as every act there does.
//
// What an act writes is a difference between two states (core/outline-diff.ts), and its writes go in the
// order that file gives, which reads right after every one of them. Two roads:
//   - an act that only makes rows (one drawn, one put back) goes in atomic batches that never write over
//     anything: the Zone and up to 999 Markers first, the rest after;
//   - every other act goes write by write, each patch and delete tied to the seq just read (`If-Match`).
// Before an act touches what others may have changed, its rows are read again: an outline must be as it was
// when the change began, an undo must still stand. Moved, or refused half way: it stops, the outline is
// read again and shown, and what of it is in the world is said, and can be taken back.
//
// A lost answer is settled by a read, never by a guess: a write that landed is not sent twice, one that
// did not is sent again. When that read is lost too, or the server cannot answer now, the act waits, drawn
// as it will be, until Try again or the next act: nothing a person drew is dropped for a bad connection.
import { OwApiError, OwPreconditionFailedError } from '@onlyworlds/sdk';
import { elsewhereWords, NO_NAME, refusalWords, type NotDone, type UndoEntry } from '../core/board';
import { batchesOf, readBatch, type SaveItem } from '../core/draft-save';
import type { Outline, Shape } from '../core/outline';
import { difference, inverse, isEmpty, stands, unmoved, writes, zoneChanged, zoneMade, zoneRemoved, type Difference, type Write } from '../core/outline-diff';
import { partOf, partWords, type ZoneDraft } from '../core/outline-part';
import { readsAs } from '../core/put-back';
import { str, withoutUnknown } from '../core/rows';
import { seqOf } from '../core/store';
import type { Row } from '../core/types';
import { couldNotWords, halfWayWords, lostWords, NO_ZONE_NAME, partlyWords, PROGRESS_FROM, savedUnreadWords, savingWords, zoneBackAlreadyWords, zoneGoneWords, zoneMapGoneWords, type ZoneWhat } from '../core/zone-words';
import { KeyEnded, LostAnswer, type WriteClient } from '../net/write';
import { isGateway, type Act, type BoardWorld, type OpenDrawing } from './board';

/** What the board lends these acts of its own. */
export interface ZoneHost {
  readonly client: WriteClient;
  readonly world: BoardWorld;
  readonly busy: Set<string>;
  readonly ownSeq: Map<string, number>;
  /** The board takes acts now. */
  open(): boolean;
  /** Each opening of a board page: an act landing for an earlier one is not put on Undo. */
  opening(): number;
  /** A new act of the person's: what Undo had taken back can no longer be done again. */
  began(): void;
  enqueue(a: Act): void;
  /** The act waits for Try again, or for the next act. */
  wait(a: Act): void;
  say(text: string | null, retry?: boolean): void;
  trouble(e: unknown, name: string, notDone: NotDone): string;
  changed(): void;
  saved(): void;
  onUndo(e: UndoEntry): void;
  onRedo(e: UndoEntry): void;
}

/** How an act ended for the one who asked for it: `waits` keeps it, to be tried again. */
export type ZoneEnd = 'landed' | 'waits' | 'not';

interface Job {
  id: string;
  map: string;
  name: string;
  shape: Shape;
  what: ZoneWhat;
  notDone: NotDone;
  /** What is written now; an undo's is the act's own, turned round. */
  d: Difference;
  sends: Write[];
  done: Write[];
  /** What must hold of the rows as they are now, before anything is sent. */
  check: 'none' | 'seq' | 'outline' | 'stands' | 'whole';
  before: Outline | null;
  checked: boolean;
  /** Refused for how the rows are now: taking it back or doing it again would be refused too. */
  stale: boolean;
  /** It takes a region or a line away (a delete, or a drawing taken back). */
  deletes: boolean;
  /** The seq each row was last read or written at. */
  seqs: Map<string, number>;
  keys: Map<string, string>;
  /** The last send was not answered: it is looked for before it is sent again. */
  doubt: boolean;
  tries: number;
  /** Only makes rows, so it goes in batches. */
  batches: SaveItem[][] | null;
  batch: number;
  /** The entry the act stands for on Undo or Redo, and where it goes when it lands. */
  entry: UndoEntry;
  to: 'undo' | 'redo';
  /** Where an undo or a redo that wrote nothing goes back to. */
  from: 'undo' | 'redo' | null;
  opening: number;
  draft: ZoneDraft;
  act: Act;
  onEnd?: (end: ZoneEnd) => void;
}

/** Someone else's change met half way. */
class Moved extends Error {}
/** Stopped, with its words. */
class Stop extends Error {}

const isApi = (e: unknown, status: number, code?: string): e is OwApiError => e instanceof OwApiError && e.status === status && (code === undefined || e.code === code);
/** Whether a row is as it was but for its links to an element that left the world. */
function onlyLostLink(old: Row, now: Row, gone: string): boolean {
  const cut = (v: unknown) => (Array.isArray(v) ? v.filter((x) => x !== gone) : v === gone ? null : v);
  const said = (v: unknown) => JSON.stringify(v === undefined || v === '' || (Array.isArray(v) && !v.length) ? null : v);
  // The server's own marks move with the seq; a Pin's `element_type` goes with its `element_id`.
  const aside = new Set(['change_seq', 'updated_at', ...(old.element_id === gone ? ['element_type'] : [])]);
  return [...new Set([...Object.keys(old), ...Object.keys(now)])].every((k) => aside.has(k) || said(cut(old[k])) === said(now[k]));
}
const makesNothing = (d: Difference) => !d.create.length && !d.patch.length;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lost = (e: unknown) => e instanceof LostAnswer || isGateway(e) || isApi(e, 409, 'idempotency_in_flight');
/** The server could not take it now: the same act may go later. */
const passing = (e: unknown) => lost(e) || (e instanceof OwApiError && (e.status >= 500 || e.status === 429));

export class ZoneActs {
  /** The acts not yet landed, in order, drawn over what was read. */
  private jobs: Job[] = [];
  /** The rows that held a link to a Zone that left the world, as they were: the server has emptied those links. */
  private holders: { zone: string; rows: { type: string; row: Row }[] } | null = null;

  constructor(private readonly host: ZoneHost) {}

  /** The outlines being written, to draw as they will be. */
  get drafts(): readonly ZoneDraft[] {
    return this.jobs.map((j) => j.draft);
  }

  /** A Zone's row as it will be once what is queued on it lands. */
  rowNow(id: string): Row | null {
    let row = this.host.world.store.get(id) ?? null;
    for (const j of this.jobs) {
      if (j.id !== id) continue;
      row = j.d.create.find((r) => r.id === id) ?? row;
      for (const p of j.d.patch) if (row && p.id === id) row = { ...row, ...p.to };
    }
    return row;
  }

  /** An outline, a drawing or a delete is under way on it: it takes no other act until that ends. */
  held(id: string): boolean {
    return this.jobs.some((j) => j.id === id && j.check !== 'seq');
  }

  /** Something of this one is not in the world yet, and waits for Try again. */
  waiting(id: string): boolean {
    return this.jobs.some((j) => j.id === id && j.act.unsettled);
  }

  /** The ones whose drawing, outline or delete has not landed. */
  get saving(): string[] {
    return this.jobs.filter((j) => j.check !== 'seq').map((j) => j.id);
  }

  /** A drawing or an outline sent and not landed, which the end of a sign-in names by itself. */
  private get makings(): Job[] {
    return this.jobs.filter((j) => !j.from && (j.what === 'drawing' || j.what === 'outline') && j.done.length < j.sends.length);
  }

  named(): Set<Act> {
    return new Set(this.makings.map((j) => j.act));
  }

  /** What of regions and lines goes when nothing more is sent: what is in hand on the map, then what was on its way. */
  lostWords(drawing: OpenDrawing | null): string[] {
    return [...new Set([
      ...(drawing ? [lostWords(drawing.what, drawing.shape, drawing.name ?? null)] : []),
      ...this.makings.map((j) => lostWords(j.what as 'drawing' | 'outline', j.shape, j.name, j.done.length > 0)),
    ])];
  }

  /** The line said while a long act runs (one that takes many requests), or null. */
  get savingLine(): string | null {
    const j = this.jobs.find((x) => x.sends.length > PROGRESS_FROM && !x.act.unsettled && (!x.batches || x.batches.length > 1));
    return j ? savingWords(j.deletes, j.what, j.shape, j.done.length, j.sends.length) : null;
  }

  // ---- the acts

  /** One drawn: its Zone and its Markers, all of them or none. Answers whether the act was taken. */
  draw(o: Outline, fields: Record<string, unknown>, onEnd?: (end: ZoneEnd) => void): boolean {
    const d = zoneMade(fields, o);
    const name = String(fields.name ?? '') || NO_ZONE_NAME[o.shape];
    return this.start({ id: o.zone, map: o.map, name, shape: o.shape, what: 'drawing', notDone: 'saved', check: 'none', d, onEnd });
  }

  /** An outline changed: from the state the change began at to the state it ended at. */
  outline(before: Outline, after: Outline): boolean {
    const d = difference(before, after);
    if (isEmpty(d)) return false;
    return this.start({ id: before.zone, map: before.map, name: this.nameOf(before.zone, after.shape), shape: after.shape, what: 'outline', notDone: 'saved', check: 'outline', before, d });
  }

  /** The Zone's own fields, one at a time: its name, its kind, its colour or its opacity. */
  fields(id: string, map: string, fields: Record<string, unknown>, what: ZoneWhat): boolean {
    const row = this.rowNow(id);
    if (!row || this.held(id)) return false;
    const d = zoneChanged(row, fields);
    if (isEmpty(d)) return false;
    const shape: Shape = row.shape === 'line' ? 'line' : 'polygon';
    return this.start({ id, map, name: str(row, 'name') ?? NO_ZONE_NAME[shape], shape, what, notDone: 'saved', check: 'seq', d });
  }

  /** A delete asked about and confirmed: `asked` is what the question counted (`toRemove`). */
  remove(id: string, map: string, asked: Difference): boolean {
    const row = this.host.world.store.get(id);
    if (!row || isEmpty(asked)) return false;
    const shape: Shape = row.shape === 'line' ? 'line' : 'polygon';
    return this.start({ id, map, name: this.nameOf(id, shape), shape, what: 'deleting', notDone: 'deleted', check: 'whole', d: asked });
  }

  /** Take an act back; it can then be done again. */
  undo(e: UndoEntry): void {
    this.turn(e, 'redo', 'undo');
  }

  redo(e: UndoEntry): void {
    this.turn(e, 'undo', 'redo');
  }

  private turn(e: UndoEntry, to: 'undo' | 'redo', from: 'undo' | 'redo'): void {
    const z = e.zone!;
    const d = from === 'undo' ? inverse(z.d) : z.d;
    this.start({ id: e.pin, map: z.map, name: e.name, shape: z.shape, what: z.what, notDone: from === 'undo' ? 'undone' : 'saved', check: 'stands', d, entry: e, to, from });
  }

  private nameOf(id: string, shape: Shape): string {
    return str(this.rowNow(id), 'name') ?? NO_ZONE_NAME[shape];
  }

  private start(o: Pick<Job, 'id' | 'map' | 'name' | 'shape' | 'what' | 'notDone' | 'check' | 'd'> & Partial<Pick<Job, 'before' | 'entry' | 'to' | 'from' | 'onEnd'>>): boolean {
    const { host } = this;
    // An act may follow a field's change still on its way: it is sent after it, on what that one leaves.
    if (!host.open() || this.held(o.id)) return false;
    if (!o.from) host.began();
    const sends = writes(o.d);
    const makes = !o.d.patch.length && !o.d.remove.length;
    const j: Job = {
      ...o, sends, done: [], before: o.before ?? null, checked: false, stale: false, deletes: o.d.remove.some((r) => r.type === 'marker') && makesNothing(o.d), seqs: new Map(), keys: new Map(), doubt: false, tries: 0,
      batches: makes ? batchesOf(o.d.create.map(({ type, ...element }) => ({ type: type as string, element: element as SaveItem['element'] }))) : null, batch: 0,
      entry: o.entry ?? { act: 'zone', pin: o.id, name: o.name || NO_NAME, zone: { what: o.what, map: o.map, shape: o.shape, d: o.d } },
      to: o.to ?? 'undo', from: o.from ?? null, opening: host.opening(), draft: { zone: o.id, map: o.map, d: o.d }, act: null as unknown as Act,
    };
    j.act = {
      pin: o.id, name: o.name, notDone: o.notDone, run: () => this.run(j), drop: () => this.close(j, 'not'),
      more: () => j.done.length < j.sends.length,
      waits: () => j.onEnd?.('waits'),
    };
    this.jobs.push(j);
    host.busy.add(o.id);
    host.say(null);
    host.enqueue(j.act);
    return true;
  }

  /** The act is over: nothing of it is drawn as coming any more. */
  private close(j: Job, end: 'landed' | 'not'): void {
    this.jobs = this.jobs.filter((x) => x !== j);
    if (!this.jobs.some((x) => x.id === j.id)) this.host.busy.delete(j.id);
    // What was written before it was dropped can still be taken back.
    if (end === 'not') this.keepPart(j);
    this.host.changed();
    j.onEnd?.(end);
  }

  private keepPart(j: Job): void {
    if (j.opening !== this.host.opening()) return;
    if (!j.done.length) {
      if (j.from && !j.stale) this.put(j.from, j.entry);
      return;
    }
    const part = partOf(j.d, j.done);
    const d = j.from === 'undo' ? inverse(part) : part;
    this.put(j.to, { ...j.entry, zone: { ...j.entry.zone!, d } });
  }

  private put(on: 'undo' | 'redo', e: UndoEntry): void {
    if (on === 'undo') this.host.onUndo(e);
    else this.host.onRedo(e);
  }

  // ---- one act, run (and run again, from where it stands)

  private async run(j: Job): Promise<void> {
    j.act.unsettled = false;
    try {
      if (!j.checked) {
        if (!(await this.checks(j))) return;
        j.checked = true;
      }
      if (j.batches) await this.sendBatches(j, j.batches);
      else await this.sendRows(j);
    } catch (e) {
      return this.stopped(j, e);
    }
    await this.readHolders();
    this.host.saved();
    if (j.opening === this.host.opening()) this.put(j.to, j.entry);
    this.close(j, 'landed');
  }

  /** The act met something: it waits, or it ends here with its words. (`trouble` throws where the PIN is asked: the board holds the act.) */
  private async stopped(j: Job, e: unknown): Promise<void> {
    const { host } = this;
    const part = () => partWords(j.sends, j.done);
    if (e instanceof Moved) {
      const zone = await this.readAgain(j);
      host.say(zone === 'gone' ? partlyWords(zoneGoneWords(j.name), part()) : j.done.length ? halfWayWords(j.name, part()) : elsewhereWords(j.name, j.notDone));
      j.stale = true;
      return this.close(j, 'not');
    }
    if (e instanceof Stop) {
      host.say(partlyWords(e.message, part()));
      return this.close(j, 'not');
    }
    const refusedKey = host.client.minted && isApi(e, 401) && e.param !== 'API-Pin';
    if (passing(e) || refusedKey) {
      const allIn = !!j.batches && j.batch >= j.batches.length;
      const words = allIn ? savedUnreadWords(j.shape) : lost(e) ? couldNotWords(j.deletes, j.shape) : host.trouble(e, j.name, j.notDone);
      j.tries = 0;
      host.say(allIn ? words : partlyWords(words, part()), true);
      host.wait(j.act);
      host.changed();
      return j.onEnd?.('waits');
    }
    const mapGone = isApi(e, 400, 'invalid_link') && e.param === 'map';
    const words = mapGone ? zoneMapGoneWords(j.name) : host.trouble(e, j.name, j.notDone);
    if (j.done.length && !(e instanceof KeyEnded)) await this.readAgain(j);
    host.say(partlyWords(words, part()));
    this.close(j, 'not');
  }

  // ---- reading

  /** The Zone and all its Markers on every map, as the world has them now; the store learns them. */
  private async read(j: Job, markers = true): Promise<{ zone: Row | null; markers: Row[] }> {
    const { client, world } = this.host;
    let zone: Row | null;
    try {
      zone = await client.get('zone', j.id);
    } catch (e) {
      if (!isApi(e, 404) && !isApi(e, 410)) throw e;
      zone = null;
    }
    const rows = markers ? await client.list('marker', { zone: j.id }) : [];
    const { store } = world;
    if (zone) store.put('zone', [zone]);
    else store.remove(j.id);
    if (markers) {
      const now = new Set(rows.map((r) => r.id));
      for (const m of store.ofType('marker')) if (m.zone === j.id && !now.has(m.id)) store.remove(m.id);
      store.put('marker', rows);
    }
    j.seqs.clear();
    for (const r of zone ? [zone, ...rows] : rows) {
      const seq = seqOf(r);
      if (seq !== null) j.seqs.set(r.id, seq);
    }
    return { zone, markers: rows };
  }

  /** After a stop: the outline as it is now, for the map to show. A read that fails leaves what is held. */
  private async readAgain(j: Job): Promise<'gone' | 'read' | 'unread'> {
    try {
      const { zone } = await this.read(j);
      if (!zone) {
        this.zoneGone(j.id);
        await this.readHolders();
      }
      return zone ? 'read' : 'gone';
    } catch {
      return 'unread';
    }
  }

  /** Whether the act still stands on the rows as they are now; when it does not, it is said and ended. */
  private async checks(j: Job): Promise<boolean> {
    if (j.check === 'none') return true;
    const { store } = this.host.world;
    const no = (words: string) => {
      this.host.say(words);
      j.stale = true;
      this.close(j, 'not');
      return false;
    };
    if (j.check === 'seq') {
      const row = store.get(j.id);
      if (!row) return no(zoneGoneWords(j.name));
      const seq = seqOf(row);
      if (seq === null) return no(refusalWords(j.name, j.notDone, 'version'));
      j.seqs.set(j.id, seq);
      return stands([row], j.d) || no(elsewhereWords(j.name, j.notDone));
    }
    // An act on the Zone's own fields alone asks nothing of its Markers.
    const own = j.d.patch.length > 0 && [...j.d.create, ...j.d.remove].length === 0 && j.d.patch.every((p) => p.type === 'zone');
    const { zone, markers } = await this.read(j, !(own && j.check === 'stands'));
    const rows = zone ? [zone, ...markers] : markers;
    const back = j.batches !== null;
    if (!zone && !(back && j.d.create.some((r) => r.id === j.id))) {
      this.zoneGone(j.id);
      await this.readHolders();
      return no(zoneGoneWords(j.name));
    }
    if (j.check === 'outline') return unmoved(j.before!, zone, markers) || no(elsewhereWords(j.name, j.notDone));
    if (back && zone && j.d.create.some((r) => r.id === j.id)) return no(zoneBackAlreadyWords(j.name));
    if (j.check === 'whole') {
      // What goes is what the question counted: a point added since is not taken with it. The Zone's own fields
      // may have moved on by this page's changes, sent since the question: those are no one else's, and an undo
      // brings back the last of them.
      const now = zoneRemoved(zone!, markers, j.map).difference;
      const ours = seqOf(zone) === this.host.ownSeq.get(j.id);
      const last = now.remove.find((r) => r.id === j.id);
      if (ours && last) this.take(j, { ...j.d, remove: j.d.remove.map((r) => (r.id === j.id ? last : r)) });
      const asked = new Set(j.d.remove.map((r) => r.id));
      if (now.remove.length !== asked.size || now.remove.some((r) => !asked.has(r.id))) return no(elsewhereWords(j.name, j.notDone));
    }
    return stands(rows, j.d) || no(elsewhereWords(j.name, j.notDone));
  }

  /** The act is this difference from here on: what it sends, what is drawn, what Undo takes back. */
  private take(j: Job, d: Difference): void {
    j.d = d;
    j.sends = writes(d);
    j.draft = { ...j.draft, d };
    j.entry = { ...j.entry, zone: { ...j.entry.zone!, d } };
  }

  // ---- writing, row by row

  private async sendRows(j: Job): Promise<void> {
    while (j.done.length < j.sends.length) {
      const w = j.sends[j.done.length];
      if (j.doubt) {
        const row = await this.look(w);
        j.doubt = false;
        const how = this.landed(j, w, row);
        if (how === 'moved') throw new Moved();
        if (how === 'landed') {
          this.took(j, w, row);
          continue;
        }
      }
      let row: Row | null;
      try {
        row = await this.send(j, w);
      } catch (e) {
        if (e instanceof OwPreconditionFailedError || (w.op !== 'create' && (isApi(e, 404) || isApi(e, 410)))) throw new Moved();
        if (w.op === 'create' && isApi(e, 422) && this.without(j, w.type, w.id, e.param)) continue;
        // An id already there: this act's own row from a lost answer, or another hand's.
        if (isApi(e, 409, 'id_conflict') || isApi(e, 409, 'idempotency_error')) {
          if (j.tries++) throw new Moved();
          j.doubt = true;
          continue;
        }
        if (!passing(e)) throw e;
        j.doubt = true;
        if (!lost(e) || j.tries++ >= 2) throw e;
        if (isApi(e, 409)) await sleep(1000);
        continue;
      }
      j.tries = 0;
      this.took(j, w, row);
    }
  }

  /**
   * A row to be made again held a key this page does not know, and the server will not take it: it goes
   * without that key (nothing was written), here and in what Undo and Redo hold. False for any other refusal.
   */
  private without(j: Job, type: string, id: string, param: unknown): boolean {
    const row = j.d.create.find((r) => r.id === id);
    if (!row || !withoutUnknown(type, row, param)) return false;
    const cut = (rows: readonly Row[]) => rows.map((r) => (r.id === id ? ((withoutUnknown(type, r, param) ?? r) as Row) : r));
    const less = (d: Difference): Difference => ({ ...d, create: cut(d.create), remove: cut(d.remove) });
    j.d = less(j.d);
    j.sends = writes(j.d);
    j.draft = { ...j.draft, d: j.d };
    j.entry = { ...j.entry, zone: { ...j.entry.zone!, d: less(j.entry.zone!.d) } };
    j.keys.delete(id);
    j.batches?.forEach((b, i) => (j.batches![i] = b.map((it) => (it.element.id === id ? { ...it, element: cut([it.element as Row])[0] as SaveItem['element'] } : it))));
    return true;
  }

  private send(j: Job, w: Write): Promise<Row | null> {
    const { client } = this.host;
    if (w.op === 'create') {
      const key = j.keys.get(w.id) ?? crypto.randomUUID();
      j.keys.set(w.id, key);
      return client.create(w.type, w.body, key);
    }
    const seq = j.seqs.get(w.id);
    if (seq === undefined) return Promise.reject(new Stop(refusalWords(j.name, j.notDone, 'version')));
    if (w.op === 'patch') return client.patch(w.type, w.id, w.fields, seq);
    return client.delete(w.type, w.id, seq).then(() => null);
  }

  /** One row as it is now, or null when it is not there. */
  private async look(w: Write): Promise<Row | null> {
    try {
      return await this.host.client.get(w.type, w.id);
    } catch (e) {
      if (isApi(e, 404) || isApi(e, 410)) return null;
      throw e;
    }
  }

  private landed(j: Job, w: Write, row: Row | null): 'landed' | 'not' | 'moved' {
    if (w.op === 'create') return !row ? 'not' : readsAs(row, w.body) ? 'landed' : 'moved';
    if (!row) return w.op === 'delete' ? 'landed' : 'moved';
    if (w.op === 'patch' && Object.entries(w.fields).every(([k, v]) => (row[k] ?? null) === (v ?? null))) return 'landed';
    return seqOf(row) === j.seqs.get(w.id) ? 'not' : 'moved';
  }

  /** One write landed: the store and the counts learn it. */
  private took(j: Job, w: Write, row: Row | null): void {
    const { store } = this.host.world;
    j.done.push(w);
    if (w.op === 'delete') {
      store.remove(w.id);
      this.count(w.type, -1);
      if (w.type === 'zone') this.zoneGone(w.id);
    } else if (row) {
      store.put(w.type, [row]);
      this.keepSeq(j, row, w.type);
      if (w.op === 'create') this.made(w.type, row);
      else if (w.type === 'zone') this.forget(w.id);
    }
    this.host.changed();
  }

  private keepSeq(j: Job, row: Row, type: string): void {
    const seq = seqOf(row);
    if (seq === null) return;
    j.seqs.set(row.id, seq);
    // An act of another kind on the same element (a link it holds) is taken back on the seq of the board's last write.
    if (type === 'zone') this.host.ownSeq.set(row.id, seq);
  }

  // ---- writing, in batches

  private async sendBatches(j: Job, batches: SaveItem[][]): Promise<void> {
    const { client } = this.host;
    while (j.batch < batches.length) {
      let left = batches[j.batch];
      if (j.doubt) {
        const here = await this.present(left);
        j.doubt = false;
        left = left.filter((i) => !here.has(i.element.id));
      }
      if (left.length) {
        let answer;
        try {
          answer = await client.createAll(left);
        } catch (e) {
          if (!passing(e)) throw e;
          j.doubt = true;
          if (!lost(e) || j.tries++ >= 2) throw e;
          continue;
        }
        const got = readBatch(left, answer);
        if (got.is === 'refused') {
          const why = got.error;
          if (got.item && this.without(j, got.item.type, got.item.element.id, why?.param)) continue;
          if (why?.code === 'invalid_link' && why.param === 'map') throw new Stop(zoneMapGoneWords(j.name));
          throw new Stop(refusalWords(j.name, j.notDone, 'change'));
        }
        if (got.is === 'held') {
          // Nothing was written: these ids are held. Ours, from an answer that was lost, are done; the rest goes again.
          const here = await this.present(got.held);
          if (got.held.some((i) => !here.has(i.element.id) || !readsAs(here.get(i.element.id)!, i.element))) throw new Stop(zoneBackAlreadyWords(j.name));
          if (j.tries++ >= 4) throw new Stop(refusalWords(j.name, j.notDone, 'change'));
          j.doubt = true;
          continue;
        }
      }
      const ids = new Set(batches[j.batch].map((i) => i.element.id));
      j.done.push(...j.sends.filter((w) => ids.has(w.id)));
      j.batch++;
      j.tries = 0;
      this.host.changed();
    }
    // A batch's answer carries no seq, and only a row that has one can be changed: the rows are read back.
    const { zone, markers } = await this.read(j);
    if (!zone) throw new Moved();
    const mine = new Set(j.sends.map((w) => w.id));
    for (const r of [zone, ...markers]) {
      if (!mine.has(r.id)) continue;
      const type = r === zone ? 'zone' : 'marker';
      this.keepSeq(j, r, type);
      this.made(type, r);
    }
  }

  /** Which of these rows the world holds, each as it is now. */
  private async present(items: readonly SaveItem[]): Promise<Map<string, Row>> {
    const out = new Map<string, Row>();
    for (const type of ['zone', 'marker']) {
      const ids = items.filter((i) => i.type === type).map((i) => i.element.id);
      if (ids.length) for (const r of await this.host.client.byIds(type, ids)) out.set(r.id, r);
    }
    return out;
  }

  // ---- what the page's lists and counts learn

  private count(type: string, by: number): void {
    const types = this.host.world.meta.counts?.types;
    if (types && typeof types[type] === 'number') types[type] = Math.max(0, (types[type] as number) + by);
  }

  private made(type: string, row: Row): void {
    this.count(type, 1);
    if (type !== 'zone') return;
    this.forget(row.id);
    const list = this.host.world.lists?.get('zone');
    if (list && !list.some((r) => r.id === row.id)) list.push(row);
  }

  /** The element page read this one before: it reads it again. The elements list says it as it is now. */
  private forget(id: string): void {
    const { elements, lists, store } = this.host.world;
    for (const k of [...elements.keys()]) if (k.endsWith(`:${id}`)) elements.delete(k);
    const list = lists?.get('zone');
    const i = list?.findIndex((r) => r.id === id) ?? -1;
    const row = store.get(id);
    if (list && i >= 0 && row) list[i] = row;
  }

  private zoneGone(id: string): void {
    const { store, lists } = this.host.world;
    const rows = store.linkingTo(id).filter((r) => r.type !== 'marker');
    if (rows.length) this.holders = { zone: id, rows };
    store.remove(id);
    this.forget(id);
    this.host.ownSeq.delete(id);
    const list = lists?.get('zone');
    const i = list?.findIndex((r) => r.id === id) ?? -1;
    if (list && i >= 0) list.splice(i, 1);
  }

  /**
   * The server empties every link to a Zone it deletes, and each row that held one has a new seq by it. They
   * are read again, or the next change to one would be refused as somebody else's. Where the emptied link is
   * all that changed, the board's own last write on that row still counts as its last. A read that fails
   * leaves them as they were: the change after it is refused, never written over anything.
   */
  private async readHolders(): Promise<void> {
    const h = this.holders;
    this.holders = null;
    if (!h) return;
    const { client, world, ownSeq } = this.host;
    try {
      for (const type of new Set(h.rows.map((r) => r.type))) {
        const was = new Map(h.rows.filter((r) => r.type === type).map((r) => [r.row.id, r.row]));
        for (const row of await client.byIds(type, [...was.keys()])) {
          const old = was.get(row.id);
          const seq = seqOf(row);
          world.store.put(type, [row]);
          if (old && seq !== null && ownSeq.get(row.id) === seqOf(old) && onlyLostLink(old, row, h.zone)) ownSeq.set(row.id, seq);
        }
      }
    } catch {
      /* not read: see above */
    }
  }
}
