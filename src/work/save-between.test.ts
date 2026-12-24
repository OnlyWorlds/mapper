// What may happen between two presses of a save: another person, another tab, another key, a change of
// mind. Several tabs share one played browser store, and the played server deletes as the real one does.
import { describe, expect, it, vi } from 'vitest';
import { playedIdb } from '../../walk/idb.mjs';
import { keelFetch, playedKeel } from '../../walk/keel.mjs';
import { addPin, addSketch, addZone, changeZone, movePin, newDraft, removePin, removeSketch, removeZone, renameSketch, setLocation, setWorld, typeSketches, undoTo, type Draft } from '../core/draft';
import { saveItems } from '../core/draft-save';
import { ReadQueue } from '../net/api';
import { DraftStore, STORE_WORDS } from '../net/drafts';
import { MintFailed, WriteClient } from '../net/write';
import { giveUpSave, LANDS_WITHIN_MS, saveDraft, SAVED_KEPT_LINE, type GaveUp, type Saved, type SaveOptions, type Stopped } from './save-draft';

const W = '0195e000-0000-7000-8000-000000000001';
const W2 = '0195e000-0000-7000-8000-000000000002';
const ADA = '0195e000-0000-7000-8000-000000000003';
const LOC = '0195e000-0000-7000-8000-000000000004';
const KEY = 'ow_w_owner000000000000000000000000';
const KEY2 = 'ow_w_other000000000000000000000000';
const BEN = 'ow_w_ben00000000000000000000000000';
const PICTURE = new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1, 2, 3])], { type: 'image/webp' });
const TYPES = ['map', 'zone', 'location', 'pin', 'marker'];
const SIKELIA = { id: W, name: 'Sikelia', private: false };
const OTHER = { id: W2, name: 'Other', private: false };
const ada = { id: ADA, type: 'character', name: 'Ada' };

function draft(pins = 3, o: { location?: string } = {}): Draft {
  let d = newDraft({ name: 'Coast', picture: { width: 800, height: 600, type: 'image/webp', bytes: PICTURE.size }, world: SIKELIA, ...o });
  for (let i = 0; i < pins; i++) d = addPin(d, ada, 10 + i, 7).draft;
  d = typeSketches(addSketch(d, 'Old mill', 9, 9).draft, 'location');
  return addZone(d, 'polygon', [[1, 1], [90, 1], [90, 90]], { name: 'Reach', start: 0, end: 320 }).draft;
}

async function setup(d: Draft) {
  const keel = playedKeel({
    worlds: [
      { id: W, name: 'Sikelia', owner: 'acc', members: { ben: { role: 'contributor' } }, rows: { character: [{ id: ADA, name: 'Ada' }], location: [{ id: LOC, name: 'Coast place' }] } },
      { id: W2, name: 'Other', owner: 'acc', rows: { character: [] } },
    ],
    keys: {
      [KEY]: { world: W, scope: 'write', kind: 'owner', role: 'owner', account: 'acc' },
      [KEY2]: { world: W2, scope: 'write', kind: 'owner', role: 'owner', account: 'acc' },
      [BEN]: { world: W, scope: 'write', kind: 'person', role: 'contributor', account: 'ben', membership: 'mem-ben' },
    },
    accounts: { ben: { pin: '2' } },
  });
  const idb = playedIdb();
  const tab = () => new DraftStore(() => idb);
  const store = tab();
  expect((await store.create(d, PICTURE)).ok).toBe(true);
  const client = (key = KEY, pin: string | null = null, fetch = keelFetch(keel)) => new WriteClient({ key, pin, queue: new ReadQueue(), fetch, timeoutMs: 2000, batchTimeoutMs: 2000 });
  const at = (o: Partial<SaveOptions> = {}): SaveOptions => ({ client: client(), store, sleep: async () => {}, ...o });
  const save = (x: Draft, o: Partial<SaveOptions> = {}) => saveDraft(x, PICTURE, at(o));
  const giveUp = (x: Draft, o: Partial<SaveOptions> = {}) => giveUpSave(x, at(o));
  const read = async (from = tab()) => {
    const r = await from.read(d.id);
    return r.ok ? (r.value?.draft ?? null) : null;
  };
  /** What a draft drew and the world lacks, or has otherwise: '' when it is all there. */
  const lacks = (x: Draft) => {
    const url = `https://media.onlyworlds.com/u/${W}/${x.id}.webp`;
    const bad = saveItems(x, url).flatMap((i) => {
      const row = keel.row(W, i.type, i.element.id);
      return row ? Object.entries(i.element).filter(([k, v]) => row[k] !== v).map(([k]) => `${i.type}.${k}`) : [`no ${i.type}`];
    });
    if (!keel.media.has(`u/${W}/${x.id}.webp`)) bad.push('no picture');
    return [...new Set(bad)].join(', ');
  };
  const ids = (w = W) => TYPES.flatMap((t) => keel.rows(w, t).map((r) => r.id)).filter((id) => id !== LOC);
  /** Somebody else's row, straight into the world. */
  const put = (type: string, row: { id: string } & Record<string, unknown>) => {
    keel.worlds.get(W)!.rows.get(type)!.set(row.id, { type, change_seq: 1, ...row });
    keel.patchDirect(W, type, row.id, {});
  };
  return { keel, idb, tab, store, client, save, giveUp, read, lacks, ids, put };
}
type Setup = Awaited<ReturnType<typeof setup>>;

const stopped = (r: Saved | GaveUp | Stopped): Stopped => {
  expect(r.ok, 'it stopped').toBe(false);
  return r as Stopped;
};
const isBulk = (r: { path: string }) => r.path === '/bulk/';

/** A first press whose batch landed (or did not) and whose answer was lost. */
async function half(d = draft(), then: 'lose' | 'drop' | 'late' = 'lose') {
  const s = await setup(d);
  s.keel.fault({ on: isBulk, then });
  const left = stopped(await s.save(d)).draft;
  return { ...s, left };
}

/** A computer with no room for the note of the rows, and room for all else. */
const cramped = (s: Setup) => ({ put: async (x: Draft) => (Object.keys(x.save?.sent ?? {}).length ? { ok: false as const, why: 'full' as const, words: STORE_WORDS.full } : s.store.put(x)), delete: s.store.delete.bind(s.store) });

const drop = (s: Setup, d: Draft, id: string) => s.put('pin', { id, map: d.id, element_type: 'character', element_id: ADA, x: 1, y: 1 });

