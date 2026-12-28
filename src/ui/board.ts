// The board's page parts: the list of the world's elements to place (a side panel at a desk, a sheet
// on a phone) and the lines under the map's bar (it saves as you go, Undo, the PIN asked for a held
// write, what was refused). The writes are the board's own (work/board.ts); a drop and a Place come
// here, and land through it. A row is dragged with a mouse onto the map; on touch a row is chosen and
// Place puts it at the middle of the map. The list reads one type at a time, on demand, through the
// page's queue; an element already on this map says "On this map" and its press selects its Pin.
import { ELEMENT_TYPES } from '@onlyworlds/sdk';
import {
  clampDrop, swapWords, DELETE_SKETCH, EMPTY_BOARD_LINE, EMPTY_BOARD_TOUCH_LINE, LINK_TO, MAKE_ELEMENT, MAKE_RELATION, NAME_MAX, NEW_SKETCH, NO_NAME, ON_THIS_MAP, PINS_WAIT_LINE, PLACE_IT, placeSpot, placeWords, SAVED_WORD, SAVES_LINE, SKETCH_NOTE, SWAP, type Sketch,
} from '../core/board';
import { linkTargets, offerSheet, PROPOSED_WORDS, relationName, type End, type Offer } from '../core/link';
import { str } from '../core/rows';
import type { Row } from '../core/types';
import type { WorldStore } from '../core/store';
import { EMPTY_ALONE_LINE, savedInWords, TYPE_AT_SAVE_LINE } from '../core/draft-words';
import type { PanelBoard } from '../work/panel-board';
import { button, clear, h, isPhone, typeIcon, typeName } from './dom';
import type { BoardHooks, MapView } from './mapview';
import { SLOP } from './modes';
import { ZoneTools } from './zones';

/** The types a board places: every element type but Pin and Marker, in the standard's order. */
export const PLACEABLE = (ELEMENT_TYPES as readonly string[]).filter((t) => t !== 'pin' && t !== 'marker');
/** The types a sketch can be made: what the board places, less Map (a map inside a map is a later stage). */
export const PROMOTABLE = PLACEABLE.filter((t) => t !== 'map');
/** At most this many rows are drawn at once; the filter finds the rest. */
const ROWS_SHOWN = 200;

/** A type in the plural, as a person says it: "characters", "abilities", "species", "phenomena". */
export function typePlural(type: string): string {
  const one = typeName(type).toLowerCase();
  if (one === 'species') return 'species';
  if (one === 'phenomenon') return 'phenomena';
  if (one.endsWith('y')) return `${one.slice(0, -1)}ies`;
  return `${one}s`;
}

export interface BoardPanelOptions {
  board: PanelBoard;
  mapId: string;
  /** The world's counts by type, where keel served them. */
  counts: Record<string, unknown> | undefined;
  /** The rows of one type, read once per world (through the page's queue) and kept. */
  read: (type: string) => Promise<Row[]>;
  /** The rows already read, by type. */
  held: Map<string, Row[]>;
  /** Words for a failed read of a type. */
  failed: (err: unknown, type: string) => string;
  /** Every Pin of this Map has been read: before that, an element already on it cannot be told. */
  pinsRead: () => boolean;
  /** The store's row of an element now (a link's offer reads its marks from it). */
  rowOf?: (id: string) => Row | undefined;
  /** What drawing and changing regions reads: the page's store, whether this map's have all come, and one with all its points. */
  store: Pick<WorldStore, 'get' | 'onMap'>;
  zonesRead: () => boolean;
  readZone: (id: string) => Promise<{ zone: Row; markers: Row[]; links: string[] }>;
  /** What a region drawn on an account with no PIN needs of the page (ui/zones.ts). */
  tryAgain: () => void;
  letGo: () => void;
  /** The map is a draft: what stands in the place of "changes save", and what a sketch element's card can do. */
  draft?: {
    state: HTMLElement;
    /** It belongs to no world yet: there is no list of elements to place, only sketch elements. */
    alone: boolean;
    rename: (sketch: string, name: string) => void;
    /** Another tab changed the map: the press that reads it again, in place of Try again. */
    behind: () => HTMLElement | null;
  };
  /** The map was saved here a moment ago, into the world of this name: the bar says so. */
  savedIn?: string | null;
}

