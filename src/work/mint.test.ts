import { describe, expect, it, vi } from 'vitest';
import { keelFetch, playedKeel } from '../../walk/keel.mjs';
import { ReadQueue } from '../net/api';
import { keyName, MintFailed, Minter } from './mint';

const W = '0195e100-0000-7000-8000-000000000001';

function setup({ coPin = '1357' as string | null } = {}) {
  const keel = playedKeel({
    worlds: [{ id: W, name: 'Minted world', owner: 'own', members: { co: { role: 'co_builder', membership: 'mem-co' }, con: { role: 'contributor' } }, rows: { map: [] } }],
    accounts: { co: { pin: coPin } },
  });
  const own = keel.newToken('own');
  const ended = vi.fn();
  const minter = new Minter({ session: { token: own.token }, onEnded: ended, fetch: keelFetch(keel), timeoutMs: 1000 });
  return { keel, own, minter, ended, q: new ReadQueue() };
}
const mints = (keel: ReturnType<typeof playedKeel>) => keel.log.filter((e) => e.m === 'POST' && e.path.endsWith('/keys'));
const made = (keel: ReturnType<typeof playedKeel>) => keel.log.filter((e) => e.path.endsWith('/keys/made'));

describe('the mint: one per world at a time', () => {
  it('two acts asking at once share one mint, and the key is held after', async () => {
    const { keel, minter, q } = setup();
    const [a, b] = await Promise.all([minter.key(W, q), minter.key(W, q)]);
    expect(a).toEqual(b);
    expect(a.key.startsWith('ow_w_')).toBe(true);
    expect(mints(keel)).toHaveLength(1);
    expect(await minter.key(W, q)).toEqual(a);
    expect(mints(keel)).toHaveLength(1);
    expect(minter.holds(W)).toBe(true);
  });

  it('asks for a write key, named, not kept past the token, bound to it, under an Idempotency-Key', async () => {
    const { keel, minter, q } = setup();
    await minter.key(W, q);
    const m = mints(keel)[0];
    expect(JSON.parse(m.body ?? '{}')).toEqual({ scope: 'write', name: keyName(globalThis.navigator?.userAgent ?? ''), keep: false, bound: true });
    expect(m.idem).toBeTruthy();
    expect(keel.minted[0]).toMatchObject({ keep: false, bound: true });
  });

  it('a lost mint sent again is bound too', async () => {
    const { keel, minter, q } = setup();
    keel.fault({ on: (r) => r.m === 'POST' && r.path.endsWith('/keys'), then: 'lose' });
    await minter.key(W, q);
    expect(mints(keel).map((m) => JSON.parse(m.body ?? '{}').bound)).toEqual([true, true]);
  });
  it('names the key by the tool and the browser, never a secret or a person', () => {
    expect(keyName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe('Maps, signed in on Chrome');
    expect(keyName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0')).toBe('Maps, signed in on Edge');
    expect(keyName('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe('Maps, signed in on Firefox');
    expect(keyName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1')).toBe('Maps, signed in on Safari');
    expect(keyName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15')).toBe('Maps, signed in on Firefox');
    expect(keyName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/131.0.2903.0 Mobile/15E148 Safari/605.1.15')).toBe('Maps, signed in on Edge');
    expect(keyName('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0')).toBe('Maps, signed in on Edge');
    expect(keyName('')).toBe('Maps, signed in');
  });
});

describe('the mint’s lost answer', () => {
  it('a mint that landed but whose answer was lost: found by its key, revoked by its id, minted again under a new key', async () => {
    const { keel, minter, q } = setup();
    keel.fault({ on: (r) => r.m === 'POST' && r.path.endsWith('/keys'), then: 'lose' });
    const k = await minter.key(W, q);
    const m = mints(keel);
    expect(m).toHaveLength(2);
    expect(m[0].idem).not.toBe(m[1].idem);
    expect(made(keel).map((e) => e.q)).toEqual([`?key=${m[0].idem}`]);
    // One key live, the other revoked.
    expect(keel.liveKeys().map((x) => x.id)).toEqual([k.id]);
    expect(keel.minted.find((x) => x.idem === m[0].idem)?.revoked).toBe(true);
  });

  it('a mint that never landed: the lookup finds none, and it is minted again', async () => {
    const { keel, minter, q } = setup();
    keel.fault({ on: (r) => r.m === 'POST' && r.path.endsWith('/keys'), then: 'drop' });
    const k = await minter.key(W, q);
    expect(mints(keel)).toHaveLength(2);
    expect(made(keel)).toHaveLength(1);
    expect(keel.liveKeys().map((x) => x.id)).toEqual([k.id]);
  });

  it('lost twice running: no key, both swept', async () => {
    const { keel, minter, q } = setup();
    keel.fault({ on: (r) => r.m === 'POST' && r.path.endsWith('/keys'), then: 'lose' });
    keel.fault({ on: (r) => r.m === 'POST' && r.path.endsWith('/keys'), then: 'lose' });
    await expect(minter.key(W, q)).rejects.toMatchObject({ why: 'lost' });
    expect(keel.liveKeys()).toHaveLength(0);
    expect(minter.holds(W)).toBe(false);
  });

  it('a gateway 504 after keel minted counts as lost too', async () => {
    const { keel, minter, q } = setup();
    keel.fault({ on: (r) => r.m === 'POST' && r.path.endsWith('/keys'), then: 'gateway' });
    const k = await minter.key(W, q);
    expect(keel.liveKeys().map((x) => x.id)).toEqual([k.id]);
  });

  it('a 4xx made nothing: no lookup, no second mint', async () => {
    const { keel, minter, q } = setup();
    keel.fault({ on: (r) => r.m === 'POST' && r.path.endsWith('/keys'), then: { status: 403, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ error: { code: 'permission_error', message: 'No.' } }) } });
    await expect(minter.key(W, q)).rejects.toMatchObject({ why: 'refused', status: 403 });
    expect(mints(keel)).toHaveLength(1);
    expect(made(keel)).toHaveLength(0);
  });
});

describe('the mint’s refusals that end something', () => {
  it('a 401 is the token ended: said once by the page, and no key', async () => {
    const { keel, own, minter, ended, q } = setup();
    keel.endToken(own.token);
    await expect(minter.key(W, q)).rejects.toMatchObject({ why: 'ended' });
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('a co-builder whose account has no PIN: 409 pin_required, and no key', async () => {
    const { keel } = setup({ coPin: null });
    const co = keel.newToken('co');
    const minter = new Minter({ session: { token: co.token }, fetch: keelFetch(keel), timeoutMs: 1000 });
    const err = await minter.key(W, new ReadQueue()).catch((e) => e);
    expect(err).toBeInstanceOf(MintFailed);
    expect(err.why).toBe('pin-required');
    expect(keel.liveKeys()).toHaveLength(0);
  });

  it('closed: nothing is minted after, and a mint landing after the close is revoked by its id at once', async () => {
    const { keel, minter, q } = setup();
    keel.fault({ on: (r) => r.m === 'POST' && r.path.endsWith('/keys'), then: null, delayMs: 100 });
    const p = minter.key(W, q).catch((e) => e);
    await new Promise((r) => setTimeout(r, 20));
    expect(minter.close()).toEqual([]);
    expect(await p).toMatchObject({ why: 'closed' });
    await new Promise((r) => setTimeout(r, 50));
    expect(keel.liveKeys()).toHaveLength(0);
    await expect(minter.key(W, q)).rejects.toMatchObject({ why: 'closed' });
    expect(mints(keel)).toHaveLength(1);
  });

  it('close answers the keys held, for their revokes, and forgets them', async () => {
    const { minter, q } = setup();
    const k = await minter.key(W, q);
    expect(minter.close()).toEqual([k]);
    expect(minter.held()).toEqual([]);
  });

  it('forget drops only the key named: the next ask mints anew', async () => {
    const { keel, minter, q } = setup();
    const k = await minter.key(W, q);
    minter.forget(W, 'key-other');
    expect(minter.holds(W)).toBe(true);
    minter.forget(W, k.id);
    const k2 = await minter.key(W, q);
    expect(k2.id).not.toBe(k.id);
    expect(mints(keel)).toHaveLength(2);
  });
});
