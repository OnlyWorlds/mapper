import { OwApiError } from '@onlyworlds/sdk';
import { describe, expect, it } from 'vitest';
import { newDraft } from '../core/draft';
import { KeyEnded, MintFailed } from '../net/write';
import type { DraftStore } from '../net/drafts';
import { DraftBoard } from '../work/draft-board';
import { KEY_GONE_LINES } from '../work/save-draft';
import { SavePanel, WayRefused } from './save-panel';

const PICTURE = new Blob([new Uint8Array([1])], { type: 'image/webp' });
const sikelia = { id: '0195e000-0000-7000-8000-000000000001', name: 'Sikelia', private: false };

/** The panel's own judgement with no page. `way`: a sign-in or a key that may save there is held. */
function panelOf(o: { signedIn: boolean; way: boolean; wayIn?: () => Promise<never> }) {
  const draft = newDraft({ name: 'Coast', picture: { width: 8, height: 6, type: 'image/webp', bytes: 1 }, world: sikelia, location: 'L' });
  const store = { put: async () => ({ ok: true, value: undefined }) } as unknown as DraftStore;
  const board = new DraftBoard(draft, PICTURE, store, true);
  const panel = Object.create(SavePanel.prototype);
  return Object.assign(panel, { o: { board, signedIn: () => o.signedIn, mayWrite: () => o.way, wayIn: o.wayIn }, stop: null, refused: false, madeWith: null, gone: false });
}
const stopped = (why: string, error?: unknown) => ({ road: 'save', s: { ok: false, why, words: '', error } });

describe('Let go of this world is offered', () => {
  it('not to somebody only signed out', () => expect(panelOf({ signedIn: false, way: false }).shutOut()).toBe(false));
  it('to an account that may not save there', () => expect(panelOf({ signedIn: true, way: false }).shutOut()).toBe(true));
  it('not to one that may, with nothing tried', () => expect(panelOf({ signedIn: true, way: true }).shutOut()).toBe(false));
  it('where the world is gone, and where the key was refused; not where the sign-in ended or no answer came', () => {
    const at = (s: unknown) => Object.assign(panelOf({ signedIn: false, way: true }), { stop: s }).shutOut();
    expect(at(stopped('refused', new OwApiError(404, 'not_found', 'World not found.', '', null)))).toBe(true);
    expect(at(stopped('key', new OwApiError(401, 'invalid_api_key', 'x', '', null)))).toBe(true);
    // An account with no PIN yet, and the page's own key no longer taken: the words beside it say what mends that.
    expect(at(stopped('key', new MintFailed('pin-required')))).toBe(false);
    for (const words of KEY_GONE_LINES) expect(at({ road: 'save', s: { ok: false, why: 'key', words, error: new OwApiError(401, 'invalid_api_key', 'x', '', null) } }), words).toBe(false);
    expect(KEY_GONE_LINES).toEqual(['OnlyWorlds no longer takes the key made for this world. Press Save again to make a new one.', 'OnlyWorlds no longer takes the key made for this world. Press Give up again to make a new one.']);
    expect([at(stopped('key', new KeyEnded())), at(stopped('key', new MintFailed('ended'))), at(stopped('key', new MintFailed('lost'))), at(stopped('lost'))]).toEqual([false, false, false, false]);
  });
  it('after a way in that was refused; not after a connection that failed, nor after Stay at the question about another world', async () => {
    for (const [e, offered] of [[new WayRefused('You may not save in this world.'), true], [new Error('The world read did not reach OnlyWorlds.'), false], [new Error('Nothing was sent: changes in another world are still waiting there.'), false]] as const) {
      const p = panelOf({ signedIn: true, way: true, wayIn: async () => { throw e; } });
      await expect(p.go('save', false, '', null)).rejects.toBe(e);
      expect(p.shutOut(), e.message).toBe(offered);
    }
  });
});
