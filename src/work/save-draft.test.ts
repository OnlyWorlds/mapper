import { describe, expect, it } from 'vitest';
import { keelFetch, playedKeel } from '../../walk/keel.mjs';
import { addPin, addSketch, addZone, changeZone, keptForm, movePin, newDraft, removePin, removeSketch, renameMap, typeSketches, type Draft } from '../core/draft';
import { saveItems } from '../core/draft-save';
import { ReadQueue } from '../net/api';
import { STORE_WORDS, type Answer } from '../net/drafts';
import { WriteClient } from '../net/write';
import { giveUpSave, saveDraft, SAVED_KEPT_LINE, UNKEPT_LINE, type Saved, type Stopped } from './save-draft';

const W = '0195e000-0000-7000-8000-000000000001';
const W2 = '0195e000-0000-7000-8000-000000000002';
const ADA = '0195e000-0000-7000-8000-000000000003';
const KEY = 'ow_w_owner000000000000000000000000';
const KEY2 = 'ow_w_other000000000000000000000000';
const PICTURE = new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1, 2, 3])], { type: 'image/webp' });
const TYPES = ['map', 'zone', 'location', 'pin', 'marker'];

function setup({ pin = null as string | null, ticketsPerDay = undefined as number | undefined, imageRoom = undefined as number | undefined } = {}) {
  const keel = playedKeel({
    worlds: [
      { id: W, name: 'Sikelia', pin, owner: 'acc', ticketsPerDay, imageRoom, rows: { character: [{ id: ADA, name: 'Ada' }] } },
      { id: W2, name: 'Other', owner: 'acc', rows: { character: [] } },
    ],
    keys: { [KEY]: { world: W, scope: 'write', kind: 'owner', role: 'owner', account: 'acc' }, [KEY2]: { world: W2, scope: 'write', kind: 'owner', role: 'owner', account: 'acc' } },
  });
  const clientOf = (key = KEY) => new WriteClient({ key, pin: null, queue: new ReadQueue(), fetch: keelFetch(keel), timeoutMs: 2000 });
  // The computer's store, as far as a save uses it: what is kept is the kept form.
  const kept = new Map<string, Draft>();
  const store = {
    async put(d: Draft): Promise<Answer<void>> {
      kept.set(d.id, structuredClone(keptForm(d)));
      return { ok: true, value: undefined };
    },
    async delete(id: string): Promise<Answer<void>> {
      kept.delete(id);
      return { ok: true, value: undefined };
    },
  };
  /** The world holds this draft once: every row of it with the draft's own values, and no other but those that stay. */
  const whole = (d: Draft, stays: string[] = []) => {
    const url = `https://media.onlyworlds.com/u/${W}/${d.id}.webp`;
    const want = saveItems(d, url);
    expect(TYPES.flatMap((t) => keel.rows(W, t).map((r) => r.id)).sort()).toEqual([...want.map((i) => i.element.id), ...stays].sort());
    for (const i of want) expect(keel.row(W, i.type, i.element.id)).toMatchObject(i.element);
    expect([...keel.media.keys()]).toEqual([`u/${W}/${d.id}.webp`]);
  };
  /** Nothing of the map is left: only the new elements, which are the world's. */
  const empty = (stays: string[] = []) => expect([TYPES.flatMap((t) => keel.rows(W, t).map((r) => r.id)), [...keel.media.keys()]]).toEqual([stays, []]);
  return { keel, client: clientOf(), clientOf, store, kept, whole, empty };
}

/** A map with some of everything; `pins` past a batch's rows makes the save two batches. */
function draft(pins = 2, world: { id: string; name: string; private: boolean } | null = { id: W, name: 'Sikelia', private: false }): Draft {
  let d = newDraft({ name: 'Coast', picture: { width: 800, height: 600, type: 'image/webp', bytes: PICTURE.size }, world });
  if (world) for (let i = 0; i < pins; i++) d = addPin(d, { id: ADA, type: 'character', name: 'Ada' }, i % 800, 7).draft;
  d = typeSketches(addSketch(d, 'Old mill', 9, 9).draft, 'location');
  d = addZone(d, 'polygon', [[1, 1], [90, 1], [90, 90]], { name: 'Reach' }).draft;
  return addZone(d, 'line', [[1, 1], [9, 1]]).draft;
}

