// A world's board writes: placing, moving and taking out Pins, making a Map, and undoing what
// landed. It lives and dies with the world's state the page holds (`ws`), not with the view: an
// answer that lands after Back, or after the route is read again, has somewhere to go. Leaving the
// world while anything is unconfirmed is asked first by the page, and Leave abandons what was not
// sent (see `abandon`).
//
// One write at a time, in the order acted, each awaited before the next is sent. A Pin with a write
// queued or in flight takes no act, and Undo does nothing while any write is queued. Every patch and
// delete is tied to the seq the person saw when they acted (a drag's grab, a take out's press; an
// undo's is the board's own last write): if the store has moved past it by the time the write is
// sent, another hand wrote since, and the write is refused without sending. A lost answer is settled
// by one read, never by a silent resend (a create's resend carries the same id, key and bytes); a
// create whose settling read is lost too stays drawn as saving and is settled again at the next act
// or a Try again. The first Pin write that meets a world's PIN is held, drawn as saving, with the
// queue behind it, until the PIN is typed and checked once by `/me`; then the same act is sent
// again. New map is never held: its 401 wrote nothing, so its form asks for the PIN in place.
import { OwApiError, OwPreconditionFailedError, OwProposedError } from '@onlyworlds/sdk';
import {
  elementGoneWords, elsewhereWords, goneWords, KEY_NOT_MADE_LINE, KEY_REFUSED_LINE, keyWords, leftWords, MAP_LOST_LINE, mapNeedsPinWords, mapGoneWords, NO_NAME, NOT_CONFIRMED_LINE, NOT_CONFIRMED_UNREAD_LINE, PAGE_ERROR_LINE,
  PIN_ASK_LINE, pinCancelledWords, PIN_PERSON_ASK_LINE, PIN_REQUIRED_LINE, PIN_WRONG_LINE, pinWallWords, PROPOSAL_LINE, refusalWords, SIGN_IN_AGAIN_LINE, undoAllowed, UndoStack, type NotDone, type UndoEntry,
} from '../core/board';
import { linkId, str } from '../core/rows';
import { seqOf, type WorldStore } from '../core/store';
import type { Row } from '../core/types';
import { KeyEnded, LostAnswer, MintFailed, type WriteClient } from '../net/write';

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
  /** The PINs keel refused for this key, kept for the whole page (the key form shares it): never sent again. */
  refused?: Set<string>;
  /** The PIN the write client starts with (checked at the key form), or null. */
  pin?: string | null;
  /** A co-builder's key: the PIN asked is their own account's, never the world's. */
  person?: boolean;
  /** A sign-in's board (owner or co-builder): the PIN is named "your OnlyWorlds PIN". */
  signedIn?: boolean;
  /** The PIN this key now saves with: a refused one is null (the page forgets it), a taken one is kept. */
  onPin?: (pin: string | null) => void;
  /**
   * A signed-in co-builder: their own account PIN is asked before the first write (never sent to
   * learn it is needed). A Pin act waits for it held; New map asks for it in its form.
   */
  askFirst?: boolean;
  /** The board's tools are off from the start, with this line (a sign-in whose account has no PIN). */
  off?: string | null;
  /** The tools went off (the mint answered `pin_required`): the page draws the map again without them. */
  onOff?: (line: string) => void;
}

/** Why an act left the queue unsent. */
type DropWhy = 'pin' | 'error' | 'key';

/** One write, queued. */
interface Act {
  /** The Pin it writes, or null (a Map). */
  pin: string | null;
  /** Whose act it is, and what it would not do, for the words when no key could be made for it. */
  name: string;
  notDone: NotDone;
  run(): Promise<void>;
  /** Taken off the queue unsent (a PIN never given, the page's own error, no key): its saving look goes. `words` says why, when the act says it itself (New map). */
  drop(why: DropWhy, words?: string): void;
  /** An unsettled create's settling: never dropped, only put back to wait (it may have landed). */
  unsettled?: boolean;
}

/** The act met the PIN wall's "A PIN is required" (or a PIN refused): it is held, and the PIN asked. */
class PinNeeded extends Error {
  constructor(readonly wrong: boolean) {
    super('pin needed');
  }
}

