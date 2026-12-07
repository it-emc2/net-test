// Hauptmenü rules, as today's UI (script.js, ux.js P7-1, quickwins C5, deal-draft.js U-016).
//  „Öffnen“ field (P7-1): digits (1–12) = deal number · ANG + digits = offer number · else text search.
//  Today's appointments (C5): planning.futurePlanned of today (plannedDate = local yyyy-mm-dd), else
//    planning.days of today; sorted by start minute (none = last, stable); cancelled = shown, not openable.
//  Time: "HH:MM · N Min" (start wraps at 24 h), only start, only duration, or "Dauer offen".
//  Device list (U-016): pending (dirty/conflict) first, then up to 3 transferred, at most 8;
//    state: conflict "⚠ an anderer Stelle geändert", dirty "● wartet auf Internet", else "✓ übertragen".
import { DEAL_NUMBER_RE, SaveLegacyDraftRequestSchema, TEMP_DRAFT_KEY_RE } from "@oc/api-contract";

export type OpenKind = "deal" | "offer" | "text" | "";
export function classifyOpen(raw: string): { kind: OpenKind; value: string } {
  const v = raw.trim();
  if (!v) return { kind: "", value: "" };
  if (DEAL_NUMBER_RE.test(v)) return { kind: "deal", value: v };
  if (/^ANG[-\s]?\d+/i.test(v)) return { kind: "offer", value: v.toUpperCase() };
  return { kind: "text", value: v };
}

/** an offer number in an address (`?offer=`): ANG + digits/dashes, e.g. ANG2026-1125-101530 */
export const OFFER_NUMBER_IN_LINK = /^ANG-?\d[\d-]{0,40}$/i;

const STEP_IN_LINK = /^[A-Za-z0-9_-]{1,40}$/;

/**
 * What the Hauptmenü's address asks to open: `?offer=<ANG number>` (U-074 from „Versionen“; U-075 the
 * Bitrix offer link, sent here by the server) or `?deal=<deal number>[&step=<step>]` (U-075 the deal
 * link). It survives the app's login, which shows in place of the page and keeps the address. Anything
 * malformed is ignored: a value only ever becomes an API parameter or a path INSIDE this app — never
 * an address of its own (no redirect to a foreign target).
 */
export type StartTarget = { kind: "offer"; number: string } | { kind: "deal"; id: string; step: string };
export function startTarget(search: string): StartTarget | null {
  const p = new URLSearchParams(search);
  const offer = (p.get("offer") ?? "").trim();
  if (offer) return OFFER_NUMBER_IN_LINK.test(offer) ? { kind: "offer", number: offer.toUpperCase() } : null;
  const deal = (p.get("deal") ?? "").trim();
  if (deal && DEAL_NUMBER_RE.test(deal)) {
    const step = (p.get("step") ?? "").trim();
    return { kind: "deal", id: deal, step: STEP_IN_LINK.test(step) ? step : "" };
  }
  return null;
}

export interface Appointment {
  id?: string; name?: string; address?: string; phone?: string; email?: string; importDealId?: string | number;
  manualStartMinutes?: number; duration?: number; cancelled?: unknown; locked?: boolean; hinweise?: string;
  plannedDate?: string; taetigkeitenBadge?: string;
}
type Planning = { futurePlanned?: Appointment[]; days?: { date?: string; customers?: Appointment[] }[] } | null | undefined;

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function todaysAppointments(planning: Planning, now = new Date()): Appointment[] {
  const key = localDay(now);
  const fromFuture = (planning?.futurePlanned ?? []).filter((c) => c?.plannedDate === key);
  const list = fromFuture.length ? fromFuture : (planning?.days ?? []).find((d) => d?.date && localDay(new Date(d.date)) === key)?.customers ?? [];
  const start = (a: Appointment) => (Number.isFinite(Number(a.manualStartMinutes)) && a.manualStartMinutes != null ? Number(a.manualStartMinutes) : Infinity);
  return list.map((a, i) => ({ ...a, id: String(a.id ?? `${key}-${i}`) })).sort((a, b) => (start(a) === start(b) ? 0 : start(a) < start(b) ? -1 : 1));
}

export const isCancelled = (a: Appointment) => a.cancelled === true || a.cancelled === "true" || a.cancelled === 1 || a.cancelled === "1";
const clock = (m: number) => { const w = ((Math.round(m) % 1440) + 1440) % 1440; return `${String(Math.floor(w / 60)).padStart(2, "0")}:${String(w % 60).padStart(2, "0")}`; };
export function timeLabel(a: Appointment): string {
  const s = a.manualStartMinutes != null && Number(a.manualStartMinutes) >= 0 && Number.isFinite(Number(a.manualStartMinutes)) ? clock(Number(a.manualStartMinutes)) : null;
  const d = Number(a.duration) > 0 ? `${Number(a.duration)} Min` : null;
  return s && d ? `${s} · ${d}` : s ?? d ?? "Dauer offen";
}