const stopped = (r: Saved | Stopped | { ok: true }) => {
  expect(r.ok).toBe(false);
  return r as Stopped;
};

describe('a save', () => {
  it('sends the picture, then the rows in batches of at most 1,000, then reads the map again, and leaves the computer', async () => {
    const { keel, client, store, kept, whole } = setup();
    const d = draft(1000);
    const steps: string[] = [];
    const r = (await saveDraft(d, PICTURE, { client, store, onStep: (s) => steps.push(`${s.at} ${s.done}/${s.of}`) })) as Saved;
    expect(r).toMatchObject({ ok: true, map: d.id, notKept: null });
    whole(d);
    expect(keel.writes).toEqual(['POST /media/ticket', 'POST /v1/upload', 'POST /bulk/', 'POST /bulk/']);
    expect(steps.slice(0, 3)).toEqual(['picture 0/1', 'picture 1/1', 'rows 0/1010']);
    expect(steps.at(-1)).toBe('reading 1/1');
    expect(kept.size).toBe(0);
    // What the page goes on with: every row, each with the seq an edit needs.
    expect([...r.rows.values()].flat()).toHaveLength(1010);
    for (const row of [...r.rows.values()].flat()) expect(row.change_seq).toEqual(expect.any(Number));
  });

  it('the upload goes on its ticket alone, never with the key, and no batch carries an Idempotency-Key', async () => {
    const { keel, client, store } = setup();
    await saveDraft(draft(), PICTURE, { client, store });
    const up = keel.log.find((l) => l.path === '/v1/upload')!;
    expect([up.key, up.pin, up.bearer?.startsWith('v1.')]).toEqual([null, null, true]);
    for (const l of keel.log.filter((x) => x.path === '/bulk/')) {
      expect(l.idem).toBeNull();
      expect(JSON.parse(l.body!)).toMatchObject({ atomic: true, create_only: true });
    }
  });

  it('asks for a world and for each sketch’s type before anything is sent', async () => {
    const { keel, client, store } = setup();
    expect(stopped(await saveDraft(draft(0, null), PICTURE, { client, store })).why).toBe('needs');
    expect(stopped(await saveDraft(addSketch(draft(), 'Inn', 1, 1).draft, PICTURE, { client, store })).why).toBe('needs');
    expect(keel.log).toEqual([]);
  });
});

