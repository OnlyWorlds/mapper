// A new world for a map, made on the sign-in's account: once, however often Save is pressed. A create
// whose answer was lost may have made it, so before another is sent the account's list is read again, and a
// world of that name that was not there before the first try is the one. The answer's own write key is let
// go unread: the map is saved on a key bound to the sign-in, as in every other world (work/mint.ts).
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
  | { world: OwAccountWorld }
  /** The account has no PIN and its first world needs one, or the one sent was refused. */
  | { pin: string | null }
  | { words: string };

export class WorldMaker {
  /** The worlds there were before the first try of each name whose answer was lost. */
  private readonly tried = new Map<string, Set<string>>();

  constructor(private readonly o: NewWorldOptions) {}

  async make(name: string, pin: string | null): Promise<NewWorld> {
    if (pin !== null && !/^[1-9]\d{3}$/.test(pin)) return { pin: FIRST_PIN_LINE };
    let before: Set<string>;
    try {
      const now = await this.o.list();
      const known = this.tried.get(name);
      const made = known && now.find((w) => w.role === 'owner' && w.name === name && !known.has(w.id));
      if (made) return this.done(name, made);
      before = known ?? new Set(now.map((w) => w.id));
    } catch {
      return { words: 'Could not read your worlds, so no world was made. Check your connection and try again.' };
    }
    const client = new OwV2Client({ apiKey: this.o.token, baseUrl: this.o.baseUrl ?? BASE_URL, fetch: writeFetch({ timeoutMs: this.o.timeoutMs, fetch: this.o.fetch }), client: 'mapper' });
    try {
      const { id, name: n, role, public_read } = await client.createAccountWorld({ name, ...(pin === null ? {} : { pin }) });
      return this.done(name, { id, name: n, role, public_read });
    } catch (e) {
      if (e instanceof OwApiError && e.param === 'pin') return { pin: e.status === 422 && pin === null ? null : 'OnlyWorlds did not take that PIN. Type it again.' };
      if (e instanceof OwApiError && e.status === 401) return { words: 'Your sign-in ended. Sign in again, then press Save.' };
      if (e instanceof OwApiError && e.status < 500) return { words: `OnlyWorlds did not make the world: ${e.message}` };
      this.tried.set(name, before);
      return { words: WORLD_LOST_LINE };
    }
  }

  private done(name: string, world: OwAccountWorld): NewWorld {
    this.tried.delete(name);
    return { world };
  }
}
