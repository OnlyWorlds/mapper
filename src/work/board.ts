// A world's board writes: placing, moving and taking out Pins, making a Map, and undoing what
// landed. It lives on the world's state, not on the view, so an answer that lands after Back, or
// after the route is read again, has somewhere to go: the view reads it when it is built again.
//
// One write at a time, in the order acted, each awaited before the next is sent. A Pin with a write
// queued or in flight takes no act, and Undo does nothing while any write is queued. Every patch and
// delete is tied to the seq the page read (`ifMatch`, read when the write is sent). A lost answer is
// settled by one read, never by a silent resend (a create's resend carries the same id, key and
// bytes). The first write that meets a world's PIN is held, drawn as saving, with the queue behind
// it, until the PIN is typed and checked once by `/me`; then the same act is sent again.
import { OwApiError, OwPreconditionFailedError, OwProposedError } from '@onlyworlds/sdk';
import {
  elementGoneWords, elsewhereWords, goneWords, MAP_GONE_LINE, NOT_CONFIRMED_LINE, PIN_ASK_LINE, PIN_WRONG_LINE, pinWallWords, PROPOSAL_LINE, undoAllowed, UndoStack, type UndoEntry,
} from '../core/board';
import { linkId, str } from '../core/rows';
import { seqOf, type WorldStore } from '../core/store';
import type { Row } from '../core/types';
import { LostAnswer, type WriteClient } from '../net/write';

/** The parts of a world's state the board's writes keep true. */
export interface BoardWorld {
  store: WorldStore;
  pinCounts: Map<string, number> | null;
  /** The element page's cache, by `type:id` and `:id`. */
  elements: Map<string, unknown>;
  meta: { counts?: { types?: Record<string, unknown> } | null };
}

export interface BoardOptions {
  /** A Map made here: the home's held Maps list learns it too. */
  onMapMade?: (row: Row) => void;
  /** While a 429 of the budget is waited out: the reads' line. */
  onWait?: (seconds: number) => void;
}

/** One write, queued. */
interface Act {
  /** The Pin it writes, or null (a Map). */
  pin: string | null;
  run(): Promise<void>;
  /** Taken off the queue unsent (a PIN never given): its saving look goes. */
  drop(): void;
}

/** The act met the PIN wall's "A PIN is required" (or a PIN refused): it is held, and the PIN asked. */
class PinNeeded extends Error {
  constructor(readonly wrong: boolean) {
    super('pin needed');
  }
}

const isApi = (e: unknown, status: number, code?: string): e is OwApiError => e instanceof OwApiError && e.status === status && (code === undefined || e.code === code);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A 410's seq, where keel sends one beside its envelope. */
function goneSeq(e: OwApiError): number | null {
  const d = e.detail as { change_seq?: unknown; error?: { change_seq?: unknown } } | null;
  const v = d && typeof d === 'object' ? d.change_seq ?? d.error?.change_seq : undefined;
  return typeof v === 'number' && Number.isInteger(v) ? v : null;
}

export interface PinAsk {
  text: string;
  error: string | null;
  checking: boolean;
}

export class Board {
  /** Pins being saved, drawn over the store as they will be (a place, a move), by id. */
  readonly drafts = new Map<string, Row>();
  /** Pins with a write queued or in flight: they take no act, and are drawn hollow. */
  readonly busy = new Set<string>();
  /** The seq of the board's own last landed write on each Pin. */
  readonly ownSeq = new Map<string, number>();
  readonly undo = new UndoStack();
  /** The board's last word (a refusal, a lost answer), said in the map's status. */
  status: string | null = null;
  /** The PIN asked for a held act. */
  ask: PinAsk | null = null;
  private queue: Act[] = [];
  private running = false;
  private held: Act | null = null;
  private refused = new Set<string>();
  private listeners = new Set<() => void>();
  /** Each opening of a board page; an act landing for an earlier opening is not put on Undo. */
  private opening = 0;

  constructor(
    readonly client: WriteClient,
    private readonly w: BoardWorld,
    private readonly o: BoardOptions = {},
  ) {}

