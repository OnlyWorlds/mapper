// A person's own picture made ready to be a map: decoded from its Blob by `createImageBitmap` (never by
// an address: the page's policy refuses to fetch a `blob:` one, and WebKit will not draw one), drawn once
// onto a canvas and encoded anew. What is kept, and later sent, is that new picture: the file's camera,
// place and author data were never pixels, so none of it is in there. Its size is the map's size.
//
// WebP at 0.9, the longest side at most 8192. Over the limit in bytes, the quality steps down first and
// the size only after it. An engine that cannot encode WebP answers another type; then it is a JPEG,
// on white, since a JPEG holds no transparency.

/** The longest side a map's picture is kept at. */
export const PICTURE_SIDE = 8192;
export const PICTURE_QUALITY = 0.9;
/** The upload takes 15 MiB; the picture is kept under 15 MB. */
export const PICTURE_BYTES = 15_000_000;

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

/** What is tried, in order, for a picture of this size: full size at each quality, then smaller at the lowest. */
export function* tries(w: number, h: number): Generator<Try> {
  const full = fitSide(w, h);
  for (const quality of QUALITIES) yield { ...full, quality };
  for (let side = Math.max(full.w, full.h) * SHRINK; side >= 256; side *= SHRINK) yield { ...fitSide(full.w, full.h, Math.round(side)), quality: QUALITIES[QUALITIES.length - 1] };
}

/** Encodes the picture at a size and quality as a type; the answer's own type says what the engine made. */
export type Encode = (t: Try, type: 'image/webp' | 'image/jpeg') => Promise<Blob | null>;

/** The first try that is under the limit, as WebP, or as JPEG where the engine makes no WebP. Null: none was. */
export async function encodeUnder(encode: Encode, w: number, h: number, limit = PICTURE_BYTES): Promise<{ blob: Blob; w: number; h: number } | null> {
  let type: 'image/webp' | 'image/jpeg' = 'image/webp';
  for (const t of tries(w, h)) {
    let blob = await encode(t, type);
    if (blob && blob.type !== type && type === 'image/webp') {
      type = 'image/jpeg';
      blob = await encode(t, type);
    }
    if (blob && blob.type === type && blob.size > 0 && blob.size < limit) return { blob, w: t.w, h: t.h };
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
    readonly why: 'type' | 'unreadable' | 'encode',
    message: string,
  ) {
    super(message);
  }
}

export const NOT_A_PICTURE_LINE = 'This file is not a picture the mapper can use. Choose a PNG, JPEG, WebP or AVIF picture.';
export const UNREADABLE_LINE = 'This picture could not be opened. It may be damaged, or too large for this browser.';
export const NOT_ENCODED_LINE = 'This browser could not make the picture ready. Try a smaller one.';

export async function readyPicture(file: Blob): Promise<ReadyPicture> {
  let kind: PictureKind | null;
  try {
    kind = pictureKind(new Uint8Array(await file.slice(0, 16).arrayBuffer()));
  } catch {
    throw new PictureRefused('unreadable', UNREADABLE_LINE);
  }
  if (!kind) throw new PictureRefused('type', NOT_A_PICTURE_LINE);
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
