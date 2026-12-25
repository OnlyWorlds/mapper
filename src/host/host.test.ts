import { describe, expect, it } from 'vitest';
import { Api } from '../net/api';
import { PictureSaid } from '../view/picture';
import { findHost, followHost, pictureInFolder, readHost, type HostRead, type OwHost } from './host';
import { HOST_GONE, HOST_NONE, HOST_UNREADABLE, NOT_IN_FOLDER, NOT_SHOWN } from './words';

const bytes = (body: unknown) => new TextEncoder().encode(JSON.stringify(body));
const open = (name = 'Salt Coast') => ({ state: 'open', world: 'a', name, stamp: '1', files: [{ path: 'world.json', bytes: bytes({ id: 'w', name }) }] });
const hostOf = (answer: unknown): OwHost => ({ world: async () => answer as never, onLook: () => undefined });
const line = async (answer: unknown) => {
  const { read: r } = await readHost(hostOf(answer));
  return r.state === 'said' ? r.line : 'open';
};

describe('an app that holds the page', () => {
  it('is found by its two functions, and by nothing less', () => {
    const host = hostOf(null);
    expect(findHost({ owHost: host })).toBe(host);
    expect([findHost({}), findHost({ owHost: null }), findHost({ owHost: { world: () => 0 } })]).toEqual([null, null, null]);
  });

  it('its answer is checked before it is read, and each state has its line', async () => {
    expect(await line(open())).toBe('open');
    expect(await line({ state: 'none' })).toBe(HOST_NONE);
    expect(await line({ state: 'gone' })).toBe(HOST_GONE);
    for (const odd of [{ state: 'unreadable' }, null, 7, { state: 'open', files: 7 }, { ...open(), world: 3 }, { ...open(), files: [{ path: 'world.json', bytes: 'text' }] }]) expect(await line(odd)).toBe(HOST_UNREADABLE);
    expect(await line({ ...open(), files: [null, { path: 'sub/world.json', bytes: bytes({ id: 'w' }) }] })).toBe(HOST_GONE);
    expect(await readHost({ world: () => Promise.reject(new Error('no')), onLook: () => undefined })).toEqual({ read: { state: 'said', line: HOST_GONE }, files: null });
  });

  it('a slower earlier answer is never shown after a later one', async () => {
    const waiting: ((a: unknown) => void)[] = [];
    let look!: () => void;
    const shown: string[] = [];
    followHost({ world: () => new Promise((r) => waiting.push(r as never)), onLook: (cb) => (look = cb) }, async (r: HostRead) => void shown.push(r.state === 'said' ? r.line : 'open'));
    look();
    waiting[1]({ state: 'none' });
    await new Promise((r) => setTimeout(r, 5));
    waiting[0]({ state: 'gone' });
    await new Promise((r) => setTimeout(r, 5));
    expect(shown).toEqual([HOST_NONE]);
  });

  describe('a file another program holds, and a folder that could not be listed', () => {
    type Body = object | null;
    const answer = (files: Record<string, Body>, world = 'a', unlisted?: unknown) => ({ ...(unlisted === undefined ? {} : { unlisted }), state: 'open', world, name: 'x', stamp: String(Math.random()), files: Object.entries({ 'world.json': { id: 'w', name: 'Salt Coast' }, ...files }).map(([path, b]) => ({ path, bytes: b && bytes(b) })) });
    const M = 'elements/map/m.json';
    const isle = (name: string) => ({ [M]: { id: 'm', name } });
    /** What is shown after each answer: the world's name and its Maps', and how many files were not read; or the line. */
    const play = () => {
      const waiting: ((a: unknown) => void)[] = [];
      const shown: unknown[] = [];
      let look!: () => void;
      followHost({ world: () => new Promise((r) => waiting.push(r as never)), onLook: (cb) => (look = cb) }, async (r) => {
        if (r.state === 'said') return void shown.push(r.line);
        const api = new Api({ world: null, key: null, folder: r.folder });
        shown.push([(await api.world()).name, (await api.all('map', undefined)).map((m) => m.name), r.folder.unread, ...(r.unlisted ? [r.unlisted] : [])]);
      });
      const settle = () => new Promise((r) => setTimeout(r, 20));
      let asked = 0;
      return { waiting, look: () => look(), settle, shown, next: async (a: unknown) => {
        if (asked++) look();
        waiting.at(-1)!(a);
        await settle();
        return shown.at(-1);
      } };
    };

    it('is read as it last was, for as long as it is held, world.json too', async () => {
      const { next } = play();
      expect(await next(answer(isle('Isle')))).toEqual(['Salt Coast', ['Isle'], 0]);
      expect(await next(answer({ [M]: null }))).toEqual(['Salt Coast', ['Isle'], 0]);
      expect(await next(answer({ [M]: null, 'world.json': null }))).toEqual(['Salt Coast', ['Isle'], 0]);
      expect(await next(answer(isle('Isle, new')))).toEqual(['Salt Coast', ['Isle, new'], 0]);
    });

    it('never read before, it could not be read, and is counted', async () => {
      const { next } = play();
      expect(await next(answer({ [M]: null }))).toEqual(['Salt Coast', [], 1]);
      expect(await next(answer({ [M]: null }))).toEqual(['Salt Coast', [], 1]);
      expect(await next(answer({ 'world.json': null }, 'b'))).toBe(HOST_UNREADABLE);
    });

    it('no longer named, it is gone, and what it was is forgotten', async () => {
      const { next } = play();
      await next(answer(isle('Isle')));
      expect(await next(answer({}))).toEqual(['Salt Coast', [], 0]);
      expect(await next(answer({ [M]: null }))).toEqual(['Salt Coast', [], 1]);
    });

    it('in another world, or after an answer that is no world, it was never read', async () => {
      const { next } = play();
      await next(answer(isle('Isle')));
      expect(await next(answer({ [M]: null }, 'b'))).toEqual(['Salt Coast', [], 1]);
      await next(answer(isle('Isle')));
      expect(await next({ state: 'none' })).toBe(HOST_NONE);
      expect(await next(answer({ [M]: null }))).toEqual(['Salt Coast', [], 1]);
    });

    it('an older answer that comes late is not what it is read as', async () => {
      const p = play();
      await p.next(answer(isle('First')));
      p.look();
      p.look();
      p.waiting[2](answer(isle('Newest')));
      await p.settle();
      p.waiting[1](answer(isle('Older, late')));
      await p.settle();
      expect(await p.next(answer({ [M]: null }))).toEqual(['Salt Coast', ['Newest'], 0]);
    });

    const N = 'elements/map/n.json';
    const two = { ...isle('Isle'), [N]: { id: 'n', name: 'Ness' } };
    const MAPS = ['elements/map'];

    it('a folder not listed keeps what it had, answer after answer; listed again, a file it lacks is gone', async () => {
      const { next } = play();
      await next(answer(two));
      expect(await next(answer({}, 'a', MAPS))).toEqual(['Salt Coast', ['Isle', 'Ness'], 0]);
      expect(await next(answer({}, 'a', MAPS))).toEqual(['Salt Coast', ['Isle', 'Ness'], 0]);
      expect(await next(answer(isle('Isle')))).toEqual(['Salt Coast', ['Isle'], 0]);
      expect(await next(answer({}, 'a', MAPS))).toEqual(['Salt Coast', ['Isle'], 0]);
    });

    it('with nothing kept of it and no file named, it is counted, once', async () => {
      const { next } = play();
      expect(await next(answer({}, 'a', [...MAPS, 'spatial/pin', 'spatial/pin']))).toEqual(['Salt Coast', [], 0, 2]);
      expect(await next(answer(isle('Isle'), 'a', [...MAPS, 'spatial/pin']))).toEqual(['Salt Coast', ['Isle'], 0, 1]);
      expect(await next(answer({}, 'a', [...MAPS, 'spatial/pin']))).toEqual(['Salt Coast', ['Isle'], 0, 1]);
    });

    it('a file that is named is taken as it is given', async () => {
      const { next } = play();
      await next(answer(two));
      expect(await next(answer(isle('Isle, new'), 'a', MAPS))).toEqual(['Salt Coast', ['Isle, new', 'Ness'], 0]);
    });

    it('its path covers what is under it at any depth, and no neighbour of a longer name', async () => {
      const { next } = play();
      await next(answer(two));
      expect(await next(answer({}, 'a', ['elements']))).toEqual(['Salt Coast', ['Isle', 'Ness'], 0]);
      expect(await next(answer({}, 'a', ['elements/ma']))).toEqual(['Salt Coast', [], 0, 1]);
    });

    it('nothing is kept of it for another world, nor past an answer that is no world', async () => {
      const { next } = play();
      await next(answer(two));
      expect(await next(answer({}, 'b', MAPS))).toEqual(['Salt Coast', [], 0, 1]);
      await next(answer(two));
      await next({ state: 'gone' });
      expect(await next(answer({}, 'a', MAPS))).toEqual(['Salt Coast', [], 0, 1]);
    });

    it('a list of another shape is none, and an entry that is no word is passed over', async () => {
      const { next } = play();
      for (const odd of ['elements/map', 7, null, { 0: 'elements/map', length: 1 }]) {
        await next(answer(two));
        expect(await next(answer({}, 'a', odd))).toEqual(['Salt Coast', [], 0]);
      }
      await next(answer(two));
      expect(await next(answer({}, 'a', [7, null, ['elements/map']]))).toEqual(['Salt Coast', [], 0]);
    });
  });

  it('a Map’s picture comes with its size, or as what the page says in its place', async () => {
    const asked: string[][] = [];
    const of = (answer: unknown): OwHost => ({ ...hostOf(null), picture: async (...a) => (asked.push(a), answer as never) });
    const got = await pictureInFolder(of({ state: 'ok', type: 'image/png', w: 3, h: 2, bytes: new Uint8Array([1, 2]) }), 'a', 'm');
    expect([got.w, got.h, got.blob.type, got.blob.size, asked]).toEqual([3, 2, 'image/png', 2, [['a', 'm']]]);
    const said = (h: OwHost) => pictureInFolder(h, 'a', 'm').then(() => null, (e: PictureSaid) => [e.words, e.again]);
    expect(await said(of({ state: 'refused' }))).toEqual([NOT_SHOWN, false]);
    for (const a of [{ state: 'gone' }, { state: 'none' }, null, { state: 'ok', type: 'image/png', w: 0, h: 2, bytes: new Uint8Array() }]) expect(await said(of(a))).toEqual([NOT_IN_FOLDER, true]);
    expect(await said(hostOf(null))).toEqual([NOT_SHOWN, false]);
  });
});