const isApi = (e: unknown, status: number, code?: string): e is OwApiError => e instanceof OwApiError && e.status === status && (code === undefined || e.code === code);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * An answer from the front of the server, not keel's own: a gateway 502, 503 or 504, or one of the
 * host's 52x. It can come after keel wrote, so it is a lost answer, settled by a read.
 */
export function isGateway(e: unknown): boolean {
  return e instanceof OwApiError && (e.status === 502 || e.status === 503 || e.status === 504 || (e.status >= 520 && e.status <= 529));
}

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

/** A create's id, key and body, kept so a resend is the same request. */
export interface CreateAttempt {
  id: string;
  key: string;
  body: Record<string, unknown>;
}

type CreateResult = { row: Row } | { gone: number | null } | { lost: true } | { refused: unknown };

/**
 * New map's answer: the row; or the words of what did not happen (with the attempt when a check may
 * still find it landed); or, for a world with a PIN, the PIN to ask for in the form (nothing was
 * written: the same attempt is sent again once the PIN is taken).
 */
export type MapResult = { row: Row } | { words: string; attempt?: CreateAttempt; lost?: boolean } | { pin: PinAsk; attempt: CreateAttempt };

/** What the board still has unconfirmed, for the leave dialog's words. */
export interface Pending {
  /** A write is on the wire now; it finishes on its own. */
  inFlight: boolean;
  /** Acts held for the PIN (the held one and every one behind it). */
  forPin: number;
  /** Acts waiting their turn (nothing held). */
  queued: number;
  /** Creates whose answer and read were both lost. */
  unsettled: number;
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
  /** The last word offers Try again (a create not yet settled). */
  statusRetry = false;
  /** The last word has been on screen: the next opening of the board need not say it again. */
  private statusShown = false;
  /** The PIN asked for a held act. */
  ask: PinAsk | null = null;
  private queue: Act[] = [];
  private running = false;
  /** The act on the wire now, when it is not held. */
  private current: Act | null = null;
  private held: Act | null = null;
  /** Creates whose answer and settling read were both lost: drawn as saving, settled again later. */
  private unsettled: Act[] = [];
  private readonly refused: Set<string>;
  private listeners = new Set<() => void>();
  /** Each opening of a board page; an act landing for an earlier opening is not put on Undo. */
  private opening = 0;
  /** The PIN as it was last taken; never sent again once refused. */
  private pin: string | null;
  /** The tools are off, with this line: no act is taken (a sign-in whose account has no PIN). */
  off: string | null;
  /** The pump's run now, for a sign-out that waits for the write in flight. */
  private pumping: Promise<void> | null = null;
  /** The sign-in ended (or was signed out): every act after is refused, with this line. */
  private endedLine: string | null = null;
  /** The act on the wire waits for its key to be made: an end now drops it unsent, and counts it. */
  private preparing = false;

  constructor(
    readonly client: WriteClient,
    private readonly w: BoardWorld,
    private readonly o: BoardOptions = {},
  ) {
    this.refused = o.refused ?? new Set();
    this.pin = o.pin ?? null;
    this.off = o.off ?? null;
  }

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

  private say(text: string | null, retry = false): void {
    this.status = text;
    this.statusRetry = !!text && retry;
    this.statusShown = false;
  }

  /** The last word was drawn on a board page. */
  shown(): void {
    if (this.status) this.statusShown = true;
  }

  /** A write is queued, in flight, held for the PIN, or not yet settled: the page asks before it is left. */
  get unconfirmed(): boolean {
    return this.running || this.queue.length > 0 || this.held !== null || this.unsettled.length > 0;
  }

  /** What is unconfirmed now, by kind: the leave dialog says each. */
  pending(): Pending {
    const held = this.held ? 1 + this.queue.filter((a) => !a.unsettled).length : 0;
    return {
      inFlight: this.current !== null,
      forPin: held,
      queued: this.held ? 0 : this.queue.filter((a) => !a.unsettled).length,
      unsettled: this.unsettled.length + this.queue.filter((a) => a.unsettled).length,
    };
  }

