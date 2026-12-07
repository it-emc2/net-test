// Device records in the exact shapes today's UI writes them (derived from the code, not from a
// real iPad):
//  oc-local       add-on local-store.js + deal-draft.js writeLocal()/markSynced()/put()
//  queue          src/public/OfflineSaveQueue.js trySaveOrQueue() (+ failures/stuck of the sweep)
//  docs           src/public/LocalDocsStore.js save()
//  snapshot       src/public/session-recovery.js currentSnapshot() under "current" / "h:<nr>"
import { sentMark } from "../src/features/home/rules.js";

const PAYLOAD = { activeOffer: "bu", Kundendaten: { firstName: "Max", lastName: "Muster", auftragId: "70010" } };
export const payload = (extra: Record<string, unknown> = {}) => ({ ...PAYLOAD, ...extra });

export function localRec(key: string, f: Record<string, unknown> = {}) {
  return {
    key, offerType: "bu", payload: payload(), localAt: 1764835200000, dirty: true, baseRevision: 3,
    adoptFrom: "", conflict: false, title: "Max Muster", step: "Kundendaten", syncedRevision: 2, syncedAt: 1764830000000, ...f,
  };
}
export const historyRow = (id: number, key: string) => ({ id, key, at: 1764835200000, offerType: "bu", payload: payload(), step: "Kundendaten" });

export function queued(id: string, f: Record<string, unknown> = {}) {
  const createdAt = "2026-12-03T09:15:00.000Z";
  return {
    id, kind: "offer", offerKey: "ANG2026-1203-091500", url: "/api/offers",
    body: { offerNumber: "ANG2026-1203-091500", offerType: "bu", payload: payload({ offerNumber: "ANG2026-1203-091500" }), pricing: null, savedAt: createdAt, clientSaveId: id },
    createdAt, ...f,
  };
}
/** a named draft as DraftsManager.js saveDraftWithName() queues it */
export function queuedDraft(id: string, f: Record<string, unknown> = {}) {
  const createdAt = "2026-12-03T08:00:00.000Z";
  return { id, kind: "draft", offerKey: "draft:bu:Muster", url: "/api/drafts", body: { name: "Muster", offerType: "bu", payload: payload(), savedAt: createdAt, clientSaveId: id }, createdAt, ...f };
}
/** an audit event of the configurator (kind "log"): never uploaded from here */
export const queuedLog = (id: string) => ({ id, kind: "log", offerKey: "", url: "/api/bitrix/log-action", body: { event: "x" }, createdAt: "2026-12-03T07:00:00.000Z" });
export const localDoc = (key = "draft:bu:Muster") => ({ key, kind: "draft", offerType: "bu", name: "Muster", payload: payload(), savedAt: "2026-12-03T08:00:00.000Z" });
export const snapshot = () => ({ payload: payload(), offerType: "bu", step: "Kundendaten", savedAt: "2026-12-03T08:01:00.000Z" });

export { sentMark };

/** the seed of fakeIndexedDb with the four stores and their key paths */
export function seed(o: { drafts?: ReturnType<typeof localRec>[]; history?: ReturnType<typeof historyRow>[]; queue?: { id: string }[]; docs?: { key: string }[]; snapshots?: [string, unknown][] }) {
  const s: Record<string, Record<string, { keyPath: string | null; rows: [IDBValidKey, unknown][] }>> = {};
  if (o.drafts || o.history) s["oc-local"] = { drafts: { keyPath: "key", rows: (o.drafts ?? []).map((r) => [r.key, r]) }, history: { keyPath: "id", rows: (o.history ?? []).map((r) => [r.id, r]) } };
  if (o.queue) s["nt-offline-save-queue"] = { queue: { keyPath: "id", rows: o.queue.map((r) => [r.id, r]) } };
  if (o.docs) s["nt-local-docs"] = { docs: { keyPath: "key", rows: o.docs.map((r) => [r.key, r]) } };
  if (o.snapshots) s["nt-session-recovery"] = { snapshot: { keyPath: null, rows: o.snapshots } };
  return s;
}
