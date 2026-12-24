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
import { fieldLabel, OwApiError, OwPreconditionFailedError, OwProposedError } from '@onlyworlds/sdk';
import {
  BACK_AS_YOURS_LINE, backAlreadyWords, clampDrop, holderGoneWords, madeAtHomeWords, LINK_PROPOSAL_LINE, madeGoneWords, madeMapGoneWords, madeNotPlacedWords, notMadeWords, oldGoneWords, otherGoneWords, relationMadeWords, sketchesDroppedWords, staysWords, tooManyLinksWords, type Sketch,
  elementGoneWords, elsewhereWords, goneWords, KEY_NOT_MADE_LINE, KEY_REFUSED_LINE, keyWords, leftWords, MAP_LOST_LINE, mapNeedsPinWords, mapGoneWords, NO_NAME, NOT_CONFIRMED_LINE, NOT_CONFIRMED_UNREAD_LINE, PAGE_ERROR_LINE,
  PIN_ASK_LINE, pinCancelledWords, PIN_PERSON_ASK_LINE, PIN_REQUIRED_LINE, PIN_THEN_AGAIN_LINE, PIN_WRONG_LINE, pinWallWords, PROPOSAL_LINE, refusalWords, SIGN_IN_AGAIN_LINE, redoWords, undoAllowed, UndoStack, undoWords, type NotDone, type UndoEntry,
} from '../core/board';
import { putBackBody, readsAs } from '../core/put-back';
import { holdsLink, type Offer, type RelationPlan } from '../core/link';
import { linkId, str, withoutUnknown } from '../core/rows';
import { seqOf, type WorldStore } from '../core/store';
import type { Row } from '../core/types';
import type { Shape } from '../core/outline';
import { ZoneActs } from './zones';
import { KeyEnded, LostAnswer, MintFailed, type WriteClient } from '../net/write';

/** The parts of a world's state the board's writes keep true. */
export interface BoardWorld {
  store: WorldStore;
  pinCounts: Map<string, number> | null;
  /** The element page's cache, by `type:id` and `:id`. */
  elements: Map<string, unknown>;
  meta: { counts?: { types?: Record<string, unknown> } | null };
  /** The elements list's rows, by type, as read: an element made here joins it, one gone leaves it. */
  lists?: Map<string, Row[]>;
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
  /** The world's name, for words said away from it (a promote cut short, said at the home). */
  worldName?: string;
  /** The tools went off (the mint answered `pin_required`): the page draws the map again without them. */
  onOff?: (line: string) => void;
  /**
   * A promote's element landed after the sign-in ended (its create was on the wire at the sign-out or
   * the key's end): its Pin is never sent, and these words go where the page now is (the home).
   */
  onMadeAfterEnd?: (words: string) => void;
}

/** Why an act left the queue unsent. */
type DropWhy = 'pin' | 'error' | 'key';

/** One act, queued: one write, or an outline's many. */
export interface Act {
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
  /** Whether it still has something to send after the write on the wire. */
  more?(): boolean;
  /** No key could be made for it now, or it was put back to wait: it waits for Try again in place of being dropped, and is told. */
  waits?(): void;
  /** Whether any of it was ever sent. An act that waits and says no is as unsent as a queued one; one that does not say may be in. */
  mayBeIn?(): boolean;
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
export function goneSeq(e: OwApiError): number | null {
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
  /** Acts on the wire now with more to send: leaving lets them go on, a sign-out cuts them short. */
  cut?: number;
  /** A drawing or a changed outline on the map, not sent yet. */
  drawing?: OpenDrawing | null;
  /** What was drawn or changed, sent and refused after it was let go of, beside the one on the open map. */
  kept?: readonly OpenDrawing[];
}

/** What is being drawn or changed on the open map, held by the view until it is saved. */
export interface OpenDrawing {
  shape: Shape;
  what: 'drawing' | 'outline';
  /** The region's name, when it has one: an outline being changed, or a drawing that was sent. */
  name?: string;
}

/** An act Undo took back, to be done again: a take off, or an act on a region or a line. */
export type RedoEntry = { act: 'take off'; pin: string; name: string } | (UndoEntry & { act: 'zone' });

export class Board {
  /** Pins being saved, drawn over the store as they will be (a place, a move), by id. */
  readonly drafts = new Map<string, Row>();
  /** Pins with a write queued or in flight: they take no act, and are drawn hollow. */
  readonly busy = new Set<string>();
  /** The seq of the board's own last landed write on each Pin. */
  readonly ownSeq = new Map<string, number>();
  readonly undo = new UndoStack();
  /** Take offs, and acts on regions and lines, undone here, newest last: each can be done again until the next act. */
  private redo: RedoEntry[] = [];
  /** Regions and lines: drawn, changed, deleted, through this queue. */
  readonly zones: ZoneActs;
  /** A drawing or a changed outline on the open map, not sent yet: the page asks before it is left. */
  drawing: OpenDrawing | null = null;
  /** What was refused after it was let go of, kept by the tools (ui/zones.ts) until its map has room for it: in page memory only. */
  keptDrawings: readonly OpenDrawing[] = [];
  /** How many writes have landed: the view says Saved when it rises. */
  saves = 0;
  /** The board's last word (a refusal, a lost answer), said in the map's status. */
  status: string | null = null;
  /** The last word offers Try again (a create not yet settled). */
  statusRetry = false;
  /** The last word says what was done, not what went wrong. */
  statusGood = false;
  /** The last word that offered Try again: said once more where the map is opened with something still waiting. */
  private retryWords: string | null = null;
  /** What the end of the sign-in took of regions and lines, in words, for the page to say. */
  lost: string[] = [];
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
  /** Sketches by Map: page memory only, never sent and never stored. Kept with the world's state. */
  readonly sketches = new Map<string, Sketch[]>();
  /** The note beside the first sketch has been said in this world. */
  sketchNoteSaid = false;
  /** The last promote taken: its Pin's id and its element's (the page selects the Pin once it is drawn). */
  promoted: { pin: string; el: string } | null = null;
  /** The type Place an element last showed in this world, while the page is open (none: Character). */
  lastType: string | null = null;
  /** A promote's element not yet answered, by id: its Pin draws its name meanwhile. */
  readonly draftBodies = new Map<string, Row>();
  /** Links being written, by `holder:field`: drawn hollow between the two until they land. */
  readonly linkDrafts = new Map<string, { holder: string; other: string }>();
  /** Maps the board knows are gone (a refusal named them): a promote there sends nothing. */
  readonly mapsGone = new Set<string>();
  /** A promote's element made but not placed: its words, and where Place it puts it (none after a sign-out or a Map gone). */
  madeLine: {
    words: string;
    mapId: string;
    place: { mapId: string; el: { id: string; type: string; name: string }; x: number; y: number } | null;
    /** The element's name, and whether its Map is gone: the home says it in words of its own. */
    name: string;
    mapGone: boolean;
    /** Set by the sign-in's end (a step 2 dropped by it, or an element landing after it). */
    byEnd: boolean;
  } | null = null;
  private madeShown = false;
  /** Each Leave answered: a promote whose element lands after one queues no Pin (what was not sent is dropped). */
  private left = 0;
  /** The open board page reads its Map's Pins again (an element left the world and keel cleared Pins that named it). */
  rereadPins: (() => void) | null = null;

