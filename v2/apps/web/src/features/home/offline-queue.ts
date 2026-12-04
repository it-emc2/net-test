// IndexedDB "nt-offline-save-queue", store "queue" (keyPath "id"): saves of today's production UI
// that failed for lack of a connection (src/public/OfflineSaveQueue.js). Every record is unsent —
// the old UI deletes it once the server took it. Read here; a record is deleted only after the
// server confirmed its upload (upload.ts).
import { deleteKey, readAll } from "./idb.js";
import type { QueuedSave } from "./rules.js";

const DB = "nt-offline-save-queue";

/** oldest first: the order the user saved them (the old sweep replays in that order too) */
export async function queuedSaves(): Promise<QueuedSave[]> {
  try {
    return (await readAll<QueuedSave>(DB, "queue")).map((r) => r.value)
      .sort((a, b) => String(a.createdAt ?? "").localeCompare(String(b.createdAt ?? "")));
  } catch { return []; }
}

export const removeQueuedSave = (id: string) => deleteKey(DB, "queue", id);
