// A person's own picture made ready to be a map: decoded from its Blob by `createImageBitmap` (never by
// an address: the page's policy refuses to fetch a `blob:` one, and WebKit will not draw one), drawn once
// onto a canvas and encoded anew. What is kept, and later sent, is that new picture: the file's camera,
// place and author data were never pixels, so none of it is in there. Its size is the map's size.
//
// WebP at 0.9, the longest side at most 8192. Over the limit in bytes, the quality steps down first and
// the size only after it. An engine that cannot encode WebP answers another type; then it is a JPEG,
// on white, since a JPEG holds no transparency.
//
// Two pictures are refused before any of that: one whose own header says it is too large to unfold here,
// and any picture in a browser that hands a page other pixels than it drew.

/** The longest side a map's picture is kept at. */
export const PICTURE_SIDE = 8192;
export const PICTURE_QUALITY = 0.9;
/** The upload takes 15 MiB; the picture is kept under 15 MB. */
export const PICTURE_BYTES = 15_000_000;
/** The most pixels a picture may have as it comes: unfolded, each takes four bytes of memory. */
export const PICTURE_PIXELS = 100_000_000;
/** As much of a file as its size is looked for in. */
const HEAD_BYTES = 2_000_000;

export type PictureKind = 'png' | 'jpeg' | 'webp' | 'avif';

/** What a file is, read from its first bytes (its name and its stated type are not asked). Null: none of the four. */
export function pictureKind(b: Uint8Array): PictureKind | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return 'png';
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  if (b.length >= 12 && ascii(4, 8) === 'ftyp' && ['avif', 'avis'].includes(ascii(8, 12))) return 'avif';
  return null;
}