/** a record of IndexedDB "oc-local"/drafts as add-on local-store.js + deal-draft.js write it */
export interface DeviceDraft {
  key: string; offerType?: string; title?: string; localAt?: number; dirty?: boolean; conflict?: boolean;
  payload?: Record<string, unknown>;
  /** the server revision this state was built on; null = unknown */
  baseRevision?: number | null;
  syncedRevision?: number | null; syncedAt?: number | null;
  /** the temporary key this deal draft was started under, while the server has not joined them */
  adoptFrom?: string;
  /** fingerprint of the state last sent (see `sentMark`) */
  sentMark?: string;
  step?: string;
}
export function shownDrafts(all: DeviceDraft[]): DeviceDraft[] {
  const pending = all.filter((r) => r.dirty || r.conflict);
  return pending.concat(all.filter((r) => !r.dirty && !r.conflict).slice(0, 3)).slice(0, 8);
}
export const draftState = (r: DeviceDraft) => (r.conflict ? "⚠ an anderer Stelle geändert" : r.dirty ? "● wartet auf Internet" : "✓ übertragen");
export const isTempKey = (k: string) => TEMP_DRAFT_KEY_RE.test(k);

// ---------- device work that is not on the server yet (legacy retirement A1-04, F-14…F-17) ----------
// Four stores of today's UI can hold it (same origin). What counts as unsent, and what an upload does:
//  oc-local drafts       dirty or conflict → unsent. Upload = save into the deal draft (PUT
//                        /api/deals/:key/draft) on the revision it was built on, exactly as the add-on's
//                        own sync (deal-draft.js pushOne). Base unknown (null, or still `adoptFrom` a
//                        temporary key): no server draft → 0; a server draft that is our own last sent
//                        state (`sentMark`) → its revision; any other server draft → newer, kept.
//                        A record already in conflict is never uploaded. A 409 of the server → kept.
//                        Revision numbers are unique per deal, so a base of another variant is refused
//                        by the server too (never overwrites the wrong variant).
//  nt-offline-save-queue every record is unsent. kind "offer" (POST /api/offers, its own endpoint in
//                        v2): no stored offer → upload; stored offer with the same content → already
//                        there; stored offer changed after the device saved → newer, kept; else upload.
//                        kind "draft" (the old app's named drafts, POST /api/drafts): replayed as the
//                        old sweep sent it, nothing more. The server decides, atomically: it never
//                        updates a draft by POST (one per name + type, so nothing is overwritten); the
//                        same clientSaveId again → 200 = already there (no duplicate); another draft of
//                        that name → 409 → kept (the old sweep renamed it "<name>-offline-…"; here it
//                        stays on the device). A pre-check could not tell "ours" from "another" (the
//                        read routes do not show clientSaveId), so there is none. Any other kind, or a
//                        record without name/type/payload/clientSaveId: counted only.
//  nt-local-docs         the readable copy of a queued named draft (key = the record's offerKey): goes
//                        with the upload, once no queued record of that key is left. A copy without
//                        any queued record: counted only.
//  nt-session-recovery   snapshots with no "sent" marker: counted only, not "unsent".
// The device copy is deleted only after the server confirmed the save.

/** fingerprint of a sent state — the same function as deal-draft.js `mark` */
export function sentMark(json: string): string {
  let x = 5381;
  for (let i = 0; i < json.length; i++) x = ((x << 5) + x + json.charCodeAt(i)) | 0;
  return `${json.length}:${x}`;
}

export const isUnsentDraft = (r: DeviceDraft) => !!(r.dirty || r.conflict);

/** the revision to save on when it is known from the device alone; null = ask the server first */
export const knownBase = (r: DeviceDraft): number | null =>
  !r.adoptFrom && typeof r.baseRevision === "number" && r.baseRevision >= 0 ? r.baseRevision : null;

/** base unknown: decide with the server draft (null = there is none) */
export function baseFromServer(r: DeviceDraft, server: { revision: number; payload: unknown } | null): number | "newer" {
  if (!server) return 0;
  if (r.sentMark && sentMark(JSON.stringify(server.payload)) === r.sentMark) return server.revision; // our own save whose answer was lost
  return "newer";
}

