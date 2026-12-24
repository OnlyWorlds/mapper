// From and Until on the card of a region or a line: two whole numbers, each of which may be empty. A field is
// saved when it is left, as the card's others are; the two are one thing, so what one says is held against the
// other. What cannot be saved stays in its field with why, and what the world says never writes over it.
import { inRange, type Span } from '../core/dates';
import { dateFaultWords, FROM, leftDates, MEET_LINE, typedDate, UNTIL, type DateFault, type DateField, type TypedDates } from '../core/time-words';
import { h } from './dom';

export interface DateFieldsOptions {
  save: (dates: Partial<Span>) => void;
  /** A date as the world's calendar says it; null where none speaks. */
  called: (date: number) => string | null;
}

interface Field {
  input: HTMLInputElement;
  called: HTMLElement;
  fault: HTMLElement;
}

export class DateFields {
  readonly el: HTMLElement;
  private readonly fields: Record<DateField, Field>;
  /** What the world says. */
  private world: Span = { start: null, end: null };
  private typed: TypedDates = {};
  private faults: Partial<Record<DateField, DateFault>> = {};
  private static made = 0;

  constructor(private readonly o: DateFieldsOptions) {
    const n = ++DateFields.made;
    const field = (at: DateField, label: string, cls: string): Field & { el: HTMLElement } => {
      const id = `zf-${cls}-${n}`;
      const input = h('input', { type: 'text', inputmode: 'numeric', id, class: `zf-${cls}`, autocomplete: 'off', spellcheck: 'false', 'aria-describedby': `${id}-why${at === 'end' ? ` ${id}-meet` : ''}` });
      const called = h('span', { class: 'zf-said' });
      const fault = h('p', { class: 'zf-fault error', id: `${id}-why`, role: 'alert', hidden: true });
      this.listen(at, input);
      return { input, called, fault, el: h('div', { class: 'zf zf-date' }, h('label', { for: id }, label, ' ', called), input) };
    };
    const start = field('start', FROM, 'from');
    const end = field('end', UNTIL, 'until');
    this.fields = { start, end };
    this.el = h('div', { class: 'zf-dates' }, start.el, end.el, start.fault, end.fault, h('p', { class: 'hint zf-meet', id: `${end.input.id}-meet` }, MEET_LINE));
  }

  private listen(at: DateField, i: HTMLInputElement): void {
    i.addEventListener('input', () => {
      this.typed[at] = i.value;
      delete this.faults[at];
      this.draw();
    });
    i.addEventListener('change', () => this.left(at));
    i.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        this.left(at);
      } else if (e.key === 'Escape' && this.typed[at] !== undefined) {
        // Escape gives back what was there; the card stays.
        e.preventDefault();
        e.stopPropagation();
        this.drop(at);
        this.draw();
      }
    });
  }

  private drop(at: DateField): void {
    delete this.typed[at];
    delete this.faults[at];
  }

  private left(at: DateField): void {
    if (this.typed[at] === undefined) return;
    const got = leftDates(at, this.typed, this.world);
    if ('fault' in got) {
      this.faults[at] = got.fault;
      // Said once, at the field left last.
      const other = at === 'start' ? 'end' : 'start';
      if (got.fault === 'order' && this.faults[other] === 'order') delete this.faults[other];
      return this.draw();
    }
    for (const k of Object.keys(got.save) as DateField[]) this.drop(k);
    this.draw();
    this.o.save(got.save);
  }

  /** What the world says now. A field being typed in, or refused, keeps what it says. */
  set(world: Span): void {
    this.world = { ...world };
    this.draw();
  }

  /** Something typed here is new and not saved. */
  unsaved(): boolean {
    return (['start', 'end'] as const).some((k) => this.typed[k] !== undefined && typedDate(this.typed[k]) !== this.world[k]);
  }

  /** The card is being closed: each field is saved as if it had been left. Why one could not be, or null. */
  leave(): DateFault | null {
    for (const k of ['start', 'end'] as const) this.left(k);
    if (!this.unsaved()) return null;
    const { start, end } = this.faults;
    const why = (['number', 'range'] as const).find((f) => f === start || f === end) ?? 'order';
    this.typed = {};
    this.faults = {};
    this.draw();
    return why;
  }

  rest(on: boolean): void {
    for (const f of Object.values(this.fields)) f.input.disabled = on;
  }

  private draw(): void {
    for (const k of ['start', 'end'] as const) {
      const f = this.fields[k];
      const world = this.world[k];
      const text = this.typed[k] ?? (world === null ? '' : String(world));
      if (f.input.value !== text) f.input.value = text;
      const date = typedDate(text);
      f.called.textContent = typeof date === 'number' && inRange(date) ? this.o.called(date) ?? '' : '';
      const why = this.faults[k];
      const words = why ? dateFaultWords(k, why) : '';
      if (f.fault.textContent !== words) f.fault.textContent = words;
      f.fault.hidden = !why;
      if (why) f.input.setAttribute('aria-invalid', 'true');
      else f.input.removeAttribute('aria-invalid');
    }
  }
}
