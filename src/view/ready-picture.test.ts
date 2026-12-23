import { describe, expect, it } from 'vitest';
import { encodeUnder, fitSide, KNOWN, NOT_A_PICTURE_LINE, PICTURE_PIXELS, pictureKind, pictureSize, readyPicture, sameColours, TOO_LARGE_LINE, tries, type Encode } from './ready-picture';

const bytes = (...b: (number | string)[]) => new Uint8Array(b.flatMap((x) => (typeof x === 'string' ? [...x].map((c) => c.charCodeAt(0)) : [x])));

describe('what a file is, by its bytes', () => {
  it('PNG, JPEG, WebP and AVIF', () => {
    expect(pictureKind(bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0))).toBe('png');
    expect(pictureKind(bytes(0xff, 0xd8, 0xff, 0xe1))).toBe('jpeg');
    expect(pictureKind(bytes('RIFF', 1, 2, 3, 4, 'WEBPVP8 '))).toBe('webp');
    expect(pictureKind(bytes(0, 0, 0, 28, 'ftypavif'))).toBe('avif');
  });
  it('nothing else, whatever it is called', async () => {
    for (const b of [bytes('GIF89a', 0, 0, 0, 0, 0, 0), bytes('<svg xmlns="'), bytes('RIFF', 1, 2, 3, 4, 'WAVE'), bytes(0, 0, 0, 28, 'ftypheic'), bytes()]) {
      expect(pictureKind(b)).toBeNull();
      await expect(readyPicture(new Blob([b], { type: 'image/png' }))).rejects.toMatchObject({ why: 'type', message: NOT_A_PICTURE_LINE });
    }
  });
});

describe('its size as the file says it, before it is unfolded', () => {
  const u32 = (n: number) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const u16 = (n: number) => [n >> 8, n & 255];
  const PNG = (w: number, h: number) => bytes(0x89, 'PNG', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 'IHDR', ...u32(w), ...u32(h), 8, 2, 0, 0, 0);
  const sof = (m: number, w: number, h: number) => [0xff, m, 0, 11, 8, ...u16(h), ...u16(w), 1, 1, 0x11, 0];
  it('is read from each kind’s header', () => {
    expect(pictureSize(PNG(30000, 20000), 'png')).toEqual({ w: 30000, h: 20000 });
    expect(pictureSize(bytes('RIFF', 0, 0, 0, 0, 'WEBPVP8X', 10, 0, 0, 0, 0, 0, 0, 0, 0x2f, 0x75, 0, 0x1f, 0x4e, 0), 'webp')).toEqual({ w: 30000, h: 20000 });
    expect(pictureSize(bytes('RIFF', 0, 0, 0, 0, 'WEBPVP8 ', 0, 0, 0, 0, 0, 0, 0, 0x9d, 1, 0x2a, 0x40, 1, 0xf0, 0), 'webp')).toEqual({ w: 320, h: 240 });
    const l = 319 | (239 << 14);
    expect(pictureSize(bytes('RIFF', 0, 0, 0, 0, 'WEBPVP8L', 0, 0, 0, 0, 0x2f, l & 255, (l >> 8) & 255, (l >> 16) & 255, l >>> 24, 0, 0, 0, 0, 0), 'webp')).toEqual({ w: 320, h: 240 });
    // The camera's own small picture lies inside its block, and is passed over.
    const inside = sof(0xc0, 160, 120);
    expect(pictureSize(bytes(0xff, 0xd8, 0xff, 0xe1, ...u16(2 + inside.length), ...inside, 0xff, 0xc4, 0, 3, 0, ...sof(0xc2, 4000, 3000)), 'jpeg')).toEqual({ w: 4000, h: 3000 });
    const ispe = (w: number, h: number) => [0, 0, 0, 20, 'ispe', 0, 0, 0, 0, ...u32(w), ...u32(h)];
    expect(pictureSize(bytes(0, 0, 0, 28, 'ftypavif', 'iiis', ...ispe(512, 512), ...ispe(9000, 7000)), 'avif')).toEqual({ w: 9000, h: 7000 });
    for (const k of ['png', 'webp', 'jpeg', 'avif'] as const) expect(pictureSize(bytes(1, 2, 3), k)).toBeNull();
  });
  it('past 150 megapixels it is refused with nothing decoded; a large map and a phone’s photo go on', async () => {
    expect(PICTURE_PIXELS).toBe(150_000_000);
    for (const [w, h] of [[12288, 8192], [12000, 9000]]) await expect(readyPicture(new Blob([PNG(w, h)]))).rejects.not.toMatchObject({ why: 'large' });
    await expect(readyPicture(new Blob([PNG(10000, PICTURE_PIXELS / 10000 + 1)]))).rejects.toMatchObject({ why: 'large', message: TOO_LARGE_LINE });
    // Here there is no canvas and no decoder at all: anything else is the decoder's word.
    await expect(readyPicture(new Blob([PNG(10000, PICTURE_PIXELS / 10000)]))).rejects.not.toMatchObject({ why: 'large' });
  });
});

