// One Map opened. It draws the scene list it is handed and runs the view pass over it: the camera,
// the selection (a set of item ids), the hover, the lines toggle, the labels placed when the camera
// rests, the element view's mark. The pointer asks the list (core/hit.ts) and goes through the
// one-mode table (ui/modes.ts); the camera owns the wheel and two fingers.
// A layout map with a depth opens in 3D: a second reader of the same list (view/three3d.ts, loaded
// on demand, its import racing its own limit), sharing the selection, the hover, the card and the
// list; the pointer asks the list as projected (core/hit3d.ts). It falls back to the flat draw, with
// a line saying so, when the import or WebGL fails; Flat and 3D are a press apart.
import { fieldLabel } from '@onlyworlds/sdk';
import { mountWaymark } from '@onlyworlds/sdk/waymark';
import type { AddressWriter } from '../core/address';
import { atOf, cameraFromAt, centreOn, fit, limitsFor, panBy, toMap, toScreen, zoomAt, type At, type Camera, type View } from '../core/camera';
import { focusOf } from '../core/focus';
import { pick } from '../core/hit';
import { LAYOUT_METHOD } from '../core/links3d';
import { pick3d } from '../core/hit3d';
import { kindWordsNow, linesOnOpen, type MapReading } from '../core/kinds';
import { linkWords } from '../core/link';
import { ICON_AT, reach3d } from '../core/look3d';
import { locationsFirst, placeLabels, type Dot, type LabelCandidate, type Placed } from '../core/labels';
import { byName } from '../core/rows';
import { sceneAt, type Scene } from '../core/scene';
import { formatStep, type CalendarConfig } from '@onlyworlds/sdk/calendar';
import { isDated, placeAmong, spanShownAt, type Span } from '../core/dates';
import { datesToMeasure } from '../core/time-longest';
import { notThereWords, thereWords } from '../core/time-words';
import type { ElementInfo, Item, ItemKind, LabelItem, LineItem, PinItem, Row, ZoneItem } from '../core/types';
import { DOUBLE_MS, DOUBLE_PX, DoublePress, type Step } from '../core/ways';
import { countsLine, elementsLine, nameWords, outLine, partialCountsLine, plural, type ReadSoFar } from '../core/words';
import { Picture, type AppPicture, type HeldPicture } from '../view/picture';
import { LIT_R, MARK_RING_R, PIN_R, readTheme, Renderer, SELECT_RING_R, MAP_SIGN, SKETCH_R, SKETCH_SELECTED_R, type Theme } from '../view/render';
import type { Surface3D } from '../view/three3d';
import { ownDrags } from './own-drags';
import { backButton, button, clear, h, isPhone, typeName } from './dom';
import { goInSaid, keepGoInSaid } from './said';
import { readMapSeconds } from './second-half';
import { makeModes, SLOP, type ModeHost, type ModeName, type PointerTool } from './modes';
import { placeZoneNames, SpotCache, type ZoneName } from '../core/zone-names';
import { NAMES_TOGGLE, shapeName } from '../core/zone-words';
import type { XY } from '../core/outline';
import type { Overlay } from '../view/outline-overlay';
import { MOMENT_MS, stillHollow } from '../core/moment';
import { MAP_NAME_LABEL, MAP_OF_LOCATION, MADE_AT_A_COMPUTER } from '../core/draft-words';
import { TimeBar } from './time-bar';
import { clampDrop, clampMove, ELEMENTS_TOGGLE, endsSketchHold, namesSketch, offAskWords, SKETCH_NAME_LABEL, SKETCH_ROW_WORDS, NAME_MAX, NO_UNDO_LINE, HOLD_LINE, STAYS_LINE, TAKE_OFF, TAKE_OFF_YES, TOUCH_GAP_PX, visibleMiddle, type Sketch } from '../core/board';

/**
 * A board on this Map (a plan, for a writer): the view's side of it. The writes are the board's
 * (work/board.ts); the view drags a Pin, offers Take off this map on its card, and hands Delete and
 * Undo to it.
 */
/** What a board draws and changes regions with (ui/zones.ts): it takes the pointer and the keys while it is in hand. */
export interface MapTool extends PointerTool {
  /** The press in the bar, and the rows it opens. */
  press: HTMLElement;
  menu: HTMLElement;
  /** The one line over the map while it is in hand. */
  line: HTMLElement;
  /** The side card's form, or null. */
  form: HTMLElement | null;
  /** The pointer over the map with no button down (null: it left): the cursor to show. */
  hover(e: PointerEvent | null): string;
  /** A key while it is in hand: whether it took it. `typing`: the focus is in a field. */
  key(e: KeyboardEvent, typing: boolean): boolean;
  overlay(): Overlay | null;
  /** The Zone item it draws itself. */
  without(): string | null;
  /** The card of a region that can be changed here, or null; and what to say where it cannot. */
  cardOf(id: string): HTMLElement | null;
  cardNote(): string | null;
  leaveCard(): void;
  /** The regions whose drawing or outline is not in the world yet: drawn hollow, as a Pin is. */
  saving(): readonly string[];
  askDelete(id: string): Promise<void>;
  /** Its state, for a walk to read. */
  readonly walk: { k: string; shape: string; points: [number, number][]; chosen: number | null; light: [number, number] | null; centre: [number, number] | null } | null;
}

export interface BoardHooks {
  /** Pin ids (not item ids) with a write queued or in flight: drawn hollow, and they take no act. */
  saving(): ReadonlySet<string>;
  /** The seq of a Pin as the person sees it now: taken at a drag's grab, sent with the move. */
  seen(pinId: string): number | null;
  move(pinId: string, x: number, y: number, seen: number | null): void;
  /** Take these Pins off the map (the selection's Pins on this map). */
  takeOut(pinIds: string[]): void;
  undo(): void;
  redo(): void;
  /** Whether a take off of this Pin can be undone (it was served whole). */
  canPutBack(pinId: string): boolean;
  /** The list of the world's elements to place: in the side panel, a sheet on a phone. */
  list: HTMLElement;
  /** The board's part of the quiet row under the map's name: it saves as you go, Saved, Undo and Redo. */
  quiet: HTMLElement;
  /** The board's lines that ask or say more: the PIN, what was refused, what to do on an empty map. */
  bar: HTMLElement;
  /** The list was opened or closed (its rows are read when it first opens). */
  listShown?(open: boolean): void;
  /** An element is chosen in the list and can be placed now, so a press on the map places it. */
  choosing?(): boolean;
  /** Nothing is chosen any more. */
  dropChoice?(): void;
  /** The chosen element placed at a point of the frame. */
  placeAt?(x: number, y: number): void;
  /** The chosen element placed in the middle of the view. */
  placeMiddle?(): void;
  /** This Map's sketches now: drawn, picked, dragged; none without a board. */
  sketches?(): readonly Sketch[];
  /** A sketch made at a point of the frame (rounded and clamped), with this name: its id, or null when none was made. */
  makeSketch?(name: string, x: number, y: number): string | null;
  moveSketch?(id: string, x: number, y: number): void;
  deleteSketch?(id: string): void;
  /** The card's part for a sketch: Make it an element, Delete sketch. */
  sketchCard?(id: string): HTMLElement | null;
  /** The card's part for a Pin's element on a board: Link to… and its offer. */
  linkCard?(pinId: string, el: string): HTMLElement | null;
  /** Links being written: the two elements of each, drawn hollow between their Pins. */
  pendingLinks?(): readonly { holder: string; other: string }[];
  /** Drawing and changing regions and lines. */
  zones?: MapTool;
  /** There is no list of elements to place: this press stands in the bar in the place of its toggle. */
  pressInstead?: HTMLElement | null;
  /** A name typed for a new sketch element is kept when its field is left (Escape still drops it). */
  keepsTyped?: boolean;
}

export interface MapViewHost {
  /** Null for a map in no world: nothing on it can be opened elsewhere. */
  world: { id: string; name: string } | null;
  waymarkReader: 'member' | 'guest' | 'public';
  writer: AddressWriter;
  measure: boolean;
  infoOf(id: string): ElementInfo;
  pinRow(pinId: string): Row | undefined;
  /** A picture's natural size arrived (or its time limit passed: null), for a Map with no written size. */
  pictureSized(url: string, size: { w: number; h: number } | null): void;
  back(): void;
  /** Where `back` goes, by name (the back control's words); null or absent: "Back". */
  backName?: string | null;
  /** The Maps this one stands in, the outermost first. */
  path?: readonly Step[];
  /** Open another Map of this world: a step of the path, or a place's own map. */
  goIn(mapId: string): void;
  mapName(mapId: string): string;
  /** A picture this page holds, by the name the scene gives it. */
  held?(url: string): HeldPicture | null;
  /** On a page an app holds: where the picture the scene names is had. */
  picture?(url: string): AppPicture | null;
  /** What the bar says is on the map, where it is not the scene's own count. */
  counts?(shown: Scene): string;
  /** The calendar this world's dates are said in, or null; undefined while the page has no world to ask. */
  calendar?(): Promise<CalendarConfig | null> | undefined;
  /** The map's name is changed in place, in the bar. */
  rename?(name: string): void;
  /** Start a new map of a Location on this one. */
  makeMapOf?(location: string): void;
}

export interface MapStatus {
  progress: string | null;
  long: string | null;
  wait: string | null;
  failure: { text: string; retry: () => void } | null;
  /** The map could not be drawn from what was read (a builder error, not a read's): no Try again. */
  drawing: string | null;
  notes: string[];
  /** What a `by-kind` layout map does not place: its own line, never the map's failure (unplaced.ts's words). */
  count: { text: string; cls: string; retry?: () => void } | null;
  /** How the picture was made, for a person who asks: said under the List, never over the map. */
  about?: string[];
  /** How far the Map's reads have come, for the count line while they have not all landed. */
  read?: ReadSoFar;
}

interface Stats {
  openedAt: number;
  firstPictureDrawMs: number | null;
  frames: number[];
  draws: number[];
}

/** How long a wheel, a key or a button waits with no further step before `at` is written. */
const IDLE_MS = 300;
/** Pins this near, centre to centre, stand a cluster: two radii, and a dot's width of ground between the rims. */
const DOT_WIDTH = 2 * PIN_R;
const CLUSTER_PX = DOT_WIDTH + DOT_WIDTH;

/** How long the 3D view's code may take to arrive before the map stays flat and says so. */
export const IMPORT_LIMIT_MS = 20_000;

type State3D = 'off' | 'loading' | 'on' | 'failed';

const GROUND_REFUSED = "The ground's picture cannot be drawn in 3D (its host does not allow it); Flat draws it.";

/**
 * The 3D module, imported once per page. A failed import stays failed for the page's life (both
 * engines keep it in their module map, and after a deploy the old chunk's name is gone anyway), so
 * Try again under a failed import reloads the page; a limit passed with the import still in flight
 * waits on that same import again.
 */
let module3d: { p: Promise<typeof import('../view/three3d')>; failed: boolean } | null = null;

function load3d(limitMs: number): Promise<typeof import('../view/three3d')> {
  if (!module3d) {
    const held: { p: Promise<typeof import('../view/three3d')>; failed: boolean } = { p: import('../view/three3d'), failed: false };
    held.p.catch(() => {
      held.failed = true;
    });
    module3d = held;
  }
  const p = module3d.p;
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('time limit')), limitMs);
    p.then((m) => { clearTimeout(t); res(m); }, (e) => { clearTimeout(t); rej(e); });
  });
}

/** The person has turned, zoomed or moved a 3D view on this page: how it is done is said no more, on any map, until a reload. */
let moved3dOnce = false;

/** The page asks something over the map: whether to leave, or the PIN. */
function questionOpen(): boolean {
  return !!document.querySelector('dialog[open]') || !!document.activeElement?.closest('.pin-ask');
}

/** Focus in a field a person types in: their keys are their own (Backspace, Ctrl+Z). */
function inTextField(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  if (el instanceof HTMLInputElement) return !['button', 'checkbox', 'radio', 'submit', 'reset', 'range', 'color', 'file', 'image'].includes(el.type);
  return (el as HTMLElement).isContentEditable === true;
}

/**
 * After a double press on the canvas has opened another map: the click it still leaves behind would land
 * on whatever stands there on the new page, so it is let go. (A button's is let go by ui/second-half.ts.)
 */
function dropClickAt(x: number, y: number): void {
  const drop = (e: MouseEvent) => {
    if (Math.hypot(e.clientX - x, e.clientY - y) > DOUBLE_PX) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  for (const type of ['pointerdown', 'click'] as const) {
    window.addEventListener(type, drop, true);
    setTimeout(() => window.removeEventListener(type, drop, true), DOUBLE_MS);
  }
}

/** Said once on a device, over the first map that has such places. */
const GO_IN_LINE = 'A Location with a Map of its own opens on a double press.';
/** Under the pointer, after the name of a place that has a map of its own. */
const GO_IN_TIP = ' · go in';

function firstItem(s: Scene, ids: ReadonlySet<string>): Item | undefined {
  for (const id of ids) {
    const it = s.byId.get(id);
    if (it) return it;
  }
  return undefined;
}

/** The dates of what is on the map: its Pins' and its regions' and lines'. */
function spansOf(s: Scene): Span[] {
  return s.items.flatMap((it) => ((it.kind === 'pin' || it.kind === 'zone') && it.span && isDated(it.span) ? [it.span] : []));
}

function p95(list: readonly number[]): number | null {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))];
}

