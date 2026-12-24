import { describe, expect, it } from 'vitest';
import { playedIdb } from '../../walk/idb.mjs';
import { keelFetch, playedKeel } from '../../walk/keel.mjs';
import { addSketch, newDraft, summaryOf, type Draft } from '../core/draft';
import { LAST_CHANGE_LINE } from '../core/draft-words';
import { readOutline } from '../core/outline';
import { movePoint, removePoint } from '../core/outline';
import { ReadQueue } from '../net/api';
import { DraftStore, STORE_WORDS } from '../net/drafts';
import { WriteClient } from '../net/write';
import { DraftBoard } from './draft-board';
import type { Stopped } from './save-draft';

const W = '0195e000-0000-7000-8000-000000000001';
const ADA = '0195e000-0000-7000-8000-000000000003';
const KEY = 'ow_w_owner000000000000000000000000';
const PICTURE = new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1, 2, 3])], { type: 'image/webp' });
const el = { id: ADA, type: 'character', name: 'Ada' };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (is: () => boolean) => {
  for (let i = 0; i < 200 && !is(); i++) await sleep(5);
  expect(is()).toBe(true);
};

async function setup({ world = { id: W, name: 'Sikelia', private: false } as { id: string; name: string; private: boolean } | null, full = false } = {}) {
  const idb = playedIdb();
  const store = new DraftStore(() => idb);
  const draft = newDraft({ name: 'Coast', picture: { width: 800, height: 600, type: 'image/webp', bytes: PICTURE.size }, world });
  idb.full = full;
  const got = await store.create(draft, PICTURE);
  const board = new DraftBoard(draft, PICTURE, store, got.ok, got.ok ? null : got.words);
  const keel = playedKeel({ worlds: [{ id: W, name: 'Sikelia', owner: 'acc', rows: { character: [{ id: ADA, name: 'Ada' }] } }], keys: { [KEY]: { world: W, scope: 'write', kind: 'owner', role: 'owner', account: 'acc' } } });
  const client = new WriteClient({ key: KEY, pin: null, queue: new ReadQueue(), fetch: keelFetch(keel), timeoutMs: 2000 });
  /** What another reader of this computer finds. */
  const kept = async (): Promise<Draft | null> => {
    const a = await new DraftStore(() => idb).read(draft.id);
    return a.ok ? a.value?.draft ?? null : null;
  };
  return { idb, store, board, keel, client, kept };
}
/** Another tab opens the map and changes it. */
async function theirs(idb: ReturnType<typeof playedIdb>, id: string, change: (d: Draft) => Draft = (d) => ({ ...d, name: 'Theirs' })) {
  const other = new DraftStore(() => idb);
  const got = await other.read(id);
  expect((await other.put(change((got as { value: { draft: Draft } }).value.draft))).ok).toBe(true);
}
const drawing = (d: Draft) => JSON.stringify([d.name, d.pins, d.sketches, d.zones, d.markers, d.location, d.parent]);
const points = (pts: [number, number][], zone: string, map: string) => ({ zone, map, shape: 'polygon' as const, word: 'polygon', points: pts.map(([x, y], i) => ({ id: `new-${i}`, x, y, order: null, row: null })) });

