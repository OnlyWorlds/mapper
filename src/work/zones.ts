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
//
// Between any two steps somebody else may have been there, or a write of this page's may land late. So:
//   - a write refused for its seq is this page's own when the same one went unanswered before and the row
//     holds what it wrote; a row made again on a second send is looked for, since the server repeats its first
//     answer for a row deleted since;
//   - an act that waited reads its outline again before it puts another point in;
//   - a Zone goes only when no point and no link is left on it but those the act was to take: asked again
//     right before its own delete, with no wait between the two;
//   - that delete, sent and unheard with something of theirs on the Zone since, is taken back by a write to the
//     Zone: it moves the seq the delete is tied to;
//   - what was made in batches is held row by row against a last read before it counts as saved.
import { OwApiError, OwPreconditionFailedError } from '@onlyworlds/sdk';
import { elsewhereWords, NO_NAME, refusalWords, type NotDone, type UndoEntry } from '../core/board';
import { batchesOf, readBatch, type SaveItem } from '../core/draft-save';
import { readOutline, sameOutline, type Outline, type Shape } from '../core/outline';
import { difference, inverse, isEmpty, stands, unmoved, writes, zoneChanged, zoneMade, zoneRemoved, ZONE_DATES, type Difference, type Write } from '../core/outline-diff';
import { goneWords, partOf, partWords, restOf, type ZoneDraft } from '../core/outline-part';
import { readsAs } from '../core/put-back';
import { linkId, str, withoutUnknown } from '../core/rows';
import { seqOf } from '../core/store';
import type { Row } from '../core/types';
import { couldNotWords, deletedUnderWords, halfWayWords, keptBackWords, lostWords, mayStillGoWords, NO_ZONE_NAME, partlyWords, PROGRESS_FROM, savedUnreadWords, savingWords, zoneBackAlreadyWords, zoneBackWords, zoneChangedSinceWords, zoneGoneWords, zoneLinkedWords, withItWords, zoneMapGoneWords, zoneOnNoMapWords, type Doing, type ZoneWhat } from '../core/zone-words';
import { KeyEnded, LostAnswer, type WriteClient } from '../net/write';
import { goneSeq, isGateway, type Act, type BoardWorld, type OpenDrawing } from './board';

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
  /** `good`: it says what was done, not what went wrong. */
  say(text: string | null, retry?: boolean, good?: boolean): void;
  trouble(e: unknown, name: string, notDone: NotDone): string;
  changed(): void;
  saved(): void;
  onUndo(e: UndoEntry): void;
  /** An entry that says nothing any more leaves Undo. */
  offUndo(e: UndoEntry): void;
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
  /** Writes that went unanswered once: a later refusal or answer may be the first send's doing. */
  unheard: Set<string>;
  /** It waited (for the server, the PIN or a Try again), so others have had time to change its outline. */
  waited: boolean;
  /** How often it has. */
  stops: number;
  /** The Zone and its Markers as they were at the check, and as each write since has left them. */
  rows: Map<string, Row> | null;
  /** Ids made again here: the seq of the deletion each had before the send (null: none), to tell a later one from it. */
  tombs: Map<string, number | null>;
  /** The elements that link to the Zone and may lose that link with it: those the question counted. Null: it was not asked. */
  links: ReadonlySet<string> | null;
  /** Links from the Zone to elements gone since, left out where it was put back. */
  cut: number;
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
  /** How it ended; `whole`: refused with nothing of it in the world and nobody else's change met, so it can be handed back as it was. */
  onEnd?: (end: ZoneEnd, whole: boolean) => void;
  /** Changes to the same fields' row that were on their way when this one was made, and did not get there: it was made on what they would have left. */
  onto: Job[];
  /** Why it was not saved, as it was said. */
  why: string | null;
  /** It met somebody else's change, or a row it can never be done on. */
  met: boolean;
  /** The Zone's delete was out and unheard, and can land no more. */
  heldBack: boolean;
  /** The Zone's delete landed with this of theirs on it. */
  under: Held | null;
  /** Points of a first try, on no region since its Zone went: this act made them anew, and takes them out once it is in. */
  loose: Row[];
}

/** Someone else's change met half way. */
class Moved extends Error {}
/** Theirs stands on the Zone that was to go: the rest could not be done at another press either. */
class Held extends Moved {
  constructor(readonly points: readonly string[], readonly links: readonly { name: string }[]) {
    super();
  }
}
/** Stopped for good, with its words: taking it back or doing it again would be refused too. */
class Stop extends Error {}
/** An answer that is not the server's own: what became of the batch is not known. */
class Unread extends Error {}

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
const lost = (e: unknown) => e instanceof LostAnswer || e instanceof Unread || e instanceof SyntaxError || isGateway(e) || isApi(e, 409, 'idempotency_in_flight');
/** Refused for what it says, not for who asks or when: the same act would be refused again. */
const forGood = (e: unknown) => e instanceof OwApiError && e.status >= 400 && e.status < 500 && ![401, 403, 408, 429].includes(e.status);
const nameOfWrite = (w: Pick<Write, 'op' | 'id'>) => `${w.op} ${w.id}`;
/** The server could not take it now: the same act may go later. */
const passing = (e: unknown) => lost(e) || (e instanceof OwApiError && (e.status >= 500 || e.status === 429));

