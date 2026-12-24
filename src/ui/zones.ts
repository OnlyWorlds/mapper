// Drawing and changing regions and lines on a board: the Draw press and its two rows, the tool that takes
// the pointer meanwhile, the one line over the map, the form after the last point, and the card of a
// region that is there already. The maths is the core's (core/outline*.ts), the writes are the board's
// (work/zones.ts); here is what a person sees and presses.
//
// One state at a time: drawing, naming what was drawn, or changing an outline. In each the map answers
// to the tool and selects nothing; nothing is sent until Add to the map, or Done.
import type { Outline, Shape, Size, Snap, XY } from '../core/outline';
import { canRemove, insertPoint, landing, movePoint, moveShape, reach, readOutline, removePoint, sameOutline, snapPoints } from '../core/outline';
import { cancel, canFinish, drawn, finish, startDrawing, stroke, undoLast, wouldClose, type Aim, type Drawing } from '../core/outline-draw';
import { zoneRemoved, type Difference } from '../core/outline-diff';
import { nameSpot } from '../core/outline-name';
import { elementSpan, type Span } from '../core/dates';
import { datesLeftWords } from '../core/time-words';
import { linkId, str } from '../core/rows';
import { toneOf } from '../core/tones';
import type { Row, ZoneItem } from '../core/types';
import { FILL_AS_USUAL, kindOf, kindsOffered, SWATCHES, zoneColour, zoneInk, zoneOpacity } from '../core/zone-look';
import {
  AT_A_COMPUTER, deleteAsk, discardAsk, DRAW, DRAW_ROWS, drawingLine, namingLine, NOT_COUNTED_LINE, nounOf, NO_ZONE_NAME, MOVE_POINTS, NOT_SAVED_YET, shapeName, SHAPING_KEYS_LINE, SHAPING_LINE, snapLine, TOO_SMALL_LINE, type ZoneWhat,
} from '../core/zone-words';
import { plural } from '../core/words';
import { DOUBLE_MS } from '../core/ways';
import { isPress } from '../core/outline-trace';
import type { WorldStore } from '../core/store';
import { CENTRE_R, POINT_R, type Overlay } from '../view/outline-overlay';
import type { OpenDrawing } from '../work/board';
import type { ZoneBoard } from '../work/panel-board';
import { button, clear, h, isPhone } from './dom';
import type { MapTool, MapView } from './mapview';
import { snapSaid } from './said';
import { DateFields } from './zone-dates';

/** How near another region's point a point lands on it, and how near the first point a press finishes (screen pixels). */
const SNAP_PX = 10;
const CLOSE_PX = 12;
/** An edge shorter than this on screen has no handle at its middle: it would lie under its ends'. Zoom in for it. */
const MID_FROM_PX = 28;
/** A press this near the last one, or the last point, and as soon as a double press, is that same press (screen pixels). */
const SAME_PX = 6;
/** How far a handle is let slip before it is dragged. */
const DRAG_PX = 4;

export interface ZoneToolsOptions {
  board: ZoneBoard;
  mapId: string;
  /** Where the open map's rows are: a world's store, or a draft's own. */
  store: Pick<WorldStore, 'get' | 'onMap'>;
  /** This map's regions and lines have all been read: before that, what to snap to is not known. */
  zonesRead: () => boolean;
  /** Every Zone of the world, read once, for the kinds its people use. */
  worldZones: () => Promise<Row[]>;
  /** A Zone and its Markers on every map, as the world has them now, for the question before a delete. */
  readZone: (id: string) => Promise<{ zone: Row; markers: Row[]; links: string[] }>;
  /** The board's tools went off for want of a PIN: one more try, in case it is set by now. */
  tryAgain: () => void;
  /** Nothing drawn is in hand any more on a board whose tools are off: the map can be shown as it is for a reader. */
  letGo: () => void;
}

interface Look {
  name: string;
  kind: string;
  colour: string | null;
  opacity: number | null;
}

type State =
  | { k: 'drawing'; d: Drawing; asking: boolean }
  | { k: 'naming'; o: Outline; look: Look; sent: boolean; asking: boolean }
  | { k: 'shaping'; zone: string; look: Look; before: Outline; now: Outline; past: Outline[]; future: Outline[]; chosen: string | null; keyed: string | null; asking: boolean };
type Naming = Extract<State, { k: 'naming' }>;
type Shaping = Extract<State, { k: 'shaping' }>;

/**
 * What was sent, let go of, and then refused: kept with the world's board, in page memory only, until its map
 * has room for it. The form opens again with it, or its points do.
 */
const kept = new WeakMap<ZoneBoard, Kept[]>();
interface Kept {
  map: string;
  s: Naming | Shaping;
  /** What the board knows of it, for the questions before the world is left. */
  d: OpenDrawing;
}
const keptOf = (board: ZoneBoard): readonly Kept[] => kept.get(board) ?? [];
function keep(board: ZoneBoard, list: Kept[]): void {
  kept.set(board, list);
  board.keptDrawings = list.map((x) => x.d);
}
export const keptOn = (board: ZoneBoard, map: string): boolean => keptOf(board).some((x) => x.map === map);
/** The person let it go: the one that was named, or (null) all of them. */
export function forgetKept(board: ZoneBoard, d: OpenDrawing | null): void {
  keep(board, keptOf(board).filter((x) => d !== null && x.d !== d));
}

/** Said while the account has no PIN and something drawn waits on the page for one. */
export function noPinLine(what: 'drawing' | 'outline', shape: Shape, name: string | null): string {
  const [is, press, stays] = what === 'drawing'
    ? [`The ${nounOf(shape)} you drew is`, 'Add to the map', 'It stays']
    : [`Your changes to the outline${name ? ` of ${name}` : ''} are`, 'Done', 'They stay'];
  return `${is} not saved: your OnlyWorlds account has no PIN. Set one on onlyworlds.com, then press ${press} again. ${stays} here meanwhile.`;
}

/** Said on the world's page of what was refused after its map was left, or null. */
export function keptLine(board: ZoneBoard, mapName: (id: string) => string): string | null {
  const x = keptOf(board)[0];
  if (!x) return null;
  const is = x.s.k === 'naming' ? `The ${nounOf(x.s.o.shape)} you drew is` : `Your changes to the outline${x.s.look.name ? ` of ${x.s.look.name}` : ''} are`;
  return `${is} not saved${board.off ? ': your OnlyWorlds account has no PIN' : ''}. Open ${mapName(x.map)} to try again.`;
}

/** Dropping a changed outline asks once too. */
export function dropChangesAsk(name: string | null): string {
  return `Discard your changes to the outline${name ? ` of ${name}` : ''}?`;
}

/** What a pointer has hold of while an outline is changed. */
type Hold = { k: 'point'; id: string } | { k: 'mid'; at: XY; edge: number } | { k: 'centre' };

const isTouch = (e: PointerEvent) => e.pointerType !== 'mouse';

export class ZoneTools implements MapTool {
  readonly press: HTMLButtonElement;
  readonly menu: HTMLElement;
  readonly line: HTMLElement;
  form: HTMLElement | null = null;
  private view: MapView | null = null;
  private state: State | null = null;
  /** Where the pointer last was over the map, and whether Alt was held: what is lit is worked out from it as it is drawn. */
  private pointer: { x: number; y: number; alt: boolean } | null = null;
  /** A stroke being traced: its samples in the Map's frame. */
  private trail: XY[] | null = null;
  private hold: { on: Hold; from: Outline; start: { x: number; y: number }; grip: XY; moving: boolean; id: string | null } | null = null;
  /** The first snap on this device is being said. */
  private saying: string | null = null;
  /** The last press of the drawing, on screen: a second one there and then is the same press. */
  private last: { x: number; y: number; t: number } | null = null;
  /** Where the pointer now down went down. */
  private downAt: { x: number; y: number } | null = null;
  /** The last press lay on the first point of a region with too few to close. */
  private small = false;
  /** A key was used while this outline is being changed: the line says what the keys do. */
  private byKeys = false;
  /** What the line over the map is built for now, and its presses: they stay the same ones while it is, so quick presses each count. */
  private lineOf = '';
  private acts = new Map<string, HTMLButtonElement>();
  private others: [number, number][] = [];
  private othersOf: unknown = null;
  private card: { id: string; shape: Shape; el: HTMLElement; head: HTMLElement; type: HTMLElement; said: HTMLElement; fields: Fields; dates: DateFields; acts: HTMLElement; shown: string } | null = null;
  private asking: { id: string; is: 'counting' } | { id: string; is: 'asked'; d: Difference; points: number; maps: number; links: string[] } | { id: string; is: 'failed' } | null = null;
  private kinds: string[] = kindsOffered([]);
  private kindsRead = false;
  /** The map was left: what comes back now waits for its next opening. */
  private gone = false;
  /** The field somebody is typing in, waited for before a form opens over it. */
  private waitsFor: Element | null = null;

