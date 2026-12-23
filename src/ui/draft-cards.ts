// The home's part for maps that are only on this computer: the press that starts one, and a card for each:
// a small copy of its picture, its name, when it was last changed, its world; Open, and Delete after one
// question. Read from the browser's store alone: no request is made for it.
import type { DraftSummary } from '../core/draft';
import { changedWords, DELETE_COPY, DELETE_HERE, deleteHereAsk, LOOK_HERE_LINE, NEW_FROM_PICTURE, NOT_LISTED_LINE, ofWorldWords, IN_THIS_BROWSER, OPEN_THERE } from '../core/draft-words';
import { DRAFT_DB, type DraftStore } from '../net/drafts';
import { button, clear, h, isPhone } from './dom';
import { initial } from './home';

export interface DraftCardsOptions {
  store: Pick<DraftStore, 'list' | 'read' | 'delete'>;
  start: () => void;
  open: (id: string) => void;
  /** To a saved map, in its world. */
  openThere: (world: string, map: string) => void;
  /** A world's name as the sign-in knows it, or null: a private one's is not kept here. */
  worldName: (id: string) => string | null;
  /** Maps whose save runs on in this tab: neither opened nor deleted meanwhile. */
  saving: (id: string) => boolean;
  /** The last act on a map just left is written down: the list waits for it. */
  written: Promise<void>;
  /** Each such save's end: the list is read again then. */
  ends: Iterable<Promise<void>>;
  /** The page was left. */
  signal: AbortSignal;
}

const COVER = { w: 480, h: 270 };

/** A small copy of a picture, its middle, on a canvas: from the Blob itself, since not every engine draws a `blob:` address here. */
async function cover(picture: Blob): Promise<HTMLCanvasElement> {
  const b = await createImageBitmap(picture);
  try {
    const c = h('canvas', { class: 'draft-cover' });
    c.width = COVER.w;
    c.height = COVER.h;
    const k = Math.max(COVER.w / b.width, COVER.h / b.height);
    const [w, hgt] = [b.width * k, b.height * k];
    const g = c.getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(b, (COVER.w - w) / 2, (COVER.h - hgt) / 2, w, hgt);
    return c;
  } finally {
    b.close();
  }
}

/** Whether this browser holds the maps' database at all: asked first, so that a visit alone never makes one. Where that cannot be asked, it may. */
async function anyHere(): Promise<boolean> {
  try {
    return (await indexedDB.databases()).some((d) => d.name === DRAFT_DB);
  } catch {
    return true;
  }
}

export interface DraftCards {
  el: HTMLElement;
  /** The account's worlds are known now, and the cards can name theirs; a card with its question open is left alone. */
  named(): void;
}

export function draftCards(o: DraftCardsOptions): DraftCards {
  const said = h('p', { class: 'draft-said', role: 'status', hidden: true });
  const grid = h('ul', { class: 'wgrid draft-grid', 'aria-labelledby': 'drafts-h' });
  const start = isPhone()
    ? h('p', { class: 'note made-at-computer' }, LOOK_HERE_LINE)
    : h('p', { class: 'draft-start' }, button(NEW_FROM_PICTURE, o.start, { class: 'new-from-picture' }));
  const head = h('h2', { id: 'drafts-h', hidden: true }, IN_THIS_BROWSER);
  // On a phone nothing starts here: its line comes last, after the maps there are.
  const el = h('section', { class: 'home-section drafts', 'aria-label': IN_THIS_BROWSER }, ...(isPhone() ? [head, said, grid, start] : [start, head, said, grid]));
  const say = (text: string | null) => {
    said.textContent = text ?? '';
    said.hidden = !text;
  };

  const card = (s: DraftSummary): HTMLElement => {
    const name = s.name || 'A map with no name';
    const box = h('span', { class: 'wc-cover', 'aria-hidden': 'true' }, h('span', { class: 'wring' }, initial(name)));
    const world = ofWorldWords(s);
    const acts = h('div', { class: 'draft-acts' });
    const li = h('li', { class: 'world-card draft-card', 'data-draft': s.id },
      box,
      h('h3', { class: 'wc-name', title: name }, name),
      world ? h('p', { class: 'wc-role' }, world) : null,
      h('p', { class: 'wc-maps note' }, changedWords(s.changed)),
      acts);
    const rest = (focus = false) => {
      clear(acts);
      if (o.saving(s.id)) return void acts.append(h('p', { class: 'note' }, 'It is being saved.'));
      const del = button(s.saved ? DELETE_COPY : DELETE_HERE, ask, { class: 'quiet draft-delete' });
      acts.append(...(s.saved ? [button(OPEN_THERE, () => o.openThere(s.world!.id, s.id), { class: 'draft-there', 'aria-label': `${OPEN_THERE}: ${name}` }), ' ', del] : [button('Open', () => o.open(s.id), { class: 'draft-open', 'aria-label': `Open ${name}` }), ' ', del]));
      if (focus) del.focus();
    };
    const ask = () => {
      clear(acts);
      const id = `delete-${s.id}`;
      const yes = button('Delete', async () => {
        yes.disabled = true;
        const got = await o.store.delete(s.id);
        if (o.signal.aborted) return;
        // Refused where another tab changed it since it was listed: the list is read again, and says so.
        await fill(got.ok ? null : got.words);
        (grid.querySelector<HTMLElement>('.draft-open, .draft-there, .draft-delete') ?? el.querySelector<HTMLElement>('.new-from-picture'))?.focus();
      }, { class: 'danger draft-delete-yes', 'aria-describedby': id });
      yes.addEventListener('keydown', (e) => e.repeat && e.key === 'Enter' && e.preventDefault());
      const box = h('div', { class: 'draft-ask', role: 'group', 'aria-labelledby': id },
        h('p', { id }, deleteHereAsk(s)), h('p', { class: 'zone-acts' }, yes, ' ', button('Cancel', () => rest(true), { class: 'quiet' })));
      box.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        e.stopPropagation();
        rest(true);
      });
      acts.append(box);
      yes.focus();
    };
    rest();
    return li;
  };

  /** The small copies, one picture at a time: a full one is some megabytes in memory. */
  const covers = async (list: readonly DraftSummary[]) => {
    for (const s of list) {
      if (o.signal.aborted) return;
      const box = grid.querySelector<HTMLElement>(`[data-draft="${CSS.escape(s.id)}"] .wc-cover`);
      if (!box) continue;
      try {
        const got = await o.store.read(s.id, true);
        // Another tab changed it since the list was read: the list is read again before anything is pressed on it.
        if (got.ok && (got.value?.draft.changed ?? null) !== s.changed) return void fill();
        // A list read again meanwhile has boxes of its own.
        if (got.ok && got.value && box.isConnected) box.append(await cover(got.value.picture));
      } catch {
        /* the ring stands in its place */
      }
    }
  };

  const fill = async (words: string | null = null): Promise<void> => {
    if (!(await anyHere())) return;
    const got = await o.store.list();
    if (o.signal.aborted) return;
    clear(grid);
    const list = (got.ok ? got.value : []).map((s) => (s.world && !s.world.name ? { ...s, world: { ...s.world, name: o.worldName(s.world.id) } } : s));
    head.hidden = !list.length;
    say(words ?? (got.ok ? null : NOT_LISTED_LINE));
    for (const s of list) grid.append(card(s));
    void covers(list);
  };
  void o.written.then(() => (o.signal.aborted ? undefined : fill()));
  for (const end of o.ends) void end.then(() => (o.signal.aborted ? undefined : fill()));
  return { el, named: () => void (o.signal.aborted || grid.querySelector('.draft-ask') || fill()) };
}