  constructor(
    readonly client: WriteClient,
    private readonly w: BoardWorld,
    private readonly o: BoardOptions = {},
  ) {
    this.refused = o.refused ?? new Set();
    this.pin = o.pin ?? null;
    this.off = o.off ?? null;
    this.zones = new ZoneActs({
      client,
      world: w,
      busy: this.busy,
      ownSeq: this.ownSeq,
      open: () => this.open_,
      opening: () => this.opening,
      began: () => {
        this.redo = [];
      },
      enqueue: (a) => this.enqueue(a),
      wait: (a) => this.wait(a),
      say: (text, retry, good) => this.say(text, retry, good),
      trouble: (e, name, notDone) => this.trouble(e, name, notDone),
      changed: () => this.changed(),
      saved: () => {
        this.saves++;
      },
      onUndo: (e) => this.undo.push(e),
      offUndo: (e) => void this.undo.remove(e),
      onRedo: (e) => {
        this.redo.push(e as RedoEntry);
      },
    });
  }

  /** An act that could not go now waits for Try again, or for the next act. */
  private wait(a: Act): void {
    a.unsettled = true;
    this.unsettled.push(a);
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

  private say(text: string | null, retry = false, good = false): void {
    this.status = text;
    this.statusGood = good;
    // Offered for as long as something waits for it, whatever this word is about.
    this.statusRetry = !!text && (retry || this.unsettled.length > 0);
    if (text && retry) this.retryWords = text;
    this.statusShown = false;
  }

  /** Something said over the map that is no act's own word. */
  tell(words: string): void {
    this.say(words);
    this.changed();
  }

  /** The last word was drawn on a board page. */
  shown(): void {
    if (this.status) this.statusShown = true;
  }

  /** A write is queued, in flight, held for the PIN, or not yet settled: the page asks before it is left. */
  get unconfirmed(): boolean {
    return this.running || this.queue.length > 0 || this.held !== null || this.unsettled.length > 0;
  }

  /** Leaving the world would lose something: a write not confirmed, or what is in page memory only (a sketch, a drawing, one kept). */
  get holdsOnLeave(): boolean {
    return this.unconfirmed || this.sketchCount() > 0 || this.drawing !== null || this.keptDrawings.length > 0;
  }

  /** What is unconfirmed now, by kind: the leave dialog says each. */
  pending(): Pending {
    const held = this.held ? 1 + this.queue.filter((a) => !a.unsettled).length : 0;
    // One kept for the open map and not yet back in its form is that map's drawing already.
    const kept = this.keptDrawings.filter((d) => d !== this.drawing);
    return {
      inFlight: this.current !== null,
      forPin: held,
      queued: this.held ? 0 : this.queue.filter((a) => !a.unsettled).length,
      unsettled: this.unsettled.length + this.queue.filter((a) => a.unsettled).length,
      ...(this.current?.more?.() ? { cut: 1 } : {}),
      ...(this.drawing ? { drawing: this.drawing } : {}),
      ...(kept.length ? { kept } : {}),
    };
  }

  /** A change is being written now (its key made, its request sent or about to be): it finishes on its own. */
  get writing(): boolean {
    return this.current !== null && !this.preparing;
  }

  /**
   * Leave, asked and answered: the write on the wire finishes on its own (writes take no page signal)
   * and its answer goes nowhere visible; queued and held acts are dropped, nothing sent; unsettled
   * creates are left as they are on keel (the next open reads the map fresh).
   */
  abandon(): void {
    this.left++;
    const acts = [...(this.held ? [this.held] : []), ...this.queue];
    this.held = null;
    this.queue = [];
    this.ask = null;
    let dropped = 0;
    for (const a of acts) {
      if (!a.unsettled || a.mayBeIn?.() === false) dropped++;
      this.dropOrKeep(a, 'pin');
    }
    // Leaving the world leaves its sketches (the dialog said so).
    this.sketches.clear();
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

  /** Whether the board takes acts now (its presses are on). */
  get takesActs(): boolean {
    return this.open_;
  }

  /** The seq the store holds for a Pin now: what a person acting on it now has seen. */
  seen(pinId: string): number | null {
    return seqOf(this.w.store.get(pinId));
  }

  /** A board page opened: Undo starts empty, and a word already on screen is not said again. */
  open(): void {
    this.opening++;
    this.undo.clear();
    this.redo = [];
    if (this.statusShown) this.say(null);
    // What is not in the world yet keeps its words and its Try again, however often the map is left and opened.
    if (this.unsettled.length) this.say(this.status ?? this.retryWords ?? NOT_CONFIRMED_UNREAD_LINE, true);
    if (this.madeShown) this.madeLine = null;
  }

  /** The made-but-not-placed line was drawn: the next opening need not keep it. */
  madeSeen(): void {
    if (this.madeLine) this.madeShown = true;
  }

  /** The board's page was left: Undo is emptied; a word not yet seen stays for the next opening. */
  leave(): void {
    this.opening++;
    this.undo.clear();
    this.redo = [];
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

  /** An act taken off unsent: one that may be in the world goes back to wait, and is told; anything else is dropped. */
  private dropOrKeep(a: Act, why: DropWhy, words?: string): void {
    if (a.unsettled && (a.mayBeIn?.() ?? true)) {
      this.unsettled.push(a);
      a.waits?.();
    } else a.drop(why, words);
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
      if (act.waits) {
        this.wait(act);
        act.waits();
        this.say(words, true);
      } else {
        act.drop('key', words);
        this.say(words);
      }
    }
    this.changed();
  }

  /** The tools go off with this line: the act that met it and every act waiting are dropped unsent. */
  private turnOff(line: string, act: Act | null): void {
    const acts = [...(act ? [act] : []), ...(this.held ? [this.held] : []), ...this.queue, ...this.unsettled];
    this.held = null;
    this.queue = [];
    this.unsettled = [];
    this.ask = null;
    this.off = line;
    for (const a of acts) this.dropOrKeep(a, 'key', line);
    // Something of it may be in the world: a sign-out would leave it so, and Try again goes on with it once there is a PIN.
    if (this.unsettled.length) this.say(PIN_THEN_AGAIN_LINE, true);
    else this.say(line);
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
    // A region being drawn, named, changed or saved goes with it, and is named by its own words.
    this.lost = this.zones.lostWords([...(this.drawing ? [this.drawing] : []), ...this.keptDrawings]);
    const named = this.zones.named();
    const acts = [...(this.held ? [this.held] : []), ...this.queue, ...this.unsettled];
    this.held = null;
    this.queue = [];
    this.unsettled = [];
    this.ask = null;
    let dropped = 0;
    for (const a of acts) {
      if ((!a.unsettled || a.more?.()) && !named.has(a)) dropped++;
      a.drop('key', line);
    }
    // The act whose key is being made is never sent now (the client ends below): it counts too, and is
    // dropped when its mint answers.
    // So does an outline with writes still to send: its next one finds no key.
    if (this.current && !named.has(this.current) && ((this.preparing && !this.current.unsettled) || (!this.preparing && this.current.more?.()))) dropped++;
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
    this.saves++;
    // The element made but not placed has its Pin now: the line that offered Place it is over.
    const m = this.madeLine?.place;
    if (m && linkId(row.element_id) === m.el.id && linkId(row.map) === m.mapId) this.madeLine = null;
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
    this.redo = [];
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
    this.redo = [];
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

  /** Whether a take off of this Pin could be undone: it was served whole, so it can be put back as it was. */
  canPutBack(pinId: string): boolean {
    const row = this.w.store.get(pinId);
    return !!row && putBackBody(row) !== null;
  }

  /** The selected Pin taken off its map (the element stays in the world). Its seq is the one seen at the press. */
  takeOut(pinId: string): boolean {
    if (!this.canAct(pinId) || !this.w.store.has(pinId)) return false;
    this.redo = [];
    return this.takeOff(pinId);
  }

  private takeOff(pinId: string): boolean {
    const row = this.w.store.get(pinId);
    if (!row || !this.canAct(pinId)) return false;
    const was = seqOf(row);
    // The Pin as it is now: the delete is tied to this same seq, so what is put back is what went.
    const body = putBackBody(row);
    const opening = this.opening;
    const name = this.nameOfPin(pinId);
    const el = linkId(row.element_id);
    // Undo never names a Pin being taken off (its entries are hidden from the press on); they leave
    // when the take off lands, with the links made from or to its element, and come back if it is refused.
    this.offing.add(pinId);
    const end = () => this.offing.delete(pinId);
    this.drafts.set(pinId, { ...row });
    this.busy.add(pinId);
    this.say(null);
    this.enqueue({
      pin: pinId,
      name,
      notDone: 'taken off',
      drop: () => {
        end();
        this.done(pinId);
      },
      run: () => this.guard(pinId, async () => {
        let held = false;
        let took = false;
        try {
          await this.deletePin(pinId, was, name, 'taken off', () => undefined, () => (took = true));
          if (this.w.store.has(pinId)) return;
          this.tookOff(pinId, el);
          if (body && took && opening === this.opening) this.undo.push({ act: 'take off', pin: pinId, name, body, by: row.created_by });
        } catch (e) {
          held = e instanceof PinNeeded;
          throw e;
        } finally {
          if (!held) end();
        }
      }),
    });
    return true;
  }

  /** Pins with a take off queued or in flight. */
  private readonly offing = new Set<string>();

  /** The element of a Pin, as the store or a draft has it. */
  private elementOfPin(pinId: string): string | null {
    const pin = this.w.store.get(pinId) ?? this.drafts.get(pinId);
    return pin ? linkId(pin.element_id) : null;
  }

  /** Whether an element keeps a Pin besides this one: none being taken off counts. */
  private keepsPin(el: string, pinId: string): boolean {
    return this.w.store.ofType('pin').some((p) => p.id !== pinId && !this.offing.has(p.id) && linkId(p.element_id) === el);
  }

  /** A take off landed: its Pin's entries are gone with it, and the links of an element left with no Pin. */
  private tookOff(pinId: string, el: string | null): void {
    this.undo.dropPin(pinId);
    if (el && !this.keepsPin(el, pinId)) this.undo.dropLinksOf(el);
  }

  /** An entry Undo neither names nor takes back now: one on a Pin being taken off, or a link of its element. */
  private offHidden(e: UndoEntry): boolean {
    if (!this.offing.size) return false;
    if (this.offing.has(e.pin)) return true;
    if (e.act !== 'link') return false;
    for (const pin of this.offing) {
      const el = this.elementOfPin(pin);
      if (el && (e.pin === el || e.link?.other === el) && !this.keepsPin(el, pin)) return true;
    }
    return false;
  }

  /** The words the Undo press says, or null when there is nothing to undo now. */
  get undoTop(): UndoEntry | null {
    const list = this.undo.entries();
    for (let i = list.length - 1; i >= 0; i--) if (!this.offHidden(list[i])) return list[i];
    return null;
  }

  /** The words of the Undo press and of the Redo press, or null when there is nothing to say. */
  get undoSaid(): string | null {
    const e = this.undoTop;
    return e ? undoWords(e) : null;
  }

  get redoSaid(): string | null {
    const e = this.redoTop;
    return e ? redoWords(e.name, e.act === 'zone' ? e.zone : undefined) : null;
  }

  /** Undo is pressable: an act landed since the board opened, and no write is queued. */
  get canUndo(): boolean {
    return this.undoTop !== null && !this.unconfirmed && this.open_;
  }

  /** Take back the last act that landed: a place deletes the Pin, a move moves it back. Its seq is ownSeq. */
  undoLast(): boolean {
    if (!this.canUndo) return false;
    // The entry the label names, never another: the label and the act cannot part.
    const e = this.undoTop!;
    this.undo.remove(e);
    if (e.act === 'zone') return this.zones.undo(e), true;
    if (e.act === 'take off') return this.putBack(e), true;
    // What was undone on a region or a line can still be done again: it is held to the rows as they are then.
    this.redo = this.redo.filter((r) => r.act === 'zone');
    const pinId = e.pin;
    const own = this.ownSeq.get(pinId);
    const now = this.w.store.get(pinId);
    const notDone: NotDone = e.act === 'place' || e.act === 'promote' ? 'taken off' : 'undone';
    if (!now || !undoAllowed(seqOf(now), own)) {
      // Someone wrote since (or it is gone): refused without sending, said as a 412 is.
      this.undo.dropPin(pinId);
      this.say(now ? elsewhereWords(e.name, notDone) : e.act === 'link' ? holderGoneWords(e.name, true) : goneWords(e.name));
      this.changed();
      return false;
    }
    const opening = this.opening;
    const was = own ?? null;
    this.busy.add(pinId);
    this.say(null);
    if (e.act === 'link' && e.link) return this.undoLink(e, was), true;
    // A promote's undo takes back its Pin only: the element stays in the world, and is said to.
    const after = e.act === 'promote' ? () => this.say(staysWords(e.name)) : undefined;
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
      run: () => this.guard(pinId, () => this.deletePin(pinId, was, e.name, 'taken off', () => undefined, after)),
    });
    return true;
  }

  /**
   * Undo of a take off: the same Pin made again under its own id, as it was when it was taken off. The
   * create writes over nothing: a Pin already there under that id (someone put it back first) is shown
   * as it is now. A lost answer is settled by a read. The Pin's deletion answers that read 410 just as
   * before, so a 410 here is "not made yet": the same create is sent again under its first key.
   */
  private putBack(e: UndoEntry): void {
    const pinId = e.pin;
    const { name } = e;
    const a: CreateAttempt = { id: pinId, key: crypto.randomUUID(), body: e.body! };
    const mapId = linkId(a.body.map);
    const opening = this.opening;
    this.say(null);
    const there = this.w.store.get(pinId);
    if (there) {
      this.say(backAlreadyWords(name));
      return this.changed();
    }
    this.drafts.set(pinId, { ...a.body, id: pinId, type: 'pin' });
    this.busy.add(pinId);
    const settle = (got: CreateResult): void => {
      if ('row' in got) {
        this.count(mapId, 1);
        if (readsAs(got.row, a.body)) {
          this.landed(pinId, got.row, null, opening);
          if (opening === this.opening) this.redo.push({ act: 'take off', pin: pinId, name });
          // The one who undoes it is written down as its maker: said, where that was somebody else.
          if (e.by !== undefined && (got.row.created_by ?? null) !== (e.by ?? null)) this.say(BACK_AS_YOURS_LINE, false, true);
        } else {
          this.w.store.put('pin', [got.row]);
          this.say(backAlreadyWords(name));
        }
        this.done(pinId);
      } else if ('gone' in got) {
        this.done(pinId);
        this.say(goneWords(name));
      } else if ('lost' in got) {
        this.unsettled.push({ pin: pinId, name, notDone: 'put back', unsettled: true, drop: () => this.done(pinId), run: async () => settle(await this.settlePutBack(a)) });
        this.say(`Putting ${name} back was not confirmed, and OnlyWorlds could not be reached to check. It stays drawn as saving until it is: press Try again.`, true);
      } else {
        const err = got.refused;
        const words = err instanceof OwApiError && err.code === 'invalid_link' ? (err.param === 'map' ? mapGoneWords(name) : elementGoneWords(name)) : this.trouble(err, name, 'put back');
        this.done(pinId);
        // Nothing was made: Undo keeps it, for a pause or a server that could not answer.
        if (opening === this.opening && !(err instanceof OwApiError && err.code === 'invalid_link')) this.undo.push(e);
        this.say(words);
      }
    };
    this.enqueue({
      pin: pinId,
      name,
      notDone: 'put back',
      drop: () => {
        this.done(pinId);
        if (opening === this.opening) this.undo.push(e);
      },
      run: async () => {
        for (;;) {
          try {
            return settle({ row: await this.client.create('pin', a.body, a.key) });
          } catch (err) {
            // A key this page does not know and keel keeps by itself: the Pin goes without it (nothing was written).
            const rest = isApi(err, 422) ? withoutUnknown('pin', a.body, err.param) : null;
            if (!rest) return settle(this.settles(err) ? await this.settlePutBack(a) : { refused: err });
            a.body = rest;
            a.key = crypto.randomUUID();
          }
        }
      },
    });
  }

  private async settlePutBack(a: CreateAttempt): Promise<CreateResult> {
    let made = false;
    for (let i = 0; i < 4; i++) {
      try {
        return { row: await this.client.get('pin', a.id) };
      } catch (e) {
        if (e instanceof LostAnswer || isGateway(e)) return { lost: true };
        if (!isApi(e, 404) && !isApi(e, 410)) return { refused: e };
        // Made, and gone at the read after: someone took it off again since.
        if (made) return { gone: isApi(e, 410) ? goneSeq(e) : null };
      }
      try {
        // A replay answers as the first create did, also for a Pin deleted since: read once more.
        await this.client.create('pin', a.body, a.key);
        made = true;
      } catch (e) {
        if (!this.settles(e)) return { refused: e };
        if (isApi(e, 409, 'idempotency_in_flight')) await sleep(1000);
      }
    }
    return { lost: true };
  }

  /** What Redo would do again, or null: only while nothing else wrote it since. */
  get redoTop(): RedoEntry | null {
    return this.redo[this.redo.length - 1] ?? null;
  }

  get canRedo(): boolean {
    return this.redoTop !== null && !this.unconfirmed && this.open_;
  }

  /** Take off again what Undo put back, on the seq that put it back: a Pin changed since stays. Or do an act on a region again. */
  redoLast(): boolean {
    if (!this.canRedo) return false;
    const top = this.redo.pop()!;
    if (top.act === 'zone') return this.zones.redo(top), true;
    const { pin, name } = top;
    const now = this.w.store.get(pin);
    if (now && undoAllowed(seqOf(now), this.ownSeq.get(pin))) return this.takeOff(pin);
    this.say(now ? elsewhereWords(name, 'taken off') : goneWords(name));
    this.changed();
    return false;
  }

  /**
   * At send time: the seq seen at the act, refused without sending when the store moved past it
   * (another hand wrote since, and a read brought it in). Answers the seq to send, or null (said).
   */
  private sendable(pinId: string, was: number | null, name: string, notDone: NotDone, gone: (name: string) => string = goneWords): number | null {
    const row = this.w.store.get(pinId);
    if (!row) {
      this.say(gone(name));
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
  private async deletePin(pinId: string, was: number | null, name: string, notDone: NotDone, onRefused: () => void, onDone?: () => void): Promise<void> {
    const ifMatch = this.sendable(pinId, was, name, notDone);
    if (ifMatch === null) return;
    try {
      await this.client.delete('pin', pinId, ifMatch);
      this.saves++;
      this.pinGone(pinId);
      onDone?.();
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
      if (e instanceof LostAnswer || isGateway(e)) return this.settleLost(pinId, name, () => false, true, onDone);
      onRefused();
      this.say(this.trouble(e, name, notDone));
    }
  }

  /**
   * A patch or delete whose answer was lost: one read of the Pin, drawn as found. If the read shows
   * the act landed (a move's x and y as sent; a take out answered 404 or 410), it counts as landed.
   * "The map shows what OnlyWorlds has now" is said only when that read came back.
   */
  private async settleLost(pinId: string, name: string, landedIf: (row: Row) => boolean, deleting = false, onDeleted?: () => void): Promise<void> {
    let row: Row;
    try {
      row = await this.client.get('pin', pinId);
    } catch (e) {
      if (isApi(e, 404) || isApi(e, 410)) {
        this.pinGone(pinId, isApi(e, 410) ? goneSeq(e) : null);
        if (!deleting) this.say(goneWords(name));
        else onDeleted?.();
        return;
      }
      return this.say(NOT_CONFIRMED_UNREAD_LINE);
    }
    this.w.store.put('pin', [row]);
    if (landedIf(row)) return;
    // Not landed: Undo keeps its entries, and refuses them unsent if the read shows another hand's seq.
    this.say(NOT_CONFIRMED_LINE);
  }

  // ---- sketches: page memory only, never sent, never stored

  /** This Map's sketches (a copy). */
  sketchesOn(mapId: string): Sketch[] {
    return [...(this.sketches.get(mapId) ?? [])];
  }

  /** Every sketch in this world. */
  sketchCount(): number {
    let n = 0;
    for (const l of this.sketches.values()) n += l.length;
    return n;
  }

  /** A sketch made at a point of the frame (rounded and clamped already). An empty name makes nothing. */
  addSketch(mapId: string, name: string, x: number, y: number): Sketch | null {
    const n = name.trim();
    if (!n || !this.open_ || this.mapsGone.has(mapId)) return null;
    const s: Sketch = { id: crypto.randomUUID(), name: n, x, y };
    this.sketches.set(mapId, [...(this.sketches.get(mapId) ?? []), s]);
    this.changed();
    return s;
  }

  /** A sketch moved (no write). */
  moveSketch(mapId: string, id: string, x: number, y: number): void {
    const s = this.sketches.get(mapId)?.find((k) => k.id === id);
    if (!s) return;
    s.x = x;
    s.y = y;
    this.changed();
  }

  /** A sketch deleted (no write, no undo). */
  deleteSketch(mapId: string, id: string): void {
    const l = this.sketches.get(mapId);
    if (!l) return;
    this.sketches.set(mapId, l.filter((k) => k.id !== id));
    this.changed();
  }

  /** This Map's sketches dropped, said once with why. Answers how many. */
  dropSketches(mapId: string, why: 'board' | 'gone' | 'writer'): number {
    const n = this.sketches.get(mapId)?.length ?? 0;
    this.sketches.delete(mapId);
    if (n) {
      this.say(sketchesDroppedWords(n, why));
      this.changed();
    }
    return n;
  }

  /** The board learned its Map is gone: no promote there sends anything, and its sketches go. */
  mapGone(mapId: string): number {
    this.mapsGone.add(mapId);
    const n = this.sketches.get(mapId)?.length ?? 0;
    this.sketches.delete(mapId);
    return n;
  }

  // ---- a sketch made an element, then placed (two writes, the second only once the first landed)

  /**
   * Make it an element: the element first (`create(type, { id, name })`), then, once it has landed,
   * its Pin at the sketch's place (B4's body), each with its id and key minted now. The disc wears the
   * saving look until both landed. Answers whether the act was taken.
   */
  promote(mapId: string, sketchId: string, type: string, frame: { w: number; h: number }): boolean {
    this.promoted = null;
    if (!this.open_) return false;
    const sketch = this.sketches.get(mapId)?.find((k) => k.id === sketchId);
    if (!sketch) return false;
    if (this.mapsGone.has(mapId)) {
      this.dropSketches(mapId, 'gone');
      return false;
    }
    this.redo = [];
    const name = sketch.name;
    const [x, y] = clampDrop(sketch.x, sketch.y, frame);
    const elId = crypto.randomUUID();
    const pinId = crypto.randomUUID();
    const a1: CreateAttempt = { id: elId, key: crypto.randomUUID(), body: { id: elId, name } };
    const a2: CreateAttempt = { id: pinId, key: crypto.randomUUID(), body: { id: pinId, name, map: mapId, element_type: type, element_id: elId, x, y } };
    const opening = this.opening;
    const leftAt = this.left;
    const el = { id: elId, type, name };
    this.sketches.set(mapId, (this.sketches.get(mapId) ?? []).filter((k) => k.id !== sketchId));
    this.drafts.set(pinId, { ...a2.body, id: pinId, type: 'pin' });
    this.draftBodies.set(elId, { id: elId, type, name });
    this.promoted = { pin: pinId, el: elId };
    this.busy.add(elId);
    this.busy.add(pinId);
    this.say(null);
    /** Nothing was made: the sketch comes back where it was, with its name. */
    const backToSketch = () => {
      this.drafts.delete(pinId);
      this.draftBodies.delete(elId);
      this.busy.delete(pinId);
      this.busy.delete(elId);
      this.sketches.set(mapId, [...(this.sketches.get(mapId) ?? []), sketch]);
    };
    /** The element is in the world and not on this map: the disc leaves, the line says so. */
    const madeNotPlaced = (words: string, place: boolean, mapGone = false) => {
      this.done(pinId);
      this.madeLine = { words, mapId, place: place ? { mapId, el, x, y } : null, name, mapGone, byEnd: this.endedLine !== null };
      this.madeShown = false;
    };

    const settle2 = (got: CreateResult): void => {
      if ('row' in got) {
        this.count(mapId, 1);
        // The half act is never on Undo; the whole one is, and its undo takes back the Pin only.
        this.landed(pinId, got.row, { act: 'promote', pin: pinId, name }, opening);
        this.done(pinId);
      } else if ('gone' in got) {
        this.w.store.remove(pinId, got.gone);
        this.done(pinId);
        this.say(goneWords(name));
      } else if ('lost' in got) {
        // Stage 1's unsettled create: drawn saving, settled at the next act or a Try again, never sent twice.
        this.unsettled.push({ pin: pinId, name, notDone: 'saved', unsettled: true, drop: () => this.done(pinId), run: async () => settle2(await this.settleCreate('pin', a2, null)) });
        this.say(`The save of ${name} was not confirmed, and OnlyWorlds could not be reached to check. It stays drawn as saving until it is: press Try again.`, true);
      } else {
        const e = got.refused;
        if ((e instanceof OwApiError && e.code === 'invalid_link' && e.param === 'map') || isApi(e, 404) || isApi(e, 410)) {
          const n = this.mapGone(mapId);
          madeNotPlaced(madeMapGoneWords(name), false, true);
          if (n) this.say(sketchesDroppedWords(n, 'gone'));
          return;
        }
        // The PIN holds the act (thrown); a key not taken is forgotten. The line is the promote's own.
        this.trouble(e, name, 'saved');
        madeNotPlaced(madeNotPlacedWords(name), true);
      }
    };
    const step2: Act = {
      pin: pinId,
      name,
      notDone: 'saved',
      // Dropped unsent after the element landed: a sign-out can place nothing; anything else offers Place it.
      drop: () => madeNotPlaced(madeNotPlacedWords(name, this.endedLine !== null), this.endedLine === null),
      run: async () => settle2(await this.create('pin', a2)),
    };

    const settle1 = (got: CreateResult): void => {
      if ('row' in got) {
        this.elementMade(type, got.row);
        const seq = seqOf(got.row);
        if (seq !== null) this.ownSeq.set(elId, seq);
        this.draftBodies.delete(elId);
        this.busy.delete(elId);
        if (this.mapsGone.has(mapId)) {
          madeNotPlaced(madeMapGoneWords(name), false, true);
          if (this.endedLine !== null) this.o.onMadeAfterEnd?.(this.homeLine()!);
          return;
        }
        // Landed after the sign-in ended: no Pin is sent, and the page (now the home) is told.
        if (this.endedLine !== null) {
          madeNotPlaced(madeNotPlacedWords(name, true), false);
          this.o.onMadeAfterEnd?.(this.homeLine()!);
          return;
        }
        // Landed after a Leave: the element stays made and unplaced; its Pin was never queued, so it is not sent.
        if (this.left !== leftAt) return madeNotPlaced(madeNotPlacedWords(name), true);
        // Step 2 is queued only now, next in line.
        this.queue.unshift(step2);
      } else if ('gone' in got) {
        backToSketch();
        this.say(madeGoneWords(name));
      } else if ('lost' in got) {
        this.unsettled.push({ pin: elId, name, notDone: 'made', unsettled: true, drop: () => (this.done(pinId), this.done(elId), this.draftBodies.delete(elId)), run: async () => settle1(await this.settleCreate(type, a1, null)) });
        this.say(`The save of ${name} was not confirmed, and OnlyWorlds could not be reached to check. It stays drawn as saving until it is: press Try again.`, true);
      } else {
        const e = got.refused;
        // trouble() throws for the PIN: the act is held, the disc saving. A plain refusal makes nothing.
        const plain = e instanceof OwApiError && e.status >= 400 && e.status < 500 && ![401, 403, 429].includes(e.status);
        const words = plain ? notMadeWords(name) : this.trouble(e, name, 'made');
        backToSketch();
        this.say(words);
      }
    };
    this.enqueue({
      pin: elId,
      name,
      notDone: 'made',
      // Dropped unsent (a PIN not given, no key made): nothing was written, it is a sketch again.
      drop: () => backToSketch(),
      run: async () => settle1(await this.create(type, a1)),
    });
    return true;
  }

  /**
   * The made line as the home says it after a sign-out or the key's end: only a line the end set, or one
   * the person has not yet seen on the board (one they saw there is not said again), naming the world.
   */
  homeLine(): string | null {
    const m = this.madeLine;
    if (!m || (this.madeShown && !m.byEnd)) return null;
    return madeAtHomeWords(m.name, this.o.worldName ?? 'your world', m.mapGone);
  }

  /** Place it: a promote's element made but not placed, placed at the sketch's old place (its own act). */
  placeMade(): string {
    const m = this.madeLine;
    if (!m?.place) return '';
    const id = this.place(m.place.mapId, m.place.el, m.place.x, m.place.y);
    // The line goes only when the act was taken (with the tools off, it stays, and its press is off).
    if (id) this.madeLine = null;
    return id;
  }

  /** An element made here: the store, the elements list and the world's counts learn it. */
  private elementMade(type: string, row: Row): void {
    this.saves++;
    this.w.store.put(type, [row]);
    const list = this.w.lists?.get(type);
    if (list && !list.some((r) => r.id === row.id)) list.push(row);
    const types = this.w.meta.counts?.types;
    if (types && typeof types[type] === 'number') types[type] = (types[type] as number) + 1;
  }

  /**
   * An element keel says is gone (`invalid_link` naming it, a 404 or 410 on it): out of the store, the
   * element page's cache and the elements list (never the Pin counts), and the open Map's Pins are read
   * again, since keel cleared every Pin that named it. No retry meets the same refusal.
   */
  private elementGone(id: string, seq: number | null = null): void {
    const type = this.w.store.typeOf(id);
    this.w.store.remove(id, seq);
    for (const k of [...this.w.elements.keys()]) if (k.endsWith(`:${id}`)) this.w.elements.delete(k);
    if (type) {
      const list = this.w.lists?.get(type);
      if (list) {
        const i = list.findIndex((r) => r.id === id);
        if (i >= 0) list.splice(i, 1);
      }
    }
    this.undo.dropPin(id);
    this.ownSeq.delete(id);
    this.rereadPins?.();
  }

  // ---- a line between two elements

  /** An element's name as the store has it, for the words. */
  private nameOf(id: string): string {
    return str(this.w.store.get(id), 'name') ?? NO_NAME;
  }

  /**
   * A link chosen from the offer: written on the element that holds the field, tied to the seq the
   * store has for it now (the choice). A holder with a write queued or in flight takes no act (checked
   * again here), and an offer already linked does nothing. Answers whether the act was taken.
   */
  link(o: Pick<Offer, 'holder' | 'other' | 'field' | 'kind'>): boolean {
    if (!this.open_ || this.busy.has(o.holder.id)) return false;
    const row = this.w.store.get(o.holder.id);
    if (!row || holdsLink(row, o.field, o.kind, o.other.id)) return false;
    this.redo = [];
    const holder = o.holder.id;
    const was = seqOf(row);
    const old = o.kind === 'single_link' ? linkId(row[o.field]) : null;
    const name = o.holder.name;
    const opening = this.opening;
    const key = `${holder}:${o.field}`;
    const entry: UndoEntry = { act: 'link', pin: holder, name, link: { type: o.holder.type, field: o.field, kind: o.kind, other: o.other.id, otherName: o.other.name, old } };
    this.busy.add(holder);
    this.linkDrafts.set(key, { holder, other: o.other.id });
    this.say(null);
    const end = () => {
      this.busy.delete(holder);
      this.linkDrafts.delete(key);
    };
    this.enqueue({
      pin: holder,
      name,
      notDone: 'linked',
      drop: end,
      run: async () => {
        let held = false;
        try {
          await this.writeLink(entry, was, false, (got) => this.linkLanded(holder, o.holder.type, got, entry, opening));
        } catch (e) {
          held = e instanceof PinNeeded;
          throw e;
        } finally {
          if (!held) end();
        }
      },
    });
    return true;
  }

  private linkLanded(holder: string, type: string, row: Row, entry: UndoEntry | null, opening: number): void {
    this.saves++;
    for (const k of [...this.w.elements.keys()]) if (k.endsWith(`:${holder}`)) this.w.elements.delete(k);
    this.w.store.put(type, [row]);
    const seq = seqOf(row);
    if (seq !== null) this.ownSeq.set(holder, seq);
    if (entry && opening === this.opening) this.undo.push(entry);
  }

  /**
   * A link's write or its undo's, on the holder, If-Match on `was`: a single link set (or put back), a
   * list's add (or remove) through the links route. Its refusals each say what did not happen.
   */
  private async writeLink(e: UndoEntry, was: number | null, undoing: boolean, onLanded: (row: Row) => void): Promise<void> {
    const l = e.link!;
    const holder = e.pin;
    const notDone: NotDone = undoing ? 'undone' : 'linked';
    const ifMatch = this.sendable(holder, was, e.name, notDone, (n) => holderGoneWords(n, undoing));
    if (ifMatch === null) return;
    const value = undoing ? l.old : l.other;
    try {
      const row = l.kind === 'single_link'
        ? await this.client.patch(l.type, holder, { [l.field]: value }, ifMatch)
        : await this.client.editLinks(l.type, holder, l.field, undoing ? { remove: [l.other] } : { add: [l.other] }, ifMatch);
      onLanded(row);
    } catch (err) {
      if (err instanceof OwPreconditionFailedError) {
        if (err.current) this.w.store.put(l.type, [err.current as Row]);
        this.undo.dropPin(holder);
        return this.say(elsewhereWords(e.name, notDone));
      }
      if (err instanceof OwApiError && err.code === 'invalid_link') {
        // The element the write names is gone: the other end, or (an undo) the single link's old value.
        const gone = undoing ? l.old : l.other;
        if (undoing) this.undo.dropPin(holder);
        if (gone) {
          const goneName = this.w.store.has(gone) ? this.nameOf(gone) : undoing ? NO_NAME : l.otherName;
          this.elementGone(gone);
          return this.say(undoing ? oldGoneWords(goneName, e.name, fieldLabel(l.field).toLowerCase()) : otherGoneWords(goneName));
        }
        return this.say(otherGoneWords(l.otherName));
      }
      if (isApi(err, 404) || isApi(err, 410)) {
        this.elementGone(holder, isApi(err, 410) ? goneSeq(err) : null);
        return this.say(holderGoneWords(e.name, undoing));
      }
      if (err instanceof OwApiError && err.isElementTooManyLinks) return this.say(tooManyLinksWords(e.name));
      if (err instanceof OwProposedError || isApi(err, 202)) return this.say(LINK_PROPOSAL_LINE);
      if (err instanceof LostAnswer || isGateway(err)) return this.settleLink(e, undoing, onLanded);
      if (undoing) this.undo.dropPin(holder);
      this.say(this.trouble(err, e.name, notDone));
    }
  }

  /** A link write whose answer was lost: one read of the holder; it landed when its field reads as sent. */
  private async settleLink(e: UndoEntry, undoing: boolean, onLanded: (row: Row) => void): Promise<void> {
    const l = e.link!;
    let row: Row;
    try {
      row = await this.client.get(l.type, e.pin);
    } catch (err) {
      if (isApi(err, 404) || isApi(err, 410)) {
        this.elementGone(e.pin, isApi(err, 410) ? goneSeq(err) : null);
        return this.say(holderGoneWords(e.name, undoing));
      }
      return this.say(NOT_CONFIRMED_UNREAD_LINE);
    }
    const holds = holdsLink(row, l.field, l.kind, l.other);
    const landed = undoing ? (l.kind === 'single_link' ? linkId(row[l.field]) === l.old : !holds) : holds;
    if (landed) return onLanded(row);
    this.w.store.put(l.type, [row]);
    this.say(NOT_CONFIRMED_LINE);
  }

  /** Undo of a link, by `ownSeq` of the holder (checked by the caller): a single link put back, a list's id removed. */
  private undoLink(e: UndoEntry, was: number | null): void {
    const holder = e.pin;
    const opening = this.opening;
    this.enqueue({
      pin: holder,
      name: e.name,
      notDone: 'undone',
      drop: () => this.busy.delete(holder),
      run: async () => {
        let held = false;
        try {
          await this.writeLink(e, was, true, (row) => this.linkLanded(holder, e.link!.type, row, null, opening));
        } catch (err) {
          held = err instanceof PinNeeded;
          throw err;
        } finally {
          if (!held) this.busy.delete(holder);
        }
      },
    });
  }

  // ---- a Relation, when no field fits

  /**
   * Make a Relation between two elements no field joins: one Relation, its id and key minted now, each
   * element in its type's list (one type twice, both in that list). Not placed, and no undo here.
   */
  makeRelation(name: string, plan: RelationPlan): boolean {
    if (!this.open_) return false;
    const n = name.trim();
    if (!n) return false;
    this.redo = [];
    const id = crypto.randomUUID();
    const a: CreateAttempt = { id, key: crypto.randomUUID(), body: { id, name: n, ...plan.lists } };
    const said = `The Relation ${n}`;
    this.busy.add(id);
    this.say(null);
    const settle = (got: CreateResult): void => {
      this.busy.delete(id);
      if ('row' in got) {
        this.elementMade('relation', got.row);
        this.say(relationMadeWords(n));
      } else if ('gone' in got) this.say(madeGoneWords(said));
      else if ('lost' in got) {
        this.busy.add(id);
        this.unsettled.push({ pin: id, name: said, notDone: 'made', unsettled: true, drop: () => this.busy.delete(id), run: async () => settle(await this.settleCreate('relation', a, null)) });
        this.say(`The save of the Relation ${n} was not confirmed, and OnlyWorlds could not be reached to check. Press Try again to check.`, true);
      } else this.say(this.trouble(got.refused, said, 'made'));
    };
    this.enqueue({ pin: id, name: said, notDone: 'made', drop: () => this.busy.delete(id), run: async () => settle(await this.create('relation', a)) });
    return true;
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
