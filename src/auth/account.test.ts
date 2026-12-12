import { afterEach, describe, expect, it, vi } from 'vitest';
import { armKeyEnd, KEY_END_BEFORE_MS, keyEndAt, revokeKey, TOKEN_HOURS_MS } from './account';

const H = 3600_000;
const T0 = Date.parse('2026-12-12T10:00:00Z');

describe('the key’s end', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is ten minutes before the token’s expiresAt', () => {
    expect(keyEndAt({ expiresAt: new Date(T0 + 6 * H).toISOString(), signedInAt: T0 }, T0)).toBe(T0 + 6 * H - 10 * 60_000);
    expect(KEY_END_BEFORE_MS).toBe(10 * 60_000);
  });

  it('where keel names no end, ten minutes before six hours from the sign-in', () => {
    expect(TOKEN_HOURS_MS).toBe(6 * H);
    expect(keyEndAt({ expiresAt: null, signedInAt: T0 }, T0 + H)).toBe(T0 + 6 * H - 10 * 60_000);
    // An end keel sent that is no date reads as none.
    expect(keyEndAt({ expiresAt: 'soon', signedInAt: T0 }, T0)).toBe(T0 + 6 * H - 10 * 60_000);
  });

  it('is never before now (a token that came with less than ten minutes ends at once)', () => {
    expect(keyEndAt({ expiresAt: new Date(T0 + 5 * 60_000).toISOString(), signedInAt: T0 }, T0)).toBe(T0);
  });

  it('fires on a fake clock at its time, with expiresAt set', () => {
    vi.useFakeTimers({ now: T0 });
    const fire = vi.fn();
    armKeyEnd({ expiresAt: new Date(T0 + 6 * H).toISOString(), signedInAt: T0 }, fire);
    vi.advanceTimersByTime(6 * H - 10 * 60_000 - 1);
    expect(fire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it('fires on a fake clock at its time, with expiresAt null', () => {
    vi.useFakeTimers({ now: T0 });
    const fire = vi.fn();
    armKeyEnd({ expiresAt: null, signedInAt: T0 }, fire);
    vi.advanceTimersByTime(5 * H + 49 * 60_000);
    expect(fire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it('is cleared by its timer', () => {
    vi.useFakeTimers({ now: T0 });
    const fire = vi.fn();
    clearTimeout(armKeyEnd({ expiresAt: null, signedInAt: T0 }, fire));
    vi.advanceTimersByTime(7 * H);
    expect(fire).not.toHaveBeenCalled();
  });
});

describe('a key revoked by its id', () => {
  it('sends DELETE by the world and the id, the token as the bearer, keepalive', async () => {
    const sent: { url: string; init: RequestInit }[] = [];
    const f = (async (url: string, init: RequestInit) => (sent.push({ url, init }), new Response(null, { status: 204 }))) as unknown as typeof fetch;
    expect(await revokeKey({ token: 'ow_a_t' }, 'w-1', 'key-7', { fetchImpl: f })).toBe('revoked');
    expect(sent.map((x) => [x.url, x.init.method, x.init.keepalive, (x.init.headers as Record<string, string>).Authorization])).toEqual([
      ['https://www.onlyworlds.com/api/v2/account/worlds/w-1/keys/key-7', 'DELETE', true, 'Bearer ow_a_t'],
    ]);
  });
  it('a 401 (the token gone) did not revoke the key; nor did a 404, a 5xx or no answer', async () => {
    const answer = (status: number) => (async () => new Response(null, { status })) as unknown as typeof fetch;
    expect(await revokeKey({ token: 't' }, 'w', 'k', { fetchImpl: answer(401) })).toBe('unconfirmed');
    expect(await revokeKey({ token: 't' }, 'w', 'k', { fetchImpl: answer(404) })).toBe('unconfirmed');
    expect(await revokeKey({ token: 't' }, 'w', 'k', { fetchImpl: answer(503) })).toBe('unconfirmed');
    const none = (async () => {
      throw new TypeError('offline');
    }) as unknown as typeof fetch;
    expect(await revokeKey({ token: 't' }, 'w', 'k', { fetchImpl: none })).toBe('unconfirmed');
  });
});
