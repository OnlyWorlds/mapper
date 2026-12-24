// The line of time under a map: a dot where something begins or ends, the date chosen under its handle, and
// play. It knows dates and presses, and nothing of the map: the view hands it the dates of what is on the map,
// and is told each date chosen. Nothing here is written anywhere: a date is a way of looking.
//
// One state: `date`, null for all dates. Then the line has no handle, and the words stand where the date would.
import { marksOf, spanDateRange, type Span } from '../core/dates';
import { dateAt, markNear, playFrom, stepFrom, stopMs, timeLine, xOf, type TimeLine } from '../core/time-line';
import { ALL_DATES, PAUSE, PLAY, type Say } from '../core/time-words';
import { DOUBLE_MS } from '../core/ways';
import { button, clear, h } from './dom';

/** Room at each end of the line, so that a handle at its first date lies whole on it. */
const PAD = 12;
/** A handle let go this near a dot goes to it, by a mouse and by a finger. */
const SETTLE_PX = 8;
const SETTLE_TOUCH_PX = 14;
/** A press this near the handle takes hold of it where it is; any other brings it there. */
const GRIP_PX = 14;

export interface TimeBarOptions {
  /** Another date, or all dates; `playing`: what begins there is shown as begun. */
  moved: (date: number | null, playing: boolean) => void;
  say: Say;
}

export class TimeBar {
  readonly el: HTMLElement;
  date: number | null = null;
  playing = false;
  private spans: readonly Span[] = [];
  marks: readonly number[] = [];
  private range = { min: 0, max: 0 };
  line: TimeLine | null = null;
  private readonly track: HTMLElement;
  private readonly rule: HTMLElement;
  private readonly handle: HTMLElement;
  private readonly first: HTMLElement;
  private readonly last: HTMLElement;
  private readonly now: HTMLElement;
  private readonly allBtn: HTMLButtonElement;
  private readonly playBtn: HTMLButtonElement;
  private readonly said: HTMLElement;
  /** The pointer that has the handle, and how far from its middle it took hold. */
  private hold: { id: number; grip: number } | null = null;
  private timer = 0;
  /** When Play was last pressed, by the press's own stamp: a double press is one press. */
  private pressed = -Infinity;
  private readonly still = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly disposers: (() => void)[] = [];

  constructor(private readonly o: TimeBarOptions) {
    this.rule = h('div', { class: 'time-rule', 'aria-hidden': 'true' });
    this.handle = h('div', { class: 'time-handle', 'aria-hidden': 'true' });
    this.track = h('div', { class: 'time-track', role: 'slider', tabindex: '0', 'aria-label': 'Date', 'aria-orientation': 'horizontal' }, this.rule, this.handle);
    this.first = h('span', { class: 'time-first' });
    this.last = h('span', { class: 'time-last' });
    this.now = h('span', { class: 'time-now' });
    this.allBtn = button(ALL_DATES, () => {
      this.all();
      this.track.focus({ preventScroll: true });
    }, { class: 'quiet time-all' });
    this.playBtn = button(PLAY, (e) => this.toggle(e), { class: 'time-play' });
    this.said = h('p', { class: 'sr-only', role: 'status' });
    this.el = h('div', { class: 'time', role: 'group', 'aria-label': 'The dates of this map', hidden: true },
      h('div', { class: 'time-line' }, this.track, h('div', { class: 'time-words', 'aria-hidden': 'true' }, this.first, this.now, this.last)),
      this.allBtn, this.playBtn, this.said);
    this.listen();
  }

  // ---- what is on the map

  /**
   * The dates of what is on the map now. With none the bar is gone, and with it the date. A date chosen stays
   * where it was, whatever came or went: the line reaches to it.
   */
  set(spans: readonly Span[]): void {
    this.spans = spans;
    this.marks = marksOf(spans);
    if (!this.marks.length) {
      this.halt();
      this.hold = null;
      this.date = null;
    }
    this.reach();
    this.el.hidden = !this.marks.length;
    this.draw();
  }

  private reach(): void {
    this.range = spanDateRange(this.spans, this.date) ?? { min: 0, max: 0 };
    this.line = null;
  }

  /** The calendar came: the same dates in its words. */
  words(): void {
    this.draw();
  }

  // ---- the date

  private go(date: number | null): void {
    if (date === this.date) return this.draw();
    this.date = date;
    this.draw();
    this.o.moved(date, this.playing);
  }

  /** Everything on the map again. */
  all(): void {
    this.stop();
    this.hold = null;
    if (this.date === null) return;
    this.go(null);
    this.reach();
    this.draw();
    this.say(ALL_DATES);
  }

  /** Said to a screen reader where the slider itself does not: while it plays, and when all dates come back. */
  private say(words: string): void {
    this.said.textContent = words;
  }

  // ---- play

  private halt(): void {
    clearTimeout(this.timer);
    this.playing = false;
  }

  /** Play ends where it is; what had just begun is drawn as the rest is. */
  stop(): void {
    if (!this.playing) return;
    this.halt();
    this.draw();
    this.o.moved(this.date, false);
  }

  private toggle(e: MouseEvent): void {
    if (e.detail && e.timeStamp - this.pressed < DOUBLE_MS) return;
    this.pressed = e.detail ? e.timeStamp : -Infinity;
    if (this.playing) return this.stop();
    if (!this.marks.length || this.still.matches) return;
    this.playing = true;
    this.stopAt(playFrom(this.marks, this.date));
  }

