// The home's piece: a world's card. One link into the world's page holding its cover (the small copy
// of its first pictured map, or the world's initial in a ring), its name, what it is to the person and
// what it holds, in words. Names are text nodes only. A failed read says so under the link, with Try
// again, so no press sits inside another.
import { COUNTING_WORDS, countWords, NOT_COUNTED_WORDS, smallPicture, WAITING_WORDS, type WorldCount } from '../core/home';
import { clear, h } from './dom';

/** The world's initial, for the ring a card shows when it has no picture. */
export function initial(name: string): string {
  return (Array.from(name.trim())[0] ?? '?').toUpperCase();
}

export interface WorldCardParts {
  el: HTMLElement;
  /** The one press into the world's page: where the focus goes when the card's Try again is replaced. */
  link: HTMLAnchorElement;
  id: string;
  name: string;
  /** What the card has said: a count, a failure (or a count its section stopped), or null while it is read. */
  count: WorldCount | 'failed' | null;
  /** The maps line while the card waits in the queue: "Waiting to count". */
  setWaiting(): void;
  /** The maps line while the world's maps are read: "Counting maps…", or a wait's words. */
  setCounting(text?: string): void;
  setCount(c: WorldCount): void;
  /** A failure on this card; Try again only with `retry`, where trying can help. */
  setFailure(text: string, retry: (() => void) | null): void;
  /** Its section stopped counting before this card: said once at the section's head, here only "Not counted". */
  setNotCounted(): void;
}

/**
 * A world's card. `link` makes the one press into the world's page; `button` the Try again. The cover
 * is decoration (the name is the card's text): no alt text, read lazily, and on any failure the ring
 * takes its place in the same box, with nothing said and nothing retried.
 */
export function worldCard(o: {
  id: string;
  name: string;
  /** What the world is to the person; null where the section's heading says it (Your worlds). */
  role: string | null;
  link: (...children: (Node | string)[]) => HTMLAnchorElement;
  button: (text: string, onPress: () => void, attrs?: Record<string, string>) => HTMLButtonElement;
}): WorldCardParts {
  const shown = o.name || 'A world with no name';
  const cover = h('span', { class: 'wc-cover', 'aria-hidden': 'true' });
  const line = h('span', { class: 'wc-maps progress' }, COUNTING_WORDS);
  // A year range never breaks at its hyphen ("1849-50"): a non-breaking hyphen between digits, in the text only.
  const name = h('span', { class: 'wc-name', title: shown }, shown.replace(/(\d)-(?=\d)/g, '$1\u2011'));
  const link = o.role ? o.link(cover, name, h('span', { class: 'wc-role' }, o.role), line) : o.link(cover, name, line);
  link.classList.add('wc-link');
  // A quiet status, never an alert: forty cards failing at once must not interrupt forty times.
  const fail = h('p', { class: 'wc-fail', role: 'status' });
  fail.hidden = true;
  const el = h('li', { class: 'world-card', 'data-world': o.id }, link, fail);
  const ring = () => h('span', { class: 'wring' }, initial(shown));
  cover.append(ring());
  const setCover = (picture: string | null) => {
    clear(cover);
    // The ring stands under the picture, so a cover still loading shows the letter, never an empty box.
    cover.append(ring());
    const small = smallPicture(picture);
    if (!small) return;
    const img = h('img', { alt: '', loading: 'lazy', decoding: 'async', width: '480', height: '270', draggable: 'false' });
    img.addEventListener('error', () => img.remove(), { once: true });
    img.src = small;
    cover.append(img);
  };
  /** Take the failure line away; a focus on its Try again moves to the card's link, never to the page. */
  const dropFailure = () => {
    const had = fail.contains(document.activeElement);
    fail.hidden = true;
    fail.className = 'wc-fail';
    clear(fail);
    if (had) link.focus({ preventScroll: true });
  };
  const say = (text: string, cls: string) => {
    line.hidden = false;
    line.className = `wc-maps ${cls}`.trim();
    line.textContent = text;
  };
  const parts: WorldCardParts = {
    el,
    link,
    id: o.id,
    name: o.name,
    count: null,
    setWaiting() {
      parts.count = null;
      dropFailure();
      say(WAITING_WORDS, 'progress');
    },
    setCounting(text = COUNTING_WORDS) {
      parts.count = null;
      dropFailure();
      say(text, 'progress');
    },
    setCount(c) {
      parts.count = c;
      dropFailure();
      say(countWords(c), c.maps || c.layouts ? '' : 'note');
      setCover(c.cover);
    },
    setFailure(text, retry) {
      const had = fail.contains(document.activeElement);
      parts.count = 'failed';
      say(text, 'failure');
      clear(fail);
      fail.className = 'wc-fail failure';
      fail.append(h('span', { class: 'sr-only' }, text));
      if (retry) fail.append(o.button('Try again', retry, { class: 'retry' }));
      fail.hidden = false;
      if (had) link.focus({ preventScroll: true });
      if (!cover.firstChild) cover.append(ring());
    },
    setNotCounted() {
      parts.count = 'failed';
      dropFailure();
      say(NOT_COUNTED_WORDS, 'note');
      if (!cover.firstChild) cover.append(ring());
    },
  };
  return parts;
}