  /**
   * Leave, asked and answered: the write on the wire finishes on its own (writes take no page signal)
   * and its answer goes nowhere visible; queued and held acts are dropped, nothing sent; unsettled
   * creates are left as they are on keel (the next open reads the map fresh).
   */
  abandon(): void {
    const acts = [...(this.held ? [this.held] : []), ...this.queue];
    this.held = null;
    this.queue = [];
    this.ask = null;
    let dropped = 0;
    for (const a of acts) {
      if (!a.unsettled) dropped++;
      this.dropOrKeep(a, 'pin');
    }
    // Said where the board is drawn again (a Leave that lands back on this world); kept creates keep Try again.
    if (dropped) this.say(leftWords(dropped), this.unsettled.length > 0);
    this.changed();
  }

  /** The held act waits for the PIN. */
  get waitingForPin(): boolean {
    return this.held !== null;
  }

  /** A Pin may be dragged, taken out or undone only with no write of its own queued. */
  canAct(pin: string): boolean {
    return !this.busy.has(pin) && this.open_;
  }

  /** The board takes acts: its tools are not off and its sign-in has not ended. */
  private get open_(): boolean {
    return this.off === null && this.endedLine === null;
  }

  /** The seq the store holds for a Pin now: what a person acting on it now has seen. */
  seen(pinId: string): number | null {
    return seqOf(this.w.store.get(pinId));
  }

  /** A board page opened: Undo starts empty, and a word already on screen is not said again. */
  open(): void {
    this.opening++;
    this.undo.clear();
    if (this.statusShown) this.say(null);
  }

  /** The board's page was left: Undo is emptied; a word not yet seen stays for the next opening. */
  leave(): void {
    this.opening++;
    this.undo.clear();
  }

  /** The element's name, or the Pin's own, for the words. */
  nameOfPin(pinId: string): string {
    const pin = this.w.store.get(pinId) ?? this.drafts.get(pinId);
    const el = pin ? linkId(pin.element_id) : null;
    return (el && str(this.w.store.get(el), 'name')) || str(pin, 'name') || NO_NAME;
  }

  // ---- the queue

  /** A new act: any create not yet settled is settled again first (not while an act is held). */
  private enqueue(act: Act): void {
    this.requeueUnsettled();
    this.queue.push(act);
    this.changed();
    void this.pump();
  }

  private requeueUnsettled(): void {
    if (!this.unsettled.length || this.held) return;
    this.queue.unshift(...this.unsettled);
    this.unsettled = [];
  }

  /** An act taken off unsent: an unsettled create goes back to wait, anything else is dropped. */
  private dropOrKeep(a: Act, why: DropWhy): void {
    if (a.unsettled) this.unsettled.push(a);
    else a.drop(why);
  }

  /** Try again: the creates not yet settled are read again. */
  retry(): void {
    this.say(null);
    this.requeueUnsettled();
    this.changed();
    void this.pump();
  }

  private pump(): Promise<void> {
    if (this.running || this.held) return this.pumping ?? Promise.resolve();
    this.pumping = this.pumpAll().finally(() => {
      this.pumping = null;
    });
    return this.pumping;
  }