  constructor(private readonly o: ZoneToolsOptions) {
    this.press = button(DRAW, () => this.toggleMenu(), { class: 'draw-press', 'aria-haspopup': 'menu', 'aria-expanded': 'false' });
    this.menu = h('div', { class: 'draw-menu', role: 'menu', 'aria-label': DRAW, hidden: true });
    for (const r of DRAW_ROWS) {
      const row = button('', () => this.begin(r.shape), { role: 'menuitem', class: 'draw-row', 'data-shape': r.shape, tabindex: '-1' });
      row.append(h('span', { class: 'draw-name' }, r.name), r.hint ? h('span', { class: 'draw-hint' }, r.hint) : '');
      this.menu.append(row);
    }
    this.menu.addEventListener('keydown', (e) => this.menuKeys(e));
    this.line = h('div', { class: 'tool-line' });
  }

  attach(view: MapView): void {
    this.view = view;
  }

  destroy(): void {
    // A field typed in and not left is saved, however the map is left.
    this.leaveCard();
    this.gone = true;
    window.removeEventListener('pointerdown', this.outside, true);
    this.o.board.drawing = null;
  }

  /** What the board's state changes here: its presses rest with it, the open card follows. */
  render(): void {
    this.press.disabled = !this.o.board.takesActs || !this.o.zonesRead();
    this.press.title = this.o.zonesRead() ? '' : 'Drawing starts once this map’s regions have been read.';
    if (this.state) this.renderLine();
    else this.resume();
  }

  // ---- what was refused after it was let go of

  /** Something drawn or changed here is not in the world, and is in the person's hands. */
  inHand(): boolean {
    return this.state !== null || keptOn(this.o.board, this.o.mapId);
  }

  /** A field of the open card says something new and has not been left, so it is not saved yet. */
  typing(): boolean {
    return !!this.card && (this.card.fields.unsaved() || this.card.dates.unsaved());
  }

  /** The fields of the open card are left now, and what was typed in them kept. */
  leaveFields(): void {
    this.leaveTyped();
  }

  /** Every field of the card saved as if it had been left. Dates that could not be are said over the map: their card may be gone. */
  private leaveTyped(): void {
    const c = this.card;
    if (!c) return;
    c.fields.leave();
    const row = this.o.board.zones.rowNow(c.id);
    const name = str(row, 'name') ?? NO_ZONE_NAME[c.shape];
    const why = c.dates.leave();
    // (One that is gone has no dates to write again.)
    if (why && row) queueMicrotask(() => this.o.board.tell(datesLeftWords(name, why)));
  }

  /** What the page says of it while the tools are off for want of a PIN, or null. */
  offLine(): string | null {
    const d = this.openDrawing();
    return this.o.board.off && d ? noPinLine(d.what, d.shape, d.name ?? null) : null;
  }

  private keepFor(s: Naming | Shaping): void {
    const { board, mapId } = this.o;
    // The sign-in ended: the page has said what went with it.
    if (!board.takesActs && !board.off) return;
    const d: OpenDrawing = s.k === 'naming' ? { shape: s.o.shape, what: 'drawing', name: s.look.name.trim() || undefined } : { shape: s.now.shape, what: 'outline', name: s.look.name || undefined };
    keep(board, [...keptOf(board), { map: mapId, s, d }]);
    if (this.gone) return;
    if (!this.state) board.drawing = this.openDrawing();
    this.resume();
  }

  /** Opens what was kept of this map, once nothing else is in hand and nobody is typing. */
  private resume(): void {
    const { board, mapId } = this.o;
    if (this.gone || this.state || !this.view?.scene || !this.o.zonesRead() || !keptOn(board, mapId)) return;
    if (!board.takesActs && !board.off) return;
    const at = document.activeElement;
    if (at instanceof HTMLInputElement && at !== this.waitsFor) {
      this.waitsFor = at;
      at.addEventListener('blur', () => setTimeout(() => {
        this.waitsFor = null;
        this.resume();
      }), { once: true });
    }
    if (at instanceof HTMLInputElement) return;
    const { s, d } = keptOf(board).find((x) => x.map === mapId)!;
    forgetKept(board, d);
    this.toggleMenu(false);
    this.pointer = null;
    this.othersOf = null;
    this.view.boardActed();
    if (s.k === 'shaping') {
      this.byKeys = false;
      this.set({ ...s, asking: false });
      return this.view.focusMap();
    }
    this.openForm({ ...s, sent: false, asking: false });
  }

  // ---- the Draw press and its two rows

  private readonly outside = (e: Event) => {
    if (!this.menu.contains(e.target as Node) && !this.press.contains(e.target as Node)) this.toggleMenu(false);
  };

  private toggleMenu(open = this.menu.hidden): void {
    if (open === !this.menu.hidden) return;
    this.menu.hidden = !open;
    this.press.setAttribute('aria-expanded', String(open));
    if (!open) {
      window.removeEventListener('pointerdown', this.outside, true);
      return;
    }
    const at = this.press.getBoundingClientRect();
    const root = this.menu.parentElement!.getBoundingClientRect();
    this.menu.style.left = `${at.left - root.left}px`;
    this.menu.style.top = `${at.bottom - root.top + 4}px`;
    window.addEventListener('pointerdown', this.outside, true);
    this.menu.querySelector<HTMLElement>('.draw-row')?.focus({ preventScroll: true });
  }