/** Every kind of act, one each; answers the drawing after each. */
async function every(b: DraftBoard): Promise<string[]> {
  const out = [drawing(b.draft)];
  const did = async (ok: unknown) => {
    expect(ok).toBeTruthy();
    await b.settled();
    out.push(drawing(b.draft));
  };
  await did(b.rename('The coast'));
  const pin = b.place('', el, 100, 100);
  await did(pin);
  await did(b.move(pin, 200, 150));
  const s = b.addSketch('', 'Mill', 9, 9)!;
  await did(s);
  b.moveSketch('', s.id, 50, 60);
  await did(b.sketchesOn()[0].x === 50);
  await did(b.renameSketch(s.id, 'Old mill'));
  await did(b.typeSketch(s.id, 'location'));
  let zone = '';
  await did(b.zones.draw(points([[1, 1], [90, 1], [90, 90], [1, 90]], 'z', b.draft.id), { name: 'Reach' }, (end, _whole, id) => (zone = end === 'landed' ? id! : '')));
  await Promise.resolve();
  const outline = () => readOutline(b.zones.rowNow(zone)!, b.onMap('marker'), b.draft.id);
  let now = outline();
  now = movePoint(now, now.points[0].id, { x: 20, y: 20 }, { w: 800, h: 600 }, null);
  now = removePoint(now, now.points[2].id);
  now = { ...now, points: [now.points[0], { id: 'more', x: 60, y: 5, order: null, row: null }, ...now.points.slice(1)] };
  await did(b.zones.outline(outline(), now));
  expect(outline().points.map((p) => [p.x, p.y])).toEqual([[20, 20], [60, 5], [90, 1], [1, 90]]);
  for (const [f, what] of [[{ name: 'Fen' }, 'name'], [{ supertype: 'Marsh' }, 'kind'], [{ atlas_color: '#c93a34' }, 'colour'], [{ atlas_opacity: 0.4 }, 'opacity'], [{ atlas_color: null }, 'colour'], [{ start_date: -5, end_date: 320 }, 'dates']] as const) await did(b.zones.fields(zone, '', f, what));
  await did(b.zones.remove(zone, '', { create: [], patch: [], remove: [], back: false }));
  await did(b.takeOut(pin));
  b.deleteSketch('', s.id);
  await did(!b.sketchesOn().length);
  return out;
}

describe('a draft’s board', () => {
  it('takes every act, writes each down, and undoes and does each again', async () => {
    const { board, kept } = await setup();
    const states = await every(board);
    expect(states).toHaveLength(19);
    expect(drawing((await kept())!)).toBe(states.at(-1));
    for (let i = states.length - 2; i >= 0; i--) {
      expect(board.undoLast()).toBe(true);
      expect(drawing(board.draft)).toBe(states[i]);
    }
    expect([board.undoLast(), board.undoSaid]).toEqual([false, null]);
    for (let i = 1; i < states.length; i++) {
      expect(board.redoLast()).toBe(true);
      expect(drawing(board.draft)).toBe(states[i]);
    }
    await board.settled();
    expect(drawing((await kept())!)).toBe(states.at(-1));
  });

  it('says what its Undo and Redo do as a world’s board does; a new act ends Redo; one that changes nothing is none', async () => {
    const { board } = await setup();
    const pin = board.place('', el, 100, 100);
    board.move(pin, 200, 150);
    expect(board.undoSaid).toBe('Undo moving Ada back to 100, 100');
    expect([board.move(pin, 200, 150), board.rename(''), board.rename('Coast')]).toEqual([false, false, false]);
    board.undoLast();
    expect([board.undoSaid, board.redoSaid]).toEqual(['Undo placing Ada', 'Redo moving Ada']);
    board.rename('Shore');
    expect(board.redoSaid).toBeNull();
  });

  it('says when the computer did not keep it, tries again with the next act and at Try again, a map it never took included', async () => {
    for (const full of [false, true]) {
      const { board, idb, kept } = await setup({ full });
      idb.full = true;
      board.place('', el, 1, 1);
      await board.settled();
      expect(board.status).toMatch(/no room left/);
      expect(board.statusRetry).toBe(true);
      idb.full = false;
      if (full) board.rename('Shore');
      else board.retry();
      await board.settled();
      expect(board.status).toBeNull();
      expect((await kept())?.pins).toHaveLength(1);
    }
  });

  it('takes no more acts once another tab has changed the map', async () => {
    const { board, idb } = await setup();
    const other = new DraftStore(() => idb);
    const got = await other.read(board.draft.id);
    await other.put({ ...(got.ok ? got.value!.draft : board.draft), name: 'Theirs' });
    board.rename('Mine');
    await board.settled();
    expect([board.behind, board.takesActs, board.statusRetry, board.rename('Again')]).toEqual([true, false, false, false]);
    expect(board.status).toMatch(/another tab/);
  });

  it('behind another tab, says that what was done here is not kept, and what it was', async () => {
    const { board, idb } = await setup();
    board.addSketch('', 'Inn', 1, 1);
    await board.settled();
    await theirs(idb, board.draft.id);
    board.addSketch('', 'Mill', 9, 9);
    board.undoLast();
    await board.settled();
    expect(board.behind).toBe(true);
    // Not what was written down before the other tab's change.
    expect(board.lost).toEqual(['placing Mill', 'taking back placing Mill']);
    expect(board.status).toBe(`${STORE_WORDS.elsewhere} ${LAST_CHANGE_LINE}`);
  });

  it('behind another tab with nothing done here, says nothing of a change', async () => {
    const { board, idb } = await setup({ world: null });
    await theirs(idb, board.draft.id);
    board.chooseWorld({ id: W, name: 'Sikelia', private: false });
    await board.settled();
    expect([board.behind, board.lost, board.status, board.onlyInTab]).toEqual([true, [], STORE_WORDS.elsewhere, false]);
  });

  it('knows whether the map is in this tab alone', async () => {
    const { board, idb } = await setup();
    expect(board.onlyInTab).toBe(false);
    idb.full = true;
    board.rename('Shore');
    await board.settled();
    expect(board.onlyInTab).toBe(true);
    idb.full = false;
    board.retry();
    await board.settled();
    expect(board.onlyInTab).toBe(false);
    expect((await setup({ full: true })).board.onlyInTab).toBe(true);
  });

  it('writes several acts in a row once, as the last left the map', async () => {
    const { store, board, kept } = await setup();
    let puts = 0;
    const put = store.put.bind(store);
    store.put = (d) => (puts++, put(d));
    for (const n of ['a', 'b', 'c', 'd']) board.rename(n);
    await board.settled();
    expect([puts, (await kept())?.name]).toEqual([1, 'd']);
  });

  it('keeps no name of a private world, and takes one read again without calling the map changed', async () => {
    const { board, kept } = await setup({ world: { id: W, name: 'Sikelia', private: true } });
    board.place('', el, 1, 1);
    await board.settled();
    const again = { ...(await kept())!, changed: 5 };
    expect(JSON.stringify(again)).not.toMatch(/Ada|Sikelia/);
    const b = new DraftBoard(again, PICTURE, new DraftStore(() => playedIdb()), true);
    b.named(new Map([[ADA, 'Ada']]));
    b.learnWorld({ id: W, name: 'Sikelia', private: true });
    expect([b.draft.pins[0].element.name, b.draft.world?.name, b.draft.changed, b.undoSaid]).toEqual(['Ada', 'Sikelia', 5, null]);
  });
});

