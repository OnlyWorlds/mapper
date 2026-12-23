// The played server's answers to a batch and to a picture's tickets, held to the rules the real ones have.
import { describe, expect, it } from 'vitest';
import { keelFetch, playedKeel } from '../../walk/keel.mjs';

const W = 'w1';
const KEY = 'ow_w_owner000000000000000000000000';
const READ = 'ow_r_reader00000000000000000000000';
const MINE = 'ow_w_member00000000000000000000000';
const API = 'https://www.onlyworlds.com/api/v2';
type Slot = { status: number; id: string | null; error?: { code: string; message: string; param?: string } } & Record<string, unknown>;

function setup() {
  const keel = playedKeel({
    worlds: [{ id: W, owner: 'acc', pin: '1', members: { ben: { role: 'co_builder' } }, rows: { map: [{ id: 'm1', name: 'Old' }], character: [{ id: 'c1', name: 'Ada' }] } }, { id: 'w2', owner: 'zed', rows: { zone: [{ id: 'z9' }] } }],
    keys: {
      [KEY]: { world: W, scope: 'write', kind: 'owner', role: 'owner', account: 'acc' },
      [READ]: { world: W, scope: 'read', kind: 'owner', role: 'owner', account: 'acc' },
      [MINE]: { world: W, scope: 'write', kind: 'person', role: 'co_builder', account: 'ben', membership: 'mem-ben' },
    },
    accounts: { ben: { pin: '2' } },
  });
  const f = keelFetch(keel);
  const send = async (url: string, body?: unknown, headers: Record<string, string> = {}) => {
    const r = await f(url, { method: 'POST', headers: { 'API-Key': KEY, 'API-Pin': '1', ...headers }, body: body === undefined ? undefined : body instanceof Blob || typeof body === 'string' ? body : JSON.stringify(body) });
    return { status: r.status, body: JSON.parse((await r.text()) || 'null') as { errors: boolean; items: Slot[] } & Record<string, unknown>, headers: r.headers };
  };
  const bulk = (body: unknown, headers?: Record<string, string>) => send(`${API}/bulk`, body, headers);
  return { keel, send, bulk };
}
const pin = (id: string, o: object = {}) => ({ type: 'pin', element: { id, name: '', map: 'm1', element_type: 'character', element_id: 'c1', x: 1, y: 1, ...o } });

