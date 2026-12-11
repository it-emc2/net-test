// Assembles the answers of the accounting API from the facts of an offer number (source.ts) and
// the pure mappings (positions.ts, ah.ts, calculation.ts, financing.ts).
import { OfferSend, ahZoneReadingOf } from "../sends/index.js";
import { SigningRequest } from "../../platform/models.js";
import { ahOffer } from "./ah.js";
import type { NullReason } from "./cents.js";
import { AccountingError } from "./errors.js";
import { lineageOf, type Lineage } from "./lineage.js";
import { buLikeTotals, detailLines, printedPositions, type Position, type Totals } from "./positions.js";
import { dealIdOf, documentsOf, handEdited, offerKind, statusOf, type OfferFacts, type Status, type Version } from "./source.js";

export const BASE = "/api/accounting/v1";
const iso = (d: Date | null) => (d ? d.toISOString() : null);
const offerDate = (payload: any) => {
  const d = String(payload?.Kundendaten?.date ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null;
};

const AH_REASONS: Record<string, string> = {
  not_verifiable: "Alltagshilfe amounts are recomputed from the frozen offer and given only when they equal the total a send record stored at send time",
  no_amount_printed: "the offer has no priced service: the document prints no amount",
  payload_not_stored: "the send record does not hold the offer (too large to store)",
};

export interface Amounts { amountPeriod: "once" | "month"; totals: Totals | null; positions: Position[] | null; nullReason: NullReason | null }

/** The printed amounts of a version; throws unsupported_offer_type for a type that cannot be exact. */
export async function amountsOf(f: OfferFacts, v: Version): Promise<Amounts> {
  const k = offerKind(v.offerType);
  if (k.kind === "unsupported") throw new AccountingError("unsupported_offer_type", `offer type "${v.offerType}" is not supported by this API (amounts cannot be given exactly)`);
  if (handEdited(f)) {
    return { amountPeriod: k.kind === "ah" ? "month" : "once", totals: null, positions: null, nullReason: { reason: "hand_edited_document", detail: "the offer went out as a hand-edited document; its printed amounts may differ from the stored price" } };
  }
  if (k.kind === "ah") {
    const reading = v.send ? (v.send.ahZoneReading === "screen" ? "screen" : "document") : await ahZoneReadingOf(f.offerNumber);
    const total = typeof v.send?.total === "number" ? v.send.total : null;
    const r = ahOffer(v.payload, reading, total);
    return {
      amountPeriod: "month", totals: r.totals, positions: r.positions,
      nullReason: r.reason ? { reason: r.reason, detail: AH_REASONS[r.reason] ?? "" } : null,
    };
  }
  const totals = buLikeTotals(v.pricing);
  if (!totals) return { amountPeriod: "once", totals: null, positions: null, nullReason: { reason: "not_stored", detail: "the stored price lacks net, VAT or total" } };
  return { amountPeriod: "once", totals, positions: [...printedPositions(v.pricing, v.payload), ...detailLines(v.pricing)], nullReason: null };
}

/** final = signed in the app and no newer version of the same variant signed after it */
async function finalOf(st: Status, lin: Lineage): Promise<{ final: boolean; reason: string }> {
  if (st.status !== "signed") return { final: false, reason: "not_signed_in_app" };
  if (lin.newer.length) {
    const newerSigned = (await OfferSend.exists({ offerNumber: { $in: lin.newer }, signedAt: { $ne: null } })) ||
      (await SigningRequest.exists({ offerNumber: { $in: lin.newer }, status: "completed" }));
    if (newerSigned) return { final: false, reason: "newer_version_signed" };
  }
  return { final: true, reason: "signed_in_app" };
}

/** status, deal, lineage and finality of a number (no amounts) */
export async function finality(f: OfferFacts, v: Version) {
  const st = statusOf(f);
  const dealId = dealIdOf(f, v);
  const lin = await lineageOf(f.offerNumber, dealId, variantOf(f, v));
  const fin = await finalOf(st, lin);
  return { st, dealId, lin, final: fin.final, final_reason: fin.reason };
}
const variantOf = (f: OfferFacts, v: Version) => String(v.send?.variantId || f.sends.find((s) => s.variantId)?.variantId || "");

const fileUrl = (offerNumber: string, fileId: string) => `${BASE}/offers/${encodeURIComponent(offerNumber)}/files/${encodeURIComponent(fileId)}`;

export async function offerView(f: OfferFacts, v: Version) {
  const amounts = await amountsOf(f, v);
  const { st, dealId, lin, ...fin } = await finality(f, v);
  const notes = [...lin.notes];
  if (st.sentByOldApp) notes.push("sent by the old app: the send date is not recorded here");
  if (st.status === "sent") notes.push("a signature on paper is not recorded in the app");
  return {
    offer_number: f.offerNumber,
    deal_id: dealId || null,
    version_id: v.versionId,
    source: v.source,
    offer_type: v.offerType.toLowerCase(),
    variant: lin.variantId ? { id: lin.variantId, name: lin.variantName } : null,
    status: st.status,
    final: fin.final,
    final_reason: fin.final_reason,
    dates: { offer_date: offerDate(v.payload), created_at: iso(st.createdAt), sent_at: iso(st.sentAt), signed_at: iso(st.signedAt) },
    replaces: lin.replaces,
    replaced_by: lin.replacedBy,
    documents: documentsOf(f, v).map((d) => ({ role: d.role, filename: d.filename, sha256: d.sha256, size: d.size, url: fileUrl(f.offerNumber, d.fileId) })),
    amount_period: amounts.amountPeriod,
    totals: amounts.totals,
    positions: amounts.positions,
    ...(amounts.nullReason ? { amounts_null_reason: amounts.nullReason } : {}),
    notes,
  };
}

/** one row of list_offers / search_offers (no positions) */
export async function offerSummary(f: OfferFacts, v: Version) {
  let amounts: Amounts | null = null, unsupported = false;
  try { amounts = await amountsOf(f, v); } catch (e) { if (e instanceof AccountingError && e.code === "unsupported_offer_type") unsupported = true; else throw e; }
  const { st, dealId, lin, ...fin } = await finality(f, v);
  return {
    version_id: v.versionId,
    offer_number: f.offerNumber,
    deal_id: dealId || null,
    variant: lin.variantId ? { id: lin.variantId, name: lin.variantName } : null,
    offer_type: v.offerType.toLowerCase(),
    source: v.source,
    status: st.status,
    final: fin.final,
    final_reason: fin.final_reason,
    dates: { offer_date: offerDate(v.payload), created_at: iso(st.createdAt), sent_at: iso(st.sentAt), signed_at: iso(st.signedAt) },
    amount_period: amounts?.amountPeriod ?? null,
    totals: amounts?.totals ?? null,
    ...(unsupported ? { amounts_null_reason: { reason: "unsupported_offer_type" } } : amounts?.nullReason ? { amounts_null_reason: amounts.nullReason } : {}),
  };
}