/** The size a file's header gives, read without unfolding the picture. Null: not found, and the decoder has the word. */
export function pictureSize(b: Uint8Array, kind: PictureKind): { w: number; h: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (kind === 'png') return b.length >= 24 ? { w: v.getUint32(16), h: v.getUint32(20) } : null;
  if (kind === 'webp') {
    if (b.length < 30) return null;
    const form = ascii(12, 16);
    const u24 = (at: number) => v.getUint16(at, true) | (b[at + 2] << 16);
    if (form === 'VP8X') return { w: u24(24) + 1, h: u24(27) + 1 };
    if (form === 'VP8 ') return { w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff };
    if (form !== 'VP8L') return null;
    const bits = v.getUint32(21, true);
    return { w: (bits & 0x3fff) + 1, h: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (kind === 'jpeg') {
    // From one block to the next, so a small picture kept inside the camera's data is never read for it.
    for (let i = 2; i + 9 <= b.length && b[i] === 0xff; ) {
      const m = b[i + 1];
      if (m === 0xff) i++;
      else if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: v.getUint16(i + 7), h: v.getUint16(i + 5) };
      else i += 2 + v.getUint16(i + 2);
    }
    return null;
  }
  // AVIF: the largest of the sizes it lists, one for each picture and tile in it.
  let most: { w: number; h: number } | null = null;
  for (let i = b.indexOf(0x69); i >= 0 && i + 16 <= b.length; i = b.indexOf(0x69, i + 1)) {
    if (ascii(i, i + 4) !== 'ispe') continue;
    const at = { w: v.getUint32(i + 8), h: v.getUint32(i + 12) };
    if (!most || at.w * at.h > most.w * most.h) most = at;
  }
  return most;
}

/** A size brought down to a longest side, its form kept; a smaller one is left as it is. */
export function fitSide(w: number, h: number, side = PICTURE_SIDE): { w: number; h: number } {
  const k = Math.min(1, side / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

export interface Try {
  w: number;
  h: number;
  quality: number;
}

const QUALITIES = [PICTURE_QUALITY, 0.8, 0.7, 0.6];
/** Each step down in size, once the lowest quality was still too large. */
const SHRINK = 0.8;

/**
 * What is tried, in order, for a picture of this size: full size at each quality, then smaller at the lowest.
 * Told `false` after a try, that the engine makes nothing at that size, it goes straight to a smaller one,
 * and there starts at the best quality: nothing has been too large yet.
 */
export function* tries(w: number, h: number): Generator<Try, void, boolean | undefined> {
  const full = fitSide(w, h);
  let qualities = QUALITIES;
  for (let side = Math.max(full.w, full.h); side >= 256 || qualities === QUALITIES; side *= SHRINK) {
    let made = true;
    for (const quality of qualities) {
      made = (yield { ...fitSide(full.w, full.h, Math.round(side)), quality }) !== false;
      if (!made) break;
    }
    if (made) qualities = QUALITIES.slice(-1);
    else if (side * SHRINK < 256) return;
  }
}

/** Encodes the picture at a size and quality as a type; the answer's own type says what the engine made. */
export type Encode = (t: Try, type: 'image/webp' | 'image/jpeg') => Promise<Blob | null>;

/** The first try that is under the limit, as WebP, or as JPEG where the engine makes no WebP. Null: none was. */
export async function encodeUnder(encode: Encode, w: number, h: number, limit = PICTURE_BYTES): Promise<{ blob: Blob; w: number; h: number } | null> {
  let type: 'image/webp' | 'image/jpeg' = 'image/webp';
  const all = tries(w, h);
  for (let next = all.next(); !next.done; ) {
    const t = next.value;
    let blob = await encode(t, type);
    if (blob && blob.type !== type && type === 'image/webp') {
      type = 'image/jpeg';
      blob = await encode(t, type);
    }
    if (blob && blob.type === type && blob.size > 0 && blob.size < limit) return { blob, w: t.w, h: t.h };
    next = all.next(!!blob?.size);
  }
  return null;
}

export interface ReadyPicture {
  blob: Blob;
  type: string;
  bytes: number;
  width: number;
  height: number;
}

/** The picture cannot be used; `message` says why, in words for the page. */
export class PictureRefused extends Error {
  constructor(
    readonly why: 'type' | 'large' | 'unreadable' | 'encode' | 'colours',
    message: string,
  ) {
    super(message);
  }
}

export const NOT_A_PICTURE_LINE = 'This file is not a picture the mapper can use. Choose a PNG, JPEG, WebP or AVIF picture.';
export const UNREADABLE_LINE = 'This picture could not be opened. It may be damaged, or too large for this browser.';
export const NOT_ENCODED_LINE = 'This browser could not make the picture ready. Try a smaller one.';
export const TOO_LARGE_LINE = 'This picture has more than 100 million pixels, too many to open here. Make it smaller first: the map keeps at most 8,192 on its longest side.';
export const COLOURS_LINE = 'This browser changes the colours of a picture a page prepares, so the map would come out as noise. That is your browser’s protection against fingerprinting: turn it off for this page, or make the map in another browser.';

export async function readyPicture(file: Blob): Promise<ReadyPicture> {
  let kind: PictureKind | null;
  try {
    kind = pictureKind(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  } catch {
    throw new PictureRefused('unreadable', UNREADABLE_LINE);
  }
  if (!kind) throw new PictureRefused('type', NOT_A_PICTURE_LINE);
  const size = await file.slice(0, HEAD_BYTES).arrayBuffer().then((b) => pictureSize(new Uint8Array(b), kind), () => null);
  if (size && size.w * size.h > PICTURE_PIXELS) throw new PictureRefused('large', TOO_LARGE_LINE);
  if (!keepsColours()) throw new PictureRefused('colours', COLOURS_LINE);
  let source: ImageBitmap;
  try {
    // The type is the bytes' own, so a file named wrongly still opens; a turned photo is turned upright.
    source = await createImageBitmap(file.slice(0, file.size, `image/${kind}`), { imageOrientation: 'from-image' });
  } catch {
    throw new PictureRefused('unreadable', UNREADABLE_LINE);
  }
  try {
    if (!source.width || !source.height) throw new PictureRefused('unreadable', UNREADABLE_LINE);
    const got = await encodeUnder(encoderOf(source), source.width, source.height).catch(() => null);
    if (!got) throw new PictureRefused('encode', NOT_ENCODED_LINE);
    return { blob: got.blob, type: got.blob.type, bytes: got.blob.size, width: got.w, height: got.h };
  } finally {
    source.close();
  }
}

let coloursKept = false;

/** This browser gives back the colours that were drawn. Asked until it once does: a person may allow it meanwhile. */
function keepsColours(): boolean {
  coloursKept ||= sameColours(() => {
    const c = canvasOf(16, 16);
    const g = c.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
    if (!g) return null;
    g.fillStyle = `rgb(${KNOWN.join()})`;
    g.fillRect(0, 0, 16, 16);
    return g.getImageData(0, 0, 16, 16).data;
  });
  return coloursKept;
}

export const KNOWN = [200, 100, 50] as const;

/**
 * Whether pixels drawn in the one known colour come back as it. Some browsers shift a value by a step or two,
 * which nobody sees; others hand back noise. A canvas that cannot be read says nothing here: the encoder will.
 */
export function sameColours(read: () => ArrayLike<number> | null): boolean {
  let px: ArrayLike<number> | null;
  try {
    px = read();
  } catch {
    return true;
  }
  if (!px) return true;
  for (let i = 0; i < px.length; i++) if (i % 4 !== 3 && Math.abs(px[i] - KNOWN[i % 4]) > 8) return false;
  return true;
}

/** A canvas off the page: an engine with no OffscreenCanvas (an older WebKit) has the page's own, never put on it. */
function canvasOf(w: number, h: number): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function encoderOf(source: ImageBitmap): Encode {
  return async (t, type) => {
    const c = canvasOf(t.w, t.h);
    const g = c.getContext('2d') as OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null;
    if (!g) return null;
    if (type === 'image/jpeg') {
      g.fillStyle = '#fff';
      g.fillRect(0, 0, t.w, t.h);
    }
    g.imageSmoothingQuality = 'high';
    g.drawImage(source, 0, 0, t.w, t.h);
    if ('convertToBlob' in c) return c.convertToBlob({ type, quality: t.quality });
    return new Promise((done) => c.toBlob(done, type, t.quality));
  };
}
