/**
 * A finger's drag on this element is the page's own, and the browser is told so. For what the page moves itself
 * (`touch-action: none`), never for what scrolls. Without it Chromium reckons a throw from a fast finger though
 * nothing scrolls, and the next tap anywhere on the page only stops that throw: no click comes of it.
 */
export function ownDrags(el: HTMLElement): void {
  el.addEventListener('touchmove', (e) => e.cancelable && e.preventDefault(), { passive: false });
}
