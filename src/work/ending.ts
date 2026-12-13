// How a sign-in that made keys is taken back, in order: its boards have ended (every act not yet sent
// dropped, nothing more sent on a key), then the mint and the write in flight are waited for, each
// bounded by its time limit, then the token, then each key the sign-in made by its id. Every key is
// minted bound to the token (work/mint.ts), so the token's revoke takes them all on keel; a page that
// leaves sends that one revoke alone (App's pageHidden).
import { revokeKey, revokeToken, type RevokeOutcome, type SignedIn } from '../auth/account';
import { TIME_LIMIT_MS } from '../net/api';
import type { Board } from './board';
import type { Minter } from './mint';

/** A sign-in being ended: its token, the keys it made, its boards, and how many changes were dropped unsent. */
export interface Ending {
  s: Pick<SignedIn, 'token' | 'tokenId'>;
  minter: Minter | null;
  boards: Pick<Board, 'idle' | 'writing'>[];
  dropped: number;
}

export interface Revoked {
  /** Each key, by its id, and whether keel took it back (never said: the token's answer is the one the page says). */
  keys: { id: string; out: RevokeOutcome }[];
  token: RevokeOutcome;
}

/**
 * A leaving page whose sign-in holds no token id (a keel that sent none): its token's revoke sent
 * nothing, so each key goes by its id, keepalive, none awaited, as before keys were bound. Answers
 * how many were sent.
 */
export function revokeKeysWithoutToken(s: Pick<SignedIn, 'token' | 'tokenId'>, keys: readonly { world: string; id: string }[], opts: { fetchImpl?: typeof fetch } = {}): number {
  if (s.tokenId) return 0;
  for (const k of keys) void revokeKey(s, k.world, k.id, { fetchImpl: opts.fetchImpl });
  return keys.length;
}

/** The waits, then the token, then the keys by id. Answers what each revoke did. */
export async function revokeAfter(e: Ending, opts: { limitMs?: number; fetchImpl?: typeof fetch } = {}): Promise<Revoked> {
  const limit = opts.limitMs ?? TIME_LIMIT_MS;
  const bounded = (p: Promise<unknown>) => {
    let t: ReturnType<typeof setTimeout> | undefined;
    return Promise.race([p, new Promise((r) => (t = setTimeout(r, limit)))]).finally(() => clearTimeout(t));
  };
  await bounded(e.minter?.settled() ?? Promise.resolve());
  await bounded(Promise.all(e.boards.map((b) => b.idle())));
  const held = e.minter?.close() ?? [];
  // Both: the token's revoke takes every key it holds (each is bound to it); each key by its id after
  // it is a best effort for a token's revoke that did not land (after one that did, each answers 401).
  const token = await revokeToken(e.s, { fetchImpl: opts.fetchImpl });
  const keys = await Promise.all(held.map(async (k) => ({ id: k.id, out: await revokeKey(e.s, k.world, k.id, { fetchImpl: opts.fetchImpl }) })));
  return { keys, token };
}
