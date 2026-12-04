// IndexedDB "nt-local-docs", store "docs" (keyPath "key"): the readable copy of a named draft that
// today's production UI queued offline (src/public/LocalDocsStore.js). Every record is unsent — it
// is deleted when the queued save reaches the server. Read-only here (counted, never uploaded).
import { readAll } from "./idb.js";
import type { LocalDoc } from "./rules.js";

export async function localDocs(): Promise<LocalDoc[]> {
  try { return (await readAll<LocalDoc>("nt-local-docs", "docs")).map((r) => r.value); } catch { return []; }
}
