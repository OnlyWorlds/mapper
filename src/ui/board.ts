// The board's page parts: the list of the world's elements to place (a side panel at a desk, a sheet
// on a phone) and the lines under the map's bar (it saves as you go, Undo, the PIN asked for a held
// write, what was refused). The writes are the board's own (work/board.ts); a drop and a Place come
// here, and land through it. A row is dragged with a mouse onto the map; on touch a row is chosen and
// Place puts it at the middle of the map. The list reads one type at a time, on demand, through the
// page's queue; an element already on this map says "On this map" and its press selects its Pin.
import { ELEMENT_TYPES } from '@onlyworlds/sdk';
import { clampDrop, EMPTY_BOARD_LINE, EMPTY_BOARD_TOUCH_LINE, NO_NAME, ON_THIS_MAP, PLACE, placeSpot, SAVES_LINE, undoWords } from '../core/board';
import { str } from '../core/rows';
import type { Row } from '../core/types';
import type { Board } from '../work/board';
import { button, clear, h, isPhone, typeName } from './dom';
import type { BoardHooks, MapView } from './mapview';
import { SLOP } from './modes';

/** The types a board places: every element type but Pin and Marker, in the standard's order. */
export const PLACEABLE = (ELEMENT_TYPES as readonly string[]).filter((t) => t !== 'pin' && t !== 'marker');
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
  board: Board;
  mapId: string;
  /** The world's counts by type, where keel served them. */
  counts: Record<string, unknown> | undefined;
  /** The rows of one type, read once per world (through the page's queue) and kept. */
  read: (type: string) => Promise<Row[]>;
  /** The rows already read, by type. */
  held: Map<string, Row[]>;
  /** Words for a failed read of a type. */
  failed: (err: unknown, type: string) => string;
}

export class BoardPanel implements BoardHooks {
  readonly list: HTMLElement;
  readonly bar: HTMLElement;
  private view: MapView | null = null;
  private type: string;
  private chosen: Row | null = null;
  private filter = '';
  private reading: string | null = null;
  private readFail: { type: string; text: string } | null = null;
  private rowsBox: HTMLElement;
  private listLine: HTMLElement;
  private placeBtn: HTMLButtonElement;
  private typeSelect: HTMLSelectElement;
  private filterInput: HTMLInputElement;
  private savesLine: HTMLElement;
  private undoBtn: HTMLButtonElement;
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

  constructor(private readonly o: BoardPanelOptions) {
    // The first type with elements in it, else Character.
    const counted = (t: string) => {
      const n = o.counts?.[t];
      return typeof n === 'number' ? n : null;
    };
    this.type = PLACEABLE.find((t) => (counted(t) ?? 0) > 0) ?? 'character';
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
    this.placeBtn = button(PLACE, () => this.placeChosen(), { class: 'place' });
    this.list = h('section', { class: 'board-list', 'aria-labelledby': 'board-list-h' },
      h('h2', { id: 'board-list-h' }, 'Place an element'),
      h('div', { class: 'board-pick' }, h('label', { for: 'board-type' }, 'Type'), this.typeSelect),
      h('div', { class: 'field' }, this.filterInput),
      this.listLine,
      this.rowsBox,
      h('p', { class: 'place-row' }, this.placeBtn));

    this.undoBtn = button('Undo', () => this.undo(), { class: 'quiet undo' });
    this.savesLine = h('p', { class: 'saves' }, h('span', {}, SAVES_LINE), ' ', this.undoBtn);
    this.emptyLine = h('p', { class: 'board-empty note' }, EMPTY_BOARD_LINE);
    this.statusWords = h('span', {});
    this.statusRetry = button('Try again', () => this.o.board.retry(), { class: 'retry board-retry' });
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
    this.bar = h('div', { class: 'board-bar' }, this.savesLine, this.emptyLine, this.ask, this.statusLine);
    this.rowsBox.addEventListener('keydown', (e) => this.rowKeys(e));
    this.render();
  }

  /** The map view this panel serves, once it is built. */
  attach(view: MapView): void {
    this.view = view;
    view.setBoard(this);
    this.render();
  }

  destroy(): void {
    this.destroyed = true;
    this.endDrag();
  }

  // ---- BoardHooks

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
    if (this.o.board.undoLast()) this.view?.boardActed();
  }

  listShown(open: boolean): void {
    if (open && !this.o.held.has(this.type) && this.reading !== this.type) void this.load();
  }

  // ---- the list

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
    return !!this.view?.scene?.byElement.get(el)?.some((id) => id.startsWith('pin:'));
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
      for (const r of shown.slice(0, ROWS_SHOWN)) this.rowsBox.append(this.row(r));
    }
    this.placeBtn.disabled = !this.chosen;
    if (focusEl) this.rowsBox.querySelector<HTMLElement>(`.board-row[data-el="${CSS.escape(focusEl)}"]`)?.focus({ preventScroll: true });
  }

  private row(r: Row): HTMLElement {
    const name = str(r, 'name') ?? NO_NAME;
    const on = this.onThisMap(r.id);
    const chosen = this.chosen?.id === r.id;
    const b = button('', () => {
      if (this.dragged) return;
      if (on) return this.view?.selectElement(r.id, true);
      this.chosen = chosen ? null : r;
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

  /** Place: the chosen element at the middle of the free map, stepped clear of the Pins there. */
  private placeChosen(): void {
    const r = this.chosen;
    const v = this.view;
    const s = v?.scene;
    if (!r || !v || !s) return;
    const centre = v.freeCentre();
    if (!centre) return;
    const taken = s.items.flatMap((i) => (i.kind === 'pin' ? [{ x: i.x, y: i.y }] : []));
    const [x, y] = placeSpot(centre, taken, s.frame, v.placeStep());
    this.place(r, x, y);
  }

  private place(r: Row, x: number, y: number): void {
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

  /** Everything the board's state says, drawn again (the typed PIN and the focus are kept). */
  render(): void {
    const b = this.o.board;
    const top = b.undoTop;
    this.undoBtn.hidden = !top;
    this.undoBtn.textContent = top ? undoWords(top) : 'Undo';
    this.undoBtn.disabled = !b.canUndo;
    const s = this.view?.scene;
    const pins = s ? s.counts.pins : null;
    this.emptyLine.hidden = pins === null || pins > 0 || !s?.complete;
    // A touch chooses a row, never drags it, and the list is a sheet opened by Elements.
    this.emptyLine.textContent = isPhone() ? EMPTY_BOARD_TOUCH_LINE : EMPTY_BOARD_LINE;
    this.statusWords.textContent = b.status ?? '';
    this.statusRetry.hidden = !b.statusRetry;
    this.statusLine.hidden = !b.status;
    if (b.status && this.view) b.shown();
    const ask = b.ask;
    // It saves as you go once a write answers; while the PIN is asked, nothing does yet.
    this.savesLine.querySelector('span')!.hidden = !!b.ask;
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
    this.view?.boardChanged();
  }
}