describe('the played batch', () => {
  it('writes, answers 200 and a slot each, none with a change_seq', async () => {
    const { keel, bulk } = setup();
    const r = await bulk({ items: [pin('p1'), { type: 'zone', element: { id: 'z1', name: 'Z', atlas_color: '#fff' } }], atomic: true, create_only: true });
    expect([r.status, r.body.errors, r.body.items.map((i) => i.status)]).toEqual([200, false, [201, 201]]);
    for (const i of r.body.items) expect(Object.keys(i).sort()).toEqual(['created_at', 'id', 'status', 'updated_at']);
    expect(keel.row(W, 'pin', 'p1')!.change_seq).toEqual(expect.any(Number));
  });

  it('atomic, partly in already: 409 for the held row, 201 for the others, and nothing written', async () => {
    const { keel, bulk } = setup();
    await bulk({ items: [pin('p1')], atomic: true, create_only: true });
    const seq = keel.row(W, 'pin', 'p1')!.change_seq;
    const r = await bulk({ items: [pin('p1', { x: 9 }), pin('p2')], atomic: true, create_only: true });
    expect([r.status, r.body.errors, r.body.items.map((i) => [i.status, i.error?.code])]).toEqual([200, true, [[409, 'id_conflict'], [201, undefined]]]);
    expect([keel.row(W, 'pin', 'p2'), keel.row(W, 'pin', 'p1')]).toEqual([null, expect.objectContaining({ x: 1, change_seq: seq })]);
    // The seq a rolled back batch took is given back.
    await bulk({ items: [pin('p3')] });
    expect(keel.row(W, 'pin', 'p3')!.change_seq).toBe((seq as number) + 1);
  });

  it('not atomic, the rest lands; without create_only a held id is replaced whole', async () => {
    const { keel, bulk } = setup();
    await bulk({ items: [pin('p1')] });
    expect((await bulk({ items: [pin('p1'), pin('p2')], create_only: true })).body.items.map((i) => i.status)).toEqual([409, 201]);
    expect((await bulk({ items: [{ type: 'pin', element: { id: 'p1', name: 'N' } }] })).body.items[0].status).toBe(200);
    expect(keel.row(W, 'pin', 'p1')).not.toHaveProperty('map');
  });

  it('an id held as another type, or in another world, is the same 409 with its own words', async () => {
    const { bulk } = setup();
    const r = await bulk({ items: [{ type: 'zone', element: { id: 'm1', name: '' } }, { type: 'zone', element: { id: 'z9', name: '' } }], create_only: true });
    expect(r.body.items.map((i) => [i.status, i.error!.code, /as a map|another world/.exec(i.error!.message)?.[0]])).toEqual([[409, 'id_conflict', 'as a map'], [409, 'id_conflict', 'another world']]);
  });

  it('links hold within a batch in any order, and a row that links to a refused one falls with it', async () => {
    const { bulk } = setup();
    const zone = (name?: string) => ({ type: 'zone', element: { id: 'z1', ...(name === undefined ? {} : { name }) } });
    const marker = { type: 'marker', element: { id: 'k1', name: '', map: 'm1', zone: 'z1', x: 1, y: 1, order: 0 } };
    expect((await bulk({ items: [marker, zone('')], atomic: true })).body.errors).toBe(false);
    const { bulk: again } = setup();
    expect((await again({ items: [marker, zone()], atomic: true })).body.items.map((i) => [i.status, i.error!.code, i.error!.param])).toEqual([[400, 'invalid_link', 'zone'], [422, 'invalid_request', 'name']]);
  });

  it('the whole is refused for what it is: a key unknown, too many rows, a wrong create_only, too large', async () => {
    const { keel, bulk, send } = setup();
    expect((await bulk({ items: [], createOnly: true })).status).toBe(422);
    expect((await bulk({ items: [{ ...pin('p1'), id: 'p1' }] })).status).toBe(422);
    expect((await bulk({ items: Array.from({ length: 1001 }, (_, i) => pin(`p${i}`)) })).status).toBe(422);
    expect((await bulk({ items: [], create_only: 'yes' })).status).toBe(422);
    expect((await bulk({ items: [pin('p1', { name: 'x'.repeat(2_700_000) })] })).status).toBe(413);
    expect((await send(`${API}/bulk?atomic=true`, { items: [] })).status).toBe(422);
    expect((await bulk({ items: [] }, { 'API-Key': READ })).status).toBe(403);
    expect((await bulk({ items: [] }, { 'API-Pin': '' })).status).toBe(401);
    expect(keel.rows(W, 'pin')).toEqual([]);
  });

  it('an Idempotency-Key says its first answer again, a refusal included', async () => {
    const { keel, bulk } = setup();
    const body = { items: [pin('p1', { map: 'm2' })], atomic: true, create_only: true };
    expect((await bulk(body, { 'Idempotency-Key': 'k' })).body.errors).toBe(true);
    keel.worlds.get(W)!.rows.get('map')!.set('m2', { id: 'm2', change_seq: 1 });
    const r = await bulk(body, { 'Idempotency-Key': 'k' });
    expect([r.body.errors, r.headers.get('idempotent-replay')]).toEqual([true, 'true']);
    expect((await bulk({ ...body, atomic: false }, { 'Idempotency-Key': 'k' })).status).toBe(409);
    expect((await bulk(body)).body.errors).toBe(false);
  });
});

describe('what a write leaves of its writer', () => {
  it('the member and the tool, on every write; a delete’s clean-up leaves both, and a stranger is not told', async () => {
    const { keel, bulk } = setup();
    const f = keelFetch(keel);
    const as = { 'API-Key': MINE, 'API-Pin': '2', 'X-OW-Client': 'mapper' };
    await bulk({ items: [pin('p1')] }, as);
    expect(keel.row(W, 'pin', 'p1')).toMatchObject({ changed_by: 'mem-ben', changed_client: 'mapper' });
    const patch = (body: object, h: Record<string, string> = {}) => f(`${API}/pin/p1/`, { method: 'PATCH', headers: { 'API-Key': KEY, 'API-Pin': '1', ...h }, body: JSON.stringify(body) });
    await patch({ x: 3 }, { 'X-OW-Client': 'Not A Name' });
    expect(keel.row(W, 'pin', 'p1')).toMatchObject({ x: 3, changed_by: null, changed_client: null });
    await patch({ x: 4, changed_by: 'me' }, { 'X-OW-Client': 'atlas' });
    keel.deleteDirect(W, 'character', 'c1');
    expect(keel.row(W, 'pin', 'p1')).toMatchObject({ element_id: null, changed_by: null, changed_client: 'atlas' });
    const open = playedKeel({ worlds: [{ id: W, public: true, rows: { pin: [{ id: 'p1', changed_by: 'mem-ben' }] } } as never], keys: {} });
    expect(Object.keys((await (await keelFetch(open)(`${API}/pin/p1/?world=${W}`)).json()) as object)).not.toContain('changed_by');
  });
  it('a deleted id is made again by a keeper or by the member who deleted it, and by nobody else', async () => {
    const { keel, bulk } = setup();
    keel.keys[MINE].role = 'contributor';
    const f = keelFetch(keel);
    const as = { 'API-Key': MINE, 'API-Pin': '2' };
    const create = async (h: Record<string, string>) => {
      const r = await f(`${API}/zone/`, { method: 'POST', headers: h, body: JSON.stringify({ id: 'z1', name: 'Z' }) });
      return [r.status, ((await r.json()) as { error?: { code: string } }).error?.code];
    };
    const owner = { 'API-Key': KEY, 'API-Pin': '1' };
    expect(await create(as)).toEqual([201, undefined]);
    await f(`${API}/zone/z1/`, { method: 'DELETE', headers: as });
    expect(await create(as)).toEqual([201, undefined]);
    keel.deleteDirect(W, 'zone', 'z1');
    expect(await create(as)).toEqual([409, 'id_deleted']);
    const r = await bulk({ items: [{ type: 'zone', element: { id: 'z1', name: 'Z' } }], atomic: true, create_only: true }, as);
    expect(r.body.items.map((i) => [i.status, i.error!.code])).toEqual([[409, 'id_deleted']]);
    expect(await create(owner)).toEqual([201, undefined]);
  });
  it('one half of a pin’s pair is refused, naming the other', async () => {
    const { keel, bulk } = setup();
    await bulk({ items: [pin('p1')] });
    const f = keelFetch(keel);
    const patch = async (body: object) => {
      const r = await f(`${API}/pin/p1/`, { method: 'PATCH', headers: { 'API-Key': KEY, 'API-Pin': '1' }, body: JSON.stringify(body) });
      return [r.status, ((await r.json()) as { error?: { param: string } }).error?.param];
    };
    expect([await patch({ element_id: 'c1' }), await patch({ element_type: 'character', element_id: null }), await patch({ element_type: 'character', element_id: 'c1' }), await patch({ element_type: null, element_id: null })]).toEqual([[422, 'element_type'], [422, 'element_id'], [200, undefined], [200, undefined]]);
  });
});

