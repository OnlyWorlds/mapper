// A picture on a page an app holds, with an engine played: which road it is read by, and what is said of it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FILE_FOR_WEB, NOT_IN_FOLDER, NOT_SHOWN, WEB_OFFLINE, WEB_UNREACHED } from '../host/words';
import { Picture, PictureSaid, type AppPicture, type HeldPicture } from './picture';

const URL_ = 'https://media.example/a.png';
let asked: string[] = [];
/** How an address answers: with leave for its pixels, without it, not at all, or never. */
let web: 'cors' | 'plain' | 'none' | 'never' = 'cors';
let online = true;
/** The size the engine decodes a held picture to. */
let real = { w: 40, h: 20 };

class PlayedImage {
  crossOrigin: string | null = null;
  naturalWidth = 80;
  naturalHeight = 60;
  onload: () => void = () => undefined;
  onerror: () => void = () => undefined;
  set src(url: string) {
    asked.push(`${this.crossOrigin ?? 'plain'} ${url}`);
    if (web !== 'never') queueMicrotask(() => (web === 'cors' || (web === 'plain' && !this.crossOrigin) ? this.onload() : this.onerror()));
  }
}

beforeEach(() => {
  asked = [];
  web = 'cors';
  online = true;
  real = { w: 40, h: 20 };
  vi.stubGlobal('Image', PlayedImage);
  vi.stubGlobal('navigator', { get onLine() { return online; } });
  vi.stubGlobal('fetch', () => { asked.push('fetch'); return Promise.reject(new Error('refused')); });
  vi.stubGlobal('createImageBitmap', async (_: unknown, o: { resizeWidth: number; resizeHeight?: number }) => ({ width: o.resizeWidth, height: o.resizeHeight ?? Math.ceil((o.resizeWidth * real.h) / real.w), close() {} }));
});
afterEach(() => vi.unstubAllGlobals());

const held = (type = 'image/png', w = 40, h = 20): HeldPicture => ({ blob: new Blob(['x'], { type }), w, h });
const app = (address: string | null, ask: (() => Promise<HeldPicture>) | null, more: Partial<AppPicture> = {}): AppPicture => ({ address, file: ask && { key: 'k', ask: () => (asked.push('file'), ask()) }, turn: (go) => go(), ...more });
async function load(a: AppPicture, limit = 1000): Promise<Picture> {
  const p = new Picture(a.address ?? 'folder:m/k', () => undefined, undefined, limit, null, a);
  await p.load();
  return p;
}

describe('a picture on a page an app holds', () => {
  it('its address is read as an image, with leave to use its pixels in 3D first, never by fetch', async () => {
    const p = await load(app(URL_, async () => held()));
    expect([p.state, p.plain, p.natural, p.said, asked]).toEqual(['ready', false, { w: 80, h: 60 }, null, [`anonymous ${URL_}`]]);
    web = 'plain';
    asked = [];
    const q = await load(app(URL_, null));
    expect([q.state, q.plain, asked]).toEqual(['ready', true, [`anonymous ${URL_}`, `plain ${URL_}`]]);
  });

  it('where the address cannot be reached the file is drawn, and said', async () => {
    web = 'none';
    const p = await load(app(URL_, async () => held()));
    expect([p.state, p.plain, p.natural, p.said, asked.at(-1)]).toEqual(['ready', false, { w: 40, h: 20 }, FILE_FOR_WEB, 'file']);
  });

  it('with neither, the line is the web’s: no connection at all, or this picture alone out of reach', async () => {
    web = 'none';
    const p = await load(app(URL_, null));
    expect([p.state, p.said, p.again]).toEqual(['failed', WEB_UNREACHED, true]);
    online = false;
    expect((await load(app(URL_, () => Promise.reject(new PictureSaid(NOT_IN_FOLDER, true))))).said).toBe(WEB_OFFLINE);
  });

  it('a file alone asks the web for nothing, and what the app says of it is what is said', async () => {
    const p = await load(app(null, async () => held()));
    expect([p.state, p.isHeld, p.said, asked]).toEqual(['ready', true, null, ['file']]);
    const q = await load(app(null, () => Promise.reject(new PictureSaid(NOT_SHOWN, false))));
    expect([q.state, q.said, q.again]).toEqual(['failed', NOT_SHOWN, false]);
    vi.stubGlobal('createImageBitmap', () => Promise.reject(new Error('no picture')));
    expect((await load(app(null, async () => held()))).said).toBe(NOT_SHOWN);
  });

  it('a photo that lies on its side is measured as it is drawn', async () => {
    real = { w: 20, h: 40 };
    expect((await load(app(null, async () => held('image/jpeg', 40, 20)))).natural).toEqual({ w: 20, h: 40 });
    expect((await load(app(null, async () => held('image/jpeg', 20, 40)))).natural).toEqual({ w: 20, h: 40 });
  });

  it('let go, it gives up its turn at once', async () => {
    web = 'never';
    let over = false;
    const p = new Picture(URL_, () => undefined, undefined, 60_000, null, app(URL_, null, { turn: (go) => go().finally(() => (over = true)) }));
    const done = p.load();
    p.close();
    await done;
    expect(over).toBe(true);
  });

  it('another file, or one that failed, is read again; the same is not', async () => {
    const p = await load(app(null, async () => held()));
    const now = (key: string): AppPicture => ({ ...app(null, async () => held()), file: { key, ask: async () => held() } });
    expect([p.isOld(now('k')), p.isOld(now('other'))]).toEqual([false, true]);
    web = 'none';
    expect((await load(app(URL_, null))).isOld(app(URL_, null))).toBe(true);
  });
});
