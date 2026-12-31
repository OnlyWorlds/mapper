// The page: the address decides what is shown, and a person's press or gesture is the only thing
// that writes it. Reads go one at a time through net/api.ts into the world store; each Map draws
// what has arrived as each read lands. A world is held by its reader and its id (the public, a
// pasted key, or the sign-in's account token), so one reading never stands in for another. Signed
// in, a world on the account's list is always read with the token, from any row or link; any other
// world is read as the public reads it. Held by an app that hands it a folder (host/host.ts), the
// page shows that folder's world and nothing else, and only looks: no way in, no home, no writes,
// nothing kept in the browser.
import { detectKeyKind, ELEMENT_TYPES, OwApiError, type OwAccountWorld, type OwMe, type OwWorldMeta } from '@onlyworlds/sdk';
import { mountWaymark } from '@onlyworlds/sdk/waymark';
import { revokeToken, watchKeyEnd, type SignedIn } from './auth/account';
import { beginSignIn, canSignIn, resumeFrom, signInCallbackLine, type SignInOutcome } from './auth/signin';
import { AddressWriter, backPlace, fromAddress, type Address, type EntryState, type Place } from './core/address';
import { DEMOS } from './core/demos';
import { accountOrder, homeOrder, mostMapsOrder, smallPicture, mostMapsWords, nameOrder, roleWords, rungOf, worldCount, type HomeSort, type WorldCount } from './core/home';
import { encodeHold, flatHold, holdKey, holdsFor, isPublicKey, keepHold, keyHash12, pageHolds, readHold, type HoldRead, type PageHolds, type Who } from './core/hold';
import { elementMapOrder, isFileUrl, partLine, placesUnknown, readMap, takesPins, type MapReading } from './core/kinds';
import { mapName, pathTo } from './core/ways';
import { mapTree, type Ordered } from './core/map-order';
import {
  AGAIN_BUTTON, CANCEL_BUTTON, ceilingWords3d, EMPTY_LINE, FAILED_LINE, HEAD, KEPT_DEVICE_LINE, KEPT_PAGE_LINE, keptWords, KIND_WORDS, longWords3d, layingWords, LOST_LINE, MADE_UP_MAP,
  type Links3dAnswer, madeUp, NO_PLATE_LINE, OLD_LINE, pictureFrom, NO_STORE_LINE, NOT_KEPT_LINE, OFFER_BUTTON, OFFER_WORDS, PIN_CEILING, readAtWords, readingWords, roundPoints, spaceOf,
  START_BUTTON, STOPPED_LINE, UNSAVED_LINE, floorWords3d,
} from './core/links3d';
import { floorBesideGroups } from './core/floor';
import { sameLinks } from './core/same-links';
import { elementTypeOf, isId, linkId, str } from './core/rows';
import { build, GraphCache, type ReaderRung, type Scene } from './core/scene';
import { bodiesToRead, chunks, sliceFor, zonesToRead, type Slice } from './core/slice';
import { WorldStore } from './core/store';
import { ceilingWords, COUNT_CEILING, COUNT_FAILED_WORDS, COUNT_REFUSED_WORDS, counted, COUNTING_WORDS, countPlan, countUnplaced, unplacedWords } from './core/unplaced';
import type { ElementInfo, Row } from './core/types';
import { plural, progressLine, type ReadStep } from './core/words';
import type { CalendarConfig } from '@onlyworlds/sdk/calendar';
import { readCalendar } from './net/calendar';
import { Api, asFailure, ENDED_LINE, failureWords, ReadFailure, ReadQueue } from './net/api';
import { LostAnswer, WriteClient } from './net/write';
import { Minter } from './work/mint';
import { revokeAfter, revokeKeysWithoutToken, type Ending } from './work/ending';
import { accountHeadWords, keyHeadWords, newMapWords, sketchesDroppedWords, BOARD_SIZE, droppedWords, isSignedInWriter, PIN_REQUIRED_LINE, SIGN_IN_AGAIN_LINE, signedInPerson, withDrafts, isWriter, MAKE_MAP, NAME_MAP_LINE, needsOwnPin, NEW_MAP, NO_PLACES_LINES, PLACE_ON_A_MAP_LINE, PIN_OWNER_LABEL, PIN_PERSON_ASK_LINE, PIN_PERSON_LABEL, PIN_WRONG_LINE, pinWallWords, redoWords, undoWords, leaveWords, stayDelta, MAP_LOST_LINE, MAP_BEHIND_PIN_LINE, formAsk, NO_MAPS_WRITER_LINE, noLayoutsWriterWords } from './core/board';
import { withZoneDrafts } from './core/outline-part';
import { Board, type CreateAttempt, type MapResult, type OpenDrawing } from './work/board';
import { openHolds } from './net/holds';
import { backButton, backWords, button, clear, h, isPhone, typeName } from './ui/dom';
import { initial, worldCard, type WorldCardParts } from './ui/home';
import { LayoutFailure, layOutOffPage } from './ui/layout-worker';
import { MapView, type MapStatus } from './ui/mapview';
import { BoardPanel, PLACEABLE } from './ui/board';
import { forgetKept, keptLine, keptOn } from './ui/zones';
import { draftCards } from './ui/draft-cards';
import { dropFrame, refuseDrops } from './ui/drop';
import { SavePanel, WayRefused } from './ui/save-panel';
import { newDraft, unnamed, type DraftWorld } from './core/draft';
import { draftReading, draftSlice, heldUrl } from './core/draft-scene';
import { apart, freed } from './core/draft-free';
import { barWords, DELETE_COPY, deleteHereAsk, draftLeaveWords, FIRST_PICTURE_LINE, forgetsWords, HAS_PICTURE_LINE, reopenAsk, FROM_PICTURE, FROM_PICTURE_HINT, leftAsTheyAre, LOOK_HERE_LINE, MADE_AT_A_COMPUTER, NEW_FROM_PICTURE, NOT_HERE_LINE, ofWorldWords, onItWords, OPEN_AGAIN, OPEN_THERE, SAVE_TO_WORLD, savedInWords, signInToName, SIGN_IN_FOR_LIST, SIGN_IN_INSTEAD, SIGN_IN_LOSES, USE_THIS_KEY, TAB_KEY_HINT, KEYS_PAGE } from './core/draft-words';
import { summaryOf } from './core/draft';
import { unsavedDrawingWords } from './core/zone-words';
import { DraftStore } from './net/drafts';
import { DraftBoard } from './work/draft-board';
import { WorldMaker } from './work/new-world';
import type { Saved } from './work/save-draft';
import type { Folder } from './host/folder';
import { handsOff } from './host/hands';
import { followHost, pictureInFolder, type HostRead, type OwHost } from './host/host';
import { FILE_FOR_UNSAFE, HOST_OPENING, HOST_UNREADABLE, mapGoneWords, NO_MAPS, noneWords, UNSAFE_ADDRESS, unreadWords } from './host/words';
import type { AppPicture } from './view/picture';

/** The home's name on a back control: what the home is, a page of worlds. */
const ALL_WORLDS = 'All worlds';
/** The layout drawn here, named on a back control (its page's head without its note). */
/** The way back to a world's page, where its maps and layouts are listed. */
const ALL_MAPS = 'All maps';
const LAYOUT_BACK = 'By links, in 3D';

/** Pin counts per Map are read only when every Pin of the world fits one read. */
export const ONE_READ = 1000;
/** A world page's part shows this many rows before its "All N" press (a part only two longer shows whole). */
export const PART_FOLD = 12;
/** "Find a world" stands above the home's grids when the person has more worlds than this. */
export const FIND_AT = 12;

/** A section of the home: its grid, its cards in A to Z order, whether their counts are read here, its head line. */
interface HomeGrid {
  grid: HTMLElement;
  cards: WorldCardParts[];
  read: boolean;
  head: HTMLElement;
  section: HTMLElement;
}

/** One account card to count, and its section. */
interface CountJob {
  w: OwAccountWorld;
  card: WorldCardParts;
  key: string;
}

/**
 * Who a world is read as: the public (no key), a pasted key, the sign-in's account token, or the owner of a
 * folder an app handed over.
 */
export type Reader = 'public' | 'key' | 'account' | 'folder';

interface WorldState {
  id: string;
  reader: Reader;
  api: Api;
  store: WorldStore;
  meta: OwWorldMeta;
  rung: ReaderRung;
  /** The account's row for this world, when it is read on the token. */
  account: OwAccountWorld | null;
  /** Reads that are done, by name: `maps`, `pins`, `pins@<map>`, `markers@<map>`. */
  done: Set<string>;
  pinCounts: Map<string, number> | null;
  /** Why the counts are left out, when they are. */
  countsNote: string | null;
  graphs: GraphCache;
  /** Whole types read for the unplaced count, by type: kept apart from the store, so the count never moves the drawing. */
  countRows: Map<string, Row[]>;
  /** When the last whole type landed in `countRows` (or the whole Pin read): the 3D layout says it. */
  readAt: number | null;
  elements: Map<string, { body: Row | null; type: string | null; pins: Row[]; longWay: boolean }>;
  onWait: (line: string | null) => void;
  /** The board's writes, for a writer (a pasted key that may place pins); null for every other reader. */
  board: Board | null;
  /** The board's list: each type's rows, read once on demand. */
  lists: Map<string, Row[]>;
  /** The calendar its dates are said in, once a map with dates asked for it; gone again where the read failed. */
  calendar?: Promise<CalendarConfig | null>;
  /** A New map whose answer and read were both lost: its name and attempt, until checked or cancelled. */
  mapAttempt: { name: string; attempt: CreateAttempt } | null;
  /** Said once on the world's page: sketches dropped because the person no longer builds this world. */
  dropped?: string | null;
  /** The folder it was read from, the app's own word for which world that is, and how many folders in it could not be listed. */
  folder?: { files: Folder; world: string; unlisted: number };
}

/** A sign-out drops something: acts waiting for the PIN or to be sent, creates not yet confirmed, or sketches. */
function dropsSomething(p: { forPin: number; queued: number; unsettled: number; sketches: number; cut?: number; saving?: number; drawing?: OpenDrawing | null; kept?: readonly OpenDrawing[] }): boolean {
  return !!p.saving || p.forPin > 0 || p.queued > 0 || p.unsettled > 0 || p.sketches > 0 || !!p.cut || !!p.drawing || !!p.kept?.length;
}

const HOME: Address = { world: null, type: null, element: null, map: null, at: null, measure: false };

/** The line while a 429 is waited out: a visitor's budget, or the account's. */
const waitWords = (reader: Reader, n: number) =>
  reader === 'account' ? `OnlyWorlds asks for a pause between reads; reading again in ${n} s.` : `OnlyWorlds lets a visitor read 60 times a minute; reading again in ${n} s.`;

/** Sign out while a write is on the wire: what the page waits for. */
const SIGNING_OUT_WAITS_LINE = 'Signing out once your last change has finished…';
const SIGN_IN_HINT = 'Signed in, the mapper reads your worlds, and can make a key to save maps in a world you own or build. It makes that key at your first change in the world, and removes it when you sign out. Your sign-in is kept in this page’s memory. It is removed when you sign out, and ends by itself before six hours are up. A reload asks you to sign in again.';
/** The key's end: the board removed its key and the token, ten minutes before keel would end the token. */
const KEY_END_LINE = 'Your sign-in ended, so the mapper signed you out. Sign in again to go on.';
const KEY_HINT = 'Make a world key on onlyworlds.com, on the world’s page. A read key (ow_r_) reads. A write key (ow_w_) from a world’s owner or a co-builder can also place pins on its pictures and plans, with the OnlyWorlds PIN it asks for. The key stays in this page while it is open and is never stored: a reload asks for it again.';
/** Under the List, once an element marked hidden is drawn. */
const HIDDEN_LINE = 'Elements marked hidden are drawn as pins without links, as the OnlyWorlds graph rules have it.';
const PIN_OWNER_HINT = 'Left empty, the mapper asks for it at the first save that needs it.';
const PIN_PERSON_HINT = 'This is a co-builder’s key. Saving needs your own OnlyWorlds PIN, the one for your account.';
const WRITER_NOTE = 'This is a write key. On a picture or a plan, your changes save to the world. Keep the key and the PIN private.';
const NOT_WRITER_NOTE = 'This write key cannot place pins in this world: only its owner and its co-builders can. The maps here are read only.';
const UNCHECKED_NOTE = 'This write key could not be checked, so the maps here are read only. Paste it again to try once more.';
const SIGNED_OUT_LINE ='Signed out, and the sign-in is removed from your OnlyWorlds account. On a shared computer, sign out of onlyworlds.com too: until you do, the next Sign in here goes straight through.';
const UNCONFIRMED_LINE = 'Signed out here, but OnlyWorlds did not confirm the sign-in was removed, so it may still be live. Remove it in Account settings on onlyworlds.com.';
const LEFT_LINE = 'You left the page, so the mapper signed you out.';

/** The 3D picture's line for what stands on the floor, in the slot the 2D layout maps' count takes. */
function floorLine(answer: Pick<Links3dAnswer, 'unplaced'>): MapStatus['count'] {
  const text = floorWords3d(answer.unplaced.length);
  return text ? { text, cls: 'note' } : null;
}

/** Something of the folder could not be read: what is not in the rows may still be in the folder. */
const partly = (ws: WorldState): boolean => !!ws.folder && ws.folder.files.unread + ws.folder.unlisted > 0;

/** Said over a map or a layout too: a folder nothing is known of, whose Pins or elements would else be missing without a word. */
function unlistedNote(ws: WorldState): string[] {
  const { folder } = ws;
  const line = folder && folder.unlisted > 0 ? unreadWords(folder.files.unread, folder.unlisted) : null;
  return line ? [line] : [];
}

/** The element rows a layout reads, each a copy with its type. */
function rowsOf(ws: WorldState, types: readonly string[]): Row[] {
  const rows: Row[] = [];
  for (const t of types) for (const r of ws.countRows.get(t) ?? []) rows.push({ ...r, type: t });
  return rows;
}

/** The Pins held whole, for a layout's plate; null past their ceiling. */
function platePins(ws: WorldState): Row[] | null {
  const pins = ws.store.ofType('pin');
  return pins.length > PIN_CEILING ? null : pins;
}

function waymarkReader(ws: WorldState): 'member' | 'guest' | 'public' {
  if (ws.reader === 'public') return 'public';
  if (ws.reader === 'account' && ws.account?.role !== 'owner' && ws.account?.member_role === 'guest') return 'guest';
  return 'member';
}

export class App {
  readonly writer: AddressWriter;
  private gen = 0;
  private key: string | null = null;
  /** The 3D pictures kept for an account or a key: in this page's memory only, never on the device. */
  private holds: PageHolds = pageHolds();
  private keyWorld: string | null = null;
  private keyNote: string | null = null;
  /** What `/me` said of the pasted key, asked without a PIN. */
  private keyMe: OwMe | null = null;
  /** The pasted key's PIN, checked once by `/me`; in this object's memory only. */
  private keyPin: string | null = null;
  private world: WorldState | null = null;
  map: MapView | null = null;
  private page: HTMLElement;
  /** Aborted when the page is left: its reads in flight stop, its queued reads never start. */
  private leave = new AbortController();
  /** The sign-in: one account token, in this object's memory only. */
  private session: SignedIn | null = null;
  /** The write keys this sign-in makes, one per world, at the first board act there. */
  private minter: Minter | null = null;
  /** The boards of this sign-in (any world it opened as a writer): they end with it. */
  private boards = new Set<Board>();
  /** A mint answered `pin_required`: this account has no PIN, so a co-builder's tools stay off for the sign-in. */
  private pinRequired = false;
  /** The account's worlds, owned then joined, read once per sign-in. */
  private mine: OwAccountWorld[] | null = null;
  /** Every reader on the token, stopped together when the sign-in ends. */
  private onToken = new Set<Api>();
  /** The Maps lists the home read on the token, by world: handed to the world's page. */
  private homeMaps = new Map<string, Row[]>();
  /** A public world's count from this tab's own reading of its maps: its demo card says it, not the built-in copy. */
  private publicCounts = new Map<string, WorldCount>();
  /** The home's one queue: its rows are read one after another, never in a fan-out. */
  private homeQueue = new ReadQueue();
  /** A line the next home says once (signed out, the sign-in ended, a refused return). */
  private notice: string | null = null;
  /** The callback's exchange is running: nothing routes until its outcome. */
  private exchanging = false;
  /** The page has started to leave: a token that arrives now is revoked on arrival. */
  private leaving = false;
  /** Stops the watch on the key's end. */
  private expiry: (() => void) | null = null;
  /** What a sign-out would drop, summed over every board of the sign-in (a write in flight finishes on its own). */
  private signOutDrops(): { inFlight: boolean; forPin: number; queued: number; unsettled: number; sketches: number; cut: number; saving: number; drawing: OpenDrawing | null; kept: readonly OpenDrawing[] } {
    // What is kept for a map can be opened again in the world held alone: one left was answered for when it was left.
    const sum = { saving: [...this.runs.values()].filter((r) => r.minted).length, inFlight: false, forPin: 0, queued: 0, unsettled: 0, sketches: 0, cut: 0, drawing: null as OpenDrawing | null, kept: [] as readonly OpenDrawing[] };
    for (const b of this.boards) {
      const p = b.pending();
      sum.inFlight ||= p.inFlight;
      sum.forPin += p.forPin;
      sum.queued += p.queued;
      sum.unsettled += p.unsettled;
      sum.sketches += b.sketchCount();
      sum.cut += p.cut ?? 0;
      sum.drawing ??= p.drawing ?? null;
      if (b === this.world?.board) sum.kept = p.kept ?? [];
    }
    return sum;
  }

  /** Sketches dropped by the last sign-out or end of a sign-in, said with its line. */
  private sketchesDropped = 0;
  /** A region drawn, named or changed and not saved when the sign-in went: said with its line. */
  private regionsLost: string[] = [];
  /** A promote's element made but not placed when the sign-in went: said with its line. */
  private madeDropped: string[] = [];
  /** Leaving a board's page: its view stops listening and Undo is emptied (its writes go on). */
  private leaveBoard: (() => void) | null = null;
  /** The open map's board page. */
  private panel: BoardPanel | null = null;
  /**
   * One queue per world and key for the key reader's reads and its board's writes. A board lives and
   * dies with its world state; after Leave, its write on the wire still finishes, and a world read
   * again with the same key reads behind it on this queue, so a read never races a write it would miss.
   */
  private keyQueues = new Map<string, ReadQueue>();
  /** The PINs keel refused, per key, for the whole page: never sent again (the key form and the board share them). */
  private refusedPins = new Map<string, Set<string>>();
  /** The depth of the entry drawn now (the address writer's count of presses): Stay goes back to it. */
  private shownDepth = 0;
  /** The leave dialog is open: a second Back meanwhile asks nothing more. */
  private asking: Promise<boolean> | null = null;
  /** The maps kept on this computer only. */
  private readonly drafts = new DraftStore();
  /** The one on screen. `left`: leaving it was asked and answered. */
  private draftPage: { board: DraftBoard; panel: BoardPanel; save: SavePanel; left: boolean } | null = null;
  /** The last act on a draft just left is written down: what is read from the store after it holds it. */
  private written: Promise<void> = Promise.resolve();
  /** Saves that go on after their page was left, by map: it is opened again only when its save has ended. */
  private readonly runs = new Map<string, { end: Promise<void>; minted: boolean }>();
  /** Maps saved while this page is open, and their world: an older entry of the history leads there. */
  private readonly savedMaps = new Map<string, string>();
  /** A Stay is moving history back to the entry drawn: its popstate is not a new leaving. */
  private restoring = false;
  /** Leave was answered: the page's own unload asks nothing more. */
  private leaveAnswered = false;

  constructor(
    root: HTMLElement,
    /** The app that holds this page and hands it a folder's world; null on the web. */
    private readonly host: OwHost | null = null,
  ) {
    this.writer = new AddressWriter(history, () => location.search);
    this.page = h('main', { class: 'page' });
    root.append(this.page);
    window.addEventListener('popstate', () => {
      this.writer.cancelPending();
      if (this.restoring) {
        // Stay's own move back to the entry drawn: the page is already there. A move that lands
        // anywhere else (Stay's own never came, and this is a person's) is a real one.
        this.restoring = false;
        if (this.writer.depth() === this.shownDepth) return;
      }
      // A second Back while a dialog is open: that dialog answers for both (its Stay goes back to the entry drawn).
      if (this.asking) return;
      const now = () => {
        // The entry the history just left: a world page's place rides back on the entry its press opened.
        this.left = this.shown;
        void this.route();
      };
      const to = this.writer.current().world;
      if (!this.leavesBoard(to)) return now();
      // Back or Forward to another world with something unconfirmed: asked first; Leave routes to
      // the address as it is then.
      void this.askLeave(false, !this.leavesWorld(to)).then((leave) => leave && now());
    });
    // A write not yet answered: the page asks before it is left (the write itself is never stopped).
    window.addEventListener('beforeunload', (e) => {
      const p = this.draftPage;
      const draft = !!p && (this.draftLeave() !== null || p.board.writing || p.panel.typingName() || p.panel.zones.typing() || !!this.map?.typing());
      if (this.leaveAnswered || !(draft || this.world?.board?.holdsOnLeave || this.panel?.zones.typing())) return;
      e.preventDefault();
      e.returnValue = '';
    });
  }

  /** The open map's board, for the walks: never the key or the PIN. */
  boardState(): { on: boolean; saving: string[]; queued: boolean; undo: string | null; redo: string | null; canUndo: boolean; status: string | null; ask: string | null; askError: string | null; listOpen: boolean; sketches: { id: string; name: string; x: number; y: number }[]; sketchCount: number; made: string | null; linking: number; unsettled: number } | null {
    const b = this.world?.board;
    const mv = this.map;
    if (!b || !mv || this.draftPage) return null;
    const on = !!mv.root.classList.contains('board');
    const top = b.undoTop;
    return {
      on, saving: [...b.busy], queued: b.unconfirmed, undo: top ? undoWords(top) : null, redo: b.redoTop ? redoWords(b.redoTop.name, b.redoTop.act === 'zone' ? b.redoTop.zone : undefined) : null, canUndo: b.canUndo, status: b.status, ask: b.ask?.text ?? null, askError: b.ask?.error ?? null, listOpen: mv.boardOpen,
      sketches: b.sketchesOn(mv.reading.id), sketchCount: b.sketchCount(), made: b.madeLine?.words ?? null, linking: b.linkDrafts.size, unsettled: b.pending().unsettled,
    };
  }

