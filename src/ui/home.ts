// The home's piece: a world's card. One link into the world's page holding its cover (the small copy
// of its first pictured map, or the world's initial in a ring), its name, what it is to the person and
// what it holds, in words. Names are text nodes only. A failed read says so under the link, with Try
// again, so no press sits inside another.
import { COUNTING_WORDS, countWords, smallPicture, type WorldCount } from '../core/home';
import { clear, h } from './dom';

/** The world's initial, for the ring a card shows when it has no picture. */
export function initial(name: string): string {
  return (Array.from(name.trim())[0] ?? '?').toUpperCase();
}

export interface WorldCardParts {
  el: HTMLElement;
  id: string;
  name: string;
  /** What the card has said: a count, a failure, or null while it is read. */
  count: WorldCount | 'failed' | null;
  /** The maps line while the world's maps are read: "Counting maps…", or a wait's words. */
  setCounting(text?: string): void;
  setCount(c: WorldCount): void;
  setFailure(text: string, retry: () => void): void;
}

/**
 * A world's card. `link` makes the one press into the world's page; `button` the Try again. The cover
 * is decoration (the name is the card's text): no alt text, read lazily, and on any failure the ring
 * takes its place in the same box, with nothing said and nothing retried.
 */
export function worldCard(o: {
  id: string;
  name: string;
  role: string;
  link: (...children: (Node | string)[]) => HTMLAnchorElement;
  button: (text: string, onPress: () => void, attrs?: Record<string, string>) => HTMLButtonElement;
}): WorldCardParts {
  const shown = o.name || 'A world with no name';
  const cover = h('span', { class: 'wc-cover', 'aria-hidden': 'true' });
  const line = h('span', { class: 'wc-maps progress' }, COUNTING_WORDS);
  const link = o.link(cover, h('span', { class: 'wc-name', title: shown }, shown), h('span', { class: 'wc-role' }, o.role), line);
  link.classList.add('wc-link');
  const fail = h('p', { class: 'wc-fail', role: 'alert' });
  fail.hidden = true;
  const el = h('li', { class: 'world-card', 'data-world': o.id }, link, fail);
  const ring = () => h('span', { class: 'wring' }, initial(shown));
  const setCover = (picture: string | null) => {
    clear(cover);
    const small = smallPicture(picture);
    if (!small) return void cover.append(ring());
    const img = h('img', { alt: '', loading: 'lazy', decoding: 'async', width: '480', height: '270', draggable: 'false' });
    img.addEventListener('error', () => img.replaceWith(ring()), { once: true });
    img.src = small;
    cover.append(img);
  };
  const parts: WorldCardParts = {
    el,
    id: o.id,
    name: o.name,
    count: null,
    setCounting(text = COUNTING_WORDS) {
      parts.count = null;
      fail.hidden = true;
      fail.className = 'wc-fail';
      clear(fail);
      line.hidden = false;
      line.className = 'wc-maps progress';
      line.textContent = text;
    },
    setCount(c) {
      parts.count = c;
      fail.hidden = true;
      fail.className = 'wc-fail';
      clear(fail);
      line.hidden = false;
      line.className = `wc-maps${c.maps || c.layouts ? '' : ' note'}`;
      line.textContent = countWords(c);
      setCover(c.cover);
    },
    setFailure(text, retry) {
      parts.count = 'failed';
      line.hidden = true;
      clear(fail);
      fail.className = 'wc-fail failure';
      fail.append(text, ' ', o.button('Try again', retry, { class: 'retry' }));
      fail.hidden = false;
      if (!cover.firstChild) cover.append(ring());
    },
  };
  return parts;
}