describe('the dates of a region on a map only in this browser', () => {
  const span = (s: Setup, d: Draft) => { const z = s.keel.row(W, 'zone', d.zones[0].id); return [z?.start_date, z?.end_date]; };
  it('go with the Zone’s own create: no call of their own', async () => {
    const d = draft();
    const s = await setup(d);
    expect((await s.save(d)).ok).toBe(true);
    expect([span(s, d), s.keel.log.filter((r) => r.m === 'PATCH')]).toEqual([[0, 320], []]);
  });
  it('a save cut after the Zones, and pressed again, keeps them; one changed between the presses goes in', async () => {
    for (const how of ['lose', 'drop', 'late'] as const) for (const change of [false, true]) {
      const d = draft();
      const s = await setup(d);
      let n = 0;
      s.keel.fault({ on: (r) => isBulk(r) && ++n === 2, then: how });
      stopped(await s.save(d, { batchRows: 2 }));
      expect(span(s, d), how).toEqual([0, 320]);
      let now = (await s.read())!;
      expect([now.zones[0].start, now.zones[0].end]).toEqual([0, 320]);
      if (change) now = changeZone(now, now.zones[0].id, { start: null, end: 400 });
      const again = await s.save(now, { batchRows: 2 });
      expect(again.ok, `${how} ${change}`).toBe(true);
      expect(span(s, d).map((v) => v ?? null), `${how} ${change}`).toEqual(change ? [null, 400] : [0, 320]);
      expect(s.keel.rows(W, 'zone')).toHaveLength(1);
      expect(s.lacks(now)).toBe('');
    }
  });
  it('one kept with a date past what the server holds opens, and Save says which region and why before anything is sent', async () => {
    for (const [at, date, word] of [['end', 3_000_000_000, 'Until'], ['start', -2147483649, 'From']] as const) {
      const d = draft();
      const s = await setup({ ...d, zones: d.zones.map((z) => ({ ...z, start: null, end: null, [at]: date })) });
      const now = (await s.read())!;
      expect(now.zones[0][at]).toBe(date);
      const r = stopped(await s.save(now));
      expect(r.words).toBe(`The map is not saved: ${word} of the region “Reach” is ${date}, and dates go from -2147483648 to 2147483647. Write one of those on its card, then press Save.`);
      expect([r.why, r.row, s.keel.writes, s.ids()]).toEqual(['row', { id: d.zones[0].id, type: 'zone' }, [], []]);
      expect((await s.save(changeZone(r.draft, r.draft.zones[0].id, { [at]: 7 }))).ok).toBe(true);
    }
  });
  it('a map kept before regions had dates opens and saves as it was', async () => {
    const d = draft();
    const old = { ...d, zones: d.zones.map(({ start: _s, end: _e, ...z }) => z) } as Draft;
    const s = await setup(old);
    // What the browser holds is put back to what the version before wrote: no such keys at all.
    const read = (await s.read())!;
    const before = { ...read, zones: read.zones.map(({ start: _s, end: _e, ...z }) => z) } as Draft;
    expect(Object.keys(before.zones[0])).toEqual(['id', 'name', 'shape', 'supertype', 'color', 'opacity']);
    expect((await s.save(before)).ok).toBe(true);
    const row = s.keel.row(W, 'zone', d.zones[0].id)!;
    expect(['start_date' in row, 'end_date' in row, s.lacks(before)]).toEqual([false, false, '']);
  });
});

describe('the map is read back whole before it leaves the computer', () => {
  it('the played server’s delete empties every link to what is gone, as the real one does', async () => {
    const d = draft();
    const { keel, client, save } = await setup(d);
    await save(d);
    const c = client();
    const [row] = await c.byIds('map', [d.id]);
    await c.delete('map', d.id, row.change_seq as number);
    expect(keel.row(W, 'pin', d.pins[0].id)!.map).toBeNull();
  });

  it('the map deleted between two presses comes back with every pin and point on it', async () => {
    const { keel, save, left, lacks, read } = await half();
    keel.deleteDirect(W, 'map', left.id);
    expect((await save(left)).ok).toBe(true);
    expect(lacks(left)).toBe('');
    expect(await read()).toBeNull();
  });

  it('deleted while it is read back: the save stops, keeps the draft, says which, and the next press puts it back', async () => {
    const d = draft();
    const { keel, save, lacks, read } = await setup(d);
    keel.fault({ on: (r) => r.m === 'GET' && r.path === '/map/', then: () => (keel.deleteDirect(W, 'map', d.id), null) });
    const r = stopped(await save(d));
    expect(r).toMatchObject({ why: 'missing', rows: [{ id: d.id, type: 'map' }] });
    expect(await read()).not.toBeNull();
    expect((await save(r.draft)).ok).toBe(true);
    expect(lacks(d)).toBe('');
  });

  it('deleted between two batches: no pin is blamed for it', async () => {
    const d = draft(8);
    const { keel, save, lacks } = await setup(d);
    let n = 0;
    keel.fault({ on: (r) => isBulk(r) && ++n === 2, then: () => (keel.deleteDirect(W, 'map', d.id), null) });
    const r = stopped(await save(d, { batchRows: 6 }));
    expect(r).toMatchObject({ why: 'missing', rows: [{ id: d.id, type: 'map' }] });
    expect((await save(r.draft, { batchRows: 6 })).ok).toBe(true);
    expect(lacks(d)).toBe('');
  });

  it('a zone and a new element deleted between: the points lie on their zone again, the pin on its element', async () => {
    const { keel, save, left, lacks } = await half();
    keel.deleteDirect(W, 'zone', left.zones[0].id);
    keel.deleteDirect(W, 'location', left.sketches[0].element);
    expect((await save(left)).ok).toBe(true);
    expect(lacks(left)).toBe('');
  });

  it('a placed element deleted between: its pin is named, and the save never says done', async () => {
    const { keel, save, left } = await half();
    keel.deleteDirect(W, 'character', ADA);
    const r = stopped(await save(left));
    expect(r).toMatchObject({ why: 'row', row: { type: 'pin', field: 'element_id' }, words: '“Ada” is no longer in Sikelia. Take it off the map, then press Save.' });
    const d = r.draft.pins.reduce((x, p) => removePin(x, p.id), r.draft);
    expect((await save(d)).ok).toBe(true);
  });
});

describe('a picture given up', () => {
  it('is sent again by a save: its removal’s answer lost, or the tab closed right after it', async () => {
    for (const closed of [false, true]) {
      const { keel, save, giveUp, store, left, lacks, read } = await half();
      let gone = false;
      if (closed) keel.fault({ on: (r) => r.path === '/v1/remove', then: () => ((gone = true), null) });
      else keel.fault({ on: (r) => r.path === '/v1/remove', then: 'lose' });
      // A closed tab writes nothing more, once the removal is out.
      const dying = { put: (d: Draft) => (gone ? new Promise<never>(() => {}) : store.put(d)), delete: store.delete.bind(store) };
      const g = giveUp(left, { store: dying });
      if (closed) await vi.waitFor(() => expect(keel.media.size).toBe(0), 4000);
      else stopped(await g);
      expect(keel.media.size).toBe(0);
      const d = (await read(store))!;
      expect((await save(d)).ok).toBe(true);
      expect(lacks(left)).toBe('');
      expect(await read()).toBeNull();
    }
  });
});