  /** The open draft, for the walks: what is drawn, and how it is kept. */
  draftState(): { id: string; name: string; world: string | null; location: string | null; parent: string | null; pins: { id: string; element: string; x: number; y: number }[]; sketches: { id: string; name: string; type: string | null; x: number; y: number }[]; zones: string[]; points: number; undo: string | null; redo: string | null; running: string | null; writing: boolean; notKept: string | null; half: boolean } | null {
    const b = this.draftPage?.board;
    if (!b) return null;
    const d = b.draft;
    return {
      id: d.id, name: d.name, world: d.world?.id ?? null, location: d.location, parent: d.parent,
      pins: d.pins.map((p) => ({ id: p.id, element: p.element.id, x: p.x, y: p.y })), sketches: d.sketches.map(({ id, name, type, x, y }) => ({ id, name, type, x, y })), zones: d.zones.map((z) => z.name), points: d.markers.length,
      undo: b.undoSaid, redo: b.redoSaid, running: b.running, writing: b.writing, notKept: b.notKept, half: d.save !== null,
    };
  }

  /** Signed in or not, for the walks: never the token. */
  get signedIn(): boolean {
    return this.session !== null;
  }

  /** The state of the entry shown, kept so a Back knows which entry it left. */
  private shown: EntryState | null = null;
  /** The entry the last Back or Forward left; null after a press, a reload or a link. */
  private left: EntryState | null = null;

  /**
   * A press: a new entry, then the page follows it. `back`: a world page's place, carried on the new
   * entry. Leaving a world whose writes are unconfirmed asks first.
   */
  go(next: Address, shows: string | null = next.map, back?: EntryState['back']): void {
    const now = () => {
      this.left = null;
      this.writer.push({ ...next, measure: this.writer.current().measure }, shows, back);
      void this.route();
    };
    if (!this.leavesBoard(next.world)) return now();
    void this.askLeave(false, !this.leavesWorld(next.world)).then((leave) => leave && now());
  }

  /**
   * Going to this world (null: the home, which keeps the world's state) leaves a world whose board has anything
   * unconfirmed. A drawing not yet saved is the open map's alone, so any way off that map leaves it.
   */
  private leavesBoard(world: string | null): boolean {
    const ws = this.world;
    return this.draftLeave() !== null || this.leavesWorld(world) || (!this.draftPage && !!ws?.board?.drawing);
  }

  private leavesWorld(world: string | null): boolean {
    const ws = this.world;
    return !!ws?.board?.holdsOnLeave && !!world && world !== ws.id;
  }

  /**
   * The page's own dialog: what leaving would do, as the board stands; Stay (focused first) or
   * Leave. Leave abandons what was not sent (the write on the wire finishes on its own). Without
   * anything unconfirmed it answers Leave at once. For Sign out (`signOut`) it says "if you sign out"
   * and its press reads Sign out; that press abandons nothing, since the sign-out's own drop says what
   * was not saved, in its words. `mapOnly`: the world stays, only the open map is left, and with it a
   * drawing not yet saved; nothing else is asked about or abandoned.
   */
  private askLeave(signOut = false, mapOnly = false): Promise<boolean> {
    const draft = signOut ? null : this.draftLeave();
    if (draft) return this.asking ?? this.leaveDialog(draft, 'Leave', () => this.letDraftGo()).then(async (leave) => {
      const free = leave && (await this.askWorldLeave(false, mapOnly));
      // Stay to the second question: nothing was left, so the map asks again, and a save that ended meanwhile turns the page.
      if (leave && !free) this.draftStays();
      return free;
    });
    return this.askWorldLeave(signOut, mapOnly);
  }

  /** Leaving the open draft was asked and answered. (Its save may have ended meanwhile, and its page with it.) */
  private letDraftGo(): void {
    if (this.draftPage) {
      this.draftPage.left = true;
      this.draftPage.board.drawing = null;
    }
    this.leaveAnswered = true;
  }

  /** The page stays after all: its guards stand again. */
  private draftStays(): void {
    if (this.draftPage) this.draftPage.left = false;
    this.leaveAnswered = false;
  }

  /**
   * The world held is let go for another while the page stays: only what waits in that world is asked about, and the
   * page's own guard stands as it did, since nothing was left. Let go, it is held no more, a change nobody confirmed
   * with it: the next world is the one held, and what is done there is asked about in its turn.
   */
  private async worldFree(): Promise<boolean> {
    if (!this.world?.board?.holdsOnLeave) return true;
    const was = this.leaveAnswered;
    const free = await this.askWorldLeave();
    this.leaveAnswered = was;
    if (free && this.world) {
      this.release(this.world.api);
      this.world = null;
    }
    return free;
  }

  private askWorldLeave(signOut = false, mapOnly = false): Promise<boolean> {
    const board = this.world?.board;
    // Sign out says what it drops across every board of the sign-in; Leave, what this world's board holds.
    const what = signOut ? this.signOutDrops()
      : mapOnly ? (board?.drawing ? { inFlight: false, forPin: 0, queued: 0, unsettled: 0, sketches: 0, cut: 0, drawing: board.drawing } : null)
        : board ? { ...board.pending(), sketches: board.sketchCount() } : null;
    if (!what || (signOut ? !dropsSomething(what) : !board?.holdsOnLeave)) return Promise.resolve(true);
    return this.asking ?? this.leaveDialog(leaveWords(what, signOut ? 'sign out' : 'leave'), signOut ? 'Sign out' : 'Leave', () => {
      if (mapOnly) {
        if (!board) return;
        if (board.drawing) forgetKept(board, board.drawing);
        board.drawing = null;
        return;
      }
      if (!signOut) board?.abandon();
      if (board && !signOut) forgetKept(board, null);
      this.leaveAnswered = true;
    });
  }

  /** What leaving would do to the draft on screen, in words; null when it is all kept, or leaving was answered. */
  private draftLeave(): string | null {
    const p = this.draftPage;
    if (!p || p.left || p.board.over) return null;
    const { board } = p;
    // Behind another tab with nothing of its own, this tab holds nothing the browser has not.
    if (board.behind && !board.lost.length && !board.drawing) return null;
    return draftLeaveWords({ drawing: board.drawing ? unsavedDrawingWords(board.drawing) : null, kept: board.notKept === null, saving: board.running !== null, behind: board.behind && board.lost.length > 0 });
  }

  /** The page's own dialog: Stay (focused first), or the press that leaves; `onLeave` lets go of what the words named. */
  private leaveDialog(words: string, go: string, onLeave: () => void): Promise<boolean> {
    this.asking = new Promise<boolean>((done) => {
      const d = h('dialog', { class: 'leave-dialog', 'aria-labelledby': 'leave-words' });
      const end = (leave: boolean) => {
        d.close();
        d.remove();
        this.asking = null;
        if (leave) onLeave();
        else this.backToShown();
        done(leave);
      };
      const stay = button('Stay', () => end(false), { class: 'leave-stay' });
      d.append(h('p', { id: 'leave-words' }, words), h('p', { class: 'leave-presses' }, stay, ' ', button(go, () => end(true), { class: 'leave-go' })));
      d.addEventListener('cancel', (e) => {
        e.preventDefault();
        end(false);
      });
      document.body.append(d);
      d.showModal();
      stay.focus();
    });
    return this.asking;
  }

  /**
   * Stay: whatever moved history while the dialog was open (Back, Forward, a second Back), history
   * itself goes back to the entry drawn, so no entry is written over. The flag that lets that move
   * pass unrouted is spent by the next popstate, which passes only when it lands on the entry drawn
   * (a move that history could not make leaves the flag to a person's next move, routed as real).
   */
  private backToShown(): void {
    const d = stayDelta(this.shownDepth, this.writer.depth());
    if (d === null) return;
    this.restoring = true;
    history.go(d);
  }

  private keyQueue(world: string, key: string): ReadQueue {
    const k = `${world}|${key}`;
    let q = this.keyQueues.get(k);
    if (!q) this.keyQueues.set(k, (q = new ReadQueue()));
    return q;
  }

  private refusedFor(key: string): Set<string> {
    let s = this.refusedPins.get(key);
    if (!s) this.refusedPins.set(key, (s = new Set()));
    return s;
  }

  private teardown(): void {
    this.again = null;
    this.hostSaid = null;
    this.leave.abort();
    this.quiet = null;
    if (this.aside) this.release(this.aside.api);
    this.aside = null;
    this.leave = new AbortController();
    this.leaveBoard?.();
    this.leaveBoard = null;
    this.map?.destroy();
    this.map = null;
    clear(this.page);
    this.page.className = 'page';
  }

  private says(line: string): void {
    this.page.append(h('section', { class: 'intro' }, h('h1', {}, 'OnlyWorlds mapper'), h('p', { class: 'progress', role: 'status' }, line)));
  }

  // ---- the world an app hands over

  /** The app's word for the world on screen, and the line said in a world's place. */
  private hostWorld: string | null = null;
  private hostLine: string | null = HOST_OPENING;
  /** Names of Maps that left the folder while it was open here: an address that leads to one says which it was. */
  private goneMaps = new Map<string, string>();
  /** Said on the world's page: the Map that was open is gone. */
  private hostSaid: string | null = null;
  /**
   * How the page that is open takes a newer reading of its world: it reads what it draws of it first, and
   * answers with the turn itself, which then changes the page at once. Null: it is drawn anew.
   */
  private again: ((next: WorldState) => Promise<() => unknown>) | null = null;
  /** An app's page asks for one picture at a time. */
  private readonly pictureTurns = new ReadQueue();

  /** The page follows the folder the app has open, from now on. */
  follow(): void {
    void this.route();
    followHost(this.host!, (read, newest) => this.showHost(read, newest));
  }

  private async showHost(read: HostRead, newest: () => boolean): Promise<void> {
    let line = read.state === 'said' ? read.line : null;
    let next: WorldState | null = null;
    if (read.state === 'open') {
      try {
        next = await this.readFolder({ files: read.folder, world: read.world, unlisted: read.unlisted });
      } catch (err) {
        console.error(err);
        line = HOST_UNREADABLE;
      }
    }
    let turn: (() => unknown) | null = null;
    for (;;) {
      const { gen, again } = this;
      const same = next && again && this.world && this.hostWorld === next.folder!.world;
      turn = same ? await again(next!).catch((err) => {
        if (gen === this.gen) console.error(err);
        return null;
      }) : null;
      await handsOff();
      if (!newest()) return next?.api.close();
      // Gone to another page meanwhile: that one's turn is asked for.
      if (gen === this.gen) break;
    }
    const was = this.world;
    this.world = next;
    if (was) this.release(was.api);
    this.hostLine = line;
    if (!next) return void this.route();
    const another = this.hostWorld !== null && this.hostWorld !== next.folder!.world;
    this.hostWorld = next.folder!.world;
    if (another) {
      this.goneMaps.clear();
      this.writer.restart(this.firstPage(next));
    } else if (was) {
      for (const m of was.store.ofType('map')) this.goneMaps.set(m.id, mapName(m));
      for (const m of next.store.ofType('map')) this.goneMaps.delete(m.id);
    }
    if (turn) await this.inPlace(turn);
    else await this.route();
  }

  /** The folder's world, with its Maps, Pins, Markers and Zones whole: they lie in memory, and every page draws from them. */
  private async readFolder(folder: NonNullable<WorldState['folder']>): Promise<WorldState> {
    const api = new Api({ world: null, key: null, folder: folder.files });
    const meta = await api.world();
    const ws: WorldState = {
      id: meta.id, reader: 'folder', api, store: new WorldStore(), meta: { ...meta, name: typeof meta.name === 'string' ? meta.name : '' }, rung: 'owner', account: null, done: new Set(['maps', 'pins']), pinCounts: null, countsNote: null, countRows: new Map(), readAt: Date.now(),
      graphs: new GraphCache(), elements: new Map(), onWait: () => {}, board: null, lists: new Map(), mapAttempt: null, folder,
    };
    for (const type of ['map', 'pin', 'marker', 'zone']) ws.store.put(type, await api.all(type, undefined));
    for (const m of ws.store.ofType('map')) ws.done.add(`markers@${m.id}`);
    for (const k of ws.store.ofType('marker')) {
      const zone = linkId(k.zone);
      if (zone && !ws.store.has(zone)) ws.store.unseen.add(zone);
    }
    await this.ensureCounts(ws, new AbortController().signal);
    return ws;
  }

  /** What a map draws beyond its own rows, read before the page turns to it, so that nothing on it blinks. */
  private async readBodies(ws: WorldState, mapId: string): Promise<void> {
    for (const [type, ids] of bodiesToRead(ws.store, mapId)) {
      ws.store.put(type, await ws.api.byIds(type, ids));
      for (const id of ids) if (!ws.store.has(id)) ws.store.unseen.add(id);
    }
  }

  /** Where a folder's world opens: its one Map, else its maps, else with none the layout by its links, where there is something to lay out and the whole folder was read. */
  private firstPage(ws: WorldState): Address {
    const maps = ws.store.ofType('map');
    const at: Address = { ...HOME, world: ws.id, measure: this.writer.current().measure };
    if (maps.length === 1) return { ...at, map: maps[0].id };
    const { total } = countPlan(ws.meta.counts?.types as Record<string, unknown> | undefined);
    return !maps.length && !partly(ws) && total && total <= COUNT_CEILING ? { ...at, layout: 'by-links-3d' } : at;
  }

  /** The address, where it names a page of the folder's world; any other becomes the world's first page, in place. */
  private folderAddress(ws: WorldState): { at: Address; gone: string | null } {
    const a = this.writer.current();
    const here = a.world === ws.id && !a.fresh;
    if (here && (!a.map || ws.store.typeOf(a.map) === 'map')) return { at: a, gone: null };
    const gone = here ? this.goneMaps.get(a.map!) ?? null : null;
    if (gone !== null) this.writer.become({ ...HOME, world: ws.id, measure: a.measure });
    else this.writer.restart(this.firstPage(ws));
    return { at: this.writer.current(), gone };
  }

  /** The open page's rows are newer from here on: what still runs for the older ones is let go, and the page stays. */
  private newer(): number {
    this.again = null;
    this.leave.abort();
    this.leave = new AbortController();
    return ++this.gen;
  }

  /** `turn` changes the page under the person: the keyboard and the scroll stay where they were. */
  private async inPlace(turn: () => unknown): Promise<void> {
    const nameOf = (el: Element) => `${el.tagName}.${el.className} ${el.getAttribute('data-keep') ?? el.getAttribute('data-map') ?? el.getAttribute('aria-label') ?? el.textContent}`;
    const on = this.page.contains(document.activeElement) ? document.activeElement : null;
    const name = on && nameOf(on);
    const y = window.scrollY;
    const panel = this.page.querySelector('.panel')?.scrollTop ?? 0;
    await turn();
    if (on && !on.isConnected && document.activeElement === document.body) {
      [...this.page.querySelectorAll<HTMLElement>('a, button, input, canvas, [tabindex]')].find((el) => nameOf(el) === name)?.focus({ preventScroll: true });
    }
    if (window.scrollY !== y) window.scrollTo(0, y);
    const after = this.page.querySelector('.panel');
    if (after && after.scrollTop !== panel) after.scrollTop = panel;
  }

  /** Where the picture a scene names is had, on a page an app holds. */
  private appPicture(ws: WorldState, of: readonly (MapReading | null)[], url: string): AppPicture | null {
    const r = of.find((x) => x?.picture === url);
    if (!this.host || !ws.folder || !r) return null;
    const { host } = this;
    const { world } = ws.folder;
    return {
      address: isFileUrl(url) ? null : url,
      file: r.pictureFile === null ? null : { key: r.pictureFile, ask: () => pictureInFolder(host, world, r.id) },
      turn: (go) => this.pictureTurns.run(go),
    };
  }

  /** The folder's rows, for the walks: of each kind a map is made of, how many its reader served and how many the page holds. */
  folderState(): Record<string, { served: number; held: number }> | null {
    const ws = this.world;
    const files = ws?.folder?.files;
    if (!ws || !files) return null;
    return Object.fromEntries(['map', 'pin', 'zone', 'marker'].map((t) => [t, { served: files.served(t), held: ws.store.ofType(t).length }]));
  }

  // ---- the sign-in

  /** The first route: on the callback, only after the exchange's outcome, with nothing to press meanwhile. */
  async start(callback: Promise<SignInOutcome> | null): Promise<void> {
    if (callback) {
      this.exchanging = true;
      this.teardown();
      this.says('Signing in…');
      const outcome = await callback;
      this.exchanging = false;
      if (outcome.ok) {
        const s: SignedIn = { token: outcome.token, tokenId: outcome.tokenId, username: outcome.username, expiresAt: outcome.expiresAt, signedInAt: Date.now() };
        // A token that arrives after the page started to leave is revoked on arrival.
        if (this.leaving) {
          void revokeToken(s);
          this.notice = LEFT_LINE;
          this.replaceAddress('/');
        } else {
          this.beginSession(s);
          this.replaceAddress(outcome.resume ?? '/');
        }
      } else {
        this.notice = signInCallbackLine(outcome);
        this.replaceAddress('/');
      }
    }
    await this.route();
  }

  private replaceAddress(url: string): void {
    try {
      // A plain entry, as an address typed in: the map named in the url is still the map shown, so the
      // camera and the view keep writing to it (a marked state with no map would stop them).
      history.replaceState(null, '', url);
    } catch {
      /* the address stays */
    }
  }

  private beginSession(s: SignedIn): void {
    this.session = s;
    this.mine = null;
    this.pinRequired = false;
    this.minter = new Minter({ session: s, onEnded: () => this.endSession(ENDED_LINE) });
    // The key's end: ten minutes before the token's own end (or six hours from the sign-in, where keel
    // named none) the boards end, so no change is sent on a key about to end with its token, and the
    // token is revoked, then the key by its id.
    this.expiry = watchKeyEnd(s, () => this.keyEnd());
  }

  /**
   * Stop every read on the token, end this sign-in's boards (every act not yet sent is dropped with
   * `line`, their keys and PINs too, and nothing more is sent on a key), and forget the sign-in and
   * everything read on it. The mints and writes in flight finish on their own; the keys made are
   * answered for their revokes (work/ending.ts), never forgotten here.
   */
  private dropSession(line: string = SIGN_IN_AGAIN_LINE): Ending | null {
    const s = this.session;
    let dropped = 0;
    const boards = [...this.boards];
    for (const b of boards) dropped += b.end(line);
    // Counted after the end: a queued promote's sketch comes back as its act is dropped. The sketches of
    // this sign-in's worlds go with it (the world read on the token is forgotten below), and a promote cut
    // short says its element was made but not placed.
    this.sketchesDropped = boards.reduce((n, b) => n + b.sketchCount(), 0);
    this.regionsLost = boards.flatMap((b) => b.lost);
    this.madeDropped = boards.flatMap((b) => {
      const w = b.homeLine();
      return w ? [w] : [];
    });
    this.boards.clear();
    const minter = this.minter;
    this.minter = null;
    for (const api of this.onToken) api.close();
    this.onToken.clear();
    if (this.world?.reader === 'account') this.world = null;
    if (this.aside?.reader === 'account') this.aside = null;
    this.expiry?.();
    this.expiry = null;
    this.session = null;
    this.mine = null;
    this.pinRequired = false;
    this.homeMaps.clear();
    this.homeFind = '';
    // A PIN refused for a sign-in's key: the next sign-in makes another key, so the list starts again.
    for (const k of [...this.refusedPins.keys()]) if (k.startsWith('signin:')) this.refusedPins.delete(k);
    // The 3D pictures kept for an account or a key name what it read: they go with the sign-in.
    if (s) this.holds.clear();
    return s ? { s, minter, boards, dropped } : null;
  }

  /**
   * The sign-in ended (a 401 on the token, a page back from the cache), said once: every read on the
   * token stops, and every board's key and PIN are dropped; the home redraws as a stranger's in place;
   * a page read on the token goes to the home; a public world's page stays where it is, and the line
   * waits for the home.
   */
  private endSession(line: string, revoke = false): void {
    if (!this.session) return;
    const a = this.writer.current();
    const onTokenPage = !!a.world && (this.mine === null || this.readerFor(a.world) === 'account');
    const e = this.dropSession();
    // `revoke` (a page back from the cache): the token and its keys taken back as Sign out does. Else
    // the token works no more: its keys cannot be revoked with it, and nothing is minted after.
    if (e && revoke) void revokeAfter(e);
    else e?.minter?.close();
    this.notice = this.withSketches(e?.dropped ? `${line} ${droppedWords(e.dropped, 'ended')}` : line, 'ended');
    if (!a.world) this.routeUnlessDraft();
    else if (onTokenPage) this.go(HOME);
  }

  /**
   * The key's end, ten minutes before the token's: the boards end as at a sign-out, the key is revoked
   * with the token once the write in flight is done (then by its id, work/ending.ts), and the page
   * says the sign-in ended.
   */
  private keyEnd(): void {
    if (!this.session) return;
    const a = this.writer.current();
    const onTokenPage = !!a.world && (this.mine === null || this.readerFor(a.world) === 'account');
    const e = this.dropSession();
    if (!e) return;
    void revokeAfter(e);
    this.notice = this.withSketches(e.dropped ? `${KEY_END_LINE} ${droppedWords(e.dropped, 'ended')}` : KEY_END_LINE, 'ended');
    if (!a.world) this.routeUnlessDraft();
    else if (onTokenPage) this.go(HOME);
  }

  /** A map on this computer needs no sign-in to stay open: only its Save does, and says so there. */
  private routeUnlessDraft(): void {
    if (!this.draftPage) void this.route();
  }

  /** A sign-in's line, with the sketches it dropped said after it. */
  private withSketches(line: string, why: 'signed-out' | 'ended'): string {
    const n = this.sketchesDropped;
    const made = [...this.regionsLost, ...this.madeDropped];
    this.regionsLost = [];
    this.sketchesDropped = 0;
    this.madeDropped = [];
    return [line, ...made, ...(n ? [sketchesDroppedWords(n, why)] : [])].join(' ');
  }

  /**
   * Words that arrive after a sign-in went (a promote's element landing late): added to the home's line
   * when the home is drawn, else to the line the home says next.
   */
  private lateLine(words: string): void {
    const said = this.writer.current().world ? null : document.querySelector<HTMLElement>('.home .said');
    if (said && !said.hidden && said.textContent) {
      said.textContent = `${said.textContent} ${words}`;
      return;
    }
    if (said) {
      said.textContent = words;
      said.hidden = false;
      return;
    }
    this.lateWords.push(words);
  }

  /** Late words not yet said: the home says them after its line. */
  private lateWords: string[] = [];