function p50(list: readonly number[]): number | null {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

export class MapView implements ModeHost {
  readonly root: HTMLElement;
  private canvas: HTMLCanvasElement;
  private renderer: Renderer;
  private theme: Theme;
  /** What is drawn: everything on the map, or what of it is there at the date chosen. */
  scene: Scene | null = null;
  /** Everything on the map, whatever the date: what its card, its links and its place are read from. */
  whole: Scene | null = null;
  camera: Camera | null = null;
  private view: View = { w: 1, h: 1 };
  private dpr = 1;
  /** The camera was fitted (or set from the address, or by the person) and stays where it is. */
  private settled = false;
  private personMoved = false;
  selection = new Set<string>();
  hover: string | null = null;
  /** The Pin or sketch a finger has lifted. */
  private lifted: string | null = null;
  marked = new Set<string>();
  private many: string[] = [];
  hidden = new Set<ItemKind>();
  labels: Placed[] = [];
  readonly pictures = new Map<string, Picture>();
  private linesOn: boolean;
  private focus: string | null;
  private focusDone = false;
  private at: At | null;
  /**
   * An unsaved picture (the world laid out in 3D): no positions in the card and the List (its units
   * mean nothing), and its counts are elements and link lines (it has no Pins or Zones of its own).
   */
  private unsaved: boolean;

  /** The List names a layout as its head does ("About this layout"); a pictured map or a plan stays a map. */
  private get layoutWords(): boolean {
    return this.unsaved || this.reading.kind === 'layout' || this.reading.kind === 'layout3d';
  }
  private modes = makeModes();
  private mode: ModeName = 'look';
  /** The tool in hand: it has the pointer, the keys, the line over the map and, for its form, the side card. */
  tool: MapTool | null = null;
  spaceHeld = false;
  /** The names of regions and lines, placed when the map rests; off with one press. */
  zoneNames: ZoneName[] = [];
  private namesOn = true;
  private namesBtn: HTMLButtonElement;
  private spots = new SpotCache();
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch: { d: number; mx: number; my: number; cam: Camera } | null = null;
  private twoFinger = false;
  private frameReq = 0;
  private restTimer = 0;
  private lastMove = 0;
  private lastFrameAt = 0;
  private listOpen = false;
  /** The subtitle under the map's name (its kind, and for a 3D layout how it is drawn now). */
  private kindEl!: HTMLElement;
  /** Take off this map asked about: the Pins its confirm names, until it is answered or the selection changes. */
  private offAsk: string[] | null = null;
  /** Where the ask came from: Cancel gives the keyboard back there (the map after Delete, else the card's press). */
  private offFrom: 'map' | 'press' = 'press';
  /** A sketch just made an element: the keyboard goes to its card's Link to once that can be pressed. */
  private focusLinkTo = false;
  /** A Pin item to select once the scene draws it (a sketch just made an element). */
  private selectOnDraw: string | null = null;
  /** The sketch rows the List drew last, so a sketch's change draws the List again only when its rows change. */
  private listSketchKey = '';
  /** The last press on the map: on a place that has a map of its own, a second goes in. */
  private double = new DoublePress();
  /** The press now down began as the second half of a double press on a place. */
  private maySecond = false;
  /** A card opened to be read after an element was chosen: the press that closes it places nothing. */
  private cardOverChoice = false;
  /** Presses begun on the flat canvas: a double-click counts only when both its presses began here. */
  private downs = 0;
  /** When a double press last went to a place: the browser's own double-click then asks nothing more. */
  private wentIn = -Infinity;
  /** The board on this Map, for a writer; null for every other reader and kind. */
  private board: BoardHooks | null = null;
  private boardBtn: HTMLButtonElement | null = null;
  boardOpen = false;
  /** A Pin being dragged on the board: where it started, and where the pointer went down. */
  private grabbed: { item: string; pin: string; from: { x: number; y: number }; down: [number, number]; seen: number | null } | null = null;
  /** Pin items drawn elsewhere for now (the one being dragged). */
  private moves = new Map<string, [number, number]>();
  /** The sketch selected (a sketch is no scene item: the board keeps it in page memory). */
  sketchSelected: string | null = null;
  /**
   * The sketch selected by its own making, until the person presses anything else or selects it again:
   * Backspace (a Mac's delete key) takes a sketch only when a press selected it, never one just named.
   */
  private sketchJustMade: string | null = null;
  /** A sketch being dragged: where it started, where the pointer went down, where it is drawn now. */
  private sketchGrab: { id: string; from: { x: number; y: number }; down: [number, number]; at: [number, number] | null } | null = null;
  /** The name field of a sketch being made, open at a point of the frame. */
  private sketchAsk: HTMLElement | null = null;
  private status: MapStatus = { progress: null, long: null, wait: null, failure: null, drawing: null, notes: [], count: null };
  private els: {
    title: HTMLElement;
    head: HTMLElement;
    /** The row under the map's name: what it holds, and on a board that it saves. */
    quiet: HTMLElement;
    counts: HTMLElement;
    extra: HTMLElement;
    /** The tool's one line, while one is in hand. */
    toolLine: HTMLElement;
    lines: HTMLElement;
    linesBtn: HTMLButtonElement;
    listBtn: HTMLButtonElement;
    panel: HTMLElement;
    card: HTMLElement;
    list: HTMLElement;
    tip: HTMLElement;
    readout: HTMLElement | null;
    lost: HTMLElement;
    tools: HTMLElement;
  };
  /** The line of time under the map: there while something on the map has a date. */
  readonly time: TimeBar;
  /** The date's place among the marks as the map was last drawn: between two marks nothing changes. */
  private drawnAt = 'all';
  /** What has just begun, while play stays at its date. */
  lit = new Set<string>();
  private calendar: CalendarConfig | null = null;
  private calendarAsked = false;
  /** On the card of what is not there at this date: when it is. */
  private readonly whenLine = h('p', { class: 'when note', role: 'status' });
  /** Scenes handed to this view: a walk checks that a camera move derives nothing. */
  sceneCount = 0;
  /** The element view's centring is done (it waits for the frame, like the fit). */
  private centred = false;
  /** On a phone, the element view's card opens as a one-line peek; Details opens the sheet. */
  peek = false;
  /**
   * The selected Pin is kept clear of the overlays until the person moves the camera: a status
   * line or the element head growing moves the camera again (never written to the address).
   */
  private holdClear = false;
  /**
   * The element view's own selection, untouched since it opened: a resize decides its card again as
   * at open (a peek on a phone, the whole card at a desk). A press, Details or a move ends it.
   */
  private focusHeld = false;
  /** The whole card was opened from the peek by Details: its Close folds back to the peek. */
  private fromPeek = false;
  private disposers: (() => void)[] = [];
  private waymarks: (() => void)[] = [];
  readonly stats: Stats = { openedAt: performance.now(), firstPictureDrawMs: null, frames: [], draws: [] };

  // ---- the 3D view (a layout map with a depth)
  /** The 3D surface while it is on; null flat. */
  private surface: Surface3D | null = null;
  state3d: State3D = 'off';
  /** Each start of the 3D view takes a ticket; a late import or a start for a view since left draws nothing. */
  private ticket3d = 0;
  /** The 3D view's own line: loading, how to move, or why it is flat (with its button). */
  private line3d: { text: string; cls: string; retry: string | null; how?: 'again' | 'reload' } | null = null;
  /** Lines only the 3D view says (the ground's picture it cannot draw). */
  private notes3d: string[] = [];
  /** The person moved the 3D camera: a new list or a resize no longer fits it. */
  private moved3d = false;
  /** The page placed the 3D camera on purpose: no later fit undoes it. */
  private placed3d = false;
  /** The page is moving the 3D camera (a fit, the element view's centring, keeping the selection clear). */
  private pageMove = false;
  private centred3d = false;
  private down3d = new Map<number, { x: number; y: number; far: boolean }>();
  private multi3d = false;
  private labelBox: HTMLElement;
  private viewBtn: HTMLButtonElement | null = null;
  private destroyed = false;
  /** How many 3D surfaces this view made, for a walk to read (one context at a time). */
  surfacesMade = 0;
  /** The selection the 3D labels were last placed for (a selected Pin is drawn larger, so its name moves out). */
  private labelSel = '';

  constructor(
    private host: MapViewHost,
    parent: HTMLElement,
    public reading: MapReading,
    public ground: MapReading | null,
    opts: { at: At | null; element: string | null; flat?: boolean; unsaved?: boolean; arrives?: boolean },
  ) {
    this.at = opts.at;
    this.unsaved = opts.unsaved === true;
    this.focus = opts.element;
    this.linesOn = false;
    this.hidden.add('line');

    this.canvas = h('canvas', { class: 'surface surface-flat', tabindex: '0', role: 'img', 'aria-label': `The map ${reading.name}. The List button lists what it places.` });
    this.renderer = new Renderer(this.canvas);
    this.theme = readTheme(document.documentElement);

    const back = backButton(host.backName ?? null, () => this.host.back());
    const title = h('h1', { class: 'map-name', title: reading.name }, host.rename ? this.nameField(reading.name) : reading.name);
    const kind = h('span', { class: 'kind' }, reading.words);
    this.kindEl = kind;
    // The toolbar's toggles say their state (aria-pressed, and the pressed look): their words stay the same.
    const listBtn = button('List', () => this.toggleList(), { class: 'toggle list-toggle', 'aria-pressed': 'false', 'aria-controls': 'panel' });
    const linesBtn = button('Links', () => this.toggleLines(), { class: 'switch lines-toggle', 'aria-pressed': 'false' });
    this.viewBtn = reading.kind === 'layout3d' ? button('Flat', () => this.toggleView(), { class: 'view-toggle' }) : null;
    const counts = h('p', { class: 'counts', 'aria-live': 'polite' });
    const quiet = h('div', { class: 'quiet-row' }, counts);
    const extra = h('div', { class: 'extra' });
    const lines = h('div', { class: 'status', 'aria-live': 'polite' });
    this.namesBtn = button(NAMES_TOGGLE, () => this.toggleNames(), { class: 'switch names-toggle', 'aria-pressed': 'true', hidden: true });
    const toolLine = h('div', { class: 'tool-row', hidden: true });
    // On a phone the bar keeps to one row: the press for the names stands at the head of the List.
    const tools = h('div', { class: 'tools' }, this.viewBtn, listBtn, linesBtn, isPhone() ? null : this.namesBtn);
    const head = h('div', { class: 'top' }, h('div', { class: 'bar' }, back, h('div', { class: 'titles' }, this.pathRow(), title, kind), tools, quiet), toolLine, extra, lines);
    const card = h('section', { class: 'card', 'aria-label': 'Selected' });
    const list = h('section', { class: 'maplist', 'aria-label': 'What this map places', hidden: true });
    const panel = h('aside', { class: 'panel', id: 'panel', hidden: true }, card, list);
    const tip = h('div', { class: 'tip', role: 'tooltip', hidden: true });
    const zoom = h('div', { class: 'zoom' },
      button('+', (e) => this.zoomed(e, () => this.zoomButton(1.6)), { 'aria-label': 'Zoom in' }),
      button('−', (e) => this.zoomed(e, () => this.zoomButton(1 / 1.6)), { 'aria-label': 'Zoom out' }),
      button('Fit', (e) => this.zoomed(e, () => this.fitButton()), { 'aria-label': 'Fit the map' }));
    const lost = h('div', { class: 'lost', hidden: true }, 'The drawing was lost by the browser. It is drawn again when the browser gives it back.');
    const readout = host.measure ? h('div', { class: 'readout', 'aria-live': 'off' }) : null;
    // The 3D view's labels: text nodes over its canvas (the list view is what a screen reader reads).
    this.labelBox = h('div', { class: 'labels3d', 'aria-hidden': 'true', hidden: true });
    this.time = new TimeBar({ moved: (_, playing) => this.dateMoved(playing), say: (d) => this.sayDate(d), dates: (marks, range) => datesToMeasure(this.calendar, marks, range), sized: (rows) => this.root.style.setProperty('--time-rows', String(rows)) });
    this.root = h('div', { class: `mapview${this.unsaved ? ' unsaved' : ''}${opts.arrives ? ' arriving' : ''}` }, this.canvas, this.labelBox, head, zoom, this.time.el, panel, tip, lost, readout);
    this.els = { title, head, quiet, counts, extra, toolLine, lines, linesBtn, listBtn, panel, card, list, tip, readout, lost, tools };
    parent.append(this.root);
    this.foldPath();
    this.listen();
    this.resize();
    if (reading.kind === 'layout3d' && !opts.flat) void this.start3d();
    this.syncViewBtn();
    this.renderStatus();
  }

  /** A path longer than its room keeps its first map and its last, the ones between behind one "…". */
  private foldPath(): void {
    const row = this.root.querySelector<HTMLElement>('.path');
    if (!row?.querySelector('.path-more')) return;
    const ro = new ResizeObserver(() => {
      if (row.classList.contains('opened')) return;
      row.classList.remove('folded');
      row.classList.toggle('folded', row.scrollWidth > row.clientWidth + 1);
    });
    // The room, not the path: what the path shows never changes what is watched.
    ro.observe(row.parentElement!);
    this.disposers.push(() => ro.disconnect());
  }

  // ---- 3D: started, failed, left

  get is3d(): boolean {
    return this.state3d === 'on' && this.surface !== null;
  }

  private frame3(): { groundZ: number; depth: number; stems: boolean } {
    return { groundZ: this.reading.groundZ, depth: this.reading.depth ?? 0, stems: this.reading.layout !== LAYOUT_METHOD };
  }

  private async start3d(): Promise<void> {
    const ticket = ++this.ticket3d;
    this.state3d = 'loading';
    this.line3d = { text: 'The 3D view is loading; drawn flat until it arrives.', cls: 'progress', retry: null };
    this.syncViewBtn();
    this.renderStatus();
    let mod: typeof import('../view/three3d');
    try {
      mod = await load3d(IMPORT_LIMIT_MS);
    } catch {
      if (ticket !== this.ticket3d || this.destroyed) return;
      // A failed import stays failed in this page: only a reload fetches it again. A limit passed
      // with the import still in flight waits on that same import.
      if (module3d?.failed) this.fail3d('The 3D view did not load; drawn flat. Try again reloads the page.', 'Try again', 'reload');
      else this.fail3d('The 3D view is taking too long to load; drawn flat.', 'Try again', 'again');
      return;
    }
    // 3D takes over only when no pointer is down on the flat map (a drag is never cut in two).
    while (this.pointers.size && ticket === this.ticket3d && !this.destroyed) await new Promise((r) => setTimeout(r, 50));
    if (ticket !== this.ticket3d || this.destroyed) return;
    let surface: Surface3D;
    try {
      surface = new mod.Surface3D(
        this.root,
        `The map ${this.reading.name} in 3D. The List button lists what it places.`,
        () => ticket === this.ticket3d && this.cameraMoved3d(),
        () => ticket === this.ticket3d && this.fail3d('The browser took the 3D view away; drawn flat.', 'Try 3D again', 'again'),
      );
    } catch (err) {
      console.error(err);
      this.fail3d('This browser could not start the 3D view; drawn flat.', 'Try 3D again', 'again');
      return;
    }
    surface.onGroundRefused = () => ticket === this.ticket3d && this.groundRefused();
    this.surfacesMade++;
    this.surface = surface;
    this.state3d = 'on';
    // The Pins as their types' icons, from 16 px wide; a browser that cannot draw them keeps the dots.
    surface.look(true, ICON_AT);
    this.moved3d = false;
    this.placed3d = false;
    this.centred3d = false;
    // A flat gesture's `at`, pending or already written while the code loaded, dies with the flat
    // view it described (the 3D camera is never in the address).
    this.host.writer.cancelPending();
    if (this.host.writer.current().at) this.host.writer.setView(this.reading.id, false);
    this.line3d = moved3dOnce ? null : { text: isPhone() ? 'In 3D: one finger turns, two fingers zoom and move.' : 'In 3D: drag to turn, the wheel or two fingers to zoom, right- or middle-drag to move.', cls: 'note', retry: null };
    this.root.classList.add('in-3d');
    this.labelBox.hidden = false;
    const hadFocus = document.activeElement === this.canvas;
    this.listen3d(surface);
    surface.resize(this.view, this.dpr);
    if (this.scene) surface.setScene(this.scene, this.frame3());
    this.fit3d();
    this.centre3d();
    if (hadFocus) surface.canvas.focus({ preventScroll: true });
    this.syncViewBtn();
    this.renderStatus();
    this.clearPending = this.selection.size > 0;
    this.keepClear();
    this.scheduleRest(0);
    this.invalidate();
  }

  /** The 3D view is let go: its surface disposed, its context lost on purpose. */
  private stop3d(): void {
    this.ticket3d++;
    const hadFocus = !!this.surface && document.activeElement === this.surface.canvas;
    this.surface?.dispose();
    this.surface = null;
    this.down3d.clear();
    this.notes3d = [];
    this.root.classList.remove('in-3d');
    this.labelBox.hidden = true;
    clear(this.labelBox);
    if (hadFocus) this.canvas.focus({ preventScroll: true });
  }

  /** The ground's picture came without CORS: WebGL may not read it, so the plane stays blank and says so. */
  private groundRefused(): void {
    if (this.notes3d.includes(GROUND_REFUSED)) return;
    this.notes3d.push(GROUND_REFUSED);
    this.renderStatus();
  }

  /** Drawn flat, with the line saying why and a button: try 3D again in place, or reload the page. */
  private fail3d(text: string, retry: string, how: 'again' | 'reload'): void {
    this.stop3d();
    this.state3d = 'failed';
    this.line3d = { text, cls: 'failure', retry, how };
    this.labels = [];
    this.syncViewBtn();
    this.renderStatus();
    this.scheduleRest(0);
    this.invalidate();
  }

  /** The bar's Flat or 3D: the same selection, card and list; the address says `view=flat` or not. */
  private toggleView(): void {
    if (this.state3d === 'on' || this.state3d === 'loading') {
      this.stop3d();
      this.state3d = 'off';
      this.line3d = null;
      this.labels = [];
      this.host.writer.setView(this.reading.id, true);
      // Flat fits: the address now holds no `at`, so the screen agrees with it.
      if (this.scene) {
        this.camera = this.fitCam(this.scene.frame.w, this.scene.frame.h);
        this.settled = true;
      }
      this.syncViewBtn();
      this.renderStatus();
      this.clearPending = this.selection.size > 0;
      this.keepClear();
      this.scheduleRest(0);
      this.invalidate();
    } else {
      this.host.writer.setView(this.reading.id, false);
      void this.start3d();
    }
  }

  private syncViewBtn(): void {
    const b = this.viewBtn;
    if (!b) return;
    const flatNext = this.state3d === 'on' || this.state3d === 'loading';
    b.textContent = flatNext ? 'Flat' : '3D';
    b.setAttribute('aria-label', flatNext ? 'Draw this map flat' : 'Draw this map in 3D');
    this.syncNamesBtn();
    // The subtitle says how the map is drawn now: "a layout · 3D", or "a layout · flat".
    this.kindEl.textContent = kindWordsNow(this.reading.words, flatNext);
  }

  /**
   * The 3D camera fits the frame as the list grows, until the person moves it or the page placed it
   * on purpose (the element view's centring, a List row, keeping the selection clear): a later list
   * or a resize never undoes a placement, as the flat camera's `settled` holds.
   */
  private fit3d(): void {
    if (!this.surface || this.moved3d || this.placed3d) return;
    this.pageMove = true;
    this.surface.fit(this.topInset());
    this.pageMove = false;
  }

  /** The frame is final: written, the picture's, or the list complete (a stand-in frame still moves). */
  private frameFinal(): boolean {
    const s = this.scene;
    return !!s && (s.frame.from === 'written' || s.frame.from === 'picture' || s.complete);
  }

  /**
   * The page moves the 3D camera on purpose: never written, and once the frame is final no later fit
   * undoes it (a placement on a stand-in frame lets the fit that brings the real frame still run).
   */
  private place3d(move: (sf: Surface3D) => void): void {
    if (!this.surface) return;
    this.pageMove = true;
    move(this.surface);
    this.pageMove = false;
    if (this.frameFinal()) this.placed3d = true;
  }

  /** The element view in 3D: its first Pin at the centre, once the frame is final, unless the person moved first. */
  private centre3d(): void {
    const s = this.whole;
    if (!this.surface || !s || !this.focus || this.centred3d || this.moved3d || !this.frameFinal()) return;
    const pin = (s.byElement.get(this.focus) ?? []).map((id) => s.byId.get(id)).find((it): it is PinItem => it?.kind === 'pin');
    if (!pin) return;
    this.place3d((sf) => sf.centreOn(pin.x, pin.y, pin.z));
    this.centred3d = true;
  }

  /** The 3D camera moved: by the person (labels wait for it to rest), or by the page. */
  private cameraMoved3d(): void {
    if (this.pageMove) {
      this.scheduleRest(0);
      this.invalidate();
      return;
    }
    this.moved3d = true;
    if (!moved3dOnce) {
      moved3dOnce = true;
      if (this.line3d?.cls === 'note') this.line3d = null;
      this.renderStatus();
    }
    this.lastMove = performance.now();
    this.holdClear = false;
    this.focusHeld = false;
    if (this.labels.length) {
      this.labels = [];
      this.renderLabels3d();
    }
    this.scheduleRest(160);
    this.invalidate();
  }

  private listen3d(surface: Surface3D): void {
    const c = surface.canvas;
    ownDrags(c);
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) => c.addEventListener(type, fn);
    on('pointerdown', (e) => {
      this.els.tip.hidden = true;
      if (e.isPrimary) {
        this.down3d.clear();
        this.multi3d = false;
      }
      this.down3d.set(e.pointerId, { x: e.clientX, y: e.clientY, far: false });
      if (this.down3d.size > 1) this.multi3d = true;
    });
    on('pointermove', (e) => {
      const d = this.down3d.get(e.pointerId);
      if (d) {
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > SLOP) d.far = true;
      } else if (e.pointerType === 'mouse' && e.buttons === 0) this.hoverAt(e);
    });
    const end = (e: PointerEvent) => {
      const d = this.down3d.get(e.pointerId);
      if (!d) return;
      this.down3d.delete(e.pointerId);
      // A press is one pointer that went down and up in place; a turn, a pinch or a cancel selects nothing.
      if (e.type === 'pointerup' && !d.far && !this.multi3d && e.button === 0) this.press(e.clientX, e.clientY, e.pointerType !== 'mouse', true, e.timeStamp);
      if (!this.down3d.size) this.multi3d = false;
    };
    on('pointerup', end);
    on('pointercancel', end);
    on('pointerleave', (e) => {
      if (e.pointerType === 'mouse' && this.hover) {
        this.hover = null;
        this.els.tip.hidden = true;
        this.invalidate();
      }
    });
    on('keydown', (e) => {
      const k = e.key;
      const step = 0.12;
      if (k === '+' || k === '=') this.zoomButton(1.4);
      else if (k === '-' || k === '_') this.zoomButton(1 / 1.4);
      else if (k === '0') this.fitButton();
      else if (k === 'ArrowLeft') surface.turn(-step, 0);
      else if (k === 'ArrowRight') surface.turn(step, 0);
      else if (k === 'ArrowUp') surface.turn(0, -step);
      else if (k === 'ArrowDown') surface.turn(0, step);
      else if (k === 'Escape') this.clearSelection();
      else return;
      e.preventDefault();
    });
  }

  /** The 3D view's placed labels, as text beside their anchors' projected points. */
  private renderLabels3d(): void {
    const box = this.labelBox;
    clear(box);
    const s = this.scene;
    if (!this.is3d || !s || this.hidden.has('label')) return;
    // A selected Pin's focus: the names of the points it does not reach dim with their points.
    const focus = this.hidden.has('pin') ? null : focusOf(s, this.selection);
    for (const l of this.labels) {
      const on = this.hover === l.anchor || this.selection.has(l.anchor);
      const dim = !!focus && !on && !focus.near.has(l.anchor);
      const span = h('span', { class: `label3d ${l.side}${on ? ' on' : ''}${dim ? ' dim' : ''}` }, l.text);
      span.style.left = `${l.rect[0] + 3}px`;
      span.style.top = `${(l.rect[1] + l.rect[3]) / 2}px`;
      box.append(span);
    }
  }

  // ---- the board

  // ---- the map's name, changed in place

  private nameInput: HTMLInputElement | null = null;
  private nameWas = '';

  private nameField(name: string): HTMLElement {
    const i = h('input', { type: 'text', class: 'map-name-edit', autocomplete: 'off', spellcheck: 'false', maxlength: '255', 'aria-label': MAP_NAME_LABEL, size: '1' });
    this.nameInput = i;
    this.showName(name);
    const box = h('span', { class: 'name-grow' }, i);
    i.addEventListener('input', () => this.fitName());
    i.addEventListener('change', () => this.keepName());
    i.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        this.keepName();
        this.focusMap();
      } else if (e.key === 'Escape') {
        // Escape gives back the name it had.
        e.preventDefault();
        e.stopPropagation();
        this.showName(this.nameWas);
        this.focusMap();
      }
    });
    this.fitName();
    return box;
  }

  /** The field is as wide as its name: the same words stand unseen under it. */
  private fitName(): void {
    this.nameInput?.parentElement?.setAttribute('data-name', this.nameInput.value);
  }

  private showName(name: string): void {
    this.nameWas = name;
    if (this.nameInput) this.nameInput.value = name;
    this.fitName();
  }

  /** What was typed is the name; an empty one gives the old name back. */
  private keepName(): void {
    const i = this.nameInput;
    if (!i) return;
    const name = i.value.trim();
    if (!name || name === this.nameWas) return this.showName(this.nameWas);
    this.nameWas = name;
    this.host.rename?.(name);
  }

  /** The map has another name now (it was undone). A name being typed is left alone. */
  setName(name: string): void {
    if (name === this.nameWas || !this.nameInput) return;
    this.showName(name);
  }

  /** Something typed over the map is not left yet: the map's name, or a new sketch element's. */
  typing(): boolean {
    const n = this.nameInput?.value.trim();
    return (!!n && n !== this.nameWas) || !!this.sketchAsk?.querySelector('input')?.value.trim();
  }

  /** Each such field is left now, and what was typed in it kept. */
  leaveFields(): void {
    this.keepName();
    if (this.board?.keepsTyped) this.leaveSketchAsk?.();
  }

  /**
   * The same map, saved: its rows are a world's from here on. The view stays as it is, camera, selection and
   * picture; its host, its reading and the way it is named change, and its board is let go for the next.
   */
  becomes(host: MapViewHost, reading: MapReading): void {
    const { picture: was } = this.reading;
    this.host = host;
    this.reading = reading;
    this.calendarAsked = false;
    // The picture on screen is the one that was sent: it is drawn on, under its address in the world.
    const pic = was ? this.pictures.get(was) : undefined;
    if (was && pic && reading.picture) {
      this.pictures.delete(was);
      this.pictures.set(reading.picture, pic);
    }
    this.listWas = this.boardOpen;
    this.boardOpen = false;
    this.dropBoard();
    // Nothing fits the map anew: it stays where it is.
    this.boardActed();
    this.fitted = null;
    this.nameInput = null;
    clear(this.els.title);
    this.els.title.append(reading.name);
    this.els.title.title = reading.name;
    const path = this.pathRow();
    if (path) this.els.title.before(path);
    this.foldPath();
    const back = backButton(host.backName ?? null, () => this.host.back());
    this.root.querySelector('.bar .back')?.replaceWith(back);
    // A sketch element is an element now, and its Pin has the id it had.
    if (this.sketchSelected) {
      this.selection = new Set([`pin:${this.sketchSelected}`]);
      this.sketchSelected = null;
    }
  }

  /**
   * The same map, read again: the next scene handed in is of newer rows. What the person set stays: the camera,
   * flat or 3D, the names, the links, the date and what is selected. A picture that is still the one is kept.
   */
  reads(host: MapViewHost, reading: MapReading, ground: MapReading | null): void {
    const was = { host: this.host, reading: this.reading };
    this.host = host;
    this.reading = reading;
    this.ground = ground;
    this.calendarAsked = false;
    this.readAgain = true;
    for (const [url, pic] of this.pictures) {
      if ((url === reading.picture || url === ground?.picture) && !pic.isOld(host.picture?.(url) ?? null)) continue;
      this.pictures.delete(url);
      pic.close();
    }
    if (reading.name !== was.reading.name) {
      this.els.title.textContent = this.els.title.title = reading.name;
      this.canvas.setAttribute('aria-label', `The map ${reading.name}. The List button lists what it places.`);
    }
    if (reading.words !== was.reading.words) this.kindEl.textContent = reading.words;
    this.syncViewBtn();
    if (JSON.stringify(host.path ?? []) !== JSON.stringify(was.host.path ?? [])) {
      this.root.querySelector('.path')?.remove();
      const path = this.pathRow();
      if (path) this.els.title.before(path);
      this.foldPath();
    }
    if (host.backName !== was.host.backName) this.root.querySelector('.bar .back')?.replaceWith(backButton(host.backName ?? null, () => this.host.back()));
  }

  /** The next scene is of the map read again: what a press listed and is gone leaves the list. */
  private readAgain = false;

  /** Whether the list of elements was open when the board was swapped: the next one's stands as it did. */
  private listWas: boolean | null = null;

  // ---- the moment it is saved

  /** The Pins that fill, and since when; null outside that moment, and where less motion is asked for. */
  private filling: { pins: readonly string[]; from: number } | null = null;
  private momentTimer = 0;

  /**
   * The map is in its world a moment ago: the points that were sketch elements fill one after the other, and the
   * words stand beside the map's name with a tick for as long. Only drawing: every press is taken meanwhile.
   */
  savedJustNow(words: string, pins: readonly string[]): void {
    clearTimeout(this.momentTimer);
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) this.filling = { pins: pins.map((id) => `pin:${id}`), from: performance.now() };
    const was = this.kindEl.textContent;
    clear(this.kindEl);
    this.kindEl.append(h('span', { 'aria-hidden': 'true' }, '\u2713 '), words);
    this.kindEl.title = words;
    this.root.classList.add('just-saved');
    this.momentTimer = window.setTimeout(() => {
      this.filling = null;
      this.root.classList.remove('just-saved');
      this.kindEl.textContent = was;
      this.kindEl.removeAttribute('title');
      this.invalidate();
    }, MOMENT_MS);
    this.invalidate();
  }

  /** The points not filled yet, as drawn now. */
  get hollowNow(): string[] {
    return this.filling ? stillHollow(this.filling.pins, performance.now() - this.filling.from) : [];
  }

  /** The board's parts leave the bar and the panel. */
  private dropBoard(): void {
    const b = this.board;
    if (!b) return;
    this.closeSketchAsk();
    b.zones?.leaveCard();
    for (const el of [this.boardBtn, b.pressInstead, b.zones?.press, b.zones?.menu, b.list, b.bar, b.quiet]) el?.remove();
    this.board = null;
    this.boardBtn = null;
  }

  /** A board on this Map: its bar under the map's bar, its list in the panel, the toggle in the tools. */
  setBoard(hooks: BoardHooks): void {
    this.board = hooks;
    this.root.classList.add('board');
    this.boardBtn = button(ELEMENTS_TOGGLE, () => this.toggleBoardList(), { class: 'toggle board-toggle', 'aria-pressed': 'false', 'aria-controls': 'board-list' });
    this.els.tools.prepend(this.boardBtn);
    // In no world, nothing on the map is linked to anything.
    this.els.linesBtn.hidden = !!hooks.pressInstead;
    if (hooks.pressInstead) {
      this.boardBtn.before(hooks.pressInstead);
      this.boardBtn.hidden = true;
    }
    // Regions are drawn at a computer: a phone's bar has no such press.
    if (hooks.zones && !isPhone()) {
      (hooks.pressInstead ?? this.boardBtn).before(hooks.zones.press);
      this.root.append(hooks.zones.menu);
    }
    hooks.list.id = 'board-list';
    hooks.list.hidden = true;
    this.els.panel.append(hooks.list);
    this.setExtra(hooks.bar);
    this.els.quiet.append(hooks.quiet);
    // A plan's board shows its links: there they are the drawing.
    if (!this.linesOn && linesOnOpen(this.reading.kind, true)) this.toggleLines();
    // At a desk the list stands open beside the map; on a phone it is a sheet opened by Elements.
    if (!hooks.pressInstead && (this.listWas ?? !isPhone())) this.toggleBoardList(true);
  }

  // ---- the tool in hand (a region being drawn, an outline being changed)

  /** The tool was taken up, put down, or its state changed: the bar, the card and the drawing follow. */
  toolChanged(t: MapTool | null): void {
    const taken = t !== this.tool;
    if (taken) {
      this.modes[this.mode].cancel(this);
      // Nobody draws, or changes an outline, on a map with things out of sight.
      if (t) this.allDates();
      this.tool = t;
      this.mode = t ? 'tool' : 'look';
      this.spaceHeld = false;
      this.root.classList.toggle('tooling', !!t);
      clear(this.els.toolLine);
      if (t) this.els.toolLine.append(t.line);
      this.els.toolLine.hidden = !t;
      this.hover = null;
      this.els.tip.hidden = true;
      this.canvas.style.cursor = '';
      if (t) {
        // Nothing is selected while it is in hand, and nothing chosen waits for a press.
        this.closeSketchAsk();
        this.board?.dropChoice?.();
        this.sketchSelected = null;
        this.selection.clear();
        this.many = [];
        this.offAsk = null;
        this.selectOnDraw = null;
        this.holdClear = false;
      }
    }
    this.root.classList.toggle('naming', !!t?.form);
    this.renderCard();
    this.invalidate();
  }

  focusMap(): void {
    this.canvas.focus({ preventScroll: true });
  }

  /** A pointer's place in the Map's frame. */
  mapAt(e: { clientX: number; clientY: number }): XY | null {
    if (!this.camera) return null;
    const [sx, sy] = this.local(e);
    const [x, y] = toMap(this.camera, this.view, sx, sy);
    return { x, y };
  }

  /** A pointer's place on the canvas, and where a place of the Map stands on it, in CSS pixels. */
  localAt(e: { clientX: number; clientY: number }): [number, number] {
    return this.local(e);
  }

  screenAt(x: number, y: number): [number, number] {
    return this.camera ? toScreen(this.camera, this.view, x, y) : [0, 0];
  }

  /** Screen pixels per Map unit. */
  scaleNow(): number {
    return this.camera?.s ?? 1;
  }

  /** The colour of a region or a line that says nothing of its kind. */
  usualColour(shape: 'polygon' | 'line'): string {
    return shape === 'line' ? this.theme.road : this.theme.zone;
  }

  selectZone(id: string): void {
    const item = `zone:${id}@${this.reading.id}`;
    if (this.whole?.byId.has(item)) this.select([item]);
  }

  /** How many points a region has as it is drawn now. */
  zonePoints(id: string): number | null {
    const it = this.whole?.byId.get(`zone:${id}@${this.reading.id}`);
    return it?.kind === 'zone' ? it.points.length : null;
  }

  // ---- the names of regions and lines

  private toggleNames(): void {
    this.namesOn = !this.namesOn;
    this.namesBtn.setAttribute('aria-pressed', String(this.namesOn));
    this.placeLabelsNow();
  }

  /** The press is there where a name is: a map with a named region or line, drawn flat. */
  private syncNamesBtn(): void {
    this.namesBtn.hidden = this.is3d || !this.whole?.items.some((i) => i.kind === 'zone' && !!i.name);
  }

  // ---- sketches (the board's, in page memory)

  private sketchList(): readonly Sketch[] {
    return this.board?.sketches?.() ?? [];
  }

  /** The sketch nearest a screen point within the pick radius, or null. */
  private sketchAt(sx: number, sy: number, touch: boolean): Sketch | null {
    if (!this.camera || this.is3d) return null;
    const r = touch ? 14 : 8;
    let best: Sketch | null = null;
    let bd = Infinity;
    for (const k of this.sketchList()) {
      const [px, py] = toScreen(this.camera, this.view, k.x, k.y);
      const d = Math.hypot(px - sx, py - sy);
      if (d <= r && d < bd) {
        best = k;
        bd = d;
      }
    }
    return best;
  }

  /**
   * The sketch a press takes, or null: one within the pick radius, unless a Pin's disc is as near or
   * nearer (a press on a Pin still takes the Pin, as it always did; a label over a sketch does not hide it).
   */
  private sketchOver(ids: readonly string[], sx: number, sy: number, touch: boolean): Sketch | null {
    const k = this.sketchAt(sx, sy, touch);
    if (!k || !this.camera || !this.scene) return k;
    const [kx, ky] = toScreen(this.camera, this.view, k.x, k.y);
    const dk = Math.hypot(kx - sx, ky - sy);
    for (const id of ids) {
      const it = this.scene.byId.get(id);
      if (it?.kind !== 'pin') continue;
      const [px, py] = toScreen(this.camera, this.view, it.x, it.y);
      if (Math.hypot(px - sx, py - sy) <= dk) return null;
    }
    return k;
  }

  /** A double-click on empty canvas (no Pin, label or line under it; a Zone counts as empty) asks a sketch's name there. */
  private dblAt(e: MouseEvent): void {
    if (!this.board?.makeSketch || !this.camera || !this.scene || this.is3d || this.tool) return;
    if (this.downs < 2 || e.timeStamp - this.wentIn < DOUBLE_MS) return;
    const [sx, sy] = this.local(e);
    if (this.sketchAt(sx, sy, false)) return;
    const under = this.pickAt(sx, sy, false, true).filter((id) => this.scene?.byId.get(id)?.kind !== 'zone');
    if (under.length) return;
    const [x, y] = toMap(this.camera, this.view, sx, sy);
    const [cx, cy] = clampDrop(x, y, this.scene.frame);
    this.askSketchName(cx, cy);
  }

  /**
   * The name field of a new sketch, at a point of the frame: Enter makes it; Escape, leaving the field
   * or an empty name makes nothing.
   */
  askSketchName(x: number, y: number): void {
    if (!this.board?.makeSketch || !this.camera) return;
    this.allDates();
    this.closeSketchAsk();
    this.boardActed();
    const input = h('input', { id: 'sketch-name', type: 'text', autocomplete: 'off', spellcheck: 'false', 'aria-label': SKETCH_NAME_LABEL, placeholder: SKETCH_NAME_LABEL, maxlength: String(NAME_MAX) });
    const box = h('div', { class: 'sketch-ask' }, input);
    const [px, py] = toScreen(this.camera, this.view, x, y);
    box.style.left = `${Math.max(4, Math.min(this.view.w - 220, px + 10))}px`;
    box.style.top = `${Math.max(4, Math.min(this.view.h - 44, py - 16))}px`;
    let done = false;
    const finish = (make: boolean) => {
      if (done) return;
      done = true;
      const name = input.value.trim();
      this.closeSketchAsk();
      const made = make && name ? this.board?.makeSketch?.(name, x, y) ?? null : null;
      // A sketch just made opens its card at once, as a press on it does; the keyboard goes back to
      // the map, where a press leaves it (Delete then deletes the sketch, as after a press).
      if (made) {
        this.clearPending = true;
        this.selectSketch(made);
        this.sketchJustMade = made;
      }
      this.canvas.focus({ preventScroll: true });
    };
    input.addEventListener('keydown', (e) => {
      if (namesSketch(e)) {
        e.preventDefault();
        finish(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      }
    });
    input.addEventListener('blur', () => finish(!!this.board?.keepsTyped));
    this.leaveSketchAsk = () => finish(true);
    this.sketchAsk = box;
    this.root.append(box);
    input.focus({ preventScroll: true });
  }

  /** The open name field left as Enter leaves it. */
  private leaveSketchAsk: (() => void) | null = null;

  private closeSketchAsk(): void {
    const b = this.sketchAsk;
    this.sketchAsk = null;
    this.leaveSketchAsk = null;
    b?.remove();
  }

  /** A sketch selected by a press (its card shows Make it an element and Delete sketch). */
  selectSketch(id: string | null): void {
    this.sketchSelected = id;
    this.sketchJustMade = null;
    this.offAsk = null;
    this.focusLinkTo = false;
    if (id) {
      this.selection.clear();
      this.many = [];
      this.selectOnDraw = null;
    }
    this.renderCard();
    if (id) this.els.panel.scrollTop = 0;
    this.invalidate();
  }

  /** Select a Pin item once the scene draws it (now, if it already does): a sketch just made an element. */
  selectWhenDrawn(item: string): void {
    if (this.whole?.byId.has(item)) {
      this.select([item]);
      this.focusLinkTo = true;
      return this.renderCard();
    }
    this.selectOnDraw = item;
  }

  toggleBoardList(open = !this.boardOpen): void {
    if (!this.board) return;
    this.boardOpen = open;
    this.boardBtn?.setAttribute('aria-pressed', String(open));
    this.board.list.hidden = !open;
    this.board.listShown?.(open);
    this.showPanel();
    this.refitUntouched();
  }

  /** A board act: the camera is the person's now, so nothing refits it. */
  boardActed(): void {
    this.personMoved = true;
    this.settled = true;
  }

  /** The Map point under a client point, or null before the camera. */
  mapPointAt(cx: number, cy: number): [number, number] | null {
    if (!this.camera) return null;
    const r = this.canvas.getBoundingClientRect();
    if (cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) return null;
    const [sx, sy] = this.local({ clientX: cx, clientY: cy });
    return toMap(this.camera, this.view, sx, sy);
  }

  /** Whether a client point is over the map drawn, not over its bar, its card or its list. */
  overMap(cx: number, cy: number): boolean {
    const at = document.elementFromPoint(cx, cy);
    return at === this.canvas;
  }

  /** The centre of the part of the map the bar and the panel leave free, in the Map's frame. */
  freeCentre(): { x: number; y: number } | null {
    if (!this.camera) return null;
    const root = this.root.getBoundingClientRect();
    const top = this.els.head.getBoundingClientRect().bottom - root.top;
    let right = this.view.w;
    let bottom = this.view.h;
    if (!this.els.panel.hidden) {
      const p = this.els.panel.getBoundingClientRect();
      if (p.top - root.top > this.view.h * 0.3) bottom = p.top - root.top;
      else right = p.left - root.left;
    }
    bottom = Math.min(bottom, this.view.h - this.timeInset());
    // The middle of the part of the plan in that free part (a phone's open sheet covers its lower half),
    // a Pin's radius in from the plan's edge: never on the edge, never off the plan.
    const f = this.scene?.frame;
    const free = [0, Math.max(0, top), Math.max(0, right), bottom];
    let sx = free[2] / 2;
    let sy = (free[1] + free[3]) / 2;
    if (f) {
      const a = toScreen(this.camera, this.view, 0, 0);
      const b = toScreen(this.camera, this.view, f.w, f.h);
      [sx, sy] = visibleMiddle(free, [a[0], a[1], b[0], b[1]], PIN_R + 4);
    }
    const [x, y] = toMap(this.camera, this.view, sx, sy);
    return { x, y };
  }

  /** A Pin's drawn diameter in map units, at the camera now. */
  pinStep(): number {
    return this.camera ? (2 * PIN_R + 2) / this.camera.s : 10;
  }

  /**
   * Place's step in map units: a Pin's diameter now, and at least TOUCH_GAP_PX on screen at the
   * board's fit, so two Pins placed side by side each take a finger's press of their own there.
   */
  placeStep(): number {
    const f = this.scene?.frame;
    const fit = f ? this.fitCam(f.w, f.h, false).s : 0;
    return Math.max(this.pinStep(), fit > 0 ? TOUCH_GAP_PX / fit : 0);
  }

  /** The board's state changed (a write queued or answered): the card and the drawing follow. */
  boardChanged(): void {
    this.renderCard();
    if (this.listOpen && this.listSketchKey !== this.sketchRowsKey()) this.renderList();
    this.invalidate();
  }

  /** The sketch rows the List would draw now, as one string (their ids, names and places). */
  private sketchRowsKey(): string {
    return this.sketchList().map((k) => `${k.id}|${k.name}|${k.x},${k.y}`).join('\n');
  }

  grab(cx: number, cy: number, touch: boolean): string | null {
    const s = this.scene;
    if (!this.board || !s || !this.camera || this.is3d) return null;
    const [sx, sy] = this.local({ clientX: cx, clientY: cy });
    const id = this.pickAt(sx, sy, touch, false)[0];
    const it = id ? s.byId.get(id) : undefined;
    // A sketch is taken only where no Pin's disc is nearer: a press on a Pin still moves the Pin (nothing of stage 1 changes).
    const k = this.sketchOver(this.pickAt(sx, sy, touch, true), sx, sy, touch);
    if (k) {
      this.sketchGrab = { id: k.id, from: { x: k.x, y: k.y }, down: toMap(this.camera, this.view, sx, sy), at: null };
      return `sketch:${k.id}`;
    }
    if (it?.kind !== 'pin' || it.source !== this.reading.id || this.board.saving().has(it.pin)) return null;
    // What is in the hand stays there: play goes no further.
    this.time.stop();
    // The seq is taken now, at the grab: a read landing mid-drag must not become the one sent.
    this.grabbed = { item: it.id, pin: it.pin, from: { x: it.x, y: it.y }, down: toMap(this.camera, this.view, sx, sy), seen: this.board.seen(it.pin) };
    return it.id;
  }

  /** Where the grabbed Pin would land with the pointer at a client point. */
  private dragTarget(cx: number, cy: number): [number, number] | null {
    const g = this.grabbed;
    const s = this.scene;
    if (!g || !s || !this.camera) return null;
    const [sx, sy] = this.local({ clientX: cx, clientY: cy });
    const [mx, my] = toMap(this.camera, this.view, sx, sy);
    return clampMove(g.from, { x: g.from.x + mx - g.down[0], y: g.from.y + my - g.down[1] }, s.frame);
  }

  /** Where the grabbed sketch would be with the pointer at a client point: clamped to the frame (B3). */
  private sketchTarget(cx: number, cy: number): [number, number] | null {
    const g = this.sketchGrab;
    const s = this.scene;
    if (!g || !s || !this.camera) return null;
    const [sx, sy] = this.local({ clientX: cx, clientY: cy });
    const [mx, my] = toMap(this.camera, this.view, sx, sy);
    return clampDrop(g.from.x + mx - g.down[0], g.from.y + my - g.down[1], s.frame);
  }

  /** A finger has held still on it: a ring wider than the finger says that it goes along now. */
  lift(id: string): void {
    this.lifted = id;
    this.els.tip.hidden = true;
    this.invalidate();
  }

  dragPin(id: string, cx: number, cy: number): void {
    if (id.startsWith('sketch:')) {
      const at = this.sketchTarget(cx, cy);
      if (this.sketchGrab && at) this.sketchGrab.at = at;
      this.els.tip.hidden = true;
      this.lastMove = performance.now();
      this.invalidate();
      return;
    }
    const to = this.dragTarget(cx, cy);
    if (!to || this.grabbed?.item !== id) return;
    this.els.tip.hidden = true;
    this.moves = new Map([[id, to]]);
    this.lastMove = performance.now();
    this.invalidate();
  }

  dropPin(id: string, cx: number, cy: number): void {
    this.lifted = null;
    if (id.startsWith('sketch:')) {
      const g = this.sketchGrab;
      const at = this.sketchTarget(cx, cy);
      this.sketchGrab = null;
      if (g && at && (at[0] !== g.from.x || at[1] !== g.from.y)) {
        this.boardActed();
        this.board?.moveSketch?.(g.id, at[0], at[1]);
      }
      this.invalidate();
      return;
    }
    const g = this.grabbed;
    const to = this.dragTarget(cx, cy);
    this.grabbed = null;
    this.moves = new Map();
    this.invalidate();
    if (!g || g.item !== id || !to || !this.board) return;
    // A drag that ends where it began sends nothing.
    if (to[0] === g.from.x && to[1] === g.from.y) return;
    this.boardActed();
    this.board.move(g.pin, to[0], to[1], g.seen);
  }

  dragCancel(): void {
    this.lifted = null;
    this.sketchGrab = null;
    this.grabbed = null;
    this.moves = new Map();
    this.invalidate();
  }

  /** The selected Pins on this Map (their Pin ids): an element with two here selects both. */
  selectedPins(): string[] {
    const s = this.whole;
    if (!s) return [];
    const out: string[] = [];
    for (const id of this.selection) {
      const it = s.byId.get(id);
      if (it?.kind === 'pin' && it.source === this.reading.id) out.push(it.pin);
    }
    return out;
  }

  // ---- the date

  /** Everything on the map again: before anything is placed, drawn, undone or done again on it. */
  allDates(): void {
    this.time.all();
  }

  /** A date as this world says it: by its calendar where one speaks, else as its plain number. */
  sayDate(date: number): string {
    return this.dateCalled(date) ?? String(date);
  }

  dateCalled(date: number): string | null {
    return this.calendar && Number.isInteger(date) ? formatStep(this.calendar, date) : null;
  }

  /**
   * Asked once, when a date is on the map and the map itself is read: the page reads one thing at a time, and
   * this one never goes before the map's own. Nothing waits for it: until it comes a date is its number.
   */
  private askCalendar(): void {
    if (this.calendarAsked || this.time.el.hidden || !this.whole?.complete) return;
    const { host } = this;
    const asked = host.calendar?.();
    if (!asked) return;
    this.calendarAsked = true;
    void asked.then((c) => {
      if (this.destroyed || this.host !== host || c === this.calendar) return;
      this.calendar = c;
      const was = this.timeInset();
      this.time.words();
      // Its words may take more room than the numbers did: a map nobody has moved is fitted to what is left.
      if (this.timeInset() !== was && !this.personMoved) this.refitUntouched();
      this.renderCard();
    });
  }

  /** Another date, or play begun or ended there: what is drawn follows, when anything on the map did. */
  private dateMoved(playing: boolean): void {
    const { whole } = this;
    if (!whole) return;
    const { date, marks } = this.time;
    const at = placeAmong(marks, date);
    if (at !== this.drawnAt) {
      this.drawnAt = at;
      const scene = (this.scene = sceneAt(whole, date));
      this.places = scene.items.filter((it): it is PinItem => it.kind === 'pin' && !!it.opens);
      this.dropHover();
      this.renderer.setScene(scene);
      this.surface?.setScene(scene, this.frame3());
      if (this.listOpen) this.renderList();
      this.renderStatus();
    }
    this.light(playing, this.scene!);
    this.placeLabelsNow();
    this.renderWhen();
    this.invalidate();
  }

  private light(playing: boolean, scene: Scene): void {
    const { date } = this.time;
    this.lit = new Set(playing ? scene.items.flatMap((it) => ((it.kind === 'pin' || it.kind === 'zone') && it.span?.start === date ? [it.id] : [])) : []);
  }

  /** What the pointer was over is not there at this date: its name goes with it. */
  private dropHover(): void {
    if (!this.hover || this.scene?.byId.has(this.hover)) return;
    this.hover = null;
    this.els.tip.hidden = true;
  }

  /** The card of what is not there at this date says when it is. Its own line, so nothing else on the card is drawn anew as the date moves. */
  private renderWhen(): void {
    const { date } = this.time;
    const { card } = this.els;
    const off: { span: Span; name: string | null }[] = [];
    if (date !== null && !card.hidden && !this.tool && !this.sketchSelected && this.many.length < 2) {
      for (const id of this.selection) {
        const it = this.whole?.byId.get(id);
        if (!it || this.scene?.byId.has(id)) continue;
        if (it.kind === 'line') {
          for (const end of [it.aPin, it.bPin]) {
            const p = this.whole!.byId.get(end);
            if (p?.kind === 'pin' && p.span && !spanShownAt(p.span, date)) off.push({ span: p.span, name: this.nameOf(p.element) });
          }
        } else if ((it.kind === 'pin' || it.kind === 'zone') && it.span) off.push({ span: it.span, name: null });
      }
    }
    if (date === null || !off.length) return this.whenLine.remove();
    const when = new Set(off.map((o) => thereWords(o.span, (d) => this.sayDate(d), o.name)));
    const words = notThereWords(date, (d) => this.sayDate(d), [...when]);
    if (this.whenLine.textContent !== words) this.whenLine.textContent = words;
    const bar = card.querySelector('.card-bar, .peek-bar');
    if (bar && bar.nextSibling !== this.whenLine) bar.after(this.whenLine);
  }

  /** How much of the map's foot the line of time covers, in CSS pixels. */
  private timeInset(): number {
    const r = this.time.el.getBoundingClientRect();
    return r.height ? Math.max(0, this.root.getBoundingClientRect().bottom - r.top + 4) : 0;
  }

  /** The line of time as it stands, for a walk to read. */
  get walkTime(): { shown: boolean; date: number | null; playing: boolean; marks: number[]; dots: number[]; gap: { from: number; to: number } | null; lit: string[] } {
    const t = this.time;
    return { shown: !t.el.hidden, date: t.date, playing: t.playing, marks: [...t.marks], dots: t.line?.dots.map((d) => d.x) ?? [], gap: t.line?.gap ? { ...t.line.gap } : null, lit: [...this.lit] };
  }

  // ---- the scene and the camera

  setScene(whole: Scene): void {
    this.sceneCount++;
    const had = !this.time.el.hidden;
    this.whole = whole;
    this.time.set(spansOf(whole));
    this.drawnAt = placeAmong(this.time.marks, this.time.date);
    const scene = sceneAt(whole, this.time.date);
    this.light(this.time.playing, scene);
    this.root.classList.toggle('timed', !this.time.el.hidden);
    this.askCalendar();
    // A picture read again after it failed: the view fitted to the Pins alone is fitted to the picture.
    if (this.scene?.frame.from === 'points' && scene.frame.from === 'picture' && !this.personMoved && !this.at) this.settled = false;
    this.scene = scene;
    this.places = scene.items.filter((it): it is PinItem => it.kind === 'pin' && !!it.opens);
    this.renderGoInNote();
    this.syncNamesBtn();
    this.dropHover();
    this.renderer.setScene(scene);
    if (this.surface) {
      this.surface.setScene(scene, this.frame3());
      this.fit3d();
    }
    for (const it of scene.items) {
      if (it.kind !== 'picture' || this.pictures.has(it.url)) continue;
      const pic = new Picture(it.url, () => this.pictureChanged(pic), () => this.pictureWant(it.url), undefined, this.host.held?.(it.url) ?? null, this.host.picture?.(it.url) ?? null);
      this.pictures.set(it.url, pic);
      void pic.load();
    }
    // Keep only selected items the map still holds, there at this date or not.
    for (const id of [...this.selection]) if (!whole.byId.has(id)) this.selection.delete(id);
    if (this.readAgain) this.many = this.many.filter((id) => whole.byId.has(id));
    this.readAgain = false;
    // A sketch just made an element: its Pin selected, its card open, as soon as the scene draws it.
    const want = this.selectOnDraw;
    if (want && whole.byId.has(want) && !this.sketchSelected) {
      this.selectOnDraw = null;
      this.selection = new Set([want]);
      this.many = [];
      this.peek = false;
      this.fromPeek = false;
      this.offAsk = null;
      this.clearPending = true;
      this.focusLinkTo = true;
      this.els.panel.scrollTop = 0;
    }
    this.placeCamera();
    // The line of time came, or went, while the map loads: the map is fitted to what is left free.
    if (had === this.time.el.hidden && !this.personMoved) this.refitUntouched();
    this.applyFocus();
    this.centre3d();
    if (this.listOpen) this.renderList();
    this.renderCard();
    this.scheduleRest(0);
    this.renderStatus();
    this.invalidate();
  }

  /**
   * A Map with no written size and a picture of its own waits for the frame to come from that
   * picture (or for the picture to fail, or its time limit to pass): never a fit to its points'
   * extent while a picture is coming. The frame, not the picture's own field, is what is waited on:
   * the picture knows its size a little before the scene's frame takes it.
   */
  private waitsForPicture(): boolean {
    const s = this.scene;
    if (!s || s.frame.from === 'written' || s.frame.from === 'picture') return false;
    if (!this.reading.picture) return false;
    const own = this.pictures.get(this.reading.picture);
    return !own || own.state !== 'failed';
  }

  /** The camera fits once, when the frame is known; an `at` from the address wins. */
  private placeCamera(): void {
    const s = this.scene;
    if (!s || this.settled) return;
    if (this.at) {
      this.camera = cameraFromAt(this.at, this.view);
      this.settled = true;
      return;
    }
    if (this.waitsForPicture()) return;
    if (this.personMoved) {
      this.settled = true;
      return;
    }
    this.camera = this.fitted = this.fitCam(s.frame.w, s.frame.h);
    if (s.frame.from === 'written' || s.frame.from === 'picture' || s.complete) this.settled = true;
  }

  /** The element view: every item of the element selected and marked, its first Pin centred (once). */
  private applyFocus(): void {
    const s = this.whole;
    if (!s || !this.focus) return;
    const ids = s.byElement.get(this.focus) ?? [];
    if (!ids.length) return;
    this.marked = new Set(ids.filter((id) => s.byId.get(id)?.kind === 'pin'));
    if (!this.focusDone) {
      this.selection = new Set(ids);
      this.many = [];
      this.clearPending = true;
      this.holdClear = true;
      this.focusHeld = true;
      this.peek = isPhone();
      this.focusDone = true;
    }
    if (this.centred || this.at || this.personMoved || s.frame.from === 'none' || this.waitsForPicture()) return;
    const pin = ids.map((id) => s.byId.get(id)).find((it): it is PinItem => it?.kind === 'pin');
    if (!pin) return;
    this.camera = centreOn(s.frame.w, s.frame.h, this.view, pin.x, pin.y);
    this.settled = true;
    this.centred = true;
    this.clearPending = true;
  }

  /** How far down the bar and its status lines reach, in CSS pixels from the map's top. */
  private topInset(): number {
    return Math.max(0, this.els.head.getBoundingClientRect().bottom - this.root.getBoundingClientRect().top + 4);
  }

  /**
   * A fit inside what the overlays leave free: below the bar and its status lines, and beside a
   * board's open list (above it on a phone, where it is a sheet that grows to 55% as its rows land).
   */
  private fitCam(w: number, hgt: number, list = this.boardOpen): Camera {
    const phone = isPhone();
    return fit(w, hgt, this.view, 0.94, { top: this.topInset(), right: list && !phone ? this.els.panel.offsetWidth + 8 : 0, bottom: Math.max(list && phone ? this.view.h * 0.55 : 0, this.timeInset()), left: 0 });
  }

  /** The view as the page last fitted it; the camera is this same one until anything moves it. */
  private fitted: Camera | null = null;

  /** The board's list opened or closed: a view still as fitted is fitted again to what is left free. */
  private refitUntouched(): void {
    if (!this.scene || !this.camera || this.camera !== this.fitted || this.selection.size || this.is3d) return;
    this.camera = this.fitted = this.fitCam(this.scene.frame.w, this.scene.frame.h);
    this.scheduleRest(0);
    this.invalidate();
  }

  private limits(): [number, number] {
    const f = this.scene?.frame ?? { w: 1000, h: 1000 };
    return limitsFor(f.w, f.h, this.view);
  }

  private moved(): void {
    this.lastMove = performance.now();
    this.settled = true;
    this.personMoved = true;
    this.holdClear = false;
    this.focusHeld = false;
    this.scheduleRest(160);
    this.invalidate();
  }

  pan(dx: number, dy: number): void {
    if (!this.camera) return;
    this.camera = panBy(this.camera, dx, dy);
    this.moved();
  }

  /**
   * The person's camera gesture ended: `at` is written now (a drag's or a pinch's end), or after
   * `idle` ms with no further step (the wheel, a key held or pressed again, a button pressed again),
   * so a held key never writes on every repeat.
   */
  gestureEnded(idle = 0): void {
    if (this.camera && this.scene) this.host.writer.gestureEnded(this.reading.id, atOf(this.camera, this.view), idle);
  }

  /** With a tool in hand a press of the zoom gives the keyboard back to the map: Enter then finishes, and zooms no more. */
  private zoomed(e: MouseEvent, zoom: () => void): void {
    zoom();
    if (this.tool && e.detail) this.focusMap();
  }

  private zoomButton(f: number): void {
    // In 3D the camera is the person's own and never written to the address.
    if (this.surface && this.is3d) return this.surface.dolly(f);
    if (!this.camera) return;
    this.camera = zoomAt(this.camera, this.view, this.view.w / 2, this.view.h / 2, f, this.limits());
    this.moved();
    this.gestureEnded(IDLE_MS);
  }

  private fitButton(): void {
    if (this.surface && this.is3d) {
      this.surface.fit(this.topInset());
      return;
    }
    if (!this.scene) return;
    this.camera = this.fitCam(this.scene.frame.w, this.scene.frame.h);
    this.moved();
    this.gestureEnded(IDLE_MS);
  }

  // ---- the pointer

  private local(e: { clientX: number; clientY: number }): [number, number] {
    const r = (this.surface?.canvas ?? this.canvas).getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  private pickAt(sx: number, sy: number, touch: boolean, many: boolean): string[] {
    const s = this.scene;
    if (s && this.surface && this.is3d) {
      return pick3d(s.items, s.grid, this.surface, { sx, sy, r: touch ? 14 : 8, hidden: this.hidden, labels: this.labels, many, zoneZ: this.reading.groundZ, disc: this.surface.disc });
    }
    if (!s || !this.camera) return [];
    const [x, y] = toMap(this.camera, this.view, sx, sy);
    const reach = touch ? 14 : 8;
    const ids = pick(s.grid, { x, y, r: reach / this.camera.s, sx, sy, hidden: this.hidden, labels: [...this.shownLabels(), ...this.zoneNames], many });
    if (ids.length && s.byId.get(ids[0])?.kind === 'pin') return ids;
    // The sign beside a Pin is that Pin's: a press on it is a press on the Pin.
    const half = MAP_SIGN.side / 2 + (touch ? 8 : 2);
    for (const it of this.places) {
      const [px, py] = toScreen(this.camera, this.view, it.x, it.y);
      if (Math.abs(px + MAP_SIGN.x - sx) <= half && Math.abs(py + MAP_SIGN.y - sy) <= half) return [it.id];
    }
    return ids;
  }

  /** The Pins of places that have a map of their own. */
  private places: PinItem[] = [];

  /** The first map with such places opened on this device: one line says how they open, until it is pressed away or one is gone into. */
  private goInNote: HTMLElement | null = null;

  private renderGoInNote(): void {
    // Not over the layout by links, whose bar is to be short: it is said on the next map with such a place.
    const want = !this.unsaved && !!this.whole?.items.some((it) => it.kind === 'pin' && it.opens) && !goInSaid();
    if (want === !!this.goInNote) return;
    this.goInNote?.remove();
    this.goInNote = null;
    if (!want) return;
    this.goInNote = h('div', { class: 'go-in-note' }, h('p', {}, GO_IN_LINE), button('Got it', () => {
      keepGoInSaid();
      this.renderGoInNote();
      this.layoutChanged();
      this.canvas.focus({ preventScroll: true });
    }, { class: 'quiet go-in-known' }));
    this.els.extra.before(this.goInNote);
  }

  private goIn(mapId: string): void {
    keepGoInSaid();
    this.host.goIn(mapId);
  }

  /** `t`: when the press was made, by its own stamp. */
  press(cx: number, cy: number, touch: boolean, main = true, t = performance.now()): void {
    const [sx, sy] = this.local({ clientX: cx, clientY: cy });
    const ids = this.pickAt(sx, sy, touch, touch);
    const place = main ? this.placeUnder(ids) : null;
    const second = main ? this.double.second(cx, cy, t, place) : null;
    if (second) return this.enter(second, cx, cy);
    const k = this.sketchOver(touch ? ids : this.pickAt(sx, sy, touch, true), sx, sy, touch);
    if (k) {
      this.selectSketch(k.id);
      return this.double.first(null, cx, cy, t);
    }
    const onPin = ids.some((id) => this.scene?.byId.get(id)?.kind === 'pin');
    const closes = this.cardOverChoice && this.selection.size > 0;
    this.cardOverChoice = onPin && !!this.board?.choosing?.();
    if (main && !onPin && !closes && this.placeChosenAt(sx, sy)) {
      // A press that places selects nothing, a zone it landed in included.
      this.clearSelection();
      return this.double.first(null, cx, cy, t);
    }
    this.sketchSelected = null;
    this.many = ids.length > 1 ? ids : [];
    this.selection = new Set(ids);
    this.offAsk = null;
    this.selectOnDraw = null;
    this.focusLinkTo = false;
    this.peek = false;
    this.focusHeld = false;
    this.fromPeek = false;
    this.clearPending = ids.length > 0;
    this.holdClear = ids.length > 0;
    this.renderCard();
    // A press that selects starts the sheet at its top, as a List row does.
    if (ids.length) this.els.panel.scrollTop = 0;
    this.invalidate();
    this.double.first(place, cx, cy, t);
  }

  /** The Location whose Pin is nearest the press, when it has a map of its own; else null. */
  private placeUnder(ids: readonly string[]): string | null {
    const it = ids.length ? this.scene?.byId.get(ids[0]) : undefined;
    return it?.kind === 'pin' && it.opens ? it.element : null;
  }

  /** The maps of a place on this Map, by its Pin. */
  private opensOf(el: string): string[] {
    for (const id of this.whole?.byElement.get(el) ?? []) {
      const it = this.whole!.byId.get(id);
      if (it?.kind === 'pin' && it.opens) return it.opens;
    }
    return [];
  }

  /** A double press on a place: into its one map, or to the card's list where it has several. */
  private enter(el: string, cx: number, cy: number): void {
    const maps = this.opensOf(el);
    this.wentIn = performance.now();
    dropClickAt(cx, cy);
    if (maps.length === 1) return this.goIn(maps[0]);
    this.selectElement(el);
    this.els.card.querySelector<HTMLElement>('.go-in')?.focus();
  }

  /** With an element chosen in the board's list, a press on the map (never off its edge) places it there. Whether it did. */
  private placeChosenAt(sx: number, sy: number): boolean {
    const f = this.scene?.frame;
    if (!f || !this.camera || this.is3d || !this.board?.placeAt || !this.board.choosing?.()) return false;
    const [x, y] = toMap(this.camera, this.view, sx, sy);
    if (x < 0 || y < 0 || x > f.w || y > f.h) return false;
    const [px, py] = clampDrop(x, y, f);
    this.board.placeAt(px, py);
    return true;
  }

  /** A second press that slips a little still goes in: it is a drag only past the room a double press has. */
  slop(): number {
    return this.maySecond ? DOUBLE_PX : SLOP;
  }

  /** An element was chosen in the board's list. */
  choiceMade(): void {
    this.cardOverChoice = false;
  }

  /**
   * The names as they are drawn now: the name of a place under the pointer that has a map of its own says
   * how it opens, in the name's own place (beside its Pin it grows away from it; over or under it, both ways).
   */
  shownLabels(): Placed[] {
    const it = this.hover && !this.is3d && !this.tool ? this.scene?.byId.get(this.hover) : undefined;
    if (it?.kind !== 'pin' || !it.opens) return this.labels;
    return this.labels.map((l) => {
      if (l.anchor !== it.id) return l;
      const text = l.text + GO_IN_TIP;
      const more = this.renderer.measure(text, this.theme) - this.renderer.measure(l.text, this.theme);
      const [x0, y0, x1, y1] = l.rect;
      const [left, right] = l.side === 'right' ? [0, more] : l.side === 'left' ? [more, 0] : [more / 2, more / 2];
      return { ...l, text, rect: [x0 - left, y0, x1 + right, y1] };
    });
  }

  private hoverAt(e: PointerEvent): void {
    if (this.tool) {
      this.canvas.style.cursor = this.spaceHeld ? 'grab' : this.tool.hover(e);
      return;
    }
    const [sx, sy] = this.local(e);
    const id = this.pickAt(sx, sy, false, false)[0] ?? null;
    const tip = this.els.tip;
    if (id !== this.hover) {
      this.hover = id;
      this.invalidate();
    }
    if (!id) {
      tip.hidden = true;
      (this.surface?.canvas ?? this.canvas).style.cursor = this.board?.choosing?.() ? 'crosshair' : '';
      return;
    }
    const it = this.scene?.byId.get(id);
    const goes = it?.kind === 'pin' && !!it.opens;
    // A place whose name stands on the map says it there: the name grows by the two words, and no tip lies over it.
    if (goes && !this.is3d && this.labels.some((l) => l.anchor === id)) {
      tip.hidden = true;
      this.canvas.style.cursor = 'pointer';
      return;
    }
    tip.textContent = this.itemWords(id) + (goes ? GO_IN_TIP : '');
    tip.hidden = false;
    const r = this.root.getBoundingClientRect();
    tip.style.left = `${Math.min(e.clientX - r.left + 14, r.width - tip.offsetWidth - 8)}px`;
    tip.style.top = `${Math.max(8, e.clientY - r.top - 34)}px`;
    (this.surface?.canvas ?? this.canvas).style.cursor = 'pointer';
  }

  private listen(): void {
    const c = this.canvas;
    ownDrags(c);
    const on = <K extends keyof HTMLElementEventMap>(t: EventTarget, type: K | string, fn: (e: never) => void, o?: AddEventListenerOptions) => {
      t.addEventListener(type, fn as EventListener, o);
      this.disposers.push(() => t.removeEventListener(type, fn as EventListener, o));
    };
    const mode = () => this.modes[this.mode];
    on(c, 'pointerdown', (e: PointerEvent) => {
      // A primary pointer going down means no other is down: drop any whose end never arrived.
      if (e.isPrimary && this.pointers.size) {
        this.pointers.clear();
        this.pinch = null;
        this.twoFinger = false;
        mode().cancel(this);
      }
      try {
        c.setPointerCapture?.(e.pointerId);
      } catch {
        /* a pointer the engine does not know: its events still reach the canvas */
      }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (e.isPrimary) this.downs++;
      this.els.tip.hidden = true;
      if (this.pointers.size === 1) {
        this.twoFinger = false;
        mode().down(this, e);
      } else if (this.pointers.size === 2 && this.camera) {
        // Two fingers belong to the camera in every mode.
        mode().cancel(this);
        this.twoFinger = true;
        const [a, b] = [...this.pointers.values()];
        const [mx, my] = this.local({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
        this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx, my, cam: this.camera };
      }
    });
    on(c, 'pointermove', (e: PointerEvent) => {
      if (this.pointers.has(e.pointerId)) {
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (this.pinch && this.pointers.size >= 2) {
          const [a, b] = [...this.pointers.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
          const [mx, my] = this.local({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
          const p = this.pinch;
          let cam = zoomAt(p.cam, this.view, p.mx, p.my, d / p.d, this.limits());
          cam = panBy(cam, mx - p.mx, my - p.my);
          this.camera = cam;
          this.moved();
        } else if (!this.twoFinger) mode().move(this, e);
      } else if (e.pointerType === 'mouse' && e.buttons === 0) this.hoverAt(e);
    });
    const end = (e: PointerEvent) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.delete(e.pointerId);
      if (this.twoFinger) {
        if (this.pointers.size === 0) {
          this.twoFinger = false;
          this.pinch = null;
          this.gestureEnded();
        }
        return;
      }
      if (e.type === 'pointercancel') mode().cancel(this);
      else mode().up(this, e);
    };
    on(c, 'pointerup', end);
    on(c, 'pointercancel', end);
    // A finger held still on a Pin lifts it: the browser's own menu for a long press stays away.
    on(c, 'contextmenu', (e: MouseEvent) => {
      if ((e as PointerEvent).pointerType === 'touch') e.preventDefault();
    });
    on(c, 'pointerleave', (e: PointerEvent) => {
      if (e.pointerType === 'mouse') this.tool?.hover(null);
      if (e.pointerType === 'mouse' && this.hover) {
        this.hover = null;
        this.els.tip.hidden = true;
        this.invalidate();
      }
    });
    // A key while a tool is in hand is the tool's first, wherever the focus is: Enter finishes, Escape
    // cancels, and none of the board's own (Undo, Delete) reaches the map's rows meanwhile.
    const toolKey = (e: KeyboardEvent) => {
      // A question open over the map (whether to leave, a PIN) has the keys to itself.
      if (!this.tool || questionOpen()) return;
      const typing = inTextField(document.activeElement);
      const onMap = document.activeElement === this.canvas || document.activeElement === document.body;
      if (e.key === ' ' && onMap) {
        this.spaceHeld = e.type === 'keydown';
        this.canvas.style.cursor = this.spaceHeld ? 'grab' : '';
      } else if (!this.tool.key(e, typing)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    on(window, 'keydown', toolKey, { capture: true });
    on(window, 'keyup', toolKey, { capture: true });
    on(window, 'blur', () => {
      this.spaceHeld = false;
    });
    on(c, 'dblclick', (e: MouseEvent) => this.dblAt(e));
    on(c, 'wheel', (e: WheelEvent) => {
      if (!this.camera) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      const [sx, sy] = this.local(e);
      this.camera = zoomAt(this.camera, this.view, sx, sy, Math.exp(-e.deltaY * unit * 0.0015), this.limits());
      this.moved();
      this.gestureEnded(IDLE_MS);
    }, { passive: false });
    on(c, 'keydown', (e: KeyboardEvent) => {
      if (!this.camera) return;
      const step = 60;
      const k = e.key;
      if (k === '+' || k === '=') this.zoomButton(1.4);
      else if (k === '-' || k === '_') this.zoomButton(1 / 1.4);
      else if (k === '0') this.fitButton();
      else if (k.startsWith('Arrow')) {
        const d = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[k];
        if (!d) return;
        this.pan(d[0], d[1]);
        this.gestureEnded(IDLE_MS);
      } else if (k === 'Escape') this.clearSelection();
      else return;
      e.preventDefault();
    });
    on(c, 'contextlost', () => {
      this.els.lost.hidden = false;
    });
    on(c, 'contextrestored', () => {
      this.els.lost.hidden = true;
      this.restored++;
      this.invalidate();
    });
    // Any press, by pointer or by another key, ends a just-made sketch's hold on Backspace.
    on(this.root, 'pointerdown', (e: PointerEvent) => {
      this.sketchJustMade = null;
      this.maySecond = this.double.down(e.clientX, e.clientY, e.timeStamp);
    }, { capture: true });
    // The card a first press opened may stand under the second: that click is still the second press,
    // and the click a tap itself leaves behind is none, so neither reaches the card.
    const onCard = (e: MouseEvent) => {
      if (e.target === (this.surface?.canvas ?? this.canvas) || !e.detail) return;
      const now = e.timeStamp;
      const left = this.double.leftover(e.clientX, e.clientY, now);
      const second = left ? null : this.double.second(e.clientX, e.clientY, now);
      if (!left && !second) return;
      e.preventDefault();
      e.stopPropagation();
      if (second) this.enter(second, e.clientX, e.clientY);
    };
    on(this.root, 'click', onCard, { capture: true });
    // Where the guard of the whole page lets such a press go, it is read here all the same.
    readMapSeconds((e, ended) => {
      const now = e.timeStamp;
      if (!ended) this.maySecond = this.double.down(e.clientX, e.clientY, now);
      else {
        const second = this.double.second(e.clientX, e.clientY, now);
        if (second) this.enter(second, e.clientX, e.clientY);
      }
    });
    this.disposers.push(() => readMapSeconds(null));
    // The keyboard moved by the person (a press anywhere, a focus they move) drops the pending focus
    // to a just-made element's Link to: the page never takes the keyboard back from them.
    on(window, 'pointerdown', () => {
      this.focusLinkTo = false;
    }, { capture: true });
    on(window, 'focusin', (e: FocusEvent) => {
      if (this.focusLinkTo && !(e.target as HTMLElement | null)?.classList?.contains('link-to')) this.focusLinkTo = false;
    });
    on(window, 'keydown', (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return;
      const justMade = this.sketchJustMade;
      // (The Enter that made it reaches here too, from its name field: that one is not another press.)
      if (endsSketchHold(e) && (e.target as HTMLElement | null)?.id !== 'sketch-name') this.sketchJustMade = null;
      if (e.key === 'Escape') this.board?.dropChoice?.();
      if (e.key === 'Escape' && !this.els.panel.hidden && document.activeElement !== this.canvas) this.clearSelection();
      if (!this.board || inTextField(document.activeElement)) return;
      const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey;
      const key = e.key.toLowerCase();
      if (ctrl && (key === 'z' || (key === 'y' && !e.shiftKey))) {
        e.preventDefault();
        if (key === 'y' || e.shiftKey) this.board.redo();
        else this.board.undo();
        return;
      }
      if (e.key === 'Enter' && !e.repeat && document.activeElement === this.canvas && this.board.choosing?.()) {
        e.preventDefault();
        this.board.placeMiddle?.();
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !e.ctrlKey && !e.metaKey && !e.altKey) {
        // A sketch element has no undo: Backspace (a Mac's delete key) takes it only when a press
        // selected it, never right after its own making, when a person still typing its name may
        // press it once more after Enter. Delete and its card's press always do.
        if (this.sketchSelected) {
          // The hold takes the key, so a browser whose Backspace goes Back does not leave the map with it.
          if (e.key === 'Backspace' && justMade === this.sketchSelected) {
            e.preventDefault();
            return;
          }
          e.preventDefault();
          const id = this.sketchSelected;
          this.selectSketch(null);
          this.board.deleteSketch?.(id);
          return;
        }
        const pins = this.selectedPins();
        if (!pins.length) {
          const zone = this.ownZone();
          if (!zone || !this.els.card.querySelector('.zone-card')) return;
          e.preventDefault();
          void this.board.zones?.askDelete(zone);
          return;
        }
        e.preventDefault();
        // Delete asks as the card's press does (once: pressed again, the ask stands).
        if (this.offAsk) return this.els.card.querySelector<HTMLElement>('.take-off-yes')?.focus({ preventScroll: true });
        this.askOff(pins, 'map');
      }
    });
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    on(mq, 'change', () => {
      this.theme = readTheme(document.documentElement);
      this.invalidate();
    });
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.root);
    this.disposers.push(() => ro.disconnect());
  }

  /** How many times the canvas drew again on `contextrestored`. */
  restored = 0;

  private resize(): void {
    const r = this.root.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width));
    const hgt = Math.max(1, Math.round(r.height));
    if (w === this.view.w && hgt === this.view.h && this.dpr === (window.devicePixelRatio || 1)) return;
    const before = this.view;
    this.view = { w, h: hgt };
    this.dpr = window.devicePixelRatio || 1;
    this.renderer.resize(this.view, this.dpr);
    if (this.surface) {
      this.surface.resize(this.view, this.dpr, this.topInset());
      this.fit3d();
    }
    if (this.camera && this.scene && !this.personMoved && !this.at && !this.focus && !(this.board && this.settled)) {
      this.camera = this.fitCam(this.scene.frame.w, this.scene.frame.h);
    } else if (this.camera && before.w > 1) {
      // Keep the same area across the shorter side.
      this.camera = { ...this.camera, s: (this.camera.s * Math.min(w, hgt)) / Math.min(before.w, before.h) };
    }
    if (!this.camera) this.placeCamera();
    // A turn or a narrowed window: the element view's untouched card is decided again as at open,
    // and a held selection is kept clear of what now covers it.
    if (this.focusHeld && this.selection.size && this.peek !== isPhone()) {
      this.peek = isPhone();
      this.clearPending = true;
      this.renderCard();
    }
    this.layoutChanged();
    this.scheduleRest(0);
    this.invalidate();
  }

  // ---- drawing

  invalidate(): void {
    if (this.frameReq) return;
    this.frameReq = requestAnimationFrame((t) => {
      this.frameReq = 0;
      this.draw(t);
    });
  }

  private draw(t: number): void {
    if (this.surface && this.is3d) {
      const sf = this.surface;
      sf.render({ selection: this.selection, hover: this.hover, marked: this.lit.size ? new Set([...this.marked, ...this.lit]) : this.marked, hidden: this.hidden, pictures: this.pictures, theme: this.theme });
      // A selected Pin and the Pins it reaches are drawn larger: their names are placed again, clear of them.
      const sel = sf.iconsOn ? [...this.selection].sort().join(' ') : '';
      if (sel !== this.labelSel) {
        this.labelSel = sel;
        this.scheduleRest(0);
      }
      this.renderLabels3d();
      const moving = t - this.lastMove < 200 || this.down3d.size > 0;
      if (moving && this.lastFrameAt && t - this.lastFrameAt < 1000) this.stats.frames.push(t - this.lastFrameAt);
      if (moving) this.stats.draws.push(sf.lastDrawMs);
      this.lastFrameAt = t;
      if (sf.drewPicture && this.stats.firstPictureDrawMs === null) this.stats.firstPictureDrawMs = performance.now() - this.stats.openedAt;
      if (this.stats.frames.length > 2000) this.stats.frames.splice(0, 1000);
      if (this.stats.draws.length > 2000) this.stats.draws.splice(0, 1000);
      this.renderReadout();
      return;
    }
    if (!this.camera) {
      this.renderer.draw({ camera: { cx: 0, cy: 0, s: 1 }, view: this.view, dpr: this.dpr, selection: this.selection, hover: null, marked: this.marked, hidden: this.hidden, labels: [], pictures: this.pictures, theme: this.theme });
      return;
    }
    const busy = this.board ? [...this.board.saving()] : [];
    const hollow = this.hollowNow;
    const saving = this.board || hollow.length ? new Set([...busy.map((id) => `pin:${id}`), ...hollow]) : undefined;
    if (hollow.length) this.invalidate();
    const held = this.board?.zones?.saving() ?? [];
    const savingZones = held.length ? new Set(held.map((id) => `zone:${id}@${this.reading.id}`)) : undefined;
    const g = this.sketchGrab;
    const sketches = this.sketchList().map((k) => (g?.at && g.id === k.id ? { ...k, x: g.at[0], y: g.at[1] } : k));
    const pending = this.pendingLines();
    this.renderer.draw({ camera: this.camera, view: this.view, dpr: this.dpr, selection: this.selection, hover: this.hover, lifted: this.lifted, marked: this.marked, hidden: this.hidden, labels: this.shownLabels(), names: this.zoneNames, pictures: this.pictures, theme: this.theme, lit: this.lit, savingZones, without: this.tool?.without() ?? null, overlay: this.tool?.overlay() ?? null, saving, moved: this.moves, sketches, sketchSelected: this.sketchSelected, pending });
    const moving = t - this.lastMove < 200 || this.pointers.size > 0;
    if (moving && this.lastFrameAt && t - this.lastFrameAt < 1000) this.stats.frames.push(t - this.lastFrameAt);
    if (moving) this.stats.draws.push(this.renderer.lastDrawMs);
    this.lastFrameAt = t;
    if (this.renderer.drewPicture && this.stats.firstPictureDrawMs === null) this.stats.firstPictureDrawMs = performance.now() - this.stats.openedAt;
    if (this.stats.frames.length > 2000) this.stats.frames.splice(0, 1000);
    if (this.stats.draws.length > 2000) this.stats.draws.splice(0, 1000);
    this.renderReadout();
  }

  /** Links being written, between the first Pins of their two elements on this Map. */
  private pendingLines(): { ax: number; ay: number; bx: number; by: number }[] {
    const s = this.scene;
    const list = this.board?.pendingLinks?.() ?? [];
    if (!s || !list.length) return [];
    const pinOf = (el: string) => (s.byElement.get(el) ?? []).map((id) => s.byId.get(id)).find((it): it is PinItem => it?.kind === 'pin');
    const out: { ax: number; ay: number; bx: number; by: number }[] = [];
    for (const l of list) {
      const a = pinOf(l.holder);
      const b = pinOf(l.other);
      if (a && b) out.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y });
    }
    return out;
  }

  /** The camera rested: the view pass chooses the labels again. */
  private scheduleRest(ms: number): void {
    clearTimeout(this.restTimer);
    this.restTimer = window.setTimeout(() => this.placeLabelsNow(), ms);
  }

  private placeLabelsNow(): void {
    const s = this.scene;
    const sf = this.is3d ? this.surface : null;
    if (!s || (!this.camera && !sf) || !s.complete) {
      this.labels = [];
      this.zoneNames = [];
      this.renderLabels3d();
      return;
    }
    let cands: (LabelCandidate & { location: boolean })[] = [];
    // Every drawn point at its drawn reach (a marked or pressed Pin's ring, a 3D icon, a sketch's rim),
    // so no name runs over a point that is not its own.
    const dots: Dot[] = [];
    const off = (p: readonly number[], r: number) => p[0] < -r || p[1] < -r || p[0] > this.view.w + r || p[1] > this.view.h + r;
    if (!this.hidden.has('pin')) {
      for (const it of s.items) {
        if (it.kind !== 'pin') continue;
        const p = sf ? sf.project(it.x, it.y, it.z) : toScreen(this.camera!, this.view, it.x, it.y);
        if (!p) continue;
        const marked = this.marked.has(it.id);
        const selected = this.selection.has(it.id);
        const r = sf ? reach3d(sf.iconsOn, sf.iconsOn ? sf.drawnOf(it).r : 0, marked, selected)
          : marked ? MARK_RING_R : this.lit.has(it.id) ? LIT_R : selected ? SELECT_RING_R : PIN_R;
        if (off(p, r + 1)) continue;
        dots.push({ anchor: it.id, sx: p[0], sy: p[1], r, firm: marked || selected || (!sf && this.lit.has(it.id)) });
        // A place's sign is a point of its own to names, its own name's place above it included.
        if (!sf && it.opens) dots.push({ anchor: `${it.id}#map`, sx: p[0] + MAP_SIGN.x, sy: p[1] + MAP_SIGN.y, r: 4 });
      }
    }
    if (!sf && this.camera) {
      for (const k of this.sketchList()) {
        const p = toScreen(this.camera, this.view, k.x, k.y);
        const r = this.sketchSelected === k.id ? SKETCH_SELECTED_R : SKETCH_R;
        if (!off(p, r + 1)) dots.push({ anchor: `sketch:${k.id}`, sx: p[0], sy: p[1], r });
      }
    }
    for (const it of s.items) {
      if (it.kind !== 'label') continue;
      const a = s.byId.get((it as LabelItem).anchor) as PinItem | undefined;
      if (!a) continue;
      let sx: number, sy: number;
      let gap: number | undefined;
      if (sf) {
        const p = sf.project(a.x, a.y, a.z);
        if (!p) continue; // behind the camera: no label
        [sx, sy] = p;
        // A near point is drawn wider than a dot: its name stands clear of it.
        if (sf.iconsOn) gap = Math.max(8, sf.drawnOf(a).r + 4);
      } else {
        [sx, sy] = toScreen(this.camera!, this.view, a.x, a.y);
        if (this.lit.has(a.id)) gap = LIT_R + 4;
      }
      cands.push({ anchor: a.id, text: (it as LabelItem).text, sx, sy, gap, location: a.elementType?.toLowerCase() === 'location' });
    }
    const max = Math.min(40, Math.max(8, Math.floor((this.view.w * this.view.h) / 24000)));
    // In a tight cluster the Location's name is tried first (Pins whose rims stand a dot's width apart or
    // nearer), among the names in view and no more than a view's names down.
    cands = locationsFirst(
      cands.filter((c) => c.sx >= 0 && c.sy >= 0 && c.sx <= this.view.w && c.sy <= this.view.h),
      (c) => c.location,
      CLUSTER_PX,
      max,
    );
    // A selected Pin's name is placed first, so a pressed Pin keeps its name beside it whatever outranks it.
    // After it what has just begun, so that it is read while play stays there.
    const first = (id: string) => (this.selection.has(id) ? 2 : this.lit.has(id) ? 1 : 0);
    if (this.selection.size || this.lit.size) cands.sort((a, b) => first(b.anchor) - first(a.anchor));
    this.labels = placeLabels(cands, (t) => this.renderer.measure(t, this.theme), { w: this.view.w, h: this.view.h, max, font: 12, gap: 8, avoid: this.overBoxes(), dots, keep: this.selection });
    // The names of regions and lines after them: where the two meet, a Pin's name wins.
    this.zoneNames = this.namesOn && !sf && !this.hidden.has('zone') ? placeZoneNames(s.items.filter((i): i is ZoneItem => i.kind === 'zone'), {
      scale: this.camera!.s, toScreen: (x, y) => toScreen(this.camera!, this.view, x, y), w: this.view.w, h: this.view.h,
      measure: (t) => this.renderer.measureName(t, this.theme), height: 16, taken: [...this.labels.map((l) => l.rect), ...this.overBoxes(true)], dots, max,
      // On a phone a region is small: the selected one is still named, just outside it where its name has no room inside.
      outside: isPhone() ? this.selection : undefined,
    }, this.spots) : [];
    this.invalidate();
  }

  /**
   * The page's boxes over the map that a name must not run under: the open card, sheet or List, and
   * the zoom column. A pressed Pin is kept clear of them by the camera; its name, by its side. `bar`: the
   * bar at the head too, for a name that can stand on the other side of what it names.
   */
  private overBoxes(bar = false): number[][] {
    const root = this.root.getBoundingClientRect();
    const out: number[][] = [];
    const add = (el: HTMLElement | null) => {
      if (!el || el.hidden) return;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) out.push([r.left - root.left, r.top - root.top, r.right - root.left, r.bottom - root.top]);
    };
    add(this.els.panel);
    add(this.root.querySelector<HTMLElement>('.zoom'));
    add(this.time.el);
    if (bar) add(this.els.head);
    return out;
  }

  /** How many device pixels wide a picture is shown now: at the camera, or across the view before one. */
  private pictureWant(url: string): number {
    const it = this.scene?.items.find((i) => i.kind === 'picture' && i.url === url);
    if (it?.kind === 'picture' && this.camera) return it.rect[2] * this.camera.s * this.dpr;
    return Math.min(this.view.w, this.view.h) * this.dpr;
  }

  private pictureChanged(pic: Picture): void {
    // The picture has its first copy: it fades in where it stays.
    if (pic.state === 'ready' || pic.state === 'failed') this.root.classList.remove('arriving');
    if (pic.natural || pic.state === 'failed') {
      if (this.scene?.frame.from === 'points' || this.scene?.frame.from === 'none') this.host.pictureSized(pic.url, pic.natural);
    }
    this.renderStatus();
    this.invalidate();
  }

  // ---- words on the page

  setStatus(s: MapStatus): void {
    this.status = s;
    this.renderStatus();
  }

  /** The element view's own lines, above the map's status. */
  setExtra(node: Node | null): void {
    clear(this.els.extra);
    if (node) this.els.extra.append(node);
  }

  /** On an unsaved layout: what it was made from, said before the notes; null when it is a fresh one. */
  private heldLine: string | null = null;

  /**
   * The press that lays the picture out anew, with what this one was made from: the press in the quiet row, the
   * words first among the notes. On a phone, whose quiet row has no room, the two share a row of their own.
   */
  setAgain(words: string | null, press: HTMLButtonElement): void {
    if (isPhone()) return this.setExtra(h('p', { class: 'held3d' }, ...(words ? [words, ' '] : []), press));
    this.heldLine = words;
    press.classList.add('quiet');
    this.els.quiet.querySelector('.again3d')?.remove();
    this.els.quiet.append(press);
  }

  private renderStatus(): void {
    const box = this.els.lines;
    clear(box);
    const line = (text: string, cls = '') => box.append(h('p', { class: cls }, text));
    // Over a layout with a depth, plain sentences run on in one paragraph, under every line that waits or asks.
    const run = this.reading.kind === 'layout3d' ? h('p', { class: 'run' }) : null;
    const note = (text: string, cls: string) => (run ? run.append(...(run.firstChild ? [' '] : []), h('span', { class: cls }, text)) : line(text, cls));
    if (this.heldLine) note(this.heldLine, 'note held3d');
    const s = this.scene;
    // Until every read has landed the count line says it is partial: a Zone or a link not read yet is not none.
    const counts = !s ? '' : this.host.counts ? this.host.counts(s) : this.unsaved ? elementsLine(s.counts) : s.complete ? countsLine(s.counts) : partialCountsLine(s.counts, this.status.read ?? { pins: false, zones: false, stopped: false });
    if (this.els.counts.textContent !== counts) this.els.counts.textContent = counts;
    if (this.line3d) {
      const l = this.line3d;
      if (l.retry) box.append(h('p', { class: `${l.cls} line3d`, role: 'alert' }, l.text + ' ', button(l.retry, () => this.retry3d(l.how === 'reload'), { class: 'retry' })));
      else line(l.text, `${l.cls} line3d`);
    }
    if (this.is3d) for (const n of this.notes3d) note(n, 'note line3d');
    if (this.status.progress) line(this.status.progress, 'progress');
    if (this.status.long) line(this.status.long, 'progress');
    if (this.status.wait) line(this.status.wait, 'wait');
    if (this.status.failure) {
      const f = this.status.failure;
      box.append(h('p', { class: 'failure', role: 'alert' }, f.text + ' ', button('Try again', f.retry, { class: 'retry' })));
    }
    if (this.status.drawing) box.append(h('p', { class: 'failure drawing', role: 'alert' }, this.status.drawing));
    for (const url of this.pictures.keys()) {
      const pic = this.pictures.get(url)!;
      const whose = this.ground?.picture === url ? "The ground's picture" : 'The picture';
      // One held here is there in a moment, and says nothing on the way.
      if (pic.isHeld && pic.state !== 'failed') continue;
      if (pic.state === 'reading') line(`${whose} is being read.`, 'progress');
      else if (pic.state === 'decoding') line(`${whose} is being decoded.`, 'progress');
      else if (pic.state === 'failed') {
        box.append(h('p', { class: 'failure' }, pic.said ? `${pic.said} ` : `${whose} did not load; the map is drawn without it. `, pic.again ? button('Try again', () => this.retryPicture(url), { class: 'retry' }) : null));
      } else if (pic.said) note(pic.said, 'note');
    }
    if (s) {
      const o = outLine(s);
      if (o) note(o, 'out');
    }
    for (const n of this.status.notes) note(n, 'note');
    const c = this.status.count;
    if (c) {
      if (c.retry) box.append(h('p', { class: `${c.cls} unplaced`, role: 'alert' }, c.text + ' ', button('Try again', c.retry, { class: 'retry' })));
      else if (c.cls === 'note') note(c.text, 'note unplaced');
      else line(c.text, `${c.cls} unplaced`);
    }
    if (run?.firstChild) box.append(run);
    this.renderAbout();
    this.layoutChanged();
  }

  /**
   * How the picture was made, said under the List rather than over the map: the frame a map with no
   * written size takes, points above its depth, and what the page hands in (`status.about`).
   */
  private aboutLines(): string[] {
    const out: string[] = [];
    const s = this.scene;
    if (s) {
      // A size written as 0 or below is said as such: the file holds it, the drawing cannot use it.
      const notAbove0 = [this.reading.width, this.reading.height].some((n) => n !== null && n <= 0);
      const lead = notAbove0 ? 'This map’s written size is not above 0' : 'This map has no written size';
      if (s.frame.from === 'picture') out.push(`${lead}; it takes its picture’s size.`);
      else if (s.frame.from === 'points') out.push(`${lead}; it is sized to fit its pins, regions and lines.`);
      else if (s.frame.from === 'plan') {
        // One side written (above 0), the other missing: said as one side, never as no size at all.
        const written = [this.reading.width, this.reading.height].filter((n) => n !== null && n > 0).length;
        out.push(written === 1 ? 'This map’s written size is missing on one side; that side is drawn at least 2,000 long, longer where its pins, regions and lines reach.' : `${lead}; it is drawn at least 2,000 wide and 2,000 high, larger where its pins, regions and lines reach.`);
      }
      else if (s.frame.from === 'none' && notAbove0) out.push(`${lead}; it is drawn at a size of its own.`);
      if (this.reading.depth !== null && s.zMax !== null && s.zMax > this.reading.depth) out.push(`Some of its pins, regions and lines stand higher than the map’s depth of ${this.reading.depth}; they are drawn where written.`);
    }
    out.push(...(this.status.about ?? []));
    return out;
  }

  /** The overlays changed size (a status line, the element head's maps): keep the selection clear. */
  layoutChanged(): void {
    if (this.holdClear) this.keepClear();
  }

  private retryPicture(url: string): void {
    const old = this.pictures.get(url);
    old?.close();
    const pic = new Picture(url, () => this.pictureChanged(pic), () => this.pictureWant(url), undefined, this.host.held?.(url) ?? null, this.host.picture?.(url) ?? null);
    this.pictures.set(url, pic);
    void pic.load();
    this.renderStatus();
  }

  private renderReadout(): void {
    const el = this.els.readout;
    if (!el) return;
    const own = this.reading.picture ? this.pictures.get(this.reading.picture) : this.ground?.picture ? this.pictures.get(this.ground.picture) : undefined;
    const f = (n: number | null) => (n === null ? 'none' : n.toFixed(1));
    const parts = [
      this.is3d ? 'the 3D view (the ground picture as a texture)' : 'the flat view',
      `picture first draw ${f(this.stats.firstPictureDrawMs)} ms after open`,
      own ? `picture read ${f(own.times.readMs)} ms, first copy ${f(own.times.firstCopyMs)} ms, all copies ${f(own.times.allCopiesMs)} ms` : 'no picture',
      `frame p50 ${f(p50(this.stats.frames))} ms, p95 ${f(p95(this.stats.frames))} ms over ${this.stats.frames.length} frames`,
      `draw p95 ${f(p95(this.stats.draws))} ms`,
      `list derive ${f(this.scene?.ms ?? null)} ms, ${this.scene?.items.length ?? 0} items`,
    ];
    el.textContent = parts.join(' · ');
    el.dataset.firstDraw = f(this.stats.firstPictureDrawMs);
    el.dataset.p95 = f(p95(this.stats.frames));
    el.dataset.p50 = f(p50(this.stats.frames));
    el.dataset.frames = String(this.stats.frames.length);
    el.dataset.drawP95 = f(p95(this.stats.draws));
  }

  // ---- what an item is, in words

  private nameOf(element: string | null, pinId?: string): string {
    if (!element) {
      const row = pinId ? this.host.pinRow(pinId) : undefined;
      const n = row && typeof row.name === 'string' && row.name.trim() ? row.name : null;
      return n ?? 'A pin that places nothing';
    }
    const info = this.host.infoOf(element);
    return this.called(info);
  }

  /**
   * What an element is called (`nameWords`): its name; a body served with no name says so; else "Not
   * read yet" while the Map's reads have not all landed, and "cannot see" only once they have.
   */
  private called(info: ElementInfo): string {
    return nameWords(info, this.unsaved || !!this.scene?.complete);
  }

  itemWords(id: string): string {
    const it = this.whole?.byId.get(id);
    if (!it) return '';
    if (it.kind === 'pin') return this.nameOf(it.element, it.pin);
    if (it.kind === 'zone') return it.name ?? this.nameOf(it.element);
    if (it.kind === 'line') {
      const fields = [...new Set(it.edges.map((e) => fieldLabel(e.field).toLowerCase()))].join(', ');
      return `${this.nameOf(it.a)}, ${this.nameOf(it.b)}: ${fields}`;
    }
    if (it.kind === 'label') return it.text;
    return '';
  }

  // ---- the card

  clearSelection(): void {
    const hadFocus = this.els.panel.contains(document.activeElement);
    this.selection.clear();
    this.offAsk = null;
    this.selectOnDraw = null;
    this.focusLinkTo = false;
    this.sketchSelected = null;
    this.many = [];
    this.peek = false;
    this.holdClear = false;
    this.focusHeld = false;
    this.fromPeek = false;
    this.renderCard();
    this.invalidate();
    // The card is gone: the keyboard's focus goes back to the map drawn, never to the page.
    if (hadFocus) (this.surface?.canvas ?? this.canvas).focus({ preventScroll: true });
  }

  /** Close on the card: the whole card opened by Details folds back to its peek, else the selection ends. */
  private closeCard(): void {
    if (!this.fromPeek) return this.clearSelection();
    this.fromPeek = false;
    this.peek = true;
    this.renderCard();
    this.els.card.querySelector<HTMLButtonElement>('.details')?.focus({ preventScroll: true });
  }

  select(ids: string[], centre = false): void {
    this.selection = new Set(ids);
    this.offAsk = null;
    this.selectOnDraw = null;
    this.focusLinkTo = false;
    this.many = [];
    this.peek = false;
    this.focusHeld = false;
    this.fromPeek = false;
    this.clearPending = true;
    this.holdClear = true;
    if (centre && this.scene && this.surface && this.is3d) {
      const it = this.whole?.byId.get(ids[0]);
      const at = it?.kind === 'pin' ? [it.x, it.y, it.z] : it?.kind === 'zone' ? [(it.bbox[0] + it.bbox[2]) / 2, (it.bbox[1] + it.bbox[3]) / 2, this.reading.groundZ] : null;
      if (at) {
        this.place3d((sf) => sf.centreOn(at[0], at[1], at[2]));
      }
    } else if (centre && this.scene && this.camera) {
      const it = this.whole?.byId.get(ids[0]);
      const at = it?.kind === 'pin' ? [it.x, it.y] : it?.kind === 'zone' ? [(it.bbox[0] + it.bbox[2]) / 2, (it.bbox[1] + it.bbox[3]) / 2] : null;
      if (at) {
        this.camera = { ...this.camera, cx: at[0], cy: at[1] };
        this.settled = true;
        this.scheduleRest(0);
      }
    }
    this.renderCard();
    // The card stands at the panel's top: a selection made from a scrolled List starts the sheet there.
    this.els.panel.scrollTop = 0;
    this.invalidate();
  }

  selectElement(el: string, centre = false): void {
    const ids = this.whole?.byElement.get(el) ?? [];
    if (ids.length) this.select(ids, centre);
  }

  private showPanel(): void {
    const open = this.tool ? !!this.tool.form : this.selection.size > 0 || !!this.sketchSelected || this.listOpen || this.boardOpen;
    this.els.panel.hidden = !open;
    this.root.classList.toggle('panel-open', open);
    // Under a phone's sheet nobody can stop it: play ends there.
    if (this.time.playing && !this.time.el.offsetParent) this.time.stop();
    if (this.peek) this.root.style.setProperty('--peek-h', `${this.els.panel.offsetHeight}px`);
    // The names are placed again around the card as it now stands (opened, closed, or grown).
    this.scheduleRest(0);
    if (this.clearPending) {
      this.clearPending = false;
      this.keepClear();
    }
    if (!open && this.aside) {
      const { from, to } = this.aside;
      this.aside = null;
      if (this.camera === to) {
        this.camera = from;
        this.invalidate();
      }
    }
  }

  /** On a phone, where the page moved the map for the sheet: it goes back when the sheet closes, unless the person moved it since. */
  private aside: { from: Camera; to: Camera } | null = null;

  private moveAside(to: Camera): void {
    if (isPhone() && this.camera) this.aside = { from: this.aside?.to === this.camera ? this.aside.from : this.camera, to };
    this.camera = to;
    this.settled = true;
    this.scheduleRest(0);
    this.invalidate();
  }

  /**
   * On a phone a selected region or line stands in the part the sheet leaves free: the whole picture in its
   * middle where it has the room, else the region's own middle there, and no more ground beside the picture
   * than need be.
   */
  private showRegion(z: ZoneItem): void {
    if (!isPhone() || this.is3d || !this.camera || !this.scene || this.els.panel.hidden) return;
    const root = this.root.getBoundingClientRect();
    const sheet = this.els.panel.getBoundingClientRect().top - root.top;
    if (sheet <= this.view.h * 0.3) return;
    const top = this.els.head.getBoundingClientRect().bottom - root.top;
    const c = this.camera;
    const [x0, y0] = toScreen(c, this.view, 0, this.scene.frame.h);
    const [x1, y1] = toScreen(c, this.view, this.scene.frame.w, 0);
    const [zx0, zy0] = toScreen(c, this.view, z.bbox[0], z.bbox[3]);
    const [zx1, zy1] = toScreen(c, this.view, z.bbox[2], z.bbox[1]);
    /** How far one axis moves: the picture [a, b] and the region [p, q] in the free part [lo, hi]. */
    const by = (a: number, b: number, p: number, q: number, lo: number, hi: number) => {
      const mid = (lo + hi) / 2;
      if (b - a <= hi - lo) return mid - (a + b) / 2;
      return Math.max(hi - b, Math.min(lo - a, mid - (p + q) / 2));
    };
    const dx = by(x0, x1, zx0, zx1, 0, this.view.w);
    const dy = by(y0, y1, zy0, zy1, top + 8, sheet - 8);
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    this.moveAside(panBy(c, dx, dy));
  }

  /** Set when a press or the element view selects: the selected Pin is then kept clear of the card. */
  private clearPending = false;

  /**
   * The page moves the camera (never written to the address) so the selected Pin stands in the
   * part of the map the bar, the status lines and the card or sheet leave free.
   */
  private keepClear(): void {
    const s = this.scene;
    if (!s || (!this.camera && !this.is3d)) return;
    const pins = [...this.selection].map((id) => s.byId.get(id)).filter((it): it is PinItem => it?.kind === 'pin');
    const pin = pins[0];
    // A sketch just made (its card opened at once) is kept clear as a selected Pin is: flat only.
    const sketch = !pin && this.sketchSelected && !this.is3d ? this.sketchList().find((k) => k.id === this.sketchSelected) ?? null : null;
    if (!pin && !sketch) {
      const zone = [...this.selection].map((id) => s.byId.get(id)).find((it): it is ZoneItem => it?.kind === 'zone');
      if (zone) this.showRegion(zone);
      return;
    }
    const root = this.root.getBoundingClientRect();
    const top = this.els.head.getBoundingClientRect().bottom - root.top;
    let right = this.view.w;
    let bottom = this.view.h;
    if (!this.els.panel.hidden) {
      const p = this.els.panel.getBoundingClientRect();
      if (p.top - root.top > this.view.h * 0.3) bottom = p.top - root.top;
      else right = p.left - root.left;
    }
    bottom = Math.min(bottom, this.view.h - this.timeInset());
    // The zoom column (beside an open card, at its left) is kept off the selected Pins too.
    const z = this.root.querySelector<HTMLElement>('.zoom')?.getBoundingClientRect();
    const zoom = z && z.width > 0 ? [z.left - root.left, z.top - root.top, z.right - root.left, z.bottom - root.top] : null;
    if (bottom - top < 60 || right < 60) return;
    const tx = right / 2;
    const ty = (top + bottom) / 2;
    const m = 24;
    const clear = (x: number, y: number) => x >= m && x <= right - m && y >= top + m && y <= bottom - m
      && !(zoom && x >= zoom[0] - m && x <= zoom[2] + m && y >= zoom[1] - m && y <= zoom[3] + m);
    if (this.surface && this.is3d && pin) {
      const sf = this.surface;
      const p = sf.project(pin.x, pin.y, pin.z);
      if (p && clear(p[0], p[1])) return;
      this.place3d(() => (p ? sf.nudge(pin.x, pin.y, pin.z, p[0], p[1], tx, ty) : sf.centreOn(pin.x, pin.y, pin.z)));
      return;
    }
    if (!this.camera) return;
    // Every selected Pin (a press over several selects them all): their box is kept in the free part,
    // its middle on the free part's middle.
    const pts = (sketch ? [sketch] : pins).map((p) => toScreen(this.camera!, this.view, p.x, p.y));
    const x0 = Math.min(...pts.map((q) => q[0])), x1 = Math.max(...pts.map((q) => q[0]));
    const y0 = Math.min(...pts.map((q) => q[1])), y1 = Math.max(...pts.map((q) => q[1]));
    if (x0 >= m && x1 <= right - m && y0 >= top + m && y1 <= bottom - m && pts.every((q) => clear(q[0], q[1]))) return;
    const sx = (x0 + x1) / 2;
    const sy = (y0 + y1) / 2;
    this.moveAside({ ...this.camera, cx: this.camera.cx + (sx - tx) / this.camera.s, cy: this.camera.cy - (sy - ty) / this.camera.s });
  }

  private renderCard(): void {
    this.drawCard();
    this.renderWhen();
  }

  private drawCard(): void {
    for (const d of this.waymarks) d();
    this.waymarks = [];
    const card = this.els.card;
    // A field or press the board draws again keeps the keyboard (its `data-keep` names it).
    const keep = card.contains(document.activeElement) ? (document.activeElement as HTMLElement).getAttribute('data-keep') : null;
    const s = this.whole;
    // The tool's form has the side card to itself, and is one element: nothing typed in it is drawn again.
    // So is the card of a region that can be changed here.
    const zone = this.tool ? null : this.ownZone();
    const own = this.tool ? this.tool.form : zone && this.many.length < 2 && !this.peek ? this.board?.zones?.cardOf(zone) ?? null : null;
    if (!own || own.parentElement !== card) {
      if (!own || this.tool) this.board?.zones?.leaveCard();
      clear(card);
    }
    if (this.tool) {
      card.classList.remove('peek');
      this.root.classList.remove('peeking');
      card.hidden = !own;
      if (own && own.parentElement !== card) card.append(own);
      this.showPanel();
      return;
    }
    if (own && zone && s) {
      card.classList.remove('peek');
      this.root.classList.remove('peeking');
      card.hidden = false;
      if (own.parentElement !== card) card.append(h('div', { class: 'card-bar' }, button('Close', () => this.closeCard(), { class: 'close' })), own);
      const head = own.querySelector<HTMLElement>('h2')!;
      this.mountMark(head, zone, 'zone', head.dataset.name ?? '');
      card.querySelector('.zone-rest')?.remove();
      const items = [...this.selection].map((id) => s.byId.get(id)).filter((x): x is Item => !!x);
      const rest = this.elementBlock(zone, items, true);
      rest.classList.add('zone-rest');
      if (rest.childNodes.length) card.append(rest);
      if (keep) card.querySelector<HTMLElement>(`[data-keep="${CSS.escape(keep)}"]`)?.focus({ preventScroll: true });
      this.showPanel();
      return;
    }
    // An ask about Pins no longer selected and drawn here is over.
    if (this.offAsk && !this.offAsk.every((pin) => this.selection.has(`pin:${pin}`) && s?.byId.has(`pin:${pin}`))) this.offAsk = null;
    const sketchCard = this.sketchSelected ? this.board?.sketchCard?.(this.sketchSelected) ?? null : null;
    if (this.sketchSelected && !sketchCard) this.sketchSelected = null;
    if (sketchCard) {
      card.classList.remove('peek');
      this.root.classList.remove('peeking');
      card.hidden = false;
      card.append(h('div', { class: 'card-bar' }, button('Close', () => this.selectSketch(null), { class: 'close' })), sketchCard);
      if (keep) card.querySelector<HTMLElement>(`[data-keep="${CSS.escape(keep)}"]`)?.focus({ preventScroll: true });
      this.showPanel();
      return;
    }
    const peeking = this.peek && !!s && this.selection.size > 0;
    card.classList.toggle('peek', peeking);
    this.root.classList.toggle('peeking', peeking);
    if (!s || !this.selection.size) {
      card.hidden = true;
      this.showPanel();
      return;
    }
    card.hidden = false;
    if (this.peek && this.focus) {
      const info = this.host.infoOf(this.focus);
      const first = firstItem(s, this.selection);
      const type = info.type ?? (first?.kind === 'pin' ? first.elementType : first?.kind === 'zone' ? 'zone' : null);
      const details = button('Details', () => {
        this.peek = false;
        this.focusHeld = false;
        this.fromPeek = true;
        this.clearPending = true;
        this.renderCard();
        // The keyboard's focus follows into the sheet, on the element's name.
        const name = this.els.card.querySelector<HTMLElement>('.block h2');
        name?.setAttribute('tabindex', '-1');
        name?.focus({ preventScroll: true });
      }, { class: 'details' });
      card.append(h('div', { class: 'peek-bar' },
        h('h2', { class: 'peek-name' }, this.called(info), h('span', { class: 'type' }, ` · ${typeName(type)}`)),
        details,
        button('Close', () => this.closeCard(), { class: 'close' })));
      this.showPanel();
      return;
    }
    card.append(h('div', { class: 'card-bar' }, button('Close', () => this.closeCard(), { class: 'close' })));
    if (this.many.length > 1) {
      card.append(h('p', { class: 'many' }, `${plural(this.many.length, 'pin')} under that press:`));
      const ul = h('ul', { class: 'rows' });
      for (const id of this.many) ul.append(h('li', {}, button(this.itemWords(id), () => this.select([id]))));
      card.append(ul);
      this.showPanel();
      return;
    }
    const items = [...this.selection].map((id) => s.byId.get(id)).filter((x): x is Item => !!x);
    // Delete over several selected Pins asks once for them all, at the card's top.
    if (this.offAsk && this.offAsk.length > 1) card.append(this.offConfirm(this.offAsk));
    const elements = [...new Set(items.filter((i) => i.kind === 'pin' || i.kind === 'zone').map((i) => i.element ?? `none:${i.id}`))];
    for (const el of elements) card.append(this.elementBlock(el, items));
    for (const line of items.filter((i): i is LineItem => i.kind === 'line')) card.append(this.lineBlock(line));
    if (keep) card.querySelector<HTMLElement>(`[data-keep="${CSS.escape(keep)}"]`)?.focus({ preventScroll: true });
    // A sketch just made an element: the keyboard on its Link to, once Link to can be pressed.
    if (this.focusLinkTo) {
      const to = card.querySelector<HTMLButtonElement>('.link-to');
      if (to && !to.disabled) {
        this.focusLinkTo = false;
        to.focus({ preventScroll: true });
      }
    }
    this.showPanel();
  }

  /** The one region or line of this Map the selection is, by its element; else null. */
  private ownZone(): string | null {
    const s = this.whole;
    if (!s || !this.selection.size) return null;
    const items = [...this.selection].map((id) => s.byId.get(id));
    const el = items[0]?.element ?? null;
    if (!el || !items.every((i) => i && i.element === el && (i.kind === 'zone' || i.kind === 'pin'))) return null;
    return items.some((i) => i!.kind === 'zone' && i!.source === this.reading.id) ? el : null;
  }

  /** The OnlyWorlds mark beside an element's name, which opens it in other OnlyWorlds tools. */
  private mountMark(name: HTMLElement, el: string, type: string, called: string): void {
    if (!this.host.world) return;
    try {
      const dispose = mountWaymark(name, {
        world: { id: this.host.world.id, name: this.host.world.name },
        element: { id: el, type: type.toLowerCase(), name: called },
        reader: this.host.waymarkReader,
        tool: 'mapper',
        phone: isPhone(),
      });
      this.waymarks.push(dispose);
    } catch {
      /* an id the waymark refuses: the name stands alone */
    }
  }

  /** An element's part of the card. `bare`: its head is drawn already (a region that can be changed here). */
  private elementBlock(el: string, items: Item[], bare = false): HTMLElement {
    const s = this.whole!;
    if (el.startsWith('none:')) {
      const pin = items.find((i) => i.id === el.slice(5)) as PinItem | undefined;
      return h('div', { class: 'block' }, h('h2', {}, this.nameOf(null, pin?.pin)), h('p', { class: 'type' }, 'A pin that names no element'));
    }
    const info = this.host.infoOf(el);
    const mine = (s.byElement.get(el) ?? []).map((id) => s.byId.get(id)).filter((x): x is PinItem | ZoneItem => !!x);
    const pins = mine.filter((i): i is PinItem => i.kind === 'pin');
    const zones = mine.filter((i): i is ZoneItem => i.kind === 'zone');
    const type = info.type ?? pins[0]?.elementType ?? (zones.length ? 'zone' : null);
    const name = h('h2', { class: 'el-name' }, this.called(info));
    const block = h('div', { class: 'block' });
    if (!bare) {
      block.append(name, h('p', { class: 'type' }, zones.length ? `${shapeName(zones[0].shape)} · ${plural(zones[0].points.length, 'point')}` : typeName(type)));
      // What a Zone is, by its supertype and subtype (or its Markers'), when it says: "River" (a shape word as the supertype is left out).
      for (const said of new Set(zones.map((z) => z.said).filter((x): x is string => !!x))) block.append(h('p', { class: 'kind-said' }, said));
      if (info.name && type) this.mountMark(name, el, type, info.name);
    }
    const maps = this.opensOf(el);
    if (maps.length) block.append(this.waysIn(maps));
    const board = this.board;
    if (this.host.makeMapOf && type?.toLowerCase() === 'location' && pins.some((p) => p.source === this.reading.id)) {
      block.append(h('p', { class: 'make-map-of' }, isPhone() ? h('span', { class: 'hint' }, MADE_AT_A_COMPUTER) : button(MAP_OF_LOCATION, () => this.host.makeMapOf!(el), { class: 'map-of-location', 'data-keep': `map-of-${el}` })));
    }
    if (board) {
      for (const p of pins) {
        if (p.source !== this.reading.id) continue;
        // Its press asks once, in place of the press.
        if (this.offAsk?.length === 1 && this.offAsk[0] === p.pin) {
          block.append(this.offConfirm(this.offAsk));
          continue;
        }
        const off = button(TAKE_OFF, () => this.askOff([p.pin]), { class: 'danger take-off', 'data-keep': `take-off-${p.pin}` });
        off.disabled = board.saving().has(p.pin);
        block.append(h('p', { class: 'take-off-row' }, off, ' ', h('span', { class: 'hint' }, board.canPutBack(p.pin) ? STAYS_LINE : `${STAYS_LINE} ${NO_UNDO_LINE}`)));
        if (window.matchMedia('(pointer: coarse)').matches) block.append(h('p', { class: 'hint hold-line' }, HOLD_LINE));
      }
      // Link to… once per element, from its first Pin on this Map.
      const first = pins.find((p) => p.source === this.reading.id);
      const link = first ? board.linkCard?.(first.pin, el) : null;
      if (link) block.append(link);
    }
    if (!bare && zones.length && zones.every((z) => z.source !== this.reading.id)) block.append(h('p', { class: 'pos' }, 'On the ground’s map.'));
    const note = !bare && zones.some((z) => z.source === this.reading.id) ? board?.zones?.cardNote() : null;
    if (note) block.append(h('p', { class: 'note' }, note));
    if (info.hidden) block.append(h('p', { class: 'note' }, 'Marked hidden: its pin is drawn, its links are not.'));
    if (info.knownOf) block.append(h('p', { class: 'note' }, 'Known of: only its name is served to this reader, so it draws no links.'));
    // Its links on this map, from the lines that touch it.
    const lines = s.items.filter((i): i is LineItem => i.kind === 'line' && (i.a === el || i.b === el));
    if (lines.length) {
      block.append(h('h3', {}, `Linked on this map (${lines.length})`));
      const ul = h('ul', { class: 'rows' });
      const rows = lines
        .map((l) => {
          const other = l.a === el ? l.b : l.a;
          return { other, said: l.edges.map((e) => this.edgeWords(e)) };
        })
        .sort((a, b) => byName(a.said.join('\n'), b.said.join('\n')));
      // Each link its own line inside its row, never joined by semicolons.
      for (const r of rows) {
        const b = button('', () => this.selectElement(r.other, true), { class: 'link-row' });
        r.said.forEach((t, i) => {
          if (i) b.append(h('br'));
          b.append(h('span', { class: 'link-line' }, t));
        });
        ul.append(h('li', {}, b));
      }
      block.append(ul);
    } else if (!bare && this.scene?.complete && info.name && !this.hidden.has('line')) block.append(h('p', { class: 'note' }, 'No links to anything else on this map.'));
    else if (this.hidden.has('line') && lines.length === 0 && s.counts.lines === 0) {
      /* nothing to say */
    }
    return block;
  }

  /** Go in, on the card of a place that has a map of its own; a place with several lists them, each a press. */
  private waysIn(maps: readonly string[]): HTMLElement {
    const go = (id: string, text: string) => button(text, () => this.goIn(id), { class: 'go-in', 'data-keep': `go-in-${id}`, 'data-map': id });
    if (maps.length === 1) return h('p', { class: 'ways-in' }, go(maps[0], 'Go in'), ' ', h('span', { class: 'hint' }, `Opens the map ${this.host.mapName(maps[0])}.`));
    const ul = h('ul', { class: 'rows' });
    for (const id of maps) ul.append(h('li', {}, go(id, this.host.mapName(id))));
    return h('div', { class: 'ways-in' }, h('h3', {}, `Go in (${maps.length} maps)`), ul);
  }

  /** The Maps this one stands in, over its name, each a press; null when it stands in none. */
  private pathRow(): HTMLElement | null {
    const path = this.host.path ?? [];
    if (!path.length) return null;
    const row = h('nav', { class: 'path', 'aria-label': 'The maps this one stands in' });
    const mark = (cls = '') => h('span', { class: `path-mark${cls}`, 'aria-hidden': 'true' }, '›');
    path.forEach((s, i) => {
      const middle = i > 0 && i < path.length - 1 ? ' middle' : '';
      if (i === 1 && middle) {
        const more = button('…', () => {
          row.classList.remove('folded');
          row.classList.add('opened');
          row.querySelector<HTMLElement>('.path-step.middle')?.focus();
          this.layoutChanged();
        }, { class: 'path-more', 'aria-label': `Show the ${plural(path.length - 2, 'map')} between`, title: `${plural(path.length - 2, 'map')} between` });
        row.append(more, mark(' path-more-mark'));
      }
      row.append(button(s.name, () => this.host.goIn(s.id), { class: `path-step${middle}`, title: s.name, 'data-map': s.id }), mark(middle));
    });
    return row;
  }

  /**
   * Take off this map asked about (its card's press, or Delete): the card says what goes, with Take off
   * in the danger colour and Cancel; the keyboard's focus on Take off.
   */
  private askOff(pins: string[], from: 'map' | 'press' = 'press'): void {
    if (!this.board || !pins.length) return;
    this.offAsk = pins;
    this.offFrom = from;
    this.renderCard();
    this.els.card.querySelector<HTMLElement>('.take-off-yes')?.focus({ preventScroll: true });
  }

  private offConfirm(pins: string[]): HTMLElement {
    const board = this.board!;
    const q = h('p', { class: 'take-off-q', id: 'take-off-q' }, offAskWords([...new Set(pins.map((pin) => this.itemWords(`pin:${pin}`)))], pins.every((pin) => board.canPutBack(pin))));
    const yes = button(TAKE_OFF_YES, () => {
      this.offAsk = null;
      board.takeOut(pins);
      // Refused before sending (a write on it began meanwhile): the card stands as it was.
      if (this.selection.size) this.renderCard();
    }, { class: 'danger take-off-yes', 'data-keep': 'take-off-yes', 'aria-describedby': 'take-off-q' });
    yes.disabled = pins.some((pin) => board.saving().has(pin));
    // A held key's repeat never confirms: the Enter that opened the ask, still down, presses nothing.
    yes.addEventListener('keydown', (e) => {
      if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
    });
    const no = button('Cancel', () => {
      const from = this.offFrom;
      this.offAsk = null;
      this.renderCard();
      // The keyboard goes back where the ask came from: the map after Delete, the card's press after the press.
      if (from === 'map') (this.surface?.canvas ?? this.canvas).focus({ preventScroll: true });
      else this.els.card.querySelector<HTMLElement>(`[data-keep="${CSS.escape(`take-off-${pins[0]}`)}"]`)?.focus({ preventScroll: true });
    }, { class: 'quiet take-off-no', 'data-keep': 'take-off-no' });
    return h('div', { class: 'take-off-ask', role: 'group', 'aria-labelledby': 'take-off-q' }, q, h('p', { class: 'take-off-row' }, yes, ' ', no));
  }

  /** One link in the words Link to offers, read from the end that holds it: "Drip Plaza: part of Puddleton". */
  private edgeWords(e: { source: string; field: string; target: string }): string {
    return linkWords(this.nameOf(e.source), this.typeOfEnd(e.source), e.field, this.nameOf(e.target));
  }

  /** The holder's type as the scene reads it (a Pin's element type), else the element's own, else null. */
  private typeOfEnd(el: string): string | null {
    const s = this.whole;
    const first = s ? (s.byElement.get(el) ?? []).map((id) => s.byId.get(id)).find((it) => it?.kind === 'pin') : undefined;
    const t = first?.kind === 'pin' ? first.elementType : this.host.infoOf(el).type;
    return t ? t.toLowerCase() : null;
  }

  private lineBlock(l: LineItem): HTMLElement {
    const a = this.nameOf(l.a);
    const b = this.nameOf(l.b);
    const ul = h('ul', { class: 'rows' });
    for (const e of l.edges) ul.append(h('li', {}, this.edgeWords(e)));
    return h('div', { class: 'block' },
      h('h2', {}, `${a} and ${b}`),
      h('p', { class: 'type' }, `A link line (${plural(l.edges.length, 'link')})`),
      ul,
      h('p', { class: 'ends' }, button(a, () => this.selectElement(l.a, true)), ' ', button(b, () => this.selectElement(l.b, true))));
  }

  // ---- the List view: one row per element the Map places

  private toggleList(): void {
    this.listOpen = !this.listOpen;
    this.els.listBtn.setAttribute('aria-pressed', String(this.listOpen));
    this.els.list.hidden = !this.listOpen;
    if (this.listOpen) this.renderList();
    this.showPanel();
  }

  private renderList(): void {
    const box = this.els.list;
    clear(box);
    const s = this.scene;
    if (!s) return;
    const complete = this.unsaved || s.complete;
    const rows = [...s.byElement.entries()].map(([el, ids]) => {
      const first = s.byId.get(ids[0]) as PinItem | ZoneItem;
      const info = this.host.infoOf(el);
      const type = info.type ?? (first.kind === 'pin' ? first.elementType : 'zone');
      const where = first.kind === 'pin' ? `${first.x}, ${first.y}${first.z ? `, height ${first.z}` : ''}` : plural(first.points.length, 'point');
      const said = first.kind === 'zone' ? shapeName(first.shape) : typeName(type);
      const at: [number, number] = first.kind === 'pin' ? [first.x, first.y] : [Infinity, Infinity];
      return { el, name: (first.kind === 'zone' && first.name) || this.called(info), type, said, where: this.unsaved ? null : where, unread: !info.name && !info.served && !complete, at };
    });
    // Rows not read yet follow the read ones, by type then position, so the alphabet stays whole while it fills.
    rows.sort((a, b) => Number(a.unread) - Number(b.unread) || (a.unread ? byName(typeName(a.type), typeName(b.type)) || a.at[0] - b.at[0] || a.at[1] - b.at[1] : 0) || byName(a.name, b.name));
    // How the picture was made first, so it is in reach however many rows follow.
    if (isPhone()) box.append(this.namesBtn);
    box.append(this.aboutBox, h('h2', {}, `${this.layoutWords ? 'On this layout' : 'On this map'} (${rows.length})`));
    const ul = h('ul', { class: 'rows list-rows' });
    for (const r of rows) {
      const b = button('', () => this.selectElement(r.el, true), { class: 'row' });
      b.append(h('span', { class: 'row-name' }, r.name), h('span', { class: 'row-meta' }, r.where ? `${r.said} · ${r.where}` : r.said));
      ul.append(h('li', {}, b));
    }
    box.append(ul);
    // The board's sketch elements, after the placed ones, marked as sketches (not saved, so not counted above).
    const sketches = [...this.sketchList()].sort((a, b) => byName(a.name, b.name));
    this.listSketchKey = this.sketchRowsKey();
    if (sketches.length) {
      box.append(h('h3', { class: 'sketch-rows-h' }, `Sketch elements (${sketches.length})`));
      const sl = h('ul', { class: 'rows sketch-rows' });
      for (const k of sketches) {
        const b = button('', () => this.selectSketch(k.id), { class: 'row sketch-row', 'data-sketch': k.id });
        b.append(h('span', { class: 'row-name' }, k.name), h('span', { class: 'row-meta' }, `${SKETCH_ROW_WORDS} · ${Math.round(k.x)}, ${Math.round(k.y)}`));
        sl.append(h('li', {}, b));
      }
      box.append(sl);
    }
    this.renderAbout();
  }

  /** The List's last part: how the picture was made, redrawn alone so a status line never moves a focus in the List. */
  private aboutBox: HTMLElement = h('div', { class: 'about' });

  private renderAbout(): void {
    const box = this.aboutBox;
    clear(box);
    const about = this.aboutLines();
    if (about.length) box.append(h('h2', {}, this.layoutWords ? 'About this layout' : 'About this map'), ...about.map((t) => h('p', { class: 'note' }, t)));
  }

  private toggleLines(): void {
    this.linesOn = !this.linesOn;
    if (this.linesOn) this.hidden.delete('line');
    else this.hidden.add('line');
    this.els.linesBtn.setAttribute('aria-pressed', String(this.linesOn));
    for (const id of [...this.selection]) if (this.whole?.byId.get(id)?.kind === 'line' && !this.linesOn) this.selection.delete(id);
    this.renderCard();
    this.invalidate();
  }

  get linesShown(): boolean {
    return this.linesOn;
  }

  /** The 3D camera's place and whether the ground's picture is on its plane (for a walk). */
  walk3d(): { cam: number[] | null; picture: boolean; draws: number; stems: number; focus: { pins: number; lines: number } | null; look: 'dots' | 'icons' | null; from: number | null; icons: number } {
    const s = this.surface;
    return {
      cam: s ? s.camera.position.toArray().map((v) => Math.round(v)) : null,
      picture: !!s?.drewPicture,
      draws: s?.draws ?? 0,
      stems: s?.stemCount ?? 0,
      focus: s?.focusShown ? { ...s.focusShown } : null,
      look: s ? (s.iconsOn ? 'icons' : 'dots') : null,
      from: s ? s.iconFrom : null,
      icons: s?.iconCount() ?? 0,
    };
  }

  /** A Pin as the 3D view draws it now, for a walk: where (client px), its width and drawn radius (CSS px), an icon or not. */
  drawn3d(id: string): { x: number; y: number; px: number; r: number; icon: boolean } | null {
    const it = this.scene?.byId.get(id);
    const s = this.surface;
    if (!s || !this.is3d || it?.kind !== 'pin') return null;
    const at = this.pointOnScreen(it.x, it.y, it.z);
    if (!at) return null;
    if (!s.iconsOn) return { ...at, px: 9, r: 4.5, icon: false };
    const d = s.drawnOf(it);
    return { ...at, px: d.px, r: d.r, icon: d.icon };
  }

  /** The 3D view's frame time, the GPU waited for, and the renderer it timed (for a walk's bench). */
  bench3d(frames: number): { ms: number; gpu: string } | null {
    const s = this.surface;
    return s && this.is3d ? { ms: s.bench(frames), gpu: s.gpu() } : null;
  }

  /** Where a Pin item stands on screen, in client pixels, in whichever view is drawn (for a walk). */
  screenPoint(id: string): { x: number; y: number } | null {
    const it = this.scene?.byId.get(id);
    if (!it || it.kind !== 'pin') return null;
    return this.pointOnScreen(it.x, it.y, it.z);
  }

  /** Where a point in the Map's frame stands on screen, in client pixels (flat ignores z; for a walk). */
  pointOnScreen(x: number, y: number, z: number): { x: number; y: number } | null {
    const r = (this.surface?.canvas ?? this.canvas).getBoundingClientRect();
    if (this.surface && this.is3d) {
      const p = this.surface.project(x, y, z);
      return p ? { x: r.left + p[0], y: r.top + p[1] } : null;
    }
    if (!this.camera) return null;
    const [sx, sy] = toScreen(this.camera, this.view, x, y);
    return { x: r.left + sx, y: r.top + sy };
  }

  /** Try again (or Try 3D again) under a failed 3D view: the address drops `view=flat` if it held one. */
  private retry3d(reload: boolean): void {
    this.host.writer.setView(this.reading.id, false);
    if (reload) location.reload();
    else void this.start3d();
  }

  destroy(): void {
    this.destroyed = true;
    this.stop3d();
    cancelAnimationFrame(this.frameReq);
    clearTimeout(this.restTimer);
    clearTimeout(this.momentTimer);
    this.closeSketchAsk();
    this.time.destroy();
    for (const d of this.disposers) d();
    for (const d of this.waymarks) d();
    for (const p of this.pictures.values()) p.close();
    this.root.remove();
  }
}
