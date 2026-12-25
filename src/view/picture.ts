// A Map's picture, drawn from downscaled copies and never from a canvas at its full size. The
// bytes are read with a time limit of their own and decoded by `createImageBitmap` (off the main
// thread in the engines that do it so). The first draw comes first: the source is decoded into the
// copy that fits the screen, which is drawn at once; the smaller copies are made from that copy;
// then, when the source holds more, it is decoded once more into the largest copy, and the copies
// between are made from that. At most two decodes of the source, one after the other, never three
// (a photo out of a folder has one more, to a few pixels, to see which way up it is).
import { FILE_FOR_WEB, NOT_IN_FOLDER, NOT_SHOWN, WEB_OFFLINE, WEB_UNREACHED } from '../host/words';

export const PICTURE_LIMIT_MS = 45_000;
/** The largest copy's longer side: a 3D ground texture's default cap, and the flat view's too. */
export const MAX_SIDE = 4096;

export interface PictureLevel {
  w: number;
  h: number;
  bitmap: ImageBitmap;
}

export type PictureState = 'reading' | 'decoding' | 'ready' | 'failed';

export interface PictureTimes {
  /** From the start to the bytes held. */
  readMs: number | null;
  /** From the bytes held to the first copy ready. */
  firstCopyMs: number | null;
  /** From the bytes held to every copy ready. */
  allCopiesMs: number | null;
}

/** The longer sides of the copies a picture of this size gets, smallest first. */
export function copySides(w: number, h: number, max = MAX_SIDE): number[] {
  const long = Math.max(w, h);
  const out: number[] = [];
  for (const s of [1024, 2048, 4096]) if (s < long && s <= max) out.push(s);
  if (long <= max) out.push(long);
  return out.length ? out : [Math.min(long, max)];
}

/** A copy to make: its size, and what it is made from (the source, or the copy at that index). */
export interface CopyStep {
  index: number;
  from: 'source' | number;
}

/** Below this longer side the whole picture is cheap to decode and draw: its largest copy comes first. */
export const SMALL_SIDE = 2048;

/**
 * The order the copies are made in, for copies of these widths (smallest first) and a screen that
 * shows the picture `wantPx` device pixels wide: the copy that fits the screen first, from the
 * source; the smaller ones from it; then the largest from the source, and the ones between from
 * the largest.
 */
export function copyPlan(widths: readonly number[], longSide: number, wantPx: number): CopyStep[] {
  const last = widths.length - 1;
  if (last < 0) return [];
  let first = last;
  if (longSide > SMALL_SIDE) {
    first = widths.findIndex((w) => w >= wantPx * 0.9);
    if (first < 0) first = last;
  }
  const steps: CopyStep[] = [{ index: first, from: 'source' }];
  for (let i = first - 1; i >= 0; i--) steps.push({ index: i, from: first });
  if (first < last) {
    steps.push({ index: last, from: 'source' });
    for (let i = last - 1; i > first; i--) steps.push({ index: i, from: last });
  }
  return steps;
}

/** The copy to draw for a picture shown `needPx` device pixels wide: the smallest that holds it. */
export function levelFor<T extends { w: number }>(levels: readonly T[], needPx: number): T | null {
  if (!levels.length) return null;
  for (const l of levels) if (l.w >= needPx * 0.9) return l;
  return levels[levels.length - 1];
}

function timeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((res, rej) => {
    const t = setTimeout(() => rej(new Error(what)), ms);
    p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); });
  });
}

async function sizeOf(src: string, cors = false): Promise<{ w: number; h: number; img: HTMLImageElement }> {
  const img = new Image();
  img.decoding = 'async';
  if (cors) img.crossOrigin = 'anonymous';
  const loaded = new Promise<void>((res, rej) => {
    img.onload = () => res();
    img.onerror = () => rej(new Error('The picture could not be read'));
  });
  img.src = src;
  await loaded;
  return { w: img.naturalWidth, h: img.naturalHeight, img };
}

