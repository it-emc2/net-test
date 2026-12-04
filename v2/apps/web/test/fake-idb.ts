// A minimal in-memory IndexedDB — only what the device readers (features/home/idb.ts, device.ts)
// use: open an existing database (a missing one is not created), getAll/getAllKeys, delete,
// openCursor. Not a general fake; no new dependency (fake-indexeddb is not installed).
import { vi } from "vitest";

type Store = { keyPath: string | null; rows: Map<IDBValidKey, unknown> };
export type FakeDbs = Record<string, Record<string, Store>>;

/** `seed`: { dbName: { storeName: { keyPath, rows: [[key, value], …] } } } */
export function fakeIndexedDb(seed: Record<string, Record<string, { keyPath: string | null; rows: [IDBValidKey, unknown][] }>>) {
  const dbs: FakeDbs = {};
  for (const [db, stores] of Object.entries(seed)) {
    dbs[db] = {};
    for (const [s, def] of Object.entries(stores)) dbs[db]![s] = { keyPath: def.keyPath, rows: new Map(def.rows) };
  }
  const later = (fn: () => void) => queueMicrotask(fn);
  const request = (run: () => unknown) => {
    const r: { result?: unknown; error: null; onsuccess?: () => void; onerror?: () => void } = { error: null };
    later(() => { r.result = run(); r.onsuccess?.(); });
    return r;
  };
  const database = (name: string) => {
    const stores = dbs[name]!;
    return {
      objectStoreNames: { contains: (s: string) => s in stores },
      close: () => undefined,
      transaction(names: string | string[]) {
        const t: { oncomplete?: () => void; onerror?: () => void; onabort?: () => void; error: null; objectStore: (s: string) => unknown } = {
          error: null,
          objectStore: (s: string) => {
            const st = stores[s];
            if (!st) throw new Error(`NotFoundError: ${s}`);
            return {
              getAll: () => request(() => [...st.rows.values()]),
              getAllKeys: () => request(() => [...st.rows.keys()]),
              get: (k: IDBValidKey) => request(() => st.rows.get(k)),
              delete: (k: IDBValidKey) => request(() => { st.rows.delete(k); }),
              openCursor: () => {
                const keys = [...st.rows.keys()];
                let i = 0;
                const r: { result: unknown; onsuccess?: () => void } = { result: null };
                const step = () => later(() => {
                  const k = keys[i++];
                  r.result = k === undefined ? null : { value: st.rows.get(k), delete: () => st.rows.delete(k), continue: step };
                  r.onsuccess?.();
                });
                step();
                return r;
              },
            };
          },
        };
        void names;
        setTimeout(() => t.oncomplete?.(), 0); // after every request of this tick
        return t;
      },
    };
  };
  const idb = {
    open(name: string) {
      const req: { result?: unknown; transaction?: { abort: () => void }; onsuccess?: () => void; onerror?: () => void; onupgradeneeded?: () => void; onblocked?: () => void; error?: unknown } = {};
      later(() => {
        if (!dbs[name]) { // a missing database: the reader aborts the upgrade — nothing is created
          let aborted = false;
          req.transaction = { abort: () => { aborted = true; } };
          req.onupgradeneeded?.();
          if (aborted) { req.error = new Error("AbortError"); req.onerror?.(); return; }
          dbs[name] = {};
        }
        req.result = database(name);
        req.onsuccess?.();
      });
      return req;
    },
  };
  vi.stubGlobal("indexedDB", idb);
  return dbs;
}