export class ZoneActs {
  /** The acts not yet landed, in order, drawn over what was read. */
  private jobs: Job[] = [];
  /** The rows that held a link to a Zone that left the world, as they were: the server has emptied those links. */
  private holders: { zone: string; rows: { type: string; row: Row }[] } | null = null;
  /** Drawings refused after their first batch was in, by Zone: the Zone's seq then, and what Undo holds of it. */
  private readonly halves = new Map<string, { seq: number; entry: UndoEntry | null }>();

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

  /** What of regions and lines goes when nothing more is sent: what is in hand on the map or kept for one, then what was on its way. */
  lostWords(inHand: readonly OpenDrawing[]): string[] {
    return [...new Set([
      ...inHand.map((d) => lostWords(d.what, d.shape, d.name ?? null)),
      ...this.makings.map((j) => lostWords(j.what as 'drawing' | 'outline', j.shape, j.name, j.doubt ? 'unsure' : j.done.length ? 'part' : 'not')),
    ])];
  }

  /** The line said while a long act runs (one that takes many requests), or null. */
  get savingLine(): string | null {
    const j = this.jobs.find((x) => x.sends.length > PROGRESS_FROM && !x.act.unsettled && (!x.batches || x.batches.length > 1));
    return j ? savingWords(j.deletes, j.what, j.shape, j.done.length, j.sends.length) : null;
  }

  // ---- the acts

  /** One drawn: its Zone and its Markers, all of them or none. Answers whether the act was taken. */
  draw(o: Outline, fields: Record<string, unknown>, onEnd?: (end: ZoneEnd, whole: boolean) => void): boolean {
    const d = zoneMade(fields, o);
    const name = String(fields.name ?? '') || NO_ZONE_NAME[o.shape];
    return this.start({ id: o.zone, map: o.map, name, shape: o.shape, what: 'drawing', notDone: 'saved', check: 'none', d, onEnd });
  }

  /** An outline changed: from the state the change began at to the state it ended at. */
  outline(before: Outline, after: Outline, onEnd?: (end: ZoneEnd, whole: boolean) => void): boolean {
    const d = difference(before, after);
    if (isEmpty(d)) return false;
    return this.start({ id: before.zone, map: before.map, name: this.nameOf(before.zone, after.shape), shape: after.shape, what: 'outline', notDone: 'saved', check: 'outline', before, d, onEnd });
  }

  /** The Zone's own fields, one at a time: its name, its kind, its colour, its opacity, or its two dates. */
  fields(id: string, map: string, fields: Record<string, unknown>, what: ZoneWhat): boolean {
    const row = this.rowNow(id);
    if (!row || this.held(id)) return false;
    const d = zoneChanged(row, fields, what === 'dates' ? ZONE_DATES : []);
    if (isEmpty(d)) return false;
    const shape: Shape = row.shape === 'line' ? 'line' : 'polygon';
    return this.start({ id, map, name: str(row, 'name') ?? NO_ZONE_NAME[shape], shape, what, notDone: 'saved', check: 'seq', d });
  }

  /**
   * A delete asked about and confirmed: `asked` is what the question counted, `links` the elements it named as
   * linking to it. With those given, a link put there since stops the delete, as a point added since does.
   */
  remove(id: string, map: string, asked: Difference, links?: readonly string[]): boolean {
    const row = this.host.world.store.get(id);
    if (!row || isEmpty(asked)) return false;
    const shape: Shape = row.shape === 'line' ? 'line' : 'polygon';
    return this.start({ id, map, name: this.nameOf(id, shape), shape, what: 'deleting', notDone: 'deleted', check: 'whole', d: asked, links: links ? new Set(links) : null });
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
    this.start({ id: e.pin, map: z.map, name: e.name, shape: z.shape, what: z.what, notDone: from === 'undo' ? 'undone' : z.what === 'deleting' ? 'deleted' : 'saved', check: 'stands', d, entry: e, to, from, links: new Set() });
  }

  private nameOf(id: string, shape: Shape): string {
    return str(this.rowNow(id), 'name') ?? NO_ZONE_NAME[shape];
  }

