import { describe, expect, it } from 'vitest';
import { keelFetch, playedKeel } from '../../walk/keel.mjs';
import { App } from '../app';
import { leaveWords, SIGN_IN_AGAIN_LINE } from '../core/board';
import { WorldStore } from '../core/store';
import { ReadQueue } from '../net/api';
import { WriteClient } from '../net/write';
import { Board } from '../work/board';
import { forgetKept, keptLine, keptOn, ZoneTools } from './zones';

const id = (n: number) => `0195e000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [W, MAP] = [1, 2].map(id);
const KEY = 'ow_w_owner000000000000000000000000';
const isBulk = (r: { path: string }) => r.path.startsWith('/bulk');
const refused = { status: 403, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: { code: 'permission_denied', message: 'x' } }) };

/** The tools' own presses on a real board, with no page: what they draw on is left out. */
function setup() {
  const keel = playedKeel({ worlds: [{ id: W, name: 'World', rows: { map: [{ id: MAP, name: 'Isle', width: 2000, height: 2000 }] } }], keys: { [KEY]: { world: W, scope: 'write', kind: 'owner', role: 'owner', account: 'acc' } } });
  const store = new WorldStore();
  store.put('map', keel.rows(W, 'map'));
  const board = new Board(new WriteClient({ key: KEY, pin: null, queue: new ReadQueue(), fetch: keelFetch(keel), timeoutMs: 2000 }), { store, pinCounts: new Map(), elements: new Map(), meta: {} });
  board.open();
  const press = () => ({ disabled: false, textContent: '' });
  const tools = Object.create(ZoneTools.prototype);
  Object.assign(tools, {
    o: { board, mapId: MAP, store, zonesRead: () => true, tryAgain: () => undefined, letGo: () => undefined },
    view: null, state: null, gone: false, formParts: { fields: { rest: () => undefined }, add: press(), off: press() },
    set: (s: unknown) => void (tools.state = s),
  });
  const drawn = (n: number, name: string) => ({
    k: 'naming', o: { zone: id(n), map: MAP, shape: 'polygon', word: 'polygon', points: [[500, 500], [700, 500], [600, 700]].map(([x, y], i) => ({ id: id(n + 1 + i), x, y, order: null, row: null })) },
    look: { name, kind: '', colour: null, opacity: null }, sent: false, asking: false,
  });
  /** Added to the map, the map left, and then refused. */
  const refusedAfter = async (n: number, name: string) => {
    keel.fault({ on: isBulk, then: refused });
    const s = drawn(n, name);
    tools.gone = false;
    tools.state = s;
    tools.send(s);
    tools.gone = true;
    board.drawing = null;
    await board.idle();
  };
  return { keel, board, tools, refusedAfter };
}
const words = (b: Board, act: 'leave' | 'sign out' = 'leave') => leaveWords({ ...b.pending(), sketches: b.sketchCount() }, act);

describe('a region refused after its map was left', () => {
  it('counts among what waits: a reload and another world ask, and say which', async () => {
    const { board, refusedAfter } = setup();
    await refusedAfter(50, 'Thorn');
    expect(keptLine(board, () => 'Isle')).toBe('The region you drew is not saved. Open Isle to try again.');
    expect(board.unconfirmed).toBe(false);
    expect(board.holdsOnLeave).toBe(true);
    expect(words(board)).toBe('The region you drew, Thorn, is not saved. If you leave now, it is lost.');
    await refusedAfter(60, 'Mere');
    expect(words(board)).toBe('The region you drew, Thorn, is not saved. If you leave now, it is lost. The region you drew, Mere, is not saved. If you leave now, it is lost.');
    // Leave lets go of them, and nothing is asked any more.
    forgetKept(board, null);
    expect([board.holdsOnLeave, words(board)]).toEqual([false, '']);
  });

  it('Sign out asks too, and an end of the sign-in names it', async () => {
    const { board, refusedAfter } = setup();
    await refusedAfter(50, 'Thorn');
    const page = Object.create(App.prototype);
    Object.assign(page, { runs: new Map(), boards: new Set([board]), world: { board } });
    expect(leaveWords(page.signOutDrops(), 'sign out')).toBe('The region you drew, Thorn, is not saved. If you sign out now, it is lost.');
    let asked = '';
    page.asking = null;
    page.leaveDialog = async (w: string) => ((asked = w), false);
    expect([await page.askLeave(true), asked]).toEqual([false, 'The region you drew, Thorn, is not saved. If you sign out now, it is lost.']);
    board.end(SIGN_IN_AGAIN_LINE);
    expect(board.lost).toEqual(['The region you were drawing was not saved.']);
  });

  it('leaving the map lets go of what the question named alone; the rest is kept', async () => {
    const { board, tools, refusedAfter } = setup();
    await refusedAfter(50, 'Thorn');
    // Back on its map while somebody types: it is this map's drawing, said once.
    tools.gone = false;
    tools.state = null;
    board.drawing = tools.openDrawing();
    expect(words(board)).toBe('The region you are drawing is not saved. If you leave now, it is lost.');
    // Another is being drawn there: leaving the map asks about that one, and the first stays kept.
    board.drawing = { shape: 'line', what: 'drawing' };
    const asked: string[] = [];
    const page = Object.create(App.prototype);
    Object.assign(page, { world: { board }, draftPage: null, asking: null, panel: { mapId: MAP }, leaveDialog: async (w: string, _go: string, onLeave: () => void) => (asked.push(w), onLeave(), true) });
    expect(await page.askLeave(false, true)).toBe(true);
    expect([asked, board.drawing, keptOn(board, MAP)]).toEqual([['The line you are drawing is not saved. If you leave now, it is lost.'], null, true]);
  });
});
