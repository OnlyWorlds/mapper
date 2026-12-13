// The write keys a sign-in makes: one per world, at the first board act there, minted on the account
// token (`POST /account/worlds/{id}/keys`, scope write, not kept past the token, bound to it). Bound:
// the token's revoke revokes the key, and keel never passes it to another of the mapper's tokens (another
// tab signed in as the same person); not kept, it ends with the token's own end at the latest. One mint
// per world at a time: acts that meet a mint in flight wait for it. A mint whose answer is lost may have
// made a key all the same, so the key it made is asked for by its Idempotency-Key (`madeWorldKey`),
// revoked by the id keel names, and the mint is sent again under a new key (the same key sent again
// would make a key the lookup cannot find). A key that lands after the lookup answered "none" is bound
// too, and goes with the token's revoke. A 4xx made nothing. A 409 `pin_required` is the account with
// no PIN of its own (a member's write key waits for one). The mint goes through the world's queue, one
// request at a time with its reads and writes, on a fetch of its own that no page signal stops.
import { OwApiError, OwV2Client } from '@onlyworlds/sdk';
import { revokeKey, type SignedIn } from '../auth/account';
import { BASE_URL, ReadQueue, TimeLimitError, TIME_LIMIT_MS } from '../net/api';
import { MintFailed, writeFetch } from '../net/write';
import { isGateway } from './board';

export { MintFailed };

/** A key this sign-in made: the world, the id its revoke takes, and the key itself (page memory only). */
export interface MintedKey {
  world: string;
  id: string;
  key: string;
}

/**
 * The name a minted key carries on the world's keys list, beside its token's "Maps on Chrome": the
 * tool and the browser, read from the user agent. Never a secret, never a person's name.
 */
export function keyName(ua: string): string {
  const browser = /Edg\/|EdgiOS\/|EdgA\//.test(ua) ? 'Edge'
    : /OPR\//.test(ua) ? 'Opera'
    : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS\//.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari'
    : null;
  return browser ? `Maps, signed in on ${browser}` : 'Maps, signed in';
}

/** A mint lost this many times running gives up (each one asked after and swept). */
export const MINT_TRIES = 2;

export interface MinterOptions {
  /** The sign-in the keys are minted on. */
  session: Pick<SignedIn, 'token'>;
  /** The first 401 on the token: the sign-in has ended (said once by the page). */
  onEnded?: () => void;
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof globalThis.fetch;
}

const lostAnswer = (e: unknown): boolean => {
  if (e instanceof TimeLimitError || isGateway(e)) return true;
  if (e instanceof OwApiError) return e.status >= 500;
  // The SDK's network error (a fetch that failed or was stopped by the time limit), or no answer at all.
  return !(e instanceof OwApiError);
};

export class Minter {
  readonly #o: MinterOptions;
  readonly #client: OwV2Client;
  /** The keys held, by world. */
  readonly #keys = new Map<string, MintedKey>();
  /** One mint per world at a time. */
  readonly #minting = new Map<string, Promise<MintedKey>>();
  #closed = false;
  /** Mints sent (each try), for the walks and the units. */
  sent = 0;

  constructor(o: MinterOptions) {
    this.#o = o;
    const f = writeFetch({ timeoutMs: o.timeoutMs, fetch: o.fetch });
    this.#client = new OwV2Client({ apiKey: o.session.token, baseUrl: o.baseUrl ?? BASE_URL, fetch: f, client: 'mapper' });
  }

  /** The key for a world: the one held, or one mint (shared by every act that asks meanwhile). */
  key(world: string, queue: ReadQueue): Promise<MintedKey> {
    if (this.#closed) return Promise.reject(new MintFailed('closed'));
    const held = this.#keys.get(world);
    if (held) return Promise.resolve(held);
    const running = this.#minting.get(world);
    if (running) return running;
    const p = this.mint(world, queue).finally(() => this.#minting.delete(world));
    this.#minting.set(world, p);
    return p;
  }

  /** Whether a key for this world is held now (no mint needed). */
  holds(world: string): boolean {
    return this.#keys.has(world);
  }

  /** The keys held now, for their revokes. */
  held(): MintedKey[] {
    return [...this.#keys.values()];
  }

  /** Every mint in flight, settled (each bounded by its time limit and its one lookup). */
  settled(): Promise<void> {
    return Promise.allSettled([...this.#minting.values()]).then(() => undefined);
  }

  /** A key keel no longer takes (revoked elsewhere): forgotten, so the next act mints anew. Only that key. */
  forget(world: string, keyId: string): void {
    if (this.#keys.get(world)?.id === keyId) this.#keys.delete(world);
  }

  /** Nothing more is minted, and the keys are dropped from memory: answers the ones held, for their revokes. */
  close(): MintedKey[] {
    this.#closed = true;
    const keys = this.held();
    this.#keys.clear();
    return keys;
  }

  get closed(): boolean {
    return this.#closed;
  }

  private ended(): MintFailed {
    this.#o.onEnded?.();
    return new MintFailed('ended', 401);
  }

  private async mint(world: string, queue: ReadQueue): Promise<MintedKey> {
    for (let i = 0; i < MINT_TRIES; i++) {
      if (this.#closed) throw new MintFailed('closed');
      const idempotencyKey = crypto.randomUUID();
      try {
        this.sent++;
        const got = await queue.run(() => this.#client.mintWorldKey(world, { scope: 'write', name: keyName(globalThis.navigator?.userAgent ?? ''), keep: false, bound: true, idempotencyKey }));
        const k: MintedKey = { world, id: got.id, key: got.key };
        if (this.#closed) {
          // The sign-in ended while it was made: taken back by its id at once, never used.
          void revokeKey(this.#o.session, world, k.id, { fetchImpl: this.#o.fetch });
          throw new MintFailed('closed');
        }
        this.#keys.set(world, k);
        return k;
      } catch (e) {
        if (e instanceof MintFailed) throw e;
        if (e instanceof OwApiError && e.status === 401) throw this.ended();
        if (e instanceof OwApiError && e.status === 409 && e.code === 'pin_required') throw new MintFailed('pin-required', 409);
        if (!lostAnswer(e)) throw new MintFailed('refused', e instanceof OwApiError ? e.status : null);
        // Lost: the key it may have made is asked for by its Idempotency-Key and revoked by the id keel names.
        await this.sweep(world, idempotencyKey, queue);
      }
    }
    throw new MintFailed('lost');
  }

  /** A lost mint's key, found by its Idempotency-Key and revoked by its id; one not found goes as a late key does (the head). */
  private async sweep(world: string, idempotencyKey: string, queue: ReadQueue): Promise<void> {
    let row;
    try {
      row = await queue.run(() => this.#client.madeWorldKey(world, idempotencyKey, { signal: AbortSignal.timeout(this.#o.timeoutMs ?? TIME_LIMIT_MS) }));
    } catch (e) {
      if (e instanceof OwApiError && e.status === 401) throw this.ended();
      return;
    }
    if (!row || row.revoked) return;
    const out = await queue.run(() => revokeKey(this.#o.session, world, row.id, { fetchImpl: this.#o.fetch }));
    if (out !== 'revoked') console.warn('[mapper] a key a lost mint made was not revoked; it is bound to the token, and goes with it');
  }
}
