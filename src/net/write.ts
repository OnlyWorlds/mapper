// A world's writes: the SDK's client on a pasted write key and its PIN, through a fetch of its own.
// That fetch keeps the reads' time limit over the whole answer and waits out a 429 of the request
// budget (said as the reads say it), but it takes no page's signal: leaving the page, a route, a
// key change or a reload of the route never aborts a write. A 429 whose `param` is `API-Pin` (the
// account's PIN wall after wrong PINs) is handed back at once, never waited out or sent again.
// The first body sent under an Idempotency-Key is kept, and any later send under that key sends
// those exact bytes (keel compares a replay's raw bytes). Requests go through the page's queue, one
// at a time with the reads. Errors come back whole (a 412's `current`, a 202's `proposal`); an
// answer that never came (the time limit, the network) is a `LostAnswer`: the write may have landed.
import { OwNetworkError, OwV2Client, type OwElement, type OwMe } from '@onlyworlds/sdk';
import { BASE_URL, ReadQueue, TimeLimitError, TIME_LIMIT_MS } from './api';
import type { Row } from '../core/types';

/** The write's answer never came: it may or may not have landed, and only a read can tell. */
export class LostAnswer extends Error {
  constructor(readonly why: 'timeout' | 'network') {
    super(why === 'timeout' ? 'no answer within the time limit' : 'the request did not reach OnlyWorlds');
  }
}

export interface WriteOptions {
  key: string;
  /** The PIN, held in page memory only; null until one is typed. */
  pin: string | null;
  queue: ReadQueue;
  baseUrl?: string;
  timeoutMs?: number;
  /** Called while a 429 of the request budget is waited out, with the seconds left (0 when sending again). */
  onWait?: (seconds: number) => void;
  fetch?: typeof globalThis.fetch;
}

/** The 429 is the PIN wall's: its body names `API-Pin`. */
function isPinWall(body: ArrayBuffer): boolean {
  try {
    const j = JSON.parse(new TextDecoder().decode(body)) as { param?: unknown; error?: { param?: unknown } };
    return (j?.param ?? j?.error?.param) === 'API-Pin';
  } catch {
    return false;
  }
}

function headerOf(init: RequestInit | undefined, name: string): string | null {
  const h = init?.headers;
  if (!h) return null;
  if (h instanceof Headers) return h.get(name);
  if (Array.isArray(h)) return h.find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1] ?? null;
  const rec = h as Record<string, string>;
  for (const k of Object.keys(rec)) if (k.toLowerCase() === name.toLowerCase()) return rec[k];
  return null;
}

/** The write fetch: the time limit and the budget's 429 wait, no page signal, a key's first body kept. */
export function writeFetch(o: Pick<WriteOptions, 'timeoutMs' | 'onWait' | 'fetch'>): typeof fetch & { calls: number } {
  const base = o.fetch ?? globalThis.fetch.bind(globalThis);
  const limit = o.timeoutMs ?? TIME_LIMIT_MS;
  const firstBody = new Map<string, BodyInit | null | undefined>();
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const key = headerOf(init, 'Idempotency-Key');
    let body = init?.body;
    if (key) {
      if (firstBody.has(key)) body = firstBody.get(key);
      else firstBody.set(key, body);
    }
    for (let attempt = 0; ; attempt++) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(new TimeLimitError(limit)), limit);
      f.calls++;
      let res: Response;
      let got: ArrayBuffer;
      try {
        const r = await base(input, { ...init, body, signal: ctl.signal });
        got = await r.arrayBuffer();
        res = new Response(r.status === 204 || r.status === 304 ? null : got, { status: r.status, statusText: r.statusText, headers: r.headers });
      } catch (e) {
        const why = ctl.signal.reason;
        throw why instanceof TimeLimitError ? why : e;
      } finally {
        clearTimeout(timer);
      }
      if (res.status !== 429 || attempt >= 3 || isPinWall(got)) return res;
      const reset = Number(res.headers.get('RateLimit-Reset') ?? res.headers.get('Retry-After') ?? '10');
      let left = Math.min(70, Math.max(1, Number.isFinite(reset) ? Math.ceil(reset) : 10));
      while (left > 0) {
        o.onWait?.(left);
        await new Promise((r) => setTimeout(r, 1000));
        left--;
      }
      o.onWait?.(0);
    }
  }) as typeof fetch & { calls: number };
  f.calls = 0;
  return f;
}

/** A lost answer, or the SDK's error as it was. */
function lostOr(e: unknown): unknown {
  if (e instanceof OwNetworkError) {
    const c = (e as OwNetworkError & { cause2?: unknown }).cause2;
    return new LostAnswer(c instanceof TimeLimitError ? 'timeout' : 'network');
  }
  if (e instanceof TimeLimitError) return new LostAnswer('timeout');
  return e;
}

export class WriteClient {
  #client: OwV2Client;
  readonly #o: WriteOptions;
  readonly #fetch: typeof fetch & { calls: number };
  #pin: string | null;

  constructor(o: WriteOptions) {
    this.#o = o;
    this.#pin = o.pin;
    this.#fetch = writeFetch(o);
    this.#client = this.make();
  }

  private make(): OwV2Client {
    return new OwV2Client({ apiKey: this.#o.key, apiPin: this.#pin ?? undefined, baseUrl: this.#o.baseUrl ?? BASE_URL, fetch: this.#fetch, client: 'mapper', pageSize: 1000 });
  }

  /** Requests sent, 429 waits included. */
  get calls(): number {
    return this.#fetch.calls;
  }

  get hasPin(): boolean {
    return this.#pin !== null;
  }

  /** The PIN, once `/me` took it: the client is made again with it, the kept bodies kept. */
  setPin(pin: string | null): void {
    this.#pin = pin;
    this.#client = this.make();
  }

  private run<T>(fn: (c: OwV2Client) => Promise<T>): Promise<T> {
    return this.#o.queue.run(() => fn(this.#client)).catch((e) => {
      throw lostOr(e);
    });
  }

  /** `/me` with a PIN typed now, through a client of its own: the held one keeps its PIN until this one is taken. */
  checkPin(pin: string): Promise<OwMe> {
    const c = new OwV2Client({ apiKey: this.#o.key, apiPin: pin, baseUrl: this.#o.baseUrl ?? BASE_URL, fetch: this.#fetch, client: 'mapper' });
    return this.#o.queue.run(() => c.me()).catch((e) => {
      throw lostOr(e);
    });
  }

  get(type: string, id: string): Promise<Row> {
    return this.run((c) => c.get(type, id)) as unknown as Promise<Row>;
  }

  create(type: string, body: Record<string, unknown>, idempotencyKey: string): Promise<Row> {
    return this.run((c) => c.create(type, body, { idempotencyKey })) as unknown as Promise<Row>;
  }

  patch(type: string, id: string, partial: Record<string, unknown>, ifMatch: number): Promise<Row> {
    return this.run((c) => c.patch(type, id, partial, { ifMatch })) as unknown as Promise<Row>;
  }

  delete(type: string, id: string, ifMatch: number): Promise<void> {
    return this.run((c) => c.delete(type, id, { ifMatch }));
  }
}

export type { OwElement };