async function copyOf(source: Blob | HTMLImageElement | ImageBitmap, w: number, h: number): Promise<ImageBitmap> {
  let b: ImageBitmap;
  try {
    b = await createImageBitmap(source, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
  } catch {
    b = await createImageBitmap(source);
  }
  if (b.width === w && b.height === h) return b;
  // An engine that ignored the resize: draw it down once onto a canvas the copy's size.
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(b, 0, 0, w, h);
  b.close();
  return c.transferToImageBitmap();
}

/** A picture this page holds itself, with its size: nothing is asked for it. */
export interface HeldPicture {
  blob: Blob;
  w: number;
  h: number;
}

/** Why a picture an app's page wanted is not there, in the page's words, and whether asking again may bring it. */
export class PictureSaid extends Error {
  constructor(
    readonly words: string,
    readonly again: boolean,
  ) {
    super(words);
  }
}

/**
 * A picture on a page an app holds. Its address is read as an image and by no other road, since such a page may
 * ask the web for a picture and for nothing else; its file is asked of the app. With both, the file is drawn
 * where the address cannot be reached.
 */
export interface AppPicture {
  address: string | null;
  /** `key`: another file has another. `ask` throws a `PictureSaid`. */
  file: { key: string; ask: () => Promise<HeldPicture> } | null;
  /** The page asks for one picture at a time: `go` runs when it is this one's turn. */
  turn: <T>(go: () => Promise<T>) => Promise<T>;
}

/** Which way up a photo is drawn is written beside its pixels: where its two sides are told the other way round, they are turned. */
async function upright(p: HeldPicture): Promise<HeldPicture> {
  if (p.w === p.h || (p.blob.type !== 'image/jpeg' && p.blob.type !== 'image/webp')) return p;
  const small = await createImageBitmap(p.blob, { resizeWidth: 64 });
  const turned = small.width !== small.height && small.width > small.height !== p.w > p.h;
  small.close();
  return turned ? { blob: p.blob, w: p.h, h: p.w } : p;
}

export class Picture {
  state: PictureState = 'reading';
  natural: { w: number; h: number } | null = null;
  levels: PictureLevel[] = [];
  times: PictureTimes = { readMs: null, firstCopyMs: null, allCopiesMs: null };
  /** True when the host sent no CORS header and the picture was read as a plain image. */
  plain = false;
  /** On a page an app holds: why there is no picture, or why this is the one in the folder. */
  said: string | null = null;
  /** Whether Try again may bring it. */
  again = true;
  private closed = false;
  private readonly left = new AbortController();

  constructor(
    readonly url: string,
    private onChange: () => void,
    /** How many device pixels wide the screen shows the picture now (asked once its bytes are held). */
    private wantPx: () => number = () => 1024,
    private limitMs = PICTURE_LIMIT_MS,
    private readonly held: HeldPicture | null = null,
    private readonly app: AppPicture | null = null,
  ) {}

  /** Nothing is asked of the web for it. */
  get isHeld(): boolean {
    return this.held !== null || (this.app !== null && !this.app.address);
  }

  /** Read again with this in hand, it could be another: it failed, or the file it may be drawn from is not the same. */
  isOld(now: AppPicture | null): boolean {
    return this.state === 'failed' || this.app?.file?.key !== now?.file?.key;
  }

  /** `go`, ended at the time limit, and at once when the picture is let go: the next one's turn never waits for it. */
  private within<T>(go: Promise<T>): Promise<T> {
    const { signal } = this.left;
    return timeout(new Promise<T>((res, rej) => {
      const off = () => rej(new Error('let go'));
      if (signal.aborted) off();
      signal.addEventListener('abort', off, { once: true });
      go.then(res, rej);
    }), this.limitMs, 'time limit');
  }

  /** The picture on a page an app holds: its address with leave to use its pixels in 3D, then without, then its file. */
  private async ofApp(app: AppPicture): Promise<{ source: Blob | HTMLImageElement; w: number; h: number }> {
    const { address, file } = app;
    let web: PictureSaid | null = null;
    if (address) {
      for (const cors of [true, false]) {
        try {
          const { img, w, h } = await this.within(sizeOf(address, cors));
          this.plain = !cors;
          return { source: img, w, h };
        } catch (e) {
          if (this.closed) throw e;
          if (e instanceof Error && e.message === 'time limit') break;
        }
      }
      web = new PictureSaid(navigator.onLine ? WEB_UNREACHED : WEB_OFFLINE, true);
      if (!file) throw web;
    }
    try {
      const got = await this.within(file!.ask());
      const { blob, w, h } = await upright(got).catch(() => { throw new PictureSaid(NOT_SHOWN, false); });
      if (web) this.said = FILE_FOR_WEB;
      return { source: blob, w, h };
    } catch (e) {
      throw web ?? (e instanceof PictureSaid ? e : new PictureSaid(NOT_IN_FOLDER, true));
    }
  }

  async load(): Promise<void> {
    const t0 = performance.now();
    this.state = 'reading';
    this.onChange();
    try {
      let source: Blob | HTMLImageElement;
      let objectUrl: string | null = null;
      let size: { w: number; h: number } | null = this.held;
      if (this.app) {
        const app = this.app;
        const got = await app.turn(() => (this.closed ? Promise.reject(new Error('let go')) : this.ofApp(app)));
        source = got.source;
        size = got;
      } else if (this.held) source = this.held.blob;
      else try {
        const res = await fetch(this.url, { mode: 'cors', signal: AbortSignal.timeout(this.limitMs) });
        if (!res.ok) throw new Error(String(res.status));
        source = await timeout(res.blob(), this.limitMs, 'time limit');
        objectUrl = URL.createObjectURL(source);
      } catch (e) {
        if (e instanceof Error && /^\d+$/.test(e.message)) throw e;
        if (e instanceof DOMException && e.name === 'TimeoutError') throw e;
        // No CORS on the host: read it as a plain image (it still draws; the pointer never reads pixels).
        this.plain = true;
        source = (await timeout(sizeOf(this.url), this.limitMs, 'time limit')).img;
      }
      this.times.readMs = performance.now() - t0;
      if (this.closed) return;
      this.state = 'decoding';
      this.onChange();
      const t1 = performance.now();
      // (A held picture's size is known: a `blob:` address is not drawn by every engine under the page's policy.)
      size ??= (objectUrl ? await sizeOf(objectUrl) : { w: (source as HTMLImageElement).naturalWidth, h: (source as HTMLImageElement).naturalHeight });
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      this.natural = { w: size.w, h: size.h };
      // The size is known: said at once, so a Map with no written size takes its frame now, before
      // any copy is built.
      this.onChange();
      if (this.closed) return;
      const sizes = copySides(size.w, size.h).map((side) => {
        const k = side / Math.max(size.w, size.h);
        return { w: Math.max(1, Math.round(size.w * k)), h: Math.max(1, Math.round(size.h * k)) };
      });
      const made = new Map<number, ImageBitmap>();
      for (const step of copyPlan(sizes.map((x) => x.w), Math.max(size.w, size.h), this.wantPx())) {
        const { w, h } = sizes[step.index];
        const bitmap = await copyOf(step.from === 'source' ? source : made.get(step.from)!, w, h);
        if (this.closed) {
          bitmap.close();
          return;
        }
        made.set(step.index, bitmap);
        this.levels.push({ w, h, bitmap });
        this.levels.sort((a, b) => a.w - b.w);
        if (this.times.firstCopyMs === null) {
          this.times.firstCopyMs = performance.now() - t1;
          this.state = 'ready';
        }
        this.onChange();
      }
      this.times.allCopiesMs = performance.now() - t1;
    } catch (e) {
      if (this.closed) return;
      this.state = this.levels.length ? 'ready' : 'failed';
      if (this.app && this.state === 'failed') {
        // It came, and could not be drawn.
        const why = e instanceof PictureSaid ? e : new PictureSaid(NOT_SHOWN, false);
        this.said = why.words;
        this.again = why.again;
      }
      this.onChange();
    }
  }

  close(): void {
    this.closed = true;
    this.left.abort();
    for (const l of this.levels) l.bitmap.close();
    this.levels = [];
  }
}
