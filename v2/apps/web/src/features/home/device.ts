// The device copies of deal drafts: IndexedDB "oc-local" (written by today's UI through the add-ons
// local-store.js + deal-draft.js, ADR 025). Store "drafts" (keyPath "key"), store "history"
// (autoIncrement id, field "key"). React reads them, deletes them, and — after the server confirmed
// an upload — removes the uploaded copy (upload.ts).
import { openExisting, readAll } from "./idb.js";
import type { DeviceDraft } from "./rules.js";

const DB = "oc-local";

export async function deviceDrafts(): Promise<DeviceDraft[]> {
  try {
    const list = (await readAll<DeviceDraft>(DB, "drafts")).map((r) => r.value);
    return list.sort((a, b) => (b.localAt ?? 0) - (a.localAt ?? 0));
  } catch { return []; } // no IndexedDB (private mode): nothing on the device to show
}

/** the copy as it is now (null when gone) — to see whether it changed during an upload */
export async function deviceDraft(key: string): Promise<DeviceDraft | null> {
  return (await deviceDrafts()).find((r) => r.key === key) ?? null;
}

/** the copy and its device history */
export async function removeDeviceDraft(key: string): Promise<void> {
  const db = await openExisting(DB);
  if (!db) return;
  try {
    await new Promise<void>((res, rej) => {
      const stores = ["drafts", "history"].filter((s) => db.objectStoreNames.contains(s));
      const t = db.transaction(stores, "readwrite");
      t.objectStore("drafts").delete(key);
      if (stores.includes("history")) {
        const c = t.objectStore("history").openCursor(); // history rows are keyed by id, key is a field
        c.onsuccess = () => { const cur = c.result; if (cur) { if ((cur.value as { key?: string }).key === key) cur.delete(); cur.continue(); } };
      }
      t.oncomplete = () => res();
      t.onerror = t.onabort = () => rej(t.error);
    });
  } finally { db.close(); }
}
