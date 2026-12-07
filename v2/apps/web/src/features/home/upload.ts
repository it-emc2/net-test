// Bringing device-only work to the server (rules in rules.ts). Each upload answers with an outcome
// and deletes the device copy only after the server confirmed the save.
import { ApiFailure, call } from "../../shared/api/index.js";
import { deviceDraft, removeDeviceDraft } from "./device.js";
import { removeLocalDoc } from "./local-docs.js";
import { queuedSaves, removeQueuedSave } from "./offline-queue.js";
import { baseFromServer, knownBase, localDocDone, NEWER_ON_SERVER, queuedDraftRefusal, queuedOfferDecision, type DeviceDraft, type QueuedSave, type UploadOutcome } from "./rules.js";

const failed = (e: unknown): UploadOutcome => ({ status: "failed", message: e instanceof ApiFailure ? e.message : "Übertragen hat nicht geklappt." });
const is404 = (e: unknown) => e instanceof ApiFailure && e.status === 404;

/** an oc-local draft → the deal draft it belongs to */
export async function uploadDeviceDraft(r: DeviceDraft): Promise<UploadOutcome> {
  if (r.conflict) return { status: "kept", message: NEWER_ON_SERVER };
  if (!r.payload || !r.offerType) return { status: "failed", message: "Dieser Stand ist unvollständig und kann nicht übertragen werden. Bitte im Büro melden." };
  try {
    let base: number | "newer" | null = knownBase(r);
    if (base === null) {
      const server = await call("dealDraft", { params: { dealId: r.key } }).catch((e) => { if (is404(e)) return null; throw e; });
      base = baseFromServer(r, server);
    }
    if (base === "newer") return { status: "kept", message: NEWER_ON_SERVER };
    await call("saveDealDraft", { params: { dealId: r.key }, body: { offerType: r.offerType, payload: r.payload, baseRevision: base } });
  } catch (e) {
    if (e instanceof ApiFailure && e.status === 409) return { status: "kept", message: e.code === "REVISION_CONFLICT" ? NEWER_ON_SERVER : e.message };
    return failed(e);
  }
  // saved: the copy goes — unless today's UI wrote a newer state meanwhile (then it stays, unsent)
  const now = await deviceDraft(r.key).catch(() => null);
  if (now && now.localAt === r.localAt) await removeDeviceDraft(r.key).catch(() => undefined);
  return { status: "done" };
}

/** a queued offer of the old app → POST /api/offers, as its own sweep did */
export async function uploadQueuedOffer(q: QueuedSave): Promise<UploadOutcome> {
  const nr = String(q.body?.offerNumber ?? "");
  try {
    const stored = await call("storedOffer", { params: { offerNumber: nr } }).then((x) => x.offer).catch((e) => { if (is404(e)) return null; throw e; });
    const decision = queuedOfferDecision(q, stored);
    if (decision === "newer") return { status: "kept", message: NEWER_ON_SERVER };
    // deliberately without `client: "react"`: this is the old app's own save, so the server keeps treating the offer as an old-app offer (price pinned, ADR 023)
    if (decision === "upload") await call("saveOffer", { body: q.body }); // old-app-replay
  } catch (e) {
    if (e instanceof ApiFailure && e.status === 409) return { status: "kept", message: e.message };
    return failed(e);
  }
  await removeQueuedSave(q.id).catch(() => undefined);
  return { status: "done" };
}

/** a queued named draft of the old app → POST /api/drafts with the body as queued, as its own sweep did */
export async function uploadQueuedDraft(q: QueuedSave): Promise<UploadOutcome> {
  try {
    await call("saveLegacyDraft", { body: q.body }); // 201 created, or 200 = this very save landed before (clientSaveId)
  } catch (e) {
    if (e instanceof ApiFailure) return queuedDraftRefusal(e.status, e.code, e.message);
    return failed(e);
  }
  await removeQueuedSave(q.id).catch(() => undefined);
  if (localDocDone(q.offerKey, await queuedSaves())) await removeLocalDoc(q.offerKey!).catch(() => undefined);
  return { status: "done" };
}
