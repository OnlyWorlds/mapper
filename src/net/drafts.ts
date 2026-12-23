// The maps made on this computer, in an IndexedDB of their own: two stores, the drafts' rows and their
// pictures, so an act writes the rows again and never the picture. What is written is `keptForm`: no key,
// PIN or token, and none of a private world's names. Every call answers whether it worked, with words for
// the page when it did not: a full or a refused store is never swallowed.
//
// Two tabs may hold one draft. Each write leaves a mark of its own on it, and a tab writes only over a mark
// it wrote or has read: a tab that is behind is refused (`elsewhere`), never the one to undo the other. A
// delete asks the same.
import { keptForm, summaryOf, type Draft, type DraftSummary } from '../core/draft';

export const DRAFT_DB = 'mapper-drafts';
const DRAFTS = 'drafts';
const PICTURES = 'pictures';

export type StoreWhy = 'full' | 'refused' | 'elsewhere';
export type Answer<T> = { ok: true; value: T } | { ok: false; why: StoreWhy; words: string };

export const STORE_WORDS: Record<StoreWhy, string> = {
  full: 'This browser has no room left for the map. The last change is not kept: free some space, or save the map to a world.',
  refused: 'This browser did not let the mapper keep the map. It is lost when you leave this page, unless you save it to a world.',
  elsewhere: 'This map was changed, saved or deleted in another tab. Open it again to go on.',
};

interface Kept {
  mark: string;
  draft: Draft;
}

type KeptPicture = Blob | { type: string; bytes: ArrayBuffer };

class Elsewhere extends Error {}

function done<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((ok, no) => {
    req.onsuccess = () => ok(req.result);
    req.onerror = () => no(req.error ?? new Error('storage'));
  });
}

function finished(tx: IDBTransaction): Promise<void> {
  const end = new Promise<void>((ok, no) => {
    tx.oncomplete = () => ok();
    tx.onabort = () => no(tx.error ?? new Error('storage'));
    tx.onerror = () => no(tx.error ?? new Error('storage'));
  });
  // A write that throws at once is told by its throw, and nobody waits for this end any more.
  end.catch(() => undefined);
  return end;
}

function whyOf(e: unknown): StoreWhy {
  if (e instanceof Elsewhere) return 'elsewhere';
  return (e as { name?: unknown } | null)?.name === 'QuotaExceededError' ? 'full' : 'refused';
}

export class DraftStore {
  private opened: Promise<IDBDatabase> | null = null;
  /** The marks this tab wrote or has read. */
  private readonly mine = new Set<string>();
  /** The marks this tab has only listed: enough to delete the map a person sees there, never to write over it. */
  private readonly listed = new Set<string>();
  private blobs: Promise<boolean> | null = null;
  /** Maps this store could not take when they were made, and why: they are not here, and no other tab's doing. */
  private readonly untaken = new Map<string, StoreWhy>();

  constructor(private readonly factory: () => IDBFactory | undefined = () => globalThis.indexedDB) {}

  private db(): Promise<IDBDatabase> {
    this.opened ??= new Promise<IDBDatabase>((ok, no) => {
      const f = this.factory();
      if (!f) return no(new Error('no storage'));
      const req = f.open(DRAFT_DB, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(DRAFTS);
        req.result.createObjectStore(PICTURES);
      };
      req.onsuccess = () => {
        const d = req.result;
        const again = () => {
          this.opened = null;
        };
        // Another tab's newer version: this one lets go, and opens again at its next use.
        d.onversionchange = () => {
          d.close();
          again();
        };
        d.onclose = again;
        ok(d);
      };
      req.onerror = () => no(req.error ?? new Error('no storage'));
      req.onblocked = () => no(new Error('storage blocked'));
    }).catch((e) => {
      this.opened = null;
      throw e;
    });
    return this.opened;
  }

  private async answer<T>(go: (d: IDBDatabase) => Promise<T>): Promise<Answer<T>> {
    try {
      return { ok: true, value: await go(await this.db()) };
    } catch (e) {
      const why = whyOf(e);
      if (why === 'refused') console.warn('[mapper] the map store:', e);
      return { ok: false, why, words: STORE_WORDS[why] };
    }
  }

  private kept(draft: Draft): Kept {
    const mark = crypto.randomUUID();
    this.mine.add(mark);
    return { mark, draft: keptForm(draft) };
  }

