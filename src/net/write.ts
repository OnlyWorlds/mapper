// A world's writes: the SDK's client on a write key and its PIN (a pasted key, or the key a sign-in
// makes at its first write and drops when the sign-in ends), through a fetch of its own.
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

/** Why a signed-in write had no key to go on: the token ended, the account has no PIN, keel refused, no answer, or the sign-in closed. */
export class MintFailed extends Error {
  constructor(
    readonly why: 'ended' | 'pin-required' | 'refused' | 'lost' | 'closed',
    readonly status: number | null = null,
  ) {
    super(`no key made: ${why}`);
  }
}

/** The write key ended (the sign-in ended or was signed out): nothing more is sent on it. */
export class KeyEnded extends Error {
  constructor() {
    super('the write key ended');
  }
}

/**
 * Where a signed-in board's key comes from: made at the first write (a mint, work/mint.ts) and then
 * held. `forget` is told when keel no longer takes it, so the next write makes another.
 */
export interface KeySource {
  key(): Promise<{ id: string; key: string }>;
  forget(id: string): void;
}

export interface WriteOptions {
  /** A pasted write key, or a sign-in's source of one (made at the first write). */
  key: string | KeySource;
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
  /** The client on the key; null until a signed-in board's key is made, and after the key ends. */
  #client: OwV2Client | null = null;
  readonly #o: WriteOptions;
  readonly #fetch: typeof fetch & { calls: number };
  #pin: string | null;
  /** The key now, and its id when a sign-in made it. */
  #key: string | null;
  #keyId: string | null = null;
  #ended = false;

  constructor(o: WriteOptions) {
    this.#o = o;
    this.#pin = o.pin;
    this.#fetch = writeFetch(o);
    this.#key = typeof o.key === 'string' ? o.key : null;
    if (this.#key) this.#client = this.make();
  }

  private make(): OwV2Client {
    return new OwV2Client({ apiKey: this.#key!, apiPin: this.#pin ?? undefined, baseUrl: this.#o.baseUrl ?? BASE_URL, fetch: this.#fetch, client: 'mapper', pageSize: 1000 });
  }

  /** A key to write on is held (a pasted one, or one a sign-in made): nothing to make first. */
  get ready(): boolean {
    return this.#client !== null && !this.#ended;
  }

  /** Whether the key is a sign-in's (made by a mint), not a pasted one. */
  get minted(): boolean {
    return typeof this.#o.key !== 'string';
  }

  /** The key, made when a sign-in has none yet (one mint per world at a time). Throws MintFailed or KeyEnded. */
  async prepare(): Promise<void> {
    if (this.#ended) throw new KeyEnded();
    if (this.#client) return;
    const k = await (this.#o.key as KeySource).key();
    if (this.#ended) throw new KeyEnded();
    if (this.#client) return;
    this.#key = k.key;
    this.#keyId = k.id;
    this.#client = this.make();
  }

  /** keel no longer takes this key (revoked elsewhere): a sign-in's is forgotten, and the next write makes another. */
  keyRefused(): void {
    if (!this.minted || !this.#keyId) return;
    (this.#o.key as KeySource).forget(this.#keyId);
    this.#client = null;
    this.#key = null;
    this.#keyId = null;
  }

  /** The key and PIN are dropped and nothing more is sent: a write already on the wire finishes on its own. */
  end(): void {
    this.#ended = true;
    this.#client = null;
    this.#key = null;
    this.#keyId = null;
    this.#pin = null;
  }

  get ended(): boolean {
    return this.#ended;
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
    if (this.#ended) return;
    this.#pin = pin;
    if (this.#key) this.#client = this.make();
  }

  private run<T>(fn: (c: OwV2Client) => Promise<T>): Promise<T> {
    if (this.#ended) return Promise.reject(new KeyEnded());
    // A pasted key's client is held from the start, so its request is queued at once, as it always was.
    if (!this.#client) return this.prepare().then(() => this.run(fn));
    return this.#o.queue
      .run(() => {
        // Ended while it waited its turn: never sent.
        const c = this.#client;
        if (this.#ended || !c) return Promise.reject(new KeyEnded());
        return fn(c);
      })
      .catch((e) => {
        throw lostOr(e);
      });
  }

  /** `/me` with a PIN typed now, through a client of its own: the held one keeps its PIN until this one is taken. */
  checkPin(pin: string): Promise<OwMe> {
    if (this.#ended) return Promise.reject(new KeyEnded());
    if (!this.#key) return this.prepare().then(() => this.checkPin(pin));
    const c = new OwV2Client({ apiKey: this.#key, apiPin: pin, baseUrl: this.#o.baseUrl ?? BASE_URL, fetch: this.#fetch, client: 'mapper' });
    return this.#o.queue.run(() => (this.#ended ? Promise.reject(new KeyEnded()) : c.me())).catch((e) => {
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

  /** A list's atomic add or remove on keel (`POST /{type}/{id}/links/{field}`), tied to a seq like a patch. */
  editLinks(type: string, id: string, field: string, edit: { add?: string[]; remove?: string[] }, ifMatch: number): Promise<Row> {
    return this.run((c) => c.editLinks(type, id, field, edit, { ifMatch })) as unknown as Promise<Row>;
  }
}

export type { OwElement };
