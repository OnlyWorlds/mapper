import { describe, expect, it } from 'vitest';
import { PictureSaid } from '../view/picture';
import { findHost, followHost, pictureInFolder, readHost, type HostRead, type OwHost } from './host';
import { HOST_GONE, HOST_NONE, HOST_UNREADABLE, NOT_IN_FOLDER, NOT_SHOWN } from './words';

const bytes = (body: unknown) => new TextEncoder().encode(JSON.stringify(body));
const open = (name = 'Salt Coast') => ({ state: 'open', world: 'a', name, stamp: '1', files: [{ path: 'world.json', bytes: bytes({ id: 'w', name }) }] });
const hostOf = (answer: unknown): OwHost => ({ world: async () => answer as never, onLook: () => undefined });
const line = async (answer: unknown) => {
  const r = await readHost(hostOf(answer));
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
    expect(await readHost({ world: () => Promise.reject(new Error('no')), onLook: () => undefined })).toEqual({ state: 'said', line: HOST_GONE });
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
