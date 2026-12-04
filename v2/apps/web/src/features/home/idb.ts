// The small IndexedDB toolkit of the device readers. The databases are written by today's UI (same
// origin); here they are only opened if they exist — opening one that does not exist creates
// nothing (the upgrade is aborted), so a tablet that never ran today's UI stays clean.

/** the database, or null when it does not exist / IndexedDB is not available (private mode) */
export function openExisting(name: string): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    let req: IDBOpenDBRequest;
    try { req = indexedDB.open(name); } catch { resolve(null); return; }
    let created = false;
    req.onupgradeneeded = () => { created = true; req.transaction?.abort(); }; // did not exist: leave it so
    req.onsuccess = () => { if (created) { req.result.close(); resolve(null); } else resolve(req.result); };
    req.onerror = () => resolve(null);
    req.onblocked = () => resolve(null);
  });
}

/** every record of `store` with its key; [] when the database or the store is missing */
export async function readAll<T>(name: string, store: string): Promise<{ key: IDBValidKey; value: T }[]> {
  const db = await openExisting(name);
  if (!db) return [];
  try {
    if (!db.objectStoreNames.contains(store)) return [];
    return await new Promise((resolve, reject) => {
      const s = db.transaction(store).objectStore(store);
      const values = s.getAll();
      const keys = s.getAllKeys();
      keys.onsuccess = () => resolve(keys.result.map((key, i) => ({ key, value: values.result[i] as T })));
      keys.onerror = () => reject(keys.error);
    });
  } finally { db.close(); }
}

/** deletes one record; resolves only after the deletion is on disk */
export async function deleteKey(name: string, store: string, key: IDBValidKey): Promise<void> {
  const db = await openExisting(name);
  if (!db) return;
  try {
    await new Promise<void>((resolve, reject) => {
      const t = db.transaction(store, "readwrite");
      t.objectStore(store).delete(key);
      t.oncomplete = () => resolve();
      t.onerror = t.onabort = () => reject(t.error);
    });
  } finally { db.close(); }
}