it('a browser that hands back other colours than were drawn is found out; one that shifts them by a step is not', () => {
  const px = (f: (v: number, i: number) => number) => () => Array.from({ length: 1024 }, (_, i) => (i % 4 === 3 ? 255 : f(KNOWN[i % 4], i)));
  expect(sameColours(px((v) => v))).toBe(true);
  expect(sameColours(px((v, i) => v + (i % 3) - 1))).toBe(true);
  expect(sameColours(px((_v, i) => (i * 97) % 256))).toBe(false);
  // One pixel is enough.
  expect(sameColours(px((v, i) => (i === 500 ? 255 : v)))).toBe(false);
  expect(sameColours(() => null)).toBe(true);
  expect(sameColours(() => { throw new Error('no'); })).toBe(true);
});

describe('its size', () => {
  it('is at most 8192 on the longest side, its form kept, and never made larger', () => {
    expect(fitSide(9000, 4500)).toEqual({ w: 8192, h: 4096 });
    expect(fitSide(300, 9000)).toEqual({ w: 273, h: 8192 });
    expect(fitSide(8192, 10)).toEqual({ w: 8192, h: 10 });
    expect(fitSide(100, 50)).toEqual({ w: 100, h: 50 });
    expect(fitSide(20000, 1)).toEqual({ w: 8192, h: 1 });
  });
  it('is tried at 0.9 first; the quality steps down before the size does', () => {
    const t = [...tries(9000, 4500)];
    expect(t[0]).toEqual({ w: 8192, h: 4096, quality: 0.9 });
    const firstSmaller = t.findIndex((x) => x.w < 8192);
    expect(t.slice(0, firstSmaller).map((x) => x.quality)).toEqual([0.9, 0.8, 0.7, 0.6]);
    for (let i = firstSmaller; i < t.length; i++) expect(t[i].w).toBeLessThan(t[i - 1].w);
  });
});

describe('encoding', () => {
  const blob = (size: number, type: string) => new Blob([new Uint8Array(size)], { type });
  it('the first try under the limit is taken, and its size is the one said', async () => {
    const asked: string[] = [];
    const encode: Encode = async (t, type) => (asked.push(`${t.w}@${t.quality}`), blob(Math.round(t.w * t.quality), type));
    expect(await encodeUnder(encode, 1000, 500, 750)).toMatchObject({ w: 1000, h: 500, blob: { size: 700, type: 'image/webp' } });
    expect(asked).toEqual(['1000@0.9', '1000@0.8', '1000@0.7']);
    expect(await encodeUnder(encode, 1000, 500, 500)).toMatchObject({ w: 800, h: 400 });
  });
  it('an engine that makes no WebP is asked for a JPEG, never left with what it made instead', async () => {
    const asked: string[] = [];
    const encode: Encode = async (_t, type) => (asked.push(type), blob(10, type === 'image/webp' ? 'image/png' : type));
    expect((await encodeUnder(encode, 100, 100))!.blob.type).toBe('image/jpeg');
    expect(asked).toEqual(['image/webp', 'image/jpeg']);
  });
  it('a size the engine makes nothing at is left at once, and the next starts at the best quality', async () => {
    const asked: string[] = [];
    const encode: Encode = async (t, type) => (asked.push(`${t.w}@${t.quality}`), t.w > 700 ? null : blob(Math.round(t.w * t.quality), type));
    expect(await encodeUnder(encode, 1000, 500)).toMatchObject({ w: 640, h: 320 });
    expect(asked).toEqual(['1000@0.9', '800@0.9', '640@0.9']);
  });
  it('none under the limit, or none made: null', async () => {
    expect(await encodeUnder(async (_t, type) => blob(100, type), 1000, 1000, 100)).toBeNull();
    expect(await encodeUnder(async () => null, 1000, 1000)).toBeNull();
  });
});