  private start(o: Pick<Job, 'id' | 'map' | 'name' | 'shape' | 'what' | 'notDone' | 'check' | 'd'> & Partial<Pick<Job, 'before' | 'entry' | 'to' | 'from' | 'onEnd' | 'links'>>): boolean {
    const { host } = this;
    // An act may follow a field's change still on its way: it is sent after it, on what that one leaves.
    if (!host.open() || this.held(o.id)) return false;
    if (!o.from) host.began();
    const sends = writes(o.d);
    const makes = !o.d.patch.length && !o.d.remove.length;
    const j: Job = {
      ...o, sends, done: [], before: o.before ?? null, checked: false, stale: false, deletes: o.d.remove.some((r) => r.type === 'marker') && makesNothing(o.d), seqs: new Map(), keys: new Map(), doubt: false, tries: 0,
      onto: [], why: null, unheard: new Set(), waited: false, stops: 0, rows: null, tombs: new Map(), links: o.links ?? null, cut: 0, met: false, heldBack: false, under: null, loose: [],
      batches: makes ? batchesOf(o.d.create.map(({ type, ...element }) => ({ type: type as string, element: element as SaveItem['element'] }))) : null, batch: 0,
      entry: o.entry ?? { act: 'zone', pin: o.id, name: o.name || NO_NAME, zone: { what: o.what, map: o.map, shape: o.shape, d: o.d } },
      to: o.to ?? 'undo', from: o.from ?? null, opening: host.opening(), draft: { zone: o.id, map: o.map, d: o.d }, act: null as unknown as Act,
    };
    j.act = {
      pin: o.id, name: o.name, notDone: o.notDone, run: () => this.run(j), drop: () => this.close(j, 'not'),
      more: () => j.done.length < j.sends.length,
      waits: () => j.onEnd?.('waits', false),
      mayBeIn: () => j.done.length > 0 || j.doubt || j.unheard.size > 0,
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
    if (end === 'not' && !j.done.length) for (const x of this.jobs) if (x.id === j.id) x.onto.push(j);
    if (!this.jobs.some((x) => x.id === j.id)) this.host.busy.delete(j.id);
    // What was written before it was dropped can still be taken back.
    if (end === 'not') this.keepPart(j);
    this.host.changed();
    j.onEnd?.(end, end === 'not' && !j.met && !j.act.mayBeIn!());
  }

  private keepPart(j: Job): void {
    if (j.opening !== this.host.opening()) return;
    // An entry holds the act as it was done: an undo's writes are that, turned round.
    const entry = (d: Difference): UndoEntry => ({ ...j.entry, zone: { ...j.entry.zone!, d: j.from === 'undo' ? inverse(d) : d } });
    const { done } = j;
    if (done.length) {
      const part = entry(partOf(j.d, done));
      this.put(j.to, part);
      const half = this.halves.get(j.id);
      if (half && !j.from) half.entry = part;
    }
    // What an undo or a redo did not get to goes back where it came from, unless it could never be done.
    if (j.from && !j.stale) this.put(j.from, done.length ? entry(restOf(j.d, done)) : j.entry);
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
      } else if (j.waited) await this.checkAgain(j);
      const waited = j.waited || j.stops > 0;
      j.waited = false;
      if (j.batches) await this.sendBatches(j, j.batches);
      else await this.sendRows(j);
      if ((j.batches || j.unheard.size || waited) && !(await this.readBack(j))) return;
    } catch (e) {
      return this.stopped(j, e);
    }
    await this.readHolders();
    this.host.saved();
    const here = j.opening === this.host.opening();
    const half = this.halves.get(j.id);
    if (half?.entry) this.host.offUndo(half.entry);
    this.halves.delete(j.id);
    if (here && !j.stale) this.put(j.to, j.entry);
    if (here && j.from === 'undo' && j.d.create.some((r) => r.id === j.id)) this.sayBack(j);
    if (j.under) await this.sayUnder(j, j.under);
    this.close(j, 'landed');
    await this.takeLoose(j);
  }

  /** Its delete landed under what somebody had put on it: a point of theirs is said to be in the world only where it is. */
  private async sayUnder(j: Job, under: Held): Promise<void> {
    const points = under.points.length ? await this.host.client.byIds('marker', [...under.points]).then((rows) => rows.length, () => under.points.length) : 0;
    this.host.say(deletedUnderWords(j.name, points, under.links));
  }

  /** The points a first try left on no region, as this page wrote them, go; one that somebody has changed since stays. */
  private async takeLoose(j: Job): Promise<void> {
    try {
      for (const r of j.loose) {
        const seq = seqOf(r);
        if (seq === null) continue;
        const gone = await this.host.client.delete('marker', r.id, seq).then(() => true, (e) => {
          if (!(e instanceof OwPreconditionFailedError)) throw e;
          return false;
        });
        if (gone) this.host.world.store.remove(r.id);
      }
    } catch {
      /* they stay where they were: in the world, on no region */
    }
  }

  /** A deleted region put back by Undo: what did not come with it is said. */
  private sayBack(j: Job): void {
    const { links, by } = j.entry.zone!;
    const now = this.host.world.store.get(j.id);
    const words = zoneBackWords(j.name, { yours: by !== undefined && (now?.created_by ?? null) !== (by ?? null), links: links ?? 0, cut: j.cut });
    if (words) this.host.say(words, false, true);
  }

  private doing(j: Job): Doing {
    return j.from === 'undo' ? 'undone' : j.from === 'redo' ? 'done again' : j.deletes ? 'deleted' : 'saved';
  }

  /** The act met something: it waits, or it ends here with its words. (`trouble` throws where the PIN is asked: the board holds the act.) */
  private async stopped(j: Job, e: unknown): Promise<void> {
    const { host } = this;
    const part = () => (j.d.remove.some((r) => r.id === j.id) ? goneWords(j.sends, j.done) : partWords(j.sends, j.done, j.from === 'undo'));
    if (e instanceof Moved) {
      j.met = true;
      const seq = j.seqs.get(j.id);
      const now = await this.readAgain(j);
      const gone = now === 'gone';
      const next = j.sends[j.done.length];
      // The calling back was not answered, and the page's own delete landed before this read: it is done, and by nobody else.
      if (gone && e instanceof Held && next && j.unheard.has(nameOfWrite(next))) {
        this.took(j, next, null);
        if (j.opening === host.opening()) this.put(j.to, j.entry);
        await this.sayUnder(j, e);
        return this.close(j, 'landed');
      }
      const mayGo = j.unheard.has(`delete ${j.id}`) && j.seqs.get(j.id) === seq;
      // The rest of an undo is kept when it could still be done on the rows as they are now.
      j.stale = gone || e instanceof Held || (now !== 'unread' && !stands(now, restOf(j.d, j.done)));
      const mapGone = !gone && now !== 'unread' && (await this.mapGone(j, now));
      const finish = j.from && !j.stale ? (j.from === 'undo' ? 'Undo' : 'Redo') : null;
      // Its points went and it stays: with no more than a link on it, nothing of it is drawn.
      const bare = e instanceof Held && (j.heldBack || !e.points.length) && j.done.length && j.opening === host.opening();
      const back = bare ? (j.to === 'undo' ? 'Undo' : 'Redo') : null;
      host.say(
        gone ? (j.deletes ? partlyWords(zoneGoneWords(j.name), part()) : zoneGoneWords(j.name))
          : mapGone ? partlyWords(zoneMapGoneWords(j.name, j.notDone), part())
            // Its delete is out and unheard: nothing can call it back, and it takes no notice of a point put there since.
            : mayGo ? mayStillGoWords(j.name, part())
            : j.heldBack ? keptBackWords(j.name, part(), back)
            : j.done.length ? halfWayWords(j.name, part(), this.doing(j), finish, back) : elsewhereWords(j.name, j.notDone),
      );
      return this.close(j, 'not');
    }
    j.waited = true;
    j.stops++;
    if (e instanceof Stop) {
      j.stale = j.met = true;
      if (j.done.length) await this.readAgain(j);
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
      return j.onEnd?.('waits', false);
    }
    const mapGone = isApi(e, 400, 'invalid_link') && e.param === 'map';
    const words = mapGone ? zoneMapGoneWords(j.name, j.notDone) : host.trouble(e, j.name, j.notDone);
    j.stale = forGood(e);
    if (j.done.length && !(e instanceof KeyEnded)) await this.readAgain(j);
    j.why = partlyWords(words, part());
    host.say(j.why);
    this.close(j, 'not');
  }

  // ---- reading

  /** The Zone and all its Markers on every map, as the world has them now; the store learns them. */
  private async read(j: Job, markers = true): Promise<{ zone: Row | null; markers: Row[]; gone: number | null }> {
    const { client, world } = this.host;
    let zone: Row | null = null;
    let gone: number | null = null;
    try {
      zone = await client.get('zone', j.id);
    } catch (e) {
      if (!isApi(e, 404) && !isApi(e, 410)) throw e;
      gone = isApi(e, 410) ? goneSeq(e) : null;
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
    return { zone, markers: rows, gone };
  }

  /** After a stop: the outline as it is now, for the map to show. A read that fails leaves what is held. */
  private async readAgain(j: Job): Promise<'gone' | 'unread' | Row[]> {
    try {
      const { zone, markers } = await this.read(j);
      if (!zone) {
        this.zoneGone(j.id);
        await this.readHolders();
      }
      const seq = seqOf(zone);
      // A drawing refused after its first batch: pressed again, that half is known for this page's own.
      if (zone && seq !== null && !j.from && j.batch > 0 && j.d.create.some((r) => r.id === j.id && readsAs(zone, r))) this.halves.set(j.id, { seq, entry: null });
      return zone ? [zone, ...markers] : 'gone';
    } catch {
      return 'unread';
    }
  }

  /** Everything the world has that links to a Zone, its Markers with it. */
  private async linking(id: string): Promise<{ id: string; type: string; name: string }[]> {
    try {
      return await this.host.client.backlinks('zone', id);
    } catch (e) {
      if (isApi(e, 404) || isApi(e, 410)) return [];
      throw e;
    }
  }

  /**
   * Before a Zone goes: what would be left pointing at nothing, by somebody else's hand since. Its links that
   * are to go are counted, for Undo to say.
   */
  private leftBehind(j: Job, linking: readonly { id: string; type: string; name: string }[]): { points: string[]; links: { name: string }[] } {
    const goes = new Set(j.d.remove.map((r) => r.id));
    const all = linking.filter((r) => !goes.has(r.id));
    const links = all.filter((r) => r.type !== 'marker');
    j.entry = { ...j.entry, zone: { ...j.entry.zone!, links: links.length } };
    return { points: all.filter((r) => r.type === 'marker').map((r) => r.id), links: j.links ? links.filter((r) => !j.links!.has(r.id)) : [] };
  }

  /** Its points stand on no map, because the map left the world. */
  private async mapGone(j: Job, rows: readonly Row[]): Promise<boolean> {
    const points = rows.filter((r) => r.id !== j.id);
    if (!points.length || points.some((r) => linkId(r.map))) return false;
    return (await this.goneAt('map', j.map).catch(() => 'here' as const)) !== 'here';
  }

  /** Whether an element is there; else the seq of its deletion, or null when none is known. */
  private async goneAt(type: string, id: string): Promise<'here' | number | null> {
    try {
      await this.host.client.get(type, id);
      return 'here';
    } catch (e) {
      if (isApi(e, 404)) return null;
      if (isApi(e, 410)) return goneSeq(e);
      throw e;
    }
  }

  /**
   * An act that waited, with rows still to make, on an outline others may have changed meanwhile: it goes on only
   * where the outline is as this act has left it, and what it is still to take out is as it was.
   */
  private async checkAgain(j: Job): Promise<void> {
    const rest = j.sends.slice(j.done.length);
    if (!j.rows || !rest.some((w) => w.op === 'create') || j.d.create.some((r) => r.id === j.id)) return;
    const { zone, markers } = await this.read(j);
    if (!zone) throw new Moved();
    const now = new Map([zone, ...markers].map((r) => [r.id, r]));
    const [w] = rest;
    if (j.doubt && !j.batches) {
      // The one with no answer may be in.
      const row = now.get(w.id) ?? null;
      if (this.landed(j, w, row) === 'landed') this.took(j, w, row);
      j.doubt = false;
    }
    const left = restOf(j.d, j.done);
    const coming = new Set(left.create.map((r) => r.id));
    const outline = (rows: ReadonlyMap<string, Row>) => readOutline(rows.get(j.id)!, [...rows.values()].filter((r) => r.id !== j.id && !coming.has(r.id)), j.map);
    if (!sameOutline(outline(j.rows), outline(now)) || !stands([...now.values()], { ...left, create: [] })) throw new Moved();
  }

  /** Whether the act still stands on the rows as they are now; when it does not, it is said and ended. */
  private async checks(j: Job): Promise<boolean> {
    if (j.check === 'none') return true;
    const { store } = this.host.world;
    const no = (words: string) => {
      this.host.say(words);
      j.stale = j.met = true;
      this.close(j, 'not');
      return false;
    };
    if (j.check === 'seq') {
      const row = store.get(j.id);
      if (!row) return no(zoneGoneWords(j.name));
      const seq = seqOf(row);
      if (seq === null) return no(refusalWords(j.name, j.notDone, 'version'));
      j.seqs.set(j.id, seq);
      if (stands([row], j.d)) return true;
      // The row is as the first of those left it: nobody else was here, and this one falls with it.
      const first = j.onto.find((x) => x.why && stands([row], x.d));
      return no(first ? withItWords(first.why!) : elsewhereWords(j.name, j.notDone));
    }
    // An act on the Zone's own fields alone asks nothing of its Markers.
    const own = j.d.patch.length > 0 && [...j.d.create, ...j.d.remove].length === 0 && j.d.patch.every((p) => p.type === 'zone');
    const { zone, markers, gone } = await this.read(j, !(own && j.check === 'stands'));
    const rows = zone ? [zone, ...markers] : markers;
    if (gone !== null) j.tombs.set(j.id, gone);
    const changed = async () => no((await this.mapGone(j, rows)) ? zoneMapGoneWords(j.name, j.notDone) : elsewhereWords(j.name, j.notDone));
    if (zone) j.rows = new Map(rows.map((r) => [r.id, r]));
    const back = j.batches !== null;
    if (!zone && !(back && j.d.create.some((r) => r.id === j.id))) {
      this.zoneGone(j.id);
      await this.readHolders();
      return no(zoneGoneWords(j.name));
    }
    // What somebody wrote on a point this act takes out is no part of its outline: asked of the act itself.
    if (j.check === 'outline') return (unmoved(j.before!, zone, markers) && stands(rows, { ...j.d, create: [] })) || changed();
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
      if (now.remove.length !== asked.size || now.remove.some((r) => !asked.has(r.id))) return changed();
    }
    if (!stands(rows, j.d)) return changed();
    if (j.d.remove.some((r) => r.id === j.id)) {
      const { points, links } = this.leftBehind(j, await this.linking(j.id));
      if (points.length) return changed();
      // A link is no change to the region, and may be this person's own.
      if (links.length) return no(zoneLinkedWords(j.name, links.length, j.from === 'undo' ? 'undone' : j.from ? 'done again' : 'deleted', !j.from && !!j.links?.size));
    }
    return true;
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
      // A Zone's delete goes on its way only after its look: one that failed at the look was never sent.
      let out = !(w.op === 'delete' && w.type === 'zone');
      try {
        row = await this.send(j, w, (is) => (out = is));
        // Sent twice, the server repeats its first answer, for a row somebody has deleted since too.
        if (w.op === 'create' && j.unheard.has(nameOfWrite(w)) && !(row = await this.look(w))) throw new Moved();
      } catch (e) {
        if (e instanceof Held && j.unheard.has(nameOfWrite(w)) && (await this.callBack(j)) === 'gone') {
          j.under = e;
          this.took(j, w, null);
          continue;
        }
        const now = e instanceof OwPreconditionFailedError ? (e.current as unknown as Row | null | undefined) : null;
        // Refused for its seq, after the same change went unanswered: that one has landed meanwhile.
        if (now && w.op === 'patch' && j.unheard.has(nameOfWrite(w)) && this.landed(j, w, now) === 'landed') {
          j.tries = 0;
          this.took(j, w, now);
          continue;
        }
        // The region left the world since the check.
        if (isApi(e, 400, 'invalid_link') && e.param === 'zone') throw new Moved();
        if (e instanceof OwPreconditionFailedError || (w.op !== 'create' && (isApi(e, 404) || isApi(e, 410)))) throw new Moved();
        if (w.op === 'create' && isApi(e, 422) && this.without(j, w.type, w.id, e.param)) continue;
        // An id already there: this act's own row from a lost answer, or another hand's.
        if (isApi(e, 409, 'id_conflict') || isApi(e, 409, 'idempotency_error')) {
          if (j.tries++) throw new Moved();
          j.doubt = true;
          continue;
        }
        if (!passing(e)) throw e;
        j.doubt = out && !isApi(e, 429);
        if (j.doubt) j.unheard.add(nameOfWrite(w));
        if (!lost(e) || j.tries++ >= 2) throw e;
        if (isApi(e, 409)) await sleep(1000);
        continue;
      }
      j.tries = 0;
      this.took(j, w, row);
    }
  }

  /**
   * The Zone's delete is out and unheard, and something of theirs is on the Zone: its own name is written to it again,
   * tied to the seq just read. That moves the seq, so the delete is refused when it lands. `gone`: it landed first.
   */
  private async callBack(j: Job): Promise<'held' | 'gone' | 'unknown'> {
    const zone = this.host.world.store.get(j.id);
    const seq = j.seqs.get(j.id);
    if (!zone || seq === undefined) return 'unknown';
    try {
      const row = await this.host.client.patch('zone', j.id, { name: zone.name ?? '' }, seq);
      // An answer that moved no number stops no delete.
      if (row?.id !== j.id || seqOf(row) === seq) return 'unknown';
      this.host.world.store.put('zone', [row]);
      this.keepSeq(j, row, 'zone');
    } catch (e) {
      if (isApi(e, 404) || isApi(e, 410)) return 'gone';
      // Changed by somebody meanwhile, the seq has moved all the same.
      if (!(e instanceof OwPreconditionFailedError)) return 'unknown';
    }
    j.unheard.delete(`delete ${j.id}`);
    j.heldBack = true;
    return 'held';
  }

  /**
   * A row to be made again held a key this page does not know, and the server will not take it: it goes
   * without that key (nothing was written), here and in what Undo and Redo hold. False for any other refusal.
   */
  private without(j: Job, type: string, id: string, param: unknown): boolean {
    return this.lessOf(j, id, (r) => withoutUnknown(type, r, param) as Row | null);
  }

  /** A region to be put back linked to an element that has left the world since: it goes without that link. */
  private withoutLink(j: Job, id: string, field: unknown, target: unknown): boolean {
    if (j.from !== 'undo' && j.from !== 'redo') return false;
    if (typeof field !== 'string' || field === 'map' || field === 'zone') return false;
    const done = this.lessOf(j, id, (r) => {
      const v = r[field];
      if (Array.isArray(v)) return typeof target === 'string' && v.includes(target) ? { ...r, [field]: v.filter((x) => x !== target) } : null;
      if (!v) return null;
      const { [field]: _, ...rest } = r;
      return rest as Row;
    });
    if (done) j.cut++;
    return done;
  }

  /** One row to be made, made with less, here and in what Undo and Redo hold of it. False when `less` leaves nothing out. */
  private lessOf(j: Job, id: string, change: (r: Row) => Row | null): boolean {
    const row = j.d.create.find((r) => r.id === id);
    if (!row || !change(row)) return false;
    const cut = (rows: readonly Row[]) => rows.map((r) => (r.id === id ? (change(r) ?? r) : r));
    const less = (d: Difference): Difference => ({ ...d, create: cut(d.create), remove: cut(d.remove) });
    j.d = less(j.d);
    j.sends = writes(j.d);
    j.draft = { ...j.draft, d: j.d };
    j.entry = { ...j.entry, zone: { ...j.entry.zone!, d: less(j.entry.zone!.d) } };
    j.keys.delete(id);
    j.batches?.forEach((b, i) => (j.batches![i] = b.map((it) => (it.element.id === id ? { ...it, element: cut([it.element as Row])[0] as SaveItem['element'] } : it))));
    return true;
  }

  /** `onWay`: told right before a Zone's delete is sent, once its look found nothing of anybody's on it; and when it came back unwritten. */
  private send(j: Job, w: Write, onWay: (is: boolean) => void): Promise<Row | null> {
    const { client } = this.host;
    const ours = (row: Row) => {
      if (row?.id !== w.id) throw new Unread();
      return row;
    };
    if (w.op === 'create') {
      const key = j.keys.get(w.id) ?? crypto.randomUUID();
      j.keys.set(w.id, key);
      return client.create(w.type, w.body, key).then(ours);
    }
    const seq = j.seqs.get(w.id);
    if (seq === undefined) return Promise.reject(new Stop(refusalWords(j.name, j.notDone, 'version')));
    if (w.op === 'patch') return client.patch(w.type, w.id, w.fields, seq).then(ours);
    if (w.type !== 'zone') return client.delete(w.type, w.id, seq).then(() => null);
    return client.deleteLooked(w.type, w.id, seq, (linking) => {
      const { points, links } = this.leftBehind(j, linking);
      if (points.length || links.length) throw new Held(points, links);
      onWay(true);
    }, () => onWay(false)).then(() => null);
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
    // What it changes says whether it is in: a field written along as it was (the other of two dates) may be somebody's since.
    const was = j.d.patch.find((p) => p.id === w.id)?.from ?? {};
    if (w.op === 'patch' && Object.entries(w.fields).every(([k, v]) => (row[k] ?? null) === (v ?? null) || (k in was && (was[k] ?? null) === (v ?? null)))) return 'landed';
    return seqOf(row) === j.seqs.get(w.id) ? 'not' : 'moved';
  }

  /** One write landed: the store and the counts learn it. */
  private took(j: Job, w: Write, row: Row | null): void {
    const { store } = this.host.world;
    j.done.push(w);
    if (row) j.rows?.set(w.id, row);
    else j.rows?.delete(w.id);
    if (w.op === 'delete') {
      // Who had made it, for the words of an Undo that makes it again.
      if (w.type === 'zone') j.entry = { ...j.entry, zone: { ...j.entry.zone!, by: store.get(w.id)?.created_by } };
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
        // All of a batch is written, or none of it: one row there says it landed.
        if (left.some((i) => here.has(i.element.id))) left = [];
        else if (await this.wentSince(j, left[0])) throw new Moved();
        j.doubt = false;
      }
      if (left.length) {
        const [{ type, element }] = left;
        // An id made again: the deletion it had is known before the send, or a later one could not be told from it.
        if (j.from && !j.tombs.has(element.id)) {
          const at = await this.goneAt(type, element.id);
          if (at !== 'here') j.tombs.set(element.id, at);
        }
        let got;
        try {
          got = readBatch(left, await client.createAll(left));
          if (got.is === 'unread') throw new Unread();
        } catch (e) {
          if (!passing(e)) throw e;
          j.doubt = !isApi(e, 429);
          if (j.doubt) j.unheard.add(`batch ${j.batch}`);
          if (!lost(e) || j.tries++ >= 2) throw e;
          continue;
        }
        if (got.is === 'refused') {
          const why = got.error as { code?: string; message?: string; param?: string | null; target_id?: unknown } | null;
          if (got.item && this.without(j, got.item.type, got.item.element.id, why?.param)) {
            continue;
          }
          if (why?.code === 'invalid_link') {
            if (why.param === 'map') throw new Stop(zoneMapGoneWords(j.name, j.notDone));
            if (why.param === 'zone') throw new Moved();
            if (got.item && this.withoutLink(j, got.item.element.id, why.param, why.target_id)) continue;
          }
          throw new Stop(refusalWords(j.name, j.notDone, 'change'));
        }
        if (got.is === 'held') {
          // Nothing was written: these ids are held. Ours, from an answer that was lost, are done; the rest goes again.
          const here = await this.present(got.held);
          const other = got.held.filter((i) => !here.has(i.element.id) || !readsAs(here.get(i.element.id)!, i.element));
          if (this.loosePoints(j, other, here)) continue;
          if (other.length && !(await this.renamedHalf(j, other, here))) throw new Stop(zoneBackAlreadyWords(j.name));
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
  }

  /** None of a batch is there: whether it had landed all the same, and somebody has deleted it since. */
  private async wentSince(j: Job, first: SaveItem): Promise<boolean> {
    const at = await this.goneAt(first.type, first.element.id);
    if (typeof at !== 'number') return false;
    const before = j.tombs.get(first.element.id) ?? null;
    return before === null ? !j.from : at > before;
  }

  /**
   * A drawing added again after its Zone alone was deleted: its points are in the world still, on no region. They
   * are made anew under other ids, since a create never writes over a row, whatever somebody has done with them since.
   * One that is wholly as this page sent it is taken out once the drawing is in; any other is theirs, and stays. False
   * when anything else of the drawing is there.
   */
  private loosePoints(j: Job, other: readonly SaveItem[], here: ReadonlyMap<string, Row>): boolean {
    const loose = (i: SaveItem) => {
      const row = here.get(i.element.id);
      const on = row && linkId(row.zone);
      return i.type === 'marker' && !!row && (!on || (on !== j.id && !here.has(j.id)));
    };
    if (j.from || !other.length || !other.every(loose)) return false;
    const asSent = (i: SaveItem) => stands([here.get(i.element.id)!], { ...j.d, create: [], patch: [], remove: [{ ...i.element, type: 'marker', zone: null } as unknown as Row] });
    j.loose.push(...other.filter(asSent).map((i) => here.get(i.element.id)!));
    const ids = new Map(other.map((i) => [i.element.id, crypto.randomUUID() as string]));
    const anew = <T extends { id: string }>(r: T): T => (ids.has(r.id) ? { ...r, id: ids.get(r.id)! } : r);
    j.d = { ...j.d, create: j.d.create.map(anew) };
    j.sends = writes(j.d);
    j.draft = { ...j.draft, d: j.d };
    j.entry = { ...j.entry, zone: { ...j.entry.zone!, d: j.d } };
    j.batches!.forEach((b, i) => (j.batches![i] = b.map((it) => ({ ...it, element: anew(it.element) }))));
    return true;
  }

  /**
   * A drawing whose first batch is in from a press before this one, and was since given another name, kind or
   * colour in the form: the Zone takes those. False when what is there is not that half as this page left it.
   */
  private async renamedHalf(j: Job, other: readonly SaveItem[], here: ReadonlyMap<string, Row>): Promise<boolean> {
    const half = this.halves.get(j.id);
    const row = here.get(j.id);
    if (!half || !row || other.length !== 1 || other[0].element.id !== j.id || seqOf(row) !== half.seq) return false;
    const { id: _, ...now } = other[0].element;
    const looks = Object.fromEntries(['supertype', 'atlas_color', 'atlas_opacity'].map((k) => [k, null]));
    const [p] = zoneChanged(row, { ...looks, ...now }).patch;
    if (!p) return true;
    const next = await this.host.client.patch('zone', j.id, p.to, half.seq);
    half.seq = seqOf(next) ?? half.seq;
    return true;
  }

  /**
   * What the act wrote, read back before it counts as saved: after batches, whose answers carry no seq, and after
   * any doubt or wait, in which somebody may have changed or deleted what was in already. True when all of it is as
   * it was written, on its map and its region. Else that is said, what does hold can be taken back, and the act is over.
   */
  private async readBack(j: Job): Promise<boolean> {
    const { host } = this;
    const own = j.sends.every((w) => w.id === j.id && w.op === 'patch');
    const { zone, markers } = await this.read(j, !own);
    if (!zone && j.sends.some((w) => w.op === 'delete' && w.id === j.id)) return true;
    const now = new Map([...(zone ? [zone] : []), ...markers].map((r) => [r.id, r]));
    // One act may number a point and take it out, or make a row and then number it: a row the act also removes is
    // not looked for, and a made row is held to the act's own later change of it.
    const later = new Map(j.d.patch.map((p) => [p.id, p.to]));
    const goes = new Set(j.d.remove.map((r) => r.id));
    const made = new Map(j.d.create.map((r) => [r.id, { ...r, ...later.get(r.id) } as Row]));
    const as = (row: Row, r: Row, k: string) => !(k in r) || (linkId(row[k]) ?? row[k] ?? null) === (r[k] ?? null);
    const inPlace = (id: string) => now.has(id) && ['map', 'zone'].every((k) => as(now.get(id)!, made.get(id)!, k));
    if (j.batches) {
      for (const id of made.keys()) {
        if (!inPlace(id)) continue;
        const type = id === j.id ? 'zone' : 'marker';
        this.keepSeq(j, now.get(id)!, type);
        this.made(type, now.get(id)!);
      }
    }
    // A point somebody has moved since is there, and not as drawn: it is counted, and the act could not be taken back whole.
    let moved = false;
    j.done = j.sends.filter((w) => {
      const row = now.get(w.id);
      if (w.op === 'delete' || (w.op === 'patch' && goes.has(w.id))) return !row;
      if (w.op === 'patch') return !!row && row.map !== null && Object.entries(w.fields).every(([k, v]) => (row[k] ?? null) === (v ?? null));
      if (!inPlace(w.id)) return false;
      if (!['x', 'y', 'order', 'shape'].every((k) => as(row!, made.get(w.id)!, k))) moved = true;
      return true;
    });
    if (!zone) throw new Moved();
    if (j.done.length === j.sends.length && !moved) return true;
    const noMap = await this.mapGone(j, [...now.values()]);
    const part = moved && j.done.length === j.sends.length ? null : partWords(j.sends, j.done, j.from === 'undo');
    host.say(noMap ? zoneOnNoMapWords(j.name) : partlyWords(zoneChangedSinceWords(j.name), part));
    j.stale = true;
    if (!noMap) this.keepPart(j);
    this.close(j, 'landed');
    return false;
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
