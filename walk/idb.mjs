// The browser's own store, played in memory, as far as net/drafts.ts uses it: object stores, transactions
// that run one after another, get, getAll, put and delete, every value a copy. The unit tests open several
// tabs on one of these; what only a real engine shows is walk/picture-b-core.mjs's.

export function playedIdb() {
  const stores = new Map();
  let last = Promise.resolve();
  const played = {
    /** While true, a write finds no room and its transaction is undone. */
    full: false,
    open() {
      const req = {};
      queueMicrotask(() => {
        const db = {
          createObjectStore: (name) => stores.set(name, new Map()),
          close() {},
          transaction,
        };
        req.result = db;
        if (!stores.size) req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    },
  };

  function transaction() {
    const tx = { error: null };
    const todo = [];
    const undo = [];
    const ask = (go) => {
      const req = { error: null };
      todo.push({ req, go });
      return req;
    };
    tx.objectStore = (name) => {
      const rows = stores.get(name);
      const write = (key, change) => {
        const old = rows.get(key);
        undo.push(() => (old === undefined ? rows.delete(key) : rows.set(key, old)));
        change();
      };
      return {
        get: (key) => ask(() => structuredClone(rows.get(key))),
        getAll: () => ask(() => structuredClone([...rows.values()])),
        put: (value, key) => {
          const copy = structuredClone(value);
          return ask(() => {
            if (played.full) throw new DOMException('no room', 'QuotaExceededError');
            write(key, () => rows.set(key, copy));
          });
        },
        delete: (key) => ask(() => write(key, () => rows.delete(key))),
      };
    };
    last = last.then(async () => {
      while (todo.length) {
        const { req, go } = todo.shift();
        try {
          req.result = go();
        } catch (e) {
          for (const back of undo.reverse()) back();
          req.error = tx.error = e;
          req.onerror?.();
          tx.onabort?.();
          return;
        }
        req.onsuccess?.();
        await Promise.resolve();
      }
      tx.oncomplete?.();
    });
    return tx;
  }
  return played;
}
