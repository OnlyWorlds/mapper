// One guard for every button and link of the page: the second half of a double click never presses what
// the first half brought under the pointer (core/ways.ts, `SecondHalf`). It listens at the window, before
// anything else, so a new page, card or button needs no guard of its own. A press made by a key has no
// click count and is left alone.
import { SecondHalf } from '../core/ways';

const buttonOf = (e: Event): Element | null => (e.target instanceof Element ? e.target.closest('button, a, summary') : null);

export function guardSecondHalves(): void {
  const guard = new SecondHalf();
  /** A pointer went down astray: its click is let go too, however long it was held. */
  let astray = false;
  const drop = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  window.addEventListener('pointerdown', (e) => {
    astray = guard.astray(buttonOf(e), e.clientX, e.clientY, performance.now());
    if (astray) drop(e);
  }, true);
  window.addEventListener('click', (e) => {
    if (!e.detail) return;
    const on = buttonOf(e);
    const now = performance.now();
    if (astray || guard.astray(on, e.clientX, e.clientY, now)) {
      astray = false;
      return drop(e);
    }
    guard.pressed(on, e.clientX, e.clientY, now);
  }, true);
}
