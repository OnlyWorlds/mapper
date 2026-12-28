// The board's pure part: who may place Pins, where a Pin lands (rounded and clamped to the frame),
// where Place without a drag puts one, the undo stack's rules, the Pins being saved drawn over the
// slice, and the board's words. Nothing here reads the network or the page.
import type { Frame } from './scene';
import type { Slice } from './slice';
import type { WorldStore } from './store';
import type { Row } from './types';
import type { Shape } from './outline';
import type { Difference } from './outline-diff';
import { keptGoesWords, unsavedDrawingWords, zoneUndoWords, type ZoneWhat } from './zone-words';

/** The size a Map made here is given, the size Atlas gives a Map with no picture. */
export const BOARD_SIZE = 2000;
/** At most this many acts are kept for Undo: more than a sitting makes. */
export const UNDO_MAX = 500;

/** What `/me` says of a world key, as far as the board reads it. */
export interface KeyWho {
  scope?: unknown;
  kind?: unknown;
  role?: unknown;
}

/**
 * A pasted key may place Pins when it writes and it is the owner's, or a person's who builds the
 * world with its owner. A read key, a contributor, a guest, a player and an AI seat read only.
 */
export function isWriter(me: KeyWho | null | undefined): boolean {
  if (!me || me.scope !== 'write') return false;
  if (me.kind === 'owner') return true;
  return me.kind === 'person' && me.role === 'co_builder';
}

/**
 * The head of a world opened by a pasted key, in one line that agrees with the note under it: a write
 * key that may place pins says it opened the world, with its PIN when one was given, as the owner or by
 * the co-builder's role; any other key (a read key, a write key that cannot place pins, or one not
 * checked) says it reads.
 */
export function keyHeadWords(me: KeyWho | null, pin: boolean, rung: string): string {
  if (isWriter(me)) {
    const by = pin ? 'your key and PIN' : 'your key';
    return me!.kind === 'owner' ? `Opened with ${by}, as the world’s owner.` : `Opened with ${by}, as a co-builder.`;
  }
  return rung === 'owner' ? 'Read with your key, as the world’s owner.' : 'Read with your key, as this key reads it.';
}

/** What New map makes, under its name: a plan, a map with no picture. */
export function newMapWords(size: number): string {
  return `A plan ${size} by ${size}, with no picture.`;
}

/**
 * The head of a world opened signed in: a sign-in whose role can place Pins says so ("Signed in, as
 * the world's owner.", or a co-builder); any other member keeps the line that says it reads.
 */
export function accountHeadWords(w: AccountWho, readWords: string): string {
  if (w.role === 'owner') return 'Signed in, as the world’s owner.';
  if (w.member_role === 'co_builder') return 'Signed in, as a co-builder.';
  return `Read with your sign-in, as ${readWords}.`;
}

/** A world on a signed-in account's list, as far as the board reads it. */
export interface AccountWho {
  role?: unknown;
  member_role?: unknown;
}

/**
 * A sign-in may place Pins in a world it owns, or one it builds as a co-builder: the account's
 * world row says so. A contributor, a guest, or a member with no role named reads only.
 */
export function isSignedInWriter(w: AccountWho | null | undefined): boolean {
  if (!w) return false;
  return w.role === 'owner' || w.member_role === 'co_builder';
}

/** Whether a signed-in writer saves with their own account PIN (a co-builder), not the world's (the owner). */
export function signedInPerson(w: AccountWho | null | undefined): boolean {
  return isSignedInWriter(w) && w!.role !== 'owner';
}

/** Whether this key needs its holder's own account PIN before any write (a co-builder's). */
export function needsOwnPin(me: KeyWho | null | undefined): boolean {
  return !!me && me.kind === 'person';
}

