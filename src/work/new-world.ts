// A new world for a map, made on the sign-in's account: once, however often Save is pressed. A create
// whose answer was lost may have made it, and may still be on its way. So the account's list is read again,
// and a world of that name that was not there before the first try is the one; and when there is none yet, the
// very same create is sent once more, under the key of the first: the server makes one world of the two. The
// answer's own write key is let go unread: the map is saved on a key bound to the sign-in, as in every other
// world (work/mint.ts).
import { OwApiError, OwV2Client, type OwAccountWorld } from '@onlyworlds/sdk';
import { FIRST_PIN_LINE, WORLD_LOST_LINE } from '../core/draft-words';
import { BASE_URL } from '../net/api';
import { writeFetch } from '../net/write';

export interface NewWorldOptions {
  token: string;
  /** The account's worlds as they are now. */
  list: () => Promise<OwAccountWorld[]>;
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof globalThis.fetch;
}

export type NewWorld =
  /** `pin`: the one an account's first world was made with, which is the account's from then on. */
  | { world: OwAccountWorld; pin: string | null }
  /** The account has no PIN and its first world needs one, or the one sent was refused. */
  | { pin: string | null }
  | { words: string };

/** One create, and what was there before it: sent again it is the same one. In this page's memory only. */
interface Try {
  key: string;
  pin: string | null;
  before: ReadonlySet<string>;
}

export class WorldMaker {
  /** The creates whose answer was lost, by the world's name. */
  private readonly tried = new Map<string, Try>();

  constructor(private readonly o: NewWorldOptions) {}

  /** Names of worlds that may have been made: their create went out, and no answer came. */
  get open(): string[] {
    return [...this.tried.keys()];
  }

  async make(name: string, pin: string | null): Promise<NewWorld> {
    const was = this.tried.get(name);
    let now: OwAccountWorld[];
    try {
      now = await this.o.list();
    } catch {
      return { words: 'Could not read your worlds, so no world was made. Check your connection and try again.' };
    }
    const made = was && now.find((w) => w.role === 'owner' && w.name === name && !was.before.has(w.id));
    if (made) return this.done(name, made, was.pin);
    if (!was && pin !== null && !/^[1-9]\d{3}$/.test(pin)) return { pin: FIRST_PIN_LINE };
    const t: Try = was ?? { key: crypto.randomUUID(), pin, before: new Set(now.map((w) => w.id)) };
    const send = writeFetch({ timeoutMs: this.o.timeoutMs, fetch: this.o.fetch });
    const keyed: typeof fetch = (input, init) => {
      const headers = new Headers(init?.headers);
      headers.set('Idempotency-Key', t.key);
      return send(input, { ...init, headers });
    };
    const client = new OwV2Client({ apiKey: this.o.token, baseUrl: this.o.baseUrl ?? BASE_URL, fetch: keyed, client: 'mapper' });
    try {
      const { id, name: n, role, public_read } = await client.createAccountWorld({ name, ...(t.pin === null ? {} : { pin: t.pin }) });
      return this.done(name, { id, name: n, role, public_read }, t.pin);
    } catch (e) {
      // Refused, but for the one that says the first is still being carried out. A first press refused made nothing.
      // A repeat refused says nothing of the first, which may land yet: it stays the try, unless what was refused
      // is the PIN or the key they share.
      if (e instanceof OwApiError && e.status < 500 && e.code !== 'idempotency_in_flight') {
        const over = !was || e.param === 'pin' || e.code === 'idempotency_error';
        if (over) this.tried.delete(name);
        if (e.param === 'pin') return { pin: e.status === 422 && t.pin === null ? null : 'OnlyWorlds did not take that PIN. Type it again.' };
        if (e.status === 401) return { words: 'Your sign-in ended. Sign in again, then press Save.' };
        return { words: over ? `OnlyWorlds did not make the world: ${e.message}` : `OnlyWorlds refused this try: ${e.message} The first may still have made the world, so press Save again.` };
      }
      this.tried.set(name, t);
      return { words: WORLD_LOST_LINE };
    }
  }

  private done(name: string, world: OwAccountWorld, pin: string | null): NewWorld {
    this.tried.delete(name);
    return { world, pin };
  }
}
