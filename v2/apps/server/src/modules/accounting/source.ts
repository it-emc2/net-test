// Where an offer's numbers come from (ADR 047). Read-only: nothing here writes.
//   1. the newest completed send record (`offer_sends`, status "done") of the number that holds
//      the frozen `payload` AND `pricing` → version_id = its sendId, source "send_record"
//   2. otherwise the stored offer (`offers`) with its stored `pricing` → version_id
//      "offer:<number>", source "stored_offer" (offers of the old app, on-site hand-overs whose
//      price the server froze into the stored offer, offers never sent)
// Nothing is ever priced again: no pricing engine is called by this module.
import { Offer, SigningRequest } from "../../platform/models.js";
import { OfferSend, wasSentBeforeRecords } from "../sends/index.js";
import { AccountingError } from "./errors.js";

const str = (v: unknown) => String(v ?? "").trim();
const at = (d: unknown): Date | null => (d ? new Date(d as string) : null);
const STORED_PREFIX = "offer:";

export type BuLikeType = "bu" | "bwt" | "hl" | "bl";
/** the offer types this API can give exact amounts for; everything else is refused */
export function offerKind(type: string): { kind: "bu-like"; type: BuLikeType } | { kind: "ah" } | { kind: "unsupported" } {
  const t = type.toLowerCase().replace(/-alt$/, "");
  if (t === "bu" || t === "bwt" || t === "hl" || t === "bl") return { kind: "bu-like", type: t };
  if (t === "ah") return { kind: "ah" };
  return { kind: "unsupported" };
}

export interface OfferFacts {
  offerNumber: string;
  /** all send records of the number, newest first (payload/pricing included) */
  sends: any[];
  stored: any | null;
  /** signing requests of the number (status, completion, the offer document's chosen term only) */
  signings: any[];
  sentBeforeRecords: boolean;
}

export async function loadFacts(offerNumber: string): Promise<OfferFacts | null> {
  const [sends, stored, signings] = await Promise.all([
    OfferSend.find({ offerNumber }, { result: 0, bitrixCall: 0, recipient: 0 }).sort({ startedAt: -1 }).limit(100).lean(),
    Offer.findOne({ offerNumber }, { hassmannQuickAdd: 0 }).lean(),
    SigningRequest.find({ offerNumber }, {
      token: 1, status: 1, completedAt: 1, createdAt: 1, "documents.key": 1, "documents.status": 1, "documents.signedAt": 1, "documents.extraFields.paymentTermIdx": 1,
    }).lean(),
  ]);
  if (!sends.length && !stored && !signings.length) return null;
  const sentBeforeRecords = sends.some((s: any) => s.status === "done" && s.channel !== "bitrix") ? false : await wasSentBeforeRecords(offerNumber);
  return { offerNumber, sends, stored, signings, sentBeforeRecords };
}

/** a send record that can be a version: done, with the frozen price (the payload may be omitted
 *  when it was too large to store — the price alone still gives the BU-like amounts) */
const isVersion = (s: any) => s.status === "done" && !!s.pricing && typeof s.pricing === "object";

export interface Version {
  versionId: string;
  source: "send_record" | "stored_offer";
  send: any | null;
  payload: any;
  pricing: any;
  offerType: string;
}

/** the version ids of a number, newest first (send records, then the stored offer) */
export function versionIds(f: OfferFacts): string[] {
  const ids = f.sends.filter(isVersion).map((s) => String(s.sendId));
  if (f.stored?.pricing && typeof f.stored.pricing === "object") ids.push(STORED_PREFIX + f.offerNumber);
  return ids;
}

/** The version the numbers are read from: `versionId` when given, else the newest one. */
export function pickVersion(f: OfferFacts, versionId?: string): Version {
  const typeOf = (send: any, payload: any) => str(send?.offerType) || str(payload?.activeOffer) || str(f.stored?.offerType) || "bu";
  if (versionId && !versionId.startsWith(STORED_PREFIX)) {
    const s = f.sends.find((x) => x.sendId === versionId && isVersion(x));
    if (!s) throw new AccountingError("not_found", `version ${versionId} not found for offer ${f.offerNumber}`);
    return { versionId: s.sendId, source: "send_record", send: s, payload: s.payload, pricing: s.pricing, offerType: typeOf(s, s.payload) };
  }
  if (!versionId) {
    const s = f.sends.find(isVersion);
    if (s) return { versionId: s.sendId, source: "send_record", send: s, payload: s.payload, pricing: s.pricing, offerType: typeOf(s, s.payload) };
  }
  if (versionId && versionId !== STORED_PREFIX + f.offerNumber) throw new AccountingError("not_found", `version ${versionId} not found for offer ${f.offerNumber}`);
  if (!f.stored) {
    // only send records without a frozen price (e.g. a signing record of the old app) — never priced here
    throw new AccountingError("pricing_not_stored", `offer ${f.offerNumber} has no stored price (no send record with pricing, no stored offer)`);
  }
  const type = typeOf(null, f.stored.payload);
  // AH stores no price in `pricing` (its amounts come from the payload, ah.ts); every other type needs it
  if (offerKind(type).kind !== "ah" && !(f.stored.pricing && typeof f.stored.pricing === "object" && Object.keys(f.stored.pricing).length)) {
    throw new AccountingError("pricing_not_stored", `offer ${f.offerNumber} is stored without its price; this API does not compute one`);
  }
  return { versionId: STORED_PREFIX + f.offerNumber, source: "stored_offer", send: null, payload: f.stored.payload ?? null, pricing: f.stored.pricing ?? {}, offerType: type };
}

