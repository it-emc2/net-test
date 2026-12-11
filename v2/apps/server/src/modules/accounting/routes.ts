// Accounting API v1 (ADR 047, docs/rewrite/ACCOUNTING-API.md) — read-only, for the accounting
// agent. All routes GET, outside the session gate (`public`), behind their own key guard.
//   GET /api/accounting/v1/offers?deal_id=…                         list_offers
//   GET /api/accounting/v1/offers?customer=…[&from=…&to=…]          search_offers
//   GET /api/accounting/v1/offers/:offerNumber                      get_offer
//   GET /api/accounting/v1/offers/:offerNumber/calculation          get_calculation
//   GET /api/accounting/v1/offers/:offerNumber/financing            get_financing
//   GET /api/accounting/v1/offers/:offerNumber/files/:fileId        a stored PDF (signed / as sent)
// The only write is the read log (read-log.ts).
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { Offer } from "../../platform/models.js";
import { OfferSend, readSendFile } from "../sends/index.js";
import { calculationOf } from "./calculation.js";
import { AccountingError, ERROR_STATUS, type AccountingErrorCode } from "./errors.js";
import { financingOf } from "./financing.js";
import { accountingKeyCheck } from "./guard.js";
import { BASE, finality, offerSummary, offerView } from "./offer-view.js";
import { logRead } from "./read-log.js";
import { fileOfNumber, handEdited, loadFacts, offerKind, pickVersion, signingFacts, statusOf, versionIds, type OfferFacts, type Version } from "./source.js";

export interface AccountingDeps {
  /** ACCOUNTING_API_KEY; unset → every route answers 503 not_configured */
  apiKey: string | undefined;
  /** today's KK_PAYMENT_THRESHOLD (euros) — used only when the payment term cannot be read from a signature */
  kkPaymentThreshold: () => number;
}

const OFFER_NUMBER = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const DEAL_ID = /^\d{1,12}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const VERSION_ID = /^(offer:[A-Za-z0-9._-]{1,64}|[A-Za-z0-9_-]{8,64})$/;
const KEY_NAME = "ACCOUNTING_API_KEY";
const LIST_LIMIT = 50;

// result code + subject of a request, for the read log
const CODE = Symbol("accountingCode");
const SUBJECT = new WeakMap<FastifyRequest, { offerNumber?: string; dealId?: string }>();

const fail = (reply: FastifyReply, code: AccountingErrorCode, message: string) => {
  (reply as any)[CODE] = code;
  return reply.status(ERROR_STATUS[code]).send({ error: { code, message } });
};

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const berlinDay = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(d);

/** only the parameters a route knows; anything else is an invalid request */
function query(req: FastifyRequest, allowed: string[]): Record<string, string> {
  const q = (req.query ?? {}) as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(q)) {
    if (!allowed.includes(k)) throw new AccountingError("invalid_request", `unknown parameter "${k}"`);
    if (typeof v !== "string") throw new AccountingError("invalid_request", `parameter "${k}" must be given once`);
    out[k] = v.trim();
  }
  return out;
}

function flag(v: string | undefined, name: string): boolean {
  if (v === undefined || v === "" || v === "0" || v === "false") return false;
  if (v === "1" || v === "true") return true;
  throw new AccountingError("invalid_request", `${name} must be 1 or 0`);
}

/** the facts and the version of `:offerNumber` (404 when the number is unknown) */
async function offerOf(req: FastifyRequest): Promise<{ facts: OfferFacts; version: Version; requireFinal: boolean }> {
  const { offerNumber } = req.params as { offerNumber: string };
  if (!OFFER_NUMBER.test(offerNumber)) throw new AccountingError("invalid_request", "invalid offer number");
  SUBJECT.set(req, { offerNumber });
  const q = query(req, ["version_id", "require_final"]);
  if (q.version_id && !VERSION_ID.test(q.version_id)) throw new AccountingError("invalid_request", "invalid version_id");
  const requireFinal = flag(q.require_final, "require_final");
  const facts = await loadFacts(offerNumber);
  if (!facts) throw new AccountingError("not_found", `offer ${offerNumber} not found`);
  const version = pickVersion(facts, q.version_id || undefined);
  return { facts, version, requireFinal };
}

async function assertFinal(facts: OfferFacts, version: Version, view?: { final: boolean; final_reason: string }) {
  const v = view ?? (await finality(facts, version));
  if (!v.final) throw new AccountingError("not_final", `offer ${facts.offerNumber} is not final (${v.final_reason})`);
}

/** run a handler; AccountingErrors become their answer, everything else goes to the app's 500 handler */
const handle = (fn: (req: FastifyRequest, reply: FastifyReply) => Promise<unknown>) => async (req: FastifyRequest, reply: FastifyReply) => {
  try { return await fn(req, reply); }
  catch (e) { if (e instanceof AccountingError) return fail(reply, e.code, e.message); throw e; }
};