  private menuKeys(e: KeyboardEvent): void {
    const rows = [...this.menu.querySelectorAll<HTMLElement>('.draw-row')];
    const i = rows.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') rows[(i + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length].focus();
    else if (e.key === 'Escape') {
      this.toggleMenu(false);
      this.press.focus({ preventScroll: true });
    } else if (e.key === 'Tab') return this.toggleMenu(false);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  // ---- the state

  private frame(): Size {
    return this.view!.scene!.frame;
  }

  private set(s: State | null): void {
    this.state = s;
    this.trail = null;
    this.hold = null;
    if (s?.k !== 'naming') this.form = null;
    this.o.board.drawing = this.openDrawing();
    this.renderLine();
    this.view?.toolChanged(s ? this : null);
  }

  /** What would be lost if the map were left now. */
  private openDrawing(): OpenDrawing | null {
    const s = this.state;
    if (!s) return keptOf(this.o.board).find((x) => x.map === this.o.mapId)?.d ?? null;
    if (s.k === 'drawing') return canFinish(s.d) ? { shape: s.d.shape, what: 'drawing' } : null;
    if (s.k === 'naming') return s.sent ? null : { shape: s.o.shape, what: 'drawing' };
    return sameOutline(s.before, s.now) ? null : { shape: s.now.shape, what: 'outline', name: s.look.name || undefined };
  }

  /** The state for a walk to read: what is under way, and its points. */
  get walk(): MapTool['walk'] {
    const s = this.state;
    if (!s) return null;
    const pts = s.k === 'drawing' ? s.d.points : s.k === 'naming' ? s.o.points : s.now.points;
    const o = this.overlay();
    return { k: s.k, shape: s.k === 'drawing' ? s.d.shape : s.k === 'naming' ? s.o.shape : s.now.shape, points: pts.map((p) => [p.x, p.y]), chosen: o?.chosen ?? null, light: o?.light ? [o.light[0], o.light[1]] : null, centre: this.centreNow(o) };
  }

  /** Where the handle of the whole stands on the canvas. */
  private centreNow(o: Overlay | null): [number, number] | null {
    if (!o?.centre) return null;
    const [x, y] = this.view!.screenAt(o.centre.at[0], o.centre.at[1]);
    return [x + o.centre.dx, y + o.centre.dy];
  }

  private begin(shape: Shape): void {
    this.toggleMenu(false);
    if (this.state || !this.view?.scene || !this.o.board.takesActs) return;
    this.pointer = null;
    this.othersOf = null;
    this.view.boardActed();
    this.last = null;
    this.small = false;
    this.set({ k: 'drawing', d: startDrawing(shape, this.frame()), asking: false });
    this.view.focusMap();
  }

  private drawTo(d: Drawing): void {
    const s = this.state;
    if (s?.k !== 'drawing' || d === s.d) return this.view?.invalidate();
    if (d.state === 'cancelled') return this.stop();
    if (d.state === 'done') return this.toName(d);
    this.small = false;
    this.set({ k: 'drawing', d, asking: false });
  }

  private undoPoint(): void {
    const s = this.state;
    this.last = null;
    if (s?.k === 'drawing') this.drawTo(undoLast(s.d));
  }

  /** Cancel drops the drawing, or the changes to an outline; what could be finished, or was changed, is asked about first. */
  private quit(): void {
    const s = this.state;
    if (s?.k === 'shaping') {
      if (sameOutline(s.before, s.now)) return this.stop(s.zone);
    } else if (s?.k !== 'drawing') return;
    else if (!canFinish(s.d)) return this.drawTo(cancel(s.d));
    this.set({ ...s, asking: true });
    this.line.querySelector<HTMLElement>('.discard-yes')?.focus({ preventScroll: true });
  }

  private keep(): void {
    const s = this.state;
    if (s?.k !== 'drawing' && s?.k !== 'shaping') return;
    this.set({ ...s, asking: false });
    this.view?.focusMap();
  }

  /** The question before what could be finished is dropped. */
  private discardBox(words: string, drop: () => void, keep: () => void, stays = 'Keep it'): HTMLElement {
    return h('div', { class: 'zone-ask discard-ask', role: 'group' }, h('p', {}, words),
      h('p', { class: 'zone-acts' }, button('Discard', drop, { class: 'danger discard-yes' }), ' ', button(stays, keep, { class: 'quiet discard-no' })));
  }

  /** Out of the tool: the map answers to a press again. `select`: a region to open the card of. */
  private stop(select: string | null = null): void {
    this.set(null);
    this.pointer = null;
    if (select) this.view?.selectZone(select);
    this.view?.focusMap();
    this.resume();
    if (this.o.board.off && !this.inHand()) this.o.letGo();
  }

  private toName(d: Drawing): void {
    const o = drawn(d, crypto.randomUUID(), this.o.mapId, () => crypto.randomUUID())!;
    this.openForm({ k: 'naming', o, look: { name: '', kind: '', colour: null, opacity: null }, sent: false, asking: false });
  }

  private openForm(s: Naming): void {
    this.readKinds();
    this.form = this.makeForm(s);
    this.set(s);
    this.form.querySelector<HTMLInputElement>('.zf-name')?.focus({ preventScroll: true });
  }

  // ---- the line over the map

  private renderLine(): void {
    const s = this.state;
    const asking = (s?.k === 'drawing' || s?.k === 'shaping') && s.asking;
    const words = !s ? ''
      : this.saying ?? (s.k === 'drawing' ? (this.small ? TOO_SMALL_LINE : drawingLine(s.d.shape, canFinish(s.d))) : s.k === 'naming' ? namingLine(s.o.shape) : this.byKeys ? SHAPING_KEYS_LINE : SHAPING_LINE);
    const kind = !s ? '' : asking ? 'asking' : s.k;
    if (kind !== this.lineOf) this.buildLine(kind);
    const p = this.line.querySelector<HTMLElement>('.tool-words');
    if (p && p.textContent !== words) p.textContent = words;
    const on = (word: string, may: boolean) => {
      const b = this.acts.get(word);
      if (b) b.disabled = !may;
    };
    if (s?.k === 'drawing') {
      on('Finish', canFinish(s.d));
      on('Undo point', s.d.acts.length > 0);
    } else if (s?.k === 'shaping') {
      on('Remove point', s.chosen !== null && canRemove(s.now));
      on('Undo', s.past.length > 0);
      on('Redo', s.future.length > 0);
    }
  }

  /** The line's words and presses for one state, made once for as long as it lasts. */
  private buildLine(kind: string): void {
    this.lineOf = kind;
    this.acts.clear();
    clear(this.line);
    const s = this.state;
    if (!s) return;
    if (kind === 'asking' && s.k !== 'naming') {
      this.line.append(s.k === 'drawing' ? this.discardBox(discardAsk(s.d.shape, s.d.points.length), () => this.stop(), () => this.keep())
        : this.discardBox(dropChangesAsk(s.look.name || null), () => this.stop(s.zone), () => this.keep(), 'Keep them'));
      return;
    }
    const acts = h('p', { class: 'tool-acts' });
    this.line.append(h('p', { class: 'tool-words', role: 'status' }), acts);
    // The keyboard goes back to the map after each press, so Enter finishes and never presses this again.
    const act = (word: string, fn: () => void, cls: string) => {
      const b = button(word, () => {
        fn();
        if (this.state && this.state.k !== 'naming' && !this.state.asking) this.view?.focusMap();
      }, { class: cls });
      this.acts.set(word, b);
      acts.append(b, ' ');
    };
    if (kind === 'drawing') {
      act('Finish', () => this.state?.k === 'drawing' && this.drawTo(finish(this.state.d)), 'tool-finish');
      act('Undo point', () => this.undoPoint(), 'quiet tool-undo-point');
      act('Cancel', () => this.quit(), 'quiet tool-cancel');
    } else if (kind === 'shaping') {
      act('Done', () => this.done(), 'tool-done');
      act('Remove point', () => this.removeChosen(), 'tool-remove');
      act('Undo', () => this.step(-1), 'quiet tool-undo');
      act('Redo', () => this.step(1), 'quiet tool-redo');
      act('Cancel', () => this.quit(), 'quiet tool-cancel');
    }
  }

  // ---- where a point lands

  private aim(alt: boolean): Aim {
    const v = this.view!;
    const s = this.state;
    const except = s?.k === 'shaping' ? s.zone : null;
    if (this.othersOf !== v.scene) {
      this.othersOf = v.scene;
      this.others = snapPoints(v.scene!.items.filter((i): i is ZoneItem => i.kind === 'zone'), except);
    }
    return { points: this.others, px: SNAP_PX, closePx: CLOSE_PX, scale: v.scaleNow(), free: alt };
  }

  /** The point of another region a point here would land on, or null. */
  private caught(at: XY, aim: Snap): [number, number] | null {
    if (aim.free) return null;
    const p = landing(at, this.frame(), aim);
    const near = reach(aim.px, aim.scale);
    return aim.points.some(([x, y]) => x === p.x && y === p.y) && Math.hypot(p.x - at.x, p.y - at.y) <= near ? [p.x, p.y] : null;
  }

  /** The first time a point lands on another's, the line over the map says so and how to let it go. */
  private saySnap(at: [number, number] | null): void {
    if (!at) {
      if (this.saying === null) return;
      this.saying = null;
      return this.renderLine();
    }
    if (this.saying !== null || snapSaid.done) return;
    const z = this.view!.scene!.items.find((i): i is ZoneItem => i.kind === 'zone' && i.points.some(([x, y]) => x === at[0] && y === at[1]));
    this.saying = snapLine(z?.name ?? null);
    snapSaid.keep();
    this.renderLine();
  }

  // ---- the pointer

  down(e: PointerEvent): boolean {
    const s = this.state;
    const v = this.view;
    const at = v?.mapAt(e);
    if (!s || !at) return false;
    this.pointer = { x: e.clientX, y: e.clientY, alt: e.altKey };
    if (s.k === 'drawing') {
      // The question is answered first; meanwhile a drag moves the map.
      if (s.asking) return false;
      this.trail = [at];
      this.downAt = { x: e.clientX, y: e.clientY };
      return true;
    }
    if (s.k === 'naming' || s.asking) return false;
    const on = this.handleAt(e, isTouch(e));
    if (!on) return false;
    // What is added to the pointer's place: a point keeps its distance from it, the whole goes by how far it went.
    const grip = on.k === 'point' ? this.pointOf(s.now, on.id) : on.k === 'mid' ? on.at : { x: 0, y: 0 };
    this.hold = { on, from: s.now, start: { x: e.clientX, y: e.clientY }, grip: { x: grip.x - at.x, y: grip.y - at.y }, moving: false, id: on.k === 'point' ? on.id : null };
    return true;
  }

  private pointOf(o: Outline, id: string): XY {
    return o.points.find((p) => p.id === id)!;
  }

  move(e: PointerEvent): void {
    const s = this.state;
    const at = this.view?.mapAt(e);
    if (!s || !at) return;
    this.pointer = { x: e.clientX, y: e.clientY, alt: e.altKey };
    if (s.k === 'drawing') this.trail?.push(at);
    const hold = this.hold;
    if (s.k === 'shaping' && hold) {
      if (!hold.moving && Math.hypot(e.clientX - hold.start.x, e.clientY - hold.start.y) <= DRAG_PX) return;
      if (!hold.moving) {
        hold.moving = true;
        if (hold.on.k === 'mid' && !this.addPoint(s, hold)) return void (this.hold = null);
      }
      const aim = this.aim(e.altKey);
      const to = { x: at.x + hold.grip.x, y: at.y + hold.grip.y };
      if (hold.on.k === 'centre') s.now = moveShape(hold.from, to, this.frame());
      else {
        s.now = movePoint(s.now, hold.id!, to, this.frame(), aim);
        this.saySnap(this.caught(to, aim));
      }
    }
    this.view!.invalidate();
  }

  up(e: PointerEvent): void {
    const s = this.state;
    const at = this.view?.mapAt(e);
    if (s?.k === 'drawing') {
      const raw = this.trail ?? [];
      this.trail = null;
      if (at) raw.push(at);
      // The map may have been left under a held button: what was traced still counts.
      const aim = this.aim(e.altKey);
      this.saySnap(null);
      const now = e.timeStamp;
      const from = this.downAt ?? { x: e.clientX, y: e.clientY };
      const was = this.last;
      const pressed = raw.length > 0 && isPress(raw, aim.scale);
      this.last = { x: e.clientX, y: e.clientY, t: now };
      if (pressed && was && now - was.t <= DOUBLE_MS && this.samePress(s.d, from, was)) return this.view?.invalidate();
      const next = stroke(s.d, raw, aim);
      // Nothing came of a press on the first point: there are too few points to close, this near each other.
      const [fx, fy] = s.d.points.length === 2 ? this.view!.screenAt(s.d.points[0].x, s.d.points[0].y) : [Infinity, Infinity];
      const [ex, ey] = this.view!.localAt({ clientX: from.x, clientY: from.y });
      if (pressed && next === s.d && s.d.shape === 'polygon' && Math.hypot(ex - fx, ey - fy) <= CLOSE_PX) {
        this.small = true;
        return this.renderLine();
      }
      return this.drawTo(next);
    }
    const hold = this.hold;
    this.hold = null;
    if (s?.k !== 'shaping' || !hold) return;
    this.saySnap(null);
    if (!hold.moving && hold.on.k === 'mid') this.addPoint(s, hold);
    const chosen = hold.on.k === 'centre' ? s.chosen : hold.id;
    this.shapeTo(s, s.now, chosen, hold.from);
  }

  /** Whether a press lies where the last one did, or on the point that one placed. */
  private samePress(d: Drawing, at: { x: number; y: number }, was: { x: number; y: number }): boolean {
    if (Math.hypot(at.x - was.x, at.y - was.y) <= SAME_PX) return true;
    const p = d.points[d.points.length - 1];
    if (!p) return false;
    const [px, py] = this.view!.screenAt(p.x, p.y);
    const [x, y] = this.view!.localAt({ clientX: at.x, clientY: at.y });
    return Math.hypot(x - px, y - py) <= SAME_PX;
  }

  cancel(): void {
    const s = this.state;
    this.trail = null;
    if (s?.k === 'shaping' && this.hold) s.now = this.hold.from;
    this.hold = null;
    this.saySnap(null);
    this.view?.invalidate();
  }

  pressed(): void {
    const s = this.state;
    if (s?.k !== 'shaping' || s.chosen === null) return;
    s.chosen = null;
    this.renderLine();
    this.view?.invalidate();
  }

  hover(e: PointerEvent | null): string {
    this.pointer = e ? { x: e.clientX, y: e.clientY, alt: e.altKey } : null;
    this.view?.invalidate();
    const s = this.state;
    if (s && s.k !== 'naming' && s.asking) return '';
    if (s?.k === 'drawing') {
      const at = e && this.view?.mapAt(e);
      this.saySnap(at ? this.caught(at, this.aim(e.altKey)) : null);
      return 'crosshair';
    }
    if (s?.k === 'shaping' && e) {
      const on = this.handleAt(e, false);
      return on ? (on.k === 'mid' ? 'copy' : 'move') : '';
    }
    return '';
  }

  // ---- keys

  key(e: KeyboardEvent, typing: boolean): boolean {
    const s = this.state;
    if (!s) return false;
    if (e.key === 'Alt') {
      // Held to let a point go free: the browser's own menu stays shut, and what is lit follows at once.
      if (this.pointer) this.pointer.alt = e.type === 'keydown';
      if (s.k === 'drawing' && this.pointer) {
        const at = this.view!.mapAt({ clientX: this.pointer.x, clientY: this.pointer.y });
        this.saySnap(at ? this.caught(at, this.aim(this.pointer.alt)) : null);
      }
      this.view?.invalidate();
      return s.k !== 'naming';
    }
    if (e.type !== 'keydown') return false;
    if (s.k === 'naming') {
      if (e.key === 'Escape') {
        if (s.asking) this.askDiscard(s, false);
        else this.discard(s);
        return true;
      }
      // Undo and Delete are the board's, and rest until this is added or gone.
      return !typing && ((e.key === 'Delete' || e.key === 'Backspace') || ((e.ctrlKey || e.metaKey) && ['z', 'y'].includes(e.key.toLowerCase())));
    }
    if (typing) return false;
    const onButton = document.activeElement instanceof HTMLButtonElement;
    const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey;
    const k = e.key.toLowerCase();
    const undo = ctrl && k === 'z' && !e.shiftKey;
    const redo = ctrl && ((k === 'z' && e.shiftKey) || k === 'y');
    if (s.asking) {
      // The question has the keys: Escape keeps what is in hand, and nothing reaches it from behind.
      if (e.key !== 'Escape') return undo || redo || e.key === 'Backspace' || e.key === 'Delete';
      this.keep();
      return true;
    }
    if (s.k === 'drawing') {
      if (e.key === 'Enter' && !onButton) this.drawTo(finish(s.d));
      else if (e.key === 'Backspace' || undo) this.undoPoint();
      else if (e.key === 'Escape') this.quit();
      else return redo || e.key === 'Delete';
      return true;
    }
    if (!this.byKeys && !['Shift', 'Control', 'Meta', 'AltGraph', 'CapsLock'].includes(e.key)) {
      this.byKeys = true;
      this.renderLine();
    }
    if (e.key === 'Enter' && !onButton) this.done();
    else if (e.key === 'Delete' || e.key === 'Backspace') this.removeChosen();
    else if (undo) this.step(-1);
    else if (redo) this.step(1);
    else if (e.key === ']') this.choose(1);
    else if (e.key === '[') this.choose(-1);
    else if (e.key.startsWith('Arrow') && s.chosen !== null) this.nudge(e.key, e.shiftKey);
    else if (e.key === 'Escape') {
      if (this.hold?.moving) this.cancel();
      else this.quit();
    } else return false;
    return true;
  }

  // ---- what is drawn over the map

  private inkOf(shape: Shape, look: Look): Pick<Overlay, 'colour' | 'dashed' | 'fill'> {
    const ink = zoneInk({ shape, tone: toneOf(look.kind, null), colour: look.colour, opacity: look.opacity });
    return { colour: ink.colour ?? this.view!.usualColour(shape), dashed: ink.dashed, fill: ink.fill ?? FILL_AS_USUAL };
  }

  overlay(): Overlay | null {
    const s = this.state;
    const v = this.view;
    if (!s || !v?.scene) return null;
    const none = { next: null, trail: null, handles: false, chosen: null, mids: [], centre: null, light: null, open: false };
    if (s.k === 'naming') {
      // Once it is sent, the map draws it as it will be.
      if (s.sent) return null;
      return { ...none, shape: s.o.shape, points: s.o.points.map((p) => [p.x, p.y] as const), ...this.inkOf(s.o.shape, s.look) };
    }
    if (s.k === 'drawing') {
      const at = !s.asking && this.pointer && v.mapAt({ clientX: this.pointer.x, clientY: this.pointer.y });
      const aim = this.aim(this.pointer?.alt ?? false);
      const traced = this.trail && this.trail.length > 1 ? this.trail : null;
      const closes = !!at && wouldClose(s.d, at, aim);
      const next = at && !closes ? landing(at, s.d.frame, aim) : null;
      const first = s.d.points[0];
      return {
        ...none, shape: s.d.shape, open: true, points: s.d.points.map((p) => [p.x, p.y] as const), ...this.inkOf(s.d.shape, { name: '', kind: '', colour: null, opacity: null }),
        next: closes ? [first.x, first.y] : next ? [next.x, next.y] : null,
        trail: traced ? traced.map((p) => [p.x, p.y] as const) : null,
        light: closes ? [first.x, first.y] : at ? this.caught(at, aim) : null,
      };
    }
    const moving = !!this.hold?.moving;
    const i = s.now.points.findIndex((p) => p.id === s.chosen);
    const held = moving && this.hold!.id ? this.pointOf(s.now, this.hold!.id) : null;
    // Lit when the point in hand stands on another region's.
    const light = held && !this.pointer?.alt && this.aim(false).points.some(([x, y]) => x === held.x && y === held.y) ? [held.x, held.y] as const : null;
    return {
      ...none, shape: s.now.shape, points: s.now.points.map((p) => [p.x, p.y] as const), ...this.inkOf(s.now.shape, s.look),
      handles: !s.asking, chosen: i < 0 ? null : i, light,
      mids: moving || s.asking ? [] : this.mids(s.now).map((m) => [m.x, m.y] as const),
      centre: s.asking || moving && this.hold!.on.k !== 'centre' ? null : this.centreOf(s.now),
    };
  }

  /** The region this draws in its own hand, left out of the map's own drawing. */
  without(): string | null {
    return this.state?.k === 'shaping' ? `zone:${this.state.zone}@${this.o.mapId}` : null;
  }

  private mids(o: Outline): (XY & { edge: number })[] {
    const scale = this.view!.scaleNow();
    const n = o.shape === 'polygon' ? o.points.length : o.points.length - 1;
    const out: (XY & { edge: number })[] = [];
    for (let i = 0; i < n; i++) {
      const a = o.points[i];
      const b = o.points[(i + 1) % o.points.length];
      if (Math.hypot(b.x - a.x, b.y - a.y) * scale >= MID_FROM_PX) out.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, edge: i });
    }
    return out;
  }

  /** The handle that moves the whole shape: at the middle of a region with room for it, else beside the shape. */
  private spot: { of: Outline; at: XY; room: number } | null = null;
  private centreOf(o: Outline): NonNullable<Overlay['centre']> {
    if (this.hold?.on.k === 'centre' && this.hold.moving && this.spot && this.spot.of === this.hold.from) {
      const by = { x: o.points[0].x - this.hold.from.points[0].x, y: o.points[0].y - this.hold.from.points[0].y };
      return this.placed(o, { x: this.spot.at.x + by.x, y: this.spot.at.y + by.y }, this.spot.room);
    }
    if (this.spot?.of !== o) {
      const s = nameSpot(o.shape, o.points)!;
      this.spot = { of: o, at: { x: s.x, y: s.y }, room: s.room };
    }
    return this.placed(o, this.spot.at, this.spot.room);
  }

  private placed(o: Outline, at: XY, room: number): NonNullable<Overlay['centre']> {
    const scale = this.view!.scaleNow();
    if (room * scale >= CENTRE_R + POINT_R + 6) return { at: [at.x, at.y], dx: 0, dy: 0 };
    const far = CENTRE_R + POINT_R + 14;
    if (o.shape === 'line') {
      // Off the line, square to it where it stands.
      let best = Infinity;
      let dir = { x: 0, y: -1 };
      for (let i = 1; i < o.points.length; i++) {
        const [a, b] = [o.points[i - 1], o.points[i]];
        const d = Math.abs(Math.hypot(at.x - a.x, at.y - a.y) + Math.hypot(at.x - b.x, at.y - b.y) - Math.hypot(b.x - a.x, b.y - a.y));
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (d >= best || !len) continue;
        best = d;
        // The screen's y runs down; of the two ways square to it, the one that goes up.
        const n = { x: (b.y - a.y) / len, y: (b.x - a.x) / len };
        dir = n.y > 0 ? { x: -n.x, y: -n.y } : n;
      }
      return { at: [at.x, at.y], dx: dir.x * far, dy: dir.y * far };
    }
    // A region too small for it: above its highest point.
    const top = o.points.reduce((a, b) => (b.y > a.y ? b : a));
    return { at: [top.x, top.y], dx: 0, dy: -far };
  }

  // ---- changing an outline

  /** What is under a pointer: a point first, then the handle of the whole, then one that adds a point. */
  private handleAt(e: { clientX: number; clientY: number }, touch: boolean): Hold | null {
    const s = this.state;
    const v = this.view!;
    if (s?.k !== 'shaping') return null;
    const [sx, sy] = v.localAt(e);
    const more = touch ? 8 : 0;
    const near = (p: XY, r: number, dx = 0, dy = 0) => {
      const [x, y] = v.screenAt(p.x, p.y);
      const d = Math.hypot(x + dx - sx, y + dy - sy);
      return d <= r + more ? d : null;
    };
    let best: { id: string; d: number } | null = null;
    for (const p of s.now.points) {
      const d = near(p, POINT_R + 4);
      if (d !== null && (!best || d < best.d)) best = { id: p.id, d };
    }
    if (best) return { k: 'point', id: best.id };
    const c = this.centreOf(s.now);
    if (near({ x: c.at[0], y: c.at[1] }, CENTRE_R + 2, c.dx, c.dy) !== null) return { k: 'centre' };
    let mid: { at: XY & { edge: number }; d: number } | null = null;
    for (const m of this.mids(s.now)) {
      const d = near(m, 8);
      if (d !== null && (!mid || d < mid.d)) mid = { at: m, d };
    }
    return mid ? { k: 'mid', at: mid.at, edge: mid.at.edge } : null;
  }

  /** The point a middle handle adds, put on its edge; whether there was room for one. */
  private addPoint(s: Shaping, hold: NonNullable<ZoneTools['hold']>): boolean {
    if (hold.on.k !== 'mid') return false;
    // On that edge alone: where two lie on each other (a road out and back), the place would not say which.
    const { points } = hold.from;
    const i = hold.on.edge;
    const got = insertPoint({ ...hold.from, shape: 'line', points: [points[i], points[(i + 1) % points.length]] }, hold.on.at, this.frame(), () => crypto.randomUUID());
    if (!got.id) return false;
    s.now = { ...hold.from, points: [...points.slice(0, i + 1), got.outline.points[1], ...points.slice(i + 1)] };
    hold.id = got.id;
    return true;
  }

  /** One change made: a step to undo, when it changed anything. */
  private shapeTo(s: Shaping, now: Outline, chosen: string | null, from: Outline = s.now): void {
    const same = sameOutline(from, now);
    this.set({ ...s, keyed: null, now: same ? from : now, chosen, past: same ? s.past : [...s.past, from], future: same ? s.future : [] });
  }

  /** The point after the chosen one, or before it, round the outline; with none chosen, the first or the last. */
  private choose(by: 1 | -1): void {
    const s = this.state;
    if (s?.k !== 'shaping' || this.hold) return;
    const n = s.now.points.length;
    const i = s.now.points.findIndex((p) => p.id === s.chosen);
    const to = i < 0 ? (by > 0 ? 0 : n - 1) : (i + by + n) % n;
    this.set({ ...s, chosen: s.now.points[to].id, keyed: null });
  }

  /** The chosen point moved by an arrow: a pixel on screen, and never less than a map unit. A run of them is one step to undo. */
  private nudge(key: string, far: boolean): void {
    const s = this.state;
    if (s?.k !== 'shaping' || s.chosen === null || this.hold) return;
    const by = Math.max(1, Math.round(1 / this.view!.scaleNow())) * (far ? 10 : 1);
    const p = this.pointOf(s.now, s.chosen);
    const [dx, dy] = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, by], ArrowDown: [0, -by] }[key] ?? [0, 0];
    const now = movePoint(s.now, s.chosen, { x: p.x + dx, y: p.y + dy }, this.frame(), null);
    if (now === s.now) return;
    this.set({ ...s, now, past: s.keyed === s.chosen ? s.past : [...s.past, s.now], future: [], keyed: s.chosen });
  }

  private removeChosen(): void {
    const s = this.state;
    if (s?.k !== 'shaping' || s.chosen === null || !canRemove(s.now)) return;
    this.shapeTo(s, removePoint(s.now, s.chosen), null);
  }

  private step(by: -1 | 1): void {
    const s = this.state;
    if (s?.k !== 'shaping' || this.hold) return;
    const [from, to] = by < 0 ? [s.past, s.future] : [s.future, s.past];
    const next = from[from.length - 1];
    if (!next) return;
    const [past, future] = by < 0 ? [from.slice(0, -1), [...to, s.now]] : [[...to, s.now], from.slice(0, -1)];
    this.set({ ...s, keyed: null, now: next, past, future, chosen: next.points.some((p) => p.id === s.chosen) ? s.chosen : null });
  }

  private done(): void {
    const s = this.state;
    if (s?.k !== 'shaping' || this.hold) return;
    if (sameOutline(s.before, s.now)) return this.stop(s.zone);
    const { board } = this.o;
    if (board.off) this.o.tryAgain();
    // Not taken (the sign-in ended): what was changed stays in hand, not saved. Refused later, or given up at the
    // PIN, with nothing of it in the world: it comes back into the hand as it was.
    if (!board.zones.outline(s.before, s.now, (end, whole) => end === 'not' && whole && this.keepFor(s))) return;
    this.stop(s.zone);
  }

  private reshape(id: string): void {
    const { board, store, mapId } = this.o;
    const row = store.get(id);
    if (!row || this.state || !board.takesActs || board.zones.held(id) || !this.view?.scene) return;
    const before = readOutline({ ...row, id }, store.onMap('marker', mapId).map((m) => ({ ...m, zone: linkId(m.zone), map: linkId(m.map) })), mapId);
    if (!before.points.length) return;
    this.pointer = null;
    this.othersOf = null;
    this.byKeys = false;
    this.view.boardActed();
    this.set({ k: 'shaping', zone: id, look: this.lookOf(id), before, now: before, past: [], future: [], chosen: null, keyed: null, asking: false });
    this.view.focusMap();
  }

  // ---- the form after the last point

  private makeForm(s: Naming): HTMLElement {
    const { shape } = s.o;
    const add = h('button', { type: 'submit', class: 'zone-add' }, 'Add to the map');
    const off = button('Discard', () => this.discard(s), { class: 'quiet zone-discard' });
    const acts = h('p', { class: 'zone-acts' }, add, ' ', off);
    const ask = h('div', { hidden: true });
    const fields = new Fields(shape, this.view!.usualColour(shape), {
      live: (look) => {
        s.look = look;
        add.disabled = s.sent || !look.name.trim();
        this.view?.invalidate();
      },
    });
    fields.offer(this.kinds);
    fields.set(s.look);
    add.disabled = !s.look.name.trim();
    const form = h('form', { class: 'block zone-form', 'aria-label': `New ${nounOf(shape)}` },
      h('h2', {}, `New ${nounOf(shape)}`), h('p', { class: 'type' }, plural(s.o.points.length, 'point')), fields.el, acts, ask);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (s.look.name.trim()) this.send(s);
    });
    this.formParts = { fields, add, off, acts, ask };
    return form;
  }

  private formParts: { fields: Fields; add: HTMLButtonElement; off: HTMLButtonElement; acts: HTMLElement; ask: HTMLElement } | null = null;

  private send(s: Naming): void {
    const p = this.formParts!;
    const { board } = this.o;
    if (board.off) this.o.tryAgain();
    const { name, kind, colour, opacity } = s.look;
    const body = { name: name.trim(), ...(kind.trim() ? { supertype: kind.trim() } : {}), ...(colour ? { atlas_color: colour } : {}), ...(opacity !== null ? { atlas_opacity: opacity } : {}) };
    // Sent and waiting for an answer: pressed again, it asks the board to try the same one again, never another.
    if (board.zones.held(s.o.zone)) {
      p.add.disabled = p.off.disabled = true;
      return board.retry();
    }
    const rest = (sent: boolean, add: boolean) => {
      s.sent = sent;
      p.fields.rest(sent);
      p.add.disabled = !add;
      p.off.disabled = sent;
    };
    const taken = board.zones.draw(s.o, body, (end, _whole, id) => {
      // The form was closed meanwhile, or the map left: what is refused comes back, never dropped.
      if (this.state !== s || this.gone) return end === 'not' ? this.keepFor(s) : undefined;
      if (end === 'landed') return this.stop(id ?? s.o.zone);
      // Waiting: it may be in the world already, so it is tried again as it is, or left to wait on the map as
      // it will be. Not saved: the form is the person's again.
      rest(end === 'waits', true);
      p.off.disabled = false;
      p.off.textContent = end === 'waits' ? 'Close' : 'Discard';
      this.set(s);
    });
    if (!taken) return;
    rest(true, false);
    this.set(s);
    // A batch may be held for minutes: after a moment the form can be closed, and the save goes on without it.
    setTimeout(() => {
      if (this.state !== s || !s.sent || !p.off.disabled) return;
      p.off.disabled = false;
      p.off.textContent = 'Close';
    }, 4000);
  }

  /** Discard drops the drawing, after one question. */
  private discard(s: Naming): void {
    if (s.sent) return this.formParts!.off.disabled ? undefined : this.stop();
    if (!s.asking) this.askDiscard(s, true);
  }

  private askDiscard(s: Naming, open: boolean): void {
    const p = this.formParts!;
    s.asking = open;
    p.acts.hidden = open;
    p.ask.hidden = !open;
    clear(p.ask);
    if (!open) return p.off.focus({ preventScroll: true });
    p.ask.append(this.discardBox(discardAsk(s.o.shape, s.o.points.length), () => this.stop(), () => this.askDiscard(s, false)));
    p.ask.querySelector<HTMLElement>('.discard-yes')?.focus({ preventScroll: true });
  }

  /** The kinds this world's people use, read once, when a form or a card first asks for one. */
  private readKinds(): void {
    if (this.kindsRead) return;
    this.kindsRead = true;
    this.o.worldZones().then((rows) => {
      this.kinds = kindsOffered(rows);
      this.formParts?.fields.offer(this.kinds);
      this.card?.fields.offer(this.kinds);
    }, () => {
      // Not read: the words of the tones are offered, and any other can be typed.
      this.kindsRead = false;
    });
  }

  // ---- the card of a region or a line

  private lookOf(id: string): Look {
    const row = this.o.board.zones.rowNow(id);
    return { name: str(row, 'name') ?? '', kind: kindOf(row?.supertype), colour: zoneColour(row?.atlas_color), opacity: zoneOpacity(row?.atlas_opacity) };
  }

  saving(): readonly string[] {
    return this.o.board.zones.saving;
  }

  /** Said on a phone's card, where nothing is drawn or changed. */
  cardNote(): string | null {
    return isPhone() && this.o.board.takesActs ? AT_A_COMPUTER : null;
  }

  /**
   * The card of a region that can be changed here: one element for as long as it is open, so a field being
   * typed in is never drawn again under the hand. Null where it only reads (a phone, a Zone not served whole).
   */
  cardOf(id: string): HTMLElement | null {
    const { board } = this.o;
    const row = board.zones.rowNow(id);
    if (!row || row.known_of === true || isPhone() || (!board.takesActs && !this.card)) return null;
    if (this.card?.id !== id) {
      this.leaveCard();
      this.asking = null;
      const shape: Shape = row.shape === 'line' ? 'line' : 'polygon';
      const fields = new Fields(shape, this.view!.usualColour(shape), { commit: (what, look) => this.save(id, what, look) });
      const dates = new DateFields({ save: (d) => this.saveDates(id, d), called: (n) => this.view?.dateCalled(n) ?? null });
      const [head, type, said, acts] = [h('h2', { class: 'el-name' }), h('p', { class: 'type' }), h('p', { class: 'kind-said' }), h('div', { class: 'zone-card-acts' })];
      this.readKinds();
      fields.offer(this.kinds);
      this.card = { id, shape, head, type, said, fields, dates, acts, shown: '', el: h('div', { class: 'block zone-card' }, head, type, said, fields.el, dates.el, acts) };
    }
    this.renderCard(row);
    return this.card!.el;
  }

  /** The card is closed or another opens: what was typed in it and not yet saved is saved. */
  leaveCard(): void {
    this.leaveTyped();
    this.card = null;
  }

  private renderCard(row: Row): void {
    const c = this.card!;
    const { board, store, mapId } = this.o;
    const shape: Shape = row.shape === 'line' ? 'line' : 'polygon';
    const points = this.view?.zonePoints(c.id) ?? store.onMap('marker', mapId).filter((m) => linkId(m.zone) === c.id).length;
    const name = str(row, 'name') ?? NO_ZONE_NAME[shape];
    if (c.head.getAttribute('data-name') !== name) {
      c.head.setAttribute('data-name', name);
      if (c.head.firstChild?.nodeType === Node.TEXT_NODE) c.head.firstChild.textContent = name;
      else c.head.prepend(name);
    }
    c.type.textContent = [shapeName(shape), plural(points, 'point'), ...(board.zones.waiting(c.id) ? [NOT_SAVED_YET] : [])].join(' · ');
    c.said.textContent = str(row, 'subtype') ?? '';
    c.said.hidden = !c.said.textContent;
    c.fields.set(this.lookOf(c.id));
    const rest = board.zones.held(c.id) || !board.takesActs;
    c.fields.rest(rest);
    c.dates.set(elementSpan(row, 'zone'));
    c.dates.rest(rest);
    // The presses stay the same ones while what they say does: a name saved as one of them is pressed loses no press.
    const key = JSON.stringify([rest, this.asking && { ...this.asking, d: null }]);
    const q = c.acts.querySelector('#zone-delete-q');
    if (q && this.asking?.is === 'asked') q.textContent = deleteAsk(name, shape, this.asking.points, this.asking.maps, this.asking.links.length);
    if (key === c.shown) return;
    c.shown = key;
    const kept = c.acts.contains(document.activeElement);
    clear(c.acts);
    const a = this.asking?.id === c.id ? this.asking : null;
    if (a?.is === 'asked') {
      const q = h('p', { id: 'zone-delete-q' }, deleteAsk(name, shape, a.points, a.maps, a.links.length));
      const yes = button('Delete', () => {
        this.asking = null;
        if (!board.zones.remove(c.id, mapId, a.d, a.links)) return;
        this.view?.clearSelection();
        this.view?.focusMap();
      }, { class: 'danger zone-delete-yes', 'aria-describedby': 'zone-delete-q' });
      yes.addEventListener('keydown', (e) => e.repeat && e.key === 'Enter' && e.preventDefault());
      yes.disabled = rest;
      c.acts.append(h('div', { class: 'zone-ask', role: 'group', 'aria-labelledby': 'zone-delete-q' }, q, h('p', { class: 'zone-acts' }, yes, ' ', button('Cancel', () => this.ask(c.id, null), { class: 'quiet zone-delete-no' }))));
      yes.focus({ preventScroll: true });
      return;
    }
    const shapeIt = button(MOVE_POINTS, () => this.reshape(c.id), { class: 'zone-reshape' });
    const del = button('Delete', () => void this.askDelete(c.id), { class: 'danger zone-delete' });
    shapeIt.disabled = rest;
    del.disabled = rest || a?.is === 'counting';
    c.acts.append(h('p', { class: 'zone-acts' }, shapeIt, ' ', del));
    if (a?.is === 'counting') c.acts.append(h('p', { class: 'note', role: 'status' }, 'Counting its points.'));
    if (a?.is === 'failed') c.acts.append(h('p', { class: 'failure', role: 'alert' }, NOT_COUNTED_LINE));
    if (kept) del.focus({ preventScroll: true });
  }

  private ask(id: string, a: ZoneTools['asking']): void {
    this.asking = a;
    if (this.card?.id !== id) return;
    const row = this.o.board.zones.rowNow(id);
    if (row) this.renderCard(row);
  }

  /** Delete asks once, and says what goes: every point it has on every map, and what links to it, is read first. */
  async askDelete(id: string): Promise<void> {
    if (this.asking?.id === id && this.asking.is === 'counting') return;
    this.leaveTyped();
    this.ask(id, { id, is: 'counting' });
    try {
      const { zone, markers, links } = await this.o.readZone(id);
      if (this.asking?.id !== id) return;
      const own = markers.map((m) => ({ ...m, zone: linkId(m.zone), map: linkId(m.map) }) as Row);
      const { difference: d } = zoneRemoved(zone, own, this.o.mapId);
      const maps = new Set(own.filter((m) => m.zone === id && m.map && m.map !== this.o.mapId).map((m) => m.map));
      this.ask(id, { id, is: 'asked', d, points: d.remove.filter((r) => r.type === 'marker').length, maps: maps.size, links });
    } catch {
      if (this.asking?.id === id) this.ask(id, { id, is: 'failed' });
    }
  }

  /** One field left: saved by itself, when it says something new. An empty name is none, so the old one stays. */
  private save(id: string, what: keyof Look, look: Look): void {
    const was = this.lookOf(id);
    const { zones } = this.o.board;
    const one = (fields: Record<string, unknown>, w: ZoneWhat) => {
      this.view?.boardActed();
      zones.fields(id, this.o.mapId, fields, w);
    };
    if (what === 'name') {
      const name = look.name.trim();
      if (name && name !== was.name) one({ name }, 'name');
    } else if (what === 'kind') {
      const kind = look.kind.trim();
      if (kind !== was.kind) one({ supertype: kind || null }, 'kind');
    } else if (what === 'colour') {
      if (look.colour !== was.colour) one({ atlas_color: look.colour }, 'colour');
    } else if (look.opacity !== was.opacity) one({ atlas_opacity: look.opacity }, 'opacity');
    const row = zones.rowNow(id);
    if (row && this.card?.id === id) this.renderCard(row);
  }

  /** One date left, or both where one waited for the other: written as one act, with one Undo. */
  private saveDates(id: string, d: Partial<Span>): void {
    const { zones } = this.o.board;
    const fields = { ...('start' in d ? { start_date: d.start } : {}), ...('end' in d ? { end_date: d.end } : {}) };
    this.view?.boardActed();
    zones.fields(id, this.o.mapId, fields, 'dates');
    const row = zones.rowNow(id);
    if (row && this.card?.id === id) this.renderCard(row);
  }
}

