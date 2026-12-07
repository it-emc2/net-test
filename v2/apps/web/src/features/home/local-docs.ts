// IndexedDB "nt-local-docs", store "docs" (keyPath "key"): the readable copy of a named draft that
// today's production UI queued offline (src/public/LocalDocsStore.js); its key is the queued record's
// offerKey. Every record is unsent — it is deleted when the queued save reaches the server (upload.ts,
// only after the server confirmed).
import { deleteKey, readAll } from "./idb.js";
import type { LocalDoc } from "./rules.js";

const DB = "nt-local-docs";

export async function localDocs(): Promise<LocalDoc[]> {
  try { return (await readAll<LocalDoc>(DB, "docs")).map((r) => r.value); } catch { return []; }
}

export const removeLocalDoc = (key: string) => deleteKey(DB, "docs", key);