  /**
   * Whether this browser keeps a Blob, asked once with a small one, alone. WebKit's private window does
   * not; and a Blob refused there after another write in the same transaction leaves the whole database
   * without an answer, so it is never found out on a map.
   */
  private keepsBlobs(d: IDBDatabase): Promise<boolean> {
    this.blobs ??= (async () => {
      const key = `try ${crypto.randomUUID()}`;
      try {
        const tx = d.transaction(PICTURES, 'readwrite');
        const end = finished(tx);
        tx.objectStore(PICTURES).put(new Blob(['x']), key);
        await end;
      } catch (e) {
        if (whyOf(e) === 'full') this.blobs = null;
        return false;
      }
      const out = d.transaction(PICTURES, 'readwrite');
      const end = finished(out);
      out.objectStore(PICTURES).delete(key);
      await end;
      return true;
    })();
    return this.blobs;
  }

  /** A new map, with its picture: both, or neither. The picture is kept as the Blob it is, or as its bytes where no Blob is kept. */
  async create(draft: Draft, picture: Blob): Promise<Answer<void>> {
    const a = await this.answer(async (d) => {
      const kept: KeptPicture = (await this.keepsBlobs(d)) ? picture : { type: picture.type, bytes: await picture.arrayBuffer() };
      const tx = d.transaction([DRAFTS, PICTURES], 'readwrite');
      const end = finished(tx);
      tx.objectStore(DRAFTS).put(this.kept(draft), draft.id);
      tx.objectStore(PICTURES).put(kept, draft.id);
      await end;
    });
    if (a.ok) this.untaken.delete(draft.id);
    else this.untaken.set(draft.id, a.why);
    return a;
  }

  /** The map as it is after an act. Its picture never changes, so it is not written again. */
  async put(draft: Draft): Promise<Answer<void>> {
    const why = this.untaken.get(draft.id);
    if (why) return { ok: false, why, words: STORE_WORDS[why] };
    return this.answer(async (d) => {
      const tx = d.transaction(DRAFTS, 'readwrite');
      const end = finished(tx);
      const store = tx.objectStore(DRAFTS);
      let behind = false;
      const held = store.get(draft.id) as IDBRequest<Kept | undefined>;
      held.onsuccess = () => {
        if (held.result && this.mine.has(held.result.mark)) store.put(this.kept(draft), draft.id);
        else behind = true;
      };
      await end;
      if (behind) throw new Elsewhere();
    });
  }

  /** Every map kept here, the last changed first. */
  list(): Promise<Answer<DraftSummary[]>> {
    return this.answer(async (d) => {
      const all = (await done(d.transaction(DRAFTS, 'readonly').objectStore(DRAFTS).getAll())) as Kept[];
      for (const k of all) this.listed.add(k.mark);
      return all.map((k) => summaryOf(k.draft)).sort((a, b) => b.changed - a.changed);
    });
  }

  /**
   * One map with its picture, or null when it is not here (or its picture is not). `look`: only to show it. That
   * is not having it open: a save of this tab's may not write over what another tab has made of it since.
   */
  read(id: string, look = false): Promise<Answer<{ draft: Draft; picture: Blob } | null>> {
    return this.answer(async (d) => {
      const tx = d.transaction([DRAFTS, PICTURES], 'readonly');
      const [k, picture] = await Promise.all([done(tx.objectStore(DRAFTS).get(id)) as Promise<Kept | undefined>, done(tx.objectStore(PICTURES).get(id)) as Promise<KeptPicture | undefined>]);
      if (!k || !picture) return null;
      (look ? this.listed : this.mine).add(k.mark);
      return { draft: k.draft, picture: picture instanceof Blob ? picture : new Blob([picture.bytes], { type: picture.type }) };
    });
  }

  /**
   * A map and its picture, gone from this computer. One not here is gone already; one another tab has
   * changed since this one listed or read it is refused. `own`: listed is not enough, as for a write.
   */
  delete(id: string, own = false): Promise<Answer<void>> {
    return this.answer(async (d) => {
      const tx = d.transaction([DRAFTS, PICTURES], 'readwrite');
      const end = finished(tx);
      const store = tx.objectStore(DRAFTS);
      let behind = false;
      const held = store.get(id) as IDBRequest<Kept | undefined>;
      held.onsuccess = () => {
        const mark = held.result?.mark;
        if (mark !== undefined && !this.mine.has(mark) && (own || !this.listed.has(mark))) return void (behind = true);
        store.delete(id);
        tx.objectStore(PICTURES).delete(id);
      };
      await end;
      if (behind) throw new Elsewhere();
    });
  }
}