/** Whole map units, rounded where the Pin lands. */
export function roundXY(x: number, y: number): [number, number] {
  return [Math.round(x), Math.round(y)];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** A drop or a Place: rounded, then clamped to the frame (a drop left of or below it lands on its edge). */
export function clampDrop(x: number, y: number, frame: Pick<Frame, 'w' | 'h'>): [number, number] {
  const [rx, ry] = roundXY(x, y);
  return [clamp(rx, 0, Math.floor(frame.w)), clamp(ry, 0, Math.floor(frame.h))];
}

/**
 * A move: the Pin goes by the person's delta. An axis is clamped to the frame only when the Pin
 * started inside the frame on that axis; a Pin already outside it (keel allows that) moves by the
 * delta and never jumps to an edge.
 */
export function clampMove(from: { x: number; y: number }, to: { x: number; y: number }, frame: Pick<Frame, 'w' | 'h'>): [number, number] {
  const [rx, ry] = roundXY(to.x, to.y);
  const w = Math.floor(frame.w);
  const h = Math.floor(frame.h);
  const inX = from.x >= 0 && from.x <= w;
  const inY = from.y >= 0 && from.y <= h;
  return [inX ? clamp(rx, 0, w) : rx, inY ? clamp(ry, 0, h) : ry];
}

/**
 * Place without a drag: the view's centre, stepped right by a Pin's diameter and wrapping to the next
 * row down, until the spot covers no other Pin; every spot stays half a diameter inside the frame
 * (d/2 to w - d/2, d/2 to h - d/2), so a Pin is never drawn on the plan's edge or off it. `step` is
 * the diameter in map units (at least 1). A frame narrower than a diameter uses its middle on that
 * axis. Answers the start itself when no spot is free.
 */
export function placeSpot(centre: { x: number; y: number }, taken: readonly { x: number; y: number }[], frame: Pick<Frame, 'w' | 'h'>, step: number): [number, number] {
  const d = Math.max(1, step);
  const w = Math.floor(frame.w);
  const h = Math.floor(frame.h);
  const lo = d / 2;
  const band = (v: number, size: number) => (size < d ? size / 2 : Math.min(size - lo, Math.max(lo, v)));
  const covers = (x: number, y: number) => taken.some((p) => Math.hypot(p.x - x, p.y - y) < d);
  const sx = band(centre.x, w);
  const sy = band(centre.y, h);
  let x = sx;
  let y = sy;
  const cols = Math.max(1, Math.floor(w / d) + 1);
  const rows = Math.max(1, Math.floor(h / d) + 1);
  for (let i = 0; i < cols * rows + cols; i++) {
    const [rx, ry] = roundXY(x, y);
    if (!covers(rx, ry)) return [rx, ry];
    x += d;
    if (x > w - lo) {
      x = band(0, w);
      y -= d;
      if (y < lo) y = band(h, h);
    }
  }
  return roundXY(sx, sy);
}

/** One act that landed, for Undo. */
export interface UndoEntry {
  act: 'place' | 'move' | 'promote' | 'link' | 'take off' | 'zone';
  /**
   * The id of the row the act wrote, and its undo writes: a Pin's for a place, a move or a promote
   * (whose undo takes back the Pin only) or a take off, the holding element's for a link, a Zone's for
   * an act on a region or a line.
   */
  pin: string;
  /** The element's name when the act landed, for the press's words. */
  name: string;
  /** A move's place before it. */
  from?: { x: number; y: number };
  /** A take off: the create that puts the same Pin back (core/put-back.ts). */
  body?: Record<string, unknown>;
  /** A take off: who had made the Pin (`created_by` as served; undefined when it was not). */
  by?: unknown;
  /** A region or a line drawn, changed or deleted: what the act wrote (core/outline-diff.ts), on which Map. */
  zone?: {
    what: ZoneWhat;
    map: string;
    shape: Shape;
    d: Difference;
    /** It was deleted: how many links to it went with it, and who had made it (`created_by` as served). */
    links?: number;
    by?: unknown;
  };
  /** A link: the holder's type, the field, its kind, the element it named, and a single link's value before. */
  link?: { type: string; field: string; kind: 'single_link' | 'multi_link'; other: string; otherName: string; old: string | null };
}

/** The acts that landed since the board opened, newest last, at most UNDO_MAX. */
export class UndoStack {
  private list: UndoEntry[] = [];

  push(e: UndoEntry): void {
    this.list.push(e);
    if (this.list.length > UNDO_MAX) this.list.splice(0, this.list.length - UNDO_MAX);
  }

  top(): UndoEntry | null {
    return this.list[this.list.length - 1] ?? null;
  }

  pop(): UndoEntry | null {
    return this.list.pop() ?? null;
  }

  /** This entry leaves the stack, wherever it stands (the one Undo's label named); whether it was there. */
  remove(e: UndoEntry): boolean {
    const i = this.list.lastIndexOf(e);
    if (i < 0) return false;
    this.list.splice(i, 1);
    return true;
  }

  /**
   * Every entry for this Pin leaves the stack (taken out, refused, or changed elsewhere). A Zone's own acts
   * stay: each is held to the rows as they are when its turn comes.
   */
  dropPin(pin: string): void {
    this.list = this.list.filter((e) => e.pin !== pin || e.act === 'zone');
  }

  /** Every link entry that names this element, at either end (its Pin taken off the map). */
  dropLinksOf(el: string): void {
    this.list = this.list.filter((e) => !(e.act === 'link' && (e.pin === el || e.link?.other === el)));
  }

  clear(): void {
    this.list = [];
  }

  get size(): number {
    return this.list.length;
  }

  entries(): readonly UndoEntry[] {
    return this.list;
  }
}

/**
 * Undo sends only when the store's seq for the Pin is the seq of the board's own last landed write
 * on it: anything else means someone wrote since, and the undo is refused without sending.
 */
export function undoAllowed(storeSeq: number | null, ownSeq: number | undefined): boolean {
  return storeSeq !== null && ownSeq !== undefined && storeSeq === ownSeq;
}

/**
 * The slice with the Pins being saved drawn over it: a Pin placed is added, a Pin moved is drawn
 * where it was moved, by id; the bodies of the elements they place join when the store holds them.
 */
export function withDrafts(slice: Slice, store: WorldStore, drafts: ReadonlyMap<string, Row>, draftBodies: ReadonlyMap<string, Row> = new Map()): Slice {
  if (!drafts.size) return slice;
  const mine = [...drafts.values()].filter((r) => r.map === slice.mapId);
  if (!mine.length) return slice;
  const byId = new Map(slice.pins.map((p) => [p.id, p]));
  for (const d of mine) byId.set(d.id, d);
  const pins = [...byId.values()];
  const pinned = new Set(slice.pinned);
  const bodies = [...slice.bodies];
  const have = new Set(bodies.map((b) => b.id));
  for (const d of mine) {
    const e = typeof d.element_id === 'string' ? d.element_id : null;
    if (!e) continue;
    pinned.add(e);
    // A promote's element not yet answered: its body as it will be (an id, a type, a name), so its Pin draws its name.
    const b = store.get(e) ?? draftBodies.get(e);
    if (b && !have.has(e) && !['map', 'pin', 'marker'].includes(store.typeOf(e) ?? '')) {
      bodies.push(b);
      have.add(e);
    }
  }
  return { ...slice, pins, bodies, pinned: [...pinned] };
}

// ---- the board's words

export const SAVES_LINE = 'Changes save to the world as you make them.';
/** On a phone, said for a moment after each act that saved. */
export const SAVED_WORD = 'Saved';
/** The empty board, for a mouse: drag from the list, or choose and press the map. */
export const EMPTY_BOARD_LINE = 'Drag an element here from the list, or pick one and press the map.';
/** The empty board on touch, where a row is chosen, not dragged, and the list is a closed sheet. */
export const EMPTY_BOARD_TOUCH_LINE = 'Press Elements, choose an element and press the map.';
export const NEW_MAP = 'New map';
export const MAKE_MAP = 'Make the map';
export const NAME_MAP_LINE = 'Name the map.';
export const TAKE_OFF = 'Take off this map';
/** Beside Take off this map: what it leaves. */
export const STAYS_LINE = 'The element stays in the world.';
/** On a touch screen, where a swipe moves the map: how a finger moves a Pin (ui/modes.ts). */
export const HOLD_LINE = 'To move it, hold its Pin until a ring shows, then drag.';
/** Added for a Pin not served whole, which could not be put back as it was. */
export const NO_UNDO_LINE = 'This cannot be undone.';
/** Take off this map asks once, with this press in the danger colour and Cancel. */
export const TAKE_OFF_YES = 'Take off';
/** The ask, naming what goes: "Take Ada off this map?", and that it cannot be undone where it cannot. */
export function offAskWords(names: readonly string[], undoable = true): string {
  const who = names.length <= 1 ? names[0] ?? 'this pin' : names.length === 2 ? `${names[0]} and ${names[1]}` : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `Take ${who} off this map?${undoable ? '' : ` ${NO_UNDO_LINE}`}`;
}
/** Link to…'s direction for one type twice, beside Swap: "Ada → Bea", written on Ada. */
export function swapWords(from: string, to: string): string {
  return `${from} → ${to}`;
}
/** A sketch element's row in the List, after the placed elements. */
export const SKETCH_ROW_WORDS = 'Sketch element, not saved';
/** Under the list once an element is chosen: what comes next, and for a choice made by keyboard, its own way. */
export function placeWords(name: string, byKeyboard: boolean): string {
  return `Press the map to place ${name}${byKeyboard ? ', or Enter for the middle of the view' : ''}.`;
}
/** Over the world's maps on the page of an element with no Pin, for somebody who may place it. */
export const PLACE_ON_A_MAP_LINE = 'Press one of the world’s maps to place it there: your next press, on the map, puts it down.';
/** Under the list while the Map's own Pins are still being read: an element already on it would be placed twice. */
export const PINS_WAIT_LINE = 'Placing starts once this map’s pins have been read.';
/** Why a writer has no tools on a Map whose places cannot be known (core/kinds.ts, `placesUnknown`). */
export const NO_PLACES_LINES = {
  waits: 'This map has no written size, so pins can be placed on it only once its picture has loaded.',
  refused: 'This map has no written size and its picture is not drawn, so no pins can be placed on it.',
  half: 'This map has only one side of its size written, so no pins can be placed on it.',
} as const;
export const ON_THIS_MAP = 'On this map';
/** The list's toggle in the bar: one name for the list, its heading and its action agree with it. */
export const ELEMENTS_TOGGLE = 'Elements';
/** An element with no name, in the list and in the board's words. */
export const NO_NAME = 'An element with no name';
/** Said only after a fresh read of the Pin succeeded: the map then does show what OnlyWorlds has. */
export const NOT_CONFIRMED_LINE = 'The save was not confirmed. The map shows what OnlyWorlds has now.';
/** The save's answer was lost, and the read after it too: the page knows nothing new. */
export const NOT_CONFIRMED_UNREAD_LINE = 'The save was not confirmed, and the map could not be read again. It may be out of date: open the map again to check.';
export const PROPOSAL_LINE = 'OnlyWorlds took this as a proposal for the world’s owner to review. It is not on the map.';
/**
 * The PIN has one name per road: signed in, owner or co-builder alike, and on a co-builder's pasted
 * key, it is "your OnlyWorlds PIN"; on an owner's pasted key, "the OnlyWorlds PIN of the world's
 * owner" (asked as optional in the key form: "if one is set").
 */
export function pinName(own: boolean): string {
  return own ? 'your OnlyWorlds PIN' : 'the OnlyWorlds PIN of the world’s owner';
}
export const PIN_PERSON_LABEL = 'Your OnlyWorlds PIN';
export const PIN_OWNER_LABEL = 'The OnlyWorlds PIN of the world’s owner, if one is set';
/** An owner's pasted key whose first save met a PIN. */
export const PIN_ASK_LINE = 'Type the OnlyWorlds PIN of the world’s owner to save changes.';
/** Signed in (owner or co-builder), or a co-builder's pasted key: their own account PIN. */
export const PIN_PERSON_ASK_LINE = 'Type your OnlyWorlds PIN to save changes in this world.';
export const PIN_WRONG_LINE = 'That PIN is not right. Type it again.';
/** The PIN not given: the acts waiting were dropped unsent. */
export function pinCancelledWords(own: boolean): string {
  return `The changes waiting were not saved: saving them needs ${pinName(own)}.`;
}
/** New map's create met the PIN and the PIN was not given. */
export function mapNeedsPinWords(own: boolean): string {
  return `The map was not made: saving it needs ${pinName(own)}.`;
}
/** A writer's Maps part with no map in it yet. */
export const NO_MAPS_WRITER_LINE = 'No maps in this world yet. Make one with New map.';
/** A writer's Layouts part with no layout yet, and what makes one (Draw one now when it is offered). */
export function noLayoutsWriterWords(canDraw: boolean): string {
  return canDraw ? 'No layouts in this world yet. Save one in Atlas, or press Draw one now to see one here.' : 'No layouts in this world yet. Save one in Atlas.';
}
/** Place's step at a board's fit: two Pins placed this far apart on screen take a finger's press each. */
export const TOUCH_GAP_PX = 28;
export const PAGE_ERROR_LINE = 'This change was not saved. Open the map again and try once more.';
/** New map whose answer and read were both lost: Try again checks it, never making a second. */
export const MAP_LOST_LINE = 'The map was not confirmed.';
/** New map pressed while a Pin act waits for the PIN: the Map waits behind it. */
export const MAP_BEHIND_PIN_LINE = 'A change on a map is waiting for the PIN.';
/**
 * A sign-in's key could not be made: the account has no PIN of its own, and a member's write key waits
 * for one. The sign-in keeps the tools off, so once the PIN is set, a new sign-in brings them back.
 */
export const PIN_REQUIRED_LINE = 'Set a PIN on your OnlyWorlds account to save maps in worlds you help build. Once it is set, sign out here and sign in again.';
/** The same, where a change was sent before and waits: signing out would leave it as it is. */
export const PIN_THEN_AGAIN_LINE = 'A change here is not finished: your OnlyWorlds account has no PIN. Set one on onlyworlds.com, then press Try again.';
/** A change dropped because the sign-in ended or was signed out. */
export const SIGN_IN_AGAIN_LINE = 'Sign in again to keep placing.';
/** The PIN asked, but the sign-in's key for this world could not be made first. */
export const KEY_NOT_MADE_LINE = 'OnlyWorlds did not make a key for saving in this world, so the PIN was not checked. Try again.';
/** The PIN asked, but keel no longer takes the key the sign-in made (revoked elsewhere). */
export const KEY_REFUSED_LINE = 'OnlyWorlds no longer takes the key the mapper made for this world. Try again to make a new one.';

/** No key could be made for a change (nothing was sent): keel refused the mint, or no answer came. */
export function keyWords(name: string, notDone: NotDone, why: 'refused' | 'lost'): string {
  const head = `${name} was not ${notDone}`;
  return why === 'lost'
    ? `${head}: OnlyWorlds could not be reached to make a key for saving. Check the connection and try again.`
    : `${head}: OnlyWorlds did not make a key for saving in this world. Try again.`;
}

/** Changes dropped unsent when the person signed out, or the sign-in ended: said where the page goes next. */
export function droppedWords(n: number, why: 'signed-out' | 'ended'): string {
  const lead = n === 1 ? 'A change was' : `${n} changes were`;
  const when = why === 'signed-out' ? 'you signed out' : 'the sign-in ended';
  return `${lead} not saved: ${when} before ${n === 1 ? 'it was' : 'they were'} sent. ${SIGN_IN_AGAIN_LINE}`;
}

/** What leaving would do, as the board stands: one sentence per kind of change still unconfirmed. */
export function leaveWords(p: { inFlight: boolean; forPin: number; queued: number; unsettled: number; sketches?: number; cut?: number; saving?: number; drawing?: { shape: Shape; what: 'drawing' | 'outline' } | null; kept?: readonly { shape: Shape; what: 'drawing' | 'outline'; name?: string }[] }, act: 'leave' | 'sign out' = 'leave'): string {
  const some = (n: number) => (n === 1 ? 'A change' : `${n} changes`);
  const out: string[] = [];
  if (p.drawing) out.push(unsavedDrawingWords(p.drawing, act));
  for (const k of p.kept ?? []) out.push(keptGoesWords(k, act));
  if (p.saving && act === 'sign out') out.push('A map is still being saved: only part of it is saved if you sign out now.');
  if (p.sketches) out.push(sketchesLeaveWords(p.sketches, act));
  // Sign out says only what it drops: a write in flight finishes on its own and is not its to say.
  if (p.inFlight && act === 'leave') out.push('A change is still saving: it finishes on its own.');
  // Leaving lets a long save go on to its end; a sign-out ends its key, so what is not sent by then is not.
  if (p.cut && act === 'sign out') out.push('An outline is still saving: only part of it is saved if you sign out now.');
  if (p.forPin) out.push(`${some(p.forPin)} waiting for the PIN ${p.forPin === 1 ? 'is' : 'are'} not saved if you ${act}.`);
  if (p.queued) out.push(`${some(p.queued)} waiting to be sent ${p.queued === 1 ? 'is' : 'are'} not saved if you ${act}.`);
  if (p.unsettled) out.push(`${some(p.unsettled)} could not be confirmed: if ${p.unsettled === 1 ? 'it was' : 'they were'} saved, the map shows ${p.unsettled === 1 ? 'it' : 'them'} when you open it again.`);
  return out.join(' ');
}

/** After Leave, where the board is drawn again: what was dropped unsent. */
export function leftWords(n: number): string {
  return `${n === 1 ? 'A change was' : `${n} changes were`} not saved: you chose to leave before ${n === 1 ? 'it was' : 'they were'} sent.`;
}

/**
 * New map's form, busy: the ask to show. Its own create's (nothing written yet) comes first; else the
 * board's, whenever an act ahead of the Map waits for the PIN, however late it came to wait.
 */
export function formAsk<T>(own: T | null, boardAsk: T | null): { ask: T; own: boolean } | null {
  if (own) return { ask: own, own: true };
  return boardAsk ? { ask: boardAsk, own: false } : null;
}

/**
 * Stay, after Back or Forward to another world: how far to go to stand where the page was, from the
 * entries' depths (the page's own count of presses). Null when the depths cannot tell (no move).
 */
export function stayDelta(shownDepth: number, nowDepth: number): number | null {
  const d = shownDepth - nowDepth;
  return d === 0 ? null : d;
}

/** What an act did not do, in the words of its refusal: a move or a place "was not saved", a take out "was not taken off". */
export type NotDone = 'saved' | 'taken off' | 'put back' | 'undone' | 'made' | 'linked' | 'deleted';

/** A Pin changed elsewhere since this page read it (a 412, or refused unsent): nothing was written. */
export function elsewhereWords(name: string, notDone: NotDone = 'saved'): string {
  const tail = notDone === 'taken off' ? 'it was not taken off.' : notDone === 'deleted' ? 'it was not deleted.' : notDone === 'undone' ? 'it was not undone.' : 'your change was not saved.';
  return `${name} was changed somewhere else since this page read it (another tab, Atlas or someone else). It is shown as it is now; ${tail}`;
}

/** A Pin answered 404 or 410. */
export function goneWords(name: string): string {
  return `${name} is no longer on this map. Someone took it off somewhere else.`;
}

/** `invalid_link` on the Map: the Pin was not placed. */
export function mapGoneWords(name: string): string {
  return `${name} was not placed: this map is no longer in the world. Go back to the world’s maps.`;
}

/** `invalid_link` on the element: the Pin was not placed. */
export function elementGoneWords(name: string): string {
  return `${name} was not placed: it is no longer in the world.`;
}

/**
 * The Undo press: "Undo placing Ada"; a move says where it goes back to, "Undo moving Ada back to
 * 1000, 2000", so two elements of one name are told apart; a link names both ends.
 */
export function undoWords(e: Pick<UndoEntry, 'act' | 'name' | 'from' | 'link' | 'zone'>): string {
  if (e.zone) return zoneUndoWords(e.zone.what, e.name, 'Undo');
  if (e.act === 'take off') return `Undo taking ${e.name} off`;
  if (e.act === 'link') return `Undo linking ${e.name} and ${e.link?.otherName ?? NO_NAME}`;
  if (e.act === 'move' && e.from) return `Undo moving ${e.name} back to ${Math.round(e.from.x)}, ${Math.round(e.from.y)}`;
  return `Undo ${e.act === 'move' ? 'moving' : 'placing'} ${e.name}`;
}

/** The Redo press: a take off that was undone, taken off again; or an act on a region or a line, done again. */
export function redoWords(name: string, zone?: UndoEntry['zone']): string {
  return zone ? zoneUndoWords(zone.what, name, 'Redo') : `Redo taking ${name} off`;
}

/** Undo of a take off of a Pin somebody else had made: the world now has it as this person's. */
export const BACK_AS_YOURS_LINE = 'Back on the map, as yours now.';

/** Undo of a take off found the Pin on its map already: someone put it back first, and it is shown as they have it. */
export function backAlreadyWords(name: string): string {
  return `${name} is back in the world already: someone put it back first. It is shown as it is now.`;
}

/**
 * Place's middle, in screen pixels: the middle of the part of the plan in view that the bar and an
 * open sheet leave free, `inset` in from the plan's edge so a Pin is never drawn off it. Where none of
 * the plan is in that part, the middle of the plan itself (still on it). Rects are [x0, y0, x1, y1].
 */
export function visibleMiddle(free: readonly number[], plan: readonly number[], inset: number): [number, number] {
  const px0 = Math.min(plan[0], plan[2]), px1 = Math.max(plan[0], plan[2]);
  const py0 = Math.min(plan[1], plan[3]), py1 = Math.max(plan[1], plan[3]);
  const x0 = Math.max(free[0], px0), x1 = Math.min(free[2], px1);
  const y0 = Math.max(free[1], py0), y1 = Math.min(free[3], py1);
  const mid = (a: number, b: number, lo: number, hi: number) => {
    const m = (a + b) / 2;
    const l = lo + inset, h = hi - inset;
    return l <= h ? Math.min(h, Math.max(l, m)) : (lo + hi) / 2;
  };
  if (x0 >= x1 || y0 >= y1) return [(px0 + px1) / 2, (py0 + py1) / 2];
  return [mid(x0, x1, px0, px1), mid(y0, y1, py0, py1)];
}

/** A refusal the board has no words of its own for, in the person's words and with the one thing to do. */
export function refusalWords(name: string, notDone: NotDone, why: 'key' | 'server' | 'change' | 'pause' | 'version' | 'minted' | 'role' | 'ended'): string {
  const head = `${name} was not ${notDone}`;
  switch (why) {
    case 'key':
      return `${head}: OnlyWorlds did not accept this key. Open the world again with a write key.`;
    case 'minted':
      return `${head}: ${KEY_REFUSED_LINE}`;
    case 'role':
      return `${head}: OnlyWorlds did not let this sign-in save it. Your role in this world may have changed.`;
    case 'ended':
      return `${head}: the sign-in ended first. ${SIGN_IN_AGAIN_LINE}`;
    case 'server':
      return `${head}: OnlyWorlds could not answer. Try again.`;
    case 'pause':
      return `${head}: OnlyWorlds asked for a pause longer than the mapper waits. Try again in a minute.`;
    case 'version':
      return `${head}: this page does not have its current version. Open the map again, then try once more.`;
    case 'change':
      return `${head}: OnlyWorlds did not accept the change. Open the map again, then try once more.`;
  }
}

/**
 * The PIN wall (too many wrong PINs on this account): said with its wait, never sent again
 * meanwhile. After a write, nothing was saved; at the key form, nothing was being saved.
 */
export function pinWallWords(seconds: number | null, afterWrite = true): string {
  const wait = seconds && seconds > 0 ? (seconds >= 120 ? `${Math.ceil(seconds / 60)} minutes` : `${seconds} s`) : 'a while';
  return `OnlyWorlds is holding PIN checks on this account after too many wrong PINs.${afterWrite ? ' Nothing was saved.' : ''} Try again in ${wait}.`;
}

// ---- sketches: drawn on a board, kept in page memory only, never sent

/** A sketch: a name at a point of a board, never sent to a server and never stored. */
export interface Sketch {
  id: string;
  name: string;
  x: number;
  y: number;
}

/** The longest name an element takes on the server. */
export const NAME_MAX = 255;
export const NEW_SKETCH = 'New sketch element';
export const DELETE_SKETCH = 'Delete sketch element';
export const MAKE_ELEMENT = 'Make it an element';
export const LINK_TO = 'Link to…';
export const SWAP = 'Swap';
export const MAKE_RELATION = 'Make a Relation';
export const PLACE_IT = 'Place it';
/** Said once, beside the first sketch on a board. */
export const SKETCH_NOTE = 'Sketch elements are kept until you leave this world. Make one an element to keep it.';
/** The name field of a sketch being made. */
export const SKETCH_NAME_LABEL = 'Name the sketch element';

/** A key as the board reads it (a KeyboardEvent's part). */
export interface KeyRead {
  key: string;
  repeat?: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

/**
 * The name field's Enter makes the sketch, but never the Enter that ends an input method's
 * composition (its text is half made): `isComposing`, or the 229 Safari sends for it.
 */
export function namesSketch(e: KeyRead): boolean {
  return e.key === 'Enter' && !e.isComposing && e.keyCode !== 229;
}

const MODIFIERS: ReadonlySet<string> = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock']);

/**
 * A key that ends a just-made sketch's hold on Backspace: any other press, but not Backspace itself,
 * a held key repeating, or a modifier pressed alone.
 */
export function endsSketchHold(e: KeyRead): boolean {
  return e.key !== 'Backspace' && !e.repeat && !MODIFIERS.has(e.key);
}

const sketchesWere = (n: number) => (n === 1 ? '1 sketch element was dropped' : `${n} sketch elements were dropped`);

/** Sketches dropped, said once: the Map is no longer a board, it is gone, or the person no longer builds this world. */
export function sketchesDroppedWords(n: number, why: 'board' | 'gone' | 'writer' | 'signed-out' | 'ended'): string {
  switch (why) {
    case 'board':
      return `${sketchesWere(n)}: this map now has a picture or a layout.`;
    case 'gone':
      return `${sketchesWere(n)}: this map is no longer in the world.`;
    case 'writer':
      return `${sketchesWere(n)}: you can no longer change this world.`;
    case 'signed-out':
      return `${sketchesWere(n)}: you signed out.`;
    case 'ended':
      return `${sketchesWere(n)}: the sign-in ended.`;
  }
}

/** The leave dialog's line for sketches. */
export function sketchesLeaveWords(n: number, act: 'leave' | 'sign out' = 'leave'): string {
  return n === 1 ? `A sketch element is not kept. If you ${act} now, it is lost.` : `${n} sketch elements are not kept. If you ${act} now, they are lost.`;
}

// ---- a promote's words (a sketch made an element, then placed)

/** Step 1 refused (a 4xx): nothing was made, the sketch stays. */
export function notMadeWords(name: string): string {
  return `${name} was not made: OnlyWorlds did not accept it. It stays a sketch element.`;
}

/** Step 2 refused or dropped after step 1 landed: the element is in the world, not on this map. */
export function madeNotPlacedWords(name: string, signedOut = false): string {
  return signedOut
    ? `${name} was made, but not placed on this map. Sign in again to place it.`
    : `${name} was made, but not placed on this map. It can also be placed later from the elements list.`;
}

/** Step 2 refused because the Map is gone. */
export function madeMapGoneWords(name: string): string {
  return `${name} was made, but this map is no longer in the world.`;
}

/**
 * A promote cut short, said at the home (no map stands there, and the sign-in may hold several worlds):
 * the world named, and only what a signed-out person can do.
 */
export function madeAtHomeWords(name: string, world: string, mapGone = false): string {
  return mapGone
    ? `${name} was made in ${world}, but its map is no longer in the world.`
    : `${name} was made in ${world}, but not placed on its map. Sign in again to place it.`;
}

/** Undo of a promote took back the Pin only. */
export function staysWords(name: string): string {
  return `${name} stays in the world. Take it out of the world in Atlas.`;
}

/** A promote whose element landed and was taken out of the world since, before its Pin was sent. */
export function madeGoneWords(name: string): string {
  return `${name} was made, and has since been taken out of the world.`;
}

// ---- a link's words

/** `invalid_link` on a link write: the other end is gone. */
export function otherGoneWords(other: string): string {
  return `${other} is no longer in the world, so the link was not made.`;
}

/** 404 or 410 on the element that holds the field. */
export function holderGoneWords(name: string, undoing = false): string {
  return `${name} is no longer in the world, so the link was not ${undoing ? 'undone' : 'made'}.`;
}

/** 422, too many links on the holder. */
export function tooManyLinksWords(name: string): string {
  return `${name} holds as many links as OnlyWorlds allows. Link from the other element instead, or remove one in Atlas.`;
}

/** Undo of a single link whose old value was deleted since. */
export function oldGoneWords(old: string, holder: string, label: string): string {
  return `${old} is no longer in the world, so ${holder}’s ${label} stays as it is.`;
}

/** A Relation made (it is not placed, and has no undo here). */
export function relationMadeWords(name: string): string {
  return `The Relation ${name} was made. Relations are not drawn on this map. Take it out of the world in Atlas.`;
}

/** A link write taken as a proposal (not expected for a writer). */
export const LINK_PROPOSAL_LINE = 'OnlyWorlds took this as a proposal for the world’s owner to review. The link is not made yet.';