  /** The view's redraw, called after every change; answers its own removal. */
  on(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private changed(): void {
    for (const fn of [...this.listeners]) {
      try {
        fn();
      } catch (e) {
        console.error(e);
      }
    }
  }

  private say(text: string | null): void {
    this.status = text;
  }

  /** A write is queued, in flight or held: the page asks before it is left. */
  get unconfirmed(): boolean {
    return this.running || this.queue.length > 0 || this.held !== null;
  }

  /** A Pin may be dragged, taken out or undone only with no write of its own queued. */
  canAct(pin: string): boolean {
    return !this.busy.has(pin);
  }

  /** A board page opened: Undo starts empty, and the last word is not said again. */
  open(): void {
    this.opening++;
    this.undo.clear();
    this.status = null;
  }

  /** The board's page was left: Undo is emptied. */
  leave(): void {
    this.opening++;
    this.undo.clear();
  }

  /** The element's name, or the Pin's own, for the words. */
  nameOfPin(pinId: string): string {
    const pin = this.w.store.get(pinId) ?? this.drafts.get(pinId);
    const el = pin ? linkId(pin.element_id) : null;
    return (el && str(this.w.store.get(el), 'name')) || str(pin, 'name') || 'A pin';
  }

  // ---- the queue

  private enqueue(act: Act): void {
    this.queue.push(act);
    this.changed();
    void this.pump();
  }

  private async pump(): Promise<void> {
    if (this.running || this.held) return;
    this.running = true;
    try {
      while (this.queue.length && !this.held) {
        const act = this.queue.shift()!;
        try {
          await act.run();
        } catch (e) {
          if (e instanceof PinNeeded) {
            this.held = act;
            this.ask = { text: PIN_ASK_LINE, error: e.wrong ? PIN_WRONG_LINE : null, checking: false };
          } else {
            console.error(e);
            act.drop();
            this.say('This change was not saved: the page met an error of its own.');
          }
        }
        this.changed();
      }
    } finally {
      this.running = false;
      this.changed();
    }
  }

  /**
   * What every write does with an answer that is not its own to read: the PIN (held), the PIN wall
   * (said with its wait, never sent again), a key not taken, a refusal. Answers the words to say,
   * or throws PinNeeded.
   */
  private trouble(e: unknown, what: string): string {
    if (e instanceof OwApiError && e.status === 401 && e.param === 'API-Pin') {
      const wrong = this.client.hasPin;
      if (wrong && this.pin) this.refused.add(this.pin);
      if (wrong) {
        this.pin = null;
        this.client.setPin(null);
      }
      throw new PinNeeded(wrong);
    }
    if (e instanceof OwApiError && e.status === 429 && e.param === 'API-Pin') return pinWallWords(e.retryAfter);
    if (e instanceof OwApiError && (e.status === 401 || e.status === 403)) return `${what} was not saved: OnlyWorlds refused this key (${e.status}).`;
    if (e instanceof OwApiError && e.status === 429) return `${what} was not saved: OnlyWorlds asked for a pause longer than the mapper waits. Try again in a minute.`;
    if (e instanceof OwApiError && e.status >= 500) return `${what} was not saved: OnlyWorlds could not answer (${e.status}). Try again.`;
    if (e instanceof OwApiError) return `${what} was not saved: OnlyWorlds refused it (${e.status}${e.code ? `, ${e.code}` : ''}).`;
    if (e instanceof LostAnswer) return NOT_CONFIRMED_LINE;
    throw e;
  }

  /** The PIN as it was last checked; never sent again once refused. */
  private pin: string | null = null;

  /** A PIN typed now for the held act: checked once by `/me`, then the same act is sent again. */
  async submitPin(typed: string): Promise<void> {
    const ask = this.ask;
    if (!ask || ask.checking) return;
    const pin = typed.trim();
    if (!pin) {
      ask.error = 'Type the PIN first.';
      return this.changed();
    }
    if (this.refused.has(pin)) {
      ask.error = PIN_WRONG_LINE;
      return this.changed();
    }
    ask.checking = true;
    ask.error = null;
    this.changed();
    try {
      await this.client.checkPin(pin);
    } catch (e) {
      ask.checking = false;
      if (e instanceof OwApiError && e.status === 401) {
        this.refused.add(pin);
        ask.error = PIN_WRONG_LINE;
      } else if (e instanceof OwApiError && e.status === 429 && e.param === 'API-Pin') ask.error = pinWallWords(e.retryAfter);
      else if (e instanceof LostAnswer) ask.error = 'The PIN check did not reach OnlyWorlds. Try again.';
      else ask.error = `OnlyWorlds could not check the PIN${e instanceof OwApiError ? ` (${e.status})` : ''}. Try again.`;
      return this.changed();
    }
    this.pin = pin;
    this.client.setPin(pin);
    this.ask = null;
    const act = this.held;
    this.held = null;
    if (act) this.queue.unshift(act);
    this.changed();
    void this.pump();
  }

  /** The PIN not given: the held act and every act behind it are dropped unsent. */
  cancelPin(): void {
    const acts = [...(this.held ? [this.held] : []), ...this.queue];
    this.held = null;
    this.queue = [];
    this.ask = null;
    for (const a of acts) a.drop();
    this.say('Nothing was saved: this world needs its PIN to save changes.');
    this.changed();
  }

  // ---- what the store and the page's counts learn

  private forgetElement(pin: Row | undefined): void {
    const el = pin ? linkId(pin.element_id) : null;
    if (!el) return;
    for (const k of [...this.w.elements.keys()]) if (k.endsWith(`:${el}`)) this.w.elements.delete(k);
  }

  private count(mapId: string | null, by: number): void {
    if (!mapId) return;
    const c = this.w.pinCounts;
    if (c) c.set(mapId, Math.max(0, (c.get(mapId) ?? 0) + by));
    const types = this.w.meta.counts?.types;
    if (types && typeof types.pin === 'number') types.pin = Math.max(0, types.pin + by);
  }

  /** A Pin left the world (a take out, a 404, a 410): out of the store, the counts and Undo. */
  private pinGone(pinId: string, seq: number | null = null): void {
    const row = this.w.store.get(pinId);
    this.forgetElement(row);
    if (this.w.store.remove(pinId, seq) && row) this.count(linkId(row.map), -1);
    this.undo.dropPin(pinId);
    this.ownSeq.delete(pinId);
  }

  private landed(pinId: string, row: Row, entry: UndoEntry | null, opening: number): void {
    this.forgetElement(row);
    this.w.store.put('pin', [row]);
    const seq = seqOf(row);
    if (seq !== null) this.ownSeq.set(pinId, seq);
    if (entry && opening === this.opening) this.undo.push(entry);
  }

  private done(pinId: string): void {
    this.drafts.delete(pinId);
    this.busy.delete(pinId);
  }

  // ---- a create, settled when its answer is lost

  /**
   * A create whose answer is lost, or answered `id_conflict` or `idempotency_in_flight`, is settled
   * by a read of its minted id: 200 landed; 410 landed and was removed since (never sent again); 404
   * sent again with the same id, key and first bytes. `id_conflict` on that resend reads as landed.
   */
  private async settleCreate(type: string, id: string, body: Record<string, unknown>, key: string, first: unknown): Promise<{ row: Row } | { gone: number | null } | { lost: true } | { refused: unknown }> {
    let last = first;
    for (let i = 0; i < 6; i++) {
      if (isApi(last, 409, 'idempotency_in_flight')) await sleep(Math.min(10, Math.max(1, (last as OwApiError).retryAfter ?? 1)) * 1000);
      try {
        return { row: await this.client.get(type, id) };
      } catch (e) {
        if (e instanceof LostAnswer) return { lost: true };
        if (isApi(e, 410)) return { gone: goneSeq(e) };
        if (!isApi(e, 404)) return { refused: e };
      }
      try {
        return { row: await this.client.create(type, body, key) };
      } catch (e) {
        if (e instanceof LostAnswer || isApi(e, 409, 'id_conflict') || isApi(e, 409, 'idempotency_in_flight') || isApi(e, 409, 'idempotency_error')) {
          last = e;
          continue;
        }
        return { refused: e };
      }
    }
    return { lost: true };
  }

  private async create(type: string, id: string, body: Record<string, unknown>, key: string): Promise<{ row: Row } | { gone: number | null } | { lost: true } | { refused: unknown }> {
    try {
      return { row: await this.client.create(type, body, key) };
    } catch (e) {
      if (e instanceof LostAnswer || isApi(e, 409, 'id_conflict') || isApi(e, 409, 'idempotency_in_flight') || isApi(e, 409, 'idempotency_error')) return this.settleCreate(type, id, body, key, e);
      return { refused: e };
    }
  }

  // ---- the acts

  /** Runs an act's write; its saving look goes when it ends, unless it is held for the PIN. */
  private async guard(pinId: string, fn: () => Promise<void>): Promise<void> {
    let held = false;
    try {
      await fn();
    } catch (e) {
      held = e instanceof PinNeeded;
      throw e;
    } finally {
      if (!held) this.done(pinId);
    }
  }


  /** A Pin for an element, made at a point of the frame (already rounded and clamped). */
  place(mapId: string, el: { id: string; type: string; name: string }, x: number, y: number): string {
    const id = crypto.randomUUID();
    const key = crypto.randomUUID();
    const body = { id, name: el.name, map: mapId, element_type: el.type, element_id: el.id, x, y };
    const opening = this.opening;
    this.drafts.set(id, { ...body, type: 'pin' });
    this.busy.add(id);
    this.say(null);
    this.enqueue({
      pin: id,
      drop: () => this.done(id),
      run: async () => {
        const got = await this.create('pin', id, body, key);
        if ('row' in got) {
          this.count(mapId, 1);
          this.landed(id, got.row, { act: 'place', pin: id, name: el.name }, opening);
        } else if ('gone' in got) {
          this.w.store.remove(id, got.gone);
          this.say(goneWords(el.name));
        } else if ('lost' in got) this.say(NOT_CONFIRMED_LINE);
        else {
          const e = got.refused;
          // trouble() throws for the PIN: the act is held and keeps its saving look.
          const words = e instanceof OwApiError && e.code === 'invalid_link' ? (e.param === 'map' ? MAP_GONE_LINE : elementGoneWords(el.name)) : this.trouble(e, el.name);
          this.done(id);
          this.say(words);
          return;
        }
        this.done(id);
      },
    });
    return id;
  }

  /** A Pin moved to a point (already rounded and clamped). */
  move(pinId: string, x: number, y: number): boolean {
    const row = this.w.store.get(pinId);
    if (!row || !this.canAct(pinId)) return false;
    const from = { x: Number(row.x), y: Number(row.y) };
    if (from.x === x && from.y === y) return false;
    const name = this.nameOfPin(pinId);
    const opening = this.opening;
    this.drafts.set(pinId, { ...row, x, y });
    this.busy.add(pinId);
    this.say(null);
    this.enqueue({
      pin: pinId,
      drop: () => this.done(pinId),
      run: () => this.guard(pinId, async () => {
        await this.patchPin(pinId, { x, y }, name, false, (got) => this.landed(pinId, got, { act: 'move', pin: pinId, name, from }, opening));
      }),
    });
    return true;
  }

  /** The selected Pin taken off its map (the element stays in the world). Not undoable. */
  takeOut(pinId: string): boolean {
    const row = this.w.store.get(pinId);
    if (!row || !this.canAct(pinId)) return false;
    const name = this.nameOfPin(pinId);
    this.drafts.set(pinId, { ...row });
    this.busy.add(pinId);
    this.say(null);
    this.enqueue({
      pin: pinId,
      drop: () => this.done(pinId),
      run: () => this.guard(pinId, async () => {
        await this.deletePin(pinId, name, () => this.undo.dropPin(pinId));
      }),
    });
    return true;
  }

  /** The words the Undo press says, or null when there is nothing to undo now. */
  get undoTop(): UndoEntry | null {
    return this.undo.top();
  }

  /** Undo is pressable: an act landed since the board opened, and no write is queued. */
  get canUndo(): boolean {
    return this.undo.size > 0 && !this.unconfirmed;
  }

  /** Take back the last act that landed: a place deletes the Pin, a move moves it back. */
  undoLast(): boolean {
    if (!this.canUndo) return false;
    const e = this.undo.pop()!;
    const pinId = e.pin;
    const own = this.ownSeq.get(pinId);
    const now = this.w.store.get(pinId);
    if (!now || !undoAllowed(seqOf(now), own)) {
      // Someone wrote since (or it is gone): refused without sending, said as a 412 is.
      this.undo.dropPin(pinId);
      this.say(now ? elsewhereWords(e.name, e.act === 'place') : goneWords(e.name));
      this.changed();
      return false;
    }
    const opening = this.opening;
    if (e.act === 'move' && e.from) {
      const back = e.from;
      this.drafts.set(pinId, { ...now, x: back.x, y: back.y });
      this.busy.add(pinId);
      this.say(null);
      this.enqueue({
        pin: pinId,
        drop: () => this.done(pinId),
        run: () => this.guard(pinId, async () => {
          await this.patchPin(pinId, { x: back.x, y: back.y }, e.name, true, (got) => this.landed(pinId, got, null, opening));
        }),
      });
      return true;
    }
    this.drafts.set(pinId, { ...now });
    this.busy.add(pinId);
    this.say(null);
    this.enqueue({
      pin: pinId,
      drop: () => this.done(pinId),
      run: () => this.guard(pinId, async () => {
        await this.deletePin(pinId, e.name, () => undefined);
      }),
    });
    return true;
  }

  /** A patch tied to the seq held when it is sent; its answer, a 412, a 404 or 410, or a lost one. */
  private async patchPin(pinId: string, xy: { x: number; y: number }, name: string, undoing: boolean, onLanded: (row: Row) => void): Promise<void> {
    const ifMatch = seqOf(this.w.store.get(pinId));
    if (ifMatch === null) {
      if (!this.w.store.has(pinId)) return this.say(goneWords(name));
      return this.say(`${name} was not saved: OnlyWorlds did not say which version of it this page read.`);
    }
    try {
      onLanded(await this.client.patch('pin', pinId, xy, ifMatch));
    } catch (e) {
      if (e instanceof OwPreconditionFailedError) {
        if (e.current) this.w.store.put('pin', [e.current as Row]);
        this.undo.dropPin(pinId);
        return this.say(elsewhereWords(name));
      }
      if (isApi(e, 404) || isApi(e, 410)) {
        this.pinGone(pinId, isApi(e, 410) ? goneSeq(e) : null);
        return this.say(goneWords(name));
      }
      if (e instanceof OwProposedError || isApi(e, 202)) return this.say(PROPOSAL_LINE);
      if (e instanceof LostAnswer) return this.settleLost(pinId, name, (row) => (Number(row.x) === xy.x && Number(row.y) === xy.y ? (onLanded(row), true) : false));
      if (undoing) this.undo.dropPin(pinId);
      this.say(this.trouble(e, name));
    }
  }

  /** A delete tied to the seq held when it is sent. 204 (or a 404 or 410: the Pin is gone either way) takes it out. */
  private async deletePin(pinId: string, name: string, onRefused: () => void): Promise<void> {
    const ifMatch = seqOf(this.w.store.get(pinId));
    if (ifMatch === null) {
      if (!this.w.store.has(pinId)) return this.say(goneWords(name));
      return this.say(`${name} was not taken off: OnlyWorlds did not say which version of it this page read.`);
    }
    try {
      await this.client.delete('pin', pinId, ifMatch);
      this.pinGone(pinId);
    } catch (e) {
      if (e instanceof OwPreconditionFailedError) {
        if (e.current) this.w.store.put('pin', [e.current as Row]);
        this.undo.dropPin(pinId);
        return this.say(elsewhereWords(name, true));
      }
      if (isApi(e, 404) || isApi(e, 410)) {
        this.pinGone(pinId, isApi(e, 410) ? goneSeq(e) : null);
        return this.say(goneWords(name));
      }
      if (e instanceof LostAnswer) {
        // Gone when read: the take out landed. Still there: it did not.
        return this.settleLost(pinId, name, () => false, true);
      }
      onRefused();
      this.say(this.trouble(e, name));
    }
  }

  /**
   * A patch or delete whose answer was lost: one read of the Pin, drawn as found. If the read shows
   * the act landed (a move's x and y as sent; a take out answered 404 or 410), it counts as landed.
   */
  private async settleLost(pinId: string, name: string, landedIf: (row: Row) => boolean, deleting = false): Promise<void> {
    let row: Row;
    try {
      row = await this.client.get('pin', pinId);
    } catch (e) {
      if (isApi(e, 404) || isApi(e, 410)) {
        this.pinGone(pinId, isApi(e, 410) ? goneSeq(e) : null);
        if (!deleting) this.say(goneWords(name));
        return;
      }
      return this.say(NOT_CONFIRMED_LINE);
    }
    this.w.store.put('pin', [row]);
    if (landedIf(row)) return;
    // Not landed: Undo keeps its entries, and refuses them unsent if the read shows another hand's seq.
    this.say(NOT_CONFIRMED_LINE);
  }

  // ---- a Map

  /** New map: made with a minted id and key, 2000 by 2000. Answers the row, or the words of what did not happen. */
  makeMap(name: string, size: number): Promise<{ row: Row } | { words: string }> {
    const id = crypto.randomUUID();
    const key = crypto.randomUUID();
    const body = { id, name, width: size, height: size };
    return new Promise((done) => {
      this.enqueue({
        pin: null,
        drop: () => done({ words: 'The map was not made: this world needs its PIN to save changes.' }),
        run: async () => {
          const got = await this.create('map', id, body, key);
          if ('row' in got) {
            this.w.store.put('map', [got.row]);
            this.w.pinCounts?.set(id, 0);
            const types = this.w.meta.counts?.types;
            if (types && typeof types.map === 'number') types.map += 1;
            this.o.onMapMade?.(got.row);
            return done({ row: got.row });
          }
          if ('gone' in got) return done({ words: 'The map was made, and has since been taken out of the world.' });
          if ('lost' in got) return done({ words: 'OnlyWorlds did not confirm the map was made. Read the world’s maps again to see.' });
          try {
            done({ words: this.trouble(got.refused, 'The map').replace(/^The map was not saved/, 'The map was not made') });
          } catch (e) {
            if (e instanceof PinNeeded) {
              // Held: the same act is sent again once the PIN is taken; this promise waits for it.
              throw e;
            }
            done({ words: 'The map was not made: the page met an error of its own.' });
          }
        },
      });
    });
  }
}