export class BoardPanel implements BoardHooks {
  readonly list: HTMLElement;
  readonly quiet: HTMLElement;
  readonly bar: HTMLElement;
  readonly zones: ZoneTools;
  private view: MapView | null = null;
  private savingLine: HTMLElement;
  private type: string;
  private chosen: Row | null = null;
  /** The element somebody came here to place: chosen from the start, and its row stands first whatever the list holds. */
  private brought: Row | null = null;
  /** The choice was made by keyboard: the line says its way to place too. */
  private chosenByKeys = false;
  private filter = '';
  private reading: string | null = null;
  private readFail: { type: string; text: string } | null = null;
  private rowsBox: HTMLElement;
  private listLine: HTMLElement;
  private placeHint: HTMLElement;
  private typeSelect: HTMLSelectElement;
  private filterInput: HTMLInputElement;
  private savesLine: HTMLElement;
  private undoBtn: HTMLButtonElement;
  private redoBtn: HTMLButtonElement;
  /** Saved, for a moment after an act that saved (shown on a phone, where no line says that changes save). */
  private savedEl: HTMLElement;
  private savesSeen: number;
  private savedTimer = 0;
  private emptyLine: HTMLElement;
  private statusLine: HTMLElement;
  private statusWords: HTMLElement;
  private statusRetry: HTMLButtonElement;
  private ask: HTMLElement;
  private askInput: HTMLInputElement;
  private askError: HTMLElement;
  private askSave: HTMLButtonElement;
  private ghost: HTMLElement | null = null;
  private dragged = false;
  private destroyed = false;
  private sketchBtn: HTMLButtonElement;
  private sketchNote: HTMLElement;
  /** This page of the board said the note beside the first sketch (it is said once in a world). */
  private notedHere = false;
  private madeBox: HTMLElement;
  /** Make it an element's filter, per sketch card drawn. */
  private typeFilter = '';
  /** Link to…: the element it started from, the other end once chosen, the filters, Swap, the Relation's name. */
  private linking: { el: string; other: string | null; filter: string; offerFilter: string; swapped: boolean; relation: string | null } | null = null;