describe('a save cut short and pressed again', () => {
  // Every call in turn: its answer lost after it landed, the call lost before it did, a gateway's page.
  for (const how of ['lose', 'drop', 'gateway'] as const) {
    it(`ends in one map with every row once, whichever call is cut (${how})`, async () => {
      let k = 1;
      for (; ; k++) {
        const { keel, client, store, kept, whole } = setup();
        const d = draft(8);
        let n = 0;
        let cut = false;
        keel.fault({ on: () => ++n === k && (cut = true), then: how });
        const first = await saveDraft(d, PICTURE, { client, store, batchRows: 12 });
        if (!cut) {
          expect(first.ok).toBe(true);
          break;
        }
        expect(stopped(first)).toMatchObject({ why: 'lost' });
        // Read back from the computer, as after a reload.
        const again = await saveDraft(structuredClone(kept.get(d.id)!), PICTURE, { client, store, batchRows: 12 });
        expect(again.ok, `call ${k}: ${(again as Stopped).words}`).toBe(true);
        whole(d);
        expect(kept.size).toBe(0);
      }
      // A ticket, an upload, two batches, and the reads: none was skipped.
      expect(k).toBeGreaterThan(8);
    }, 60_000);
  }

  it('cut twice, at the same call or at the next, still ends in one map', async () => {
    for (let k = 1; k <= 8; k++) {
      const { keel, client, store, kept, whole } = setup();
      const d = draft(8);
      for (const at of [k, k + 1]) {
        let n = 0;
        keel.fault({ on: () => ++n === at, then: 'lose' });
        const now = kept.get(d.id) ?? d;
        await saveDraft(structuredClone(now), PICTURE, { client, store, batchRows: 12 });
        keel.clearFaults();
      }
      if (kept.size) expect((await saveDraft(structuredClone(kept.get(d.id)!), PICTURE, { client, store, batchRows: 12 })).ok).toBe(true);
      whole(d);
    }
  });

  /** A first press whose last batch landed and whose answer was lost. */
  async function half(d: Draft) {
    const s = setup();
    s.keel.fault({ on: (r) => r.path === '/bulk/', then: 'lose' });
    const r = stopped(await saveDraft(d, PICTURE, s));
    return { ...s, left: r.draft };
  }

  it('a batch part of which is in already: the held rows are left, and only the rest is sent, without them', async () => {
    const { keel, client, store, whole, left } = await half(draft());
    const more = addPin(addZone(left, 'line', [[5, 5], [6, 6]]).draft, { id: ADA, type: 'character', name: 'Ada' }, 44, 44).draft;
    const from = keel.log.length;
    expect((await saveDraft(more, PICTURE, { client, store })).ok).toBe(true);
    whole(more);
    const sent = keel.log.slice(from).filter((l) => l.path === '/bulk/').map((l) => JSON.parse(l.body!).items.length);
    expect(sent).toEqual([saveItems(more, '').length, 4]);
  });

  it('what was changed on the draft in between reaches the world: moved, renamed, coloured, taken off', async () => {
    const { client, store, whole, left } = await half(draft(3));
    let d = renameMap(movePin(left, left.pins[0].id, 300, 301), 'North coast');
    d = changeZone(d, d.zones[0].id, { color: '#224466' });
    const mill = d.sketches[0].element;
    d = removeSketch(removePin(d, d.pins[1].id), d.sketches[0].id);
    expect(await saveDraft(d, PICTURE, { client, store })).toMatchObject({ ok: true, stays: [{ id: mill, type: 'location', name: 'Old mill' }], words: '“Old mill” stays in Sikelia.' });
    whole(d, [mill]);
  });

  it('what someone else changed in the world meanwhile is told once, and left as they made it', async () => {
    const { keel, client, store, left } = await half(draft());
    const [a, b] = left.pins;
    keel.patchDirect(W, 'pin', a.id, { x: 555 });
    const first = stopped(await saveDraft(movePin(left, b.id, 9, 99), PICTURE, { client, store }));
    expect(first).toMatchObject({ why: 'changed', rows: [{ id: a.id, type: 'pin' }] });
    expect(first.words).toContain('“Ada” on the map was changed in Sikelia since');
    const r = (await saveDraft(first.draft, PICTURE, { client, store })) as Saved;
    expect(r).toMatchObject({ ok: true, theirs: [{ id: a.id, type: 'pin' }] });
    expect([keel.row(W, 'pin', a.id)!.x, keel.row(W, 'pin', b.id)!.y]).toEqual([555, 99]);
    expect(r.rows.get('pin')!.find((p) => p.id === b.id)!.y).toBe(99);
  });

  it('a row taken out of the world meanwhile is made again with the rest', async () => {
    const { keel, client, store, whole, left } = await half(draft());
    keel.deleteDirect(W, 'pin', left.pins[0].id);
    expect((await saveDraft(left, PICTURE, { client, store })).ok).toBe(true);
    whole(left);
  });

  it('never goes on in another world: the one it was begun in is the one it ends in', async () => {
    const { keel, clientOf, store, left } = await half(draft(0));
    const other = { ...left, world: { id: W2, name: 'Other', private: false } };
    expect(stopped(await saveDraft(other, PICTURE, { client: clientOf(KEY2), store })).why).toBe('elsewhere');
    expect(keel.rows(W2, 'map')).toEqual([]);
  });
});

