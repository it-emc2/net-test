// IndexedDB "nt-session-recovery", store "snapshot" (no keyPath): form snapshots of today's
// production UI (src/public/session-recovery.js) under "current" and "h:<offer number>". A safety
// net, not a send queue: nothing marks whether a snapshot reached the server. Read-only here (counted).
import { readAll } from "./idb.js";
import type { SessionSnapshot } from "./rules.js";

export async function sessionSnapshots(): Promise<SessionSnapshot[]> {
  try {
    return (await readAll<Omit<SessionSnapshot, "key">>("nt-session-recovery", "snapshot")).map((r) => ({ ...r.value, key: String(r.key) }));
  } catch { return []; }
}
