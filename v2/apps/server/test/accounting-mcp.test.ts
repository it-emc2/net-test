// MCP face of the accounting API (ADR 047, ACCOUNTING-API.md § MCP) on an in-memory MongoDB:
// handshake (2025 `initialize` and 2026-07-28 `server/discover`), the five tools, each equal to
// its REST route's JSON, refusals as tool errors, the key guard before any MCP handling, the read log.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "@oc/config";
import { buildApp } from "../src/app.js";
import { registerAccounting } from "../src/modules/accounting/index.js";
import { OfferSend } from "../src/modules/sends/index.js";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const cases: any[] = JSON.parse(readFileSync(ROOT + "tests/golden/fixtures/pricing/cases.json", "utf8"));
const kk = cases.find((c) => c.id === "offers-bu-KK-d46198");
const sz = cases.find((c) => c.id === "offers-bu-SZ-d43778");

const KEY = "acc-mcp-test-key-0123456789";
const BASE = "/api/accounting/v1";
const MCP = "/api/accounting/mcp";
const MODERN = "2026-07-28";
const LEGACY = "2025-11-25";

let mongod: MongoMemoryServer;
let app: FastifyInstance;
let closed: FastifyInstance;
const db = () => mongoose.connection.db!;
const auth = { authorization: `Bearer ${KEY}` };
const rest = (url: string) => app.inject({ method: "GET", url, headers: auth });

let seq = 0;
async function send(a: { offerNumber: string; payload: any; pricing: any; dealId?: string; variantId?: string; signedAt?: Date | null; channel?: string }) {
  const sendId = `send-mcp-${String(++seq).padStart(4, "0")}`;
  const startedAt = new Date(Date.UTC(2026, 10, 1, 9, 0, seq));
  await OfferSend.create({
    sendId, channel: a.channel ?? "email", status: "done", dealId: a.dealId ?? "", variantId: a.variantId ?? "", offerNumber: a.offerNumber,
    offerType: String(a.payload?.activeOffer || "bu"), payload: a.payload, pricing: a.pricing, identity: { offerNumber: a.offerNumber },
    total: a.pricing.total, selfPayAmount: a.pricing.selfPayAmount ?? null, signedAt: a.signedAt ?? null, startedAt, finishedAt: startedAt,
  });
  return sendId;
}

let rpcId = 0;
/** one modern (2026-07-28) JSON-RPC request: version, client info and capabilities in `_meta`, mirrored into the headers */
function modern(method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = auth, target = app) {
  const name = typeof params.name === "string" ? { "mcp-name": params.name } : {};
  return target.inject({
    method: "POST", url: MCP,
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": MODERN, "mcp-method": method, ...name, ...headers },
    payload: {
      jsonrpc: "2.0", id: ++rpcId, method,
      params: { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": MODERN, "io.modelcontextprotocol/clientInfo": { name: "accounting-test", version: "1.0.0" }, "io.modelcontextprotocol/clientCapabilities": {} } },
    },
  });
}
/** one 2025-era JSON-RPC request (no `_meta` envelope) */
function legacy(method: string, params: Record<string, unknown> | null = {}, version?: string) {
  return app.inject({
    method: "POST", url: MCP,
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(version ? { "mcp-protocol-version": version } : {}), ...auth },
    // without params: a notification (no id)
    payload: params === null ? { jsonrpc: "2.0", method } : { jsonrpc: "2.0", id: ++rpcId, method, params },
  });
}
/** the JSON-RPC answer of a response (JSON or a single SSE `data:` frame) */
const rpc = (r: { body: string; headers: Record<string, unknown> }) => {
  if (String(r.headers["content-type"] ?? "").includes("text/event-stream")) {
    const data = r.body.split("\n").filter((l) => l.startsWith("data:")).map((l) => JSON.parse(l.slice(5)));
    return data[data.length - 1];
  }
  return JSON.parse(r.body);
};
const call = async (name: string, args: Record<string, unknown>) => {
  const r = await modern("tools/call", { name, arguments: args });
  expect(r.statusCode).toBe(200);
  return rpc(r).result;
};

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "KonfiguratorDB" });
  const cfg = loadConfig({ LOG_LEVEL: "silent", NODE_ENV: "test" });
  app = await buildApp(cfg, { register: (a) => registerAccounting(a, { apiKey: KEY, kkPaymentThreshold: () => 2000 }) });
  closed = await buildApp(cfg, { register: (a) => registerAccounting(a, { apiKey: undefined, kkPaymentThreshold: () => 2000 }) });
  await send({ offerNumber: "ANG-MCP-1", payload: kk.payload, pricing: kk.expected, dealId: "90001", variantId: "v1" });
  await send({ offerNumber: "ANG-MCP-2", payload: { ...sz.payload, Kundendaten: { ...sz.payload.Kundendaten, lastName: "Mcpkundin" } }, pricing: sz.expected, dealId: "90001", variantId: "v2" });
}, 120000);

