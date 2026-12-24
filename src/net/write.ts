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
// One delete never waits out a 429 as it stands: the one that must follow a look (see `deleteLooked`).
// A picture's upload goes to the media host, not through the queue, with a time limit of its own: it may
// take minutes on a slow line, and the page's reads go on meanwhile. A batch of rows has a longer limit too:
// the server may hold it for minutes behind another write to the world.
import { OwApiError, OwNetworkError, OwV2Client, type OwBacklinkRow, type OwBulkItem, type OwBulkResponse, type OwElement, type OwMe, type OwMediaTicket } from '@onlyworlds/sdk';
import { BASE_URL, ReadQueue, TimeLimitError, TIME_LIMIT_MS } from './api';
import type { Row } from '../core/types';

/** How long a picture's upload may take. */
export const UPLOAD_LIMIT_MS = 5 * 60_000;
/** How long a batch of rows may take. */
export const BATCH_LIMIT_MS = 3 * 60_000;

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
  /** The time limit of a picture's upload. */
  uploadTimeoutMs?: number;
  /** The time limit of a batch of rows. */
  batchTimeoutMs?: number;
  /** Called while a 429 of the request budget is waited out, with the seconds left (0 when sending again). */
  onWait?: (seconds: number) => void;
  fetch?: typeof globalThis.fetch;
}

/** A 429 no short wait ends: the PIN wall's (its body names `API-Pin`), or a day's count used up (`quota_exceeded`). */
function isLongWait(body: ArrayBuffer): boolean {
  try {
    const j = JSON.parse(new TextDecoder().decode(body)) as { param?: unknown; code?: unknown; error?: { param?: unknown; code?: unknown } };
    return (j?.param ?? j?.error?.param) === 'API-Pin' || (j?.code ?? j?.error?.code) === 'quota_exceeded';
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

function isBatch(input: RequestInfo | URL): boolean {
  return /\/bulk\/?(\?|$)/.test(input instanceof Request ? input.url : String(input));
}

/** How often the budget's 429 is waited out for one request. */
const WAITS = 3;

/** The seconds the server asks for before the next request. */
function askedWait(headers: Headers): number {
  const reset = Number(headers.get('RateLimit-Reset') ?? headers.get('Retry-After') ?? '10');
  return Math.min(70, Math.max(1, Number.isFinite(reset) ? Math.ceil(reset) : 10));
}

async function waitOut(seconds: number, onWait: WriteOptions['onWait']): Promise<void> {
  for (let left = seconds; left > 0; left--) {
    onWait?.(left);
    await new Promise((r) => setTimeout(r, 1000));
  }
  onWait?.(0);
}

type WriteFetch = typeof fetch & {
  calls: number;
  /** With `handBack`: the seconds the last answer asked to wait, null when it asked for none. */
  asked: number | null;
};

/**
 * The write fetch: the time limit and the budget's 429 wait, no page signal, a key's first body kept. `handBack`: that
 * 429 is given to the caller, and nothing is waited out here.
 */
export function writeFetch(o: Pick<WriteOptions, 'timeoutMs' | 'batchTimeoutMs' | 'onWait' | 'fetch'>, handBack = false): WriteFetch {
  const base = o.fetch ?? globalThis.fetch.bind(globalThis);
  const firstBody = new Map<string, BodyInit | null | undefined>();
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const limit = isBatch(input) ? o.batchTimeoutMs ?? BATCH_LIMIT_MS : o.timeoutMs ?? TIME_LIMIT_MS;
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
      const wait = res.status === 429 && !isLongWait(got) ? askedWait(res.headers) : null;
      f.asked = wait;
      if (wait === null || attempt >= WAITS || handBack) return res;
      await waitOut(wait, o.onWait);
    }
  }) as WriteFetch;
  f.calls = 0;
  f.asked = null;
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

/** A list's rows; an answer that holds none is no list of the server's. */
function rowsOf<T>(p: { data: T[] }): T[] {
  if (!Array.isArray(p?.data)) throw new SyntaxError('the answer is no list');
  return p.data;
}

/** Every page of what links to an element. */
async function linksTo(page: (o: { limit: number; cursor?: string }) => ReturnType<OwV2Client['backlinks']>): Promise<OwBacklinkRow[]> {
  const rows: OwBacklinkRow[] = [];
  let cursor: string | undefined;
  do {
    const p = await page({ limit: 1000, ...(cursor ? { cursor } : {}) });
    rows.push(...rowsOf(p));
    cursor = p.has_more && p.next_cursor ? p.next_cursor : undefined;
  } while (cursor);
  return rows;
}

export class WriteClient {
  /** The client on the key; null until a signed-in board's key is made, and after the key ends. */
  #client: OwV2Client | null = null;
  readonly #o: WriteOptions;
  readonly #fetch: WriteFetch;
  readonly #uploads: WriteFetch;
  /** For the delete that follows a look: a 429 comes back at once. */
  readonly #atOnce: WriteFetch;
  #pin: string | null;
  /** The key now, and its id when a sign-in made it. */
  #key: string | null;
  #keyId: string | null = null;
  #ended = false;

