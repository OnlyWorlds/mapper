// One guard for the whole page: the second half of a double press never presses what the first half brought
// under the pointer (core/ways.ts, `SecondHalf`), whatever kind of control it is, and also where the first
// half was a press on the map. It listens at the window, before anything else, so a new page, card or
// control needs no guard of its own. A press made by a key has no click count and is left alone.
// Presses are timed by their own stamps: where the first keeps the page busy, the second is heard late, not made late.
import { DOUBLE_PX, SecondHalf } from '../core/ways';

const CONTROLS = 'button, a, summary, input, select, textarea, label';

/** What a press is on: the map drawn, or a control (a label is its field), or nothing that answers. */
function pressedOn(e: Event): Element | null {
  const t = e.target;
  if (!(t instanceof Element)) return null;
  if (t instanceof HTMLCanvasElement) return t;
  const c = t.closest(CONTROLS);
  return c instanceof HTMLLabelElement ? c.control ?? c : c;
}

/** The controls that stand where a second press may fall: they were there before the first did anything. */
function around(x: number, y: number): Set<Element> {
  const out = new Set<Element>();
  for (const el of document.querySelectorAll(CONTROLS)) {
    const r = el.getBoundingClientRect();
    if (!r.width || x < r.left - DOUBLE_PX || x > r.right + DOUBLE_PX || y < r.top - DOUBLE_PX || y > r.bottom + DOUBLE_PX) continue;
    out.add(el instanceof HTMLLabelElement ? el.control ?? el : el);
  }
  return out;
}

/**
 * The open map's own reading of a second press that fell on what its first press brought (a Location's double
 * press still goes in): as it goes down, and as it ends. Never by its click: a finger's has none once it is let go.
 */
let ofMap: ((e: PointerEvent, ended: boolean) => void) | null = null;
export function readMapSeconds(fn: ((e: PointerEvent, ended: boolean) => void) | null): void {
  ofMap = fn;
}

/**
 * A key held down presses once. The question its press brought takes the focus, and the key's repeat would
 * answer it: so a repeat of Enter or Space presses nothing, whatever it is on. Held in a field, Space still types.
 */
function guardHeldKeys(): void {
  window.addEventListener('keydown', (e) => {
    if (!e.repeat || (e.key !== 'Enter' && e.key !== ' ')) return;
    const on = e.target instanceof Element ? e.target.closest('button, a, summary, input, select') : null;
    const types = on instanceof HTMLInputElement && !['button', 'checkbox', 'radio', 'submit', 'color', 'file'].includes(on.type);
    if (on && !(types && e.key === ' ')) e.preventDefault();
  }, true);
}

export function guardSecondHalves(): void {
  guardHeldKeys();
  const guard = new SecondHalf();
  /** A pointer went down astray: all that comes of that press is let go, however long it was held. */
  let astray = false;
  /** The press now down, or last down, began on the map. */
  let onMap = false;
  const drop = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  window.addEventListener('pointerdown', (e) => {
    const on = pressedOn(e);
    const now = e.timeStamp;
    astray = guard.astray(on, e.clientX, e.clientY, now);
    if (astray) {
      if (onMap) ofMap?.(e, false);
      return drop(e);
    }
    onMap = on instanceof HTMLCanvasElement;
    if (onMap) guard.pressed(on, e.clientX, e.clientY, now, around(e.clientX, e.clientY));
  }, true);
  // A press on the map does what it does as it ends, and its double press is counted from there.
  window.addEventListener('pointerup', (e) => {
    if (!onMap) return;
    if (astray) ofMap?.(e, true);
    else guard.ended(e.clientX, e.clientY, e.timeStamp);
  }, true);
  // A slider, a swatch or a field answers these, not the click.
  for (const type of ['mousedown', 'mouseup', 'touchstart', 'touchend', 'dblclick']) {
    window.addEventListener(type, (e) => astray && drop(e), { capture: true, passive: false });
  }
  window.addEventListener('click', (e) => {
    if (!e.detail) return;
    const on = pressedOn(e);
    const now = e.timeStamp;
    if (astray || guard.astray(on, e.clientX, e.clientY, now)) {
      // (Not the map's own click, whose target is what holds both the map and the card it brought.)
      if (astray || on) return drop(e);
      return;
    }
    if (!onMap) guard.pressed(on, e.clientX, e.clientY, now);
  }, true);
}