/** the deal number: the send records first, then the deal numbers the payload carries */
export function dealIdOf(f: OfferFacts, v: Version): string {
  const fromSends = str(v.send?.dealId) || str(f.sends.find((s) => str(s.dealId))?.dealId);
  const p = v.payload ?? f.stored?.payload ?? {};
  return fromSends || str(p.auftragId) || str(p.postal?.auftragId) || str(p.bitrixDealId) || str(p.Kundendaten?.dealId) || "";
}

export interface Status { status: "draft" | "sent" | "signed"; createdAt: Date | null; sentAt: Date | null; signedAt: Date | null; sentByOldApp: boolean }

/**
 * signed: a send record of the number carries `signedAt` (online signing completed or on-site
 * signature), or a signing request of the number is completed (also the old app's);
 * sent: a completed send that reached the customer (not „Nur in Bitrix ablegen“) or the old app's logs;
 * draft: otherwise.
 */
export function statusOf(f: OfferFacts): Status {
  const signedDates = [
    ...f.sends.map((s) => at(s.signedAt)),
    ...f.signings.filter((r) => r.status === "completed").map((r) => at(r.completedAt ?? r.updatedAt)),
  ].filter((d): d is Date => !!d).sort((a, b) => +a - +b);
  const reached = f.sends.filter((s) => s.status === "done" && s.channel !== "bitrix").map((s) => at(s.finishedAt ?? s.startedAt)).filter((d): d is Date => !!d).sort((a, b) => +a - +b);
  const created = [at(f.stored?.createdAt), ...f.sends.map((s) => at(s.startedAt))].filter((d): d is Date => !!d).sort((a, b) => +a - +b);
  const signedAt = signedDates[0] ?? null;
  const sentAt = reached[0] ?? null;
  const status = signedAt ? "signed" : sentAt || f.sentBeforeRecords ? "sent" : "draft";
  return { status, createdAt: created[0] ?? null, sentAt, signedAt, sentByOldApp: !sentAt && f.sentBeforeRecords };
}

/** the offer went out with a hand-edited DOCX: its printed amounts may differ from the stored price */
export const handEdited = (f: OfferFacts) => f.sends.some((s) => str(s.identity?.handEdited));

/** the payment term chosen in the online signature of the offer document („angebot“) */
export function signingFacts(f: OfferFacts) {
  const signedOffers = f.signings.flatMap((r) => (r.documents ?? []).filter((d: any) => d.key === "angebot" && d.status === "signed"));
  const given = signedOffers.map((d: any) => d.extraFields?.paymentTermIdx).filter((x: unknown) => x !== undefined && x !== null && x !== "");
  const idx = [...new Set(given.map((x: unknown) => Number(x)))];
  return {
    angebotSignedOnline: signedOffers.length > 0,
    termIdx: idx.length === 1 && Number.isInteger(idx[0]) && idx[0]! >= 0 ? idx[0]! : null,
    // two signatures with different terms, or one with and one without a term
    conflicting: idx.length > 1 || (idx.length === 1 && given.length < signedOffers.length),
  };
}

/** the files a caller may download: signed documents of any send of the number, the offer PDF of the chosen version */
export function documentsOf(f: OfferFacts, v: Version) {
  const out: { role: string; filename: string; fileId: string; sha256: string; size: number }[] = [];
  for (const s of f.sends) for (const file of (s.files ?? []) as any[]) if (file.role === "signed") out.push(file);
  if (v.send) for (const file of (v.send.files ?? []) as any[]) if (file.role === "offer") out.push(file);
  const seen = new Set<string>();
  return out.filter((x) => (seen.has(x.fileId) ? false : (seen.add(x.fileId), true)));
}

/** a file of a send record of this number (the download route checks the number owns the file) */
export function fileOfNumber(f: OfferFacts, fileId: string) {
  for (const s of f.sends) for (const file of (s.files ?? []) as any[]) if (file.fileId === fileId && (file.role === "signed" || file.role === "offer")) return file;
  return null;
}
