import { describe, expect, it } from 'vitest';
import { id } from '../core/fixture';
import { fileUrl, pickPicture, readMap } from '../core/kinds';
import { build, GraphCache } from '../core/scene';
import type { Row } from '../core/types';
import { Api, failureWords, ReadFailure } from '../net/api';
import { Folder, type FolderFile } from './folder';

const W = '11111111-1111-7111-8111-111111111111';
const file = (path: string, body: unknown): FolderFile => ({ path, bytes: new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body)) });
const world = file('world.json', { id: W, name: 'Salt Coast' });
const open = async (...files: FolderFile[]) => (await Folder.open([world, ...files]))!;
const mapsOf = async (...files: FolderFile[]) => new Api({ world: null, key: null, folder: await open(...files) }).all('map', undefined);
const keys = (maps: Row[]) => Object.fromEntries(maps.map((m) => [m.id, readMap(m, maps).pictureFile]));

describe('a world’s folder', () => {
  it('reads the picture of a Map from the file the Map was served from, never from its copy', async () => {
    const maps = await mapsOf(
      file('elements/map/a.json', { id: id(1), name: 'A', image_media_id: 'in-elements' }),
      file('spatial/map/b.json', { id: id(2), name: 'B', image_media_id: 'in-spatial' }),
      file('spatial/map/a.json', { id: id(1), name: 'A, the copy', image_media_id: 'the-copy' }),
      file('elements/map/c.json', { id: id(3), name: 'C' }),
      file('spatial/map/c.json', { id: id(3), name: 'C, the copy', image_media_id: 'the-copy' }),
      // A Map by its own word, wherever it lies.
      file('elements/location/d.json', { id: id(4), type: 'map', name: 'D', image_media_id: 'by-its-type' }),
    );
    expect(keys(maps)).toEqual({ [id(1)]: 'in-elements', [id(2)]: 'in-spatial', [id(3)]: null, [id(4)]: 'by-its-type' });
  });

  it('takes no key that is no word', async () => {
    expect(keys(await mapsOf(file('elements/map/a.json', { id: id(1), image_media_id: 7 }), file('elements/map/b.json', { id: id(2), image_media_id: ' ' })))).toEqual({ [id(1)]: null, [id(2)]: null });
  });

  it('a row off the web with a key of the same spelling is no picture Map', () => {
    const row = JSON.parse('{"id":"m","name":"M","image_media_id":"x","Symbol(the file of a Map’s picture)":"x","pictureFile":"x"}') as Row;
    expect(readMap(row, [row])).toMatchObject({ kind: 'plan', picture: null, pictureFile: null });
  });

  it('a Map with a file and no address is a picture Map in every reading', async () => {
    const maps = await mapsOf(
      file('elements/map/a.json', { id: id(1), name: 'A', image_media_id: 'k' }),
      file('elements/map/l.json', { id: id(2), name: 'L', width: 50, height: 50, x_layout: { method: 'm', settings: { ground: { map: id(3) } } } }),
      file('elements/map/g.json', { id: id(3), name: 'G', width: 40, height: 30, image_media_id: 'g' }),
    );
    const of = (n: number) => readMap(maps.find((m) => m.id === id(n))!, maps);
    expect(of(1)).toMatchObject({ kind: 'picture', words: 'a picture', picture: fileUrl(id(1), 'k'), pictureRefused: false });
    const scene = (n: number, ground: number | null, pictureSize: { w: number; h: number } | null) =>
      build({ slice: { mapId: id(n), groundId: ground === null ? null : id(ground), maps, pins: [], markers: [], zones: [], bodies: [], pinned: [] }, reading: of(n), ground: ground ? of(ground) : null, rung: 'owner', complete: true, pictureSize, versionOf: () => 0 }, new GraphCache());
    expect(scene(1, null, { w: 640, h: 480 }).frame).toEqual({ w: 640, h: 480, from: 'picture' });
    expect(scene(2, 3, null).items.filter((i) => i.kind === 'picture')).toMatchObject([{ url: fileUrl(id(3), 'g'), rect: [0, 0, 40, 30] }]);
  });

  it('no world to read is null; a file that does not read is counted, and a second file of one id is not', async () => {
    expect(await Folder.open([file('world.json', '{')])).toBeNull();
    expect(await Folder.open([file('world.json', { name: 'no id' })])).toBeNull();
    const f = await open(file('elements/map/a.json', { id: id(1) }), file('spatial/map/a.json', { id: id(1) }), file('elements/pin/x.json', '{'), file('elements/pin/y.json', { name: 'no id' }));
    expect([f.served('map'), f.served('pin'), f.unread]).toEqual([1, 0, 2]);
  });
});

