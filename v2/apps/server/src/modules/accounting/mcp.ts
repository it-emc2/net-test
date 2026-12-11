// MCP face of the accounting API (ADR 047, docs/rewrite/ACCOUNTING-API.md § MCP) — read-only.
//   POST /api/accounting/mcp   MCP Streamable HTTP, stateless, JSON answers
// Served by the official SDK (@modelcontextprotocol/server, createMcpHandler): protocol revision
// 2026-07-28 (per-request metadata, no handshake) and
// 2025-era clients that open with `initialize` (stateless SDK transport, JSON answers). No session
// is kept anywhere: every HTTP request gets a fresh server instance, so any machine of the app can
// answer any request. GET/DELETE (2025 stream / session operations) are answered 405.
//
// Order per request: key guard (401 / 503, before any MCP handling, same guard as the REST
// routes) → Origin refused (403: this endpoint is server-to-server only) → the SDK.
// Each tool calls the SAME function its REST route calls (queries.ts) and returns that JSON as
// structured content plus a text copy; an AccountingError becomes a tool error (`isError: true`)
// with `{ error: { code, message } }`. Every tool call writes one read-log row.
import { createMcpHandler, isLegacyRequest, McpServer, WebStandardStreamableHTTPServerTransport, type StandardSchemaWithJSON } from "@modelcontextprotocol/server";
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { AccountingError, ERROR_STATUS } from "./errors.js";
import { accountingKeyCheck, KEY_NAME } from "./guard.js";
import { getCalculation, getFinancing, getOffer, listOffers, type OfferInput, type Subject } from "./queries.js";
import { logRead } from "./read-log.js";
import type { AccountingDeps } from "./routes.js";

export const MCP_PATH = "/api/accounting/mcp";
const VERSION = "1.0.0";
const BODY_LIMIT = 64 * 1024;

type Args = Record<string, unknown>;

/**
 * A tool's input schema: the JSON Schema `tools/list` publishes, and a pass-through validator —
 * the arguments are checked by `read()` below, so a bad argument is the API's own
 * `invalid_request` tool error (same wording as the REST routes), not an SDK message.
 */
const schema = (properties: Record<string, object>, required: string[]): StandardSchemaWithJSON<Args, Args> => {
  const json = { type: "object", properties, required, additionalProperties: false };
  return {
    "~standard": {
      version: 1, vendor: "oc-accounting",
      validate: (value) => ({ value: (value && typeof value === "object" ? value : {}) as Args }),
      jsonSchema: { input: () => json, output: () => json },
    },
  };
};

const OFFER_NUMBER = { type: "string", description: "The offer number as printed on the offer, e.g. \"ANG-2026-00123\"." };
const VERSION_ID = {
  type: "string",
  description: "Optional. One stored version of the number (a value from `version_ids` / `version_id` of an earlier answer). Default: the newest version sent to the customer, else the stored offer.",
};
const REQUIRE_FINAL = {
  type: "boolean",
  description: "Optional, default false. true: answer only when the version is final (signed and not replaced by a newer signed version); otherwise the tool error not_final.",
};
const AMOUNTS =
  "All amounts are integer cents (euro cents, e.g. 372510 = 3.725,10 €). A field that is null comes with a sibling `<field>_null_reason` " +
  "(or `amounts_null_reason`) object whose `reason` says why the value is not given — the API never estimates or recomputes a value it did not store.";
const ERRORS =
  "Refusals come back as a tool error (isError: true) whose content is `{ \"error\": { \"code\", \"message\" } }`; codes: " +
  "invalid_request, not_found, not_final, unsupported_offer_type, pricing_not_stored.";

/** the arguments, checked: only known names, the right types (strings trimmed) */
function read(args: Args, spec: Record<string, "string" | "boolean" | "deal">): Record<string, string | boolean | undefined> {
  const out: Record<string, string | boolean | undefined> = {};
  for (const [k, v] of Object.entries(args ?? {})) {
    const type = spec[k];
    if (!type) throw new AccountingError("invalid_request", `unknown parameter "${k}"`);
    if (v === undefined || v === null) continue;
    if (type === "boolean") {
      if (typeof v !== "boolean") throw new AccountingError("invalid_request", `${k} must be true or false`);
      out[k] = v;
    } else if (type === "deal" && typeof v === "number" && Number.isSafeInteger(v) && v >= 0) out[k] = String(v);
    else if (typeof v !== "string") throw new AccountingError("invalid_request", `parameter "${k}" must be a string`);
    else out[k] = v.trim();
  }
  return out;
}

