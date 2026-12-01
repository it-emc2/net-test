// MCP endpoint: tools replay the API with the caller's token; no token → 401 from the auth gate.
import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { registerAuthGate } from "../src/platform/auth-gate.js";
import { createToken } from "../src/platform/auth.js";
import { registerMcp } from "../src/modules/mcp/index.js";

const SECRET = "test-secret-test-secret-test-secret";
const app = async () => {
  const a = Fastify();
  registerAuthGate(a, SECRET);
  let draft = { dealId: "4711", offerType: "bu", revision: 3, payload: { activeOffer: "bu", name: "Muster", notes: "alt" } };
  a.get("/api/deals/:dealId/draft", async () => draft);
  a.put("/api/deals/:dealId/draft", async (req, reply) => {
    const b = req.body as any;
    if (b.baseRevision !== draft.revision) return reply.status(409).send({ error: { message: "Konflikt" } });
    draft = { ...draft, payload: b.payload, revision: draft.revision + 1 };
    return { dealId: "4711", revision: draft.revision, changed: true, by: (req as any).user.email };
  });
  a.post("/api/price", async (req) => ({ total: (req.body as any).notes === "neu" ? 200 : 100 }));
  await registerMcp(a);
  return a;
};
const rpc = (a: any, method: string, params?: unknown, auth = true) => a.inject({
  method: "POST", url: "/mcp", payload: { jsonrpc: "2.0", id: 1, method, params },
  headers: auth ? { authorization: `Bearer ${createToken("tr@local.test", SECRET)}` } : {},
});
const text = (r: any) => JSON.parse(r.json().result.content[0].text);

describe("mcp", () => {
  it("no token → 401", async () => {
    expect((await rpc(await app(), "tools/list", undefined, false)).statusCode).toBe(401);
  });
  it("initialize + tools/list, no send tool", async () => {
    const a = await app();
    expect((await rpc(a, "initialize", { protocolVersion: "2025-06-18" })).json().result.protocolVersion).toBe("2025-06-18");
    const names = (await rpc(a, "tools/list")).json().result.tools.map((t: any) => t.name);
    expect(names).toContain("get_offer");
    expect(names.some((n: string) => /send_|versend/.test(n))).toBe(false);
  });
  it("get_offer returns draft with price; update_offer merges, saves on the read revision, as the caller", async () => {
    const a = await app();
    expect(text(await rpc(a, "tools/call", { name: "get_offer", arguments: { dealId: "4711" } })).price.total).toBe(100);
    const r = text(await rpc(a, "tools/call", { name: "update_offer", arguments: { dealId: "4711", changes: { notes: "neu" } } }));
    expect(r).toMatchObject({ revision: 4, by: "tr@local.test", price: { total: 200 } });
    const after = text(await rpc(a, "tools/call", { name: "get_offer", arguments: { dealId: "4711" } }));
    expect(after.payload).toMatchObject({ name: "Muster", notes: "neu" });
  });
  it("API errors come back as tool errors", async () => {
    const r = await rpc(await app(), "tools/call", { name: "update_offer", arguments: { dealId: "4711", changes: [] } });
    expect(r.json().result.isError).toBe(true);
  });
});