describe('which picture a Map is drawn on', () => {
  const row = async (image_url: string | undefined, image_media_id?: string) => (await mapsOf(file('elements/map/a.json', { id: id(1), image_url, image_media_id })))[0];
  const HTTPS = 'https://media.example/a.webp';
  const HTTP = 'http://media.example/a.webp';
  it('its address, else its file; an address that is not a secure one is never the one', async () => {
    const f = fileUrl(id(1), 'k');
    expect(pickPicture(await row(HTTPS))).toEqual({ picture: HTTPS, pictureRefused: false, pictureFile: null, fileForUnsafe: false });
    expect(pickPicture(await row(HTTPS, 'k'))).toEqual({ picture: HTTPS, pictureRefused: false, pictureFile: 'k', fileForUnsafe: false });
    expect(pickPicture(await row(HTTP))).toEqual({ picture: null, pictureRefused: true, pictureFile: null, fileForUnsafe: false });
    expect(pickPicture(await row(HTTP, 'k'))).toEqual({ picture: f, pictureRefused: false, pictureFile: 'k', fileForUnsafe: true });
    expect(pickPicture(await row(' '))).toEqual({ picture: null, pictureRefused: false, pictureFile: null, fileForUnsafe: false });
    expect(pickPicture(await row(' ', 'k'))).toEqual({ picture: f, pictureRefused: false, pictureFile: 'k', fileForUnsafe: false });
  });
});

describe('the reads of a folder', () => {
  const pin = (n: number, map: string, el: string) => file(`spatial/pin/${n}.json`, { id: id(n), map, element_type: 'character', element_id: el });
  it('answer as the owner is served, hidden elements with their mark, and a list by ids whatever the ids look like', async () => {
    const folder = await open(file('elements/character/a.json', { id: 'by-hand', name: 'Ada', hidden: true }), file('elements/character/b.json', { id: id(5), name: 'Ben' }), pin(9, id(1), 'by-hand'));
    const api = new Api({ world: null, key: null, folder });
    expect((await api.world()).name).toBe('Salt Coast');
    expect(await api.byIds('character', ['by-hand', 'nobody'])).toMatchObject([{ id: 'by-hand', name: 'Ada', hidden: true }]);
    expect((await api.all('pin', undefined)).map((p) => p.element_id)).toEqual(['by-hand']);
  });

  it('ask the web for nothing', async () => {
    const real = globalThis.fetch;
    let asked = 0;
    globalThis.fetch = (async () => (asked++, new Response('{}'))) as typeof fetch;
    try {
      const api = new Api({ world: null, key: null, folder: await open() });
      await api.world();
      await api.all('character', undefined);
    } finally {
      globalThis.fetch = real;
    }
    expect(asked).toBe(0);
  });

  it('that fail never speak of a connection or of the server', async () => {
    const api = new Api({ world: null, key: null, folder: await open() });
    const err = (await api.backlinks('zone', id(1)).catch((e) => e)) as ReadFailure;
    expect([err.kind, failureWords(err, 'links')]).toEqual(['folder', 'The links could not be read from this folder.']);
    const broken = Object.assign(Object.create(Folder.prototype), { fetch: Object.assign(async () => { throw new TypeError('Failed to fetch'); }, { [Symbol.for('@onlyworlds/sdk/local-fetch')]: true }) }) as Folder;
    const lost = (await new Api({ world: null, key: null, folder: broken }).world().catch((e) => e)) as ReadFailure;
    expect(failureWords(lost, 'world')).toBe('The world could not be read from this folder.');
  });

  it('stop with their page: nothing is answered after', async () => {
    const api = new Api({ world: null, key: null, folder: await open() });
    const ctl = new AbortController();
    const read = api.all('map', undefined, undefined, undefined, ctl.signal).catch((e: ReadFailure) => e.kind);
    await Promise.resolve();
    ctl.abort();
    expect(await read).toBe('stopped');
    api.close();
    expect(await api.world().catch((e: ReadFailure) => e.kind)).toBe('stopped');
  });
});
