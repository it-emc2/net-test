// Calls of the routes only the old UI uses (LEGACY-RETIREMENT.md B2, step 2): counted per route
// PATTERN and Berlin day in legacy_route_calls, admin view with never-called routes, and a failing
// write never touches a request. In-memory MongoDB, made-up users, nothing leaves the machine.
import { MongoMemoryServer } from "mongodb-memory-server";
import Fastify, { type FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "@oc/config";
import { buildApp } from "../src/app.js";
import { registerApi } from "../src/compose.js";
import { createToken, hashPassword } from "../src/platform/auth.js";
import { connectDb, disconnectDb } from "../src/platform/db.js";
import { LegacyRouteCall, User } from "../src/platform/models.js";
import { LEGACY_CALL_ENTRIES, LEGACY_ROUTES, registerLegacyCalls } from "../src/modules/legacy-calls/index.js";

const SECRET = "legacy-calls-test-secret-0123456789";
const as = (email: string) => ({ authorization: `Bearer ${createToken(email, SECRET)}` });
const page = (email: string) => ({ cookie: `net_session=${encodeURIComponent(createToken(email, SECRET))}`, accept: "text/html" });
let mongod: MongoMemoryServer, app: FastifyInstance;
const stored = () => LegacyRouteCall.find({}, { _id: 0 }).lean() as Promise<any[]>;
/** the counter flushes every 50 ms in this app: wait until the rows are written */
const rowsOf = async (n: number) => { let docs: any[] = []; await vi.waitFor(async () => { docs = await stored(); expect(docs.reduce((s, d) => s + d.count, 0)).toBe(n); }, { timeout: 3000 }); return docs; };

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  const cfg = loadConfig({ NODE_ENV: "test", LOG_LEVEL: "silent", MONGODB_URI: mongod.getUri(), MONGODB_DB: "t", AUTH_SECRET: SECRET });
  await connectDb(cfg, { info: () => {} });
  app = await buildApp(cfg, { register: (a) => registerApi(a, {
    cfg, pdfEngine: { docxToPdf: async () => Buffer.from("%PDF"), htmlToPdf: async () => Buffer.from("%PDF") },
    legacyCalls: { enabled: true, flushEveryMs: 50 },
  }) });
  await User.create([
    { email: "ao@test.local", firstName: "A", lastName: "O", name: "A O", role: "admin", active: true, passwordHash: hashPassword("pw-ao") },
    { email: "tr@test.local", firstName: "T", lastName: "R", name: "T R", role: "user", active: true, passwordHash: hashPassword("pw-tr") },
  ]);
}, 120000);
afterAll(async () => { await app?.close(); await disconnectDb(); await mongod?.stop(); });
beforeEach(async () => { await LegacyRouteCall.deleteMany({}); });

describe("legacy route calls", () => {
  it("every listed route exists in v2 (the list is checked against the registered routes)", () => {
    const missing = LEGACY_ROUTES.filter((e) => !app.hasRoute({ method: e.method as any, url: e.route }));
    expect(missing).toEqual([]);
  });

  it("a listed route is counted once per call under its PATTERN, without path, query, user or IP", async () => {
    await app.inject({ method: "POST", url: "/api/offers/ANG2026-1207-120000/recompute?x=1", headers: as("tr@test.local"), payload: {} });
    await app.inject({ method: "POST", url: "/api/offers/ANG2026-1207-130000/recompute", headers: as("tr@test.local"), payload: {} });
    const docs = await rowsOf(2);
    expect(docs).toHaveLength(1);
    const [d] = docs;
    expect(Object.keys(d).sort()).toEqual(["count", "day", "firstAt", "inventoryId", "lastAt", "method", "route"]);
    expect(d).toMatchObject({ route: "/api/offers/:offerNumber/recompute", method: "POST", inventoryId: "B2-05", count: 2 });
    expect(d.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(JSON.stringify(docs)).not.toMatch(/ANG2026|tr@test|127\.0\.0\.1|x=1/);
  });

  it("routes the React app uses are not counted; neither are /assets, /app or a 404", async () => {
    await app.inject({ url: "/api/drafts/abc", headers: as("tr@test.local") });
    await app.inject({ url: "/assets/x.png" });
    await app.inject({ url: "/app" });
    await app.inject({ url: "/api/does-not-exist", headers: as("tr@test.local") });
    await app.inject({ url: "/api/products/sla", headers: as("tr@test.local") }); // one listed call as the marker
    const docs = await rowsOf(1);
    expect(docs.map((d) => d.route)).toEqual(["/api/products/sla"]);
  });

  it("today's index page and an add-on count in their buckets", async () => {
    expect((await app.inject({ url: "/", headers: page("tr@test.local") })).statusCode).toBe(200);
    expect((await app.inject({ url: "/v2/addons/ux.js" })).statusCode).toBe(200);
    expect((await app.inject({ url: "/v2/addons/header.js" })).statusCode).toBe(200);
    const docs = await rowsOf(3);
    expect(docs.map((d) => [d.inventoryId, d.route, d.count]).sort()).toEqual([["B2-23", "old UI page or static file", 1], ["B2-24", "/v2/addons/*", 2]]);
  });

  it("admin view: admins only; every listed route, never-called ones with total 0, most called first", async () => {
    await app.inject({ url: "/api/products/sla", headers: as("tr@test.local") });
    await app.inject({ url: "/api/products/sla", headers: as("tr@test.local") });
    await app.inject({ method: "POST", url: "/api/drafts/recompute", headers: as("tr@test.local"), payload: {} });
    await rowsOf(3);
    expect((await app.inject({ url: "/admin/api/legacy-calls" })).statusCode).toBe(401);
    expect((await app.inject({ url: "/admin/api/legacy-calls", headers: as("tr@test.local") })).statusCode).toBe(403);
    const r = await app.inject({ url: "/admin/api/legacy-calls?days=7", headers: as("ao@test.local") });
    expect(r.statusCode).toBe(200);
    const { days, rows } = r.json();
    expect(days).toBe(7);
    expect(rows).toHaveLength(LEGACY_CALL_ENTRIES.length);
    expect(rows[0]).toMatchObject({ id: "B2-18", method: "GET", route: "/api/products/sla", total: 2 });
    expect(rows[0].days).toEqual([{ day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), count: 2 }]);
    expect(rows[1]).toMatchObject({ id: "B2-03", route: "/api/drafts/recompute", total: 1 });
    expect(rows.find((x: any) => x.route === "/api/magic/search")).toEqual({ id: "B2-10", method: "POST", route: "/api/magic/search", total: 0, lastAt: null, days: [] });
  });
});

describe("a failing database write never affects a request", () => {
  const build = async (bulkWrite: () => Promise<unknown>) => {
    const warn = vi.fn();
    const a = Fastify();
    const calls = registerLegacyCalls(a, { flushEveryMs: null, store: { bulkWrite }, log: { warn } });
    a.get("/api/products/sla", async () => ({ ok: true }));
    return { a, calls, warn };
  };

  it("rejected or throwing writes: responses unchanged, logged at most once per minute", async () => {
    for (const bulkWrite of [() => Promise.reject(new Error("db down")), () => { throw new Error("sync boom"); }]) {
      const { a, calls, warn } = await build(bulkWrite as () => Promise<unknown>);
      for (let i = 0; i < 3; i++) {
        const r = await a.inject({ url: "/api/products/sla" });
        expect([r.statusCode, r.json()]).toEqual([200, { ok: true }]);
        await calls.flush();
      }
      expect(warn).toHaveBeenCalledTimes(1);
      await a.close(); // flushes once more, still quiet
    }
  });
});