describe('the played picture host', () => {
  const WEBP = new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])]);
  const UP = 'https://upload.onlyworlds.com';
  const as = (t: unknown, key?: string) => ({ Authorization: `Bearer ${t}`, ...(key ? { 'X-Key': key } : {}) });

  it('one upload a ticket, under the world’s prefix, the kind read from the bytes, nothing overwritten', async () => {
    const { send } = setup();
    const t = await send(`${API}/media/ticket`);
    expect([t.status, t.body.prefix, t.body.max_bytes, t.body.uses, t.body.upload_url]).toEqual([201, `u/${W}/`, 15 * 1024 * 1024, 1, `${UP}/v1/upload`]);
    const up = (key: string, body: Blob = WEBP, ticket = t.body.ticket) => send(`${UP}/v1/upload`, body, as(ticket, key));
    expect((await up('u/w2/a.webp')).body.error).toBe('bad_key');
    expect((await up(`u/${W}/a.png`)).body.error).toBe('bad_key');
    expect((await up(`u/${W}/a.webp`, new Blob(['<svg>aaaaaaaaa']))).body.error).toBe('unsupported_type');
    expect((await up(`u/${W}/a.webp`)).body).toMatchObject({ url: `https://media.onlyworlds.com/u/${W}/a.webp`, key: `u/${W}/a.webp`, bytes: 12, type: 'image/webp' });
    // The name is asked before the ticket: a used ticket on a held name still hears where the picture is.
    expect(await up(`u/${W}/a.webp`)).toMatchObject({ status: 409, body: { error: 'exists', url: `https://media.onlyworlds.com/u/${W}/a.webp` } });
    expect(await up(`u/${W}/b.webp`)).toMatchObject({ status: 401, body: { error: 'ticket_used' } });
    expect((await up(`u/${W}/b.webp`, WEBP, 'v1.no')).body.error).toBe('ticket_invalid');
  });

  it('a removal: one ticket in ten minutes, by its uploader or the owner, and the name is free after', async () => {
    const { keel, send } = setup();
    const member = { 'API-Key': MINE, 'API-Pin': '2' };
    const ask = (key: string, h: Record<string, string> = {}) => send(`${API}/media/remove-ticket`, { key }, h);
    const key = `u/${W}/a.webp`;
    expect((await ask(key)).status).toBe(404);
    const t = await send(`${API}/media/ticket`);
    expect(await ask(key)).toMatchObject({ status: 409, body: { error: { code: 'upload_pending' } } });
    await send(`${UP}/v1/upload`, WEBP, as(t.body.ticket, key));
    expect((await ask(key, member)).status).toBe(403);
    const r = await ask(key);
    expect(r).toMatchObject({ status: 200, body: { key, remove_url: `${UP}/v1/remove`, referenced: 0 } });
    expect(await ask(key)).toMatchObject({ status: 409, body: { error: { code: 'removal_in_flight' } } });
    expect((await send(`${UP}/v1/remove`, undefined, as(r.body.ticket))).body).toEqual({ removed: key, bytes: 12, cache: 'may_linger' });
    expect([keel.media.size, (await ask(key)).status]).toEqual([0, 404]);
  });
});
