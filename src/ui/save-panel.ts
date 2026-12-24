// Save to my world: one panel over the map, with only the steps that are needed, in one order: sign in,
// which world, what the sketch elements are, then the sentence of what will be written, then Save. It is a
// dialog, so the map beneath takes no press and no key while it is open. The save itself is the board's
// (work/draft-board.ts); here are its words while it runs, and, where it stops, why, what of the map is in
// the world, and the press that goes on. Give up stands under it from the first stop on.
import { OwApiError } from '@onlyworlds/sdk';
import type { Draft, DraftWorld } from '../core/draft';
import { canBecome, setWorld, typeSketches } from '../core/draft';
import { tied } from '../core/draft-free';
import { PIN_WRONG_LINE } from '../core/board';
import { PICTURE_OPEN_LINE } from '../core/draft-save';
import {
  CHOOSE_WORLD_LINE, FIRST_PIN_HINT, FIRST_PIN_LABEL, gaveUpWords, GIVE_UP, giveUpWords, NAME_WORLD_LINE, NO_WORLDS_LINE, NOT_YOURS, LET_GO, letGoAsk, letGoHint, mayBeMade, OPEN_AGAIN, OTHER_PIN_LINE, SAVE_TO_WORLD, SIGN_IN_TO_SAVE, standsWords, TAB_KEY_LINE, TAB_LINE, stepWords, TYPES_HEAD, willWriteWords,
} from '../core/draft-words';
import { STORE_WORDS } from '../net/drafts';
import { KeyEnded, MintFailed, type WriteClient } from '../net/write';
import type { DraftBoard } from '../work/draft-board';
import type { NewWorld } from '../work/new-world';
import { KEY_GONE_LINES, SAVED_ELSEWHERE_LINE, type RowName, type Saved, type SaveStep, type Stopped } from '../work/save-draft';
import { PROMOTABLE } from './board';
import { button, clear, h, typeName } from './dom';

/** What the page knows and the panel asks. */
export interface SaveHost {
  board: DraftBoard;
  /** Whether a key can be had for this world now (null: for any world at all): by the sign-in, or a key pasted here. */
  mayWrite(world: string | null): boolean;
  /** Someone is signed in, so a new world can be made. */
  signedIn(): boolean;
  /** The worlds the person here owns or builds. */
  worlds(): Promise<DraftWorld[]>;
  newWorld(name: string, pin: string | null): Promise<NewWorld>;
  /** Names of new worlds that may have been made: no answer came. */
  worldsTried(): string[];
  /** The client that writes to a world, and the check of a PIN typed for it (null: taken). Throws an Error with words for the page. */
  wayIn(world: string): Promise<{ client: WriteClient; checkPin(typed: string): Promise<string | null> }>;
  /** Sign in with OnlyWorlds and come back to this panel; a line saying where it works, where it does not. `loses`: the map would not be there on the way back, so it is a plain link that says so. */
  signIn(loses: boolean): HTMLElement;
  /** The form that takes a world's key; `done` once one is held. `saves`: it is there to save a map that leaving the page would lose, so it asks for a write key and offers to make one in another tab. `refused`: a key was tried, and does not save there. */
  keyForm(world: string | null, done: () => void, saves: boolean, refused: () => void): HTMLElement;
  saved(got: Saved): Promise<void>;
  /** The map is let go of its world and goes on here under ids of its own, on a page of its own. */
  letGo(): Promise<void>;
  /** The map is read again as this browser has it, asked first when something made here would go. */
  openAgain(): void;
  /** The panel is closed and this row is shown on the map. */
  show(row: RowName): void;
}

/** The way to a world was tried, and the person may not save there: no failure that another try would mend. */
export class WayRefused extends Error {}
/** A stop at the key that says nothing of who may save there: the sign-in ended, no answer came, the account has no PIN yet, or the page's own key is to be made again. */
const passes = (s: Stopped): boolean => KEY_GONE_LINES.includes(s.words) || s.error instanceof KeyEnded || (s.error instanceof MintFailed && s.error.why !== 'refused');