describe('a save the server refuses', () => {
  it('the PIN is asked for before anything is written; set, the same press goes through', async () => {
    const { keel, client, store, whole, kept } = setup({ pin: '4821' });
    const d = draft();
    expect(stopped(await saveDraft(d, PICTURE, { client, store }))).toMatchObject({ why: 'pin', wrong: false });
    client.setPin('1111');
    expect(stopped(await saveDraft(kept.get(d.id)!, PICTURE, { client, store }))).toMatchObject({ why: 'pin', wrong: true });
    expect(keel.rows(W, 'map')).toEqual([]);
    client.setPin('4821');
    expect((await saveDraft(kept.get(d.id)!, PICTURE, { client, store })).ok).toBe(true);
    whole(d);
    expect(JSON.stringify([...kept.values()])).not.toMatch(/4821|1111|ow_w_/);
  });

  it('a day’s pictures used up is said at once, never waited out; a full account is said as that', async () => {
    const a = setup({ ticketsPerDay: 0 });
    expect(stopped(await saveDraft(draft(), PICTURE, a)).why).toBe('wait');
    expect(a.keel.log.map((l) => l.path)).toEqual(['/me/', '/media/ticket']);
    expect(stopped(await saveDraft(draft(), PICTURE, setup({ imageRoom: 5 }))).why).toBe('room');
    expect(stopped(await saveDraft(draft(), PICTURE, setup({ imageRoom: 0 }))).why).toBe('room');
  });

  it('a row refused is named and nothing of its batch is in; without it, the save goes through', async () => {
    const { keel, client, store, whole } = setup();
    const gone = addPin(draft(), { id: '0195e000-0000-7000-8000-0000000000aa', type: 'character', name: 'Ben' }, 3, 3);
    const r = stopped(await saveDraft(gone.draft, PICTURE, { client, store }));
    expect(r).toMatchObject({ why: 'row', row: { id: gone.id, type: 'pin' } });
    expect(r.words).toContain('Ben');
    expect(keel.rows(W, 'map')).toEqual([]);
    const d = removePin(r.draft, gone.id!);
    expect((await saveDraft(d, PICTURE, { client, store })).ok).toBe(true);
    whole(d);
  });

  it('an id another world holds is never taken for a row of ours that is in', async () => {
    const { keel, client, store } = setup();
    const d = draft();
    keel.worlds.get(W2)!.rows.get('zone')!.set(d.zones[0].id, { id: d.zones[0].id, change_seq: 1 });
    expect(stopped(await saveDraft(d, PICTURE, { client, store })).why).toBe('elsewhere');
    expect(keel.rows(W, 'map')).toEqual([]);
  });

  it('a key for another world writes nothing', async () => {
    const { keel, clientOf, store } = setup();
    expect(stopped(await saveDraft(draft(), PICTURE, { client: clientOf(KEY2), store }))).toMatchObject({ why: 'key', draft: { save: null } });
    expect([keel.rows(W2, 'map'), keel.media.size]).toEqual([[], 0]);
  });

  it('a draft another tab changed is not sent; one the computer cannot keep is once the person says so', async () => {
    const { keel, client, whole } = setup();
    const no = (why: 'elsewhere' | 'full') => async (): Promise<Answer<void>> => ({ ok: false, why, words: STORE_WORDS[why] });
    expect(stopped(await saveDraft(draft(), PICTURE, { client, store: { put: no('elsewhere'), delete: no('elsewhere') } })).why).toBe('elsewhere');
    expect(keel.log).toEqual([]);
    const d = draft();
    const full = { client, store: { put: no('full'), delete: no('full') } };
    expect(stopped(await saveDraft(d, PICTURE, full))).toMatchObject({ why: 'unkept', words: UNKEPT_LINE, notKept: STORE_WORDS.full });
    expect(keel.log).toEqual([]);
    expect(await saveDraft(d, PICTURE, { ...full, unkept: true })).toMatchObject({ ok: true, notKept: SAVED_KEPT_LINE });
    whole(d);
  });

  it('a private world’s element names are read again for their Pins, and still not kept', async () => {
    const { keel, client, store, kept } = setup();
    const d = keptForm(draft(2, { id: W, name: 'Sikelia', private: true }));
    expect(d.pins[0].element.name).toBeNull();
    // Cut before the batch lands: the names are read anew at the second press too.
    keel.fault({ on: (r) => r.path === '/bulk/', then: 'drop' });
    stopped(await saveDraft(d, PICTURE, { client, store }));
    expect(JSON.stringify(kept.get(d.id))).not.toContain('Ada');
    expect((await saveDraft(kept.get(d.id)!, PICTURE, { client, store })).ok).toBe(true);
    expect(d.pins.map((p) => keel.row(W, 'pin', p.id)!.name)).toEqual(['Ada', 'Ada']);
  });
});

