// The board of a map that is only on this computer. The tools over the map ask it what they ask a world's
// board (work/panel-board.ts); here each act is one of core/draft.ts, drawn at once and written to the
// computer at once. No act sends anything.
//
// Undo and Redo hold whole drafts, and an earlier one comes back only through `undoTo`: what a save has
// sent since is no act of the person's, and is never undone.
//
// A save and a give up are run here too, so that one lock holds both: while either runs the draft is the
// runner's, no act is taken and no second run starts; and the map goes on from the draft in its answer.
import type { Sketch } from '../core/board';
import { undoWords, UNDO_MAX } from '../core/board';
import {
  addPin, addSketch, addZone, changeZone, keptForm, movePin, moveSketch, removePin, removeSketch, removeZone, renameMap, renameSketch, setLocation, setOutline, setParent, setSketchType, setWorld, typeSketches, undoTo, withNames,
  type Draft, type DraftWorld, type DraftZone, type PlacedElement,
} from '../core/draft';
import { dateOf } from '../core/dates';
import { markerRow, pinRow, zoneRow } from '../core/draft-scene';
import { applied, difference, isEmpty } from '../core/outline-diff';
import { whole } from '../core/rows';
import type { Row } from '../core/types';
import { NO_ZONE_NAME, zoneUndoWords, type ZoneWhat } from '../core/zone-words';
import { LAST_CHANGE_LINE } from '../core/draft-words';
import { STORE_WORDS, type DraftStore } from '../net/drafts';
import type { OpenDrawing } from './board';
import type { PanelBoard, ZoneSide } from './panel-board';
import { giveUpSave, saveDraft, SAVED_ELSEWHERE_LINE, type GaveUp, type Saved, type SaveOptions, type Stopped } from './save-draft';

/** An act on the undo or the redo list: the draft on its other side, and what the press says. */
interface Turn {
  draft: Draft;
  said: (act: 'Undo' | 'Redo') => string;
}

export type RunOptions = Pick<SaveOptions, 'client' | 'onStep' | 'unkept' | 'batchRows' | 'sleep'>;

const doing = (words: string) => (act: 'Undo' | 'Redo') => `${act} ${words}`;

export class DraftBoard implements PanelBoard {
  #now: Draft;
  drawing: OpenDrawing | null = null;
  /** Every act here is taken or not at once, so none is ever refused later. */
  readonly keptDrawings: readonly OpenDrawing[] = [];
  lastType: string | null = null;
  /** A save or a give up on its way. */
  running: 'save' | 'give up' | null = null;
  /** The map is saved whole: it is its world's now, and this board is done. */
  over = false;
  /** Another tab wrote this map since it was read here: nothing made here can be kept any more. */
  behind = false;
  /** Why the map as it stands is not kept on this computer, in words; null when it is. */
  notKept: string | null = null;
  private past: Turn[] = [];
  private future: Turn[] = [];
  private readonly listeners = new Set<() => void>();
  /** Names of placed elements read here and never kept (a private world's). */
  private names = new Map<string, string>();
  /** What was done here and is not written down yet, in words, the oldest first. */
  private unwritten: string[] = [];
  private writes: Promise<void> = Promise.resolve();
  private waiting = 0;
  readonly zones: ZoneSide;

  /** `kept`: the store has this map. One it could not take when it was made is offered to it again. */
  constructor(
    draft: Draft,
    readonly picture: Blob,
    private readonly store: Pick<DraftStore, 'create' | 'put' | 'delete'>,
    private kept: boolean,
    notKept: string | null = null,
  ) {
    this.#now = draft;
    this.notKept = notKept;
    this.zones = this.zoneSide();
  }

  get draft(): Draft {
    return this.#now;
  }

  // ---- the board's state, as the panel asks it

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

  get takesActs(): boolean {
    return !this.running && !this.over && !this.behind;
  }

  /** The last act is not written down yet. */
  get writing(): boolean {
    return this.waiting > 0;
  }

  /** Every act so far is written down, or was refused. */
  async settled(): Promise<void> {
    while (this.waiting) await this.writes;
  }

  get status(): string | null {
    return this.behind && this.lost.length ? `${this.notKept} ${LAST_CHANGE_LINE}` : this.notKept ?? this.told;
  }
  /** Said over the map until the next act. */
  private told: string | null = null;
  tell(words: string): void {
    this.told = words;
    this.changed();
  }
  /** Behind another tab: what was done here that it does not have. Empty while this tab can still write. */
  get lost(): readonly string[] {
    return this.behind ? this.unwritten : [];
  }
  /** The browser does not have the map as it stands: it is in this tab alone. */
  get onlyInTab(): boolean {
    return this.notKept !== null && !this.behind;
  }
  get statusRetry(): boolean {
    return !!this.notKept && !this.behind;
  }
  /** Try again: the map as it is now is offered to the computer once more. */
  retry(): void {
    // While a save runs the note it keeps is the runner's: nothing here writes over it.
    if (!this.takesActs) return;
    this.keep();
    this.changed();
  }