afterAll(async () => {
  await app?.close(); await closed?.close();
  await mongoose.disconnect();
  await mongod?.stop();
});

describe("access (before any MCP handling)", () => {
  it("no key / wrong key → 401 access_denied, no JSON-RPC answer", async () => {
    for (const h of [{}, { authorization: `Bearer ${KEY}x` }, { "x-api-key": "wrong" }]) {
      const r = await modern("tools/list", {}, h);
      expect(r.statusCode).toBe(401);
      expect(r.json()).toEqual({ error: { code: "access_denied", message: expect.any(String) } });
    }
  });
  it("key not configured → 503 not_configured", async () => {
    const r = await modern("tools/list", {}, auth, closed);
    expect(r.statusCode).toBe(503);
    expect(r.json().error.code).toBe("not_configured");
  });
  it("the X-API-Key header works too; a request with an Origin header is refused (403)", async () => {
    expect((await modern("tools/list", {}, { "x-api-key": KEY })).statusCode).toBe(200);
    // even an origin the app's CORS allows (a foreign one never gets past CORS)
    expect((await modern("tools/list", {}, { ...auth, origin: "https://emczwei.bitrix24.de" })).statusCode).toBe(403);
    expect((await modern("tools/list", {}, { ...auth, origin: "https://evil.example" })).statusCode).toBeGreaterThanOrEqual(400);
  });
  it("GET / DELETE (2025 session operations) → 405, no stream", async () => {
    expect((await app.inject({ method: "GET", url: MCP, headers: { ...auth, accept: "text/event-stream" } })).statusCode).toBe(405);
    expect((await app.inject({ method: "DELETE", url: MCP, headers: auth })).statusCode).toBe(405);
  });
});

describe("handshake", () => {
  it("2025 clients: initialize answers the protocol version, server info, tools capability — no session id", async () => {
    const r = await legacy("initialize", { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "accounting-test", version: "1.0.0" } });
    expect(r.statusCode).toBe(200);
    expect(r.headers["mcp-session-id"]).toBeUndefined();
    const res = rpc(r).result;
    expect(res.protocolVersion).toBe(LEGACY);
    expect(res.serverInfo).toMatchObject({ name: "oc-accounting" });
    expect(res.capabilities.tools).toBeDefined();
    expect(r.headers["content-type"]).toMatch(/^application\/json/);
    expect((await legacy("notifications/initialized", null, LEGACY)).statusCode).toBe(202);
    // stateless: the next request works without any session
    const list = rpc(await legacy("tools/list", {}, LEGACY)).result;
    expect(list.tools).toHaveLength(5);
  });
  it("2026-07-28 clients: server/discover names the supported versions and the tools capability", async () => {
    const r = await modern("server/discover");
    expect(r.statusCode).toBe(200);
    const res = rpc(r).result;
    expect(res.supportedVersions).toContain(MODERN);
    expect(res.capabilities.tools).toEqual({ listChanged: false });
    expect(res._meta["io.modelcontextprotocol/serverInfo"]).toMatchObject({ name: "oc-accounting" });
  });
  it("an unsupported protocol version → 400 with the supported list", async () => {
    const r = await app.inject({
      method: "POST", url: MCP,
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "1900-01-01", "mcp-method": "tools/list", ...auth },
      payload: { jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "1900-01-01", "io.modelcontextprotocol/clientInfo": { name: "t", version: "1" }, "io.modelcontextprotocol/clientCapabilities": {} } } },
    });
    expect(r.statusCode).toBe(400);
    expect(rpc(r).error).toMatchObject({ code: -32022, data: { supported: expect.arrayContaining([MODERN]) } });
  });
});