  private async pumpAll(): Promise<void> {
    this.running = true;
    try {
      while (this.queue.length && !this.held) {
        const act = this.queue.shift()!;
        this.current = act;
        try {
          // A sign-in's key is made at the first act (one mint per world at a time); a pasted key is held already.
          if (!this.client.ready) {
            this.preparing = true;
            try {
              await this.client.prepare();
            } catch (e) {
              this.noKey(act, e);
              continue;
            } finally {
              this.preparing = false;
            }
          }
          // A signed-in co-builder's own PIN, asked before the first Pin write (New map asks in its form).
          if (this.o.askFirst && !this.client.hasPin && act.pin !== null) throw new PinNeeded(false);
          await act.run();
        } catch (e) {
          if (e instanceof PinNeeded) {
            this.held = act;
            this.ask = { text: this.askText(), error: e.wrong ? PIN_WRONG_LINE : null, checking: false };
          } else {
            console.error(e);
            this.dropOrKeep(act, 'error');
            this.say(PAGE_ERROR_LINE);
          }
        } finally {
          this.current = null;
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
  private trouble(e: unknown, name: string, notDone: NotDone): string {
    if (e instanceof OwApiError && e.status === 401 && e.param === 'API-Pin') throw new PinNeeded(this.pinRefused());
    if (e instanceof OwApiError && e.status === 429 && e.param === 'API-Pin') return pinWallWords(e.retryAfter);
    // A key a sign-in made and keel no longer takes (revoked elsewhere): forgotten, so the next act makes another.
    if (this.client.minted && e instanceof OwApiError && e.status === 401) {
      this.client.keyRefused();
      return refusalWords(name, notDone, 'minted');
    }
    if (this.client.minted && e instanceof OwApiError && e.status === 403) return refusalWords(name, notDone, 'role');
    if (e instanceof KeyEnded) return refusalWords(name, notDone, 'ended');
    if (e instanceof OwApiError && (e.status === 401 || e.status === 403)) return refusalWords(name, notDone, 'key');
    if (e instanceof OwApiError && e.status === 429) return refusalWords(name, notDone, 'pause');
    if (e instanceof OwApiError && e.status >= 500) return refusalWords(name, notDone, 'server');
    if (e instanceof OwApiError) return refusalWords(name, notDone, 'change');
    if (e instanceof LostAnswer) return NOT_CONFIRMED_UNREAD_LINE;
    throw e;
  }

  /** The PIN is the person's own (signed in, or a co-builder's key), else the owner's (an owner's pasted key). */
  private get ownPin(): boolean {
    return !!(this.o.person || this.o.signedIn);
  }

  /** The words a PIN is asked with, one name per road. */
  askText(): string {
    return this.ownPin ? PIN_PERSON_ASK_LINE : PIN_ASK_LINE;
  }

  /**
   * A write answered "A PIN is required" or "Incorrect PIN": a PIN the client held was refused, so
   * it is never sent again and the page forgets it. Answers whether one was held (a wrong PIN).
   */
  private pinRefused(): boolean {
    const wrong = this.client.hasPin;
    if (wrong) {
      if (this.pin) this.refused.add(this.pin);
      this.pin = null;
      this.client.setPin(null);
      this.o.onPin?.(null);
    }
    return wrong;
  }

  /**
   * A PIN typed now, checked once by `/me` (never by resending a write): taken by the client when
   * right. Answers null when taken, else the words to say in the ask.
   */
  async checkPin(typed: string): Promise<string | null> {
    const pin = typed.trim();
    if (!pin) return 'Type the PIN first.';
    if (this.refused.has(pin)) return PIN_WRONG_LINE;
    try {
      await this.client.checkPin(pin);
    } catch (e) {
      // A wrong PIN is a 401 that names the PIN; any other 401 is the key itself.
      if (e instanceof OwApiError && e.status === 401 && e.param === 'API-Pin') {
        this.refused.add(pin);
        return PIN_WRONG_LINE;
      }
      // A sign-in's key not made (no act had made it yet): the PIN was not checked.
      if (e instanceof MintFailed && e.why === 'pin-required') {
        this.turnOff(PIN_REQUIRED_LINE, null);
        return PIN_REQUIRED_LINE;
      }
      if (e instanceof MintFailed && (e.why === 'refused' || e.why === 'lost')) return KEY_NOT_MADE_LINE;
      if (e instanceof MintFailed || e instanceof KeyEnded) return SIGN_IN_AGAIN_LINE;
      if (this.client.minted && e instanceof OwApiError && e.status === 401) {
        this.client.keyRefused();
        return KEY_REFUSED_LINE;
      }
      if (e instanceof OwApiError && (e.status === 401 || e.status === 403)) return 'OnlyWorlds did not accept this key. Open the world again with a write key.';
      if (e instanceof OwApiError && e.status === 429 && e.param === 'API-Pin') return pinWallWords(e.retryAfter, false);
      if (e instanceof LostAnswer) return 'The PIN check did not reach OnlyWorlds. Try again.';
      return 'OnlyWorlds could not check the PIN. Try again.';
    }
    this.pin = pin;
    this.client.setPin(pin);
    this.o.onPin?.(pin);
    return null;
  }

  /** A PIN typed now for the held act: checked once by `/me`, then the same act is sent again. */
  async submitPin(typed: string): Promise<void> {
    const ask = this.ask;
    if (!ask || ask.checking) return;
    ask.checking = true;
    ask.error = null;
    this.changed();
    const wrong = await this.checkPin(typed);
    ask.checking = false;
    if (wrong) {
      ask.error = wrong;
      return this.changed();
    }
    this.ask = null;
    const act = this.held;
    this.held = null;
    if (act) this.queue.unshift(act);
    this.changed();
    void this.pump();
  }

  /** The PIN not given: the held act and every act behind it are dropped unsent; an unsettled create goes back to wait. */
  cancelPin(): void {
    const acts = [...(this.held ? [this.held] : []), ...this.queue];
    this.held = null;
    this.queue = [];
    this.ask = null;
    for (const a of acts) this.dropOrKeep(a, 'pin');
    this.say(pinCancelledWords(this.ownPin), this.unsettled.length > 0);
    this.changed();
  }

  // ---- a sign-in's key

  /**
   * No key could be made for an act (nothing was sent on it). The account with no PIN of its own
   * turns the tools off for this person, every act waiting dropped; the sign-in ending is said by the
   * page (see `end`); a refusal or no answer drops this act with its words, and the next act tries again.
   */
  private noKey(act: Act, e: unknown): void {
    const why = e instanceof MintFailed ? e.why : e instanceof KeyEnded ? 'closed' : null;
    if (why === null) {
      console.error(e);
      act.drop('error');
      this.say(PAGE_ERROR_LINE);
    } else if (why === 'pin-required') {
      this.turnOff(PIN_REQUIRED_LINE, act);
      return;
    } else if (why === 'ended' || why === 'closed') {
      act.drop('key', this.endedLine ?? SIGN_IN_AGAIN_LINE);
      if (!this.endedLine) this.say(SIGN_IN_AGAIN_LINE);
    } else {
      const words = keyWords(act.name, act.notDone, why === 'lost' ? 'lost' : 'refused');
      act.drop('key', words);
      this.say(words);
    }
    this.changed();
  }

  /** The tools go off with this line: the act that met it and every act waiting are dropped unsent. */
  private turnOff(line: string, act: Act | null): void {
    const acts = [...(act ? [act] : []), ...(this.held ? [this.held] : []), ...this.queue];
    this.held = null;
    this.queue = [];
    this.ask = null;
    this.off = line;
    for (const a of acts) {
      if (a.unsettled) this.unsettled.push(a);
      else a.drop('key', line);
    }
    this.say(line);
    this.changed();
    this.o.onOff?.(line);
  }

  /**
   * The sign-in ended, or is being signed out: every act not yet sent is dropped (an unsettled create
   * too, since no key is left to settle it with), the key and PIN are dropped, and nothing more is
   * sent on the key. The write on the wire finishes on its own: `idle()` says when. Answers how many
   * changes were dropped unsent.
   */
  end(line: string): number {
    if (this.endedLine !== null) return 0;
    this.endedLine = line;
    const acts = [...(this.held ? [this.held] : []), ...this.queue, ...this.unsettled];
    this.held = null;
    this.queue = [];
    this.unsettled = [];
    this.ask = null;
    let dropped = 0;
    for (const a of acts) {
      if (!a.unsettled) dropped++;
      a.drop('key', line);
    }
    // The act whose key is being made is never sent now (the client ends below): it counts too, and is
    // dropped when its mint answers.
    if (this.preparing && this.current && !this.current.unsettled) dropped++;
    this.client.end();
    this.say(line);
    this.changed();
    return dropped;
  }

  /** The write in flight (if any) has finished; at once when none is. */
  idle(): Promise<void> {
    return this.pumping ?? Promise.resolve();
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
   * A create whose answer is lost (or a gateway's, or `id_conflict`, or `idempotency_in_flight`) is
   * settled by a read of its minted id: 200 landed; 410 landed and was removed since (never sent
   * again); 404 sent again with the same id, key and first bytes. A read lost too answers `lost`.
   */
  private async settleCreate(type: string, a: CreateAttempt, first: unknown): Promise<CreateResult> {
    let last = first;
    for (let i = 0; i < 6; i++) {
      if (isApi(last, 409, 'idempotency_in_flight')) await sleep(Math.min(10, Math.max(1, (last as OwApiError).retryAfter ?? 1)) * 1000);
      try {
        return { row: await this.client.get(type, a.id) };
      } catch (e) {
        if (e instanceof LostAnswer || isGateway(e)) return { lost: true };
        if (isApi(e, 410)) return { gone: goneSeq(e) };
        if (!isApi(e, 404)) return { refused: e };
      }
      try {
        return { row: await this.client.create(type, a.body, a.key) };
      } catch (e) {
        if (this.settles(e)) {
          last = e;
          continue;
        }
        return { refused: e };
      }
    }
    return { lost: true };
  }

  /** A create's answer that only a read can settle. */
  private settles(e: unknown): boolean {
    return e instanceof LostAnswer || isGateway(e) || isApi(e, 409, 'id_conflict') || isApi(e, 409, 'idempotency_in_flight') || isApi(e, 409, 'idempotency_error');
  }

  private async create(type: string, a: CreateAttempt): Promise<CreateResult> {
    try {
      return { row: await this.client.create(type, a.body, a.key) };
    } catch (e) {
      if (this.settles(e)) return this.settleCreate(type, a, e);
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

  /**
   * A Pin for an element, made at a point of the frame (already rounded and clamped). Answers the new
   * Pin's id, or '' when the board takes no act (its tools off, its sign-in ended).
   */
  place(mapId: string, el: { id: string; type: string; name: string }, x: number, y: number): string {
    if (!this.open_) return '';
    const id = crypto.randomUUID();
    const a: CreateAttempt = { id, key: crypto.randomUUID(), body: { id, name: el.name, map: mapId, element_type: el.type, element_id: el.id, x, y } };
    const name = el.name || NO_NAME;
    const opening = this.opening;
    this.drafts.set(id, { ...a.body, id, type: 'pin' });
    this.busy.add(id);
    this.say(null);
    const settle = (got: CreateResult): void => {
      if ('row' in got) {
        this.count(mapId, 1);
        this.landed(id, got.row, { act: 'place', pin: id, name }, opening);
        this.done(id);
      } else if ('gone' in got) {
        this.w.store.remove(id, got.gone);
        this.done(id);
        this.say(goneWords(name));
      } else if ('lost' in got) {
        // Neither the answer nor a read of it came: it may have landed. It stays drawn as saving,
        // and is read again at the next act or a Try again; it is never made a second time.
        this.unsettled.push({ pin: id, name, notDone: 'saved', unsettled: true, drop: () => this.done(id), run: async () => settle(await this.settleCreate('pin', a, null)) });
        this.say(`The save of ${name} was not confirmed, and OnlyWorlds could not be reached to check. It stays drawn as saving until it is: press Try again.`, true);
      } else {
        const e = got.refused;
        // trouble() throws for the PIN: the act is held and keeps its saving look.
        const words = e instanceof OwApiError && e.code === 'invalid_link' ? (e.param === 'map' ? mapGoneWords(name) : elementGoneWords(name)) : this.trouble(e, name, 'saved');
        this.done(id);
        this.say(words);
      }
    };
    this.enqueue({ pin: id, name, notDone: 'saved', drop: () => this.done(id), run: async () => settle(await this.create('pin', a)) });
    return id;
  }

  /**
   * A Pin moved to a point (already rounded and clamped). `seen` is the seq the person saw when they
   * took hold of it (a drag's grab); without one, the seq held now.
   */
  move(pinId: string, x: number, y: number, seen?: number | null): boolean {
    const row = this.w.store.get(pinId);
    if (!row || !this.canAct(pinId)) return false;
    const from = { x: Number(row.x), y: Number(row.y) };
    if (from.x === x && from.y === y) return false;
    const was = seen === undefined ? seqOf(row) : seen;
    const name = this.nameOfPin(pinId);
    const opening = this.opening;
    this.drafts.set(pinId, { ...row, x, y });
    this.busy.add(pinId);
    this.say(null);
    this.enqueue({
      pin: pinId,
      name,
      notDone: 'saved',
      drop: () => this.done(pinId),
      run: () => this.guard(pinId, () => this.patchPin(pinId, { x, y }, was, name, 'saved', (got) => this.landed(pinId, got, { act: 'move', pin: pinId, name, from }, opening))),
    });
    return true;
  }

  /** The selected Pin taken off its map (the element stays in the world). Not undoable. Its seq is the one seen at the press. */
  takeOut(pinId: string): boolean {
    const row = this.w.store.get(pinId);
    if (!row || !this.canAct(pinId)) return false;
    const was = seqOf(row);
    const name = this.nameOfPin(pinId);
    this.drafts.set(pinId, { ...row });
    this.busy.add(pinId);
    this.say(null);
    this.enqueue({
      pin: pinId,
      name,
      notDone: 'taken off',
      drop: () => this.done(pinId),
      run: () => this.guard(pinId, () => this.deletePin(pinId, was, name, 'taken off', () => this.undo.dropPin(pinId))),
    });
    return true;
  }

  /** The words the Undo press says, or null when there is nothing to undo now. */
  get undoTop(): UndoEntry | null {
    return this.undo.top();
  }

  /** Undo is pressable: an act landed since the board opened, and no write is queued. */
  get canUndo(): boolean {
    return this.undo.size > 0 && !this.unconfirmed && this.open_;
  }

  /** Take back the last act that landed: a place deletes the Pin, a move moves it back. Its seq is ownSeq. */
  undoLast(): boolean {
    if (!this.canUndo) return false;
    const e = this.undo.pop()!;
    const pinId = e.pin;
    const own = this.ownSeq.get(pinId);
    const now = this.w.store.get(pinId);
    const notDone: NotDone = e.act === 'place' ? 'taken off' : 'undone';
    if (!now || !undoAllowed(seqOf(now), own)) {
      // Someone wrote since (or it is gone): refused without sending, said as a 412 is.
      this.undo.dropPin(pinId);
      this.say(now ? elsewhereWords(e.name, notDone) : goneWords(e.name));
      this.changed();
      return false;
    }
    const opening = this.opening;
    const was = own ?? null;
    this.busy.add(pinId);
    this.say(null);
    if (e.act === 'move' && e.from) {
      const back = e.from;
      this.drafts.set(pinId, { ...now, x: back.x, y: back.y });
      this.enqueue({
        pin: pinId,
        name: e.name,
        notDone: 'undone',
        drop: () => this.done(pinId),
        run: () => this.guard(pinId, () => this.patchPin(pinId, back, was, e.name, 'undone', (got) => this.landed(pinId, got, null, opening))),
      });
      return true;
    }
    this.drafts.set(pinId, { ...now });
    this.enqueue({
      pin: pinId,
      name: e.name,
      notDone: 'taken off',
      drop: () => this.done(pinId),
      run: () => this.guard(pinId, () => this.deletePin(pinId, was, e.name, 'taken off', () => undefined)),
    });
    return true;
  }

  /**
   * At send time: the seq seen at the act, refused without sending when the store moved past it
   * (another hand wrote since, and a read brought it in). Answers the seq to send, or null (said).
   */
  private sendable(pinId: string, was: number | null, name: string, notDone: NotDone): number | null {
    const row = this.w.store.get(pinId);
    if (!row) {
      this.say(goneWords(name));
      return null;
    }
    const now = seqOf(row);
    if (was === null || now === null) {
      this.say(refusalWords(name, notDone, 'version'));
      return null;
    }
    if (now !== was) {
      this.undo.dropPin(pinId);
      this.say(elsewhereWords(name, notDone));
      return null;
    }
    return was;
  }

  /** A patch tied to the seq seen at the act; its answer, a 412, a 404 or 410, or a lost one. */
  private async patchPin(pinId: string, xy: { x: number; y: number }, was: number | null, name: string, notDone: NotDone, onLanded: (row: Row) => void): Promise<void> {
    const ifMatch = this.sendable(pinId, was, name, notDone);
    if (ifMatch === null) return;
    try {
      onLanded(await this.client.patch('pin', pinId, xy, ifMatch));
    } catch (e) {
      if (e instanceof OwPreconditionFailedError) {
        if (e.current) this.w.store.put('pin', [e.current as Row]);
        this.undo.dropPin(pinId);
        return this.say(elsewhereWords(name, notDone));
      }
      if (isApi(e, 404) || isApi(e, 410)) {
        this.pinGone(pinId, isApi(e, 410) ? goneSeq(e) : null);
        return this.say(goneWords(name));
      }
      if (e instanceof OwProposedError || isApi(e, 202)) return this.say(PROPOSAL_LINE);
      if (e instanceof LostAnswer || isGateway(e)) return this.settleLost(pinId, name, (row) => (Number(row.x) === xy.x && Number(row.y) === xy.y ? (onLanded(row), true) : false));
      if (notDone === 'undone') this.undo.dropPin(pinId);
      this.say(this.trouble(e, name, notDone));
    }
  }

  /** A delete tied to the seq seen at the act. 204 (the Pin gone, or gone already) takes it out. */
  private async deletePin(pinId: string, was: number | null, name: string, notDone: NotDone, onRefused: () => void): Promise<void> {
    const ifMatch = this.sendable(pinId, was, name, notDone);
    if (ifMatch === null) return;
    try {
      await this.client.delete('pin', pinId, ifMatch);
      this.pinGone(pinId);
    } catch (e) {
      if (e instanceof OwPreconditionFailedError) {
        if (e.current) this.w.store.put('pin', [e.current as Row]);
        this.undo.dropPin(pinId);
        return this.say(elsewhereWords(name, notDone));
      }
      if (isApi(e, 404) || isApi(e, 410)) {
        this.pinGone(pinId, isApi(e, 410) ? goneSeq(e) : null);
        return this.say(goneWords(name));
      }
      // Gone when read: the take out landed. Still there: it did not.
      if (e instanceof LostAnswer || isGateway(e)) return this.settleLost(pinId, name, () => false, true);
      onRefused();
      this.say(this.trouble(e, name, notDone));
    }
  }

  /**
   * A patch or delete whose answer was lost: one read of the Pin, drawn as found. If the read shows
   * the act landed (a move's x and y as sent; a take out answered 404 or 410), it counts as landed.
   * "The map shows what OnlyWorlds has now" is said only when that read came back.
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
      return this.say(NOT_CONFIRMED_UNREAD_LINE);
    }
    this.w.store.put('pin', [row]);
    if (landedIf(row)) return;
    // Not landed: Undo keeps its entries, and refuses them unsent if the read shows another hand's seq.
    this.say(NOT_CONFIRMED_LINE);
  }

  // ---- a Map

  /**
   * New map: made with a minted id and key, 2000 by 2000. Answers the row, or the words of what did
   * not happen. It is never held: a world's PIN answers `pin` (nothing was written), and the form
   * asks for it in place and sends the same attempt again (`how: 'send'`). A lost answer whose read
   * was lost too answers its attempt with `lost`: pressed again (`how: 'settle'`), the same id, key
   * and bytes are read and, if not there, sent again. Behind a held Pin act it waits its turn.
   */
  makeMap(name: string, size: number, again?: CreateAttempt, how: 'send' | 'settle' = again ? 'settle' : 'send'): Promise<MapResult> {
    const id = again?.id ?? crypto.randomUUID();
    const a: CreateAttempt = again ?? { id, key: crypto.randomUUID(), body: { id, name, width: size, height: size } };
    if (!this.open_) return Promise.resolve({ words: this.off ?? this.endedLine ?? SIGN_IN_AGAIN_LINE });
    return new Promise((done) => {
      this.enqueue({
        pin: null,
        name: 'The map',
        notDone: 'made',
        drop: (why, words) => done({ words: words ?? (why === 'pin' ? mapNeedsPinWords(this.ownPin) : 'The map was not made. Try again.'), attempt: why === 'error' ? a : undefined }),
        run: async () => {
          // A signed-in co-builder's own PIN, asked in the form before the Map is sent (nothing written yet).
          if (this.o.askFirst && !this.client.hasPin && how === 'send') return done({ pin: { text: this.askText(), error: null, checking: false }, attempt: a });
          const got = how === 'settle' ? await this.settleCreate('map', a, null) : await this.create('map', a);
          if ('row' in got) {
            this.w.store.put('map', [got.row]);
            this.w.pinCounts?.set(a.id, 0);
            const types = this.w.meta.counts?.types;
            if (types && typeof types.map === 'number') types.map += 1;
            this.o.onMapMade?.(got.row);
            return done({ row: got.row });
          }
          if ('gone' in got) return done({ words: 'The map was made, and has since been taken out of the world.' });
          if ('lost' in got) return done({ words: MAP_LOST_LINE, attempt: a, lost: true });
          const e = got.refused;
          if (e instanceof OwApiError && e.status === 401 && e.param === 'API-Pin') {
            const wrong = this.pinRefused();
            return done({ pin: { text: this.askText(), error: wrong ? PIN_WRONG_LINE : null, checking: false }, attempt: a });
          }
          done({ words: this.trouble(e, 'The map', 'made') });
        },
      });
    });
  }
}