  constructor(o: WriteOptions) {
    this.#o = o;
    this.#pin = o.pin;
    this.#fetch = writeFetch(o);
    this.#uploads = writeFetch({ fetch: o.fetch, timeoutMs: o.uploadTimeoutMs ?? UPLOAD_LIMIT_MS });
    this.#atOnce = writeFetch(o, true);
    this.#key = typeof o.key === 'string' ? o.key : null;
    if (this.#key) this.#client = this.make();
  }

  private make(fetch = this.#fetch): OwV2Client {
    return new OwV2Client({ apiKey: this.#key!, apiPin: this.#pin ?? undefined, baseUrl: this.#o.baseUrl ?? BASE_URL, fetch, client: 'mapper', pageSize: 1000 });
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
    return this.#fetch.calls + this.#uploads.calls + this.#atOnce.calls;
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

  /** Whose key this is, and for which world. */
  me(): Promise<OwMe> {
    return this.run((c) => c.me());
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

  /**
   * A delete that goes only right after a look at everything that links to the element: `may` is given those heads,
   * and throws to stop it. The two take one turn of the queue, and a 429 of the budget is waited out before another
   * look, never between the look and the delete: that wait can be a minute. `back`: told of that 429, which wrote
   * nothing, so that until the next look no delete is out.
   */
  async deleteLooked(type: string, id: string, ifMatch: number, may: (links: OwBacklinkRow[]) => void, back: () => void): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      this.#atOnce.asked = null;
      try {
        return await this.run(async (c) => {
          may(await linksTo((o) => c.backlinks(type, id, o)).catch((e) => {
            // It is gone already: nothing links to it, and its delete changes nothing.
            if (e instanceof OwApiError && (e.status === 404 || e.status === 410)) return [];
            throw e;
          }));
          if (this.#ended) throw new KeyEnded();
          await this.make(this.#atOnce).delete(type, id, { ifMatch });
        });
      } catch (e) {
        const wait = this.#atOnce.asked;
        if (wait === null || attempt >= WAITS) throw e;
        back();
        await waitOut(wait, this.#o.onWait);
      }
    }
  }

  /** A list's atomic add or remove on keel (`POST /{type}/{id}/links/{field}`), tied to a seq like a patch. */
  editLinks(type: string, id: string, field: string, edit: { add?: string[]; remove?: string[] }, ifMatch: number): Promise<Row> {
    return this.run((c) => c.editLinks(type, id, field, edit, { ifMatch })) as unknown as Promise<Row>;
  }

  /** Every row of a type that a filter keeps, read on the key: what the world holds after a save. */
  async list(type: string, filter: Record<string, string>): Promise<Row[]> {
    const rows: Row[] = [];
    let cursor: string | undefined;
    do {
      const p = await this.run((c) => c.list(type, { limit: 1000, cursor, filter }));
      rows.push(...(rowsOf(p) as unknown as Row[]));
      cursor = p.has_more && p.next_cursor ? p.next_cursor : undefined;
    } while (cursor);
    return rows;
  }

  /** The rows of a type the world holds among these ids, 200 ids a call. */
  async byIds(type: string, ids: readonly string[]): Promise<Row[]> {
    const rows: Row[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const part = ids.slice(i, i + 200);
      const p = await this.run((c) => c.list(type, { ids: part, limit: 1000 }));
      rows.push(...(rowsOf(p) as unknown as Row[]));
    }
    return rows;
  }

  /** The head of every element that links to this one, of one type or of any. */
  async backlinks(type: string, id: string, sourceType?: string): Promise<OwBacklinkRow[]> {
    return linksTo((o) => this.run((c) => c.backlinks(type, id, { ...o, ...(sourceType ? { sourceType } : {}) })));
  }

  /**
   * Rows made together: all of them or none, and never one over a row whose id is held. No
   * Idempotency-Key goes with it: the server keeps an answer that says "nothing was written" under its
   * key for a day, and would say it again after the world had changed. The rows' own ids are what makes
   * a second send safe.
   */
  createAll(items: readonly OwBulkItem[]): Promise<OwBulkResponse> {
    return this.run((c) => c.bulk([...items], { atomic: true, createOnly: true }));
  }

  /** Permission to upload one picture into this world. */
  ticket(): Promise<OwMediaTicket> {
    return this.run((c) => c.createMediaTicket());
  }

  /** A picture's bytes sent on a ticket, under a name of the caller's: answers its address. */
  async upload(picture: ArrayBuffer, key: string, ticket: OwMediaTicket): Promise<{ url: string }> {
    if (this.#ended || !this.#key) throw new KeyEnded();
    // The upload goes on the ticket alone; the key never leaves for the media host.
    const c = new OwV2Client({ apiKey: this.#key, baseUrl: this.#o.baseUrl ?? BASE_URL, fetch: this.#uploads, client: 'mapper' });
    try {
      return await c.uploadImage(picture, { key, ticket });
    } catch (e) {
      throw lostOr(e);
    }
  }

  /** A picture taken off the media host, by its name there. */
  async removePicture(key: string): Promise<void> {
    await this.run((c) => c.removeImage(key));
  }
}

export type { OwElement };