describe("tools/list", () => {
  it("exactly the five read tools, read-only, with input schemas and descriptions", async () => {
    const { tools } = rpc(await modern("tools/list")).result;
    expect(tools.map((t: any) => t.name).sort()).toEqual(["get_calculation", "get_financing", "get_offer", "list_offers", "search_offers"]);
    for (const t of tools) {
      expect(t.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
      expect(t.description).toMatch(/integer cents/);
      expect(t.description).toMatch(/null_reason/);
      expect(t.inputSchema).toMatchObject({ type: "object", additionalProperties: false });
      for (const p of Object.values(t.inputSchema.properties) as any[]) expect(p.description).toBeTruthy();
    }
    const byName = Object.fromEntries(tools.map((t: any) => [t.name, t]));
    expect(byName.get_offer.inputSchema.required).toEqual(["offer_number"]);
    expect(Object.keys(byName.get_offer.inputSchema.properties).sort()).toEqual(["offer_number", "require_final", "version_id"]);
    expect(byName.list_offers.inputSchema.required).toEqual(["deal_id"]);
    expect(byName.search_offers.inputSchema.required).toEqual(["customer"]);
  });
});

describe("tools/call equals the REST route", () => {
  it.each([
    ["get_offer", { offer_number: "ANG-MCP-1" }, `${BASE}/offers/ANG-MCP-1`],
    ["get_calculation", { offer_number: "ANG-MCP-1" }, `${BASE}/offers/ANG-MCP-1/calculation`],
    ["get_financing", { offer_number: "ANG-MCP-2" }, `${BASE}/offers/ANG-MCP-2/financing`],
    ["list_offers", { deal_id: "90001" }, `${BASE}/offers?deal_id=90001`],
    ["search_offers", { customer: "mcpkund", from: "2026-01-01", to: "2026-12-31" }, `${BASE}/offers?customer=mcpkund&from=2026-01-01&to=2026-12-31`],
  ])("%s", async (name, args, url) => {
    const expected = (await rest(url)).json();
    expect(expected.error).toBeUndefined();
    const res = await call(name, args);
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toEqual(expected);
    expect(res.content).toEqual([{ type: "text", text: expect.any(String) }]);
    expect(JSON.parse(res.content[0].text)).toEqual(expected);
  });
  it("a specific version and a deal id given as a number", async () => {
    const versionId = (await rest(`${BASE}/offers/ANG-MCP-1`)).json().version_id;
    expect((await call("get_offer", { offer_number: "ANG-MCP-1", version_id: versionId })).structuredContent.version_id).toBe(versionId);
    expect((await call("list_offers", { deal_id: 90001 })).structuredContent.count).toBe(2);
  });
  it("2025 clients get the same answer (stateless fallback)", async () => {
    const r = rpc(await legacy("tools/call", { name: "get_offer", arguments: { offer_number: "ANG-MCP-1" } }, LEGACY)).result;
    expect(r.structuredContent).toEqual((await rest(`${BASE}/offers/ANG-MCP-1`)).json());
  });
});

describe("refusals are tool errors with the API's code", () => {
  const code = (res: any) => { expect(res.isError).toBe(true); expect(JSON.parse(res.content[0].text)).toEqual(res.structuredContent); return res.structuredContent.error.code; };
  it("not_found", async () => {
    for (const name of ["get_offer", "get_calculation", "get_financing"]) expect(code(await call(name, { offer_number: "ANG-MCP-NOPE" }))).toBe("not_found");
  });
  it("not_final with require_final", async () => {
    for (const name of ["get_offer", "get_calculation", "get_financing"]) expect(code(await call(name, { offer_number: "ANG-MCP-1", require_final: true }))).toBe("not_final");
  });
  it("invalid_request: unknown, missing or ill-typed arguments", async () => {
    expect(code(await call("get_offer", { offer_number: "ANG-MCP-1", foo: 1 }))).toBe("invalid_request");
    expect(code(await call("get_offer", {}))).toBe("invalid_request");
    expect(code(await call("get_offer", { offer_number: "ANG-MCP-1", require_final: "yes" }))).toBe("invalid_request");
    expect(code(await call("list_offers", { deal_id: "abc" }))).toBe("invalid_request");
    expect(code(await call("search_offers", { customer: "x" }))).toBe("invalid_request");
    expect(code(await call("search_offers", { customer: "xyz", from: "2026-13-40" }))).toBe("invalid_request");
  });
  it("an unknown tool → JSON-RPC error, not a result", async () => {
    const r = rpc(await modern("tools/call", { name: "delete_offer", arguments: {} }));
    expect(r.result).toBeUndefined();
    expect(r.error).toMatchObject({ code: expect.any(Number), message: expect.any(String) });
  });
  it("subscriptions/listen → method not found, no long-lived stream", async () => {
    const r = await modern("subscriptions/listen", { notifications: { toolsListChanged: true } });
    expect(r.statusCode).toBe(404);
    expect(r.headers["content-type"]).toMatch(/^application\/json/);
    expect(rpc(r).error.code).toBe(-32601);
  });
  it("an unknown method → JSON-RPC method not found", async () => {
    const r = await modern("resources/list");
    expect(rpc(r).error.code).toBe(-32601);
  });
});

describe("read log", () => {
  it("one row per tool call (and per refused request) — never the key", async () => {
    await db().collection("accounting_reads").deleteMany({});
    await call("get_offer", { offer_number: "ANG-MCP-1" });
    await call("get_calculation", { offer_number: "ANG-MCP-NOPE" });
    await call("list_offers", { deal_id: "90001" });
    await modern("tools/list");
    await modern("tools/list", {}, { authorization: "Bearer wrong" });
    await expect.poll(() => db().collection("accounting_reads").countDocuments()).toBe(4);
    const rows = await db().collection("accounting_reads").find({}).sort({ at: 1, _id: 1 }).toArray();
    expect(rows.map((r) => [r.who, r.method, r.route, r.offerNumber, r.dealId, r.status, r.result])).toEqual([
      ["ACCOUNTING_API_KEY", "POST", `${MCP}#get_offer`, "ANG-MCP-1", "90001", 200, "ok"],
      ["ACCOUNTING_API_KEY", "POST", `${MCP}#get_calculation`, "ANG-MCP-NOPE", "", 200, "not_found"],
      ["ACCOUNTING_API_KEY", "POST", `${MCP}#list_offers`, "", "90001", 200, "ok"],
      ["", "POST", MCP, "", "", 401, "access_denied"],
    ]);
    expect(JSON.stringify(rows)).not.toContain(KEY);
  });
  it("nothing but the read log is written", async () => {
    const names = async () => (await db().listCollections().toArray()).map((c) => c.name).sort();
    // collections with documents (an empty one may appear meanwhile from the app's index creation)
    const counts = async () => Object.fromEntries((await Promise.all((await names()).map(async (n) => [n, await db().collection(n).countDocuments()] as const))).filter(([, c]) => c > 0));
    const before = await counts();
    for (const [n, a] of [["get_offer", { offer_number: "ANG-MCP-1" }], ["get_calculation", { offer_number: "ANG-MCP-1" }], ["get_financing", { offer_number: "ANG-MCP-1" }], ["list_offers", { deal_id: "90001" }], ["search_offers", { customer: "mcpkund" }]] as const) await call(n, a);
    await expect.poll(async () => (await counts()).accounting_reads).toBe(before.accounting_reads + 5);
    expect({ ...(await counts()), accounting_reads: 0 }).toEqual({ ...before, accounting_reads: 0 });
  });
});