  // ---- an act

  private act(next: Draft, said: Turn['said']): boolean {
    if (!this.takesActs || next === this.#now) return false;
    this.past.push({ draft: this.#now, said });
    if (this.past.length > UNDO_MAX) this.past.shift();
    this.future = [];
    this.unwritten.push(said('Redo').replace(/^Redo /, ''));
    this.set(next);
    return true;
  }

  private set(next: Draft): void {
    this.told = null;
    this.#now = withNames(next, this.names);
    this.keep();
    this.changed();
  }

  /** The map as it stands, written to the computer. Of several acts in a row the last write holds them all. */
  private keep(): void {
    this.waiting++;
    this.writes = this.writes.then(async () => {
      if (this.waiting > 1) return void this.waiting--;
      const n = this.unwritten.length;
      const got = this.kept ? await this.store.put(this.#now) : await this.store.create(this.#now, this.picture);
      this.waiting--;
      if (got.ok) {
        this.kept = true;
        this.unwritten.splice(0, n);
      }
      else if (got.why === 'elsewhere') this.behind = true;
      const words = got.ok ? null : got.words;
      if (words === this.notKept && !this.behind) return;
      this.notKept = words;
      this.changed();
    });
  }

  // ---- undo and redo

  get undoSaid(): string | null {
    return this.past[this.past.length - 1]?.said('Undo') ?? null;
  }
  get redoSaid(): string | null {
    return this.future[this.future.length - 1]?.said('Redo') ?? null;
  }
  get canUndo(): boolean {
    return this.takesActs && this.past.length > 0;
  }
  get canRedo(): boolean {
    return this.takesActs && this.future.length > 0;
  }
  undoLast(): boolean {
    return this.turn(this.past, this.future);
  }
  redoLast(): boolean {
    return this.turn(this.future, this.past);
  }

  private turn(from: Turn[], to: Turn[]): boolean {
    if (!this.takesActs) return false;
    const t = from.pop();
    if (!t) return false;
    const next = undoTo(this.#now, t.draft);
    if (next !== this.#now) {
      to.push({ draft: this.#now, said: t.said });
      this.unwritten.push(from === this.past ? `taking back ${t.said('Redo').replace(/^Redo /, '')}` : t.said('Redo').replace(/^Redo /, ''));
      this.set(next);
      return true;
    }
    this.changed();
    return false;
  }

  // ---- elements on the map

  private nameOfPin(id: string): string {
    return this.#now.pins.find((p) => p.id === id)?.element.name || 'an element';
  }

  place(_map: string, el: { id: string; type: string; name: string }, x: number, y: number): string {
    const made = addPin(this.#now, el satisfies PlacedElement, x, y);
    return this.act(made.draft, doing(`placing ${el.name || 'an element'}`)) ? made.id! : '';
  }

  move(id: string, x: number, y: number): boolean {
    const p = this.#now.pins.find((k) => k.id === id);
    return !!p && this.act(movePin(this.#now, id, x, y), this.movedWords(this.nameOfPin(id), p));
  }

  private movedWords(name: string, from: { x: number; y: number }): Turn['said'] {
    const { x, y } = from;
    return (act) => (act === 'Undo' ? undoWords({ act: 'move', name, from: { x, y } }) : `Redo moving ${name}`);
  }

  takeOut(id: string): boolean {
    return this.act(removePin(this.#now, id), doing(`taking ${this.nameOfPin(id)} off`));
  }

  canAct(): boolean {
    return this.takesActs;
  }
  canPutBack(): boolean {
    return true;
  }
  seen(): number | null {
    return null;
  }

  // ---- sketch elements

  sketchesOn(): Sketch[] {
    return this.#now.sketches.map(({ id, name, x, y }) => ({ id, name, x, y }));
  }

  private sketch(id: string) {
    return this.#now.sketches.find((s) => s.id === id);
  }

  addSketch(_map: string, name: string, x: number, y: number): Sketch | null {
    const made = addSketch(this.#now, name, x, y);
    if (!this.act(made.draft, doing(`placing ${name.trim()}`))) return null;
    const { id, name: n, x: sx, y: sy } = this.sketch(made.id!)!;
    return { id, name: n, x: sx, y: sy };
  }

  moveSketch(_map: string, id: string, x: number, y: number): void {
    const s = this.sketch(id);
    if (s) this.act(moveSketch(this.#now, id, x, y), this.movedWords(s.name, s));
  }

  deleteSketch(_map: string, id: string): void {
    this.act(removeSketch(this.#now, id), doing(`deleting ${this.sketch(id)?.name}`));
  }

  renameSketch(id: string, name: string): boolean {
    return this.act(renameSketch(this.#now, id, name), doing(`renaming ${name.trim()}`));
  }

  /** What a sketch element is saved as; one already sent as something stays that. */
  typeSketch(id: string, type: string): boolean {
    return this.act(setSketchType(this.#now, id, type), doing(`choosing what ${this.sketch(id)?.name} is`));
  }

  /** Every sketch element with nothing chosen yet takes what Save offered for it: no act of its own to undo, as the world chosen is none. */
  typeRest(type: string): void {
    if (!this.takesActs) return;
    const next = typeSketches(this.#now, type);
    if (next !== this.#now) this.set(next);
  }

  // ---- the map itself

  rename(name: string): boolean {
    return !!name.trim() && this.act(renameMap(this.#now, name), doing('renaming the map'));
  }

  /** The world it is saved in: chosen once, and no act to undo. */
  chooseWorld(world: DraftWorld): boolean {
    if (!this.takesActs) return false;
    const next = setWorld(this.#now, world);
    if (next === this.#now) return false;
    this.set(next);
    return true;
  }

  /**
   * A world chosen for a save that sent nothing is let go again, and with it what the save took for the new
   * elements: the map is as it was before the press, and can go to another world. A kind the person chose stays,
   * whenever they chose it, and one an earlier save left in a world stays what it is there.
   */
  unchooseWorld(was: Draft): void {
    const now = this.#now;
    if (!this.takesActs || now.save || !now.world || was.world || now.pins.length || now.location || now.parent) return;
    const types = new Map(was.sketches.map((s) => [s.id, s.type]));
    this.set({ ...now, world: null, sketches: now.sketches.map((s) => (types.get(s.id) === null && s.type === 'location' && !now.left?.[s.element] ? { ...s, type: null } : s)) });
  }

  /** Its world read again: a private one's name, or whether it is private now. No change to the map. */
  learnWorld(world: DraftWorld): void {
    const was = this.#now;
    if (was.world?.id !== world.id || !this.takesActs) return;
    const next = { ...setWorld(was, world), changed: was.changed };
    this.#now = next;
    if (JSON.stringify(keptForm(next)) !== JSON.stringify(keptForm(was))) this.keep();
    this.changed();
  }

  /** The Location it is a map of, or the map it lies in, let go: what a save asks for when either is gone. */
  letGo(what: 'location' | 'parent_map'): boolean {
    return what === 'location'
      ? this.act(setLocation(this.#now, null), doing('taking the map off its Location'))
      : this.act(setParent(this.#now, null), doing('taking the map out of the one it lay in'));
  }

  /** Names read again after a reload, for showing only: never written down for a private world. */
  named(names: ReadonlyMap<string, string>): void {
    for (const [id, n] of names) this.names.set(id, n);
    const next = withNames(this.#now, this.names);
    if (next === this.#now) return;
    this.#now = next;
    this.changed();
  }

  // ---- regions and lines

  private zoneSide(): ZoneSide {
    const zone = (id: string) => this.#now.zones.find((z) => z.id === id);
    const nameOf = (z: Pick<DraftZone, 'name' | 'shape'>) => z.name || NO_ZONE_NAME[z.shape];
    const said = (what: ZoneWhat, name: string): Turn['said'] => (act) => zoneUndoWords(what, name, act);
    return {
      saving: [],
      savingLine: null,
      held: () => false,
      waiting: () => false,
      rowNow: (id) => {
        const z = zone(id);
        return z ? zoneRow(z) : null;
      },
      draw: (o, fields, onEnd) => {
        const look = lookOf(fields);
        const made = addZone(this.#now, o.shape, o.points.map((p) => [p.x, p.y] as const), look);
        if (!this.act(made.draft, said('drawing', look.name || NO_ZONE_NAME[o.shape]))) return false;
        // Told as an answer is, after the call: the form is then as it is on a world's map.
        queueMicrotask(() => onEnd?.('landed', false, made.id!));
        return true;
      },
      // Taken or not at once: one not taken stays in the hand, so nothing is ever handed back later.
      outline: (before, after) => {
        const z = zone(before.zone);
        const d = difference(before, after);
        if (!z || isEmpty(d)) return false;
        const rows = applied(this.#now.markers.filter((k) => k.zone === z.id).map((k) => markerRow(this.#now, k)), d);
        const points = rows.map((r) => ({ id: r.id, x: Number(r.x), y: Number(r.y), order: whole(r.order) ?? 0 }));
        return this.act(setOutline(this.#now, z.id, points), said('outline', nameOf(z)));
      },
      fields: (id, _map, fields, what) => {
        const z = zone(id);
        return !!z && this.act(changeZone(this.#now, id, lookOf(fields)), said(what, nameOf(z)));
      },
      remove: (id) => {
        const z = zone(id);
        return !!z && this.act(removeZone(this.#now, id), said('deleting', nameOf(z)));
      },
    };
  }

  /** One region or line with its points, as the question before its delete counts them. */
  async readZone(id: string): Promise<{ zone: Row; markers: Row[]; links: string[] }> {
    const z = this.#now.zones.find((k) => k.id === id);
    if (!z) throw new Error('no such region');
    return { zone: zoneRow(z), markers: this.onMap('marker').filter((m) => m.zone === id), links: [] };
  }

  /** The draft's rows, asked for as a world's store is. */
  get(id: string): Row | undefined {
    const z = this.#now.zones.find((k) => k.id === id);
    if (z) return zoneRow(z);
    const p = this.#now.pins.find((k) => k.id === id);
    return p && pinRow(this.#now, p);
  }

  onMap(type: 'pin' | 'marker'): Row[] {
    return type === 'pin' ? this.#now.pins.map((p) => pinRow(this.#now, p)) : this.#now.markers.map((k) => markerRow(this.#now, k));
  }

  // ---- the save, and giving it up

  save(o: RunOptions): Promise<Saved | Stopped | null> {
    return this.run('save', () => saveDraft(this.#now, this.picture, { ...o, store: this.store }));
  }

  giveUp(o: RunOptions): Promise<GaveUp | null> {
    return this.run('give up', () => giveUpSave(this.#now, { ...o, store: this.store }));
  }

  private run_: Promise<unknown> = Promise.resolve();
  /** The run under way has ended, whatever came of it. */
  async ended(): Promise<void> {
    await this.run_.catch(() => undefined);
  }

  /** One run at a time: a press while one is on its way answers null and starts nothing. */
  private run<T extends Saved | GaveUp>(what: 'save' | 'give up', go: () => Promise<T>): Promise<T | null> {
    if (!this.takesActs) return Promise.resolve(null);
    this.running = what;
    this.changed();
    const p = this.runs(go);
    this.run_ = p;
    return p;
  }

  private async runs<T extends Saved | GaveUp>(go: () => Promise<T>): Promise<T> {
    try {
      await this.settled();
      const got = await go();
      if (!('draft' in got)) {
        this.over = true;
        // Never taken when it was made: there is no copy here that could not be deleted.
        if (!this.kept) return { ...got, notKept: null };
      } else {
        // The answer's draft, never the one that was sent: it knows what has reached the world.
        this.#now = withNames(got.draft, this.names);
        this.notKept = got.notKept;
        // Stopped on another tab's mark: this one is behind it from here on.
        if (!got.ok && got.why === 'elsewhere' && (got.words === STORE_WORDS.elsewhere || got.words === SAVED_ELSEWHERE_LINE)) {
          this.behind = true;
          this.notKept = got.words;
        }
      }
      return got;
    } finally {
      this.running = null;
      this.changed();
    }
  }

  // ---- what a draft has none of

  readonly off = null;
  readonly busy = new Set<string>();
  readonly saves = 0;
  readonly unconfirmed = false;
  readonly statusGood = false;
  sketchNoteSaid = true;
  readonly linkDrafts = new Map<string, { holder: string; other: string }>();
  readonly promoted = null;
  readonly madeLine = null;
  readonly ask = null;
  promote = (): boolean => false;
  link = (): boolean => false;
  makeRelation = (): boolean => false;
  placeMade = (): string => '';
  madeSeen = (): void => undefined;
  shown = (): void => undefined;
  submitPin = async (): Promise<void> => undefined;
  cancelPin = (): void => undefined;
}

/** A region's look as its row has it, as the draft holds it. */
function lookOf(fields: Record<string, unknown>): Partial<Omit<DraftZone, 'id' | 'shape'>> {
  const text = (v: unknown) => (typeof v === 'string' && v ? v : null);
  return {
    ...('name' in fields ? { name: String(fields.name ?? '') } : {}),
    ...('supertype' in fields ? { supertype: text(fields.supertype) } : {}),
    ...('atlas_color' in fields ? { color: text(fields.atlas_color) } : {}),
    ...('start_date' in fields ? { start: dateOf(fields.start_date) } : {}),
    ...('end_date' in fields ? { end: dateOf(fields.end_date) } : {}),
    ...('atlas_opacity' in fields ? { opacity: typeof fields.atlas_opacity === 'number' ? fields.atlas_opacity : null } : {}),
  };
}
