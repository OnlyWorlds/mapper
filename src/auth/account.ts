// What a sign-in holds: one account token, in this page's memory only, and the write keys it made
// (one per world the person places pins in, made at their first change there, each bound to the
// token; work/mint.ts). The mapper removes them when it is done with them: on Sign out and at the key's
// end (ten minutes before the token's own), the token, then each key by its id, each answer awaited;
// when the page is left, and when a page comes back from the back/forward cache, the token's revoke
// alone, not awaited, which takes the keys with it on keel (work/ending.ts).
import { BASE_URL } from '../net/api';

export interface SignedIn {
  readonly token: string;
  /** The token's id, for its revoke; null from a keel that did not send one. */
  readonly tokenId: string | null;
  readonly username: string;
  /** When keel ends the token by itself (ISO 8601), or null. */
  readonly expiresAt: string | null;
  /** When the sign-in came back (ms since the epoch): the key's end counts from it when keel names no end. */
  readonly signedInAt: number;
}

/** The board ends its key this long before the token's own end, while the token can still revoke it. */
export const KEY_END_BEFORE_MS = 10 * 60 * 1000;
/** A token with no end named is taken to end this long after the sign-in (keel's `mapper` entry: six hours). */
export const TOKEN_HOURS_MS = 6 * 3600 * 1000;

/**
 * When the board ends its key and the sign-in: ten minutes before the token's `expiresAt`, or, where
 * keel named none, ten minutes before six hours from the sign-in: the board stops before its key ends
 * with the token, and the two are revoked while the token still can. Never before `now`.
 */
export function keyEndAt(s: Pick<SignedIn, 'expiresAt' | 'signedInAt'>, now: number = Date.now()): number {
  const named = s.expiresAt ? Date.parse(s.expiresAt) : Number.NaN;
  const end = Number.isFinite(named) ? named : s.signedInAt + TOKEN_HOURS_MS;
  return Math.max(now, end - KEY_END_BEFORE_MS);
}

export const REVOKE_LIMIT_MS = 8_000;

/**
 * `revoked`: keel took it back (2xx), or it works no more (401). `unconfirmed`: anything else, a 404,
 * a 5xx, no answer or a time-out, so it may still be live. `no-id`: nothing to send.
 */
export type RevokeOutcome = 'revoked' | 'unconfirmed' | 'no-id';

/**
 * `DELETE /account/tokens/{id}` with the token itself as the bearer, keepalive (so it can outlive a
 * page that is leaving) and a time limit. This is the one account call the mapper makes besides its
 * reads, and its answer is the only read-back: a token list would be a second call.
 */
export async function revokeToken(s: Pick<SignedIn, 'token' | 'tokenId'>, opts: { fetchImpl?: typeof fetch; limitMs?: number } = {}): Promise<RevokeOutcome> {
  if (!s.tokenId) return 'no-id';
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), opts.limitMs ?? REVOKE_LIMIT_MS);
  const send = (keepalive: boolean) =>
    (opts.fetchImpl ?? fetch)(`${BASE_URL}/account/tokens/${encodeURIComponent(s.tokenId!)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${s.token}` },
      credentials: 'omit',
      keepalive,
      signal: ctl.signal,
    });
  try {
    let res: Response;
    try {
      res = await send(true);
    } catch (err) {
      // A browser may refuse a keepalive request that needs a preflight: once more without it.
      if (ctl.signal.aborted) throw err;
      res = await send(false);
    }
    if (res.ok || res.status === 401) return 'revoked';
    return 'unconfirmed';
  } catch {
    return 'unconfirmed';
  } finally {
    clearTimeout(timer);
  }
}

/** How often the key's end is read against the wall clock, besides its timer. */
export const KEY_END_CHECK_MS = 60_000;

/**
 * The key's end, watched: `fire` runs once, at `keyEndAt`. A timer alone can come late (a machine that
 * sleeps stops some browsers' timer clocks, and the board would then write on a key past its end), so
 * the wall clock is read again when the page is shown, focused or back online, and every minute; past
 * the end, it fires at once. Answers the stop, for a sign-in that ends sooner.
 */
export function watchKeyEnd(s: Pick<SignedIn, 'expiresAt' | 'signedInAt'>, fire: () => void, opts: { now?: () => number; win?: EventTarget | null; doc?: (EventTarget & { visibilityState?: string }) | null } = {}): () => void {
  const now = opts.now ?? Date.now;
  const end = keyEndAt(s, now());
  const win = opts.win === undefined ? globalThis.window ?? null : opts.win;
  const doc = opts.doc === undefined ? globalThis.document ?? null : opts.doc;
  let done = false;
  const check = () => {
    if (now() >= end) go();
  };
  const onShow = () => {
    if (doc?.visibilityState !== 'hidden') check();
  };
  const stop = () => {
    done = true;
    clearTimeout(timer);
    clearInterval(every);
    doc?.removeEventListener('visibilitychange', onShow);
    win?.removeEventListener('focus', check);
    win?.removeEventListener('online', check);
  };
  function go() {
    if (done) return;
    stop();
    fire();
  }
  const timer = setTimeout(go, Math.min(2 ** 31 - 1, Math.max(0, end - now())));
  const every = setInterval(check, KEY_END_CHECK_MS);
  doc?.addEventListener('visibilitychange', onShow);
  win?.addEventListener('focus', check);
  win?.addEventListener('online', check);
  return stop;
}

/**
 * `DELETE /account/worlds/{world}/keys/{id}`, the token as the bearer, keepalive and a time limit: a
 * key this sign-in made, revoked by the id its mint answered. Only a 2xx is `revoked` (keel answers
 * 204 for a key already revoked too); a 401 is the token gone, so the key was not revoked
 * (`unconfirmed`), and so is anything else.
 */
export async function revokeKey(s: Pick<SignedIn, 'token'>, world: string, keyId: string, opts: { fetchImpl?: typeof fetch; limitMs?: number } = {}): Promise<Exclude<RevokeOutcome, 'no-id'>> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), opts.limitMs ?? REVOKE_LIMIT_MS);
  const send = (keepalive: boolean) =>
    (opts.fetchImpl ?? fetch)(`${BASE_URL}/account/worlds/${encodeURIComponent(world)}/keys/${encodeURIComponent(keyId)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${s.token}` },
      credentials: 'omit',
      keepalive,
      signal: ctl.signal,
    });
  try {
    let res: Response;
    try {
      res = await send(true);
    } catch (err) {
      if (ctl.signal.aborted) throw err;
      res = await send(false);
    }
    return res.ok ? 'revoked' : 'unconfirmed';
  } catch {
    return 'unconfirmed';
  } finally {
    clearTimeout(timer);
  }
}