describe('what somebody else has written', () => {
  it('a new element stays when the save is given up, with what Ben wrote in it, and is named', async () => {
    const { keel, giveUp, save, left, ids } = await half();
    const mill = left.sketches[0].element;
    keel.patchDirect(W, 'location', mill, { name: 'The Old Mill of Gela', description: 'three pages' });
    const g = await giveUp(left);
    expect(g).toMatchObject({ ok: true, words: '“The Old Mill of Gela” stays in Sikelia.' });
    expect([ids(), keel.media.size]).toEqual([[mill], 0]);
    // Saved again, it is that same element, its new name left alone.
    expect((await save(g.draft)).ok).toBe(true);
    expect([keel.rows(W, 'location').length, keel.row(W, 'location', mill)]).toEqual([2, expect.objectContaining({ name: 'The Old Mill of Gela', description: 'three pages' })]);
  });

  it('given up, a sketch renamed since reaches its element at the next save, and in another world is a new one', async () => {
    const a = await half();
    const g = await a.giveUp(a.left);
    const mill = a.left.sketches[0];
    expect((await a.save(renameSketch(g.draft, mill.id, 'New mill'))).ok).toBe(true);
    expect(a.keel.row(W, 'location', mill.element)!.name).toBe('New mill');
    const b = await half(draft(0));
    const moved = setWorld((await b.giveUp(b.left)).draft, OTHER);
    expect((await b.save(moved, { client: b.client(KEY2) })).ok).toBe(true);
    expect([b.keel.rows(W2, 'location').length, b.keel.rows(W2, 'map').length]).toEqual([1, 1]);
  });

  it.each([
    ['moved a pin', (s: Setup, d: Draft) => s.keel.patchDirect(W, 'pin', d.pins[0].id, { x: 99 }), 'pin'],
    ['described the zone', (s: Setup, d: Draft) => s.keel.patchDirect(W, 'zone', d.zones[0].id, { description: 'its history' }), 'zone'],
    ['coloured the zone', (s: Setup, d: Draft) => s.keel.patchDirect(W, 'zone', d.zones[0].id, { atlas_color: '#112233' }), 'zone'],
    ['put a pin on it', (s: Setup, d: Draft) => drop(s, d, 'p-ben'), 'pin'],
    ['made it a map’s parent', (s: Setup, d: Draft) => s.put('map', { id: 'm-ben', name: 'Harbour', parent_map: d.id }), 'map'],
    ['linked an element to the zone', (s: Setup, d: Draft) => s.put('location', { id: 'l-ben', name: 'Inn', zone: d.zones[0].id }), 'location'],
    ['linked the new element to the zone', (s: Setup, d: Draft) => s.keel.patchDirect(W, 'location', d.sketches[0].element, { zone: d.zones[0].id }), 'location'],
  ] as const)('give up takes out nothing once somebody has %s', async (_what, act, type) => {
    const s = await half();
    act(s, s.left);
    const before = s.ids();
    const writes = s.keel.writes.length;
    const r = stopped(await s.giveUp(s.left));
    expect(r).toMatchObject({ why: 'elsewhere', rows: [{ type }] });
    expect(r.words).toContain('nothing was taken out: the map stays in Sikelia');
    expect([s.ids(), s.keel.writes.length, s.keel.media.size]).toEqual([before, writes, 1]);
    expect(await s.read()).not.toBeNull();
  });

  it('a pin put on the map while the rest is taken out keeps the map', async () => {
    const s = await half();
    s.keel.fault({ on: (r) => r.m === 'DELETE', then: () => (drop(s, s.left, 'p-ben'), null) });
    expect(stopped(await s.giveUp(s.left))).toMatchObject({ why: 'elsewhere', rows: [{ id: 'p-ben' }] });
    expect([s.keel.row(W, 'map', s.left.id)?.id, s.keel.row(W, 'pin', 'p-ben')?.map]).toEqual([s.left.id, s.left.id]);
    // Changed their mind: the save puts the rest back.
    expect((await s.save((await s.read(s.store))!)).ok).toBe(true);
    expect(s.lacks(s.left)).toBe('');
  });

  it('a sketch taken off after it was sent leaves its element in the world, and Save says so', async () => {
    const { keel, save, left } = await half();
    const s = left.sketches[0];
    keel.patchDirect(W, 'location', s.element, { description: 'three pages' });
    expect(await save(removeSketch(left, s.id))).toMatchObject({ ok: true, words: '“Old mill” stays in Sikelia.', stays: [{ id: s.element }] });
    expect([keel.row(W, 'pin', s.id), keel.row(W, 'location', s.element)!.description]).toEqual([null, 'three pages']);
  });

  it('a zone taken off after it was sent goes with its points, or stays whole once somebody has touched it', async () => {
    const a = await half();
    const zone = a.left.zones[0].id;
    expect(await a.save(removeZone(a.left, zone))).toMatchObject({ ok: true, words: null });
    expect([a.keel.rows(W, 'zone').length, a.keel.rows(W, 'marker').length]).toEqual([0, 0]);
    const b = await half();
    b.keel.patchDirect(W, 'marker', b.left.markers[1].id, { x: 95 });
    const r = (await b.save(removeZone(b.left, b.left.zones[0].id))) as Saved;
    expect(r).toMatchObject({ ok: true, words: 'The region “Reach” was changed in Sikelia since, so it stays on the map.' });
    expect([b.keel.rows(W, 'zone').length, b.keel.rows(W, 'marker').length]).toEqual([1, 3]);
  });
});

