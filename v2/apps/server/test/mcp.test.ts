// MCP endpoint (task 44726): the user creates a Claude key (password again, shown once, only its
// hash stored); /mcp accepts only that key, of an active user; tools replay the API as that user.
// In-memory MongoDB, made-up users.
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { loadConfig } from "@oc/config";
import { buildApp } from "../src/app.js";
import { createToken, hashPassword } from "../src/platform/auth.js";
import { connectDb, disconnectDb } from "../src/platform/db.js";
import { registerAuth } from "../src/modules/auth/index.js";
import { registerMcp } from "../src/modules/mcp/index.js";
import { User } from "../src/platform/models.js";

const SECRET = "mcp-test-secret-0123456789-abcdef";
let mongod: MongoMemoryServer;
let app: FastifyInstance;
let draft: any;
const session = { authorization: `Bearer ${createToken("tr@test.local", SECRET)}` };
const rpc = (auth: string, method: string, params?: unknown) => app.inject({
  method: "POST", url: "/mcp", payload: { jsonrpc: "2.0", id: 1, method, params }, headers: { authorization: auth },
});
const text = (r: any) => JSON.parse(r.json().result.content[0].text);
const newKey = async () => (await app.inject({ method: "POST", url: "/api/auth/mcp-key", headers: session, payload: { password: "pw-tr" } })).json().key as string;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  const cfg = loadConfig({ NODE_ENV: "test", LOG_LEVEL: "silent", MONGODB_URI: mongod.getUri(), MONGODB_DB: "t", AUTH_SECRET: SECRET });
  await connectDb(cfg, { info: () => {} });
  app = await buildApp(cfg, {
    register: async (a) => {
      await registerAuth(a, { authSecret: SECRET, secureCookie: false });
      a.get("/api/deals/:dealId/draft", async () => draft);
      a.put("/api/deals/:dealId/draft", async (req, reply) => {
        const b = req.body as any;
        if (b.baseRevision !== draft.revision) return reply.status(409).send({ error: { message: "Konflikt" } });
        draft = { ...draft, payload: b.payload, revision: draft.revision + 1 };
        return { dealId: "4711", revision: draft.revision, changed: true, by: req.user!.email };
      });
      a.post("/api/price", async (req) => ({ total: (req.body as any).notes === "neu" ? 200 : 100, materialsDisplayUI: { lines: [] } }));
      await registerMcp(a, { authSecret: SECRET });
    },
  });
}, 120000);
afterAll(async () => { await app?.close(); await disconnectDb(); await mongod?.stop(); });
beforeEach(async () => {
  draft = { dealId: "4711", offerType: "bu", revision: 3, payload: { activeOffer: "bu", name: "Muster", notes: "alt" } };
  await User.deleteMany({});
  await User.create({ email: "tr@test.local", name: "T R", role: "user", active: true, passwordHash: hashPassword("pw-tr") });
});

describe("Claude key", () => {
  it("needs the password; shown once, only the hash is stored", async () => {
    expect((await app.inject({ method: "POST", url: "/api/auth/mcp-key", headers: session, payload: { password: "x" } })).statusCode).toBe(401);
    const key = await newKey();
    expect(key).toMatch(/^ocmcp_[0-9a-f]{64}$/);
    const u = (await User.findOne({ email: "tr@test.local" }).lean()) as any;
    expect(u.mcpKeyHash).toHaveLength(64);
    expect(JSON.stringify(u)).not.toContain(key);
    expect((await app.inject({ url: "/api/auth/mcp-key", headers: session })).json().active).toBe(true);
  });
  it("/mcp: no key, a session token, a revoked or renewed key, a deactivated user → 401", async () => {
    expect((await rpc("", "tools/list")).statusCode).toBe(401);
    expect((await rpc(session.authorization, "tools/list")).statusCode).toBe(401);
    const old = await newKey();
    expect((await rpc(`Bearer ${old}`, "tools/list")).statusCode).toBe(200);
    const renewed = await newKey();
    expect((await rpc(`Bearer ${old}`, "tools/list")).statusCode).toBe(401);
    await User.updateOne({ email: "tr@test.local" }, { active: false });
    expect((await rpc(`Bearer ${renewed}`, "tools/list")).statusCode).toBe(401);
    await User.updateOne({ email: "tr@test.local" }, { active: true });
    await app.inject({ method: "DELETE", url: "/api/auth/mcp-key", headers: session });
    expect((await rpc(`Bearer ${renewed}`, "tools/list")).statusCode).toBe(401);
  });
});

describe("tools", () => {
  it("initialize + tools/list, no send tool", async () => {
    const k = `Bearer ${await newKey()}`;
    expect((await rpc(k, "initialize", { protocolVersion: "2025-06-18" })).json().result.protocolVersion).toBe("2025-06-18");
    const names = (await rpc(k, "tools/list")).json().result.tools.map((t: any) => t.name);
    expect(names).toContain("get_offer");
    expect(names.some((n: string) => /send_|versend/.test(n))).toBe(false);
  });
  it("get_offer = draft + price; update_offer merges, saves on the read revision, as the key's user", async () => {
    const k = `Bearer ${await newKey()}`;
    expect(text(await rpc(k, "tools/call", { name: "get_offer", arguments: { dealId: "4711" } })).price).toEqual({ total: 100 }); // display copies dropped
    const r = text(await rpc(k, "tools/call", { name: "update_offer", arguments: { dealId: "4711", changes: { notes: "neu" } } }));
    expect(r).toMatchObject({ revision: 4, by: "tr@test.local", price: { total: 200 } });
    expect(draft.payload).toMatchObject({ name: "Muster", notes: "neu" });
  });
  it("bad input comes back as a tool error", async () => {
    const r = await rpc(`Bearer ${await newKey()}`, "tools/call", { name: "update_offer", arguments: { dealId: "4711", changes: [] } });
    expect(r.json().result.isError).toBe(true);
  });
});