  constructor(private readonly o: BoardPanelOptions) {
    this.zones = new ZoneTools({
      board: o.board,
      mapId: o.mapId,
      store: o.store,
      zonesRead: o.zonesRead,
      worldZones: async () => o.held.get('zone') ?? o.read('zone'),
      readZone: o.readZone,
      tryAgain: o.tryAgain,
      letGo: o.letGo,
    });
    const counted = (t: string) => {
      const n = o.counts?.[t];
      return typeof n === 'number' ? n : null;
    };
    // The type last used in this world (kept by the world's board while the page is open), else Character.
    const last = o.board.lastType;
    this.type = last && PLACEABLE.includes(last) ? last : 'character';
    this.typeSelect = h('select', { id: 'board-type', class: 'board-type' });
    // Types with elements first, then the ones keel counts at 0, each group in the standard's order.
    const order = [...PLACEABLE.filter((t) => counted(t) !== 0), ...PLACEABLE.filter((t) => counted(t) === 0)];
    for (const t of order) {
      const n = counted(t);
      const opt = h('option', { value: t }, n !== null ? `${typeName(t)} (${n.toLocaleString('en-US')})` : typeName(t));
      if (t === this.type) opt.selected = true;
      this.typeSelect.append(opt);
    }
    this.typeSelect.addEventListener('change', () => {
      this.type = this.typeSelect.value;
      this.o.board.lastType = this.type;
      this.chosen = null;
      void this.load();
    });
    this.filterInput = h('input', { id: 'board-filter', type: 'search', autocomplete: 'off', spellcheck: 'false', placeholder: 'Filter by name', 'aria-label': 'Filter by name' });
    this.filterInput.addEventListener('input', () => {
      this.filter = this.filterInput.value.trim().toLowerCase();
      this.renderRows();
    });
    this.listLine = h('p', { class: 'board-list-line note', role: 'status' });
    this.rowsBox = h('ul', { class: 'rows board-rows', 'aria-label': 'Elements to place' });
    this.sketchBtn = button(NEW_SKETCH, () => this.newSketch(), { class: 'new-sketch' });
    this.placeHint = h('p', { class: 'hint place-hint', role: 'status' });
    this.list = h('section', { class: 'board-list', 'aria-labelledby': 'board-list-h' },
      h('h2', { id: 'board-list-h' }, 'Place an element'),
      h('div', { class: 'board-pick' }, h('label', { for: 'board-type' }, 'Type'), this.typeSelect),
      h('div', { class: 'field' }, this.filterInput),
      this.listLine,
      this.rowsBox,
      this.placeHint,
      h('p', { class: 'sketch-row-new' }, this.sketchBtn));

    this.undoBtn = button('Undo', () => this.undo(), { class: 'quiet undo' });
    this.redoBtn = button('Redo', () => this.redo(), { class: 'quiet redo' });
    this.savedEl = h('span', { class: 'saved', role: 'status' });
    this.savesSeen = o.board.saves;
    const state = o.draft?.state ?? h('span', { class: 'saves-line' }, o.savedIn !== undefined ? h('span', { class: 'saved-in', title: savedInWords(o.savedIn) }, savedInWords(o.savedIn)) : null, o.savedIn !== undefined ? ' · ' : null, SAVES_LINE);
    this.savesLine = h('p', { class: 'saves' }, state, ' ', this.savedEl, ' ', this.undoBtn, ' ', this.redoBtn);
    this.quiet = h('div', { class: 'board-bar' }, this.savesLine);
    this.emptyLine = h('p', { class: 'board-empty note' }, EMPTY_BOARD_LINE);
    this.statusWords = h('span', {});
    this.statusRetry = button('Try again', () => {
      if (this.o.board.off) this.o.tryAgain();
      this.o.board.retry();
    }, { class: 'retry board-retry' });
    this.statusLine = h('p', { class: 'board-status failure', role: 'alert' }, this.statusWords, ' ', this.statusRetry);
    this.askInput = h('input', { id: 'board-pin', type: 'password', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'data-lpignore': 'true', 'data-1p-ignore': 'true' });
    this.askError = h('p', { class: 'error', role: 'alert' });
    this.askSave = button('Save with this PIN', () => void this.submitPin(), { class: 'pin-save' });
    this.askInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      void this.submitPin();
    });
    this.ask = h('div', { class: 'pin-ask' },
      h('label', { for: 'board-pin' }, ''),
      h('div', { class: 'field' }, this.askInput, this.askSave, button('Cancel', () => this.o.board.cancelPin(), { class: 'quiet pin-cancel' })),
      this.askError);
    this.sketchNote = h('p', { class: 'sketch-note note' }, SKETCH_NOTE);
    this.madeBox = h('p', { class: 'board-made failure', role: 'alert' });
    this.savingLine = h('p', { class: 'board-saving note', role: 'status' });
    this.bar = h('div', { class: 'board-bar board-lines' }, this.savingLine, this.sketchNote, this.emptyLine, this.ask, this.statusLine, this.madeBox);
    this.rowsBox.addEventListener('keydown', (e) => this.rowKeys(e));
    this.render();
  }

  /** The map view this panel serves, once it is built. */
  attach(view: MapView): void {
    this.view = view;
    this.zones.attach(view);
    view.setBoard(this);
    this.render();
  }

  destroy(): void {
    this.destroyed = true;
    clearTimeout(this.savedTimer);
    this.zones.destroy();
    this.endDrag();
  }

  get mapId(): string {
    return this.o.mapId;
  }

  // ---- BoardHooks

  /** With no world there is nothing to list: its one press for a sketch element stands in the bar instead. */
  get pressInstead(): HTMLElement | null {
    return this.o.draft?.alone ? this.sketchBtn : null;
  }

  /** On a draft what was typed is kept however its field is left; on a world's board a name not entered makes nothing. */
  get keepsTyped(): boolean {
    return !!this.o.draft;
  }

  saving(): ReadonlySet<string> {
    return this.o.board.busy;
  }

  seen(pinId: string): number | null {
    return this.o.board.seen(pinId);
  }

  move(pinId: string, x: number, y: number, seen: number | null): void {
    this.o.board.move(pinId, x, y, seen);
  }

  takeOut(pinIds: string[]): void {
    const free = pinIds.filter((id) => this.o.board.canAct(id));
    if (!free.length) return;
    this.view?.boardActed();
    let any = false;
    for (const id of free) any = this.o.board.takeOut(id) || any;
    if (any) this.view?.clearSelection();
  }

  undo(): void {
    // What it takes back may be out of sight at the date chosen.
    if (this.o.board.canUndo) this.view?.allDates();
    if (this.o.board.undoLast()) this.view?.boardActed();
  }

  redo(): void {
    if (this.o.board.canRedo) this.view?.allDates();
    if (this.o.board.redoLast()) this.view?.boardActed();
  }

  canPutBack(pinId: string): boolean {
    return this.o.board.canPutBack(pinId);
  }

  placeMiddle(): void {
    this.placeChosen();
  }

  choosing(): boolean {
    return this.chosen !== null && this.o.pinsRead() && !this.onThisMap(this.chosen.id);
  }

  dropChoice(): void {
    if (!this.chosen) return;
    this.chosen = null;
    this.renderRows();
  }

  placeAt(x: number, y: number): void {
    if (this.chosen) this.place(this.chosen, x, y);
  }

  listShown(open: boolean): void {
    // A choice nobody sees must not wait for the next press.
    if (!open) this.dropChoice();
    if (open && !this.o.held.has(this.type) && this.reading !== this.type) void this.load();
  }

  // ---- sketches

  sketches(): readonly Sketch[] {
    return this.o.board.sketchesOn(this.o.mapId);
  }

  makeSketch(name: string, x: number, y: number): string | null {
    return this.o.board.addSketch(this.o.mapId, name, x, y)?.id ?? null;
  }

  moveSketch(id: string, x: number, y: number): void {
    this.o.board.moveSketch(this.o.mapId, id, x, y);
  }

  deleteSketch(id: string): void {
    this.o.board.deleteSketch(this.o.mapId, id);
  }

  /** New sketch: its name asked at the middle of the free map, stepped clear of the Pins and sketches there (B4's Place). */
  private newSketch(): void {
    const v = this.view;
    v?.allDates();
    const s = v?.scene;
    if (!v || !s) return;
    // On a phone the list is a sheet over the map: it makes room for the name asked there.
    if (isPhone()) v.toggleBoardList(false);
    const centre = v.freeCentre();
    if (!centre) return;
    const taken = [...s.items.flatMap((i) => (i.kind === 'pin' ? [{ x: i.x, y: i.y }] : [])), ...this.sketches()];
    const [x, y] = placeSpot(centre, taken, s.frame, v.pinStep());
    v.askSketchName(x, y);
  }

  /** A sketch's card: its name, Make it an element (the types, with a filter, the name kept), Delete sketch. */
  sketchCard(id: string): HTMLElement | null {
    const k = this.sketches().find((x) => x.id === id);
    if (!k) return null;
    if (this.o.draft) return this.draftSketchCard(k);
    const b = this.o.board;
    const block = h('div', { class: 'block sketch-card' }, h('h2', {}, k.name), h('p', { class: 'type' }, 'Sketch element, not saved'));
    const filter = h('input', { type: 'search', class: 'type-filter', autocomplete: 'off', spellcheck: 'false', placeholder: 'Filter types', 'aria-label': 'Filter types', 'data-keep': 'type-filter' });
    filter.value = this.typeFilter;
    filter.addEventListener('input', () => {
      this.typeFilter = filter.value;
      this.view?.boardChanged();
    });
    const want = this.typeFilter.trim().toLowerCase();
    const types = PROMOTABLE.filter((t) => !want || typeName(t).toLowerCase().includes(want));
    const ul = h('ul', { class: 'rows type-rows', 'aria-label': MAKE_ELEMENT });
    for (const t of types) {
      const press = button('', () => {
        const s = this.view?.scene;
        if (!s) return;
        this.view?.allDates();
        this.view?.boardActed();
        if (b.promote(this.o.mapId, id, t, s.frame)) {
          this.typeFilter = '';
          this.view?.selectSketch(null);
          // The new element stays selected, its card open, so Link to is one press away.
          const made = b.promoted;
          if (made) this.view?.selectWhenDrawn(`pin:${made.pin}`);
        }
      }, { class: 'row type-row', 'data-type': t, 'data-keep': `type-${t}` });
      // The type's icon beside its name (drawing only: the name is what a screen reader reads).
      press.append(...[typeIcon(t), h('span', { class: 'type-word' }, typeName(t))].filter((n): n is SVGSVGElement | HTMLSpanElement => !!n));
      press.disabled = !b.takesActs;
      ul.append(h('li', {}, press));
    }
    block.append(h('h3', {}, MAKE_ELEMENT), h('div', { class: 'field' }, filter));
    if (!b.takesActs && b.off) block.append(h('p', { class: 'note' }, b.off));
    if (!types.length) block.append(h('p', { class: 'note' }, `No type has “${this.typeFilter.trim()}” in its name.`));
    block.append(ul);
    const del = button(DELETE_SKETCH, () => {
      this.view?.selectSketch(null);
      this.deleteSketch(id);
    }, { class: 'danger delete-sketch' });
    block.append(h('p', { class: 'take-off-row' }, del, ' ', h('span', { class: 'hint' }, 'Nothing was saved, so nothing is taken out of the world.')));
    return block;
  }

  /** On a draft: its name to change, and Delete. What it becomes is chosen at the save. One element while it is open, so typing is never drawn over. */
  private draftCard: { id: string; el: HTMLElement; name: HTMLInputElement; was: string } | null = null;
  private draftSketchCard(k: Sketch): HTMLElement {
    if (this.draftCard?.id !== k.id) {
      const name = h('input', { type: 'text', id: 'sketch-rename', class: 'sketch-rename', maxlength: String(NAME_MAX), autocomplete: 'off', spellcheck: 'false', 'data-keep': 'sketch-rename' });
      const card = { id: k.id, name, was: k.name, el: h('div', { class: 'block sketch-card' }) };
      const leave = () => {
        const n = name.value.trim();
        if (!n) name.value = card.was;
        else if (n !== card.was) this.o.draft!.rename(card.id, n);
      };
      name.addEventListener('change', leave);
      name.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
          e.preventDefault();
          leave();
        } else if (e.key === 'Escape' && name.value !== card.was) {
          e.preventDefault();
          e.stopPropagation();
          name.value = card.was;
        }
      });
      const del = button(DELETE_SKETCH, () => {
        this.view?.selectSketch(null);
        this.deleteSketch(k.id);
      }, { class: 'danger delete-sketch' });
      card.el.append(h('p', { class: 'type' }, TYPE_AT_SAVE_LINE), h('div', { class: 'zf' }, h('label', { for: 'sketch-rename' }, 'Name'), name), h('p', { class: 'take-off-row' }, del));
      name.value = k.name;
      this.draftCard = card;
    }
    const c = this.draftCard;
    if (k.name !== c.was) {
      c.was = k.name;
      c.name.value = k.name;
    }
    return c.el;
  }

  /** A name typed on a sketch element's card and not left yet: whether there is one, and to keep it. */
  typingName(keep = false): boolean {
    const c = this.draftCard;
    const n = c?.name.isConnected ? c.name.value.trim() : '';
    if (!c || !n || n === c.was) return false;
    if (keep) this.o.draft!.rename(c.id, n);
    return true;
  }

  // ---- a line between two elements

  pendingLinks(): readonly { holder: string; other: string }[] {
    return [...this.o.board.linkDrafts.values()];
  }

  /** An element at one end: its body held, its type the body's lowercased (as the scene reads it). */
  private endOf(el: string): End | null {
    const s = this.view?.whole;
    const row = this.o.rowOf?.(el);
    if (!s || !row) return null;
    const pin = (s.byElement.get(el) ?? []).map((id) => s.byId.get(id)).find((it) => it?.kind === 'pin');
    const type = pin?.kind === 'pin' ? pin.elementType : null;
    if (!type || !PLACEABLE.includes(type)) return null;
    return { id: el, type, name: str(row, 'name') ?? NO_NAME };
  }

  /** The other elements on this Map a line may reach: every Pin of the start's own element left out, each element once. */
  private targets(start: string): End[] {
    const s = this.view?.whole;
    if (!s) return [];
    // Elements with a Pin on this Map (a Zone's element is not offered: a line runs between Pins).
    const pinned = [...s.byElement].filter(([, ids]) => ids.some((id) => id.startsWith('pin:'))).map(([el]) => el);
    return linkTargets(start, pinned, (el) => this.endOf(el));
  }

  /** The card's Link to… for a Pin's element, and once opened, its list and then its offer. */
  linkCard(_pinId: string, el: string): HTMLElement | null {
    const b = this.o.board;
    const start = this.o.draft ? null : this.endOf(el);
    if (!start) return null;
    const box = h('div', { class: 'link-box' });
    const l = this.linking?.el === el ? this.linking : null;
    if (!l) {
      const open = button(LINK_TO, () => {
        this.linking = { el, other: null, filter: '', offerFilter: '', swapped: false, relation: null };
        this.view?.boardChanged();
      }, { class: 'link-to', 'data-keep': 'link-to' });
      open.disabled = !b.takesActs;
      box.append(h('p', {}, open));
      return box;
    }
    const cancel = button('Cancel', () => {
      this.linking = null;
      this.view?.boardChanged();
    }, { class: 'quiet link-cancel', 'data-keep': 'link-cancel' });
    const other = l.other ? this.endOf(l.other) : null;
    if (!other) {
      l.other = null;
      box.append(h('h3', {}, `Link ${start.name} to`));
      const filter = h('input', { type: 'search', class: 'link-filter', autocomplete: 'off', spellcheck: 'false', placeholder: 'Filter by name', 'aria-label': 'Filter by name', 'data-keep': 'link-filter' });
      filter.value = l.filter;
      filter.addEventListener('input', () => {
        l.filter = filter.value;
        this.view?.boardChanged();
      });
      const want = l.filter.trim().toLowerCase();
      const all = this.targets(el);
      const shown = all.filter((t) => !want || t.name.toLowerCase().includes(want));
      const ul = h('ul', { class: 'rows link-targets', 'aria-label': `Link ${start.name} to` });
      for (const t of shown) {
        const press = button('', () => {
          l.other = t.id;
          this.view?.boardChanged();
        }, { class: 'row link-target', 'data-el': t.id, 'data-keep': `target-${t.id}` });
        press.append(h('span', { class: 'row-name' }, t.name), h('span', { class: 'row-meta' }, typeName(t.type)));
        ul.append(h('li', {}, press));
      }
      box.append(h('div', { class: 'field' }, filter));
      if (!all.length) box.append(h('p', { class: 'note' }, 'No other element on this map can be linked.'));
      else if (!shown.length) box.append(h('p', { class: 'note' }, `No element on this map has “${l.filter.trim()}” in its name.`));
      box.append(ul, h('p', {}, cancel));
      return box;
    }
    const sheet = offerSheet({ start, other, swapped: l.swapped, rowOf: (id) => this.o.rowOf?.(id), nameOf: (id) => str(this.o.rowOf?.(id), 'name'), busy: (id) => b.busy.has(id) });
    box.append(h('h3', {}, `Link ${start.name} and ${other.name}`));
    if (sheet.none) {
      box.append(h('p', { class: 'note link-none' }, sheet.none.words));
      const plan = sheet.none.relation;
      if (plan) {
        if (l.relation === null) l.relation = relationName(start, other);
        const name = h('input', { type: 'text', class: 'relation-name', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'The Relation’s name', 'data-keep': 'relation-name' });
        name.value = l.relation;
        name.addEventListener('input', () => (l.relation = name.value));
        const make = button(MAKE_RELATION, () => {
          const n = (l.relation ?? '').trim();
          if (!n) return;
          this.view?.boardActed();
          if (b.makeRelation(n, plan)) {
            this.linking = null;
            this.view?.boardChanged();
          }
        }, { class: 'make-relation', 'data-keep': 'make-relation' });
        make.disabled = !b.takesActs;
        box.append(h('div', { class: 'field' }, h('label', {}, 'Name ', name)), h('p', {}, make));
      }
      box.append(h('p', {}, cancel));
      return box;
    }
    if (sheet.swap) {
      // Which way the link runs: from the element that holds the field to the one it names.
      const [from, to] = l.swapped ? [other, start] : [start, other];
      box.append(h('p', { class: 'swap-row' }, h('span', { class: 'swap-dir' }, swapWords(from.name, to.name)), ' ', button(SWAP, () => {
        l.swapped = !l.swapped;
        this.view?.boardChanged();
      }, { class: 'quiet swap', 'data-keep': 'swap' })));
    }
    if (sheet.filter) {
      const f = h('input', { type: 'search', class: 'offer-filter', autocomplete: 'off', spellcheck: 'false', placeholder: 'Filter links', 'aria-label': 'Filter links', 'data-keep': 'offer-filter' });
      f.value = l.offerFilter;
      f.addEventListener('input', () => {
        l.offerFilter = f.value;
        this.view?.boardChanged();
      });
      box.append(h('div', { class: 'field' }, f));
    }
    const want = sheet.filter ? l.offerFilter.trim().toLowerCase() : '';
    for (const g of sheet.groups) {
      const offers = g.offers.filter((o) => !want || o.text.toLowerCase().includes(want) || o.field.replace(/_/g, ' ').includes(want));
      if (!offers.length) continue;
      const ul = h('ul', { class: 'rows offers' });
      for (const o of offers) ul.append(h('li', {}, this.offerRow(o)));
      box.append(h('h4', { class: 'offer-head' }, g.head), ul);
    }
    box.append(h('p', {}, cancel));
    return box;
  }

  /** One offer: its words, its marks, and the choice (off while its holder saves; doing nothing when already linked). */
  private offerRow(o: Offer): HTMLElement {
    const b = this.o.board;
    const descId = `offer-d-${o.holder.id}-${o.field}`;
    const press = button('', () => {
      if (o.linked) return;
      // Checked again at the choice: the holder may have begun saving since the offer was drawn.
      if (b.busy.has(o.holder.id)) return this.view?.boardChanged();
      this.view?.boardActed();
      if (b.link(o)) {
        this.linking = null;
        this.view?.boardChanged();
      }
    }, { class: `row offer${o.linked ? ' linked' : ''}`, 'data-field': o.field, 'data-holder': o.holder.id, 'data-keep': `offer-${o.holder.id}-${o.field}`, 'aria-describedby': o.description ? descId : undefined, title: o.description ?? undefined });
    press.append(h('span', { class: 'row-name' }, o.text));
    if (o.linked) press.append(h('span', { class: 'row-meta' }, 'Already linked'));
    press.disabled = !!o.busy || !b.takesActs;
    const marks: (HTMLElement | null)[] = [
      o.description ? h('span', { id: descId, class: 'hidden-desc', hidden: true }, o.description) : null,
      o.replaces ? h('p', { class: 'mark replaces' }, o.replaces) : null,
      o.proposed ? h('p', { class: 'mark proposed' }, PROPOSED_WORDS) : null,
      o.busy ? h('p', { class: 'mark busy' }, o.busy) : null,
    ];
    return h('div', { class: 'offer-row' }, press, ...marks);
  }

  // ---- the list

  /** Somebody came from an element's page to place it on this map: chosen, with the list open, so the next press puts it down. */
  bring(r: Row, type: string, byKeys: boolean): void { // the list stands on its type already (the board's last)
    if (type !== this.type) return;
    this.brought = this.chosen = r;
    this.chosenByKeys = byKeys;
    this.view?.toggleBoardList(true);
    this.view?.choiceMade();
    this.view?.allDates();
    this.renderRows();
  }

  private async load(): Promise<void> {
    const type = this.type;
    this.readFail = null;
    if (this.o.held.has(type)) return this.renderRows();
    this.reading = type;
    this.renderRows();
    try {
      await this.o.read(type);
    } catch (err) {
      if (this.destroyed) return;
      if (this.type === type) this.readFail = { type, text: this.o.failed(err, type) };
    } finally {
      if (this.reading === type) this.reading = null;
    }
    if (!this.destroyed && this.type === type) this.renderRows();
  }

  private onThisMap(el: string): boolean {
    return !!this.view?.whole?.byElement.get(el)?.some((id) => id.startsWith('pin:'));
  }

  private renderRows(): void {
    const focusEl = (document.activeElement as HTMLElement | null)?.closest?.('.board-row')?.getAttribute('data-el') ?? null;
    clear(this.rowsBox);
    const rows = this.o.held.get(this.type);
    const one = typeName(this.type).toLowerCase();
    const many = typePlural(this.type);
    if (this.readFail && this.readFail.type === this.type) {
      clear(this.listLine);
      this.listLine.className = 'board-list-line failure';
      this.listLine.append(this.readFail.text + ' ', button('Try again', () => void this.load(), { class: 'retry' }));
    } else if (!rows) {
      this.listLine.className = 'board-list-line progress';
      this.listLine.textContent = `Reading the ${many}.`;
    } else {
      this.listLine.className = 'board-list-line note';
      this.listLine.textContent = '';
    }
    if (rows) {
      const shown = rows
        .filter((r) => !this.filter || (str(r, 'name') ?? '').toLowerCase().includes(this.filter))
        .sort((a, b) => (str(a, 'name') ?? '').localeCompare(str(b, 'name') ?? '', undefined, { sensitivity: 'base', numeric: true }));
      if (!rows.length) this.listLine.textContent = `No ${many} in this world yet.`;
      else if (!shown.length) this.listLine.textContent = `No ${one} has a name with “${this.filterInput.value.trim()}” in it. Clear the filter to see them all.`;
      else if (shown.length > ROWS_SHOWN) this.listLine.textContent = `The first ${ROWS_SHOWN} of ${shown.length.toLocaleString('en-US')}; the filter finds the rest.`;
      const first = this.brought && shown.find((r) => r.id === this.brought!.id);
      const drawn = (first ? [first, ...shown.filter((r) => r !== first)] : shown).slice(0, ROWS_SHOWN);
      // A choice whose row is not drawn, or that is on the map by now, is no choice.
      if (this.chosen && (!drawn.some((r) => r.id === this.chosen!.id) || this.onThisMap(this.chosen.id))) this.chosen = null;
      for (const r of drawn) this.rowsBox.append(this.row(r));
    }
    const hint = !this.chosen ? '' : !this.o.pinsRead() ? PINS_WAIT_LINE : placeWords(str(this.chosen, 'name') ?? NO_NAME, this.chosenByKeys);
    if (this.placeHint.textContent !== hint) this.placeHint.textContent = hint;
    if (focusEl) this.rowsBox.querySelector<HTMLElement>(`.board-row[data-el="${CSS.escape(focusEl)}"]`)?.focus({ preventScroll: true });
  }

  private row(r: Row): HTMLElement {
    const name = str(r, 'name') ?? NO_NAME;
    const on = this.onThisMap(r.id);
    const chosen = this.chosen?.id === r.id;
    const b = button('', (e) => {
      if (this.dragged) return;
      if (on) return this.view?.selectElement(r.id, true);
      this.chosen = chosen ? null : r;
      // A press made by a key has no click count.
      this.chosenByKeys = e.detail === 0;
      this.view?.choiceMade();
      // Where it goes is chosen with everything in sight.
      if (this.chosen) this.view?.allDates();
      this.renderRows();
    }, { class: `row board-row${on ? ' on-map' : ''}`, 'data-el': r.id, 'aria-pressed': on ? undefined : String(chosen) });
    b.append(h('span', { class: 'row-name' }, name), h('span', { class: 'row-meta' }, on ? ON_THIS_MAP : typeName(this.type)));
    if (!on) b.addEventListener('pointerdown', (e) => this.dragStart(e, r));
    return h('li', {}, b);
  }

  /** Arrows move along the rows; Enter on a row not yet on this map places it at the middle of the map. */
  private rowKeys(e: KeyboardEvent): void {
    const t = (e.target as HTMLElement).closest<HTMLElement>('.board-row');
    if (!t) return;
    const all = [...this.rowsBox.querySelectorAll<HTMLElement>('.board-row')];
    const i = all.indexOf(t);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      all[Math.max(0, Math.min(all.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const el = t.dataset.el;
      const r = this.o.held.get(this.type)?.find((x) => x.id === el);
      if (!r) return;
      if (this.onThisMap(r.id)) return this.view?.selectElement(r.id, true);
      this.chosen = r;
      this.placeChosen();
    }
  }

  /** Enter: the chosen element at the middle of the free map, stepped clear of the Pins there. */
  private placeChosen(): void {
    const r = this.chosen;
    const v = this.view;
    v?.allDates();
    const s = v?.scene;
    if (!r || !v || !s) return;
    const centre = v.freeCentre();
    if (!centre) return;
    const taken = s.items.flatMap((i) => (i.kind === 'pin' ? [{ x: i.x, y: i.y }] : []));
    const [x, y] = placeSpot(centre, taken, s.frame, v.placeStep());
    this.place(r, x, y);
  }

  /** Every way from the list to the map ends here: never before the Map's Pins are read, never a second Pin for one on it. */
  private place(r: Row, x: number, y: number): void {
    if (this.onThisMap(r.id)) return this.view?.selectElement(r.id, true);
    if (!this.o.pinsRead()) {
      this.chosen = r;
      return this.renderRows();
    }
    this.view?.allDates();
    this.view?.boardActed();
    this.o.board.place(this.o.mapId, { id: r.id, type: this.type, name: str(r, 'name') ?? '' }, x, y);
    this.chosen = null;
    this.renderRows();
  }

  // ---- a row dragged onto the map (a mouse; a touch scrolls the list)

  private drag: { r: Row; x: number; y: number; on: boolean; move: (e: PointerEvent) => void; up: (e: PointerEvent) => void } | null = null;

  private dragStart(e: PointerEvent, r: Row): void {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    this.endDrag();
    this.dragged = false;
    const move = (ev: PointerEvent) => {
      const d = this.drag;
      if (!d) return;
      if (!d.on && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > SLOP) {
        d.on = true;
        this.dragged = true;
        this.view?.allDates();
        this.ghost = h('div', { class: 'drag-ghost', 'aria-hidden': 'true' }, str(r, 'name') ?? NO_NAME);
        document.body.append(this.ghost);
      }
      if (d.on && this.ghost) {
        ev.preventDefault();
        this.ghost.style.left = `${ev.clientX + 12}px`;
        this.ghost.style.top = `${ev.clientY + 8}px`;
      }
    };
    const up = (ev: PointerEvent) => {
      const d = this.drag;
      this.endDrag();
      if (!d?.on) return;
      // The click that follows a drag does not choose the row.
      setTimeout(() => (this.dragged = false), 0);
      const v = this.view;
      const s = v?.scene;
      if (!v || !s || !v.overMap(ev.clientX, ev.clientY)) return;
      const at = v.mapPointAt(ev.clientX, ev.clientY);
      if (!at) return;
      const [x, y] = clampDrop(at[0], at[1], s.frame);
      this.place(d.r, x, y);
    };
    this.drag = { r, x: e.clientX, y: e.clientY, on: false, move, up };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }

  private endDrag(): void {
    const d = this.drag;
    this.drag = null;
    if (d) {
      window.removeEventListener('pointermove', d.move);
      window.removeEventListener('pointerup', d.up);
      window.removeEventListener('pointercancel', d.up);
    }
    this.ghost?.remove();
    this.ghost = null;
  }

  // ---- the bar

  private async submitPin(): Promise<void> {
    const typed = this.askInput.value;
    this.askInput.value = '';
    await this.o.board.submitPin(typed);
  }

  /** Undo and Redo name what they do; on a phone the word alone is drawn, and the rest is still read out. */
  private pressWords(b: HTMLButtonElement, word: string, words: string | null, on: boolean): void {
    b.hidden = !words;
    b.disabled = !on;
    if (!words || b.textContent === words) return;
    clear(b);
    b.append(word, h('span', { class: 'what' }, words.slice(word.length)));
    b.title = words;
  }

  /** Saved, for two seconds, once every change made so far has landed. A line that says what went wrong stands alone. */
  private sayWhenSaved(): void {
    const b = this.o.board;
    if (b.unconfirmed || b.saves === this.savesSeen) return;
    this.savesSeen = b.saves;
    if (b.status) return;
    this.savedEl.textContent = SAVED_WORD;
    clearTimeout(this.savedTimer);
    this.savedTimer = window.setTimeout(() => (this.savedEl.textContent = ''), 2000);
  }

  /** Everything the board's state says, drawn again (the typed PIN and the focus are kept). */
  render(): void {
    const b = this.o.board;
    // The note beside the first sketch: said once in a world, kept on this page while sketches stand.
    const sketched = this.sketches().length > 0;
    if (sketched && !b.sketchNoteSaid) {
      b.sketchNoteSaid = true;
      this.notedHere = true;
    }
    this.sketchNote.hidden = !(this.notedHere && sketched && !this.o.draft);
    this.sketchBtn.disabled = !b.takesActs;
    // The made line says "this map": it is drawn on that Map's board only, and Place it places there.
    // Placed meanwhile by another way (the list), it is not said, and Place it is not offered: one Pin is enough.
    const line = b.madeLine && b.madeLine.mapId === this.o.mapId ? b.madeLine : null;
    const made = line?.place && this.onThisMap(line.place.el.id) ? null : line;
    clear(this.madeBox);
    this.madeBox.hidden = !made;
    if (made) {
      this.madeBox.append(h('span', {}, made.words));
      if (made.place) {
        const press = button(PLACE_IT, () => {
          this.view?.allDates();
          this.view?.boardActed();
          b.placeMade();
        }, { class: 'place-it' });
        press.disabled = !b.takesActs;
        this.madeBox.append(' ', press);
      }
      if (this.view) b.madeSeen();
    }
    this.pressWords(this.undoBtn, 'Undo', b.undoSaid, b.canUndo);
    this.pressWords(this.redoBtn, 'Redo', b.redoSaid, b.canRedo);
    this.sayWhenSaved();
    const s = this.view?.whole;
    const pins = s ? s.counts.pins : null;
    this.emptyLine.hidden = pins === null || pins > 0 || !s?.complete || (!!this.o.draft && (sketched || s.counts.zones > 0));
    // A touch chooses a row, never drags it, and the list is a sheet opened by Elements.
    this.emptyLine.textContent = this.o.draft?.alone ? EMPTY_ALONE_LINE : isPhone() ? EMPTY_BOARD_TOUCH_LINE : EMPTY_BOARD_LINE;
    // The tools went off with a region in hand: that region's own line, which says how it can still be saved.
    const said = this.zones.offLine() ?? b.status;
    this.statusWords.textContent = said ?? '';
    this.statusRetry.hidden = !b.statusRetry;
    const again = this.o.draft?.behind() ?? null;
    if (again && !again.isConnected) this.statusLine.append(' ', again);
    this.statusLine.hidden = !said;
    this.statusLine.classList.toggle('failure', !b.statusGood);
    this.statusLine.classList.toggle('note', b.statusGood);
    const saving = b.zones.savingLine;
    if (this.savingLine.textContent !== (saving ?? '')) this.savingLine.textContent = saving ?? '';
    this.savingLine.hidden = !saving;
    if (b.status && this.view) b.shown();
    const ask = b.ask;
    // It saves as you go once a write answers; while the PIN is asked, nothing does yet.
    this.savesLine.querySelector<HTMLElement>('.saves-line')!.hidden = !!b.ask;
    this.ask.hidden = !ask;
    if (ask) {
      const label = this.ask.querySelector('label')!;
      if (label.textContent !== ask.text) label.textContent = ask.text;
      this.askError.textContent = ask.error ?? '';
      this.askError.hidden = !ask.error;
      this.askSave.disabled = ask.checking;
      if (!this.ask.contains(document.activeElement)) this.askInput.focus({ preventScroll: true });
    }
    if (this.o.held.has(this.type)) this.renderRows();
    this.zones.render();
    this.view?.boardChanged();
  }
}
