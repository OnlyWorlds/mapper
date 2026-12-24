import { describe, expect, it } from 'vitest';
import { App } from './app';

/** The page's own questions with no page: what they ask is kept, and each is answered from a list. */
function pageOf(more: Record<string, unknown>, answers: boolean[]) {
  const asked: string[] = [];
  const page = Object.create(App.prototype);
  Object.assign(page, {
    session: null, world: null, aside: null, quiet: null, key: null, keyWorld: null, mine: null, asking: null, leaveAnswered: false, draftPage: null, leave: new AbortController(),
    leaveDialog: async (words: string, _go: string, onLeave: () => void) => {
      asked.push(words);
      const leave = answers.shift()!;
      if (leave) onLeave();
      return leave;
    },
    release: (api: { closed: boolean }) => void (api.closed = true),
    readWorld: async (id: string) => worldOf(id),
    ...more,
  });
  return { page, asked };
}
/** A world's state as the questions see it. An unconfirmed change stays on its board after Leave: `holdsOnLeave` stays true. */
const worldOf = (id: string, unsettled = 0) => ({ id, reader: 'public', api: { closed: false }, board: { holdsOnLeave: unsettled > 0, drawing: null, abandon() {}, pending: () => ({ inFlight: false, forPin: 0, queued: 0, unsettled }), sketchCount: () => 0 } });
/** A map the browser keeps nothing of. */
const onlyHere = () => ({ left: false, board: { over: false, behind: false, lost: [], drawing: null, notKept: 'refused', running: null } });

describe('the questions before the page is left', () => {
  it('Leave to the first and Stay to the second: the page stays, and asks again', async () => {
    const { page, asked } = pageOf({ draftPage: onlyHere(), world: worldOf('A', 1) }, [true, false, true, true]);
    expect(await page.askLeave()).toBe(false);
    expect([asked.length, page.leaveAnswered, page.draftPage.left]).toEqual([2, false, false]);
    expect(page.draftLeave()).toBe(asked[0]);
    // Leave to both leaves, and is not asked a third time by the closing tab.
    expect(await page.askLeave()).toBe(true);
    expect([asked.length, page.leaveAnswered, page.draftPage.left]).toEqual([4, true, true]);
  });

  it('a world let go for another is held no more, an unconfirmed change with it', async () => {
    const A = worldOf('A', 1);
    const { page, asked } = pageOf({ draftPage: onlyHere(), world: A }, [true]);
    expect(await page.worldFree()).toBe(true);
    expect([page.world, A.api.closed, page.leaveAnswered]).toEqual([null, true, false]);
    const B = await page.quietWorld('B');
    expect([page.world === B, page.aside]).toEqual([true, null]);
    // A second press asks nothing, and what is done in B from here on is asked about.
    expect([await page.worldFree(), asked.length]).toEqual([true, 1]);
    B.board.holdsOnLeave = true;
    expect(page.leavesWorld('C')).toBe(true);
  });

  it('a world read for a page that was left meanwhile takes no place: neither while the account’s list is read, nor the world', async () => {
    let list!: () => void;
    const { page } = pageOf({ session: {}, ensureMine: () => new Promise<void>((r) => (list = r)), accountRow: () => null }, []);
    const read = page.quietWorld('B').then(() => 'read', (e: { kind: string }) => e.kind);
    // The page is left, and another world opened.
    page.leave.abort();
    page.leave = new AbortController();
    const C = (page.world = worldOf('C'));
    list();
    expect([await read, page.world === C, C.api.closed, page.quiet]).toEqual(['stopped', true, false, null]);
  });

  it('a key taken lets go of the world set aside too: that one was read without it', async () => {
    const [A, B] = [worldOf('A'), worldOf('B')];
    const { page } = pageOf({ world: A, aside: B }, []);
    page.useKey('ow_w_x', 'B', 'write', { role: 'owner', kind: 'owner', scope: 'write' });
    expect([A.api.closed, B.api.closed, page.world, page.aside]).toEqual([true, true, null, null]);
    expect(await page.quietWorld('B')).not.toBe(B);
  });

  it('a map saved whose world cannot be read then: its page turns only once the open question is answered, and not after Leave', async () => {
    for (const leave of [false, true]) {
      const board = { draft: { id: 'M', name: 'Coast', world: { id: 'W' }, pins: [], sketches: [] } };
      const turned: string[] = [];
      let answer!: (x: boolean) => void;
      const { page } = pageOf({
        gen: 1, savedMaps: new Map(), restoring: false, draftPage: { board, left: false }, asking: new Promise<boolean>((r) => (answer = r)),
        quietWorld: async () => { throw new Error('ended'); }, writer: { become: (a: { map: string }) => turned.push(`address ${a.map}`) }, route: () => turned.push('routed'),
      }, []);
      const saved = page.draftSaved(board, { rows: new Map(), theirs: [] }, 1);
      await new Promise((r) => setTimeout(r, 20));
      expect(turned).toEqual([]);
      if (leave) page.draftPage.left = true;
      page.asking = null;
      answer(leave);
      await saved;
      expect(turned).toEqual(leave ? [] : ['address M', 'routed']);
    }
  });

  it('Stay keeps the world as it is, and the other is set aside', async () => {
    const A = worldOf('A', 1);
    const { page } = pageOf({ draftPage: onlyHere(), world: A }, [false]);
    expect(await page.worldFree()).toBe(false);
    const B = await page.quietWorld('B');
    expect([page.world === A, A.api.closed, page.aside === B]).toEqual([true, false, true]);
  });
});