  /**
   * The page is leaving: its token's revoke alone, sent at once, keepalive, not awaited (a page going
   * away cannot wait for an answer, and often delivers only its first request: Firefox, measured).
   * Every key this sign-in made is bound to the token (work/mint.ts), so keel revokes them with it.
   */
  pageHidden(): void {
    this.leaving = true;
    const s = this.session;
    if (!s) return;
    // Started here, the handler's first call: measured in Firefox under Playwright, a revoke started
    // from here left the page in every run, and one started a call deeper was cut off in most.
    void revokeToken(s);
    revokeKeysWithoutToken(s, this.minter?.held() ?? []); // no token id: nothing went above, so each key by its id
  }

  /**
   * The page is shown again. Back from the back/forward cache it holds a token it revoked, so it signs
   * out: its token's revoke at once (covering a hide that lost its own, never waiting behind the
   * waits), then, alive again, Sign out's road: the token once more, then each key by its id
   * (work/ending.ts).
   */
  pageShown(persisted: boolean): void {
    this.leaving = false;
    if (persisted && this.session) {
      void revokeToken(this.session);
      this.endSession(LEFT_LINE, true);
    }
  }

  /**
   * Sign out: the reads in flight stop and every act not yet sent is dropped; the mint and the write
   * in flight finish (each bounded); then the token is revoked, then each key by its id (work/ending.ts
   * says why both); then the page says what the token's revoke did. While a write finishes, the page
   * says that it waits for it.
   */
  private async signOut(): Promise<void> {
    const e = this.dropSession(SIGN_IN_AGAIN_LINE);
    if (!e) return;
    this.gen++;
    this.teardown();
    this.says(e.boards.some((b) => b.writing) ? SIGNING_OUT_WAITS_LINE : 'Signing out…');
    const out = await revokeAfter(e);
    const line = out.token === 'revoked' ? SIGNED_OUT_LINE : UNCONFIRMED_LINE;
    this.notice = this.withSketches(e.dropped ? `${droppedWords(e.dropped, 'signed-out')} ${line}` : line, 'signed-out');
    if (this.writer.current().world) this.go(HOME);
    else void this.route();
  }

  /** Who is signed in, with Sign out: the home's head and a world page's say it alike. */
  private accountBox(): HTMLElement {
    const s = this.session!;
    return h('div', { class: 'account' }, h('span', { class: 'who' }, 'Signed in as ', h('strong', {}, s.username)), button('Sign out', async () => {
      // Changes still waiting on a sign-in's board are asked about first, as Sign in asks. A pasted key's
      // board is not the sign-in's: Sign out does not end it, so it is never asked about here.
      // Asked only when Sign out would drop something (acts waiting for the PIN or to be sent, or not
      // yet confirmed, and sketches, which a sign-out drops): a write already in flight finishes on its
      // own, so alone it asks nothing.
      // Over every board of the sign-in, not only the world on screen: a sign-out ends them all.
      if (dropsSomething(this.signOutDrops()) && !(await this.askLeave(true))) return;
      void this.signOut();
    }, { class: 'signout quiet' }));
  }

  /** Sign in with OnlyWorlds, offered only on the registered origin and only when signed out. */
  private signInButton(said: HTMLElement, resume = () => resumeFrom(location.pathname, location.search), words = 'Sign in with OnlyWorlds', attrs: Record<string, string> = { class: 'signin' }): HTMLElement | null {
    if (this.session || !canSignIn()) return null;
    return button(words, async () => {
      // Signing in leaves the page: a board with anything unconfirmed is asked first.
      if (!(await this.askLeave())) return;
      said.hidden = false;
      said.textContent = 'Going to OnlyWorlds…';
      beginSignIn(resume()).catch((err: unknown) => {
        said.textContent = err instanceof Error ? err.message : 'Signing in did not start. Try again.';
        // The page was not left after all: leaving it is asked about again.
        this.draftStays();
      });
    }, attrs);
  }

  private accountRow(id: string): OwAccountWorld | null {
    return (this.session && this.mine?.find((w) => w.id === id)) || null;
  }

  private readerFor(id: string): Reader {
    if (this.accountRow(id)) return 'account';
    if (this.key && this.keyWorld === id) return 'key';
    return 'public';
  }

  /** A reader on the token: stopped with the others when the sign-in ends; its first 401 ends it. */
  private tokenApi(world: string | null, opts: { queue?: ReadQueue; onWait?: (n: number) => void } = {}): Api {
    const api = new Api({ world, key: null, token: this.session!.token, onEnded: () => this.endSession(ENDED_LINE), queue: opts.queue, onWait: opts.onWait });
    this.onToken.add(api);
    return api;
  }

  private release(api: Api): void {
    api.close();
    this.onToken.delete(api);
  }

  /** The account's worlds, read once per sign-in (one call: the list is unpaged), owned then joined. */
  private async ensureMine(signal: AbortSignal): Promise<OwAccountWorld[]> {
    if (this.mine) return this.mine;
    const s = this.session;
    if (!s) throw new ReadFailure('stopped', null, 'signed out');
    const api = this.tokenApi(null);
    try {
      const got = await api.accountWorlds(signal);
      if (this.session !== s) throw new ReadFailure('stopped', null, 'signed out');
      this.mine = accountOrder((Array.isArray(got) ? got : []).filter((w) => w && isId(w.id)));
      return this.mine;
    } finally {
      this.release(api);
    }
  }

  async route(): Promise<void> {
    if (this.exchanging) return;
    this.shown = this.writer.state();
    const gen = ++this.gen;
    const a = this.writer.current();
    this.shownDepth = this.writer.depth();
    this.leaveAnswered = false;
    this.teardown();
    if (this.host) return this.hostRoute(gen);
    if (a.draft) return this.openDraft(a.draft, gen, a.save === true);
    if (a.fresh && !a.world) return this.dropPage(null, a, gen);
    if (!a.world) return this.home(gen, null);
    if (!isId(a.world)) return this.home(gen, 'This is not a world id. A world id looks like 0695db52-5433-7332-8000-db7fe10da375.');
    // Signed in, which reader a world is read as waits on the account's list.
    if (this.session && !this.mine) {
      const s = this.statusPage('Opening the world');
      s.line('Reading your worlds.');
      try {
        await this.ensureMine(this.leave.signal);
      } catch (err) {
        if (gen !== this.gen) return;
        const f = asFailure(err);
        if (f.kind === 'ended' || f.kind === 'stopped') return;
        return s.fail(failureWords(f, 'account’s worlds'), () => void this.route());
      }
      if (gen !== this.gen) return;
      clear(this.page);
    }
    const ws = await this.ensureWorld(a.world, gen);
    if (!ws || gen !== this.gen) return;
    if (a.element) return this.elementPage(ws, a, gen);
    if (a.map) return this.mapPage(ws, a, gen, null, null);
    if (a.layout) return this.layoutPage(ws, gen);
    if (a.fresh && ws.board && !ws.board.off) return this.dropPage(ws, a, gen);
    return this.mapsPage(ws, gen);
  }

  /** A page of the folder's world, or the line said in its place. */
  private async hostRoute(gen: number): Promise<void> {
    const ws = this.world;
    if (!ws || this.hostLine !== null) {
      document.title = 'OnlyWorlds mapper';
      this.page.append(h('section', { class: 'intro' }, h('p', { class: 'progress', role: 'status' }, this.hostLine ?? HOST_OPENING)));
      return;
    }
    const { at, gone } = this.folderAddress(ws);
    this.shown = this.writer.state();
    this.shownDepth = this.writer.depth();
    this.hostSaid = gone === null ? null : mapGoneWords(gone);
    if (at.element) return this.elementPage(ws, at, gen);
    if (at.map) return this.mapPage(ws, at, gen, null, null);
    if (at.layout) return this.layoutPage(ws, gen);
    return this.mapsPage(ws, gen);
  }

  // ---- the home: a grid of world cards per section, then the ways in

  /** The home's grids by section, each with its cards in A to Z order; `read` when its counts are read here. */
  private homeGrids = new Map<string, HomeGrid>();
  /** The home's order, from the address: A to Z, or most maps first. Kept after the home, for the crumb back to it. */
  private homeSort: HomeSort = 'az';
  private sortPresses: { az: HTMLButtonElement; most: HTMLButtonElement } | null = null;
  /** The words in "Find a world", when the person has more than FIND_AT worlds: kept for the tab, so Back keeps them. */
  private homeFind = '';
  private noMatch: HTMLElement | null = null;

  private home(gen: number, error: string | null): void {
    document.title = 'OnlyWorlds mapper';
    const signal = this.leave.signal;
    const notice = [this.notice, ...this.lateWords].filter(Boolean).join(' ') || null;
    this.notice = null;
    this.lateWords = [];
    this.homeGrids = new Map();
    this.noMatch = null;
    this.homeSort = this.writer.current().sort === 'maps' ? 'maps' : 'az';
    const said = h('p', { class: 'said', role: 'status' }, notice ?? '');
    said.hidden = !notice;
    const s = this.session;
    // The head's right: who is signed in and Sign out; signed out, Sign in where it works, else where it does.
    const going = h('p', { class: 'said', role: 'status' });
    going.hidden = true;
    const signIn = this.signInButton(going);
    const right = s
      ? this.accountBox()
      : h('div', { class: 'account' }, signIn ?? h('span', { class: 'where-signin' }, 'Sign-in works on ', h('a', { href: 'https://maps.onlyworlds.com' }, 'maps.onlyworlds.com')));
    const head = h('header', { class: 'home-head' },
      h('h1', {}, 'OnlyWorlds mapper'),
      h('p', { class: 'purpose' }, 'See a world’s maps, and place pins on one you own or build.'),
      right);
    const here = draftCards({
      store: this.drafts,
      start: () => this.go({ ...HOME, fresh: 'picture' }),
      open: (id) => this.go({ ...HOME, draft: id }),
      openThere: (world, map) => this.go({ ...HOME, world, map }),
      worldName: (id) => this.accountRow(id)?.name || null,
      saving: (id) => this.runs.has(id),
      written: this.written,
      ends: [...this.runs.values()].map((r) => r.end),
      signal,
    });
    const home = h('div', { class: 'home column' }, head, said, going, this.howSignIn(), isPhone() ? null : here.el);
    // Signed in it sorts every section under it; signed out, the public worlds alone, and stands on their heading's line.
    if (s) home.append(this.sortBar(), this.mineSection(gen, signal, here.named));
    home.append(this.demoSection(), this.waysSection(error));
    // On a phone a map from a picture can't be started: that stands after all that can be done there.
    if (isPhone()) home.append(here.el);
    this.page.append(home);
    this.sortWords();
  }

  /** "How sign-in works": the sign-in's long words, folded behind one link that opens them in place. */
  private howSignIn(): HTMLElement {
    return h('details', { class: 'how' }, h('summary', {}, 'How sign-in works'), h('p', { class: 'hint' }, SIGN_IN_HINT));
  }

  /** The home's one sort, above the grids: one segmented pair, A to Z or most maps first, for every section. */
  private sortBar(): HTMLElement {
    const az = button('A to Z', () => this.setSort('az'), { class: 'sort-az' });
    const most = button('Most maps', () => this.setSort('maps'), { class: 'sort-maps' });
    this.sortPresses = { az, most };
    return h('div', { class: 'sort' }, h('span', { class: 'sort-label', id: 'sort-label' }, this.session ? 'Sort all worlds' : 'Sort the public worlds'), h('div', { class: 'seg', role: 'group', 'aria-labelledby': 'sort-label' }, az, most));
  }

  /** A press on the sort: every section alike, kept in the address by replace. */
  private setSort(by: HomeSort): void {
    if (by === this.homeSort) return;
    this.homeSort = by;
    this.writer.setSort(by === 'maps' ? 'maps' : null);
    for (const key of this.homeGrids.keys()) this.arrange(key);
    this.sortWords();
  }

  /** Which choice is pressed, and while cards are still counted, how many have landed. */
  private sortWords(): void {
    const p = this.sortPresses;
    if (!p) return;
    p.az.setAttribute('aria-pressed', String(this.homeSort === 'az'));
    p.most.setAttribute('aria-pressed', String(this.homeSort === 'maps'));
    const read = [...this.homeGrids.values()].flatMap((g) => (g.read ? g.cards : []));
    p.most.textContent = this.homeSort === 'maps' ? mostMapsWords(read.filter((c) => c.count !== null).length, read.length) : 'Most maps';
  }

  /**
   * A section's cards in the chosen order. Most maps waits until every card in the section has its
   * count (or its failure), so the order changes once, never card by card under the pointer; a focus
   * inside the grid stays where it was.
   */
  private arrange(key: string): void {
    const g = this.homeGrids.get(key);
    if (!g) return;
    const order = this.homeSort === 'maps' ? mostMapsOrder(g.cards) : g.cards;
    if (!order) return;
    const now = g.grid.children;
    if (order.every((c, i) => now[i] === c.el)) return;
    const active = document.activeElement;
    const keep = active instanceof HTMLElement && g.grid.contains(active) ? active : null;
    for (const c of order) g.grid.append(c.el);
    if (keep && document.activeElement !== keep) keep.focus();
  }

  /** A section: its heading, a line for the whole section (hidden), and its grid of cards (given A to Z), sorted as the home is. */
  private gridSection(key: string, heading: string, cards: WorldCardParts[], read: boolean): HTMLElement {
    const hid = `${key}-h`;
    const grid = h('ul', { class: 'wgrid', 'aria-labelledby': hid }, ...cards.map((c) => c.el));
    const head = h('p', { class: 'section-status', role: 'status' });
    head.hidden = true;
    const section = h('section', { class: `home-section ${key}`, 'aria-labelledby': hid }, h('h2', { id: hid }, heading), head, grid);
    this.homeGrids.set(key, { grid, cards, read, head, section });
    this.arrange(key);
    return section;
  }

  /** The demo worlds from the list built into the page, their counts with them: nothing is read until a press. */
  private demoSection(): HTMLElement {
    const mine = new Set(this.mine?.map((w) => w.id) ?? []);
    const shown = nameOrder(DEMOS.filter((d) => !mine.has(d.id)));
    const cards = shown.map((d) => {
      const c = worldCard({ id: d.id, name: d.name, role: d.words, button, link: (...kids) => this.linkTo({ ...HOME, world: d.id }, undefined, ...kids) });
      // The list built into the page is a copy from the day it was written: once this tab has read
      // the world's maps, its card says what the world's page said.
      c.setCount(this.publicCounts.get(d.id) ?? { maps: d.maps, layouts: d.layouts, cover: d.cover });
      return c;
    });
    // One name, signed in or out.
    const sec = this.gridSection('demos', 'Public worlds to try', cards, false);
    if (!this.session) sec.querySelector('h2')!.after(this.sortBar());
    sec.hidden = shown.length === 0;
    this.applyFind();
    return sec;
  }

  /** "Find a world": with more than FIND_AT worlds of the person's, a field that keeps the cards whose name holds its words. */
  private findBox(): HTMLElement {
    const input = h('input', { id: 'find-world', type: 'search', autocomplete: 'off', spellcheck: 'false', placeholder: 'A world’s name' });
    input.value = this.homeFind;
    const clearPress = button('Clear', () => {
      input.value = '';
      this.homeFind = '';
      this.applyFind();
      input.focus();
    }, { class: 'quiet clear-find' });
    const none = h('p', { class: 'note no-match', role: 'status' });
    none.hidden = true;
    this.noMatch = none;
    input.addEventListener('input', () => {
      this.homeFind = input.value;
      this.applyFind();
    });
    return h('div', { class: 'find' }, h('label', { for: 'find-world' }, 'Find a world'), h('div', { class: 'field' }, input), none, clearPress);
  }

  /** The cards whose name holds the find's words (case and accents aside); a section with none folds; none at all says so. */
  private applyFind(): void {
    const fold = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
    // Only while the field stands on the page: a stranger's home has none, and filters nothing.
    const q = this.noMatch ? fold(this.homeFind.trim()) : '';
    let shown = 0;
    for (const g of this.homeGrids.values()) {
      let here = 0;
      for (const c of g.cards) {
        const keep = !q || fold(c.name || 'A world with no name').includes(q);
        c.el.hidden = !keep;
        if (keep) here++;
      }
      g.section.hidden = g.cards.length === 0 || (!!q && here === 0);
      shown += here;
    }
    const none = this.noMatch;
    if (!none) return;
    none.hidden = !q || shown > 0;
    none.textContent = none.hidden ? '' : `No world matches “${this.homeFind.trim()}”.`;
    none.parentElement?.querySelector<HTMLElement>('.clear-find')?.toggleAttribute('hidden', !q);
  }

  /** Signed in: the account's worlds, yours then shared with you, every card's maps read in turn. */
  private mineSection(gen: number, signal: AbortSignal, onRead: () => void): HTMLElement {
    const status = h('p', { class: 'progress', role: 'status' }, 'Reading your worlds.');
    const box = h('div', { class: 'mine' }, status);
    const load = async () => {
      clear(status);
      status.className = 'progress';
      status.setAttribute('role', 'status');
      status.append('Reading your worlds.');
      status.hidden = false;
      let mine: OwAccountWorld[];
      try {
        mine = await this.ensureMine(signal);
      } catch (err) {
        if (gen !== this.gen) return;
        const f = asFailure(err);
        if (f.kind === 'ended' || f.kind === 'stopped') return;
        clear(status);
        status.className = 'failure';
        status.setAttribute('role', 'alert');
        status.append(failureWords(f, 'account’s worlds') + ' ', button('Try again', () => void load(), { class: 'retry' }));
        return;
      }
      if (gen !== this.gen) return;
      status.hidden = true;
      onRead();
      // A demo world on the account's list is shown once, in the person's own section.
      this.page.querySelector('.home-section.demos')?.replaceWith(this.demoSection());
      if (!mine.length) {
        status.hidden = false;
        status.className = 'note';
        status.textContent = 'This account has no worlds yet. Make one on onlyworlds.com.';
        this.sortWords();
        return;
      }
      if (mine.length > FIND_AT) box.append(this.findBox());
      // The site's two sections (the dashboard's split): the worlds you own, then those shared with you.
      const card = (w: OwAccountWorld) => worldCard({ id: w.id, name: w.name, role: w.role === 'owner' ? null : roleWords(w), button, link: (...kids) => this.linkTo({ ...HOME, world: w.id }, undefined, ...kids) });
      const parts = [
        { key: 'own', heading: 'Your worlds', worlds: nameOrder(mine.filter((w) => w.role === 'owner')) },
        { key: 'shared', heading: 'Shared with you', worlds: nameOrder(mine.filter((w) => w.role !== 'owner')) },
      ];
      const jobs: CountJob[] = [];
      for (const p of parts) {
        if (!p.worlds.length) continue;
        const cards = p.worlds.map(card);
        box.append(this.gridSection(p.key, p.heading, cards, true));
        p.worlds.forEach((w, i) => jobs.push({ w, card: cards[i], key: p.key }));
      }
      this.applyFind();
      this.countAll(gen, signal, jobs);
      this.sortWords();
    };
    void load();
    return box;
  }

  /**
   * Every account card's count, one read at a time in the home's one queue (a 429 waited out), in the
   * cards' order. A world read once in this tab is counted at once. A section stops at its first
   * failure that is the network's (a lost connection, or a wait OnlyWorlds kept asking for): it says
   * so once at its head, its other cards say "Not counted", and its one Try again resumes them. A
   * time limit is one world's: its card fails alone, with its own Try again.
   */
  private countAll(gen: number, signal: AbortSignal, jobs: CountJob[]): void {
    const queue: CountJob[] = [];
    const parked = new Map<string, CountJob[]>();
    let running = false;
    const settle = (key: string) => {
      this.arrange(key);
      this.sortWords();
    };
    const resume = (key: string) => {
      const list = parked.get(key) ?? [];
      parked.delete(key);
      const g = this.homeGrids.get(key);
      if (g) {
        const had = g.head.contains(document.activeElement);
        g.head.hidden = true;
        clear(g.head);
        if (had) list[0]?.card.link.focus({ preventScroll: true });
      }
      for (const j of list) j.card.setWaiting();
      queue.push(...list);
      this.sortWords();
      void pump();
    };
    const stop = (j: CountJob, words: string) => {
      const rest = [j, ...queue.filter((q) => q.key === j.key)];
      for (let i = queue.length - 1; i >= 0; i--) if (queue[i].key === j.key) queue.splice(i, 1);
      parked.set(j.key, rest);
      for (const q of rest) q.card.setNotCounted();
      const g = this.homeGrids.get(j.key);
      if (g) {
        clear(g.head);
        g.head.className = 'section-status failure';
        g.head.append(`${words} The rest of this section is not counted. `, button('Try again', () => resume(j.key), { class: 'retry' }));
        g.head.hidden = false;
      }
      settle(j.key);
    };
    const pump = async () => {
      if (running) return;
      running = true;
      try {
        while (queue.length && gen === this.gen && !signal.aborted && this.session) {
          const j = queue.shift()!;
          const out = await this.countOne(gen, j, signal, () => {
            j.card.setWaiting();
            queue.push(j);
            this.sortWords();
            void pump();
          });
          if (gen !== this.gen) return;
          if (out.stop) stop(j, out.stop);
          else settle(j.key);
        }
      } finally {
        running = false;
      }
    };
    for (const j of jobs) {
      const held = this.homeMaps.get(j.w.id);
      if (held) {
        j.card.setCount(worldCount(held));
        continue;
      }
      j.card.setWaiting();
      queue.push(j);
    }
    for (const key of new Set(jobs.map((j) => j.key))) this.arrange(key);
    void pump();
  }

  /**
   * One card's count: the world's Maps list, read on the token, kept for the tab and handed to the
   * world's page. `stop` is set when the failure is the network's, for the section to stop on.
   */
  /** Time limits in a row among the home's reads: the second stops the section (round 3's S1). */
  private homeTimeouts = 0;

  private async countOne(gen: number, j: CountJob, signal: AbortSignal, again: () => void): Promise<{ stop?: string }> {
    const { w, card } = j;
    const held = this.homeMaps.get(w.id);
    if (held) {
      card.setCount(worldCount(held));
      return {};
    }
    if (!this.session || signal.aborted) return {};
    card.setCounting();
    this.sortWords();
    const api = this.tokenApi(w.id, { queue: this.homeQueue, onWait: (n) => gen === this.gen && card.setCounting(n ? `OnlyWorlds asks for a pause: counting again in ${n} s.` : undefined) });
    try {
      const maps = await api.all('map', undefined, undefined, undefined, signal);
      this.homeMaps.set(w.id, maps);
      this.homeTimeouts = 0;
      if (gen === this.gen) card.setCount(worldCount(maps));
      return {};
    } catch (err) {
      if (gen !== this.gen) return {};
      const f = asFailure(err);
      if (f.kind === 'ended' || f.kind === 'stopped') return {};
      if (f.kind === 'network') return { stop: failureWords(f, 'maps') };
      // One slow world fails alone; a second time limit in a row is a connection that stalls, and stops the section.
      this.homeTimeouts = f.kind === 'timeout' ? this.homeTimeouts + 1 : 0;
      if (this.homeTimeouts >= 2) { this.homeTimeouts = 0; return { stop: failureWords(f, 'maps') }; }
      if (f.kind === 'refused' && f.status === 429) return { stop: 'OnlyWorlds kept asking for a pause.' };
      // Access taken away: nothing to try again. A server's failure or one world's time limit may pass: Try
      // again on that card only, which puts it last in line.
      if (f.kind === 'not-found' || f.status === 403) card.setFailure('You no longer have access to this world. Ask its owner to add you again.', null);
      else card.setFailure(failureWords(f, 'maps'), f.kind === 'server' || f.kind === 'timeout' ? again : null);
      return {};
    } finally {
      this.release(api);
    }
  }

