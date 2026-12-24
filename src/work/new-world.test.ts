import type { OwAccountWorld } from '@onlyworlds/sdk';
import { OwV2Client } from '@onlyworlds/sdk';
import { describe, expect, it } from 'vitest';
import { keelFetch, playedKeel } from '../../walk/keel.mjs';
import { FIRST_PIN_LINE, WORLD_LOST_LINE } from '../core/draft-words';
import { WorldMaker } from './new-world';

function setup(pin: string | null) {
  const keel = playedKeel({ accounts: { me: { pin } } });
  const { token } = keel.newToken('me');
  const fetch = keelFetch(keel);
  /** Worlds of somebody else's on the account's list. */
  const more: OwAccountWorld[] = [];
  const list = async () => [...((await new OwV2Client({ apiKey: token, baseUrl: 'https://www.onlyworlds.com/api/v2', fetch }).listAccountWorlds()) as OwAccountWorld[]), ...more];
  return { more, keel, maker: new WorldMaker({ token, list, fetch, timeoutMs: 500 }), names: () => [...keel.worlds.values()].map((w) => (w as unknown as { name: string }).name) };
}
const made = (r: { m: string; path: string }) => r.m === 'POST' && /worlds\/?$/.test(r.path);

describe('a new world for a map', () => {
  it('is made on an account with a PIN, its key let go', async () => {
    const { maker, names } = setup('2468');
    const got = await maker.make('Marshland', null);
    expect(got).toMatchObject({ world: { name: 'Marshland', role: 'owner', public_read: false } });
    expect(JSON.stringify(got)).not.toContain('ow_w_');
    expect(names()).toEqual(['Marshland']);
  });

  it('asks for a PIN on an account that has none, and refuses one that is no PIN unsent', async () => {
    const { maker, names, keel } = setup(null);
    expect(await maker.make('Marshland', null)).toEqual({ pin: null });
    const creates = () => keel.log.filter(made).length;
    const sent = creates();
    for (const bad of ['12', '0123', 'abcd', '']) expect(await maker.make('Marshland', bad)).toEqual({ pin: FIRST_PIN_LINE });
    expect(creates()).toBe(sent);
    expect(await maker.make('Marshland', '4321')).toMatchObject({ world: { name: 'Marshland' }, pin: '4321' });
    expect(names()).toEqual(['Marshland']);
  });

  it('its answer lost, is looked for before another is made; one of the same name from before is not it', async () => {
    const { maker, names, keel } = setup('2468');
    const old = await maker.make('Marshland', null);
    keel.fault({ on: made, then: 'lose' });
    expect(await maker.make('Marshland', null)).toEqual({ words: WORLD_LOST_LINE });
    const got = await maker.make('Marshland', null);
    expect(names()).toHaveLength(2);
    expect('world' in got && 'world' in old && got.world.id !== old.world.id).toBe(true);
    // Settled: the next one asked for is another.
    await maker.make('Marshland', null);
    expect(names()).toHaveLength(3);
  });

  it('never sent, is made at the next press; with no list, nothing is sent', async () => {
    const { maker, names, keel } = setup('2468');
    keel.fault({ on: made, then: 'drop' });
    await maker.make('Marshland', null);
    expect(names()).toEqual([]);
    keel.fault({ on: (r) => r.m === 'GET', then: 'drop' });
    expect(await maker.make('Marshland', null)).toMatchObject({ words: expect.stringMatching(/^Could not read your worlds/) });
    expect(names()).toEqual([]);
    await maker.make('Marshland', null);
    expect(names()).toEqual(['Marshland']);
  });

  it('its repeat refused, is not forgotten: the first lands, and the third press finds it', async () => {
    // The 429 of the PIN's wall, which is handed back at once and not waited out.
    for (const status of [403, 429]) {
      const { maker, names, keel } = setup('2468');
      keel.fault({ on: made, then: 'late' });
      expect(await maker.make('Marshland', null)).toEqual({ words: WORLD_LOST_LINE });
      keel.fault({ on: made, then: { status, headers: { 'content-type': 'application/json', 'retry-after': '900' }, body: JSON.stringify({ error: { type: 'x', code: 'rate_limited', param: 'API-Pin', message: 'Not now.' } }) } as never });
      expect(await maker.make('Marshland', null)).toEqual({ words: 'OnlyWorlds refused this try: Not now. The first may still have made the world, so press Save again.' });
      expect(maker.open).toEqual(['Marshland']);
      keel.land();
      expect(await maker.make('Marshland', null)).toMatchObject({ world: { name: 'Marshland' } });
      expect([status, names()]).toEqual([status, ['Marshland']]);
    }
  });

  it('carried out only after the second press has read the list, is still one world', async () => {
    const { maker, names, keel } = setup('2468');
    keel.fault({ on: made, then: 'late' });
    expect(await maker.make('Marshland', null)).toEqual({ words: WORLD_LOST_LINE });
    const got = await maker.make('Marshland', null);
    keel.land();
    expect(got).toMatchObject({ world: { name: 'Marshland' } });
    expect(names()).toEqual(['Marshland']);
    // The same bytes under the same key, and a key of its own for the next world.
    const sent = keel.log.filter(made);
    expect([sent.length, sent[0].idem === sent[1].idem, !!sent[0].idem, sent[0].body === sent[1].body]).toEqual([2, true, true, true]);
    await maker.make('Fen', null);
    expect(keel.log.filter(made)[2].idem).not.toBe(sent[0].idem);
  });

  it('still being carried out, is said as not known yet, and found once it is there', async () => {
    const { maker, names, keel } = setup('2468');
    keel.fault({ on: made, then: 'late' });
    await maker.make('Marshland', null);
    keel.fault({ on: made, then: { status: 409, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: { type: 'idempotency_error', code: 'idempotency_in_flight', message: 'Still running.' } }) } as never });
    expect(await maker.make('Marshland', null)).toEqual({ words: WORLD_LOST_LINE });
    expect(maker.open).toEqual(['Marshland']);
    keel.land();
    expect(await maker.make('Marshland', null)).toMatchObject({ world: { name: 'Marshland' } });
    expect([names(), maker.open]).toEqual([['Marshland'], []]);
  });

  it('an account’s first, its answer lost: no PIN is asked for again, and the one of the first press is the one', async () => {
    for (const then of ['lose', 'drop'] as const) {
      const { maker, names, keel } = setup(null);
      keel.fault({ on: made, then });
      expect(await maker.make('Marshland', '4321')).toEqual({ words: WORLD_LOST_LINE });
      // Whatever stands in the field now: nothing, or another PIN.
      expect(await maker.make('Marshland', then === 'lose' ? '' : '9999')).toMatchObject({ world: { name: 'Marshland' }, pin: '4321' });
      expect(names()).toEqual(['Marshland']);
      expect(keel.log.filter(made).every((r) => JSON.parse(r.body!).pin === '4321')).toBe(true);
    }
  });

  it('under another name, tells of the first that may have been made', async () => {
    const { maker, keel } = setup('2468');
    keel.fault({ on: made, then: 'lose' });
    await maker.make('Marshland', null);
    await maker.make('Marshlands', null);
    expect(maker.open).toEqual(['Marshland']);
  });

  it('is never one of that name that somebody else shares meanwhile', async () => {
    const theirs = { id: '0195e000-0000-7000-8000-0000000000ff', name: 'Marshland', role: 'collaborator', public_read: false } as OwAccountWorld;
    const { maker, names, keel, more } = setup('2468');
    keel.fault({ on: made, then: 'drop' });
    await maker.make('Marshland', null);
    more.push(theirs);
    const got = await maker.make('Marshland', null);
    expect('world' in got && got.world.role).toBe('owner');
    expect(names()).toEqual(['Marshland']);
  });
});
