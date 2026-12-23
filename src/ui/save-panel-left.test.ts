import { describe, expect, it } from 'vitest';
import { playedIdb } from '../../walk/idb.mjs';
import { keelFetch, playedKeel } from '../../walk/keel.mjs';
import { newDraft } from '../core/draft';
import { ReadQueue } from '../net/api';
import { DraftStore } from '../net/drafts';
import { WriteClient } from '../net/write';
import { DraftBoard } from '../work/draft-board';
import { SavePanel } from './save-panel';

const W = '0195e000-0000-7000-8000-000000000001';
const KEY = 'ow_w_owner000000000000000000000000';
const PICTURE = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/webp' });
const sikelia = { id: W, name: 'Sikelia', private: false };

/** The panel's own presses on a real board, with no page: what it draws on is left out. */
async function setup(at: 'way' | 'new world') {
  const idb = playedIdb();
  const store = new DraftStore(() => idb);
  const draft = newDraft({ name: 'Coast', picture: { width: 800, height: 600, type: 'image/webp', bytes: 3 }, world: null });
  await store.create(draft, PICTURE);
  const board = new DraftBoard(draft, PICTURE, store, true);
  const keel = playedKeel({ worlds: [{ id: W, name: 'Sikelia', owner: 'acc', rows: {} }], keys: { [KEY]: { world: W, scope: 'write', kind: 'owner', role: 'owner', account: 'acc' } } });
  const client = new WriteClient({ key: KEY, pin: null, queue: new ReadQueue(), fetch: keelFetch(keel), timeoutMs: 2000 });
  let answer!: () => void;
  const waits = new Promise<void>((r) => (answer = r));
  const panel = Object.create(SavePanel.prototype);
  Object.assign(panel, {
    o: {
      board,
      mayWrite: () => true,
      wayIn: async () => (at === 'way' && (await waits), { client, checkPin: async () => null }),
      newWorld: async () => (await waits, { world: { id: W, name: 'Sikelia', role: 'owner', public_read: true } }),
    },
    d: { isConnected: false }, off: () => undefined, onStep: () => undefined,
    stop: null, said: null, list: [sikelia], chose: false, pinFor: null, madeWith: null, gone: false,
    worldPick: { value: at === 'way' ? W : 'new', append: () => undefined }, worldName: { value: 'Sikelia' },
  });
  return { store, draft, board, keel, panel, answer };
}

describe('the page left while Save looks for its world', () => {
  for (const at of ['way', 'new world'] as const) {
    it(`starts no save (${at})`, async () => {
      const { board, keel, panel, answer, store, draft } = await setup(at);
      if (at === 'new world') (globalThis as { document?: unknown }).document ??= { createElement: () => ({ setAttribute() {}, append() {} }), createTextNode: () => ({}) };
      const pressed = panel.go('save', false, '', null).catch(() => null);
      await new Promise((r) => setTimeout(r, 20));
      expect(board.running).toBeNull();
      panel.destroy();
      // The same map opened again in this tab, and changed: what the page left still does must not undo it.
      const got = await store.read(draft.id);
      const again = new DraftBoard((got as { value: { draft: typeof draft } }).value.draft, PICTURE, store, true);
      again.addSketch('', 'Mill', 9, 9);
      await again.settled();
      answer();
      await pressed;
      await board.settled();
      const kept = await store.read(draft.id);
      const names = kept.ok ? kept.value?.draft.sketches.map((s) => s.name) ?? 'not here' : kept.words;
      console.log('LEFT', at, { writes: keel.writes.length, maps: keel.rows(W, 'map').length, names });
      expect.soft(keel.writes).toEqual([]);
      expect.soft(names).toEqual(['Mill']);
    });
  }
});