describe('another tab', () => {
  it('left open on a half-saved map, touches nothing once the first has finished it', async () => {
    const { keel, save, giveUp, left, lacks, tab, read } = await half();
    const second = tab();
    const stale = (await read(second))!;
    expect((await save(left)).ok).toBe(true);
    const calls = keel.log.length;
    expect(stopped(await giveUp(stale, { store: second })).why).toBe('elsewhere');
    expect(stopped(await save(stale, { store: second })).why).toBe('elsewhere');
    expect(keel.log.length).toBe(calls);
    expect(lacks(left)).toBe('');
  });

  it('draws while the first is finishing: what it drew is not deleted, and neither is told it is saved', async () => {
    const d = draft();
    const { keel, save, tab, store, read, client } = await setup(d);
    const second = tab();
    const answer = keelFetch(keel);
    let drawn: Draft | null = null;
    const slow: typeof fetch = async (u, i) => {
      if (String(u).includes('/map/') && !drawn) {
        drawn = addPin((await read(second))!, ada, 400, 400).draft;
        expect((await second.put(drawn)).ok).toBe(true);
        // Seen in the first tab's list, it is still not the first tab's to delete.
        await store.list();
      }
      return answer(u, i);
    };
    expect(stopped(await save(d, { client: client(KEY, null, slow) })).why).toBe('elsewhere');
    expect((await read())!.pins).toHaveLength(4);
    expect((await save((await read(second))!, { store: second })).ok).toBe(true);
    expect(keel.rows(W, 'pin')).toHaveLength(5);
    expect(await read()).toBeNull();
  });

  it('the home’s delete takes what it lists, and not what another tab has changed since', async () => {
    const d = draft();
    const { tab, store } = await setup(d);
    const home = tab();
    await home.list();
    await store.put(removePin(d, d.pins[0].id));
    expect(await home.delete(d.id)).toMatchObject({ ok: false, why: 'elsewhere' });
    await home.list();
    // Seen in a list is enough to delete it, never to write over it.
    expect((await home.put(d)).ok).toBe(false);
    expect((await home.delete(d.id, true)).ok).toBe(false);
    expect((await home.delete(d.id)).ok).toBe(true);
    expect(await store.read(d.id)).toEqual({ ok: true, value: null });
  });
});

describe('a key for another world', () => {
  it('at the second press writes nothing there and forgets nothing here', async () => {
    const { keel, save, left, client, lacks } = await half(draft(0), 'drop');
    expect(stopped(await save(left, { client: client(KEY2) })).why).toBe('key');
    expect(keel.rows(W2, 'map')).toEqual([]);
    expect((await save(left)).ok).toBe(true);
    expect(lacks(left)).toBe('');
    const b = await half();
    const g = stopped(await b.giveUp(b.left, { client: b.client(KEY2) }));
    expect([g.why, Object.keys(g.draft.save!.sent).length > 0, b.keel.media.size]).toEqual(['key', true, 1]);
  });

  it('stopped before anything was sent, the draft may still go to another world', async () => {
    const d = draft(0);
    const { save, client } = await setup(d);
    const r = stopped(await save(d, { client: client(KEY2) }));
    expect(r.draft.save).toBeNull();
    const moved = setWorld(r.draft, OTHER);
    expect(moved.world!.id).toBe(W2);
    expect((await save(moved, { client: client(KEY2) })).ok).toBe(true);
  });
});

describe('a batch with no answer', () => {
  it('has three minutes, where the other calls have half of one', async () => {
    const waits: number[] = [];
    const real = globalThis.setTimeout;
    globalThis.setTimeout = ((f: () => void, ms: number) => (waits.push(ms), real(f, ms))) as unknown as typeof setTimeout;
    try {
      const keel = playedKeel({ worlds: [{ id: W, owner: 'acc', rows: {} }], keys: { [KEY]: { world: W, scope: 'write', kind: 'owner', role: 'owner', account: 'acc' } } });
      const c = new WriteClient({ key: KEY, pin: null, queue: new ReadQueue(), fetch: keelFetch(keel) });
      await c.me();
      await c.createAll([]);
    } finally {
      globalThis.setTimeout = real;
    }
    expect(waits).toEqual([30_000, 180_000]);
  });

  it('written after a give up: it was not forgotten, and the next press takes it out', async () => {
    const { keel, giveUp, left, ids, read, store } = await half(draft(), 'late');
    const r = stopped(await giveUp(left));
    expect(r).toMatchObject({ why: 'wait', words: expect.stringContaining('10 minutes') });
    keel.land();
    expect(keel.rows(W, 'map')).toHaveLength(1);
    const g = await giveUp((await read(store))!);
    expect(g).toMatchObject({ ok: true, draft: { save: null }, words: '“Old mill” stays in Sikelia.' });
    expect([ids(), keel.media.size]).toEqual([[left.sketches[0].element], 0]);
  });

  it('written while the give up runs: taken out in the same press', async () => {
    const { keel, giveUp, left, ids } = await half(draft(), 'late');
    keel.fault({ on: (r) => r.path === '/media/remove-ticket', then: () => (keel.land(), null) });
    expect((await giveUp(left)).ok).toBe(true);
    expect(ids()).toEqual([left.sketches[0].element]);
  });

  it('never written: forgotten once it can come no more', async () => {
    const { giveUp, left, ids } = await half(draft(), 'drop');
    const r = stopped(await giveUp(left));
    const old = { ...r.draft, save: { ...r.draft.save!, lost: r.draft.save!.lost!.map((l) => ({ ...l, at: l.at - LANDS_WITHIN_MS })) } };
    expect(await giveUp(old)).toMatchObject({ ok: true, words: null, draft: { save: null } });
    expect(ids()).toEqual([]);
  });

  it('written after the next press has saved the same rows: nothing is doubled', async () => {
    const { keel, save, left, lacks, ids } = await half(draft(), 'late');
    expect((await save(left)).ok).toBe(true);
    const before = ids();
    keel.land();
    expect([ids(), lacks(left)]).toEqual([before, '']);
  });

  it('that a later batch overtook is waited for all the same', async () => {
    const { keel, save, giveUp, left } = await half(draft(), 'late');
    keel.fault({ on: (r) => r.m === 'GET' && r.path === '/map/', then: 'lose' });
    const second = stopped(await save(left));
    expect(second.why).toBe('lost');
    expect(stopped(await giveUp(second.draft)).why).toBe('wait');
  });
});