  /** One stop: as long as it takes to read what begins there. The next is asked of the marks as they are by then. */
  private stopAt(date: number): void {
    // The date may be the one it stands at: what begins there is lit all the same.
    this.date = date;
    this.draw();
    this.o.moved(date, true);
    this.say(this.o.say(date));
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      if (!this.playing || this.date === null) return;
      if (this.date >= this.marks[this.marks.length - 1]) this.stop();
      else this.stopAt(stepFrom(this.marks, this.date, 1));
    }, stopMs(this.spans.filter((s) => s.start === date).length));
  }

  // ---- presses and keys

  private listen(): void {
    const t = this.track;
    const at = (e: PointerEvent) => e.clientX - t.getBoundingClientRect().left - PAD;
    const to = (e: PointerEvent) => {
      const l = this.laid();
      const x = at(e) - this.hold!.grip;
      // With less motion asked for the marks are steps, for a pointer too.
      this.go(this.still.matches ? markNear(l, x) : dateAt(l, x));
    };
    t.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0 || !this.marks.length) return;
      e.preventDefault();
      t.focus({ preventScroll: true });
      this.stop();
      const x = this.date === null ? null : at(e) - xOf(this.laid(), this.date);
      this.hold = { id: e.pointerId, grip: x !== null && Math.abs(x) <= GRIP_PX ? x : 0 };
      // The handle goes with the pointer wherever it goes, off the window too.
      try {
        t.setPointerCapture(e.pointerId);
      } catch {
        /* a pointer the engine does not know: its events still reach the line */
      }
      to(e);
    });
    t.addEventListener('pointermove', (e) => {
      if (this.hold?.id === e.pointerId) to(e);
    });
    const end = (e: PointerEvent) => {
      if (this.hold?.id !== e.pointerId) return;
      if (e.type === 'pointerup') to(e);
      this.hold = null;
      if (this.date === null) return;
      const near = markNear(this.laid(), xOf(this.laid(), this.date), e.pointerType === 'mouse' ? SETTLE_PX : SETTLE_TOUCH_PX);
      if (near !== null) this.go(near);
      this.draw();
    };
    t.addEventListener('pointerup', end);
    t.addEventListener('pointercancel', end);
    t.addEventListener('lostpointercapture', end);
    t.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !this.marks.length) return;
      const k = e.key;
      const by = k === 'ArrowRight' || k === 'ArrowUp' ? 1 : k === 'ArrowLeft' || k === 'ArrowDown' ? -1 : 0;
      const date = by ? stepFrom(this.marks, this.date, by) : k === 'Home' ? this.marks[0] : k === 'End' ? this.marks[this.marks.length - 1] : null;
      if (date === null) return;
      e.preventDefault();
      e.stopPropagation();
      this.hold = null;
      this.stop();
      this.go(date);
    });
    this.el.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || (this.date === null && !this.playing)) return;
      e.preventDefault();
      e.stopPropagation();
      const here = document.activeElement === this.allBtn;
      this.all();
      if (here) t.focus({ preventScroll: true });
    });
    const less = () => {
      if (this.still.matches) this.stop();
      this.draw();
    };
    this.still.addEventListener('change', less);
    const ro = new ResizeObserver(() => {
      this.line = null;
      this.draw();
    });
    ro.observe(t);
    this.disposers.push(() => this.still.removeEventListener('change', less), () => ro.disconnect());
  }

  // ---- drawing

  private laid(): TimeLine {
    return (this.line ??= timeLine(this.marks, this.range, Math.max(1, this.track.clientWidth - 2 * PAD)));
  }

  private draw(): void {
    if (this.el.hidden) return;
    const had = this.line;
    const l = this.laid();
    if (had !== l) this.drawRule(l);
    const { date } = this;
    const words = date === null ? ALL_DATES : this.o.say(date);
    const [min, max] = [this.range.min, this.range.max];
    this.el.classList.toggle('at-all', date === null);
    this.handle.hidden = date === null;
    const x = date === null ? l.length / 2 : xOf(l, date);
    this.handle.style.left = `${x + PAD}px`;
    const t = this.track;
    t.setAttribute('aria-valuemin', String(min));
    t.setAttribute('aria-valuemax', String(max));
    t.setAttribute('aria-valuenow', String(date ?? min));
    t.setAttribute('aria-valuetext', words);
    this.playBtn.hidden = this.still.matches;
    this.playBtn.textContent = this.playing ? PAUSE : PLAY;
    this.first.textContent = this.first.title = this.o.say(min);
    this.last.textContent = this.last.title = max > min ? this.o.say(max) : '';
    this.now.textContent = this.now.title = words;
    // The date stands under its handle, whole; the date at an end gives way to it.
    const all = this.now.parentElement!.clientWidth;
    const w = this.now.offsetWidth;
    const left = Math.max(0, Math.min(all - w, x + PAD - w / 2));
    this.now.style.left = `${left}px`;
    this.first.classList.toggle('gone', left < this.first.offsetWidth + 6);
    this.last.classList.toggle('gone', left + w > all - this.last.offsetWidth - 6);
  }

  /** The line, its two strokes where a stretch is drawn short, and its dots. */
  private drawRule(l: TimeLine): void {
    clear(this.rule);
    const part = (from: number, to: number, cls = '') => {
      const p = h('i', { class: `time-part${cls}` });
      p.style.left = `${from + PAD}px`;
      p.style.width = `${to - from}px`;
      this.rule.append(p);
    };
    if (l.gap) {
      const mid = (l.gap.from + l.gap.to) / 2;
      part(0, mid - 3);
      part(mid + 3, l.length);
      for (const x of [mid - 3, mid + 3]) {
        const s = h('i', { class: 'time-cut' });
        s.style.left = `${x + PAD}px`;
        this.rule.append(s);
      }
    } else part(0, l.length);
    for (const d of l.dots) {
      const dot = h('i', { class: 'time-dot' });
      dot.style.left = `${d.x + PAD}px`;
      this.rule.append(dot);
    }
  }

  destroy(): void {
    this.halt();
    for (const d of this.disposers) d();
  }
}