const NEW_WORLD = 'new';
type Road = 'save' | 'give up';

export class SavePanel {
  private readonly d: HTMLDialogElement;
  /** The two roads' runs, and what is asked of the server before them. */
  private busy = false;
  private stop: { road: Road; s: Stopped } | null = null;
  /** The map as it was when it stopped. */
  private stopAt: Draft | null = null;
  /** Said of something that is no stop: a world not chosen, a read that failed, a map given up. */
  private said: { text: string; good: boolean } | null = null;
  private list: DraftWorld[] | null = null;
  private listFailed = false;
  /** A way into the world the map is tied to was tried here, and refused. */
  private refused = false;
  /** The question before the map is let go of its world. */
  private letting = false;
  /** The map as it was before a world was chosen for it here. */
  private before: Draft | null = null;
  private pinFor: { label: string; hint: string | null } | null = null;
  /** The PIN a first world was just made with: the account's from then on, so it is not asked for again. */
  private madeWith: string | null = null;

  private readonly signBox = h('div', { class: 'save-step save-sign' });
  private readonly worldBox: HTMLElement;
  private readonly worldPick = h('select', { id: 'save-world' });
  private readonly worldName = h('input', { id: 'save-world-name', type: 'text', autocomplete: 'off', maxlength: '255' });
  private readonly nameBox: HTMLElement;
  /** Another world, made perhaps under a name since changed. */
  private readonly also = h('p', { class: 'hint save-also' });
  /** Said wherever the browser keeps nothing. */
  private readonly tab = h('p', { class: 'note save-tab' }, TAB_LINE);
  private readonly typesBox = h('div', { class: 'save-step save-types' });
  private readonly will = h('p', { class: 'save-will' });
  private readonly open_ = h('p', { class: 'note save-open' }, PICTURE_OPEN_LINE);
  private readonly step = h('p', { class: 'save-step-words', role: 'status' });
  private readonly bar = h('progress', { class: 'save-progress', 'aria-label': 'How far the save is' });
  private readonly line = h('p', { class: 'save-line', role: 'alert' });
  private readonly stands = h('p', { class: 'save-stands' });
  private readonly pinLabel = h('label', { for: 'save-pin' });
  private readonly pin = h('input', { id: 'save-pin', type: 'password', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', 'data-lpignore': 'true', 'data-1p-ignore': 'true' });
  private readonly pinHint = h('p', { class: 'hint' });
  private readonly pinBox: HTMLElement;
  private readonly acts = h('p', { class: 'save-acts' });
  private readonly giveBox = h('div', { class: 'save-give' });

  constructor(private readonly o: SaveHost) {
    this.nameBox = h('div', { class: 'save-field' }, h('label', { for: 'save-world-name' }, 'Its name'), this.worldName, this.also);
    this.worldBox = h('div', { class: 'save-step save-where' }, h('div', { class: 'save-field' }, h('label', { for: 'save-world' }, 'World'), this.worldPick), this.nameBox);
    this.pinBox = h('div', { class: 'save-step save-pin' }, this.pinLabel, this.pin, this.pinHint);
    this.d = h('dialog', { class: 'save-dialog', 'aria-labelledby': 'save-h' },
      h('h2', { id: 'save-h' }, SAVE_TO_WORLD), this.signBox, this.worldBox, this.typesBox, this.will, this.open_, this.tab, this.step, this.bar, this.line, this.stands, this.pinBox, this.acts, this.giveBox);
    this.worldPick.addEventListener('change', () => {
      this.said = null;
      this.pinFor = null;
      this.draw();
      if (this.worldPick.value === NEW_WORLD) this.worldName.focus();
    });
    this.worldName.addEventListener('input', () => this.drawWill());
    for (const i of [this.worldName, this.pin]) {
      i.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing || e.repeat) return;
        e.preventDefault();
        void this.press(this.stop?.s.why === 'pin' ? this.stop.road : 'save');
      });
    }
    // Nothing closes it while the map is on its way; else Escape is Cancel. (Asked for twice, a browser may close it all the same.)
    this.d.addEventListener('cancel', (e) => {
      e.preventDefault();
      if (!this.busy) this.close();
    });
    // A private world's name is read after its map is drawn: the words that name it follow.
    this.off = this.o.board.on(() => {
      if (!this.d.open || this.busy) return;
      // The browser refused the map, or took it, while the panel stood open: which way in comes first turns with it.
      const turned = this.signTab !== this.o.board.onlyInTab;
      if (turned) this.drawSign();
      if (this.letting) {
        const ask = this.acts.querySelector('.save-let-go-q');
        if (ask) ask.textContent = letGoAsk(this.draft, this.o.board.onlyInTab);
        return;
      }
      if (turned) {
        this.draw();
        if (!this.d.contains(document.activeElement)) this.focusFirst();
        return;
      }
      if (this.notYours && this.draft.world) this.notYours.textContent = NOT_YOURS(this.draft.world.name);
      const free = this.giveBox.querySelector('#let-go-words');
      if (free) free.textContent = letGoHint(this.draft);
      this.drawWill();
      if (this.stands.textContent) this.stands.textContent = standsWords(this.draft, this.hasWay());
      const give = this.giveBox.querySelector('#give-up-words');
      if (give) give.textContent = giveUpWords(this.draft, this.o.board.onlyInTab);
    });
    this.d.addEventListener('close', () => this.busy && !this.gone && this.d.isConnected && this.d.showModal());
  }

  /** At the window: while the map is on its way nothing in the panel has the focus, and the key would pass it by. */
  private readonly noEscape = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && this.busy && !document.querySelector('.leave-dialog[open]')) e.preventDefault();
  };

  get open(): boolean {
    return this.d.open;
  }

  show(): void {
    if (this.d.open) return;
    document.body.append(this.d);
    window.addEventListener('keydown', this.noEscape, true);
    this.d.showModal();
    // A stop is said again only while the map is as it was when it stopped: anything done to it since may have mended it.
    if (!this.draft.save || this.stopAt !== this.draft) this.stop = null;
    if (this.o.board.behind) this.stop = this.elsewhere('save');
    this.said = null;
    this.letting = false;
    this.drawSign();
    this.drawTypes();
    this.draw();
    void this.readWorlds();
    this.focusFirst();
  }

  close(): void {
    this.pin.value = '';
    this.letWorldGo();
    window.removeEventListener('keydown', this.noEscape, true);
    this.d.close();
    this.d.remove();
  }

  /** Closed with nothing sent, the choice of a world is only this panel's: the map is as it was. */
  private letWorldGo(): void {
    if (this.before) this.o.board.unchooseWorld(this.before);
    if (!this.draft.world) this.before = null;
  }

  /** The page is left: nothing is asked any more. */
  destroy(): void {
    this.gone = true;
    this.off();
    if (this.d.isConnected) this.close();
  }
  private gone = false;
  private readonly off: () => void;

  // ---- the steps

  private get draft() {
    return this.o.board.draft;
  }

  /** The world is still to be said: until something ties the map to one, it can be any. */
  private asksWorld(): boolean {
    return !tied(this.draft);
  }

  /** Whether a way in was known when the panel was last drawn. */
  private wayDrawn = false;
  /** The account's worlds are read, or the map's own is: whether there is a way in may be known only now. */
  refresh(): void {
    if (!this.d.open || this.busy || this.letting || this.hasWay() === this.wayDrawn) return;
    this.drawSign();
    this.draw();
    void this.readWorlds();
    if (!this.d.contains(document.activeElement)) this.focusFirst();
  }

  private hasWay(): boolean {
    return this.o.mayWrite(this.asksWorld() ? null : this.draft.world!.id);
  }

  private async readWorlds(): Promise<void> {
    if (!this.asksWorld() || !this.hasWay()) return;
    this.listFailed = false;
    this.draw();
    try {
      this.list = await this.o.worlds();
    } catch {
      this.listFailed = true;
    }
    if (!this.d.open) return;
    const was = this.worldPick.value || this.draft.world?.id || '';
    clear(this.worldPick);
    const list = this.list ?? [];
    if (list.length !== 1 || this.o.signedIn()) if (list.length) this.worldPick.append(h('option', { value: '' }, 'Choose one'));
    for (const w of list) this.worldPick.append(h('option', { value: w.id }, w.name || 'A world with no name'));
    if (this.o.signedIn()) this.worldPick.append(h('option', { value: NEW_WORLD }, 'A new world'));
    this.worldPick.value = [...this.worldPick.options].some((x) => x.value === was) ? was : this.worldPick.options[0]?.value ?? '';
    this.draw();
    if (this.d.contains(document.activeElement) && document.activeElement !== this.d) return;
    this.focusFirst();
  }

  private chosen(): DraftWorld | null {
    if (!this.asksWorld()) return this.draft.world;
    const v = this.worldPick.value;
    if (v === NEW_WORLD) return this.worldName.value.trim() ? { id: '', name: this.worldName.value.trim(), private: true } : null;
    return this.list?.find((w) => w.id === v) ?? null;
  }

  /** Whether the map was in this tab alone when the ways in were last drawn. */
  private signTab = false;
  private notYours: HTMLElement | null = null;

  private drawSign(): void {
    clear(this.signBox);
    const world = this.asksWorld() ? null : this.draft.world;
    const tab = (this.signTab = this.o.board.onlyInTab);
    this.notYours = world && this.o.signedIn() ? h('p', {}, NOT_YOURS(world.name)) : null;
    const form = this.o.keyForm(world?.id ?? null, () => {
      this.stop = null;
      this.refused = false;
      this.drawSign();
      this.draw();
      void this.readWorlds();
      this.focusFirst();
    }, tab, () => {
      if (!world || !this.d.open || this.busy || this.letting) return;
      this.refused = true;
      this.draw();
    });
    // Signing in leaves the page. Where the browser keeps nothing that loses the map, so the key, which saves it from here, is the strong press.
    if (tab) this.signBox.append(h('p', {}, TAB_KEY_LINE), this.notYours ?? '', h('div', { class: 'save-key-first' }, form), this.o.signIn(true));
    else this.signBox.append(this.notYours ?? h('p', {}, SIGN_IN_TO_SAVE), this.o.signIn(false), h('details', { class: 'how save-key' }, h('summary', {}, 'Use a world key instead'), form));
  }

  /** What each sketch element is saved as: Location for all of them at once, and each to be changed. A choice is kept as it is made. */
  private drawTypes(): void {
    clear(this.typesBox);
    const { sketches, save, left } = this.draft;
    if (!sketches.length) return;
    const types = ['location', ...PROMOTABLE.filter((t) => t !== 'location' && canBecome(t))];
    const pick = (now: string, label: string, on: (t: string) => void, attrs: Record<string, string> = {}) => {
      const s = h('select', { 'aria-label': label, ...attrs }, ...types.map((t) => h('option', { value: t }, typeName(t))));
      s.value = now;
      s.addEventListener('change', () => {
        on(s.value);
        this.drawWill();
      });
      return s;
    };
    const rows = sketches.map((s) => {
      const p = pick(s.type ?? 'location', `What ${s.name} is`, (t) => {
        this.o.board.typeSketch(s.id, t);
        const kinds = new Set(rows.map((r) => r.p.value));
        all.value = kinds.size === 1 ? [...kinds][0] : '';
      }, { class: 'save-type', 'data-sketch': s.id });
      // One that is in a world already stays what it is.
      p.disabled = !!(save?.sent[s.element] ?? left?.[s.element]);
      return { s, p };
    });
    const all = pick('location', 'What all of them are', (t) => {
      for (const r of rows) {
        if (r.p.disabled) continue;
        r.p.value = t;
        this.o.board.typeSketch(r.s.id, t);
      }
    }, { class: 'save-type-all' });
    all.prepend(h('option', { value: '', disabled: true }, 'Different ones'));
    const kinds = new Set(rows.map((r) => r.p.value));
    all.value = kinds.size === 1 ? [...kinds][0] : '';
    this.typesBox.append(h('h3', {}, TYPES_HEAD));
    if (rows.filter((r) => !r.p.disabled).length > 1) this.typesBox.append(h('p', { class: 'save-type-row' }, h('span', {}, 'All of them'), all));
    this.typesBox.append(h('ul', { class: 'save-type-rows' }, ...rows.map((r) => h('li', { class: 'save-type-row' }, h('span', { class: 'row-name' }, r.s.name), r.p))));
  }

  private drawWill(): void {
    const w = this.chosen();
    const shown = !!w && this.hasWay();
    this.will.hidden = this.open_.hidden = !shown;
    if (!shown) return;
    // As it will be sent: what has no kind chosen goes as a Location.
    const d = this.draft;
    this.will.textContent = willWriteWords(typeSketches(this.asksWorld() ? { ...setWorld(d, w), world: w } : d, 'location'));
  }

  /** Everything as it stands: only the steps that are needed, and the presses that go with them. */
  private draw(): void {
    const { stop } = this;
    const why = stop?.s.why ?? null;
    this.wayDrawn = this.hasWay();
    const way = this.wayDrawn && !(why === 'key' && !this.o.signedIn());
    this.signBox.hidden = way;
    this.worldBox.hidden = !way || !this.asksWorld() || !this.worldPick.options.length;
    this.nameBox.hidden = this.worldPick.value !== NEW_WORLD;
    this.typesBox.hidden = !way || !this.typesBox.childNodes.length;
    const also = mayBeMade(this.o.worldsTried().filter((n) => n !== this.worldName.value.trim()));
    this.also.textContent = also ?? '';
    this.also.hidden = !also;
    // With no way in yet, the first sentence of the panel says it.
    this.tab.hidden = !this.o.board.onlyInTab || !way;
    this.drawWill();
    if (!way) this.will.hidden = this.open_.hidden = true;
    this.step.hidden = this.bar.hidden = !this.busy;
    const reading = way && this.asksWorld() && !this.list && !this.listFailed;
    const words = this.busy ? null
      : this.behind() ? this.o.board.status ?? stop!.s.words
      : stop ? [stop.s.words, stop.s.notKept].filter((x, i, l) => x && l.indexOf(x) === i).join(' ')
        : this.said?.text ?? (this.listFailed ? 'Could not read your worlds. Check your connection and try again.' : reading ? 'Reading your worlds.' : null);
    this.line.textContent = words ?? '';
    this.line.hidden = !words;
    this.line.classList.toggle('failure', !!stop || this.listFailed || (!!this.said && !this.said.good));
    this.line.setAttribute('role', stop || this.said ? 'alert' : 'status');
    // Behind another tab, this one does not know: that tab may have saved it whole.
    const half = (!!stop || !!this.draft.save) && !this.behind();
    this.stands.textContent = half && !this.busy ? standsWords(this.draft, way) : '';
    this.stands.hidden = !this.stands.textContent;
    const ask = this.busy ? null : why === 'pin' ? { label: 'PIN', hint: null } : this.pinFor;
    this.pinBox.hidden = !ask || !way;
    this.pinLabel.textContent = ask?.label ?? '';
    this.pinHint.textContent = ask?.hint ?? '';
    this.pinHint.hidden = !ask?.hint;
    for (const f of this.d.querySelectorAll<HTMLSelectElement | HTMLInputElement>('.save-where select, .save-where input, .save-types select')) {
      if (this.busy) f.dataset.rests ??= String(f.disabled);
      if (this.busy) f.disabled = true;
      else if (f.dataset.rests) {
        f.disabled = f.dataset.rests === 'true';
        delete f.dataset.rests;
      }
    }
    // The question stands alone.
    if (this.letting && !this.busy) for (const e of [this.signBox, this.worldBox, this.typesBox, this.will, this.open_, this.tab, this.line, this.stands, this.pinBox]) e.hidden = true;
    this.drawActs(way, reading);
  }

  private drawActs(way: boolean, reading: boolean): void {
    const { stop, busy } = this;
    clear(this.acts);
    clear(this.giveBox);
    if (busy) return;
    if (this.letting) return this.drawLetGo();
    const add = (b: HTMLElement) => this.acts.append(b, ' ');
    const why = stop?.s.why;
    const again = this.behind();
    if (again) add(button(OPEN_AGAIN, () => this.o.openAgain(), { class: 'save-open-again' }));
    else if (why === 'done') add(button('Open it in the world', () => this.o.openAgain(), { class: 'save-open-again' }));
    else if (this.listFailed) add(button('Try again', () => void this.readWorlds(), { class: 'retry' }));
    else if (way && why === 'unkept') add(button('Go on', () => void this.press(stop!.road, true), { class: `save-go-on${stop!.road === 'save' ? ' strong' : ''}` }));
    else if (way && why === 'pin') add(button(stop!.road === 'save' ? 'Save with this PIN' : 'Give up with this PIN', () => void this.press(stop!.road), { class: `save-with-pin${stop!.road === 'save' ? ' strong' : ''}` }));
    // While the worlds are still being read there is nothing yet to press Save on.
    else if (way && !reading) {
      const fix = why === 'row' || why === 'changed' ? this.fix(stop!.s) : null;
      if (fix) add(fix);
      add(button('Save', () => void this.press('save'), { class: 'save-go strong' }));
    }
    add(button(stop ? 'Close' : 'Cancel', () => this.close(), { class: 'quiet save-cancel' }));
    if (again || why === 'done') return;
    if (tied(this.draft) && this.shutOut()) {
      this.giveBox.append(h('p', { class: 'hint', id: 'let-go-words' }, letGoHint(this.draft)), button(LET_GO, () => {
        this.letting = true;
        this.draw();
        this.acts.querySelector<HTMLElement>('.save-let-go-no')?.focus();
      }, { class: 'save-let-go', 'aria-describedby': 'let-go-words' }));
    }
    if (!way || !(stop || this.draft.save)) return;
    this.giveBox.append(h('p', { class: 'hint', id: 'give-up-words' }, giveUpWords(this.draft, this.o.board.onlyInTab)), button(GIVE_UP, () => void this.press('give up'), { class: 'danger save-give-up', 'aria-describedby': 'give-up-words' }));
  }

  /** One question, which has the panel's presses to itself: what may stay in the world, and what the map becomes. */
  private drawLetGo(): void {
    const no = () => {
      this.letting = false;
      this.draw();
      this.giveBox.querySelector<HTMLElement>('.save-let-go')?.focus();
    };
    this.acts.append(
      h('span', { class: 'save-let-go-q', id: 'let-go-q' }, letGoAsk(this.draft, this.o.board.onlyInTab)),
      button('Let go', () => {
        if (this.busy) return;
        this.busy = true;
        void this.o.letGo().finally(() => (this.busy = false));
      }, { class: 'danger save-let-go-yes', 'aria-describedby': 'let-go-q' }), ' ', button('Cancel', no, { class: 'quiet save-let-go-no' }));
  }

  /** What a press is answered with once another tab has changed the map: never nothing. */
  private elsewhere(road: Road): { road: Road; s: Stopped } {
    return { road, s: { ok: false, draft: this.draft, why: 'elsewhere', words: STORE_WORDS.elsewhere, notKept: null } };
  }

  /**
   * A way in was tried and refused (a key, or an account that may not save there), or the world is gone: the map may be
   * let go of it. Not for somebody only signed out, whose world is well, nor after a connection that failed.
   */
  private shutOut(): boolean {
    const s = this.stop?.s;
    return this.refused || this.worldGone() || (this.o.signedIn() && !this.hasWay()) || (s?.why === 'key' && !passes(s));
  }

  /** The server knows no such world any more. */
  private worldGone(): boolean {
    const s = this.stop?.s;
    return s?.why === 'refused' && s.error instanceof OwApiError && s.error.status === 404;
  }

  /** Stopped because another tab holds a later state of the map. */
  private behind(): boolean {
    const s = this.stop?.s;
    return s?.why === 'elsewhere' && (s.words === STORE_WORDS.elsewhere || s.words === SAVED_ELSEWHERE_LINE);
  }

  /** The press that mends what a row was refused for, or shows what somebody changed. */
  private fix(s: Stopped): HTMLElement | null {
    const { board } = this.o;
    const first = s.row ?? s.rows?.[0];
    // A new element is shown by the sketch element it is here; the map itself is on the screen already.
    const mine = this.draft.sketches.find((k) => k.element === first?.id);
    const row = mine ? { ...first!, id: mine.id, type: 'pin' } : first;
    if (!row || row.type === 'map') return s.row?.field === 'location' || s.row?.field === 'parent_map' ? this.unhang(s.row.field) : null;
    if (s.row?.field === 'element_id' && row.type === 'pin') return this.mend('Take it off the map', () => (this.draft.pins.some((p) => p.id === row.id) ? board.takeOut(row.id) : board.deleteSketch('', row.id)));
    return button('Show it on the map', () => {
      this.close();
      this.o.show(row);
    }, { class: 'save-show' });
  }

  /** The Location, or the map, that is gone: this one is let go of it. */
  private unhang(field: 'location' | 'parent_map'): HTMLElement {
    return this.mend(field === 'location' ? 'Take it off the map' : 'Take it off this map', () => this.o.board.letGo(field));
  }

  private mend(text: string, fn: () => void): HTMLElement {
    return button(text, () => {
      fn();
      this.stop = null;
      this.said = null;
      this.drawTypes();
      this.draw();
      this.acts.querySelector<HTMLElement>('.save-go')?.focus();
    }, { class: 'save-fix' });
  }

  private focusFirst(): void {
    const sel = '.save-sign:not([hidden]) .save-key-first input, .save-sign:not([hidden]) button, .save-where:not([hidden]) select, .save-pin:not([hidden]) input, .save-acts button';
    this.d.querySelector<HTMLElement>(sel)?.focus();
  }

  // ---- the presses

  private say(text: string): void {
    this.said = { text, good: false };
  }

  private readonly onStep = (s: SaveStep) => {
    this.step.textContent = stepWords(s);
    this.bar.max = Math.max(1, s.of);
    // Nothing says how much of a picture has gone: the bar only moves.
    if (s.at === 'picture' && !s.done) this.bar.removeAttribute('value');
    else this.bar.value = s.done;
  };

  /** One press is one run, whatever is pressed meanwhile. */
  private async press(road: Road, unkept = false): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const before = this.stop;
    const typed = this.pin.value.trim();
    this.pin.value = '';
    this.step.textContent = road === 'save' ? 'Getting ready to save.' : 'Getting ready to take the map out.';
    this.bar.removeAttribute('value');
    this.stop = null;
    this.said = null;
    this.draw();
    let end: Saved | null = null;
    try {
      end = await this.go(road, unkept, typed, before);
    } catch (e) {
      // The way to the world failed before anything was sent, and says so itself.
      if (!(e instanceof Error)) throw e;
      this.stop = null;
      this.say(e.message);
    } finally {
      if (end) {
        this.step.textContent = 'Saved. Opening the map in its world.';
        await this.o.saved(end).catch((e) => console.error(e));
      }
      this.busy = false;
      this.stopAt = this.draft;
      if (end && this.d.isConnected) this.close();
      else if (this.d.isConnected) {
        this.drawSign();
        this.drawTypes();
        this.draw();
        this.focusFirst();
      }
    }
  }

  private async go(road: Road, unkept: boolean, typed: string, before: SavePanel['stop']): Promise<Saved | null> {
    const { board } = this.o;
    // The sign-in ended while the panel stood open.
    if (!this.hasWay()) throw new Error(`Your sign-in ended. Sign in again, then press ${road === 'save' ? 'Save' : GIVE_UP}.`);
    if (road === 'save' && !(await this.settleWorld(typed))) return null;
    if (road === 'save') board.typeRest('location');
    // What was just chosen is written down by now, or another tab's mark was met.
    await board.settled();
    if (board.behind) return (this.stop = this.elsewhere(road)), null;
    const { world } = this.draft;
    const way = await this.o.wayIn(world!.id).catch((e) => {
      if (e instanceof WayRefused) this.refused = true;
      throw e;
    });
    this.refused = false;
    const first = this.madeWith;
    this.madeWith = null;
    if (first && (await way.checkPin(first)) === PIN_WRONG_LINE) {
      this.stop = { road, s: { ok: false, draft: this.draft, why: 'pin', words: OTHER_PIN_LINE, notKept: null } };
      return null;
    }
    if (before?.s.why === 'pin' && before.road === road) {
      const wrong = await way.checkPin(typed);
      if (wrong) {
        this.stop = { road, s: { ...before.s, words: wrong } };
        return null;
      }
    }
    // The page was left while the way to the world was looked for: nothing is sent behind its back, nor written
    // here, where the same map may be open again and further on.
    if (this.gone) return null;
    const run = { client: way.client, onStep: this.onStep, unkept };
    if (road === 'save') {
      const got = await board.save(run);
      if (got?.ok) return got;
      this.stop = got ? { road, s: got } : this.elsewhere(road);
      return null;
    }
    const got = await board.giveUp(run);
    if (!got) this.stop = this.elsewhere(road);
    else if (!got.ok) this.stop = { road, s: got };
    else this.said = { text: gaveUpWords(got.draft, got.words, board.onlyInTab), good: true };
    return null;
  }

  /** The world chosen, made first when it is a new one, and written on the draft before anything is sent there. */
  private async settleWorld(typed: string): Promise<boolean> {
    if (!this.asksWorld()) return true;
    const v = this.worldPick.value;
    let world = this.list?.find((w) => w.id === v) ?? null;
    if (v === NEW_WORLD) {
      const name = this.worldName.value.trim();
      if (!name) return this.say(NAME_WORLD_LINE), false;
      const got = await this.o.newWorld(name, this.pinFor ? typed : null);
      // The page was left meanwhile: the world is in the person's list, and this copy of the map is done.
      if (this.gone) return false;
      if ('words' in got) {
        // Sent and not answered: it goes out again as it was, its PIN with it, so none is asked for a second time.
        if (this.o.worldsTried().includes(name)) this.pinFor = null;
        return this.say(got.words), false;
      }
      if (!('world' in got)) {
        this.pinFor = { label: FIRST_PIN_LABEL, hint: FIRST_PIN_HINT };
        if (got.pin) this.say(got.pin);
        return false;
      }
      this.madeWith = got.pin;
      this.pinFor = null;
      world = { id: got.world.id, name: got.world.name, private: !got.world.public_read };
      // It is one of the person's worlds now: another press finds it there, and makes no second.
      this.list = [...(this.list ?? []), world];
      this.worldPick.append(h('option', { value: world.id }, world.name!));
      this.worldPick.value = world.id;
    }
    if (!world) return this.say(this.list?.length ? CHOOSE_WORLD_LINE : NO_WORLDS_LINE), false;
    if (!this.draft.world) this.before = this.draft;
    this.o.board.chooseWorld(world);
    return true;
  }
}