describe('a computer that keeps no note of the save', () => {
  it('is said before a row is sent; gone on with, what was moved since still reaches the world', async () => {
    const d = draft();
    const s = await setup(d);
    // The note of the rows is the write that finds no room.
    const full = cramped(s);
    expect(stopped(await s.save(d, { store: full }))).toMatchObject({ why: 'unkept', notKept: STORE_WORDS.full });
    expect(s.ids()).toEqual([]);
    s.keel.fault({ on: isBulk, then: 'lose' });
    stopped(await s.save(d, { store: full, unkept: true }));
    // The page is reloaded: the draft kept here says nothing of the rows.
    const back = (await s.read(s.store))!;
    expect(back.save!.sent).toEqual({});
    const moved = movePin(back, back.pins[0].id, 300, 301);
    expect((await s.save(moved)).ok).toBe(true);
    expect(s.lacks(moved)).toBe('');
  });

  it('given up after a reload: the map found there is said, and neither it nor its picture is touched', async () => {
    const d = draft();
    const s = await setup(d);
    s.keel.fault({ on: isBulk, then: 'lose' });
    stopped(await s.save(d, { store: cramped(s), unkept: true }));
    const before = s.ids();
    const r = stopped(await s.giveUp((await s.read(s.store))!));
    expect(r).toMatchObject({ why: 'elsewhere', rows: expect.arrayContaining([{ id: d.id, type: 'map' }, { id: d.sketches[0].id, type: 'pin' }]) });
    expect(r.words).toContain('no note');
    expect([s.ids(), s.keel.media.size, r.draft.save!.picture.url]).toEqual([before, 1, expect.any(String)]);
  });

  it('given up after a reload while the rows are still on their way: waited for, not forgotten', async () => {
    const d = draft();
    const s = await setup(d);
    s.keel.fault({ on: isBulk, then: 'late' });
    stopped(await s.save(d, { store: cramped(s), unkept: true }));
    expect(stopped(await s.giveUp((await s.read(s.store))!)).why).toBe('wait');
    s.keel.land();
    expect(stopped(await s.giveUp((await s.read(s.store))!)).why).toBe('elsewhere');
  });
});

describe('a link somebody emptied', () => {
  it('on purpose stays empty, and is told; one a delete emptied is set again', async () => {
    const d = draft(2, { location: LOC });
    const s = await half(d);
    s.keel.patchDirect(W, 'map', d.id, { location: null });
    s.keel.patchDirect(W, 'pin', d.pins[0].id, { map: null });
    s.keel.patchDirect(W, 'pin', d.pins[1].id, { element_type: null, element_id: null });
    s.keel.deleteDirect(W, 'zone', d.zones[0].id);
    const r = stopped(await s.save(s.left));
    expect(r).toMatchObject({ why: 'changed', rows: [{ id: d.id }, { id: d.pins[0].id }, { id: d.pins[1].id }] });
    expect(s.lacks(d)).toBe('map.location, pin.map, pin.element_type, pin.element_id');
    expect(await s.save(r.draft)).toMatchObject({ ok: true, theirs: [{ id: d.id }, { id: d.pins[0].id }, { id: d.pins[1].id }] });
    expect(s.lacks(d)).toBe('map.location, pin.map, pin.element_type, pin.element_id');
  });

  it('by a delete stays a delete’s, when the save that made the map again was cut before the links', async () => {
    for (const how of ['lose', 'drop'] as const) {
      for (let k = 1; ; k++) {
        const s = await half();
        s.keel.deleteDirect(W, 'map', s.left.id);
        let n = 0;
        let cut = false;
        s.keel.fault({ on: () => ++n === k && (cut = true), then: how });
        const second = await s.save(s.left);
        s.keel.clearFaults();
        if (!cut) break;
        const third = second.ok ? second : await s.save((await s.read(s.store))!);
        expect([how, k, third.ok, s.lacks(s.left)]).toEqual([how, k, true, '']);
      }
    }
  });
});

describe('a pin somebody only renamed', () => {
  const renames: [string, Record<string, unknown>][] = [
    ['another member', { name: 'Ada was murdered here' }],
    ['the same person in another tool', { name: 'Ada was murdered here', changed_by: null, changed_client: 'atlas' }],
    ['a member with this tool', { name: 'Ada was murdered here', changed_by: 'mem-ben', changed_client: 'mapper' }],
  ];
  it.each(renames)('by %s: Give up takes nothing out, and a save leaves it where it was taken off', async (_who, change) => {
    const a = await half();
    const { id } = a.left.pins[0];
    a.keel.patchDirect(W, 'pin', id, change);
    const before = a.ids();
    expect(stopped(await a.giveUp(a.left))).toMatchObject({ why: 'elsewhere', rows: [{ id }] });
    expect(a.ids()).toEqual(before);
    const b = await half();
    const pin = b.left.pins[0].id;
    b.keel.patchDirect(W, 'pin', pin, change);
    expect(await b.save(removePin(b.left, pin))).toMatchObject({ ok: true, stays: [{ id: pin, name: 'Ada was murdered here' }], words: '“Ada was murdered here” on the map was changed in Sikelia since, so it stays on the map.' });
    expect(b.keel.row(W, 'pin', pin)!.name).toBe('Ada was murdered here');
  });

  it('a link a delete emptied is nobody’s hand on the row, and a member’s own rows are the member’s', async () => {
    const d = draft();
    const s = await setup(d);
    const ben = { client: s.client(BEN, '2') };
    s.keel.fault({ on: isBulk, then: 'lose' });
    const left = stopped(await s.save(d, ben)).draft;
    s.keel.deleteDirect(W, 'character', ADA);
    expect((await s.giveUp(left, ben)).ok).toBe(true);
    expect(s.ids()).toEqual([d.sketches[0].element]);
  });
});

describe('the words of a give up', () => {
  it('never send the person back to Save, whatever stops it', async () => {
    const heard: string[] = [];
    const hear = (r: GaveUp) => {
      const s = stopped(r);
      heard.push(s.words);
      expect(`${s.words} ${s.notKept ?? ''}`, s.why).not.toMatch(/\bsav(e|es|ing)\b/i);
      expect(s.words, s.why).not.toMatch(/did not take the map/);
    };
    const says = (status: number, code: string, o: object = {}) => ({ status, headers: { 'retry-after': '1', 'content-type': 'application/json' }, body: JSON.stringify({ error: { code, message: 'no', ...o } }) });
    const answers = [says(401, 'invalid_credentials', { param: 'API-Pin' }), says(429, 'rate_limited', { param: 'API-Pin' }), says(401, 'key_revoked'), says(403, 'permission_error'), says(403, 'not_author'), says(429, 'quota_exceeded'), says(422, 'invalid_request'), says(500, 'api_error'), says(403, 'storage_full'), { status: 200, headers: {}, body: '<html>' }];
    for (const then of answers) {
      const s = await half();
      s.keel.fault({ on: (r) => (then.status === 200 ? r.path === '/me/' : r.m === 'DELETE'), then });
      hear(await s.giveUp(s.left));
    }
    const ended = await half();
    const c = ended.client();
    c.end();
    hear(await ended.giveUp(ended.left, { client: c }));
    for (const why of ['pin-required', 'refused', 'ended'] as const) {
      const s = await half();
      const mint = new WriteClient({ key: { key: () => Promise.reject(new MintFailed(why)), forget: () => {} }, pin: null, queue: new ReadQueue(), fetch: keelFetch(s.keel) });
      hear(await s.giveUp(s.left, { client: mint }));
    }
    const full = await half();
    const no = async () => ({ ok: false as const, why: 'full' as const, words: STORE_WORDS.full });
    hear(await full.giveUp(full.left, { store: { put: no, delete: no } }));
    const broken = await half();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    hear(await broken.giveUp(broken.left, { onStep: () => { throw new Error('the page'); } }));
    error.mockRestore();
    const theirs = await half();
    drop(theirs, theirs.left, 'p-ben');
    hear(await theirs.giveUp(theirs.left));
    const late = await half();
    late.keel.fault({ on: (r) => r.m === 'DELETE', then: () => (drop(late, late.left, 'p-ben'), null) });
    hear(await late.giveUp(late.left));
    const waits = await half(draft(), 'drop');
    hear(await waits.giveUp(waits.left));
    const other = await half();
    hear(await other.giveUp(other.left, { client: other.client(KEY2) }));
    hear(await other.giveUp({ ...other.left, save: { ...other.left.save!, done: true } }));
    expect(heard).toHaveLength(21);
  });
});