export async function registerAccountingRoutes(app: FastifyInstance, d: AccountingDeps) {
  const check = accountingKeyCheck(d.apiKey);
  const R = {
    config: { public: true },
    onRequest: async (req: FastifyRequest, reply: FastifyReply) => {
      const refused = check(req);
      if (refused) return fail(reply, refused.code, refused.message);
    },
    onResponse: async (req: FastifyRequest, reply: FastifyReply) => {
      const s = SUBJECT.get(req) ?? {};
      const code = (reply as any)[CODE] as string | undefined;
      const accepted = code !== "access_denied" && code !== "not_configured";
      await logRead({
        who: accepted ? KEY_NAME : "", method: req.method, route: req.routeOptions.url ?? "", offerNumber: s.offerNumber ?? "", dealId: s.dealId ?? "",
        status: reply.statusCode, result: code ?? (reply.statusCode < 400 ? "ok" : String(reply.statusCode)),
      }, req.log);
    },
  };

  // ---- list_offers / search_offers ----
  app.get(`${BASE}/offers`, R, handle(async (req) => {
    const q = query(req, ["deal_id", "customer", "from", "to"]);
    let numbers: string[];
    let from: string | null = null, to: string | null = null;
    if (q.deal_id) {
      if (q.customer || q.from || q.to) throw new AccountingError("invalid_request", "use either deal_id or customer (with from/to)");
      if (!DEAL_ID.test(q.deal_id)) throw new AccountingError("invalid_request", "deal_id must be a Bitrix deal number");
      SUBJECT.set(req, { dealId: q.deal_id });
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
  }));

  // ---- get_offer ----
  app.get(`${BASE}/offers/:offerNumber`, R, handle(async (req) => {
    const { facts, version, requireFinal } = await offerOf(req);
    const view = await offerView(facts, version);
    SUBJECT.set(req, { offerNumber: facts.offerNumber, dealId: view.deal_id ?? "" });
    if (requireFinal) await assertFinal(facts, version, view);
    return view;
  }));

  // ---- get_calculation ----
  app.get(`${BASE}/offers/:offerNumber/calculation`, R, handle(async (req) => {
    const { facts, version, requireFinal } = await offerOf(req);
    if (offerKind(version.offerType).kind !== "bu-like") throw new AccountingError("unsupported_offer_type", `no calculation for offer type "${version.offerType}"`);
    if (requireFinal) await assertFinal(facts, version);
    return {
      offer_number: facts.offerNumber, version_id: version.versionId, source: version.source, offer_type: version.offerType.toLowerCase(),
      ...calculationOf(version.pricing, version.payload),
      notes: handEdited(facts) ? ["the offer went out as a hand-edited document: the printed amounts may differ from this calculation"] : [],
    };
  }));

  // ---- get_financing ----
  app.get(`${BASE}/offers/:offerNumber/financing`, R, handle(async (req) => {
    const { facts, version, requireFinal } = await offerOf(req);
    if (offerKind(version.offerType).kind !== "bu-like") throw new AccountingError("unsupported_offer_type", `no financing data for offer type "${version.offerType}"`);
    if (requireFinal) await assertFinal(facts, version);
    const head = { offer_number: facts.offerNumber, version_id: version.versionId, source: version.source, offer_type: version.offerType.toLowerCase() };
    if (handEdited(facts)) return { ...head, financing: null, financing_null_reason: { reason: "hand_edited_document" } };
    return { ...head, ...financingOf({ pricing: version.pricing, payload: version.payload, signing: signingFacts(facts), kkThreshold: Number(d.kkPaymentThreshold()) || 0 }) };
  }));

  // ---- a stored PDF of the number (signed documents, the offer as sent) ----
  app.get(`${BASE}/offers/:offerNumber/files/:fileId`, R, handle(async (req, reply) => {
    const { offerNumber, fileId } = req.params as { offerNumber: string; fileId: string };
    if (!OFFER_NUMBER.test(offerNumber) || !/^[a-f0-9]{24}$/i.test(fileId)) throw new AccountingError("invalid_request", "invalid offer number or file id");
    SUBJECT.set(req, { offerNumber });
    query(req, []);
    const facts = await loadFacts(offerNumber);
    const file = facts ? fileOfNumber(facts, fileId) : null;
    const content = file ? await readSendFile(file.fileId) : null;
    if (!file || !content) throw new AccountingError("not_found", "file not found");
    const type = /\.pdf$/i.test(file.filename) ? "application/pdf" : "application/octet-stream";
    return reply.header("content-type", type)
      .header("content-disposition", `inline; filename*=UTF-8''${encodeURIComponent(file.filename)}`)
      .header("x-content-sha256", file.sha256)
      .header("cache-control", "private, no-store").send(content);
  }));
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