describe('a save given up', () => {
  const now = async () => {};
  async function half() {
    const s = setup();
    const d = draft(4);
    s.keel.fault({ on: (r) => r.path === '/bulk/', then: 'lose' });
    return { ...s, left: stopped(await saveDraft(d, PICTURE, s)).draft };
  }

  it('takes out the map, all it put on it and the picture, leaves the new element, and keeps the draft as one never saved', async () => {
    const { client, store, kept, empty, whole, left } = await half();
    const r = await giveUpSave(left, { client, store, sleep: now });
    const mill = left.sketches[0].element;
    expect(r).toMatchObject({ ok: true, draft: { save: null }, stays: [{ id: mill, type: 'location', name: 'Old mill' }], words: '“Old mill” stays in Sikelia.' });
    empty([mill]);
    expect(kept.get(left.id)!.pins).toHaveLength(4);
    expect((await saveDraft(kept.get(left.id)!, PICTURE, { client, store })).ok).toBe(true);
    whole(left);
  });

  it('cut at any call and pressed again, it ends with nothing left', async () => {
    let k = 1;
    for (; ; k++) {
      const { keel, client, store, kept, empty, left } = await half();
      let n = 0;
      let cut = false;
      keel.fault({ on: () => ++n === k && (cut = true), then: 'lose' });
      const first = await giveUpSave(left, { client, store, sleep: now });
      if (!cut) break;
      expect(stopped(first).why).toBe('lost');
      let again = await giveUpSave(kept.get(left.id)!, { client, store, sleep: now });
      if (!again.ok) {
        // The removal's ticket was handed out and its answer lost: the server holds it for ten minutes.
        expect(again.why).toBe('wait');
        for (const t of keel.tickets.values()) (t as unknown as { removalAt: null }).removalAt = null;
        again = await giveUpSave(kept.get(left.id)!, { client, store, sleep: now });
      }
      expect(again.ok).toBe(true);
      empty([left.sketches[0].element]);
    }
    expect(k).toBeGreaterThan(18);
  }, 60_000);

  it('waits a moment for a picture not yet recorded, and says so when it is not settled', async () => {
    const { keel, client, store, left } = await half();
    for (const t of keel.tickets.values()) t.reported = false;
    let slept = 0;
    const record = async (ms: number) => {
      slept += ms;
      for (const t of keel.tickets.values()) t.reported = true;
    };
    expect((await giveUpSave(left, { client, store, sleep: record })).ok).toBe(true);
    expect(slept).toBe(2000);
    const b = await half();
    for (const t of b.keel.tickets.values()) t.reported = false;
    expect(stopped(await giveUpSave(b.left, { client: b.client, store: b.store, sleep: now }))).toMatchObject({ why: 'wait', words: 'The map is out of the world. OnlyWorlds is still settling its picture: press it again in ten minutes.' });
  });

  it('a picture the media host refused: given up, it says that the map is not there, never that it was taken out', async () => {
    const { keel, client, store, kept } = setup();
    const d = draft();
    keel.fault({ on: (r) => /upload/.test(r.path), then: { status: 413, headers: { 'content-type': 'application/json' }, body: '{"error":{"code":"too_large","message":"No."}}' } });
    stopped(await saveDraft(d, PICTURE, { client, store }));
    const got = stopped(await giveUpSave(kept.get(d.id)!, { client, store, sleep: now }));
    expect([got.why, got.words]).toEqual(['wait', 'The map is not in the world, and its picture may not be there either. OnlyWorlds is still settling that: press it again in ten minutes.']);
    expect(keel.rows(W, 'map').some((m) => m.id === d.id)).toBe(false);
  });

  it('is refused once someone else has a Pin on the map: nothing is taken out', async () => {
    const { keel, client, store, left } = await half();
    keel.worlds.get(W)!.rows.get('pin')!.set('theirs', { id: 'theirs', map: left.id, change_seq: 1 });
    const before = keel.writes.length;
    expect(stopped(await giveUpSave(left, { client, store, sleep: now })).why).toBe('elsewhere');
    expect(keel.writes.length).toBe(before);
  });

  it('one never begun has nothing to give up: in no world nothing is asked, in one only whether it is there', async () => {
    const { keel, client, store } = setup();
    const none = draft(0, null);
    expect(await giveUpSave(none, { client, store })).toEqual({ ok: true, draft: none, stays: [], words: null, notKept: null });
    expect(keel.log).toEqual([]);
    expect(await giveUpSave(draft(), { client, store })).toMatchObject({ ok: true, draft: { save: null }, stays: [], words: null, notKept: null });
    expect(keel.writes).toEqual([]);
  });
});
