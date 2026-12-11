// The read operations of the accounting API (ADR 047), shared by both faces: the REST routes
// (routes.ts) and the MCP tools (mcp.ts). Plain inputs in, the answer's JSON out; a refusal is an
// AccountingError (errors.ts). `subject` collects the offer number / deal of the request for the
// read log. Nothing here writes.
import { Offer } from "../../platform/models.js";
import { OfferSend } from "../sends/index.js";
import { calculationOf } from "./calculation.js";
import { AccountingError } from "./errors.js";
import { financingOf } from "./financing.js";
import { finality, offerSummary, offerView } from "./offer-view.js";
import { handEdited, loadFacts, offerKind, pickVersion, signingFacts, statusOf, versionIds, type OfferFacts, type Version } from "./source.js";

export const OFFER_NUMBER = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const DEAL_ID = /^\d{1,12}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const VERSION_ID = /^(offer:[A-Za-z0-9._-]{1,64}|[A-Za-z0-9_-]{8,64})$/;
const LIST_LIMIT = 50;

/** the offer number / deal a request is about (read log) */
export interface Subject { offerNumber?: string; dealId?: string }
export interface ListInput { deal_id?: string; customer?: string; from?: string; to?: string }
export interface OfferInput { offerNumber: string; versionId?: string; requireFinal?: boolean }

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const berlinDay = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(d);

/** a valid offer number becomes the subject of the request; anything else is an invalid request */
export function useOfferNumber(offerNumber: string, subject: Subject) {
  if (!OFFER_NUMBER.test(offerNumber)) throw new AccountingError("invalid_request", "invalid offer number");
  subject.offerNumber = offerNumber;
}

/** the facts and the version of an offer number (not_found when the number is unknown) */
async function offerOf(input: OfferInput, subject: Subject): Promise<{ facts: OfferFacts; version: Version }> {
  useOfferNumber(input.offerNumber, subject);
  if (input.versionId && !VERSION_ID.test(input.versionId)) throw new AccountingError("invalid_request", "invalid version_id");
  const facts = await loadFacts(input.offerNumber);
  if (!facts) throw new AccountingError("not_found", `offer ${input.offerNumber} not found`);
  return { facts, version: pickVersion(facts, input.versionId || undefined) };
}

async function assertFinal(facts: OfferFacts, version: Version, view?: { final: boolean; final_reason: string }) {
  const v = view ?? (await finality(facts, version));
  if (!v.final) throw new AccountingError("not_final", `offer ${facts.offerNumber} is not final (${v.final_reason})`);
}

/** list_offers (deal_id) / search_offers (customer, optionally from/to) */
export async function listOffers(q: ListInput, subject: Subject) {
  let numbers: string[];
  let from: string | null = null, to: string | null = null;
  if (q.deal_id) {
    if (q.customer || q.from || q.to) throw new AccountingError("invalid_request", "use either deal_id or customer (with from/to)");
    if (!DEAL_ID.test(q.deal_id)) throw new AccountingError("invalid_request", "deal_id must be a Bitrix deal number");
    subject.dealId = q.deal_id;
    numbers = await numbersOfDeal(q.deal_id);
  } else if (q.customer) {
    if (q.customer.length < 2 || q.customer.length > 100) throw new AccountingError("invalid_request", "customer must have 2 to 100 characters");
    for (const [k, v] of [["from", q.from], ["to", q.to]] as const) if (v && (!DAY.test(v) || Number.isNaN(Date.parse(v)))) throw new AccountingError("invalid_request", `${k} must be YYYY-MM-DD`);
    from = q.from || null; to = q.to || null;
    if (from && to && from > to) throw new AccountingError("invalid_request", "from must not be after to");
    numbers = await numbersOfCustomer(q.customer);
  } else throw new AccountingError("invalid_request", "give deal_id, or customer (optionally with from and to)");

  const rows: any[] = [];
  for (const nr of numbers) {
    const facts = await loadFacts(nr);
    if (!facts) continue;
    if (from || to) {
      // the date an offer counts for: its first send to the customer, else its creation (Berlin day)
      const st = statusOf(facts);
      const ref = st.sentAt ?? st.createdAt;
      if (!ref) continue;
      const day = berlinDay(ref);
      if ((from && day < from) || (to && day > to)) continue;
    }
    let version: Version;
    try { version = pickVersion(facts); }
    catch (e) {
      if (e instanceof AccountingError && e.code === "pricing_not_stored") {
        rows.push({ version_id: null, offer_number: nr, status: statusOf(facts).status, totals: null, amounts_null_reason: { reason: "pricing_not_stored" } });
        continue;
      }
      throw e;
    }
    rows.push({ ...(await offerSummary(facts, version)), version_ids: versionIds(facts) });
  }
  const when = (r: any) => Date.parse(r.dates?.sent_at ?? r.dates?.created_at ?? "") || 0;
  rows.sort((a, b) => when(b) - when(a));
  return { offers: rows, count: rows.length, limit: LIST_LIMIT, truncated: numbers.length >= LIST_LIMIT };
}