/** Name, Kind and Colour, and a region's Opacity, on the form of a new one and on the card of one that is there. */
class Fields {
  readonly el: HTMLElement;
  private readonly name: HTMLInputElement;
  private readonly kind: HTMLInputElement;
  private readonly offered: HTMLDataListElement;
  private readonly own: HTMLButtonElement;
  private readonly swatches: { b: HTMLButtonElement; colour: string }[];
  private readonly any: HTMLInputElement;
  private readonly anyBox: HTMLElement;
  private readonly colourSaid: HTMLElement;
  private readonly opacity: HTMLInputElement;
  private readonly opacitySaid: HTMLElement;
  private look: Look = { name: '', kind: '', colour: null, opacity: null };
  /** Fields typed in and not yet left: what the world says does not write over them. */
  private typed = new Set<'name' | 'kind' | 'opacity' | 'colour'>();

  constructor(private readonly shape: Shape, private readonly usual: string, private readonly on: { live?: (look: Look) => void; commit?: (what: keyof Look, look: Look) => void }) {
    const n = ++Fields.made;
    const text = (cls: string, id: string, more: Record<string, string> = {}) => h('input', { type: 'text', id, class: cls, autocomplete: 'off', spellcheck: 'false', ...more });
    this.name = text('zf-name', `zf-name-${n}`);
    this.offered = h('datalist', { id: `zf-kinds-${n}` });
    this.kind = text('zf-kind', `zf-kind-${n}`, { list: `zf-kinds-${n}` });
    this.opacity = h('input', { type: 'range', id: `zf-opacity-${n}`, class: 'zf-opacity', min: '0', max: '100', step: '1' });
    this.opacitySaid = h('output', { class: 'zf-said', for: `zf-opacity-${n}` });
    const swatch = (label: string, cls = '') => button('', () => undefined, { class: `swatch${cls}`, 'aria-label': label, title: label, 'aria-pressed': 'false' });
    this.own = swatch('The colour of its kind', ' swatch-own');
    this.own.addEventListener('click', () => this.pick(null));
    this.swatches = SWATCHES.map(({ name, colour }) => {
      const b = swatch(name);
      b.style.setProperty('--ink', colour);
      b.addEventListener('click', () => this.pick(colour));
      return { b, colour };
    });
    this.any = h('input', { type: 'color', class: 'zf-any', 'aria-label': 'Any colour', title: 'Any colour' });
    this.anyBox = h('span', { class: 'swatch swatch-any' }, this.any);
    this.colourSaid = h('span', { class: 'zf-said' });
    this.el = h('div', { class: 'zone-fields' },
      h('div', { class: 'zf' }, h('label', { for: this.name.id }, 'Name'), this.name),
      h('div', { class: 'zf' }, h('label', { for: this.kind.id }, 'Kind'), this.kind, this.offered),
      h('div', { class: 'zf zf-colour', role: 'group', 'aria-labelledby': `zf-colour-${n}` }, h('span', { class: 'zf-label', id: `zf-colour-${n}` }, 'Colour ', this.colourSaid), h('div', { class: 'swatches' }, this.own, ...this.swatches.map((s) => s.b), this.anyBox)),
      // An opacity is how strongly an area is filled: a line has none to give.
      shape === 'polygon' && h('div', { class: 'zf' }, h('label', { for: this.opacity.id }, 'Opacity ', this.opacitySaid), this.opacity));
    this.typing(this.name, 'name', () => (this.look.name = this.name.value));
    this.typing(this.kind, 'kind', () => (this.look.kind = this.kind.value));
    this.typing(this.opacity, 'opacity', () => (this.look.opacity = Number(this.opacity.value) / 100));
    this.typing(this.any, 'colour', () => (this.look.colour = this.any.value.toLowerCase()));
  }