/** a save the old production UI queued offline (OfflineSaveQueue.js `trySaveOrQueue`) */
export interface QueuedSave {
  id: string;
  kind?: "draft" | "offer" | "log" | string;
  /** offer: the offer number; draft: "draft:<type>:<name>" */
  offerKey?: string;
  url?: string;
  /** replayed as it is; other kinds carry other fields (e.g. a log event) */
  body?: { offerNumber?: string; offerType?: string; name?: string; payload?: Record<string, unknown>; pricing?: unknown; savedAt?: string; clientSaveId?: string; [field: string]: unknown };
  createdAt?: string;
  failures?: number;
  stuck?: boolean;
}
/** the old app's readable copy of a queued named draft (LocalDocsStore.js `save`) */
export interface LocalDoc { key: string; kind?: string; offerType?: string; name?: string; payload?: unknown; savedAt?: string }
/** a form snapshot of the old app (session-recovery.js `currentSnapshot`); `key` = "current" | "h:<offer>" */
export interface SessionSnapshot { key: string; payload?: Record<string, unknown>; offerType?: string; step?: string; savedAt?: string }

export const isUploadableQueued = (q: QueuedSave) => q.kind === "offer" && q.url === "/api/offers" && !!q.body?.offerNumber && !!q.body.payload;
/** a named draft the old app queued (DraftsManager.js `saveDraftWithName`) that can be replayed as it is */
export const isUploadableQueuedDraft = (q: QueuedSave) => q.kind === "draft" && q.url === "/api/drafts" && SaveLegacyDraftRequestSchema.safeParse(q.body).success;

/** same content, whatever the key order */
export function sameContent(a: unknown, b: unknown): boolean {
  const norm = (v: unknown): unknown => Array.isArray(v) ? v.map(norm)
    : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm((v as Record<string, unknown>)[k])])) : v;
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}

/** a queued offer against the stored one (null = none stored) */
export function queuedOfferDecision(q: QueuedSave, stored: { payload?: unknown; updatedAt?: unknown } | null): "upload" | "already" | "newer" {
  if (!stored) return "upload";
  if (sameContent(stored.payload, q.body?.payload)) return "already";
  const server = Date.parse(String(stored.updatedAt ?? "")), device = Date.parse(String(q.createdAt ?? ""));
  if (!Number.isFinite(device) || !Number.isFinite(server) || server > device) return "newer"; // unknown order: never overwrite
  return "upload";
}

/** what an upload did */
export type UploadOutcome = { status: "done" } | { status: "kept"; message: string } | { status: "failed"; message: string };
export const NEWER_ON_SERVER = "Auf dem Server liegt ein neuerer Stand. Ihr Stand bleibt auf diesem Gerät. Bitte im Büro melden.";
export const NAME_TAKEN = "Auf dem Server liegt schon ein anderer Entwurf mit diesem Namen. Der Stand bleibt auf diesem Gerät. Bitte im Büro melden.";

/** a queued named draft: the server's refusal → what happens to the device copy (an answer 2xx = done) */
export function queuedDraftRefusal(status: number, code: string, message: string): UploadOutcome {
  if (status === 409) return { status: "kept", message: code === "DUPLICATE" ? NAME_TAKEN : message };
  return { status: "failed", message };
}

/** the readable copy goes only when no queued record of its key is left (the same name saved twice offline) */
export const localDocDone = (key: string | undefined, left: QueuedSave[]) => !!key && !left.some((r) => r.offerKey === key);

/** the line after „Alle hochladen“ */
export function uploadSummary(outcomes: UploadOutcome[]): string {
  const n = (s: UploadOutcome["status"]) => outcomes.filter((o) => o.status === s).length;
  const parts = [`${n("done")} von ${outcomes.length} übertragen`];
  if (n("kept")) parts.push(`${n("kept")} bleiben auf dem Gerät (auf dem Server liegt schon ein anderer Stand – bitte im Büro melden)`);
  if (n("failed")) parts.push(`${n("failed")} fehlgeschlagen – bitte erneut versuchen`);
  return parts.join(" · ") + ".";
}

/** counts of what is still only on this device; `nothingUnsent` is the office's per-tablet check */
export function deviceSummary(drafts: DeviceDraft[], queue: QueuedSave[], docs: LocalDoc[], snapshots: SessionSnapshot[]) {
  const unsentDrafts = drafts.filter(isUnsentDraft).length;
  const queuedOffers = queue.filter(isUploadableQueued).length;
  const queuedDrafts = queue.filter(isUploadableQueuedDraft).length;
  const queuedOther = queue.length - queuedOffers - queuedDrafts;
  /** copies with no queued record (a queued one is shown or counted already) */
  const orphanDocs = docs.filter((d) => !queue.some((q) => q.offerKey === d.key)).length;
  return {
    unsentDrafts, queuedOffers, queuedDrafts, queuedOther, orphanDocs, snapshots: snapshots.length,
    nothingUnsent: unsentDrafts + queue.length + docs.length === 0,
  };
}
