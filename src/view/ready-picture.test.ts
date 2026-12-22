import { describe, expect, it } from 'vitest';
import { encodeUnder, fitSide, NOT_A_PICTURE_LINE, pictureKind, readyPicture, tries, type Encode } from './ready-picture';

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
  it('none under the limit, or none made: null', async () => {
    expect(await encodeUnder(async (_t, type) => blob(100, type), 1000, 1000, 100)).toBeNull();
    expect(await encodeUnder(async () => null, 1000, 1000)).toBeNull();
  });
});