/** get_offer */
export async function getOffer(input: OfferInput, subject: Subject) {
  const { facts, version } = await offerOf(input, subject);
  const view = await offerView(facts, version);
  subject.offerNumber = facts.offerNumber; subject.dealId = view.deal_id ?? "";
  if (input.requireFinal) await assertFinal(facts, version, view);
  return view;
}

/** get_calculation */
export async function getCalculation(input: OfferInput, subject: Subject) {
  const { facts, version } = await offerOf(input, subject);
  if (offerKind(version.offerType).kind !== "bu-like") throw new AccountingError("unsupported_offer_type", `no calculation for offer type "${version.offerType}"`);
  if (input.requireFinal) await assertFinal(facts, version);
  return {
    offer_number: facts.offerNumber, version_id: version.versionId, source: version.source, offer_type: version.offerType.toLowerCase(),
    ...calculationOf(version.pricing, version.payload),
    notes: handEdited(facts) ? ["the offer went out as a hand-edited document: the printed amounts may differ from this calculation"] : [],
  };
}

/** get_financing; `kkThreshold` is today's KK_PAYMENT_THRESHOLD (euros), used only where no signature tells the term */
export async function getFinancing(input: OfferInput, subject: Subject, kkThreshold: () => number) {
  const { facts, version } = await offerOf(input, subject);
  if (offerKind(version.offerType).kind !== "bu-like") throw new AccountingError("unsupported_offer_type", `no financing data for offer type "${version.offerType}"`);
  if (input.requireFinal) await assertFinal(facts, version);
  const head = { offer_number: facts.offerNumber, version_id: version.versionId, source: version.source, offer_type: version.offerType.toLowerCase() };
  if (handEdited(facts)) return { ...head, financing: null, financing_null_reason: { reason: "hand_edited_document" } };
  return { ...head, ...financingOf({ pricing: version.pricing, payload: version.payload, signing: signingFacts(facts), kkThreshold: Number(kkThreshold()) || 0 }) };
}

/** offer numbers of a deal: its send records and the offers stored for it (deal number as text or number) */
async function numbersOfDeal(dealId: string): Promise<string[]> {
  const vals = [dealId, Number(dealId)];
  const [fromSends, fromOffers] = await Promise.all([
    OfferSend.distinct("offerNumber", { dealId }),
    Offer.distinct("offerNumber", { $or: [{ "payload.auftragId": { $in: vals } }, { "payload.postal.auftragId": { $in: vals } }, { "payload.bitrixDealId": { $in: vals } }] }),
  ]);
  return [...new Set([...fromSends, ...fromOffers].map((n) => String(n ?? "").trim()).filter(Boolean))].slice(0, LIST_LIMIT);
}

/** offer numbers whose customer (first/last name, company) contains the text, case-insensitive */
async function numbersOfCustomer(text: string): Promise<string[]> {
  const re = new RegExp(esc(text), "i");
  const fields = ["firstName", "lastName", "company", "partnerFirstName", "partnerLastName"];
  const or = (prefix: string) => fields.map((f) => ({ [`${prefix}.${f}`]: re }));
  const [fromSends, fromOffers] = await Promise.all([
    OfferSend.distinct("offerNumber", { status: "done", $or: or("payload.Kundendaten") }),
    Offer.distinct("offerNumber", { $or: [...or("payload.Kundendaten"), { "customer.lastName": re }, { "customer.firstName": re }] }),
  ]);
  return [...new Set([...fromSends, ...fromOffers].map((n) => String(n ?? "").trim()).filter(Boolean))].slice(0, LIST_LIMIT);
}
