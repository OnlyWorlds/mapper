// How a sign-in that made keys is taken back, in order: its boards have ended (every act not yet sent
// dropped, nothing more sent on a key), then the mint and the write in flight are waited for, each
// bounded by its time limit, then each key the sign-in made is revoked by its id, and the token last.
// A token's revoke alone would hand its keys to another live tab of the mapper, so the keys go first.
import { REVOKE_LIMIT_MS, revokeKey, revokeToken, type RevokeOutcome, type SignedIn } from '../auth/account';
import { BASE_URL, TIME_LIMIT_MS } from '../net/api';
import type { Board } from './board';
import type { Minter } from './mint';

/** A sign-in being ended: its token, the keys it made, its boards, and how many changes were dropped unsent. */
export interface Ending {
  s: Pick<SignedIn, 'token' | 'tokenId'>;
  minter: Minter | null;
  boards: Pick<Board, 'idle'>[];
  dropped: number;
}

export interface Revoked {
  /** Each key, by its id, and whether keel took it back. */
  keys: { id: string; out: RevokeOutcome }[];
  token: RevokeOutcome;
}

/**
 * A page that leaves: the token first, then each key by its id, all sent in this one task, keepalive,
 * none awaited (a page going away cannot wait for an answer). A leaving page often delivers only its
 * first request (Firefox, measured), so the token goes first: when only it lands, a lone tab's keys go
 * with it on keel. With another tab of the mapper signed in as this person, the keys pass to that tab's
 * token instead and stay live until it is revoked (the README's known gap); a key's own revoke after its
 * token's is a 401. Sign-out and the key's end, which wait for each answer, revoke the keys first.
 */
export function revokeLeaving(s: Pick<SignedIn, 'token' | 'tokenId'>, keys: readonly { world: string; id: string }[], opts: { fetchImpl?: typeof fetch; token?: boolean } = {}): void {
  const f = opts.fetchImpl ?? fetch;
  // Each request is started here, by a plain call in this task: no async function, no await, no SDK
  // call between the handler and the fetch. A browser that refuses a keepalive request that needs a
  // preflight is asked once more without keepalive (that one may not outlive the page).
  const send = (path: string) => {
    const init: RequestInit = { method: 'DELETE', headers: { Authorization: `Bearer ${s.token}` }, credentials: 'omit', keepalive: true, signal: AbortSignal.timeout(REVOKE_LIMIT_MS) };
    f(`${BASE_URL}${path}`, init).catch(() => f(`${BASE_URL}${path}`, { ...init, keepalive: false }).catch(() => undefined));
  };
  // `token: false`: the caller has started the token's revoke itself, first (pagehide does, see App).
  if (s.tokenId && opts.token !== false) send(`/account/tokens/${encodeURIComponent(s.tokenId)}`);
  for (const k of keys) send(`/account/worlds/${encodeURIComponent(k.world)}/keys/${encodeURIComponent(k.id)}`);
}

/** The waits, then the keys by id, then the token. Answers what each revoke did. */
export async function revokeAfter(e: Ending, opts: { limitMs?: number; fetchImpl?: typeof fetch } = {}): Promise<Revoked> {
  const limit = opts.limitMs ?? TIME_LIMIT_MS;
  const bounded = (p: Promise<unknown>) => {
    let t: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([p, new Promise((r) => (t = setTimeout(r, limit)))]).finally(() => clearTimeout(t));
  };
  await bounded(e.minter?.settled() ?? Promise.resolve());
  await bounded(Promise.all(e.boards.map((b) => b.idle())));
  const keys: Revoked['keys'] = [];
  for (const k of e.minter?.close() ?? []) keys.push({ id: k.id, out: await revokeKey(e.s, k.world, k.id, { fetchImpl: opts.fetchImpl }) });
  const token = await revokeToken(e.s, { fetchImpl: opts.fetchImpl });
  return { keys, token };
}
