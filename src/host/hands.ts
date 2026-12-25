// A newer reading of the world changes the page only while the person's hands are off it: a page changed between
// a press going down and its click loses that press, and a map being dragged would jump.

const down = new Set<number>();
let key = false;
/** Until when a press that has ended may still become its click. */
let until = 0;
const CLICK_MS = 300;
const LOOK_MS = 50;

export function watchHands(): void {
  const on = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void) => window.addEventListener(type, fn, true);
  on('pointerdown', (e) => {
    // A first pointer going down means no other is: one whose end never came is let go.
    if (e.isPrimary) down.clear();
    down.add(e.pointerId);
  });
  const end = (e: PointerEvent) => {
    if (down.delete(e.pointerId)) until = performance.now() + CLICK_MS;
  };
  on('pointerup', end);
  on('pointercancel', end);
  on('pointermove', (e) => {
    if (e.pointerType === 'mouse' && e.buttons === 0) end(e);
  });
  // The click is there: what it asks for runs before the next look at the clock.
  on('click', () => (until = 0));
  // A press by Space is made as the key comes up.
  on('keydown', (e) => {
    if (e.key === ' ') key = true;
  });
  on('keyup', (e) => {
    if (e.key === ' ') key = false;
  });
  on('blur', (e) => {
    // The window's own: a field or a row that loses the keyboard to the press is heard here too.
    if (e.target !== window) return;
    down.clear();
    key = false;
  });
}

const busy = () => down.size > 0 || key || performance.now() < until || !!document.querySelector('dialog[open]');

/** Resolves once no pointer is down, no press is on its way to its click and no question stands open. */
export async function handsOff(): Promise<void> {
  while (busy()) await new Promise((r) => setTimeout(r, LOOK_MS));
}