describe('undo after a half-done save', () => {
  it('keeps the record: the pin undone goes from the world, and give up finds what was sent', async () => {
    const one = draft(1);
    const two = addPin(one, ada, 500, 500).draft;
    const { keel, save, left, lacks } = await half(two);
    const back = undoTo(left, one);
    expect((await save(back)).ok).toBe(true);
    expect([keel.rows(W, 'pin').length, lacks(back)]).toEqual([2, '']);
    const b = await half(two);
    expect((await b.giveUp(undoTo(b.left, one))).ok).toBe(true);
    expect(b.ids()).toEqual([one.sketches[0].element]);
  });
});

describe('a row moved, the answer lost', () => {
  it('and moved back: it lies where it is drawn', async () => {
    const { keel, save, left, lacks } = await half();
    keel.fault({ on: (r) => r.m === 'PATCH', then: 'lose' });
    const r = stopped(await save(movePin(left, left.pins[0].id, 300, 300)));
    const back = movePin(r.draft, left.pins[0].id, 10, 7);
    expect((await save(back)).ok).toBe(true);
    expect(lacks(back)).toBe('');
  });

  /** Moved here, landed unheard, then moved by somebody else, and told. */
  async function told() {
    const { keel, save, left } = await half();
    const { id } = left.pins[0];
    keel.fault({ on: (r) => r.m === 'PATCH', then: 'lose' });
    const r = stopped(await save(movePin(left, id, 300, 300)));
    keel.patchDirect(W, 'pin', id, { x: 555, y: 556 });
    const told = stopped(await save(r.draft));
    expect(told).toMatchObject({ why: 'changed', rows: [{ id, type: 'pin' }] });
    expect(keel.row(W, 'pin', id)).toMatchObject({ x: 555, y: 556 });
    return { keel, save, id, told };
  }

  it('and moved by somebody else after it landed: told, theirs is left, or moved here once more', async () => {
    const a = await told();
    expect(await a.save(a.told.draft)).toMatchObject({ ok: true, theirs: [{ id: a.id }] });
    expect(a.keel.row(W, 'pin', a.id)).toMatchObject({ x: 555, y: 556 });
    const b = await told();
    expect((await b.save(movePin(b.told.draft, b.id, 20, 21))).ok).toBe(true);
    expect(b.keel.row(W, 'pin', b.id)).toMatchObject({ x: 20, y: 21 });
  });

  it('met by somebody else’s write in the moment between: the person hears that theirs is not in', async () => {
    const { keel, save, left } = await half();
    const { id } = left.pins[0];
    keel.fault({ on: (r) => r.m === 'PATCH', then: () => (keel.patchDirect(W, 'pin', id, { x: 555 }), null) });
    expect(stopped(await save(movePin(left, id, 300, 7)))).toMatchObject({ why: 'changed', rows: [{ id }] });
    expect(keel.row(W, 'pin', id)!.x).toBe(555);
  });
});

it('a map whose Location is gone from the world is saved without it', async () => {
  const d = draft(1, { location: LOC });
  const { keel, save, lacks } = await setup(d);
  keel.deleteDirect(W, 'location', LOC);
  const r = stopped(await save(d));
  expect(r).toMatchObject({ why: 'row', row: { id: d.id, type: 'map', field: 'location' }, words: 'The Location this map belongs to is no longer in Sikelia. Take it off the map, then press Save.' });
  const without = setLocation(r.draft, null);
  expect((await save(without)).ok).toBe(true);
  expect(lacks(without)).toBe('');
});

it('a map saved whose copy could not be deleted is done: no later press touches the world', async () => {
  const d = draft();
  const { keel, save, giveUp, store, read } = await setup(d);
  const stuck = { put: store.put.bind(store), delete: async () => ({ ok: false as const, why: 'refused' as const, words: STORE_WORDS.refused }) };
  expect(await save(d, { store: stuck })).toMatchObject({ ok: true, notKept: SAVED_KEPT_LINE });
  const list = await store.list();
  expect(list.ok && list.value[0]).toMatchObject({ saved: true, halfSaved: false });
  keel.deleteDirect(W, 'pin', d.pins[0].id);
  const calls = keel.log.length;
  const kept = (await read(store))!;
  expect(stopped(await giveUp(kept)).why).toBe('done');
  expect(await save(kept)).toMatchObject({ ok: true, notKept: null });
  expect([keel.log.length, await read()]).toEqual([calls, null]);
});

it('a member who may not change the rows of another is told that', async () => {
  const { save, left, client } = await half();
  const r = stopped(await save(movePin(left, left.pins[0].id, 300, 300), { client: client(BEN, '2') }));
  expect([r.why, r.words]).toEqual(['key', expect.stringContaining('another member')]);
});

it('an answer that is not the server’s is said as that, and the next press goes through', async () => {
  const page = { status: 200, headers: { 'content-type': 'text/html' }, body: '<html>sign in to the wifi</html>' };
  const empty = { status: 200, headers: { 'content-type': 'application/json' }, body: '{}' };
  const cut = { ...empty, body: '{"errors":false,"items":[{"sta' };
  for (const then of [page, empty, cut]) {
    for (const path of ['/me/', '/bulk/', '/map/']) {
      const d = draft(8);
      const { keel, save, lacks } = await setup(d);
      keel.fault({ on: (r) => r.path === path, then });
      const r = stopped(await save(d));
      expect([path, r.why, r.words]).toEqual([path, 'lost', expect.stringContaining('not from OnlyWorlds')]);
      expect((await save(r.draft)).ok).toBe(true);
      expect(lacks(d)).toBe('');
    }
  }
});

// ---- every call of a save cut, and what may happen before the next press

const PRESSES = 5;

