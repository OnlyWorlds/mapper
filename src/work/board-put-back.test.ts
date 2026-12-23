// Undo of a take off, and its redo, against the played keel (walk/keel.mjs).
import { describe, expect, it } from 'vitest';
import { keelFetch, playedKeel } from '../../walk/keel.mjs';
import { BACK_AS_YOURS_LINE, backAlreadyWords, elementGoneWords, elsewhereWords, redoWords, undoWords } from '../core/board';
import { WorldStore } from '../core/store';
import { ReadQueue } from '../net/api';
import { WriteClient } from '../net/write';
import { Board } from './board';

const id = (n: number) => `0195e000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const W = id(1);
const MAP = id(2);
const BEN = id(4);
const PIN = id(5);
const OWNER = 'ow_w_owner000000000000000000000000';
const WAS = { id: PIN, name: 'Ben, asleep', description: 'By the well', map: MAP, element_type: 'character', element_id: BEN, x: 500, y: 600, z: 3, hidden: true, x_note: { by: 'hand' }, atlas_color: '#aa3300' };

function setup({ worldPin = null as string | null, more = {} as object, extraFields = {} as Record<string, string[]> } = {}) {
  const keel = playedKeel({
    extraFields,
    worlds: [{ id: W, name: 'World', pin: worldPin, rows: { map: [{ id: MAP, name: 'Isle', width: 2000, height: 2000 }], character: [{ id: BEN, name: 'Ben' }], pin: [{ ...WAS, created_at: '2026-01-01T00:00:00Z', ...more }] } }],
    keys: { [OWNER]: { world: W, scope: 'write', kind: 'owner', role: 'owner', account: 'acc' } },
  });
  const store = new WorldStore();
  for (const t of ['map', 'character', 'pin']) store.put(t, keel.rows(W, t));
  const world = { store, pinCounts: new Map([[MAP, 1]]), elements: new Map<string, unknown>(), meta: { counts: { types: { pin: 1 } as Record<string, unknown> } } };
  const board = new Board(new WriteClient({ key: OWNER, pin: null, queue: new ReadQueue(), baseUrl: 'https://www.onlyworlds.com/api/v2', fetch: keelFetch(keel), timeoutMs: 2000 }), world);
  board.open();
  const idle = async () => {
    for (let i = 0; i < 800 && board.unconfirmed && !board.ask; i++) await new Promise((r) => setTimeout(r, 5));
  };
  const kept = () => {
    const r = keel.row(W, 'pin', PIN) as Record<string, unknown> | null;
    return r && Object.fromEntries(Object.keys(WAS).map((k) => [k, r[k]]));
  };
  const creates = () => keel.log.filter((r) => r.m === 'POST');
  return { keel, store, world, board, idle, kept, creates };
}

describe('undo of a take off', () => {
  it('makes the same Pin again under its own id: its fields, its hidden mark and its extension keys', async () => {
    const { board, keel, store, world, idle, kept, creates } = setup();
    expect(board.canPutBack(PIN)).toBe(true);
    board.takeOut(PIN);
    await idle();
    expect(keel.row(W, 'pin', PIN)).toBeNull();
    expect(undoWords(board.undoTop!)).toBe('Undo taking Ben off');
    expect(board.undoLast()).toBe(true);
    expect(board.drafts.has(PIN)).toBe(true);
    await idle();
    expect(kept()).toEqual(WAS);
    expect(creates()).toHaveLength(1);
    expect(store.has(PIN)).toBe(true);
    expect(world.pinCounts.get(MAP)).toBe(1);
    expect(board.status).toBeNull();
    expect(board.undoTop).toBeNull();
  });

  it('redo takes it off again on the new seq, and undo puts it back once more', async () => {
    const { board, keel, idle, kept } = setup();
    board.takeOut(PIN);
    await idle();
    board.undoLast();
    await idle();
    expect(redoWords(board.redoTop!.name)).toBe('Redo taking Ben off');
    const seq = keel.row(W, 'pin', PIN)!.change_seq;
    expect(board.redoLast()).toBe(true);
    await idle();
    expect(keel.row(W, 'pin', PIN)).toBeNull();
    expect(keel.log.filter((r) => r.m === 'DELETE').at(-1)!.ifMatch).toBe(`"${seq}"`);
    board.undoLast();
    await idle();
    expect(kept()).toEqual(WAS);
  });

  it('redo leaves a Pin someone changed after it was put back, whether this page has read it or not', async () => {
    for (const read of [true, false]) {
      const { board, keel, store, idle } = setup();
      board.takeOut(PIN);
      await idle();
      board.undoLast();
      await idle();
      const theirs = keel.patchDirect(W, 'pin', PIN, { x: 9 });
      if (read) store.put('pin', [theirs]);
      board.redoLast();
      await idle();
      expect(keel.row(W, 'pin', PIN)!.x).toBe(9);
      expect(board.status).toBe(elsewhereWords('Ben', 'taken off'));
    }
  });

  it('writes over nothing: a Pin put back by someone else first stays as they have it', async () => {
    const { board, keel, store, idle } = setup();
    board.takeOut(PIN);
    await idle();
    keel.handle({ method: 'POST', url: 'https://www.onlyworlds.com/api/v2/pin/', headers: { 'api-key': OWNER }, body: JSON.stringify({ id: PIN, name: 'Theirs', map: MAP, x: 1, y: 1 }) });
    board.undoLast();
    await idle();
    expect(keel.row(W, 'pin', PIN)).toMatchObject({ name: 'Theirs', x: 1 });
    expect(store.get(PIN)).toMatchObject({ name: 'Theirs', x: 1 });
    expect(board.status).toBe(backAlreadyWords('Ben'));
    expect(board.redoTop).toBeNull();
  });

  it('a lost answer is settled whether the create landed or not, and never makes two', async () => {
    for (const then of ['lose', 'drop'] as const) {
      const { board, keel, idle, kept, creates } = setup();
      board.takeOut(PIN);
      await idle();
      keel.fault({ on: (r: { m: string }) => r.m === 'POST', then });
      board.undoLast();
      await idle();
      expect(kept()).toEqual(WAS);
      expect(new Set(creates().map((r) => r.idem)).size).toBe(1);
      expect(board.status).toBeNull();
      expect(board.redoTop?.pin).toBe(PIN);
    }
  });

  it('is kept after a refusal that may pass, and says so when its element has left the world', async () => {
    const { board, keel, idle, kept } = setup();
    board.takeOut(PIN);
    await idle();
    keel.fault({ on: (r: { m: string }) => r.m === 'POST', then: { status: 500, headers: { 'content-type': 'application/json' }, body: '{"error":{"code":"internal","message":"x"}}' } });
    board.undoLast();
    await idle();
    expect(board.status).toMatch(/^Ben was not put back: /);
    expect(board.undoTop?.act).toBe('take off');
    board.undoLast();
    await idle();
    expect(kept()).toEqual(WAS);
    board.takeOut(PIN);
    await idle();
    keel.deleteDirect(W, 'character', BEN);
    board.undoLast();
    await idle();
    expect(board.status).toBe(elementGoneWords('Ben'));
    expect(board.undoTop).toBeNull();
  });

  it('is held for the PIN like any other change, then sent', async () => {
    const { board, idle, kept } = setup({ worldPin: '4321' });
    board.takeOut(PIN);
    await idle();
    await board.submitPin('4321');
    await idle();
    board.undoLast();
    await idle();
    expect(kept()).toEqual(WAS);
  });

  it('says a Pin somebody else had made is this person’s now, and says nothing of one that already was', async () => {
    for (const [by, said] of [['mem-bea', BACK_AS_YOURS_LINE], [null, null]] as const) {
      const { board, idle, kept } = setup({ more: { created_by: by } });
      board.takeOut(PIN);
      await idle();
      board.undoLast();
      await idle();
      expect(kept()).toEqual(WAS);
      expect(board.status).toBe(said);
      expect(board.statusGood).toBe(said !== null);
    }
  });

  it('brings back a field this page does not know, as it was; one the server keeps to itself is left out, and the Pin comes back all the same', async () => {
    const { board, keel, idle, kept, creates } = setup({ more: { mood: { calm: 3 } }, extraFields: { pin: ['mood'] } });
    board.takeOut(PIN);
    await idle();
    board.undoLast();
    await idle();
    expect(kept()).toEqual(WAS);
    expect(keel.row(W, 'pin', PIN)!.mood).toEqual({ calm: 3 });
    expect(creates()).toHaveLength(1);
    const s = setup({ more: { seen_count: 12 } });
    s.board.takeOut(PIN);
    await s.idle();
    s.board.undoLast();
    await s.idle();
    expect(s.kept()).toEqual(WAS);
    expect(s.keel.row(W, 'pin', PIN)).not.toHaveProperty('seen_count');
    expect([s.board.status, s.creates().length, s.board.redoTop?.name]).toEqual([null, 2, 'Ben']);
  });

  it('a take off refused leaves nothing to undo; a new act ends redo', async () => {
    const { board, keel, idle } = setup();
    keel.patchDirect(W, 'pin', PIN, { x: 7 });
    board.takeOut(PIN);
    await idle();
    expect(board.undoTop).toBeNull();
    board.takeOut(PIN);
    await idle();
    board.undoLast();
    await idle();
    expect(board.canRedo).toBe(true);
    board.move(PIN, 40, 40);
    expect(board.redoTop).toBeNull();
    await idle();
  });
});
