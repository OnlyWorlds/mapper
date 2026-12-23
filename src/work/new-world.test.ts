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
  const list = () => new OwV2Client({ apiKey: token, baseUrl: 'https://www.onlyworlds.com/api/v2', fetch }).listAccountWorlds() as Promise<OwAccountWorld[]>;
  return { keel, maker: new WorldMaker({ token, list, fetch, timeoutMs: 500 }), names: () => [...keel.worlds.values()].map((w) => (w as unknown as { name: string }).name) };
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
    const sent = keel.log.length;
    for (const bad of ['12', '0123', 'abcd', '']) expect(await maker.make('Marshland', bad)).toEqual({ pin: FIRST_PIN_LINE });
    expect(keel.log.length).toBe(sent);
    expect(await maker.make('Marshland', '4321')).toMatchObject({ world: { name: 'Marshland' } });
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
});
