// The empty page a map from a picture starts on: one frame that says one sentence, and under it that the picture stays here. A picture is dropped
// anywhere on the page, chosen by a press in the frame, or pasted; while a file is over the page only the
// frame lights. A file that cannot be used says why in the frame, and the frame stays for the next.
// Nothing is sent: the file is read, drawn anew and handed on (view/ready-picture.ts).
import { DROP_PARTS, DROP_STAYS_LINE, MAKING_READY, nameOfFile, NO_FILE_LINE } from '../core/draft-words';
import { PictureRefused, readyPicture, UNREADABLE_LINE, type ReadyPicture } from '../view/ready-picture';
import { h } from './dom';

export interface DropFrame {
  el: HTMLElement;
  /** The page is left: nothing more is listened to, and a picture still being made ready goes nowhere. */
  close(): void;
}

/** Whether what is dragged over the page, or pasted, holds a file. */
const hasFile = (t: DataTransfer | null): boolean => !!t && [...t.types].includes('Files');

/** A file let fall on a page that takes none: the browser would open it in the page's place. `onDrop`: it was let fall. */
export function refuseDrops(signal: AbortSignal, onDrop: () => void): void {
  for (const type of ['dragover', 'drop'] as const) {
    window.addEventListener(type, (e) => {
      if (!hasFile(e.dataTransfer)) return;
      e.preventDefault();
      // (Refused by its cursor, it would never be told of: the page answers it in words.)
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      if (type === 'drop') onDrop();
    }, { signal });
  }
}

/** `more`: there were other pictures beside it, which are not used. */
export function dropFrame(onReady: (picture: ReadyPicture, name: string, more: boolean) => void, ready: (file: Blob) => Promise<ReadyPicture> = readyPicture): DropFrame {
  const input = h('input', { type: 'file', class: 'drop-file', accept: 'image/png,image/jpeg,image/webp,image/avif', tabindex: '-1', 'aria-hidden': 'true' });
  const why = h('span', { class: 'drop-why', role: 'alert' });
  const words = h('span', { class: 'drop-words' });
  const ask = () => words.replaceChildren(DROP_PARTS[0], h('span', { class: 'drop-choose' }, DROP_PARTS[1]), DROP_PARTS[2]);
  ask();
  const frame = h('button', { type: 'button', class: 'drop-frame' }, why, words, h('span', { class: 'drop-stays' }, DROP_STAYS_LINE));
  const el = h('div', { class: 'drop' }, frame, input);
  const off = new AbortController();
  const { signal } = off;
  /** The file in hand: a later one takes its place. */
  let turn = 0;

  const say = (text: string | null) => {
    why.textContent = text ?? '';
    ask();
    frame.classList.toggle('refused', !!text);
    frame.classList.remove('working');
    frame.removeAttribute('aria-busy');
  };
  const take = async (file: File | null | undefined, more = false) => {
    const mine = ++turn;
    if (!file) return say(NO_FILE_LINE);
    why.textContent = '';
    words.textContent = MAKING_READY;
    frame.classList.remove('refused');
    frame.classList.add('working');
    frame.setAttribute('aria-busy', 'true');
    try {
      const picture = await ready(file);
      if (mine === turn && !signal.aborted) onReady(picture, nameOfFile(file.name), more);
    } catch (e) {
      if (mine !== turn || signal.aborted) return;
      if (!(e instanceof PictureRefused)) console.error(e);
      say(e instanceof PictureRefused ? e.message : UNREADABLE_LINE);
    }
  };

  frame.addEventListener('click', () => input.click(), { signal });
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    // The same file chosen again is a change again.
    input.value = '';
    if (file) void take(file);
  }, { signal });

  // Each element under the pointer enters and leaves of its own: the file is over the page while any does.
  let over = 0;
  const light = (n: number) => {
    over = Math.max(0, n);
    frame.classList.toggle('over', over > 0);
  };
  window.addEventListener('dragenter', (e) => hasFile(e.dataTransfer) && (e.preventDefault(), light(over + 1)), { signal });
  window.addEventListener('dragleave', (e) => hasFile(e.dataTransfer) && light(over - 1), { signal });
  window.addEventListener('dragover', (e) => {
    if (!hasFile(e.dataTransfer)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  }, { signal });
  window.addEventListener('drop', (e) => {
    light(0);
    if (!hasFile(e.dataTransfer)) return;
    e.preventDefault();
    void take(e.dataTransfer?.files[0], (e.dataTransfer?.files.length ?? 0) > 1);
  }, { signal });
  window.addEventListener('paste', (e) => {
    // Text pasted is nobody's picture, and nothing here takes text.
    if (!e.clipboardData || !hasFile(e.clipboardData)) return;
    e.preventDefault();
    void take([...e.clipboardData.files].find((f) => f.type.startsWith('image/')) ?? e.clipboardData.files[0]);
  }, { signal });

  return { el, close: () => off.abort() };
}