const offerArgs = (args: Args): OfferInput => {
  const a = read(args, { offer_number: "string", version_id: "string", require_final: "boolean" });
  return { offerNumber: String(a.offer_number ?? ""), versionId: (a.version_id as string) || undefined, requireFinal: a.require_final === true };
};

/** one fresh server per HTTP request (stateless); the tools are the five read operations */
function accountingServer(d: AccountingDeps, log: FastifyBaseLogger): McpServer {
  const server = new McpServer(
    { name: "oc-accounting", title: "OC Angebotskonfigurator — accounting (read-only)", version: VERSION },
    { capabilities: { tools: { listChanged: false } }, instructions: `Read-only access to offers of the OC Angebotskonfigurator: offers, their calculation and financing. ${AMOUNTS} ${ERRORS}` },
  );
  const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

  /** run one tool: the shared function's JSON as structured content + text, refusals as tool errors, one read-log row */
  const tool = (name: string, fn: (args: Args, subject: Subject) => Promise<object>) => async (args: Args) => {
    const subject: Subject = {};
    let result = "ok";
    try {
      const body = await fn(args, subject) as Record<string, unknown>;
      return { content: [{ type: "text" as const, text: JSON.stringify(body) }], structuredContent: body };
    } catch (e) {
      if (!(e instanceof AccountingError) || e.code === "access_denied" || e.code === "not_configured") throw e;
      result = e.code;
      const body = { error: { code: e.code, message: e.message } };
      return { isError: true, content: [{ type: "text" as const, text: JSON.stringify(body) }], structuredContent: body };
    } finally {
      await logRead({ who: KEY_NAME, method: "POST", route: `${MCP_PATH}#${name}`, offerNumber: subject.offerNumber ?? "", dealId: subject.dealId ?? "", status: 200, result }, log);
    }
  };

  server.registerTool("list_offers", {
    title: "Offers of a Bitrix deal",
    description: `All offer numbers of one Bitrix deal (at most 50), newest first, each with its current version, totals, status and all version ids. ${AMOUNTS} ${ERRORS}`,
    inputSchema: schema({ deal_id: { type: "string", pattern: "^\\d{1,12}$", description: "The Bitrix deal number (digits only), e.g. \"65462\"." } }, ["deal_id"]),
    annotations: readOnly,
  }, tool("list_offers", async (args, subject) => {
    const a = read(args, { deal_id: "deal" });
    if (!a.deal_id) throw new AccountingError("invalid_request", "deal_id is required");
    return listOffers({ deal_id: a.deal_id as string }, subject);
  }));

  server.registerTool("search_offers", {
    title: "Search offers by customer",
    description: `Offers whose customer (first/last name, company, partner) contains the text, case-insensitive, at most 50, newest first; optionally only those first sent (else created) within from..to (Berlin days, inclusive). ${AMOUNTS} ${ERRORS}`,
    inputSchema: schema({
      customer: { type: "string", minLength: 2, maxLength: 100, description: "Part of the customer's name or company, 2 to 100 characters." },
      from: { type: "string", format: "date", description: "Optional. First day, YYYY-MM-DD." },
      to: { type: "string", format: "date", description: "Optional. Last day, YYYY-MM-DD." },
    }, ["customer"]),
    annotations: readOnly,
  }, tool("search_offers", async (args, subject) => {
    const a = read(args, { customer: "string", from: "string", to: "string" });
    if (!a.customer) throw new AccountingError("invalid_request", "customer is required");
    return listOffers({ customer: a.customer as string, from: a.from as string | undefined, to: a.to as string | undefined }, subject);
  }));

  server.registerTool("get_offer", {
    title: "One offer",
    description: `One offer version: customer, deal, status and finality, totals, printed positions, replaces/replaced_by, notes, and links to stored PDFs (signed / as sent; fetch them over the REST API with the same key). ${AMOUNTS} ${ERRORS}`,
    inputSchema: schema({ offer_number: OFFER_NUMBER, version_id: VERSION_ID, require_final: REQUIRE_FINAL }, ["offer_number"]),
    annotations: readOnly,
  }, tool("get_offer", async (args, subject) => getOffer(offerArgs(args), subject)));

  server.registerTool("get_calculation", {
    title: "Calculation of an offer",
    description: `The stored calculation of an offer version (Badumbau-like offers only, else unsupported_offer_type): material, labour and travel split, net/VAT/gross. ${AMOUNTS} ${ERRORS}`,
    inputSchema: schema({ offer_number: OFFER_NUMBER, version_id: VERSION_ID, require_final: REQUIRE_FINAL }, ["offer_number"]),
    annotations: readOnly,
  }, tool("get_calculation", async (args, subject) => getCalculation(offerArgs(args), subject)));

  server.registerTool("get_financing", {
    title: "Financing of an offer",
    description: `Who pays what for an offer version (Badumbau-like offers only, else unsupported_offer_type): payer, self-pay share, Kasse share, Beihilfe, payment term and down payment. ${AMOUNTS} ${ERRORS}`,
    inputSchema: schema({ offer_number: OFFER_NUMBER, version_id: VERSION_ID, require_final: REQUIRE_FINAL }, ["offer_number"]),
    annotations: readOnly,
  }, tool("get_financing", async (args, subject) => getFinancing(offerArgs(args), subject, d.kkPaymentThreshold)));

  return server;
}

