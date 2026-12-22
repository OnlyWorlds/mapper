import { describe, expect, it } from 'vitest';
import { keelFetch, playedKeel } from '../../walk/keel.mjs';
import { ReadQueue } from './api';
import { DraftStore } from './drafts';
import { newDraft } from '../core/draft';
import { LostAnswer, UPLOAD_LIMIT_MS, WriteClient } from './write';

const W = '0195e000-0000-7000-8000-000000000001';
const KEY = 'ow_w_owner000000000000000000000000';
const BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]).buffer;
const PICTURE = new Blob([BYTES], { type: 'image/jpeg' });

function setup(uploadMs: number, uploadTimeoutMs?: number) {
  const keel = playedKeel({ worlds: [{ id: W, owner: 'acc', rows: {} }], keys: { [KEY]: { world: W, scope: 'write', kind: 'owner', role: 'owner', account: 'acc' } } });
  const answer = keelFetch(keel);
  const slow = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes('/v1/upload')) {
      await new Promise<void>((ok, no) => {
        const t = setTimeout(ok, uploadMs);
        init?.signal?.addEventListener('abort', () => (clearTimeout(t), no(init.signal!.reason)));
      });
    }
    return answer(input, init);
  }) as typeof fetch;
  return { keel, client: new WriteClient({ key: KEY, pin: null, queue: new ReadQueue(), fetch: slow, timeoutMs: 40, uploadTimeoutMs }) };
}

describe('a picture’s upload', () => {
  it('has five minutes of its own, past the limit of the other writes', async () => {
    expect(UPLOAD_LIMIT_MS).toBe(300_000);
    const { keel, client } = setup(150);
    const t = await client.ticket();
    expect((await client.upload(BYTES, `${t.prefix}a.jpg`, t)).url).toBe(`https://media.onlyworlds.com/u/${W}/a.jpg`);
    expect(keel.media.get(`u/${W}/a.jpg`)).toMatchObject({ bytes: 6, type: 'image/jpeg' });
  });

  it('past its own limit it is a lost answer, never a refusal', async () => {
    const { client } = setup(500, 30);
    const t = await client.ticket();
    await expect(client.upload(BYTES, `${t.prefix}a.jpg`, t)).rejects.toBeInstanceOf(LostAnswer);
  });

  it('holds no other request up: a read asked meanwhile is answered first', async () => {
    const { client } = setup(150);
    const t = await client.ticket();
    const order: string[] = [];
    await Promise.all([client.upload(BYTES, `${t.prefix}a.jpg`, t).then(() => order.push('upload')), client.list('map', {}).then(() => order.push('read'))]);
    expect(order).toEqual(['read', 'upload']);
  });
});

it('a list is read to its last page', async () => {
  const rows = Array.from({ length: 2300 }, (_, i) => ({ id: `r${i}` }));
  const keel = playedKeel({ worlds: [{ id: W, owner: 'acc', rows: { pin: rows } }], keys: { [KEY]: { world: W, scope: 'write', kind: 'owner', role: 'owner', account: 'acc' } } });
  const client = new WriteClient({ key: KEY, pin: null, queue: new ReadQueue(), fetch: keelFetch(keel) });
  expect((await client.list('pin', {})).length).toBe(2300);
  expect((await client.byIds('pin', rows.slice(0, 450).map((r) => r.id))).length).toBe(450);
  expect(keel.log).toHaveLength(3 + 3);
});

describe('a store the browser refuses', () => {
  const d = newDraft({ name: 'x', picture: { width: 1, height: 1, type: 'image/webp', bytes: 1 } });
  const failing = (name: string) => ({ open: () => {
    const req = { error: new DOMException('no', name) } as unknown as IDBOpenDBRequest;
    queueMicrotask(() => req.onerror?.(new Event('error')));
    return req;
  } }) as unknown as IDBFactory;
  it('is said in words on every call, never thrown and never passed over', async () => {
    const s = new DraftStore(() => undefined);
    for (const a of [await s.create(d, PICTURE), await s.put(d), await s.list(), await s.read(d.id), await s.delete(d.id)]) expect(a).toMatchObject({ ok: false, why: 'refused', words: expect.stringContaining('did not let') });
    expect(await new DraftStore(() => failing('QuotaExceededError')).put(d)).toMatchObject({ ok: false, why: 'full', words: expect.stringContaining('no room') });
  });
});
