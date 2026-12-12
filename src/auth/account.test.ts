import { afterEach, describe, expect, it, vi } from 'vitest';
import { KEY_END_BEFORE_MS, KEY_END_CHECK_MS, keyEndAt, revokeKey, TOKEN_HOURS_MS, watchKeyEnd } from './account';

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

  /** A page's document and window, as far as the watch listens: visibility, focus, online. */
  const pageLike = () => {
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as string });
    const win = new EventTarget();
    return { doc, win };
  };
  const watch = (s: { expiresAt: string | null; signedInAt: number }, fire: () => void) => {
    const { doc, win } = pageLike();
    return { stop: watchKeyEnd(s, fire, { doc, win }), doc, win };
  };

  it('fires on a fake clock at its time, with expiresAt set', () => {
    vi.useFakeTimers({ now: T0 });
    const fire = vi.fn();
    watch({ expiresAt: new Date(T0 + 6 * H).toISOString(), signedInAt: T0 }, fire);
    vi.advanceTimersByTime(6 * H - 10 * 60_000 - 1);
    expect(fire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fire).toHaveBeenCalledTimes(1);
    // Once only: neither its minute nor a later focus fires it again.
    vi.advanceTimersByTime(5 * KEY_END_CHECK_MS);
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it('fires on a fake clock at its time, with expiresAt null', () => {
    vi.useFakeTimers({ now: T0 });
    const fire = vi.fn();
    watch({ expiresAt: null, signedInAt: T0 }, fire);
    vi.advanceTimersByTime(5 * H + 49 * 60_000);
    expect(fire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it('a timer come late (a machine asleep): the page shown again past the end fires it at once', () => {
    vi.useFakeTimers({ now: T0 });
    const fire = vi.fn();
    const { doc } = watch({ expiresAt: new Date(T0 + 6 * H).toISOString(), signedInAt: T0 }, fire);
    // The wall clock jumps to 5 h 55 min while the timers stand still (none of them ran in the sleep).
    vi.setSystemTime(T0 + 5 * H + 55 * 60_000);
    expect(fire).not.toHaveBeenCalled();
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(fire).not.toHaveBeenCalled();
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
    expect(fire).toHaveBeenCalledTimes(1);
  });

  it('a timer come late: focus, back online, or the next minute fires it at once', () => {
    for (const how of ['focus', 'online', 'minute'] as const) {
      vi.useFakeTimers({ now: T0 });
      const fire = vi.fn();
      const { win } = watch({ expiresAt: null, signedInAt: T0 }, fire);
      vi.setSystemTime(T0 + 5 * H + 51 * 60_000);
      if (how === 'minute') vi.advanceTimersByTime(KEY_END_CHECK_MS);
      else win.dispatchEvent(new Event(how));
      expect(fire, how).toHaveBeenCalledTimes(1);
      vi.useRealTimers();
    }
  });

  it('before the end, a focus or a minute fires nothing', () => {
    vi.useFakeTimers({ now: T0 });
    const fire = vi.fn();
    const { win } = watch({ expiresAt: null, signedInAt: T0 }, fire);
    vi.setSystemTime(T0 + 5 * H);
    win.dispatchEvent(new Event('focus'));
    vi.advanceTimersByTime(KEY_END_CHECK_MS);
    expect(fire).not.toHaveBeenCalled();
  });

  it('is stopped by its stop: no timer, no minute, no listener fires it', () => {
    vi.useFakeTimers({ now: T0 });
    const fire = vi.fn();
    const { stop, win } = watch({ expiresAt: null, signedInAt: T0 }, fire);
    stop();
    vi.setSystemTime(T0 + 7 * H);
    win.dispatchEvent(new Event('focus'));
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