/** Pressed until it says saved or stops twice for the same reason; every press is held to the promise. */
async function toEnd(s: Setup, d: Draft, said: string[], allowed: (lacks: string) => boolean, presses: ((x: Draft) => Promise<Saved | Stopped>)[] = []): Promise<string> {
  for (let i = 0; i < PRESSES; i++) {
    const now = (await s.read(s.store)) ?? d;
    const r = await (presses[i] ?? ((x: Draft) => s.save(x, { batchRows: 6 })))(now);
    said.push(r.ok ? 'saved' : r.why);
    const lacks = s.lacks(d);
    const kept = await s.read();
    if (r.ok) return !allowed(lacks) ? `said saved, and the world lacks ${lacks}` : kept ? 'saved, and still on the computer' : '';
    if (!kept && !allowed(lacks)) return `the only copy is gone, and the world lacks ${lacks}`;
    if (said.length > 1 && said.at(-1) === said.at(-2)) return said.at(-1) === 'elsewhere' && !kept ? '' : `stuck at ${r.why}: ${r.words}`;
  }
  return 'no end to it';
}

const whole = (lacks: string) => lacks === '';
/** What a cell came to: `bad` when a promise broke, and what somebody else's hand leaves otherwise than drawn. Null: nothing was there yet for it to happen to. */
type Came = { bad: string; may?: string } | null;
type Act = (s: Setup, d: Draft, said: string[]) => Promise<Came>;
const ended = async (s: Setup, d: Draft, said: string[], presses?: Parameters<typeof toEnd>[4]): Promise<Came> => ({ bad: await toEnd(s, d, said, whole, presses) });

const BETWEEN: Record<string, Act> = {
  'nothing': ended,
  'the map deleted': async (s, d, said) => {
    if (!s.keel.row(W, 'map', d.id)) return null;
    s.keel.deleteDirect(W, 'map', d.id);
    return ended(s, d, said);
  },
  'a zone deleted': async (s, d, said) => {
    if (!s.keel.row(W, 'zone', d.zones[0].id)) return null;
    s.keel.deleteDirect(W, 'zone', d.zones[0].id);
    return ended(s, d, said);
  },
  'a pin moved by someone': async (s, d, said) => {
    const { id } = d.pins[0];
    if (!s.keel.row(W, 'pin', id)) return null;
    s.keel.patchDirect(W, 'pin', id, { x: 555 });
    const may = 'pin.x';
    const bad = await toEnd(s, d, said, (l) => l === may);
    return { bad: bad || (s.keel.row(W, 'pin', id)!.x !== 555 ? 'their pin was moved back' : said.includes('changed') ? '' : 'their move was not told'), may };
  },
  'another tab finished': async (s, d, said) => {
    const stale = (await s.read(s.store))!;
    const other = s.tab();
    const r = await s.save((await s.read(other))!, { store: other, batchRows: 6 });
    if (!r.ok) return { bad: `the other tab stopped: ${r.words}` };
    return ended(s, d, said, [() => s.save(stale, { batchRows: 6 }), () => s.save(stale, { batchRows: 6 })]);
  },
  'another tab finished, and Give up pressed here': async (s, _d, said) => {
    const stale = (await s.read(s.store))!;
    const other = s.tab();
    const r = await s.save((await s.read(other))!, { store: other, batchRows: 6 });
    if (!r.ok) return { bad: `the other tab stopped: ${r.words}` };
    // Where nothing was ever sent from here, the map there is still this draft's own, and is found.
    const g = await s.giveUp(stale);
    said.push(g.ok ? 'given up' : `give up: ${g.why}`);
    return { bad: g.ok ? 'said given up, and the map is there' : '' };
  },
  'another world’s key': async (s, d, said) => {
    const came = await ended(s, d, said, [(x) => s.save(x, { client: s.client(KEY2), batchRows: 6 })]);
    return s.ids(W2).length ? { bad: 'something was written in the other world' } : came;
  },
  'Give up, then Save': async (s, d, said) => {
    const g = await s.giveUp((await s.read(s.store))!);
    said.push(g.ok ? 'given up' : `give up: ${g.why}`);
    return onMap(s) ? { bad: 'given up, and part of the map is left' } : ended(s, d, said);
  },
};

/** Rows of a map in the world, whoever's: elements are not. */
const onMap = (s: Setup) => TYPES.filter((t) => t !== 'location').reduce((n, t) => n + s.keel.rows(W, t).length, 0);

/** Give up pressed after this: either all of the map goes, or, with somebody's hand in it, none. */
const GIVING: Record<string, (s: Setup, d: Draft) => 'goes' | 'stays' | null> = {
  'a placed element deleted, then Give up': (s, d) => (s.keel.row(W, 'pin', d.pins[0].id) ? (s.keel.deleteDirect(W, 'character', ADA), 'goes') : null),
  'somebody’s own pin, then Give up': (s, d) => (s.keel.row(W, 'map', d.id) ? (drop(s, d, 'p-ben'), 'stays') : null),
  'a pin renamed, then Give up': (s, d) => (s.keel.row(W, 'pin', d.pins[0].id) ? (s.keel.patchDirect(W, 'pin', d.pins[0].id, { name: 'Ada was murdered here' }), 'stays') : null),
};

/** New elements and a region only: a map that any world would take. */
function sketched(): Draft {
  let d = draft(0);
  for (let i = 0; i < 3; i++) d = typeSketches(addSketch(d, `Inn ${i}`, 20 + i, 9).draft, 'location');
  return d;
}

/** The call at this place of a press is cut, or something happens at it. Answers what it was, or '' when the press had fewer. */
function atCall(s: Setup, k: number, then: unknown): { cut: string } {
  const at = { cut: '' };
  let n = 0;
  s.keel.fault({ on: (r) => ++n === k && !!(at.cut = `${r.m} ${r.path.replace(/[0-9a-f-]{36}/, '…')}`), then });
  return at;
}

const HOWS = ['lose', 'drop', 'late'] as const;
const heldIn = async (s: Setup) => ((await s.read()) ? 'the draft' : 'nothing');