/** the Fastify request as the web-standard Request the SDK serves (body already parsed by Fastify) */
function webRequest(req: FastifyRequest): Request {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined || k === "content-length" || k === "transfer-encoding" || k === "connection") continue;
    for (const one of Array.isArray(v) ? v : [String(v)]) headers.append(k, one);
  }
  return new Request(`http://${req.headers.host || "localhost"}${req.url}`, { method: req.method, headers });
}

async function sendWeb(reply: FastifyReply, res: Response) {
  reply.status(res.status);
  res.headers.forEach((v, k) => { if (k !== "content-length") reply.header(k, v); });
  reply.header("cache-control", "no-store");
  return reply.send(res.body ? await res.text() : undefined);
}

/**
 * 2025-era requests (`initialize`, then plain tools/list / tools/call): stateless — a fresh server
 * and transport per request, no session id — and JSON answers instead of an SSE stream.
 */
async function legacyJson(server: McpServer, request: Request, parsedBody: unknown): Promise<Response> {
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try { return await transport.handleRequest(request, { parsedBody }); }
  finally { await server.close(); }
}

export async function registerAccountingMcp(app: FastifyInstance, d: AccountingDeps) {
  const check = accountingKeyCheck(d.apiKey);
  // 2026-07-28 requests; 2025-era requests are routed to legacyJson() (isLegacyRequest, the SDK's documented composition)
  const modern = createMcpHandler(() => accountingServer(d, app.log), {
    legacy: "reject",
    responseMode: "json",
    // the SDK's notice that json mode drops mid-call notifications is expected here (the tools send none)
    logger: { warn: (...a: unknown[]) => { if (!/^responseMode: .json./.test(String(a[0]))) app.log.warn({ mcp: a.map(String) }, "accounting mcp"); } },
    onerror: (e) => app.log.warn({ err: e?.message }, "accounting mcp: request refused"),
    maxRequestBodySize: BODY_LIMIT,
  });
  app.addHook("onClose", async () => { await modern.close(); });

  const options = {
    config: { public: true },
    bodyLimit: BODY_LIMIT,
    onRequest: async (req: FastifyRequest, reply: FastifyReply) => {
      const refused = check(req);
      if (refused) {
        await logRead({ who: "", method: req.method, route: MCP_PATH, offerNumber: "", dealId: "", status: ERROR_STATUS[refused.code], result: refused.code }, req.log);
        return reply.status(ERROR_STATUS[refused.code]).send({ error: refused });
      }
      // server-to-server only: a browser page must never drive this endpoint (DNS rebinding, CSRF)
      if (req.headers.origin !== undefined) return reply.status(403).send({ error: { code: "access_denied", message: "requests with an Origin header are not accepted" } });
    },
  };
  app.post(MCP_PATH, options, async (req, reply) => {
    // no change notifications (the tool list never changes): no long-lived subscriptions/listen stream
    const body = req.body as { id?: unknown; method?: unknown } | null;
    if (body?.method === "subscriptions/listen") {
      return reply.status(404).header("cache-control", "no-store")
        .send({ jsonrpc: "2.0", id: body.id ?? null, error: { code: -32601, message: "Method not found: this server sends no change notifications" } });
    }
    const request = webRequest(req);
    const res = (await isLegacyRequest(request, req.body, { maxRequestBodySize: BODY_LIMIT }))
      ? await legacyJson(accountingServer(d, app.log), request, req.body)
      : await modern.fetch(request, { parsedBody: req.body });
    return sendWeb(reply, res);
  });
  // no sessions, no standalone stream: GET (2025 SSE stream) and DELETE (2025 session end) → 405
  const notAllowed = async (_req: FastifyRequest, reply: FastifyReply) =>
    reply.status(405).header("allow", "POST").send({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Method not allowed." } });
  app.get(MCP_PATH, options, notAllowed);
  app.delete(MCP_PATH, options, notAllowed);
}