  private static made = 0;

  private typing(i: HTMLInputElement, what: 'name' | 'kind' | 'opacity' | 'colour', read: () => void): void {
    i.addEventListener('input', () => {
      this.typed.add(what);
      read();
      this.draw();
      this.on.live?.(this.look);
    });
    i.addEventListener('change', () => {
      // The arrow keys change it a step at a time: it is saved when it is left, not at every step.
      if (!(what === 'opacity' && this.byKeys)) this.left(what);
    });
    if (what === 'opacity') {
      i.addEventListener('keydown', () => (this.byKeys = true));
      i.addEventListener('pointerdown', () => (this.byKeys = false));
      i.addEventListener('blur', () => this.left(what));
    }
    if (i.type !== 'text' || !this.on.commit) return;
    i.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        this.left(what);
      } else if (e.key === 'Escape' && this.typed.has(what)) {
        // Escape gives back what was there; the card stays.
        e.preventDefault();
        e.stopPropagation();
        this.typed.delete(what);
        this.set(this.was);
      }
    });
  }

  private byKeys = false;

  /** What the world says, for Escape and for a name left empty. */
  private was: Look = { name: '', kind: '', colour: null, opacity: null };

  private left(what: 'name' | 'kind' | 'opacity' | 'colour'): void {
    if (!this.typed.delete(what)) return;
    if (this.on.commit) {
      const look = { ...this.look };
      if (what === 'name' && !look.name.trim()) return this.set(this.was);
      this.on.commit(what, look);
    }
  }

  /** Something typed here is new and not saved yet. */
  unsaved(): boolean {
    const { look, was } = this;
    return [...this.typed].some((k) => (k === 'name' ? !!look.name.trim() && look.name.trim() !== was.name : k === 'kind' ? look.kind.trim() !== was.kind : look[k] !== was[k]));
  }

  /** The card is being closed: each field typed in is saved as if it had been left. */
  leave(): void {
    for (const what of [...this.typed]) this.left(what);
  }

  private pick(colour: string | null): void {
    this.typed.delete('colour');
    this.look = { ...this.look, colour };
    this.draw();
    this.on.live?.(this.look);
    this.on.commit?.('colour', { ...this.look });
  }

  offer(kinds: readonly string[]): void {
    clear(this.offered);
    for (const k of kinds) this.offered.append(h('option', { value: k }));
  }

  rest(on: boolean): void {
    for (const i of [this.name, this.kind, this.opacity, this.any, this.own, ...this.swatches.map((s) => s.b)]) i.disabled = on;
  }

  set(look: Look): void {
    this.was = { ...look };
    const next = { ...look };
    for (const k of this.typed) Object.assign(next, { [k]: this.look[k] });
    this.look = next;
    this.draw();
  }

  private draw(): void {
    const { name, kind, colour, opacity } = this.look;
    if (this.name.value !== name) this.name.value = name;
    if (this.kind.value !== kind) this.kind.value = kind;
    const ink = zoneInk({ shape: this.shape, tone: toneOf(kind, null), colour: null });
    const ofKind = ink.colour ?? this.usual;
    this.own.style.setProperty('--ink', ofKind);
    this.own.setAttribute('aria-pressed', String(colour === null));
    let named = colour === null ? 'as its kind' : null;
    for (const s of this.swatches) {
      s.b.setAttribute('aria-pressed', String(s.colour === colour));
      if (s.colour === colour) named = s.b.title;
    }
    this.anyBox.classList.toggle('chosen', named === null);
    this.anyBox.style.setProperty('--ink', named === null ? colour! : 'transparent');
    if (this.any.value !== (colour ?? ofKind)) this.any.value = colour ?? ofKind;
    this.colourSaid.textContent = named ?? colour!;
    const pct = Math.round((opacity ?? FILL_AS_USUAL) * 100);
    if (Number(this.opacity.value) !== pct) this.opacity.value = String(pct);
    this.opacitySaid.textContent = `${pct}%`;
  }
}