describe('each call of a save cut, and something happening before the next press', () => {
  const rows: string[] = [];
  let empty = 0;
  const tell = (...cells: string[]) => rows.push(`| ${cells.join(' | ')} |`);

  for (const [what, act] of Object.entries(BETWEEN)) {
    it(`${what}: no press says saved while something drawn is missing, and the only copy never goes`, async () => {
      const bad: string[] = [];
      for (const how of HOWS) {
        for (let k = 1; ; k++) {
          const d = what === 'another world’s key' ? sketched() : draft(5);
          const s = await setup(d);
          const at = atCall(s, k, how);
          await s.save(d, { batchRows: 6 });
          s.keel.clearFaults();
          if (!at.cut) break;
          const said: string[] = [];
          const came = await act(s, d, said);
          if (!came) {
            empty++;
            continue;
          }
          // Late means late: what was held back lands after all of it, and changes nothing.
          s.keel.land();
          const world = s.lacks(d);
          const wrong = came.bad || (world === (came.may ?? '') ? '' : `in the end the world lacks ${world}`) || (s.ids().length === saveItems(d, '').length ? '' : `${s.ids().length} rows for ${saveItems(d, '').length}`);
          if (wrong) bad.push(`${how} ${k} (${at.cut}): ${wrong} [${said}]`);
          tell(what, how, `${k} ${at.cut}`, said.join(', '), world || 'whole', await heldIn(s));
        }
      }
      expect(bad).toEqual([]);
    }, 120_000);
  }

  for (const [what, act] of Object.entries(GIVING)) {
    it(`${what}: all of the map goes, or none of it`, async () => {
      const bad: string[] = [];
      for (const how of HOWS) {
        for (let k = 1; ; k++) {
          const d = draft(5);
          const s = await setup(d);
          const at = atCall(s, k, how);
          await s.save(d, { batchRows: 6 });
          s.keel.clearFaults();
          if (!at.cut) break;
          const want = act(s, d);
          if (!want) {
            empty++;
            continue;
          }
          const before = s.ids();
          const g = await s.giveUp((await s.read(s.store)) ?? d);
          const said = g.ok ? 'given up' : `give up: ${g.why}`;
          const wrong = want === 'goes' ? (g.ok && !onMap(s) && !s.keel.media.size ? '' : 'part of it is left') : !g.ok && s.ids().join() === before.join() && s.keel.media.size === 1 ? '' : 'something was taken out';
          if (wrong) bad.push(`${how} ${k} (${at.cut}): ${wrong} [${said}]`);
          tell(what, how, `${k} ${at.cut}`, said, want === 'goes' ? 'nothing of the map' : 'as it was', await heldIn(s));
        }
      }
      expect(bad).toEqual([]);
    }, 120_000);
  }

  it('no note kept, then Give up: what is there is said and left, and what is not there is forgotten', async () => {
    const bad: string[] = [];
    for (const how of HOWS) {
      for (let k = 1; ; k++) {
        const d = draft(5);
        const s = await setup(d);
        const at = atCall(s, k, how);
        await s.save(d, { batchRows: 6, store: cramped(s), unkept: true });
        s.keel.clearFaults();
        if (!at.cut) break;
        const before = s.ids();
        const pictures = s.keel.media.size;
        const g = await s.giveUp((await s.read(s.store))!);
        const said = [g.ok ? 'given up' : `give up: ${g.why}`];
        let wrong = onMap(s) ? (!g.ok && s.ids().join() === before.join() && s.keel.media.size === pictures ? '' : 'said given up, or took a part, with the map there') : '';
        // What was on its way lands: the next press finds it.
        s.keel.land();
        if (onMap(s) && g.ok) wrong ||= 'forgotten, and the map came after';
        if (onMap(s) && !g.ok) {
          const again = await s.giveUp((await s.read(s.store))!);
          said.push(again.ok ? 'given up' : `give up: ${again.why}`);
          if (again.ok) wrong ||= 'said given up with the map there';
        }
        if (wrong) bad.push(`${how} ${k} (${at.cut}): ${wrong} [${said}]`);
        tell('no note kept, then Give up', how, `${k} ${at.cut}`, said.join(', '), onMap(s) ? 'as it was' : 'nothing of the map', await heldIn(s));
      }
    }
    expect(bad).toEqual([]);
  }, 120_000);

  for (const press of ['Save', 'Give up'] as const) {
    it(`a batch with no answer is written at each call of the next ${press}`, async () => {
      const bad: string[] = [];
      for (const batch of [1, 2]) {
        for (let j = 1; ; j++) {
          const d = draft(5);
          const s = await setup(d);
          let n = 0;
          s.keel.fault({ on: (r) => isBulk(r) && ++n === batch, then: 'late' });
          await s.save(d, { batchRows: 6 });
          s.keel.clearFaults();
          const at = atCall(s, j, () => (s.keel.land(), null));
          const said: string[] = [];
          let wrong = '';
          if (press === 'Save') wrong = await toEnd(s, d, said, whole);
          else {
            let g: GaveUp;
            do {
              g = await s.giveUp((await s.read(s.store))!);
              said.push(g.ok ? 'given up' : `give up: ${g.why}`);
            } while (!g.ok && said.length < 3);
            if (!g.ok) wrong = 'never given up';
          }
          s.keel.clearFaults();
          if (!at.cut) break;
          wrong ||= press === 'Save' ? s.lacks(d) : onMap(s) || s.keel.media.size ? `${onMap(s)} rows and ${s.keel.media.size} pictures are left` : '';
          if (wrong) bad.push(`batch ${batch} at ${j} (${at.cut}): ${wrong} [${said}]`);
          tell(`batch ${batch} written during the next ${press}`, 'late', `${j} ${at.cut}`, said.join(', '), press === 'Save' ? s.lacks(d) || 'whole' : 'nothing of the map', await heldIn(s));
        }
      }
      expect(bad).toEqual([]);
    }, 120_000);
  }

  it('each call of a give up cut, then Save: the map is there, whole', async () => {
    const bad: string[] = [];
    for (const how of HOWS) {
      for (let k = 1; ; k++) {
        const d = draft(3);
        const s = await half(d);
        const at = atCall(s, k, how);
        const g = await s.giveUp(s.left);
        s.keel.clearFaults();
        if (!at.cut) break;
        const said = [g.ok ? 'given up' : `give up: ${g.why}`];
        const b = await toEnd(s, d, said, whole);
        if (b) bad.push(`${how} ${k} (${at.cut}): ${b} [${said}]`);
        s.keel.land();
        const after = s.lacks(d);
        // Not guarded, and said at the head of save-draft.ts: a delete carried out after the save still takes its one thing out.
        if (after && !(how === 'late' && /DELETE|\/v1\/remove/.test(at.cut))) bad.push(`${how} ${k} (${at.cut}): in the end the world lacks ${after}`);
        tell('Save, after a give up cut', how, `${k} ${at.cut}`, said.join(', '), after ? `whole, then ${after} by the late call` : 'whole', await heldIn(s));
      }
    }
    expect(bad).toEqual([]);
    expect(rows.length).toBeGreaterThan(300);
    if ((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.TABLE) console.log(`TABLE ${rows.length}, and ${empty} left out\n${rows.join('\n')}`);
  }, 120_000);
});
