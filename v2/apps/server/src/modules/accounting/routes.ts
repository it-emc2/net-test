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
import { readSendFile } from "../sends/index.js";
import { AccountingError, ERROR_STATUS, type AccountingErrorCode } from "./errors.js";
import { accountingKeyCheck, KEY_NAME } from "./guard.js";
import { BASE } from "./offer-view.js";
import { getCalculation, getFinancing, getOffer, listOffers, OFFER_NUMBER, useOfferNumber, type OfferInput, type Subject } from "./queries.js";
import { logRead } from "./read-log.js";
import { fileOfNumber, loadFacts } from "./source.js";

export interface AccountingDeps {
  /** ACCOUNTING_API_KEY; unset → every route answers 503 not_configured */
  apiKey: string | undefined;
  /** today's KK_PAYMENT_THRESHOLD (euros) — used only when the payment term cannot be read from a signature */
  kkPaymentThreshold: () => number;
}

// result code + subject of a request, for the read log
const CODE = Symbol("accountingCode");
const SUBJECT = new WeakMap<FastifyRequest, Subject>();
const subjectOf = (req: FastifyRequest) => { let s = SUBJECT.get(req); if (!s) SUBJECT.set(req, (s = {})); return s; };

const fail = (reply: FastifyReply, code: AccountingErrorCode, message: string) => {
  (reply as any)[CODE] = code;
  return reply.status(ERROR_STATUS[code]).send({ error: { code, message } });
};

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

/** `:offerNumber` plus ?version_id / ?require_final as the shared input */
function offerInput(req: FastifyRequest): OfferInput {
  const { offerNumber } = req.params as { offerNumber: string };
  useOfferNumber(offerNumber, subjectOf(req));
  const q = query(req, ["version_id", "require_final"]);
  return { offerNumber, versionId: q.version_id || undefined, requireFinal: flag(q.require_final, "require_final") };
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
  app.get(`${BASE}/offers`, R, handle(async (req) => listOffers(query(req, ["deal_id", "customer", "from", "to"]), subjectOf(req))));
  // ---- get_offer, get_calculation, get_financing ----
  app.get(`${BASE}/offers/:offerNumber`, R, handle(async (req) => getOffer(offerInput(req), subjectOf(req))));
  app.get(`${BASE}/offers/:offerNumber/calculation`, R, handle(async (req) => getCalculation(offerInput(req), subjectOf(req))));
  app.get(`${BASE}/offers/:offerNumber/financing`, R, handle(async (req) => getFinancing(offerInput(req), subjectOf(req), d.kkPaymentThreshold)));

  // ---- a stored PDF of the number (signed documents, the offer as sent) ----
  app.get(`${BASE}/offers/:offerNumber/files/:fileId`, R, handle(async (req, reply) => {
    const { offerNumber, fileId } = req.params as { offerNumber: string; fileId: string };
    if (!OFFER_NUMBER.test(offerNumber) || !/^[a-f0-9]{24}$/i.test(fileId)) throw new AccountingError("invalid_request", "invalid offer number or file id");
    subjectOf(req).offerNumber = offerNumber;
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