describe('its save', () => {
  it('is the runner’s while it runs: no act, no undo, no second run', async () => {
    const { board, keel, client } = await setup();
    board.place('', el, 100, 100);
    board.addSketch('', 'Mill', 9, 9);
    board.typeRest('location');
    const was = drawing(board.draft);
    const saw: unknown[] = [];
    const first = board.save({
      client,
      onStep: () => saw.push(board.takesActs, board.place('', el, 1, 1), board.rename('x'), board.undoLast(), board.addSketch('', 'y', 1, 1), board.zones.draw(points([[1, 1], [9, 1], [9, 9]], 'z', ''), {}), board.chooseWorld({ id: W, name: 'z', private: false })),
    });
    expect(await board.save({ client })).toBeNull();
    expect(await board.giveUp({ client })).toBeNull();
    expect((await first)?.ok).toBe(true);
    expect(saw.length).toBeGreaterThan(20);
    expect(saw.filter(Boolean)).toEqual([]);
    expect(drawing(board.draft)).toBe(was);
    expect(keel.rows(W, 'map')).toHaveLength(1);
    expect(keel.writes.filter((w) => w === 'POST /v1/upload')).toHaveLength(1);
    // The map is the world's now.
    expect([board.over, board.takesActs, board.rename('late'), await board.save({ client })]).toEqual([true, false, false, null]);
  });

  it('stopped, goes on from the draft in its answer, and an undo then keeps what was sent', async () => {
    const { board, keel, client, kept } = await setup();
    board.place('', el, 100, 100);
    board.zones.draw(points([[1, 1], [90, 1], [90, 90]], 'z', board.draft.id), { name: 'Reach' });
    keel.fault({ on: (r) => r.m === 'GET' && r.path === '/pin/', then: 'drop' });
    const r = (await board.save({ client })) as Stopped;
    expect(r).toMatchObject({ ok: false, why: 'lost' });
    expect(Object.keys(board.draft.save!.sent)).toHaveLength(6);
    expect(board.takesActs).toBe(true);
    board.undoLast();
    expect(board.draft.zones).toHaveLength(0);
    expect(Object.keys(board.draft.save!.sent)).toHaveLength(6);
    await board.settled();
    expect(Object.keys((await kept())!.save!.sent)).toHaveLength(6);
    // Saved now, the region taken back here is taken out there.
    expect((await board.save({ client }))?.ok).toBe(true);
    expect([keel.rows(W, 'zone').length, keel.rows(W, 'marker').length, keel.rows(W, 'pin').length, keel.rows(W, 'map').length]).toEqual([0, 0, 1, 1]);
  });

  it('stopped at the PIN with nothing sent, gives the map back as it was, for this world or another', async () => {
    const { board, keel, client, kept } = await setup({ world: null });
    (keel.worlds.get(W) as unknown as { pin: string }).pin = '2468';
    board.addSketch('', 'Mill', 9, 9);
    const was = board.draft;
    board.chooseWorld({ id: W, name: 'Sikelia', private: false });
    board.typeRest('location');
    expect(await board.save({ client })).toMatchObject({ ok: false, why: 'pin' });
    expect(keel.rows(W, 'map')).toHaveLength(0);
    board.unchooseWorld(was);
    await board.settled();
    expect([drawing(board.draft), board.draft.world, board.draft.save]).toEqual([drawing(was), null, null]);
    expect((await kept())!.world).toBeNull();
  });

  it('gives back only the kinds the save filled in: one chosen after the stop stays', async () => {
    const { board, client, keel, kept } = await setup({ world: null });
    (keel.worlds.get(W) as unknown as { pin: string }).pin = '2468';
    const [mill, fen, inn] = ['Mill', 'Fen', 'Inn'].map((n, i) => board.addSketch('', n, 9 * i, 9)!.id);
    board.typeSketch(inn, 'object');
    const was = board.draft;
    board.chooseWorld({ id: W, name: 'Sikelia', private: false });
    board.typeRest('location');
    await board.save({ client });
    board.typeSketch(mill, 'character');
    board.typeSketch(inn, 'institution');
    board.unchooseWorld(was);
    await board.settled();
    const kinds = (d: Draft) => [mill, fen, inn].map((id) => d.sketches.find((k) => k.id === id)!.type);
    expect([kinds(board.draft), kinds((await kept())!)]).toEqual([['character', null, 'institution'], ['character', null, 'institution']]);
  });

  it('once something was sent, keeps the world it was sent to', async () => {
    const { board, keel, client } = await setup({ world: null });
    const was = board.draft;
    board.chooseWorld({ id: W, name: 'Sikelia', private: false });
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/bulk/', then: 'lose' });
    await board.save({ client });
    board.unchooseWorld(was);
    expect(board.draft.world?.id).toBe(W);
  });

  // Other tools number an outline's points one by one; this one by hundreds.
  it('reads and changes an outline in its order however its points are numbered, and saves it so', async () => {
    for (const step of [1, 100]) {
      const { idb, board: b0, keel, client } = await setup();
      b0.zones.draw(points([[1, 1], [90, 1], [90, 90], [1, 90]], 'z', b0.draft.id), { name: 'Reach' });
      const d = { ...b0.draft, markers: b0.draft.markers.map((m, i) => ({ ...m, order: i * step })) };
      const b = new DraftBoard(d, PICTURE, new DraftStore(() => idb), false);
      const zone = d.zones[0].id;
      const now = () => readOutline(b.zones.rowNow(zone)!, b.onMap('marker'), d.id);
      for (const y of [5, 7, 9]) {
        const o = now();
        expect(b.zones.outline(o, { ...o, points: [o.points[0], { id: `new ${y}`, x: 50, y, order: null, row: null }, ...o.points.slice(1)] })).toBe(true);
      }
      const want = [[1, 1], [50, 9], [50, 7], [50, 5], [90, 1], [90, 90], [1, 90]];
      expect(now().points.map((p) => [p.x, p.y])).toEqual(want);
      expect((await b.save({ client }))?.ok).toBe(true);
      expect(keel.rows(W, 'marker').sort((p, q) => Number(p.order) - Number(q.order)).map((m) => [m.x, m.y])).toEqual(want);
    }
  });

  it('given up, leaves the map here as one never saved', async () => {
    const { board, keel, client } = await setup();
    board.place('', el, 100, 100);
    keel.fault({ on: (r) => r.m === 'GET' && r.path === '/pin/', then: 'drop' });
    await board.save({ client });
    expect((await board.giveUp({ client }))?.ok).toBe(true);
    expect([board.draft.save, board.over, board.takesActs, board.draft.pins.length, keel.rows(W, 'map').length, keel.media.size]).toEqual([null, false, true, 1, 0, 0]);
  });

  it('of a map the computer never took, says nothing of a copy left here', async () => {
    const { board, client, keel } = await setup({ full: true });
    expect(await board.save({ client })).toMatchObject({ ok: false, why: 'unkept' });
    expect(await board.save({ client, unkept: true })).toMatchObject({ ok: true, notKept: null });
    expect(keel.rows(W, 'map')).toHaveLength(1);
  });

  it('waits for the last act to be written down before it starts', async () => {
    const { board, client, store, keel } = await setup();
    let go!: () => void;
    const held = new Promise<void>((r) => (go = r));
    const put = store.put.bind(store);
    const wrote: boolean[] = [];
    store.put = async (d) => {
      wrote.push(d.save !== null);
      if (wrote.length === 1) await held;
      return put(d);
    };
    board.place('', el, 100, 100);
    expect(board.writing).toBe(true);
    const run = board.save({ client });
    await sleep(30);
    // The act's own write is still on its way: none of the save's own, and nothing sent.
    expect([wrote, keel.log.length]).toEqual([[false], 0]);
    go();
    expect((await run)?.ok).toBe(true);
    expect(board.writing).toBe(false);
  });

  it('stopped where the computer keeps nothing, says so from there on', async () => {
    const { board, client, keel, idb } = await setup();
    idb.full = true;
    keel.fault({ on: (r) => r.m === 'POST' && r.path === '/bulk/', then: 'lose' });
    expect(await board.save({ client, unkept: true })).toMatchObject({ ok: false, why: 'lost' });
    expect([board.status, board.onlyInTab]).toEqual([STORE_WORDS.full, true]);
  });

  it('its note on the computer is its own: nothing writes over it while it runs', async () => {
    const { board, client, kept, store } = await setup({ world: { id: W, name: 'Sikelia', private: false } });
    board.addSketch('', 'Mill', 9, 9);
    board.typeRest('location');
    await board.settled();
    const notes: unknown[] = [];
    const up = client.upload.bind(client);
    client.upload = async (...a: Parameters<typeof up>) => {
      const was = board.draft;
      let puts = 0;
      const put = store.put;
      store.put = (d) => (puts++, put.call(store, d));
      board.learnWorld({ id: W, name: 'Renamed', private: false });
      board.retry();
      await board.settled();
      store.put = put;
      notes.push(puts, board.draft === was, (await kept())?.save?.picture.sent);
      return up(...a);
    };
    expect((await board.save({ client }))?.ok).toBe(true);
    expect(notes).toEqual([0, true, true]);
  });

  it('nor while it is given up, a kind offered for the rest included', async () => {
    const { board, client, keel } = await setup();
    keel.fault({ on: (r) => r.m === 'GET' && r.path === '/pin/', then: 'drop' });
    await board.save({ client });
    board.addSketch('', 'Mill', 9, 9);
    const was = board.draft;
    const seen: boolean[] = [];
    const got = await board.giveUp({ client, onStep: () => (board.typeRest('location'), seen.push(board.draft === was)) });
    expect([got?.ok, seen.length > 0, seen.every(Boolean), board.draft.sketches[0].type]).toEqual([true, true, true, null]);
  });

  /** A save whose picture is held up, as when its page was left; what another tab adds meanwhile; then the rest of it. */
  async function meanwhile(look: (s: DraftStore, id: string) => Promise<unknown>) {
    const { idb, store, board, keel, client, kept } = await setup();
    let go!: () => void;
    const held = new Promise<void>((r) => (go = r));
    const up = client.upload.bind(client);
    client.upload = async (...a: Parameters<typeof up>) => (await held, up(...a));
    const run = board.save({ client });
    await until(() => keel.log.some((r) => r.path === '/media/ticket'));
    await sleep(20);
    await theirs(idb, board.draft.id, (d) => addSketch(d, 'Two', 9, 9).draft);
    await look(store, board.draft.id);
    go();
    return { end: await run, board, kept: await kept() };
  }

  it('never writes over what another tab added meanwhile, though the home has shown the map since', async () => {
    const { end, board, kept } = await meanwhile(async (s, id) => (await s.list(), await s.read(id, true)));
    expect(end).toMatchObject({ ok: false, why: 'elsewhere' });
    expect(kept?.sketches.map((s) => s.name)).toEqual(['Two']);
    // And its tab is behind from there on: no press after it is silent.
    expect([board.behind, board.takesActs, board.status]).toEqual([true, false, STORE_WORDS.elsewhere]);
  });

  it('a map only looked at can be deleted from the list, and not written over', async () => {
    const { idb, board } = await setup();
    const home = new DraftStore(() => idb);
    const got = await home.read(board.draft.id, true);
    const d = (got as { value: { draft: Draft } }).value.draft;
    expect(await home.put(d)).toMatchObject({ ok: false, why: 'elsewhere' });
    expect(await home.delete(d.id, true)).toMatchObject({ ok: false, why: 'elsewhere' });
    expect((await home.delete(d.id)).ok).toBe(true);
  });

  it('is told as half there only when a row of the map may be in the world', async () => {
    const said = async (fault: Record<string, unknown>, change: (d: Draft) => Draft = (d) => d) => {
      const s = await setup();
      const b = new DraftBoard(change(s.board.draft), PICTURE, s.store, true);
      if (fault.on) s.keel.fault(fault as never);
      const r = await b.save({ client: s.client });
      const { halfSaved, begun } = summaryOf(b.draft);
      const here = summaryOf((await s.kept())!);
      expect([here.halfSaved, here.begun]).toEqual([halfSaved, begun]);
      return [(r as Stopped).why, halfSaved, begun, s.keel.rows(W, 'map').length];
    };
    const on = (path: string) => (r: { m: string; path: string }) => r.m === 'POST' && r.path === path;
    expect(await said({ on: on('/v1/upload'), then: 'drop' })).toEqual([expect.any(String), false, true, 0]);
    // A batch refused whole wrote nothing.
    expect(await said({}, (d) => ({ ...d, location: '0195e000-0000-7000-8000-0000000000aa' }))).toEqual(['row', false, true, 0]);
    expect(await said({ on: on('/bulk/'), then: { status: 403, headers: {}, body: '{"error":{"type":"x","code":"storage_full","message":"Full."}}' } })).toEqual([expect.any(String), false, true, 0]);
    // One with no answer may have.
    expect(await said({ on: on('/bulk/'), then: 'drop' })).toEqual(['lost', true, false, 0]);
    expect(await said({ on: on('/bulk/'), then: 'lose' })).toEqual(['lost', true, false, 1]);
  });

  it('a batch refused after one that had no answer still counts as perhaps there', async () => {
    const { board, client, keel } = await setup();
    const bulk = (r: { m: string; path: string }) => r.m === 'POST' && r.path === '/bulk/';
    keel.fault({ on: bulk, then: 'late' });
    await board.save({ client });
    const sent = Object.keys(board.draft.save!.sent);
    keel.fault({ on: bulk, then: { status: 403, headers: {}, body: '{"error":{"type":"x","code":"storage_full","message":"Full."}}' } as never });
    await board.save({ client });
    expect(Object.keys(board.draft.save!.sent)).toEqual(sent);
    expect(summaryOf(board.draft).halfSaved).toBe(true);
    keel.land();
    expect((await board.save({ client }))?.ok).toBe(true);
    expect(keel.rows(W, 'map')).toHaveLength(1);
  });
});