  /** The other ways in, written as a pair: a world by its id, a world by its key. */
  private waysSection(error: string | null): HTMLElement {
    const input = h('input', { id: 'world-id', name: 'world', autocomplete: 'off', spellcheck: 'false', placeholder: 'e.g. 0695db52-…' });
    const msg = h('p', { class: 'error', role: 'alert' }, error ?? '');
    msg.hidden = !error;
    const form = h('form', { class: 'open-form' }, h('label', { for: 'world-id' }, 'World id'), h('div', { class: 'field' }, input, h('button', { type: 'submit' }, 'Open')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (!isId(v)) {
        msg.textContent = 'This is not a world id. A world id looks like 0695db52-5433-7332-8000-db7fe10da375.';
        msg.hidden = false;
        return;
      }
      this.go({ ...this.writer.current(), world: v, map: null, element: null, type: null, at: null, layout: null, sort: null });
    });
    return h('section', { class: 'intro ways', 'aria-label': 'Other ways in' },
      h('h2', {}, 'Open a world by its id'),
      form, msg,
      h('h2', {}, 'Open a world by its key'), this.keyForm(null));
  }

  // ---- the key

  private link(text: string, to: Address): HTMLAnchorElement {
    return this.linkTo(to, undefined, text);
  }

  /** A link that is a press (a new entry) for a plain click, and an ordinary link for a new tab. */
  private linkTo(to: Address, cls: string | undefined, ...children: (Node | string)[]): HTMLAnchorElement {
    const url = new URLSearchParams();
    if (to.world) url.set('world', to.world);
    if (to.map) url.set('map', to.map);
    if (to.sort === 'maps' && !to.world) url.set('sort', 'maps');
    const q = url.toString();
    const a = h('a', { href: q ? `/?${q}` : '/', class: cls }, ...children);
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      this.go(to);
    });
    return a;
  }

  /**
   * The key form: a world key, held in this page's memory only (a reload asks again), read when its
   * button is pressed and cleared from the field at once. A write key is asked `/me` without a PIN
   * first, to learn whose it is: one that may place pins (the owner's, a co-builder's) then asks for
   * its PIN, checked once by `/me` with it (a co-builder's own account PIN, required; the owner's,
   * the world's PIN if it has one, which may be left empty and is then asked at the first save).
   *
   * A password field, so assistive technology reads it masked: a key spoken aloud, or read by an
   * accessibility tool, is a leak the person cannot see happen. It stands outside any form and asks
   * for no autocomplete, which is the answer to the browser's offer to save it: without a submitted
   * form the offer is rarely made, and a key a person chose to save is the smaller harm.
   *
   * `onKey`: the form stands in a panel of its own, and is told once a key that writes is held. `onRefused`: told of a
   * key that was read and does not let its holder save there, or that OnlyWorlds did not take; never of a failed read.
   */
  private keyForm(addressWorld: string | null, onKey: (() => void) | null = null, saves = false, onRefused: (() => void) | null = null): HTMLElement {
    const input = h('input', { id: 'world-key', type: 'password', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'data-lpignore': 'true', 'data-1p-ignore': 'true', placeholder: saves ? 'ow_w_…' : 'ow_r_… or ow_w_…' });
    const msg = h('p', { class: 'error', role: 'alert' });
    msg.hidden = true;
    // What the form is doing (reading the key, checking the PIN): the ordinary status style, in a polite
    // live region that stays in the page, so the line is read when it changes and never looks like a refusal.
    const progress = h('div', { class: 'key-progress', 'aria-live': 'polite' });
    const show = button('Show', () => {
      const shown = input.type === 'password';
      input.type = shown ? 'text' : 'password';
      show.textContent = shown ? 'Hide' : 'Show';
      show.setAttribute('aria-pressed', String(shown));
    }, { class: 'show-key', 'aria-pressed': 'false', 'aria-controls': 'world-key' });
    const open = h('button', { type: 'button', class: 'open-key' }, saves ? USE_THIS_KEY : 'Open with this key');
    // The PIN, shown once `/me` says the pasted write key may place pins.
    const pinInput = h('input', { id: 'world-pin', type: 'password', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'data-lpignore': 'true', 'data-1p-ignore': 'true' });
    const pinLabel = h('label', { for: 'world-pin', id: 'world-pin-label' }, PIN_OWNER_LABEL);
    const pinGo = h('button', { type: 'button', class: 'open-pin' }, 'Open the world');
    const pinHint = h('p', { class: 'hint pin-hint' });
    const pinBox = h('div', { class: 'pin-step' }, pinLabel, h('div', { class: 'field' }, pinInput, pinGo), pinHint);
    pinBox.hidden = true;
    const form = h('div', { class: 'key-form', role: 'group', 'aria-labelledby': 'world-key-label' },
      h('label', { for: 'world-key', id: 'world-key-label' }, 'World key'),
      h('div', { class: 'field' }, input, show, open),
      saves ? h('p', { class: 'hint' }, TAB_KEY_HINT[0], h('a', { href: KEYS_PAGE, target: '_blank', rel: 'noopener' }, TAB_KEY_HINT[1]), TAB_KEY_HINT[2]) : h('p', { class: 'hint' }, KEY_HINT),
      pinBox,
      progress,
      msg);
    /** A refusal (an alert), or nothing. Any line said ends the progress line. */
    const say = (text: string | null, extra?: Node) => {
      clear(progress);
      clear(msg);
      msg.hidden = !text;
      if (pending) reveal();
      if (!text) return;
      msg.append(text);
      if (extra) msg.append(' ', extra);
      if (pending) reveal();
    };
    /** A progress line: the status style, said politely; it ends any refusal said before it. */
    const working = (text: string) => {
      clear(msg);
      msg.hidden = true;
      clear(progress);
      progress.append(h('p', { class: 'progress' }, text));
    };
    /**
     * The PIN step in view: its field, its press and the line under it (an error included) inside the
     * window, or the part a phone's keyboard leaves, scrolled only as far as needed and never past the
     * step's own top.
     */
    const reveal = () => {
      if (pinBox.hidden) return;
      // The visible band: what the visual viewport shows (a phone's keyboard takes the rest).
      const vv = window.visualViewport;
      const seenTop = vv ? vv.offsetTop : 0;
      const seenBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
      const m = 12;
      const top = pinBox.getBoundingClientRect().top;
      const bottom = Math.max(pinBox.getBoundingClientRect().bottom, msg.hidden ? 0 : msg.getBoundingClientRect().bottom);
      const by = Math.min(bottom - (seenBottom - m), top - (seenTop + m));
      if (bottom > seenBottom - m && by > 0) window.scrollBy(0, by);
    };
    // A phone's keyboard rises after the field takes the focus: while the step is open, each change of
    // the visible band reveals it again (a scroll does not change the band's size, so this never loops).
    // A pinch zoom changes the band too: only a band at scale 1 (a keyboard's) moves the page.
    const onBand = () => {
      if ((window.visualViewport?.scale ?? 1) === 1) reveal();
    };
    const listenBand = (on: boolean) => {
      const vv = window.visualViewport;
      if (!vv) return;
      if (on) vv.addEventListener('resize', onBand);
      else vv.removeEventListener('resize', onBand);
    };
    this.leave.signal.addEventListener('abort', () => listenBand(false), { once: true });
    /** A write key that may place pins, waiting for its PIN. */
    let pending: { key: string; meta: OwWorldMeta; me: OwMe; kind: string } | null = null;
    let checking = false;
    /** The PIN step closed: the key's own press is pressable again. */
    const closePin = () => {
      pending = null;
      pinBox.hidden = true;
      open.disabled = false;
      listenBand(false);
    };
    const finish = async (key: string, meta: OwWorldMeta, me: OwMe | null, kind: string, pin: string | null) => {
      closePin();
      if (input.value.trim() === key) input.value = '';
      const want = addressWorld ?? this.writer.current().world;
      const other = !!want && isId(want) && meta.id !== want;
      const maySave = isWriter(me) && (!needsOwnPin(me) || !!pin);
      const cannot = kind === 'write' ? NOT_WRITER_NOTE : 'This key only reads. Saving needs a write key (it starts with ow_w_).';
      // In a panel, what the key opens is looked at before anything waiting in another world is asked about.
      if (onKey && (other || (!maySave && this.world?.board?.holdsOnLeave))) {
        say(other ? `This key opens the world “${meta.name}”, not the one this map belongs to.` : cannot);
        // With no answer to whose key it is, nothing was refused.
        if (other || me) onRefused?.();
        return;
      }
      // A key pasted (another, or the same again) releases the world drawn now: anything unconfirmed is asked first.
      if (onKey ? !(await this.worldFree()) : !(await this.askLeave())) return say(onKey ? 'The key was not used: changes in another world are still waiting there.' : null);
      if (other) {
        return say(`This key opens the world “${meta.name}”, not the one in the address.`, button(`Open “${meta.name}” instead`, () => {
          this.useKey(key, meta.id, kind, me, pin);
          this.go({ world: meta.id, map: null, element: null, type: null, at: null, measure: false });
        }));
      }
      this.useKey(key, meta.id, kind, me, pin);
      if (onKey && this.holdsKeyFor(meta.id)) return onKey();
      if (onKey) {
        say(cannot);
        if (me) onRefused?.();
        return;
      }
      if (want === meta.id) void this.route();
      else this.go({ world: meta.id, map: null, element: null, type: null, at: null, measure: false });
    };
    const submit = async () => {
      const key = input.value.trim();
      // The key stays in its field, masked, while it is read and while its PIN is asked (so it is
      // never seen as lost); every other outcome clears it.
      if (input.type !== 'password') show.click();
      closePin();
      const refuse = (text: string) => {
        input.value = '';
        say(text);
      };
      const kind = detectKeyKind(key);
      if (kind === 'legacy') return refuse('Keys of ten digits are not taken here. Make a world key on onlyworlds.com (it starts with ow_r_ or ow_w_) and paste that.');
      if (kind === 'account') return refuse('This is an account token, not a world key. Paste a world key (it starts with ow_r_ or ow_w_).');
      if (kind !== 'read' && kind !== 'write') return refuse('This does not look like a world key. A world key starts with ow_r_ or ow_w_.');
      working('Reading the world with this key.');
      const api = new Api({ world: null, key });
      let meta: OwWorldMeta;
      let me: OwMe | null = null;
      try {
        meta = await api.world();
        // Whose key it is, asked without a PIN: a read of /me never counts on the PIN wall.
        try {
          me = await api.me();
        } catch {
          me = null;
        }
      } catch (err) {
        const f = asFailure(err);
        // A key typed over it meanwhile is the person's own: only the key read is cleared.
        if (input.value.trim() === key) input.value = '';
        const refused = f.status === 401 || f.status === 403;
        say(refused ? 'OnlyWorlds did not take this key.' : failureWords(f, 'world'));
        if (refused) onRefused?.();
        return;
      } finally {
        api.close();
      }
      if (!me || !isWriter(me)) return finish(key, meta, me, kind, null);
      pending = { key, meta, me, kind };
      // One press at a time: the key's own press waits while its PIN is asked.
      open.disabled = true;
      const person = needsOwnPin(me);
      pinLabel.textContent = person ? PIN_PERSON_LABEL : PIN_OWNER_LABEL;
      pinHint.textContent = person ? PIN_PERSON_HINT : PIN_OWNER_HINT;
      pinBox.hidden = false;
      say(null);
      pinInput.focus({ preventScroll: true });
      listenBand(true);
      reveal();
    };
    const submitPin = async () => {
      const p = pending;
      if (!p || checking) return;
      const pin = pinInput.value.trim();
      pinInput.value = '';
      if (!pin) {
        if (needsOwnPin(p.me)) return say(PIN_PERSON_ASK_LINE);
        return finish(p.key, p.meta, p.me, p.kind, null);
      }
      // A PIN refused once is never sent again, here or by the board: each wrong one counts on the account's wall.
      const refused = this.refusedFor(p.key);
      if (refused.has(pin)) return say(PIN_WRONG_LINE);
      checking = true;
      working('Checking the PIN.');
      try {
        await new WriteClient({ key: p.key, pin: null, queue: new ReadQueue() }).checkPin(pin);
      } catch (err) {
        // A wrong PIN is a 401 that names the PIN; any other 401 is the key itself.
        if (err instanceof OwApiError && err.status === 401 && err.param === 'API-Pin') {
          refused.add(pin);
          return say(PIN_WRONG_LINE);
        }
        if (err instanceof OwApiError && (err.status === 401 || err.status === 403)) return say('OnlyWorlds did not accept this key. Open the world again with a write key.');
        if (err instanceof OwApiError && err.status === 429 && err.param === 'API-Pin') return say(pinWallWords(err.retryAfter, false));
        if (err instanceof LostAnswer) return say('The PIN check did not reach OnlyWorlds. Try again.');
        return say('OnlyWorlds could not check the PIN. Try again.');
      } finally {
        checking = false;
      }
      await finish(p.key, p.meta, p.me, p.kind, pin);
    };
    open.addEventListener('click', () => void submit());
    // A new key typed while a PIN is asked: the PIN step closes, and the key's press takes the new one.
    input.addEventListener('input', () => {
      if (pending) closePin();
    });
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      // While its PIN is asked, the key's press waits (Enter as much as the button).
      if (open.disabled) return;
      void submit();
    });
    pinGo.addEventListener('click', () => void submitPin());
    pinInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      void submitPin();
    });
    return form;
  }

  private useKey(key: string, world: string, kind: string, me: OwMe | null = null, pin: string | null = null): void {
    if (this.world) this.release(this.world.api);
    this.world = null;
    // One set aside, or still being read, was read on what was held before this key.
    if (this.aside) this.release(this.aside.api);
    this.aside = this.quiet = null;
    this.key = key;
    this.keyWorld = world;
    this.keyMe = me;
    this.keyPin = pin;
    this.keyNote = kind !== 'write' ? null : !me ? UNCHECKED_NOTE : isWriter(me) ? WRITER_NOTE : NOT_WRITER_NOTE;
  }

  // ---- the world

  private statusPage(title: string): { line: (text: string, cls?: string) => void; fail: (text: string, retry: () => void) => void; box: HTMLElement } {
    const box = h('div', { class: 'status-page', 'aria-live': 'polite' });
    this.page.append(h('section', { class: 'intro' }, h('h1', {}, title), box));
    return {
      box,
      line: (text, cls = 'progress') => {
        clear(box);
        box.append(h('p', { class: cls }, text));
      },
      fail: (text, retry) => {
        clear(box);
        box.append(h('p', { class: 'failure', role: 'alert' }, text + ' ', button('Try again', retry, { class: 'retry' })));
      },
    };
  }

  /** The sketches dropped when the person no longer builds this world, said once on its page; else what is kept unsaved for one of its maps. */
  private droppedNote(ws: WorldState): HTMLElement | null {
    const d = ws.dropped ?? (ws.board ? keptLine(ws.board, (id) => mapName(ws.store.get(id))) : null);
    ws.dropped = null;
    return d ? h('p', { class: 'note sketches-dropped' }, d) : null;
  }

  private async ensureWorld(id: string, gen: number): Promise<WorldState | null> {
    const reader = this.readerFor(id);
    if (this.world && this.world.id === id && this.world.reader === reader) return this.world;
    // Sketches on the world's board before it is read again: if the new reading gives no board, they are said dropped.
    const sketched = this.world?.id === id ? this.world.board?.sketchCount() ?? 0 : 0;
    if (this.world) this.release(this.world.api);
    this.world = null;
    const s = this.statusPage('Opening the world');
    s.line('Reading the world.');
    let ws: WorldState;
    try {
      ws = await this.readWorld(id, reader, (l) => s.line(l, 'wait'));
    } catch (err) {
      if (gen !== this.gen) return null;
      const f = asFailure(err);
      if (f.kind === 'ended') return null;
      if (f.kind === 'not-found' && reader === 'public') {
        this.teardown();
        this.notPublic(id);
        return null;
      }
      s.fail(failureWords(f, 'world'), () => void this.route());
      return null;
    }
    if (sketched && (!ws.board || ws.board.off)) ws.dropped = sketchesDroppedWords(sketched, 'writer');
    this.world = ws;
    if (gen !== this.gen) return null;
    clear(this.page);
    return ws;
  }

  /** The world read quietly, for a page that is drawn already: one read at a time, and the world held is let go for another. */
  private async quietWorld(id: string): Promise<WorldState> {
    const { signal } = this.leave;
    if (this.session) await this.ensureMine(new AbortController().signal);
    // Its page was left while the account's list was read: nothing of this read is wanted any more.
    if (signal.aborted) throw new ReadFailure('stopped', null, 'the page was left');
    const reader = this.readerFor(id);
    if (this.world?.id === id && this.world.reader === reader) return this.world;
    if (this.aside?.id === id && this.aside.reader === reader) return this.hold(this.aside);
    if (this.quiet?.id === id && this.quiet.reader === reader) return this.quiet.ws;
    const run = { id, reader, ws: this.readWorld(id, reader, () => undefined) };
    this.quiet = run;
    try {
      const ws = await run.ws;
      if (this.world === ws) return ws;
      // Its page was left meanwhile: the world of the page that is there now stays.
      if (this.quiet !== run) {
        this.release(ws.api);
        throw new ReadFailure('stopped', null, 'the page was left');
      }
      return this.hold(ws);
    } finally {
      if (this.quiet === run) this.quiet = null;
    }
  }
  /**
   * A world read quietly takes the place of the one held, unless something is in hand there (sketch elements, a
   * change that waits): that one is never let go without its question, and the other is kept beside it for this page.
   */
  private hold(ws: WorldState): WorldState {
    const held = this.world;
    if (held && held !== ws && held.id !== ws.id && held.board?.holdsOnLeave) {
      if (this.aside && this.aside !== ws) this.release(this.aside.api);
      this.aside = ws;
      return ws;
    }
    if (this.aside === ws) this.aside = null;
    if (held && held !== ws) this.release(held.api);
    this.world = ws;
    return ws;
  }
  private aside: WorldState | null = null;
  private quiet: { id: string; reader: Reader; ws: Promise<WorldState> } | null = null;

  /** One world read as this reader: its head, who reads, and for a writer its board. `say` is told of a wait. Throws the failure. */
  private async readWorld(id: string, reader: Reader, say: (line: string) => void): Promise<WorldState> {
    const account = reader === 'account' ? this.accountRow(id) : null;
    let waitLine: (l: string | null) => void = () => {};
    const onWait = (n: number) => waitLine(n ? waitWords(reader, n) : null);
    const queue = reader === 'key' && this.key ? this.keyQueue(id, this.key) : undefined;
    const api = reader === 'account' ? this.tokenApi(id, { onWait }) : new Api({ world: id, key: reader === 'key' ? this.key : null, onWait, queue });
    waitLine = (l) => l && say(l);
    let meta: OwWorldMeta;
    try {
      meta = await api.world();
    } catch (err) {
      this.release(api);
      throw err;
    }
    // The rung: signed in, from the account's list (an account token cannot ask /me); a pasted key
    // asks /me; the public reads as the public.
    let rung: ReaderRung = 'public';
    let me: OwMe | null = null;
    if (account) rung = rungOf(account);
    else if (reader === 'key') {
      try {
        me = this.keyMe ?? (await api.me());
        rung = me.role === 'owner' ? 'owner' : 'guest';
      } catch {
        rung = 'guest';
      }
    }
    const ws: WorldState = {
      id, reader, api, store: new WorldStore(), meta, rung, account, done: new Set(), pinCounts: null, countsNote: null, countRows: new Map(), readAt: null,
      graphs: new GraphCache(), elements: new Map(), onWait: () => {}, board: null, lists: new Map(), mapAttempt: null,
    };
    // A writer gets the board: a pasted key that writes as the owner, or as a co-builder whose own
    // PIN was checked. Its writes go through a client of their own on the page's queue.
    if (queue && this.key && isWriter(me) && (!needsOwnPin(me) || this.keyPin)) {
      const key = this.key;
      const client = new WriteClient({ key, pin: this.keyPin, queue, onWait: (n) => ws.onWait(n ? waitWords('key', n) : null) });
      ws.board = new Board(client, ws, {
        onMapMade: (row) => this.homeMaps.get(id)?.push(row),
        refused: this.refusedFor(key),
        pin: this.keyPin,
        person: needsOwnPin(me),
        onPin: (pin) => {
          if (this.key === key) this.keyPin = pin;
        },
      });
    }
    // A signed-in writer (the owner, or a co-builder) gets the board too: its writes go through a client
    // of their own on the world's queue, on a key the sign-in makes at the first act (one mint per world
    // at a time). The owner's world PIN is asked at the first write that needs it; a co-builder's own
    // account PIN before the first write.
    const minter = this.minter;
    if (reader === 'account' && account && minter && isSignedInWriter(account)) {
      const q = api.sharedQueue;
      const person = signedInPerson(account);
      const client = new WriteClient({ key: { key: () => minter.key(id, q), forget: (kid) => minter.forget(id, kid) }, pin: null, queue: q, onWait: (n) => ws.onWait(n ? waitWords('account', n) : null) });
      ws.board = new Board(client, ws, {
        onMapMade: (row) => this.homeMaps.get(id)?.push(row),
        // A co-builder's PIN is their account's, the same in every world; an owner's is the world's.
        refused: this.refusedFor(person ? 'signin:person' : `signin:${id}`),
        pin: null,
        person,
        signedIn: true,
        askFirst: person,
        off: person && this.pinRequired ? PIN_REQUIRED_LINE : null,
        onMadeAfterEnd: (words) => this.lateLine(words),
        worldName: meta.name,
        onOff: () => {
          // The account has no PIN of its own: every co-builder board of this sign-in stays off.
          if (person && this.minter === minter) this.pinRequired = true;
          // A region in hand stays on the page, to be saved once a PIN is set: the map is drawn again when it is gone.
          if (this.world === ws && !this.draftPage && !this.panel?.zones.inHand()) void this.route();
        },
      });
      this.boards.add(ws.board);
    }
    // The Maps list the home read on the token is handed over: a press from the home reads it once.
    const held = reader === 'account' ? this.homeMaps.get(id) : undefined;
    if (held) {
      ws.store.put('map', held);
      ws.done.add('maps');
    }
    waitLine = (l) => ws.onWait(l);
    return ws;
  }

  private notPublic(id: string): void {
    document.title = 'Not opened · OnlyWorlds mapper';
    const said = h('p', { class: 'said', role: 'status' });
    said.hidden = true;
    const signIn = this.signInButton(said);
    // Signed out, a world that is not public is most often one's own: a link to a private world leads here, and signing in opens it.
    if (signIn && !this.session) {
      document.title = 'Sign in · OnlyWorlds mapper';
      this.page.append(h('section', { class: 'intro' },
        h('h1', {}, 'Sign in to open this world'),
        h('p', { role: 'status' }, 'It is not open to everybody. If it is yours, or you joined it, it opens when you sign in.'),
        signIn, said,
        h('p', {}, 'Not yours? Then paste a key to open it, or look at the address again: no public world has this id.'),
        h('p', { class: 'mono' }, id),
        this.keyForm(id),
        h('p', {}, this.link('Back to the start', HOME))));
      return;
    }
    this.page.append(h('section', { class: 'intro' },
      h('h1', {}, 'This world could not be opened'),
      h('p', { class: 'error', role: 'alert' }, this.session
        ? 'No public world has this id, and it is not one of your worlds. It may be mistyped: paste a key to open it.'
        : 'No public world has this id. It may be mistyped, or private: paste a key to open it.'),
      h('p', { class: 'mono' }, id),
      signIn ? h('p', {}, 'If this world is yours or you joined it, sign in to open it as yourself.') : null,
      signIn, signIn ? said : null,
      this.keyForm(id),
      h('p', {}, this.link('Back to the start', HOME))));
  }

  private readerNote(ws: WorldState): HTMLElement | null {
    if (ws.reader === 'key') return h('p', { class: 'note reader-note' }, keyHeadWords(this.keyMe, !!this.keyPin, ws.rung));
    if (ws.reader === 'account' && ws.account) return h('p', { class: 'note reader-note' }, accountHeadWords(ws.account, roleWords(ws.account)));
    return null;
  }

  // ---- a map that is only on this computer

  /** A pasted key that may write in this world is held (null: in any). */
  private holdsKeyFor(world: string | null): boolean {
    return !!this.key && (world === null || this.keyWorld === world) && isWriter(this.keyMe) && (!needsOwnPin(this.keyMe) || !!this.keyPin);
  }

  private draftWorldOf(ws: WorldState): DraftWorld {
    // Not known to be public: its names are not kept.
    return { id: ws.id, name: ws.meta.name || null, private: !(ws.account?.public_read ?? ws.meta.public_read ?? false) };
  }

  private backHome = () => {
    if (this.writer.depth() > 0) history.back();
    else this.go(HOME);
  };

  /** The empty page: one frame for a picture. What comes of it is a map on this computer, and this entry of the history is its own. */
  private dropPage(ws: WorldState | null, a: Address, gen: number): void {
    document.title = `${NEW_FROM_PICTURE} · OnlyWorlds mapper`;
    const parent = a.parent && isId(a.parent) ? a.parent : null;
    const back = backButton(ws ? this.backName(ws) : ALL_WORLDS, () => {
      if (this.writer.depth() > 0) history.back();
      else this.go(ws ? { ...HOME, world: ws.id, map: parent } : HOME);
    });
    if (isPhone()) {
      this.page.append(h('section', { class: 'intro' }, h('p', {}, back), h('h1', {}, NEW_FROM_PICTURE), h('p', { class: 'note made-at-computer' }, LOOK_HERE_LINE)));
      return;
    }
    this.page.className = 'page full';
    const f = dropFrame(async (picture, file, more) => {
      // Told apart from the maps that are here: two of one name are two cards nobody can tell from each other.
      const here = await this.drafts.list();
      if (gen !== this.gen) return;
      const name = apart(file, here.ok ? here.value.map((s) => s.name) : []);
      const draft = newDraft({ name, picture, world: ws ? this.draftWorldOf(ws) : null, location: a.location && isId(a.location) ? a.location : null, parent });
      void this.drafts.create(draft, picture.blob).then((kept) => {
        if (gen !== this.gen) return;
        // The first map here: the browser is asked to keep it when it runs short of room, and the person told when it will not.
        const first = kept.ok && here.ok && !here.value.length;
        if (first) void navigator.storage?.persist?.().catch(() => false);
        this.writer.become({ ...HOME, draft: draft.id, measure: a.measure });
        this.shown = this.writer.state();
        this.teardown();
        this.drawDraft(new DraftBoard(draft, picture.blob, this.drafts, kept.ok, kept.ok ? null : kept.words), ws, gen, true, more ? FIRST_PICTURE_LINE : null, first);
      });
    });
    this.leave.signal.addEventListener('abort', () => f.close(), { once: true });
    this.page.append(h('div', { class: `drop-page${ws ? ' with-list' : ''}` }, h('h1', { class: 'sr-only' }, NEW_FROM_PICTURE), h('div', { class: 'drop-top' }, back), f.el));
  }

  /** A map read from this computer. One whose save still runs from before is waited for; one saved here a while ago is opened in its world. */
  private async openDraft(id: string, gen: number, save: boolean): Promise<void> {
    const s = this.statusPage('Opening the map');
    const home = () => h('p', {}, this.link('Back to the start', HOME));
    const run = this.runs.get(id);
    if (run) {
      s.line('This map is still being saved. It opens once that has ended.');
      await run.end;
      if (gen !== this.gen) return;
    }
    const world = this.savedMaps.get(id);
    if (world) {
      this.writer.become({ ...HOME, world, map: id });
      return this.route();
    }
    if (!isId(id)) return void (s.line(NOT_HERE_LINE, 'error'), s.box.append(home()));
    await this.written;
    const got = await this.drafts.read(id);
    if (gen !== this.gen) return;
    if (!got.ok) return s.fail('Could not read this map in this browser.', () => void this.route());
    if (!got.value) return void (s.line(NOT_HERE_LINE, 'error'), s.box.append(home()));
    const { draft, picture } = got.value;
    if (draft.save?.done) return this.savedCopy(draft, s.box);
    if (save) this.writer.become({ ...HOME, draft: id });
    this.shown = this.writer.state();
    clear(this.page);
    this.drawDraft(new DraftBoard(draft, picture, this.drafts, true), null, gen, false);
    if (save) this.draftPage?.save.show();
  }

  /** The map is whole in its world, and only its copy is left here. */
  private savedCopy(draft: DraftBoard['draft'], box: HTMLElement): void {
    const at = draft.world;
    const s = summaryOf(draft);
    const named = at && !at.name ? { ...s, world: { ...at, name: this.accountRow(at.id)?.name || null } } : s;
    clear(box);
    box.append(h('p', {}, ofWorldWords(named)!), h('p', {}, this.link(OPEN_THERE, { ...HOME, world: at!.id, map: draft.id })));
    const ask = h('p', {}, deleteHereAsk(named));
    box.append(ask, h('p', {}, button(DELETE_COPY, () => void this.drafts.delete(draft.id).then((got) => (got.ok ? this.go(HOME) : void (ask.textContent = got.words))), { class: 'danger' })));
  }

  /** What is said where a private world's elements cannot be read here. */
  private listFailed(err: unknown, type: string): string {
    const f = asFailure(err);
    return f.kind === 'not-found' && !this.session ? SIGN_IN_FOR_LIST : failureWords(f, `${typeName(type).toLowerCase()} elements`);
  }

  /** The draft drawn as any map with a picture is, by the same view and the same tools, on a board of its own. */
  private drawDraft(board: DraftBoard, from: WorldState | null, gen: number, arrives: boolean, said: string | null = null, first = false): void {
    const { signal } = this.leave;
    const { id, width: w, height: hgt } = board.draft;
    let ws = from;
    this.page.className = 'page full';
    refuseDrops(signal, () => note(HAS_PICTURE_LINE));
    const reading = draftReading(board.draft);
    const url = heldUrl(id);
    const came = fromAddress(this.writer.state());
    const placed = (el: string) => board.draft.pins.find((p) => p.element.id === el)?.element;
    const host = {
      world: null,
      waymarkReader: 'guest' as const,
      writer: this.writer,
      measure: this.writer.current().measure,
      infoOf: (el: string): ElementInfo => {
        const e = placed(el);
        if (e) return { id: el, type: e.type, name: e.name === null ? signInToName(typeName(e.type)) : e.name || null, hidden: false, knownOf: false, served: true };
        const z = board.draft.zones.find((k) => k.id === el);
        return { id: el, type: z ? 'zone' : null, name: z?.name || null, hidden: false, knownOf: false, served: !!z };
      },
      pinRow: (pin: string) => board.get(pin),
      pictureSized: () => undefined,
      back: this.backHome,
      backName: came?.map && ws ? str(ws.store.get(came.map), 'name') : came?.world ? (came.world === ws?.id ? ALL_MAPS : null) : ALL_WORLDS,
      goIn: () => undefined,
      mapName: () => board.draft.name,
      held: (u: string) => (u === url ? { blob: board.picture, w, h: hgt } : null),
      // At a date, what of it is there: the sketch elements have none.
      counts: (s: Scene) => onItWords({ ...board.draft, pins: board.draft.pins.filter((p) => s.byId.has(`pin:${p.id}`)), zones: board.draft.zones.filter((z) => s.byId.has(`zone:${z.id}@${id}`)) }),
      calendar: () => ws ? this.calendarOf(ws, signal) : undefined,
      rename: (name: string) => void board.rename(name),
    };
    const mv = new MapView(host, this.page, reading, null, { at: null, element: null, arrives });
    this.map = mv;
    const lists = from?.lists ?? new Map<string, Row[]>();
    const world = async (): Promise<WorldState> => {
      const got = await this.quietWorld(board.draft.world!.id);
      ws = got;
      for (const [type, rows] of got.lists) lists.set(type, rows);
      return got;
    };
    const where = h('span', { class: 'draft-where', role: 'status' });
    const press = button(SAVE_TO_WORLD, () => {
      // What is typed and not left is on the map before the panel says what it will write.
      leaveFields();
      save.show();
    }, { class: 'save-map' });
    // Beside the first map made here, where it says that it is only in this browser: until the next act.
    const forgets = h('span', { class: 'forgets', hidden: !first }, first ? forgetsWords(navigator.userAgent) : '');
    const again = button(OPEN_AGAIN, () => void this.reopen(), { class: 'retry open-again' });
    const panel = new BoardPanel({
      board,
      mapId: id,
      counts: from?.meta.counts?.types as Record<string, unknown> | undefined,
      held: lists,
      read: async (type) => {
        if (!board.draft.world) throw new ReadFailure('page', null, 'no world');
        const at = await world();
        const rows = at.lists.get(type) ?? (await at.api.all(type, undefined, undefined, undefined, signal));
        at.store.put(type, rows);
        at.lists.set(type, rows);
        lists.set(type, rows);
        return rows;
      },
      failed: (err, type) => this.listFailed(err, type),
      rowOf: (el) => ws?.store.get(el),
      pinsRead: () => true,
      store: board,
      zonesRead: () => true,
      readZone: (zone) => board.readZone(zone),
      tryAgain: () => undefined,
      letGo: () => undefined,
      draft: { state: h('span', { class: 'draft-here' }, h('span', { class: 'saves-line draft-state' }, where, ' ', press), ' ', forgets), alone: !board.draft.world, rename: (sketch, name) => void board.renameSketch(sketch, name), behind: () => (board.behind ? again : null) },
    });
    const save = new SavePanel({
      board,
      mayWrite: (wid) => this.holdsKeyFor(wid) || (!!this.session && (wid === null || !this.mine || isSignedInWriter(this.accountRow(wid)))),
      signedIn: () => this.session !== null,
      worlds: () => this.writableWorlds(signal),
      newWorld: (name, pin) => {
        const { token } = this.session!;
        if (this.maker?.token !== token) this.maker = { token, maker: new WorldMaker({ token, list: () => this.readMine() }) };
        return this.maker.maker.make(name, pin).then((got) => {
          if ('world' in got && this.mine && !this.mine.some((w) => w.id === got.world.id)) this.mine = accountOrder([...this.mine, got.world]);
          return got;
        });
      },
      wayIn: async (wid) => {
        if (this.world?.id !== wid && !(await this.worldFree())) throw new Error('Nothing was sent: changes in another world are still waiting there.');
        const at = await this.quietWorld(wid).catch((e) => {
          const f = asFailure(e);
          throw new (f.kind === 'not-found' || f.kind === 'refused' && (f.status === 401 || f.status === 403) ? WayRefused : Error)(failureWords(f, 'world'));
        });
        if (!at.board) throw new WayRefused('You may not save in this world. Only its owner and its co-builders can.');
        const b = at.board;
        return { client: b.client, checkPin: (typed) => b.checkPin(typed) };
      },
      signIn: (loses) => {
        const said = h('p', { class: 'said', role: 'status', hidden: true });
        const back = () => `/?draft=${id}&save=1`;
        const instead = loses ? this.signInButton(said, back, SIGN_IN_INSTEAD, { class: 'signin-instead', 'aria-describedby': 'sign-in-loses' }) : null;
        const b = instead ? h('p', {}, instead, ' ', h('span', { id: 'sign-in-loses' }, SIGN_IN_LOSES)) : this.signInButton(said, back);
        return h('div', { class: 'save-signin' }, b ?? (this.session ? null : h('p', { class: 'note' }, 'Sign-in works on ', h('a', { href: 'https://maps.onlyworlds.com' }, 'maps.onlyworlds.com'), '.')), said);
      },
      keyForm: (wid, done, saves, refused) => this.keyForm(wid, done, saves, refused),
      saved: (got) => this.draftSaved(board, got, gen),
      openAgain: () => void this.reopen(),
      worldsTried: () => (this.maker && this.maker.token === this.session?.token ? this.maker.maker.open : []),
      letGo: () => this.letWorldGo(board, gen),
      show: (row) => {
        if (row.type === 'pin' && board.draft.sketches.some((k) => k.id === row.id)) return mv.selectSketch(row.id);
        const zone = row.type === 'marker' ? board.draft.markers.find((k) => k.id === row.id)?.zone : row.type === 'zone' ? row.id : null;
        if (zone) mv.selectZone(zone);
        else if (row.type === 'pin') mv.select([`pin:${row.id}`], true);
      },
    });
    this.draftPage = { board, panel, save, left: false };
    const leaveFields = () => {
      mv.leaveFields();
      panel.typingName(true);
      panel.zones.leaveFields();
    };
    /** One line over the map, until the next act. */
    let noted: string | null = null;
    const note = (text: string | null) => {
      if (text === noted) return;
      noted = text;
      mv.setStatus({ progress: null, long: null, wait: null, failure: null, drawing: null, notes: text ? [text] : [], count: null });
    };
    const cache = new GraphCache();
    let drawn: DraftBoard['draft'] | null = null;
    const draw = () => {
      if (gen !== this.gen) return;
      const d = board.draft;
      document.title = `${d.name} · OnlyWorlds mapper`;
      const words = barWords(d, board.onlyInTab);
      if (where.textContent !== words) where.textContent = where.title = words;
      // Behind another tab too: its panel says so, and has the press that goes on.
      press.disabled = board.over || board.running !== null;
      if (d !== drawn) {
        if (drawn) {
          note(null);
          forgets.remove();
        }
        drawn = d;
        mv.setName(d.name);
        mv.setScene(build({ slice: draftSlice(d, (el) => ws?.store.get(el)), reading, ground: null, rung: 'owner', complete: true, pictureSize: null, versionOf: (el) => ws?.store.version(el) ?? 0, keeper: 'owner' }, cache));
      }
      panel.render();
    };
    panel.attach(mv);
    const off = board.on(draw);
    this.leaveBoard = () => {
      leaveFields();
      off();
      panel.destroy();
      save.destroy();
      this.draftPage = null;
      this.written = board.settled();
      // A save under way goes on without its page; the map opens again once it has ended.
      if (board.running) {
        this.runs.set(id, { minted: this.world?.board?.client.minted ?? true, end: board.ended().then(() => {
          this.runs.delete(id);
          if (!board.over) return;
          const at = board.draft.world!.id;
          this.savedMaps.set(id, at);
          // Lists of that world's maps read before it was there are read again.
          this.homeMaps.delete(at);
          if (this.world?.id === at) this.world.done.delete('maps');
        }) });
      }
    };
    draw();
    note(said);
    if (board.draft.world && !from) void this.learnDraft(board, world, signal).then(() => gen === this.gen && (drawn = null, draw(), save.refresh()));
  }

  /** The map read again as the browser has it now: asked first when something made here is not in the other tab. */
  private async reopen(): Promise<void> {
    const p = this.draftPage;
    if (!p) return this.route();
    const { board, panel } = p;
    const typed = !!this.map?.typing() || panel.typingName() || panel.zones.typing();
    const ask = reopenAsk({ drawing: board.drawing ? unsavedDrawingWords(board.drawing) : null, lost: board.lost, typed });
    if (ask && !(await (this.asking ?? this.leaveDialog(ask, OPEN_AGAIN, () => this.letDraftGo())))) return;
    return this.route();
  }

  /** The map let go of its world: the same drawing under ids of its own goes on here, and the tied one is gone from this browser. */
  private async letWorldGo(board: DraftBoard, gen: number): Promise<void> {
    await board.settled();
    if (gen !== this.gen) return;
    const next = freed(board.draft);
    const kept = await this.drafts.create(next, board.picture);
    if (gen !== this.gen) return;
    // Not kept: the map goes on in this tab, and the browser still has the tied one.
    if (kept.ok) await this.drafts.delete(board.draft.id);
    if (gen !== this.gen) return;
    this.writer.become({ ...HOME, draft: next.id });
    this.shown = this.writer.state();
    this.teardown();
    this.drawDraft(new DraftBoard(next, board.picture, this.drafts, kept.ok, kept.ok ? null : kept.words), null, gen, false);
  }

  /** The worlds are asked for with a token of the sign-in: another sign-in has a maker of its own. */
  private maker: { token: string; maker: WorldMaker } | null = null;
  /** An element with no Pin, on its way from its own page to the map somebody pressed to place it on. */
  private bringing: { world: string; map: string; row: Row; type: string; byKeys: boolean } | null = null;

  /** What this computer does not keep of a private world is read again where it can be: its name, and the names of what is placed. */
  private async learnDraft(board: DraftBoard, world: () => Promise<WorldState>, signal: AbortSignal): Promise<void> {
    try {
      const ws = await world();
      // Left meanwhile: the map may be open again, and this copy of it writes nothing more.
      if (signal.aborted) return;
      board.learnWorld(this.draftWorldOf(ws));
      const names = new Map<string, string>();
      for (const [type, ids] of unnamed(board.draft)) {
        const rows = await ws.api.byIds(type, ids, undefined, signal);
        ws.store.put(type, rows);
        for (const r of rows) names.set(r.id, str(r, 'name') ?? '');
      }
      board.named(names);
    } catch {
      /* not readable here now: the map is drawn all the same, and each such name says how it can be read */
    }
  }

  /** The account's worlds, read again. */
  private readMine(): Promise<OwAccountWorld[]> {
    this.mine = null;
    return this.ensureMine(new AbortController().signal);
  }

  /** The worlds a map can be saved in: those the sign-in owns or builds, and the one a pasted key opened. */
  private async writableWorlds(signal: AbortSignal): Promise<DraftWorld[]> {
    const mine = this.session ? (await this.ensureMine(signal)).filter((w) => isSignedInWriter(w)) : [];
    const out = mine.map((w) => ({ id: w.id, name: w.name || null, private: !w.public_read }));
    const key = this.holdsKeyFor(null) ? this.keyWorld! : null;
    if (key && !out.some((w) => w.id === key)) out.push(this.draftWorldOf(await this.quietWorld(key)));
    return out;
  }

  /** The map is in its world, whole: the same view, on the same entry of the history, is that world's map from here on. */
  private async draftSaved(board: DraftBoard, got: Saved, gen: number): Promise<void> {
    const { id, name, world, pins, sketches } = board.draft;
    this.savedMaps.set(id, world!.id);
    const here = () => gen === this.gen && this.draftPage?.board === board;
    /** A question stands open (whether to leave), or Stay is still on its way back: the page turns once that is over, unless it is left. */
    const mayTurn = async (): Promise<boolean> => {
      while (here() && (this.asking || this.restoring)) await (this.asking ?? new Promise((r) => setTimeout(r, 20)));
      return here() && !this.draftPage?.left;
    };
    if (!here()) return;
    let ws: WorldState;
    try {
      ws = await this.quietWorld(world!.id);
    } catch {
      // It is saved, and its world cannot be read now: its own page says why.
      if (!(await mayTurn())) return;
      this.writer.become({ ...HOME, world: world!.id, map: id });
      return this.route();
    }
    for (const [type, rows] of got.rows) {
      ws.store.put(type, rows);
      const list = ws.lists.get(type);
      if (list && type !== 'map') for (const r of rows) if (!list.some((x) => x.id === r.id)) list.push(r);
    }
    if (got.rows.size) {
      ws.done.add(`pins@${id}`);
      ws.done.add(`markers@${id}`);
    }
    ws.pinCounts?.set(id, got.rows.get('pin')?.filter((p) => p.map === id).length ?? pins.length + sketches.length);
    ws.elements.clear();
    const row = got.rows.get('map')?.find((m) => m.id === id);
    const held = this.homeMaps.get(ws.id);
    if (row && held && !held.some((m) => m.id === id)) held.push(row);
    // What else the map's page reads, read before the page changes, so that nothing on it blinks. What fails is read there again.
    const quiet = async (go: () => Promise<unknown>) => void (await go().catch(() => undefined));
    await quiet(async () => (ws.meta = await ws.api.world()));
    await quiet(() => this.ensureMaps(ws, () => undefined, new AbortController().signal));
    await quiet(async () => {
      for (const [type, ids] of bodiesToRead(ws.store, id)) for (const part of chunks(ids)) ws.store.put(type, await ws.api.byIds(type, part));
    });
    if (!(await mayTurn())) return;
    const said = [got.words, got.notKept, got.theirs.length ? leftAsTheyAre(got.theirs.length, ws.meta.name) : null].filter((x): x is string => !!x);
    const view = this.map!;
    this.leaveBoard?.();
    this.leaveBoard = null;
    this.writer.become({ ...HOME, world: ws.id, map: id });
    this.shown = this.writer.state();
    document.title = `${name} · ${ws.meta.name} · OnlyWorlds mapper`;
    void this.mapPage(ws, { ...HOME, world: ws.id, map: id }, gen, null, null, { view, said });
    view.savedJustNow(savedInWords(ws.meta.name), sketches.map((s) => s.id));
    view.focusMap();
  }

  /** The Maps (one read), then each Map's Pin count when every Pin of the world fits one read. */
  private async ensureMaps(ws: WorldState, say: (l: string | null, fail?: ReadFailure) => void, signal: AbortSignal): Promise<boolean> {
    if (!ws.done.has('maps')) {
      say('Reading the maps.');
      try {
        const maps = await ws.api.all('map', undefined, undefined, undefined, signal);
        ws.store.put('map', maps);
        ws.done.add('maps');
        // "Read at" names this tab's oldest read of the world, the Maps included.
        ws.readAt ??= Date.now();
      } catch (err) {
        say(null, asFailure(err));
        return false;
      }
    }
    return true;
  }

  private async ensureCounts(ws: WorldState, signal: AbortSignal): Promise<void> {
    if (ws.pinCounts || ws.countsNote) return;
    const total = ws.meta.counts?.types?.pin;
    if (typeof total !== 'number') {
      ws.countsNote = 'Pin counts are left out: OnlyWorlds did not say how many pins this world has.';
      return;
    }
    if (total > ONE_READ && ws.reader !== 'folder') {
      ws.countsNote = 'Pin counts are left out for a world this large.';
      return;
    }
    if (total > 0 && !ws.done.has('pins')) {
      const pins = await ws.api.all('pin', undefined, undefined, undefined, signal);
      ws.store.put('pin', pins);
      ws.done.add('pins');
      ws.readAt ??= Date.now();
    }
    const counts = new Map<string, number>();
    for (const p of ws.store.ofType('pin')) {
      const m = linkId(p.map);
      if (m) counts.set(m, (counts.get(m) ?? 0) + 1);
    }
    ws.pinCounts = counts;
  }

  private worldHeading(ws: WorldState): HTMLElement {
    const name = h('h1', { class: 'world-name' }, ws.meta.name || 'A world with no name');
    // Open with stands beside the heading, never inside it: the heading holds only the world's name.
    const mark = h('div', { class: 'world-mark' });
    const head = h('div', { class: 'world-title' }, name, mark);
    // What a folder holds is opened from the app that has the folder.
    if (ws.folder) return h('div', { class: 'world-title' }, name);
    try {
      mountWaymark(mark, { world: { id: ws.id, name: ws.meta.name || 'World' }, reader: waymarkReader(ws), tool: 'mapper', phone: isPhone() });
      // The globe alone says nothing to a person who does not know it: its name, "Open with", stands
      // beside it as text (the press's accessible name already, so it is not read twice).
      mark.querySelector('.ow-waymark__mark')?.append(h('span', { class: 'waymark-word', 'aria-hidden': 'true' }, 'Open with'));
    } catch {
      mark.remove();
    }
    return head;
  }

  /**
   * Where a back press goes, by name: the history's entry before this one (the home, a world's page,
   * a map, an element, the layout drawn here), read from the address that press left; with no entry
   * of the page's before it, the world's page, where Back then goes. Null where it cannot be named
   * (another world, a row not held): the press then says only "Back".
   */
  private backName(ws: WorldState): string | null {
    if (this.writer.depth() === 0) return ALL_MAPS;
    const f = fromAddress(this.writer.state());
    if (!f) return null;
    if (!f.world) return this.host ? null : ALL_WORLDS;
    if (f.world !== ws.id) return null;
    if (f.layout) return LAYOUT_BACK;
    if (f.element) return str(ws.store.get(f.element), 'name');
    if (f.map) return str(ws.store.get(f.map), 'name');
    return ALL_MAPS;
  }

  /**
   * A map's row. With `thumb` (a world's Maps), a picture map's row starts with its small copy, the
   * home's path and rules: decoration, read lazily, and on any failure the quiet box stays, nothing
   * said; a plan keeps the box empty, so the rows stay level.
   */
  private mapRow(ws: WorldState, r: MapReading, pressTo: Address, current = false, thumb = false, leaving?: (row: HTMLElement) => EntryState['back'], kindSaid = false, depth = 0): HTMLElement {
    const count = ws.pinCounts ? ws.pinCounts.get(r.id) ?? 0 : null;
    const b: HTMLElement = button('', () => {
      this.go(pressTo, pressTo.map, leaving?.(b));
    }, { class: `row map-row${thumb ? ' with-thumb' : ''}`, 'aria-current': current ? 'true' : undefined, 'data-map': r.id });
    // The kind, unless the part says it once for all its rows; the pin count, when it is read. A row with neither is its name alone.
    const meta = [kindSaid ? null : r.words, count !== null ? plural(count, 'pin') : null].filter(Boolean).join(' · ');
    const text = [h('span', { class: 'row-name' }, r.name)];
    if (meta) text.push(h('span', { class: 'row-meta' }, meta));
    if (!thumb) b.append(...text);
    else {
      const box = h('span', { class: 'row-thumb', 'aria-hidden': 'true' });
      // An app's page asks for the picture of the map it draws, and for none in a list.
      const letter = r.kind === 'plan' || !!ws.folder;
      const small = r.kind === 'picture' && !letter ? smallPicture(r.picture) : null;
      // A plan has no picture: the home's ring with its letter, never an empty tile.
      if (letter) box.append(h('span', { class: 'wring' }, initial(r.name)));
      if (small) {
        const img = h('img', { alt: '', loading: 'lazy', decoding: 'async', width: '480', height: '270', draggable: 'false' });
        img.addEventListener('error', () => img.remove(), { once: true });
        img.src = small;
        box.append(img);
      }
      b.append(box, h('span', { class: 'row-text' }, ...text));
    }
    // A map inside another stands one step in per level (the world's own order, `mapTree`); set through
    // the CSSOM, as the page's policy refuses a style attribute.
    const li = h('li', depth ? { class: 'nested', 'data-depth': String(depth) } : {}, b);
    if (depth) li.style.setProperty('--depth', String(depth));
    return li;
  }

  /** `stood`: the page is drawn again where the person stands on it, on a newer reading of its world. */
  private async mapsPage(ws: WorldState, gen: number, stood: Place | null = null): Promise<void> {
    const signal = this.leave.signal;
    document.title = `${ws.meta.name} · OnlyWorlds mapper`;
    const status = h('div', { class: 'status-page', 'aria-live': 'polite' });
    // Two parts, said apart: maps someone drew or pictured, and layouts worked out from the links.
    const list = h('ul', { class: 'rows maps' });
    const layoutList = h('ul', { class: 'rows layouts' });
    const mapsCount = h('span', { class: 'part-count' });
    const layoutsCount = h('span', { class: 'part-count' });
    const countLine = h('p', { class: 'note' });
    countLine.hidden = true;
    // Each part's own line (`partLine`): what its rows are; when it names their one kind, the rows drop it.
    const mapsWords = h('p', { class: 'hint part-words' }, partLine('maps', []).line);
    const layoutsWords = h('p', { class: 'hint part-words' }, partLine('layouts', []).line);
    // A long part folds after its first rows (Sikelia: 215 maps), so the page stays short; its "All N"
    // press opens the rest in place and stays open through the redraws that follow.
    const open = new Set<HTMLElement>();
    // Back from a map pressed here: the parts open as they were, the pressed row where it stood. The
    // place depends on where the person came from: it rides on the entry a press here opened, and is
    // put back only when the history leaves that entry for this page (Back, or Back again after
    // Forward). Come by the way home or a link, the page stands as it first does. A reload of the map
    // keeps the place, since it rides on that entry: Back after it still finds it.
    const place = stood ?? backPlace(this.left, ws.id);
    this.left = null;
    if (place?.open.includes('maps')) open.add(list);
    if (place?.open.includes('layouts')) open.add(layoutList);
    const keep = (row: HTMLElement | null): EntryState['back'] => ({ world: ws.id, place: {
      open: [...open].map((ul) => (ul === list ? 'maps' : 'layouts')),
      row: row?.dataset.map ?? null,
      y: window.scrollY,
      top: row ? row.getBoundingClientRect().top : null,
      draw: !row,
    } });
    // The way home, in the house's back control: an arrow and the name of where it goes.
    // A folder's world has no home to go back to.
    const crumb = ws.folder ? null : h('p', { class: 'crumb' }, this.linkTo({ ...HOME, sort: this.homeSort === 'maps' ? 'maps' : null }, 'back-to', ...backWords(ALL_WORLDS)));
    const gone = this.hostSaid;
    const unread = ws.folder ? unreadWords(ws.folder.files.unread, ws.folder.unlisted) : null;
    const section = h('section', { class: 'intro world-page column' },
      this.session ? h('div', { class: 'world-head' }, crumb, this.accountBox()) : crumb,
      this.worldHeading(ws),
      this.readerNote(ws),
      this.keyNote && ws.reader === 'key' ? h('p', { class: 'note' }, this.keyNote) : null,
      this.droppedNote(ws),
      gone ? h('p', { class: 'said', role: 'status' }, gone) : null,
      unread ? h('p', { class: 'note' }, unread) : null,
      status, countLine,
      // The Layouts first, so they are never under a long Maps part: the saved layouts under the count,
      // then, a line of its own, the press that draws one now.
      h('section', { class: 'layouts-part', 'aria-labelledby': 'layouts-h' },
        h('h2', { id: 'layouts-h' }, 'Layouts', layoutsCount), layoutsWords, layoutList, this.layoutOffer(ws, () => keep(null))),
      h('section', { class: 'maps-part', 'aria-labelledby': 'maps-h' },
        h('h2', { id: 'maps-h' }, 'Maps', mapsCount), ws.board && !ws.board.off ? this.newMap(ws, gen) : null, mapsWords, list));
    this.page.append(section);
    if (ws.folder) this.again = async (next) => () => {
      const at = keep(null)!.place;
      const now = this.newer();
      clear(this.page);
      this.hostSaid = gone;
      return this.mapsPage(next, now, { ...at, draw: false });
    };
    ws.onWait = (l) => {
      clear(status);
      if (l) status.append(h('p', { class: 'wait' }, l));
    };
    /** Where the place was put back, until the person scrolls: a later redraw keeps the row there. */
    let placed: number | null = null;
    const putBack = () => {
      if (!place || (placed !== null && window.scrollY !== placed)) return;
      const row = place.row ? [...section.querySelectorAll<HTMLElement>('button.map-row')].find((b) => b.dataset.map === place.row) : null;
      if (row && place.top !== null && place.top !== undefined) window.scrollTo(0, window.scrollY + row.getBoundingClientRect().top - place.top);
      else window.scrollTo(0, place.y);
      const first = placed === null;
      placed = window.scrollY;
      // The focus goes back to the press that left (the row, or Draw one now), and only once the
      // scroll has settled with that press in the window: never to a press the person cannot see.
      if (!first || (!row && !place.draw)) return;
      requestAnimationFrame(() => {
        if (gen !== this.gen) return;
        // Found again: a redraw (the pin counts landing) may have drawn the rows anew meanwhile.
        const press = place.row ? [...section.querySelectorAll<HTMLElement>('button.map-row')].find((b) => b.dataset.map === place.row) : section.querySelector<HTMLElement>('button.links3d-press');
        if (!press) return;
        const r = press.getBoundingClientRect();
        if (r.bottom > 0 && r.top < window.innerHeight) press.focus({ preventScroll: true });
      });
    };
    const draw = (focusAfter?: HTMLElement) => {
      // The keyboard's place, kept through the redraw: a row by its map, or a part's All press by its part.
      const active = document.activeElement;
      const onRow = active instanceof HTMLElement && (list.contains(active) || layoutList.contains(active)) ? active : null;
      const keepMap = onRow?.dataset.map ?? null;
      const keepMore = onRow?.classList.contains('more') ? onRow.closest('ul') : null;
      clear(list);
      clear(layoutList);
      // The rows the home's count takes (a row whose id is not an id is counted on neither).
      const maps = ws.store.ofType('map').filter((m) => isId(m.id) || !!ws.folder);
      const readings = maps.map((m) => readMap(m, maps));
      readings.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
      const isLayout = (r: MapReading) => r.kind === 'layout' || r.kind === 'layout3d';
      // The Maps in the world's own order (`mapTree`: parent_map, then hierarchy, then name); the
      // layouts by name. Layouts come first on the page, above the Maps.
      const parts: [HTMLElement, HTMLElement, Ordered<MapReading>[], string, HTMLElement, 'maps' | 'layouts'][] = [
        // What this reader is served, never the world's whole: the empty lines say so.
        [layoutList, layoutsCount, readings.filter(isLayout).map((map) => ({ map, depth: 0 })), ws.folder ? noneWords('layouts', partly(ws)) : 'No layouts you can see.', layoutsWords, 'layouts'],
        [list, mapsCount, mapTree(readings.filter((r) => !isLayout(r))), ws.folder ? noneWords('maps', partly(ws)) : 'No maps you can see in this world.', mapsWords, 'maps'],
      ];
      for (const [ul, count, rs, none, words, part] of parts) {
        const said = partLine(part, rs.map((o) => o.map));
        words.textContent = said.line;
        const shown = rs.length > PART_FOLD + 2 && !open.has(ul) ? rs.slice(0, PART_FOLD) : rs;
        for (const { map: r, depth } of shown) ul.append(this.mapRow(ws, r, { world: ws.id, map: r.id, element: null, type: null, at: null, measure: false }, false, ul === list, keep, said.kindSaid, depth));
        if (shown.length < rs.length) {
          const what = ul === list ? 'maps' : 'layouts';
          ul.append(h('li', { class: 'part-more' }, button(`All ${rs.length.toLocaleString('en-US')} ${what}`, () => { open.add(ul); draw(ul); }, { class: 'more' })));
        }
        if (focusAfter === ul) (ul.children[PART_FOLD]?.querySelector('a, button') as HTMLElement | null)?.focus();
        // A writer sees every map: an empty part says so, and what to do.
        const writer = !!ws.board && !ws.board.off;
        // Draw one now is offered under an empty Layouts unless the world is past the ceiling.
        const plan = countPlan(ws.meta.counts?.types as Record<string, unknown> | undefined);
        const canDraw = !(plan.total !== null && plan.total > COUNT_CEILING);
        const writerLine = part === 'maps' ? NO_MAPS_WRITER_LINE : noLayoutsWriterWords(canDraw);
        if (!rs.length && ws.done.has('maps')) ul.append(h('li', { class: 'note empty' }, writer ? writerLine : none));
        count.textContent = ws.done.has('maps') && rs.length ? ` ${rs.length.toLocaleString('en-US')}` : '';
      }
      if (focusAfter) return;
      const back = keepMap ? [...list.querySelectorAll<HTMLElement>('button.map-row'), ...layoutList.querySelectorAll<HTMLElement>('button.map-row')].find((b) => b.dataset.map === keepMap) : keepMore?.querySelector<HTMLElement>('button.more');
      back?.focus({ preventScroll: true });
    };
    const run = async () => {
      clear(status);
      const ok = await this.ensureMaps(ws, (l, fail) => {
        clear(status);
        if (fail) status.append(h('p', { class: 'failure', role: 'alert' }, failureWords(fail, 'maps') + ' ', button('Try again', () => void run(), { class: 'retry' })));
        else if (l) status.append(h('p', { class: 'progress' }, l));
      }, signal);
      if (!ok || gen !== this.gen) return;
      if (ws.reader === 'public') this.publicCounts.set(ws.id, worldCount(ws.store.ofType('map')));
      clear(status);
      draw();
      putBack();
      try {
        if (!ws.pinCounts && !ws.countsNote) {
          countLine.hidden = false;
          countLine.textContent = 'Counting each map’s pins.';
        }
        await this.ensureCounts(ws, signal);
      } catch (err) {
        if (gen !== this.gen) return;
        countLine.hidden = false;
        clear(countLine);
        countLine.append(failureWords(asFailure(err), 'pins') + ' Pin counts are left out. ', button('Try again', () => void run(), { class: 'retry' }));
        putBack();
        return;
      }
      if (gen !== this.gen) return;
      countLine.hidden = !ws.countsNote;
      countLine.textContent = ws.countsNote ?? '';
      draw();
      putBack();
    };
    await run();
  }

  /**
   * New map, for a writer, at the head of the Maps part: it opens in place (a name, Make the map,
   * Cancel). The Map is made 2000 by 2000 with a minted id and key; its answer opens its page.
   * - A world with a PIN: the create's 401 wrote nothing, so the PIN is asked here, in the form;
   *   once `/me` takes it, the same id, key and bytes are sent again. Cancel drops the attempt.
   * - Behind a Pin act held for the PIN: the form says so and asks it in place; answering sends the
   *   held act, then the Map.
   * - Its answer and the read after it both lost: the attempt is kept on the world's state, so the
   *   form, built again by any route, says "The map was not confirmed." with Try again (the same id,
   *   key and bytes, never a second Map). Its Cancel drops the attempt and reads the world's Maps
   *   again, so a Map that did land shows there.
   */
  private newMap(ws: WorldState, gen: number): HTMLElement {
    const board = ws.board!;
    const box = h('div', { class: 'new-map' });
    let off: (() => void) | null = null;
    this.leave.signal.addEventListener('abort', () => off?.(), { once: true });
    const closed = () => {
      off?.();
      off = null;
      clear(box);
      box.append(button(NEW_MAP, () => opened(), { class: 'new-map-open' }));
    };
    const opened = () => {
      clear(box);
      const kept = ws.mapAttempt;
      const input = h('input', { id: 'new-map-name', type: 'text', autocomplete: 'off', maxlength: '200' });
      const msg = h('p', { class: 'error new-map-line', role: 'alert' });
      msg.hidden = true;
      const make = h('button', { type: 'submit', class: 'make-map' }, MAKE_MAP);
      const cancel = button('Cancel', () => {
        if (ws.mapAttempt) {
          // A Map that may have landed: the attempt goes, and the world's Maps are read again.
          ws.mapAttempt = null;
          ws.done.delete('maps');
          if (gen === this.gen) void this.route();
          return;
        }
        closed();
        (box.querySelector('.new-map-open') as HTMLElement | null)?.focus();
      }, { class: 'quiet cancel-map' });
      // The PIN, asked in the form: its own create's (`own`), or a held Pin act's ahead of it.
      const askLabel = h('label', { for: 'new-map-pin' });
      const askInput = h('input', { id: 'new-map-pin', type: 'password', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'data-lpignore': 'true', 'data-1p-ignore': 'true' });
      const askError = h('p', { class: 'error', role: 'alert' });
      askError.hidden = true;
      const askSave = button('Save with this PIN', () => void savePin(), { class: 'pin-save' });
      const askCancel = button('Cancel', () => cancelPin(), { class: 'quiet pin-cancel' });
      askInput.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        void savePin();
      });
      const ask = h('div', { class: 'pin-ask' }, askLabel, h('div', { class: 'field' }, askInput, askSave, askCancel), askError);
      ask.hidden = true;
      const what = h('p', { class: 'hint new-map-what', id: 'new-map-what' }, newMapWords(BOARD_SIZE));
      input.setAttribute('aria-describedby', 'new-map-what');
      const form = h('form', { class: 'new-map-form' }, h('label', { for: 'new-map-name' }, 'Name'), h('div', { class: 'field' }, input, make, cancel), what, msg, ask);
      let busy = false;
      /** Whose PIN is asked: this form's own create (nothing written yet), or the board's held act. */
      let asking: { own: true; attempt: CreateAttempt; name: string } | { own: false } | null = null;
      const say = (text: string | null, cls = 'error') => {
        msg.className = `${cls} new-map-line`;
        if (cls === 'error') msg.setAttribute('role', 'alert');
        else msg.removeAttribute('role');
        msg.textContent = text ?? '';
        msg.hidden = !text;
      };
      const showAsk = (text: string | null, error: string | null = null, checking = false) => {
        ask.hidden = text === null;
        // While the PIN is asked, its own press and Cancel are the form's: one boxed press, one way out.
        make.hidden = text !== null;
        cancel.hidden = text !== null;
        if (text === null) return;
        if (askLabel.textContent !== text) askLabel.textContent = text;
        askError.textContent = error ?? '';
        askError.hidden = !error;
        askSave.disabled = checking;
        if (!ask.contains(document.activeElement)) askInput.focus({ preventScroll: true });
      };
      const lock = (on: boolean) => {
        input.readOnly = on || !!ws.mapAttempt;
        make.disabled = on;
        cancel.disabled = on;
      };
      const answered = (got: MapResult, name: string) => {
        busy = false;
        if ('row' in got) {
          ws.mapAttempt = null;
          // The page goes to the new Map, unless the person has gone elsewhere meanwhile.
          if (gen === this.gen) this.go({ world: ws.id, map: got.row.id, element: null, type: null, at: null, measure: false });
          return;
        }
        if ('pin' in got) {
          asking = { own: true, attempt: got.attempt, name };
          lock(true);
          cancel.disabled = false;
          say(null);
          showAsk(got.pin.text, got.pin.error);
          return;
        }
        // Lost twice (or a page error): kept, so a check never makes a second Map.
        if (got.attempt) ws.mapAttempt = { name, attempt: got.attempt };
        lockedLost();
        say(got.words);
      };
      /** The kept attempt: its name as sent, Try again in place of Make the map. */
      const lockedLost = () => {
        const k = ws.mapAttempt;
        lock(false);
        make.textContent = k ? 'Try again' : MAKE_MAP;
        if (k) input.value = k.name;
      };
      const savePin = async () => {
        const a = asking;
        if (!a) return;
        const typed = askInput.value;
        askInput.value = '';
        if (!a.own) return void board.submitPin(typed);
        askSave.disabled = true;
        const wrong = await board.checkPin(typed);
        askSave.disabled = false;
        if (wrong) return showAsk(askLabel.textContent, wrong);
        asking = null;
        showAsk(null);
        say('Making the map.', 'progress');
        busy = true;
        lock(true);
        answered(await board.makeMap(a.name, BOARD_SIZE, a.attempt, 'send'), a.name);
      };
      const cancelPin = () => {
        const a = asking;
        asking = null;
        showAsk(null);
        // The ask's Cancel had the focus and is gone: it goes to the form's own press.
        if (!make.disabled) make.focus();
        if (a && !a.own) return board.cancelPin();
        // Nothing was written: the attempt goes with nothing to undo.
        busy = false;
        lock(false);
        say(null);
        make.focus();
      };
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        if (busy) return;
        const k = ws.mapAttempt;
        const name = k ? k.name : input.value.trim();
        if (!name) {
          say(NAME_MAP_LINE);
          input.focus();
          return;
        }
        busy = true;
        lock(true);
        const making = k ? 'Checking whether the map was made.' : 'Making the map.';
        say(making, 'progress');
        const pending = board.makeMap(name, BOARD_SIZE, k?.attempt);
        // While the Map waits its turn, the form listens: an act ahead of it that waits for the PIN,
        // now or later, is asked here, in place; answered, the Map goes on.
        let waiting = true;
        const sync = () => {
          if (!waiting || asking?.own) return;
          const f = formAsk(null, board.ask);
          if (f) {
            asking = { own: false };
            say(MAP_BEHIND_PIN_LINE, 'progress');
            showAsk(f.ask.text, f.ask.error, f.ask.checking);
          } else if (asking) {
            asking = null;
            showAsk(null);
            say(making, 'progress');
          }
        };
        off?.();
        off = board.on(sync);
        sync();
        void pending.then((got) => {
          waiting = false;
          off?.();
          off = null;
          if (!asking?.own) {
            asking = null;
            showAsk(null);
          }
          answered(got, name);
        });
      });
      // Two ways to start one: a picture of the person's own, or the plan, which is this form.
      if (!isPhone()) box.append(h('p', { class: 'new-map-picture-row' }, button(FROM_PICTURE, () => this.go({ ...HOME, world: ws.id, fresh: 'picture' }), { class: 'new-map-picture' }), ' ', h('span', { class: 'hint' }, FROM_PICTURE_HINT)));
      box.append(form);
      if (isPhone()) box.append(h('p', { class: 'note made-at-computer' }, MADE_AT_A_COMPUTER));
      if (kept) {
        lockedLost();
        say(MAP_LOST_LINE);
      }
      input.focus();
    };
    // A New map kept from a lost answer opens as it was left.
    if (ws.mapAttempt) opened();
    else closed();
    return box;
  }

  // ---- the world laid out by its links in 3D, here and unsaved

  /** What the last press drew, for the walks: never the rows. Points are the answer's, rounded, in its own frame. */
  links3d: { from: 'nothing' | 'kept' | 'lost' | 'old'; fresh: number; nodes: number; plate: number; layoutMs: number; buildMs: number; ids: string[]; xyz: number[]; unplaced: string[] } | null = null;
  /** The floor as drawn, for the walks: how many beside a group, how many gathered by kind, every drawn point by id. */
  floor3d: { moved: number; gathered: number; gatheredKinds: string[]; ids: string[]; xyz: number[] } | null = null;
  /**
   * The holds whose picture an earlier version of the method made, dropped at the read and not yet
   * said: whichever way that press ends (drawn, stopped, failed, left), the next line said says it once.
   */
  private oldDropped = new Set<string>();

  /** The press on a world's page: offered only when the world fits the ceiling, else a line says why. */
  private layoutOffer(ws: WorldState, leaving: () => EntryState['back']): HTMLElement {
    const plan = countPlan(ws.meta.counts?.types as Record<string, unknown> | undefined);
    const over = plan.total !== null && plan.total > COUNT_CEILING;
    if (ws.folder && plan.total === 0) return h('div', { class: 'links3d-offer' }, h('p', { class: 'note' }, noneWords('elements', partly(ws))));
    // After the world's saved layouts: the press, then what it does in one line (or why it is not
    // offered); a world large enough to keep a person waiting says so before the press.
    const long = !over ? longWords3d(plan.total) : null;
    return h('div', { class: 'links3d-offer' },
      over ? null : button(OFFER_BUTTON, () => {
        this.go({ ...HOME, world: ws.id, layout: 'by-links-3d' }, null, leaving());
      }, { class: 'links3d-press' }),
      h('p', { class: over ? 'note ceiling3d' : 'hint' }, over ? ceilingWords3d() : OFFER_WORDS),
      long ? h('p', { class: 'note long3d' }, long) : null);
  }

  /** Who reads, for the hold's key: never the key itself. */
  private async whoReads(ws: WorldState): Promise<Who> {
    if (ws.folder) return { reader: 'folder', world: ws.folder.world };
    if (ws.reader === 'account' && this.session) return { reader: 'account', login: this.session.username };
    if (ws.reader === 'key' && this.key) return { reader: 'key', hash12: await keyHash12(this.key) };
    return { reader: 'public' };
  }

  /**
   * The world laid out by its links in 3D: a page of its own. The rows are this tab's reading of the
   * world (the unplaced count's, shared, read once); the layout runs in a worker; the answer becomes
   * a made-up Map and Pins that never enter the world store, drawn by the mapper's own builder.
   */
  private async layoutPage(ws: WorldState, gen: number): Promise<void> {
    document.title = `${HEAD} · ${ws.meta.name} · OnlyWorlds mapper`;
    let leave = this.leave.signal;
    let ctl: AbortController | null = null;

    /** The page's head and its box of lines, drawn again for each press. */
    const head = (): HTMLElement => {
      this.map?.destroy();
      this.map = null;
      clear(this.page);
      this.page.className = 'page';
      const box = h('div', { class: 'status-page', 'aria-live': 'polite' });
      // The world page's column, so the press keeps its left edge; its way back is the map views' Back.
      this.page.append(h('section', { class: 'intro world-page column links3d' },
        h('p', { class: 'way-back' }, backButton(this.backName(ws), back)),
        h('h1', {}, HEAD),
        this.readerNote(ws),
        h('p', { class: 'note' }, UNSAVED_LINE),
        box));
      return box;
    };
    const back = () => {
      if (this.writer.depth() > 0) history.back();
      else this.go({ ...HOME, world: ws.id });
    };
    const notesOf = (of: WorldState, pins: Row[] | null): string[] => [...(of.folder && !partly(of) && !of.store.ofType('map').length ? [NO_MAPS] : []), ...unlistedNote(of), UNSAVED_LINE, ...(pins === null ? [NO_PLATE_LINE] : [])];

    /**
     * A folder's world read again under a layout that is drawn: with every element and link it had, and no
     * other, it keeps each place; else it is laid out again, holding what is there, in the view that stands.
     */
    const readAgain = (was: { rows: Row[]; answer: Links3dAnswer; rounded: Float64Array; holdLine: string | null }) => async (next: WorldState): Promise<() => unknown> => {
      const anew = () => this.route();
      const plan = countPlan(next.meta.counts?.types as Record<string, unknown> | undefined);
      if (!plan.total || plan.total > COUNT_CEILING) return anew;
      for (const t of plan.types) next.countRows.set(t, await next.api.all(t, undefined));
      const rows = rowsOf(next, plan.types);
      const pins = platePins(next);
      let { answer, rounded, holdLine } = was;
      if (!sameLinks(was.rows, rows, next.rung)) {
        answer = await layOutOffPage({ rows, space: spaceOf(next.store.ofType('map'), pins), rung: next.rung, held: { ids: [...answer.ids], xyz: Float64Array.from(rounded) } }, leave);
        if (!answer.ids.length && !answer.unplaced.length) return anew;
        rounded = roundPoints(answer.points);
        holdLine = keptWords(answer.fresh);
      }
      return async () => {
        const view = this.map!;
        ctl?.abort();
        ctl = new AbortController();
        gen = this.newer();
        leave = this.leave.signal;
        ws = next;
        const buildMs = this.drawLayout(ws, rows, answer, rounded, holdLine, notesOf(ws, pins), [readAtWords(new Date(ws.readAt!)), KEPT_PAGE_LINE], () => void run(true), view);
        this.links3d = { from: 'kept', fresh: answer.fresh, nodes: answer.ids.length, plate: answer.how.filter((x) => x === 'map').length, layoutMs: answer.ms, buildMs, ids: answer.ids, xyz: [...rounded], unplaced: [...answer.unplaced] };
        this.again = readAgain({ rows, answer, rounded, holdLine });
        await keepHold(this.holds.open, encodeHold(holdKey(ws.id, ws.rung, await this.whoReads(ws)), answer.ids, rounded, Date.now()));
      };
    };

    const run = async (fromNothing: boolean): Promise<void> => {
      ctl?.abort();
      const c = new AbortController();
      ctl = c;
      const stopOnLeave = () => c.abort();
      leave.addEventListener('abort', stopOnLeave, { once: true });
      this.links3d = null;
      this.floor3d = null;
      this.again = null;
      let box = head();
      let key: string | null = null;
      const live = () => gen === this.gen && ctl === c && !c.signal.aborted;
      const mine = () => gen === this.gen && ctl === c;
      const say = (cls: string, text: string, ...after: HTMLElement[]) => {
        clear(box);
        box.append(h('p', { class: cls, role: cls === 'failure' ? 'alert' : 'status' }, text, ...after.flatMap((b) => [' ', b])));
        // A picture of an earlier method dropped by this press (or one left before it was said) is
        // said once, under whatever line the press ends with.
        if (key && this.oldDropped.delete(key)) box.append(h('p', { class: 'note old3d', role: 'status' }, OLD_LINE));
      };
      const tryAgain = () => button('Try again', () => void run(fromNothing), { class: 'retry' });
      // Cancel: nothing is drawn after it, and the next press resumes at the types not read whole.
      const stopped = (): void => {
        if (mine()) say('note stopped3d', STOPPED_LINE, button(START_BUTTON, () => void run(fromNothing), { class: 'again3d' }));
      };

      const t0 = performance.now();
      let laying = false;
      let n = 0;
      const line = h('p', { class: 'progress running3d', role: 'status' });
      const waitLine = h('p', { class: 'wait' });
      waitLine.hidden = true;
      const tick = () => {
        const sec = Math.floor((performance.now() - t0) / 1000);
        line.textContent = laying ? layingWords(n, sec) : readingWords(n, sec);
      };
      box.append(line, waitLine, h('p', { class: 'cancel-row' }, button(CANCEL_BUTTON, () => c.abort(), { class: 'cancel3d' })));
      tick();
      const timer = window.setInterval(tick, 1000);
      ws.onWait = (l) => {
        if (!mine()) return;
        waitLine.hidden = !l;
        waitLine.textContent = l ?? '';
      };
      let what = 'maps';
      let usedHold = false;
      try {
        let mapsFailed: ReadFailure | null = null;
        const okMaps = await this.ensureMaps(ws, (_l, f) => {
          if (f) mapsFailed = f;
        }, c.signal);
        if (!okMaps) throw mapsFailed ?? new ReadFailure('page', null, 'maps');
        if (!live()) return stopped();

        // Size is said before it is spent: a served total above the ceiling reads nothing; with no
        // counts, the read stops at the ceiling.
        const plan = countPlan(ws.meta.counts?.types as Record<string, unknown> | undefined);
        if (plan.total !== null && plan.total > COUNT_CEILING) return say('note ceiling3d', ceilingWords3d());
        for (const t of plan.types) n += ws.countRows.get(t)?.length ?? 0;
        tick();
        what = 'elements';
        for (const t of plan.types) {
          if (ws.countRows.has(t)) continue;
          const got = await ws.api.allUpTo(t, COUNT_CEILING - n, (rows) => {
            n += rows.length;
            tick();
          }, c.signal);
          if (!live()) return stopped();
          if (got.over) return say('note ceiling3d', ceilingWords3d());
          ws.countRows.set(t, got.rows);
          ws.readAt ??= Date.now();
        }
        // Every type may already be held whole (a by-kind map counted first): the ceiling still holds.
        if (n > COUNT_CEILING) return say('note ceiling3d', ceilingWords3d());

        // The Pins, for the plate: their own read and their own ceiling.
        let pins: Row[] | null;
        const pinTotal = (ws.meta.counts?.types as Record<string, unknown> | undefined)?.pin;
        if (ws.done.has('pins')) pins = platePins(ws);
        else if (typeof pinTotal === 'number' && pinTotal > PIN_CEILING) pins = null;
        else if (pinTotal === 0) pins = [];
        else {
          what = 'pins';
          const got = await ws.api.allUpTo('pin', PIN_CEILING, undefined, c.signal);
          if (!live()) return stopped();
          if (got.over) pins = null;
          else {
            ws.store.put('pin', got.rows);
            ws.done.add('pins');
            pins = got.rows;
            ws.readAt ??= Date.now();
          }
        }
        const readAt = (ws.readAt ??= Date.now());

        // The rows as the count copies them, each with its type; the Maps and Pins as the method reads them.
        const rows = rowsOf(ws, plan.types);
        const maps = ws.store.ofType('map');
        const space = spaceOf(maps, pins);
        n = rows.length;
        laying = true;
        tick();

        // The hold: none when asked to lay out from nothing; a hold that cannot be read is none, said.
        let hold: HoldRead = { state: 'none' };
        try {
          key = holdKey(ws.id, ws.rung, await this.whoReads(ws));
        } catch {
          hold = { state: 'no-store' };
        }
        // A public hold is on the device, an account's or a key's in this page's memory; a storage
        // that does not answer in time, or a Cancel meanwhile, never holds the press.
        const store = key ? holdsFor(key, openHolds, this.holds) : null;
        if (key && store && !fromNothing) hold = await readHold(store, key, c.signal);
        if (key && hold.state === 'old') this.oldDropped.add(key);
        if (!live()) return stopped();
        const held = hold.state === 'held' ? flatHold(hold.held) : null;
        usedHold = !!held;

        const answer = await layOutOffPage({ rows, space, rung: ws.rung, held }, c.signal);
        if (!live()) return stopped();
        clearInterval(timer);
        if (!answer.ids.length && !answer.unplaced.length) return say('note empty3d', EMPTY_LINE);

        const rounded = roundPoints(answer.points);
        const owed = !!key && this.oldDropped.has(key);
        const from = pictureFrom(answer, owed ? 'old' : hold.state);
        // Over the map, only what is not saved; how the picture was made and kept, under the List.
        // Where it is kept is said only where it is: the device's (the public's), this page's (an
        // account's or a key's), or nowhere when there is no storage (its own line says so).
        // The no-plate line says what is left out, so it stays over the map.
        const notes = notesOf(ws, pins);
        const keptLine = !key || hold.state === 'no-store' ? null : isPublicKey(key) ? KEPT_DEVICE_LINE : KEPT_PAGE_LINE;
        const about: string[] = [readAtWords(new Date(readAt)), ...(keptLine ? [keptLine] : [])];
        if (hold.state === 'no-store') about.push(NO_STORE_LINE);
        let buildMs: number;
        try {
          const holdLine = from === 'kept' ? keptWords(answer.fresh) : from === 'old' ? OLD_LINE : from === 'lost' ? LOST_LINE : null;
          buildMs = this.drawLayout(ws, rows, answer, rounded, holdLine, notes, about, () => void run(true));
          if (from === 'old' && key) this.oldDropped.delete(key);
          if (ws.folder) this.again = readAgain({ rows, answer, rounded, holdLine });
        } catch (err) {
          console.error(err);
          // The drawing may have cleared the page: the head comes back before the line is said.
          box = head();
          return say('failure', FAILED_LINE, tryAgain());
        }
        this.links3d = { from, fresh: answer.fresh, nodes: answer.ids.length, plate: answer.how.filter((x) => x === 'map').length, layoutMs: answer.ms, buildMs, ids: answer.ids, xyz: [...rounded], unplaced: [...answer.unplaced] };

        // Keep the picture still for the next press: the rounded points in the answer's own frame.
        if (key && store && hold.state !== 'no-store') {
          const kept = await keepHold(store, encodeHold(key, answer.ids, rounded, Date.now()));
          if (!kept && gen === this.gen && ctl === c && this.map) {
            if (keptLine) about.splice(about.indexOf(keptLine), 1);
            about.push(NOT_KEPT_LINE);
            this.map.setStatus({ progress: null, long: null, wait: null, failure: null, drawing: null, notes: [...notes], count: floorLine(answer), about: [...about] });
          }
        }
      } catch (err) {
        if (!mine()) return;
        if (err instanceof LayoutFailure) {
          console.error(`by-links-3d: ${err.message}`);
          // A layout that failed with a kept picture handed in may have failed on it: a fresh one is a press away.
          return usedHold
            ? say('failure', FAILED_LINE, tryAgain(), button(AGAIN_BUTTON, () => void run(true), { class: 'again3d' }))
            : say('failure', FAILED_LINE, tryAgain());
        }
        const f = asFailure(err);
        if (f.kind === 'stopped') return stopped();
        if (f.kind === 'ended') return;
        say('failure', failureWords(f, what), tryAgain());
      } finally {
        clearInterval(timer);
        leave.removeEventListener('abort', stopOnLeave);
      }
    };
    await run(false);
  }

  /** The calendar of a world, read once. A read that failed says nothing: a date is a number then, and the next map asks again. */
  private calendarOf(ws: WorldState, signal: AbortSignal): Promise<CalendarConfig | null> {
    ws.calendar ??= readCalendar(ws, signal);
    const asked = ws.calendar;
    return asked.catch(() => {
      if (ws.calendar === asked) ws.calendar = undefined;
      return null;
    });
  }

  /**
   * The answer drawn: the made-up Map and Pins in a slice built by hand (the served Maps beside it,
   * no Markers, no Zones, no ground), through `readMap` and `build`. Nothing enters the world store,
   * so the world's maps list and its Pin counts never see it. Answers the builder's milliseconds.
   */
  private drawLayout(ws: WorldState, rows: Row[], answer: Links3dAnswer, rounded: Float64Array, holdLine: string | null, notes: string[], about: string[], again: () => void, stands: MapView | null = null): number {
    const ids = answer.ids;
    const byId = new Map<string, Row>();
    for (const r of rows) byId.set(r.id, r);
    const typeOf = (id: string): string | null => {
      const t = byId.get(id)?.type;
      return typeof t === 'string' ? t : null;
    };
    // What the method does not place stands on the floor beside the groups (the mapper's drawing,
    // made from the answer alone; the hold keeps only the method's points).
    const floor = floorBesideGroups({ ids, points: answer.points, rounded, group: answer.group, unplaced: answer.unplaced, typeOf });
    this.floor3d = { moved: floor.moved, gathered: floor.gathered, gatheredKinds: floor.gatheredKinds, ids: floor.ids.slice(ids.length), xyz: [...floor.points.subarray(3 * ids.length)] };
    const made = madeUp(floor.ids, floor.points, typeOf);
    const maps = [...ws.store.ofType('map'), made.map];
    const reading: MapReading = { ...readMap(made.map, maps), words: KIND_WORDS };
    const slice: Slice = { mapId: MADE_UP_MAP, groundId: null, maps, pins: made.pins, markers: [], zones: [], bodies: rows, pinned: [...floor.ids] };
    const scene = build({ slice, reading, ground: null, rung: ws.rung, complete: true, pictureSize: null, versionOf: () => 1 }, new GraphCache());

    if (!stands) {
      this.map?.destroy();
      clear(this.page);
      this.page.className = 'page full';
    }
    const pinById = new Map<string, Row>();
    for (const p of made.pins) pinById.set(p.id, p);
    const host = {
      world: ws.folder ? null : { id: ws.id, name: ws.meta.name },
      waymarkReader: waymarkReader(ws),
      writer: this.writer,
      measure: this.writer.current().measure,
      infoOf: (id: string): ElementInfo => {
        const b = byId.get(id);
        if (!b) return { id, type: null, name: null, hidden: false, knownOf: false, served: false };
        return { id, type: typeof b.type === 'string' ? b.type : null, name: str(b, 'name'), hidden: b.hidden === true, knownOf: b.known_of === true, served: true };
      },
      pinRow: (id: string) => pinById.get(id),
      pictureSized: () => {},
      back: () => {
        if (this.writer.depth() > 0) history.back();
        else this.go({ ...HOME, world: ws.id });
      },
      backName: this.backName(ws),
      goIn: (id: string) => this.go({ ...HOME, world: ws.id, map: id }),
      mapName: (id: string) => mapName(ws.store.get(id)),
      calendar: () => this.calendarOf(ws, this.leave.signal),
    };
    stands?.reads(host, reading, null);
    const mv = stands ?? new MapView(host, this.page, reading, null, { at: null, element: null, flat: this.writer.current().view === 'flat', unsaved: true });
    this.map = mv;
    // Which picture this is, said only when it is not a fresh one; the press to draw a fresh one stays.
    mv.setAgain(holdLine, button(AGAIN_BUTTON, again, { class: 'again3d' }));
    mv.setScene(scene);
    mv.setStatus({ progress: null, long: null, wait: null, failure: null, drawing: null, notes: [...notes], count: floorLine(answer), about: [...about] });
    return scene.ms;
  }

  // ---- one element's maps

  /** `stands`: the view of the map it is open on, kept on a newer reading of the world. */
  private async elementPage(ws: WorldState, a: Address, gen: number, stands: { view: MapView; map: string } | null = null): Promise<void> {
    const signal = this.leave.signal;
    const id = a.element!;
    this.bringing = null;
    const s = stands ? { line: () => undefined, fail: () => undefined } : this.statusPage('Reading the element');
    ws.onWait = (l) => l && s.line(l, 'wait');
    if (!isId(id)) return s.line('This is not an element id.', 'error');
    if (a.type && !(ELEMENT_TYPES as readonly string[]).includes(a.type)) return s.line(`This address names no element type called “${a.type}”.`, 'error');
    const key = `${a.type ?? ''}:${id}`;
    let got = ws.elements.get(key);
    if (!got) {
      try {
        let body: Row | null = null;
        if (a.type) {
          s.line('Reading the element.');
          try {
            body = (await ws.api.get(a.type, id, signal)) as unknown as Row;
          } catch (err) {
            const f = asFailure(err);
            if (f.kind === 'not-found') return s.line('No element with this id that this reader can see in this world.', 'error');
            throw f;
          }
        }
        s.line('Reading the maps it is on.');
        const pins = await ws.api.all('pin', { element: id }, undefined, ['map'], signal);
        let longWay = false;
        let bodyType: string | null = a.type;
        if (!a.type) {
          longWay = true;
          const t = pins.map((p) => elementTypeOf(p.element_type)).find(Boolean);
          if (!t) return s.line('This address has no type, and no pin this reader can see places this element, so it cannot be read.', 'error');
          bodyType = t;
          try {
            body = (await ws.api.get(t, id, signal)) as unknown as Row;
          } catch (err) {
            const f = asFailure(err);
            if (f.kind !== 'not-found') throw f;
          }
        }
        got = { body, type: bodyType, pins, longWay };
        ws.elements.set(key, got);
      } catch (err) {
        if (gen !== this.gen) return;
        return s.fail(failureWords(asFailure(err), 'element'), () => void this.route());
      }
    }
    if (gen !== this.gen) return;
    if (got.body && got.type) ws.store.put(got.type, [got.body]);
    // The Pins as served carry their Map expanded; the store keeps the Map's id as the link.
    ws.store.put('pin', got.pins.map((p) => ({ ...p, map: linkId(p.map) ?? p.map })));
    const ok = await this.ensureMaps(ws, (l, f) => (f ? s.fail(failureWords(f, 'maps'), () => void this.route()) : l && s.line(l)), signal);
    if (!ok || gen !== this.gen) return;
    const maps = ws.store.ofType('map');
    const mapIds = [...new Set(got.pins.map((p) => linkId(p.map)).filter((m): m is string => !!m && ws.store.typeOf(m) === 'map'))];
    const readings = elementMapOrder(mapIds.map((m) => readMap(ws.store.get(m)!, maps)), (m) => ws.pinCounts?.get(m) ?? null);
    const name = str(got.body, 'name') ?? 'An element this reader cannot see';
    const type = got.type;
    document.title = `${name} · ${ws.meta.name} · OnlyWorlds mapper`;
    if (!readings.length) {
      // The element keeps its line, and the world's maps are listed under it, one press into any. For somebody
      // who may place it, a map that takes Pins opens with this element chosen, so the next press puts it down.
      const places = !!ws.board && !ws.board.off && !!got.body && !!type && PLACEABLE.includes(type);
      clear(this.page);
      const all = homeOrder(maps).map((m) => readMap(m, maps));
      const list = h('ul', { class: 'rows maps element-maps' });
      for (const r of all) list.append(this.mapRow(ws, r, { ...HOME, world: ws.id, map: r.id }, false, false, places && takesPins(r.kind) ? () => {
        this.bringing = { world: ws.id, map: r.id, row: got.body!, type: type!, byKeys: !!document.activeElement?.matches(':focus-visible') };
        // This page's read of its Pins is older than the one about to be placed.
        ws.elements.delete(key);
        return undefined;
      } : undefined));
      this.page.append(h('section', { class: 'intro wide' },
        h('p', { class: 'crumb' }, this.linkTo({ ...HOME, world: ws.id }, 'back-to', ...backWords(ALL_MAPS))),
        h('h1', {}, name), h('p', { class: 'type' }, typeName(type)),
        h('p', {}, 'No pin places this element on any map this reader can see.'),
        places && all.some((r) => takesPins(r.kind)) ? h('p', { class: 'note place-on-a-map' }, PLACE_ON_A_MAP_LINE)
          : h('p', { class: 'note' }, all.length ? `The world’s ${plural(all.length, 'map')}, one press into any:` : 'This world has no maps this reader can see.'),
        all.length ? list : null));
      return;
    }
    const open = stands?.map ?? (a.map && readings.some((r) => r.id === a.map) ? a.map : readings[0].id);
    if (!a.map) this.writer.markShown(open);
    const nameEl = h('strong', { class: 'el-title' }, name);
    if (got.body && type && !ws.folder) {
      try {
        mountWaymark(nameEl, { world: { id: ws.id, name: ws.meta.name }, element: { id, type, name }, reader: waymarkReader(ws), tool: 'mapper', phone: isPhone() });
      } catch {
        /* the name stands alone */
      }
    }
    const others = h('ul', { class: 'chips', id: 'element-maps' });
    for (const r of readings) {
      const b = button(r.name, () => this.go({ world: ws.id, type: a.type, element: id, map: r.id, at: null, measure: false }), { class: 'chip', 'aria-current': r.id === open ? 'true' : undefined, title: r.words });
      others.append(h('li', {}, b));
    }
    const onMaps = `on ${plural(readings.length, 'map')}`;
    // On a phone the chips fold behind one button, so the map keeps the screen (rule 10).
    const header: HTMLElement = h('div', { class: `element-head${readings.length > 1 ? '' : ' single'}` });
    const fold = readings.length > 1
      ? button(onMaps, () => {
          const shown = header.classList.toggle('open');
          fold?.setAttribute('aria-expanded', String(shown));
          this.map?.layoutChanged();
        }, { class: 'maps-fold', 'aria-expanded': 'false', 'aria-controls': 'element-maps' })
      : null;
    header.append(
      h('p', {}, nameEl, ` · ${typeName(type)} · `, h('span', { class: 'on-maps' }, onMaps), fold),
      others);
    if (got.longWay) header.append(h('p', { class: 'note' }, 'The address has no type, so the element was found the long way, through its pins.'));
    const { longWay } = got;
    await this.mapPage(ws, { ...a, map: open }, gen, id, header, stands && { view: stands.view, said: [], again: true }, async (next) => {
      const [body = null] = type ? await next.api.byIds(type, [id]) : [];
      const pins = next.store.ofType('pin').filter((p) => p.element_id === id);
      // Gone from the world, or off the map it is open on: the page is made anew, and says what there is.
      if (!body || !pins.some((p) => linkId(p.map) === open)) return () => this.route();
      next.elements.set(key, { body, type, pins, longWay });
      await this.readBodies(next, open);
      return () => this.elementPage(next, a, this.newer(), { view: this.map!, map: open });
    });
  }

  // ---- a Map

  infoOf(ws: WorldState, id: string): ElementInfo {
    const b = ws.store.get(id);
    const t = ws.store.typeOf(id) ?? null;
    if (!b) return { id, type: null, name: null, hidden: false, knownOf: false, served: false };
    return { id, type: t, name: str(b, 'name'), hidden: b.hidden === true, knownOf: b.known_of === true, served: true };
  }

  /**
   * `kept`: this map was only on this computer a moment ago, and its view stands: it is not drawn anew, only its
   * board and what it stands in change. `said`: what the save had to say beside "saved". `again`: it is the same
   * map on a newer reading of its world. `takes`: how an element's page, whose map this is, takes the next one.
   */
  private async mapPage(ws: WorldState, a: Address, gen: number, element: string | null, header: HTMLElement | null, kept: { view: MapView; said: string[]; again?: boolean } | null = null, takes: App['again'] = null): Promise<void> {
    const signal = this.leave.signal;
    const mapId = a.map!;
    if (!element && !kept) {
      const s = this.statusPage('Opening the map');
      ws.onWait = (l) => l && s.line(l, 'wait');
      const ok = await this.ensureMaps(ws, (l, f) => (f ? s.fail(failureWords(f, 'maps'), () => void this.route()) : l && s.line(l)), signal);
      if (!ok || gen !== this.gen) return;
      if (ws.store.typeOf(mapId) !== 'map') {
        s.line('This world has no map with this id that this reader can see.', 'error');
        // A board's sketches on a Map it no longer finds go, said once.
        const gone = ws.board?.mapGone(mapId) ?? 0;
        if (gone) s.box.append(h('p', { class: 'note' }, sketchesDroppedWords(gone, 'gone')));
        const said = h('p', { class: 'said', role: 'status' });
        said.hidden = true;
        const signIn = ws.reader === 'public' ? this.signInButton(said) : null;
        if (signIn) s.box.append(h('p', {}, 'If this world is yours or you joined it, sign in to see its maps as yourself.'), signIn, said);
        s.box.append(h('p', {}, this.link('See the world’s maps', { ...HOME, world: ws.id })));
        return;
      }
    }
    if (!kept) clear(this.page);
    this.page.className = 'page full';
    const maps = ws.store.ofType('map');
    const reading = readMap(ws.store.get(mapId)!, maps, ws.store.ofType('pin'));
    const groundRow = reading.ground ? ws.store.get(reading.ground) : undefined;
    const ground = groundRow ? readMap(groundRow, maps) : null;
    document.title = `${reading.name} · ${ws.meta.name} · OnlyWorlds mapper`;

    const notes: string[] = [...(kept?.said ?? [])];
    if (reading.kind !== 'layout3d' && reading.depth !== null) notes.push(`This map has a depth of ${reading.depth}; it is drawn flat.`);
    // The ground in one line over the map; where it is placed, under the List.
    const about: string[] = [];
    if (ground) {
      notes.push(`Drawn over the map ${ground.name}.`);
      let where = reading.marginRead ? `at ${reading.groundOffset[0]}, ${reading.groundOffset[1]}` : 'at 0, 0';
      if (reading.kind === 'layout3d') where += `, at height ${reading.groundZRead ? reading.groundZ : 0} in 3D`;
      const what = ground.picture ? 'Its picture, regions and lines are drawn under the pins' : 'It has no picture, so only its regions and lines are drawn';
      about.push(`The map ${ground.name} is placed ${where}. ${what}; its own pins are not drawn.`);
    }
    if (ws.folder) {
      for (const r of [reading, ground]) if (r?.pictureRefused || r?.fileForUnsafe) notes.push(r.pictureRefused ? UNSAFE_ADDRESS : FILE_FOR_UNSAFE);
      notes.push(...unlistedNote(ws));
    } else if (reading.pictureRefused) notes.push('This map names a picture that is not on a secure (https) address, so it is not drawn.');
    // Something drawn waits for this map, or a change begun before the tools went off waits for Try again.
    const waits = !!ws.board && (keptOn(ws.board, mapId) || (!!ws.board.off && ws.board.unconfirmed));
    if (!element && takesPins(reading.kind) && ws.board?.off && !waits) notes.push(ws.board.off);
    // A Map made a layout elsewhere drops the board's sketches on it, said once.
    if (!takesPins(reading.kind) && ws.board) {
      const n = ws.board.sketchesOn(mapId).length;
      if (n) {
        ws.board.sketches.delete(mapId);
        notes.push(sketchesDroppedWords(n, 'board'));
      }
    }
    // A board draws its links for a keeper, hidden ends included (so About's hidden line is not said there).
    const boardPage = !element && takesPins(reading.kind) && !!ws.board && (!ws.board.off || waits || ws.board.sketchesOn(mapId).length > 0);

    let pictureSize: { w: number; h: number } | null = null;
    const host = {
      world: ws.folder ? null : { id: ws.id, name: ws.meta.name },
      waymarkReader: waymarkReader(ws),
      writer: this.writer,
      measure: a.measure,
      infoOf: (id: string) => this.infoOf(ws, id),
      pinRow: (id: string) => ws.store.get(id),
      pictureSized: (url: string, size: { w: number; h: number } | null) => {
        if (url !== reading.picture) return;
        pictureSize = size;
        derive();
      },
      back: () => {
        if (this.writer.depth() > 0) history.back();
        else this.go({ world: ws.id, map: null, element: null, type: null, at: null, measure: false });
      },
      backName: this.backName(ws),
      path: pathTo(maps, mapId),
      goIn: (id: string) => this.go({ ...HOME, world: ws.id, map: id }),
      mapName: (id: string) => mapName(ws.store.get(id)),
      calendar: () => this.calendarOf(ws, signal),
      ...(ws.folder ? { picture: (url: string) => this.appPicture(ws, [reading, ground], url) } : {}),
      ...(boardPage && !ws.board!.off ? { makeMapOf: (el: string) => this.go({ ...HOME, world: ws.id, fresh: 'picture', location: el, parent: mapId }) } : {}),
    };
    const mv = kept?.view ?? new MapView(host, this.page, reading, ground, { at: a.at, element, flat: a.view === 'flat' });
    if (kept?.again) {
      mv.reads(host, reading, ground);
      // The picture that stays has said its size already, and says it no more.
      pictureSize = (reading.picture && mv.pictures.get(reading.picture)?.natural) || null;
    } else kept?.view.becomes(host, reading);
    this.map = mv;
    if (ws.folder) this.again = takes ?? (async (next) => {
      const row = next.store.typeOf(mapId) === 'map' ? next.store.get(mapId)! : null;
      const now = row && readMap(row, next.store.ofType('map'));
      // Gone, or drawn in another way from here on: the page is made anew.
      if (!now || (now.kind === 'layout3d') !== (reading.kind === 'layout3d')) return () => this.route();
      await this.readBodies(next, mapId);
      if (counted(now.layout)) for (const t of countPlan(next.meta.counts?.types as Record<string, unknown> | undefined).types) next.countRows.set(t, await next.api.all(t, undefined));
      return () => this.mapPage(next, this.writer.current(), this.newer(), null, null, { view: this.map!, said: [], again: true });
    });
    if (header) mv.setExtra(header);
    // A board: a picture or a plan, on its own page (not an element's), for a writer.
    // Its tools off (a sign-in whose account has no PIN): read as any reader's, with the line that says why;
    // sketches drawn before the tools went off stay drawn, with their presses off.
    const board = boardPage ? ws.board : null;
    let panel: BoardPanel | null = null;
    /** The board's tools, once the frame is known: a place read before that would be written wrong. */
    const openBoard = (from: Scene['frame']['from']) => {
      if (!board || panel) return;
      const why = placesUnknown(reading, from);
      const line = why && NO_PLACES_LINES[why];
      if (line && notes.includes(line)) return;
      if (why || notes.includes(NO_PLACES_LINES.waits)) {
        if (line) notes.push(line);
        else notes.splice(notes.indexOf(NO_PLACES_LINES.waits), 1);
        push();
      }
      if (why) return;
      board.open();
      const come = this.bringing?.world === ws.id && this.bringing.map === mapId ? this.bringing : null;
      this.bringing = null;
      if (come) {
        board.lastType = come.type;
        // A list read before the element was made (in another tool, say) lacks it: it is added as its page read it.
        const held = ws.lists.get(come.type);
        if (held && !held.some((r) => r.id === come.row.id)) held.push(come.row);
      }
      const p = new BoardPanel({
        board,
        mapId,
        counts: ws.meta.counts?.types as Record<string, unknown> | undefined,
        held: ws.lists,
        read: async (type) => {
          const rows = await ws.api.all(type, undefined, undefined, undefined, signal);
          ws.store.put(type, rows);
          ws.lists.set(type, rows);
          return rows;
        },
        failed: (err, type) => failureWords(asFailure(err), `${typeName(type).toLowerCase()} elements`),
        rowOf: (id) => ws.store.get(id),
        pinsRead: () => steps[0].state === 'done',
        store: ws.store,
        zonesRead: () => steps[2].state === 'done',
        readZone: async (id) => {
          const zone = (await ws.api.get('zone', id, signal)) as unknown as Row;
          const markers = await ws.api.all('marker', { zone: id }, undefined, undefined, signal);
          const links = (await ws.api.backlinks('zone', id, signal)).filter((r) => r.type !== 'marker').map((r) => r.id);
          return { zone, markers, links };
        },
        tryAgain: () => {
          board.off = null;
          this.pinRequired = false;
        },
        letGo: () => {
          if (gen === this.gen) void this.route();
        },
        ...(kept ? { savedIn: ws.meta.name } : {}),
      });
      panel = p;
      this.panel = p;
      p.attach(mv);
      if (come) p.bring(come.row, come.type, come.byKeys);
      const off = board.on(() => {
        if (gen !== this.gen) return;
        derive();
        p.render();
      });
      // An element keel says is gone: this Map's Pins are read again (keel cleared the Pins that named it).
      board.rereadPins = () => {
        void ws.api.all('pin', { map: mapId }, undefined, undefined, signal).then((rows) => {
          if (gen !== this.gen) return;
          ws.store.put('pin', rows);
          derive();
        }, () => undefined);
      };
      this.leaveBoard = () => {
        off();
        p.destroy();
        this.panel = null;
        board.rereadPins = null;
        board.leave();
      };
    };

    const steps: ReadStep[] = [
      { name: 'pins', state: 'waiting', calls: 0 },
      { name: 'points', state: 'waiting', calls: 0 },
      { name: 'regions and lines', state: 'waiting', calls: 0 },
      { name: 'elements', state: 'waiting', calls: 0 },
    ];
    const status: MapStatus = { progress: null, long: null, wait: null, failure: null, drawing: null, notes, count: null, about };
    const push = () => {
      status.progress = progressLine(steps, !!status.wait);
      status.read = { pins: steps[0].state === 'done', zones: steps[2].state === 'done', stopped: steps.some((st) => st.state === 'failed') };
      if (gen === this.gen) mv.setStatus({ ...status });
    };
    ws.onWait = (l) => {
      status.wait = l;
      push();
    };
    const markerMaps = [mapId, ...(ground ? [ground.id] : [])];
    // Saved a moment ago, its rows are all here: nothing is read, and nothing on it blinks.
    const whole = !!kept && (ws.done.has('pins') || ws.done.has(`pins@${mapId}`)) && ws.done.has(`markers@${mapId}`) && !zonesToRead(ws.store, mapId, ground?.id ?? null).length && markerMaps.every((m) => ws.done.has(`markers@${m}`)) && !bodiesToRead(ws.store, mapId).size;
    if (whole) for (const st of steps) st.state = 'done';
    let complete = whole;
    let countStarted = false;
    // What a `by-kind` layout map does not place (the default layouts page, `unplaced`): after the Map
    // is drawn, outside its reads, with its own line; a failure here is never the Map's.
    const runCount = async (placed: string[]): Promise<void> => {
      const plan = countPlan(ws.meta.counts?.types as Record<string, unknown> | undefined);
      if (plan.total !== null && plan.total > COUNT_CEILING) {
        status.count = { text: ceilingWords(), cls: 'note' };
        push();
        return;
      }
      status.count = { text: COUNTING_WORDS, cls: 'progress' };
      push();
      const t0 = performance.now();
      const longTimer = window.setInterval(() => {
        if (gen !== this.gen || performance.now() - t0 <= 4000) return;
        const text = `${COUNTING_WORDS} This takes a while.`;
        if (status.count?.text === text) return;
        status.count = { text, cls: 'progress' };
        push();
      }, 1000);
      try {
        for (const type of plan.types) {
          if (ws.countRows.has(type)) continue;
          const rows = await ws.api.all(type, undefined, undefined, undefined, signal);
          ws.countRows.set(type, rows);
          ws.readAt ??= Date.now();
        }
      } catch (err) {
        clearInterval(longTimer);
        if (gen !== this.gen) return;
        const f = asFailure(err);
        status.count = f.kind === 'ended' || f.kind === 'stopped' ? null : { text: `${COUNT_FAILED_WORDS} ${failureWords(f, 'elements')}`, cls: 'failure', retry: () => void runCount(placed) };
        push();
        return;
      }
      clearInterval(longTimer);
      if (gen !== this.gen) return;
      const rows = new Map<string, Row[]>();
      for (const t of plan.types) rows.set(t, ws.countRows.get(t)!);
      try {
        status.count = { text: unplacedWords(countUnplaced(rows, ws.rung, placed)), cls: 'note' };
      } catch (err) {
        console.error(err);
        status.count = { text: COUNT_REFUSED_WORDS, cls: 'failure' };
      }
      push();
    };
    // A builder or drawing error is not a read's: it is said as the map's, kept for the console, and
    // never fails the read that landed (its Try again would only repeat it).
    const derive = () => {
      if (gen !== this.gen) return;
      try {
        const read = sliceFor(ws.store, mapId, ground?.id ?? null, {
          markersComplete: markerMaps.every((m) => ws.done.has(`markers@${m}`)),
          zonesComplete: steps[2].state === 'done',
        });
        // The Pins a board is saving are drawn where they will be, over what was read.
        const slice = board ? withZoneDrafts(withDrafts(read, ws.store, board.drafts, board.draftBodies), board.zones.drafts) : read;
        const keeper = board ? (ws.rung === 'owner' ? 'owner' : 'co-builder') : null;
        const scene: Scene = build({ slice, reading, ground, rung: ws.rung, complete, pictureSize, versionOf: (id) => ws.store.version(id), keeper }, ws.graphs);
        openBoard(scene.frame.from);
        mv.setScene(scene);
        panel?.render();
        // Said only when an element marked hidden is drawn, and then under the List, in About.
        // An element placed here is known by the list's row until its body is read with the map.
        const listedHidden = new Set([...ws.lists.values()].flat().filter((r) => r.hidden === true).map((r) => r.id));
        const hid = !board && ws.reader !== 'public' && [...scene.byElement.keys()].some((el) => this.infoOf(ws, el).hidden || listedHidden.has(el));
        const at = about.indexOf(HIDDEN_LINE);
        if (hid !== at >= 0) {
          if (hid) about.push(HIDDEN_LINE);
          else about.splice(at, 1);
          push();
        }
        if (scene.complete && !countStarted && counted(reading.layout)) {
          countStarted = true;
          runCount(scene.placed).catch((err) => console.error(err));
        }
        if (status.drawing) {
          status.drawing = null;
          push();
        }
      } catch (err) {
        console.error(err);
        status.drawing = 'This map could not be drawn from what was read.';
        push();
      }
    };

    const runStep = async (i: number, fn: () => Promise<void>) => {
      if (steps[i].state === 'done') return;
      steps[i].state = 'running';
      push();
      const t0 = performance.now();
      const longTimer = window.setInterval(() => {
        if (performance.now() - t0 > 4000) {
          status.long = 'This read is taking a while.';
          push();
        }
      }, 1000);
      try {
        await fn();
        steps[i].state = 'done';
      } finally {
        clearInterval(longTimer);
        status.long = null;
      }
      push();
    };

    const run = async () => {
      status.failure = null;
      for (const st of steps) if (st.state === 'failed') st.state = 'waiting';
      push();
      try {
        await runStep(0, async () => {
          if (ws.done.has('pins') || ws.done.has(`pins@${mapId}`)) return;
          await ws.api.all('pin', { map: mapId }, (rows) => {
            steps[0].calls++;
            ws.store.put('pin', rows);
            derive();
          }, undefined, signal);
          ws.done.add(`pins@${mapId}`);
        });
        derive();
        await runStep(1, async () => {
          for (const m of markerMaps) {
            if (ws.done.has(`markers@${m}`)) continue;
            await ws.api.all('marker', { map: m }, (rows) => {
              steps[1].calls++;
              ws.store.put('marker', rows);
            }, undefined, signal);
            ws.done.add(`markers@${m}`);
          }
        });
        derive();
        await runStep(2, async () => {
          for (const part of chunks(zonesToRead(ws.store, mapId, ground?.id ?? null))) {
            const got = await ws.api.byIds('zone', part, undefined, signal);
            steps[2].calls++;
            ws.store.put('zone', got);
            const seen = new Set(got.map((r) => r.id));
            for (const z of part) if (!seen.has(z)) ws.store.unseen.add(z);
            derive();
          }
        });
        derive();
        await runStep(3, async () => {
          for (const [type, ids] of bodiesToRead(ws.store, mapId)) {
            for (const part of chunks(ids)) {
              const got = await ws.api.byIds(type, part, undefined, signal);
              steps[3].calls++;
              ws.store.put(type, got);
              const seen = new Set(got.map((r) => r.id));
              for (const e of part) if (!seen.has(e)) ws.store.unseen.add(e);
              derive();
            }
          }
        });
        complete = true;
        derive();
      } catch (err) {
        if (gen !== this.gen) return;
        const f = asFailure(err);
        const i = steps.findIndex((st) => st.state === 'running');
        if (i >= 0) steps[i].state = 'failed';
        status.failure = { text: failureWords(f, i >= 0 ? steps[i].name : 'map'), retry: () => void run() };
        push();
      }
    };
    push();
    derive();
    await run();
  }
}
