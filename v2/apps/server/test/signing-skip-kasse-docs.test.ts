// Owner 2026-12-09: a rep finishes a Kassenkunde's signing without Vollmacht/Abtretung (data such as
// the Versichertennummer missing). Those documents become "skipped"; only the signed Angebot is
// filed; the deal goes to „ANG angen. warten auf Unterlagen“, no Kassenantrag; a pinned note says so.
// In-memory MongoDB, made-up request, no outside service.
import { MongoMemoryServer } from "mongodb-memory-server";
import Fastify, { type FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "@oc/config";
import { fileURLToPath } from "node:url";
import { connectDb, disconnectDb } from "../src/platform/db.js";
import { registerSigning } from "../src/modules/signing/routes.js";
import { SigningRequest } from "../src/platform/models.js";
import { STAGES } from "../src/integrations/bitrix-deal.js";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const KK = "5c1b".padEnd(48, "1");
const SZ = "5c1b".padEnd(48, "2");
const DONE = "5c1b".padEnd(48, "3");
let mongod: MongoMemoryServer;
let app: FastifyInstance;
const calls = { timeline: [] as any[], pins: [] as any[], moves: [] as any[], after: 0 };

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  const cfg = loadConfig({ NODE_ENV: "test", LOG_LEVEL: "silent", MONGODB_URI: mongod.getUri(), MONGODB_DB: "t", AUTH_SECRET: "skip-kasse-docs-secret-0123456789" });
  await connectDb(cfg, { info: () => {} });
  app = Fastify();
  const deals = {
    addTimelineComment: async (a: any) => { calls.timeline.push(a); return { result: 900 + calls.timeline.length }; },
    pinTimelineComment: async (a: any) => { calls.pins.push(a); return {}; },
    updateDealAfterSigning: async (a: any) => { calls.moves.push(a); return {}; },
    ensurePartnerContact: async () => null, getDealContactId: async () => null, addTask: async () => null,
  };
  const pdf = async () => Buffer.from("%PDF-1.4\n%%EOF\n");
  const renderer = {
    renderData: async () => ({ data: {}, computed: { selfPayAmount: 0 } }), offerPdf: pdf, htmlToPdf: pdf,
    angebotHtml: () => "<p>Angebot</p>", ahAngebotHtml: () => "<p>AH</p>", vollmachtHtml: () => "<p>V</p>",
    abtretungHtml: () => "<p>A</p>", zusatzblattHtml: () => "<p>Z</p>", abtretungAhHtml: () => "<p>AA</p>",
  };
  await registerSigning(app, {
    deals: deals as any, renderer, mailer: { configured: false } as any, assetsDir: ROOT + "src/assets",
    signPageFile: ROOT + "src/public/signpage/index.html", apDefaultEmail: "", authSecret: "skip-kasse-docs-secret-0123456789",
    log: { warn: () => {}, error: () => {}, info: () => {} }, afterCompletion: async () => { calls.after++; },
  } as any);
  const base = { offerType: "bu", bitrixEntityType: "deal", payloadSnapshot: { activeOffer: "bu" }, prefill: { city: "Hof" }, status: "partially_signed", expiresAt: new Date(Date.now() + 86400000) };
  const signedAngebot = { key: "angebot", status: "signed", signatureImage: "data:image/png;base64,AA==" };
  await SigningRequest.create({ ...base, token: KK, offerNumber: "ANG2026-1209-100001", customerType: "KASSE", bitrixEntityId: "77001",
    documents: [signedAngebot, { key: "vollmacht", status: "pending" }, { key: "abtretung", status: "pending" }] });
  await SigningRequest.create({ ...base, token: SZ, offerNumber: "ANG2026-1209-100002", customerType: "SZ", bitrixEntityId: "77002",
    documents: [{ key: "angebot", status: "pending" }] });
  await SigningRequest.create({ ...base, token: DONE, offerNumber: "ANG2026-1209-100003", customerType: "KASSE", bitrixEntityId: "77003",
    documents: [signedAngebot, { key: "vollmacht", status: "signed" }, { key: "abtretung", status: "signed" }] });
}, 120000);
afterAll(async () => { await app?.close(); await disconnectDb(); await mongod?.stop(); });

describe("skip Vollmacht/Abtretung (Kassenkunde)", () => {
  it("refuses Selbstzahler and requests with nothing left to skip", async () => {
    expect((await app.inject({ method: "POST", url: `/api/signing/${SZ}/skip-kasse-docs` })).statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: `/api/signing/${DONE}/skip-kasse-docs` })).statusCode).toBe(409);
  });

  it("skips both, completes with only the Angebot, waits for documents, no Kassenantrag, pins the note", async () => {
    const r = await app.inject({ method: "POST", url: `/api/signing/${KK}/skip-kasse-docs` });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ ok: true, completed: true, status: "completed" });
    const sr: any = await SigningRequest.findOne({ token: KK }).lean();
    expect(sr.documents.map((x: any) => x.status)).toEqual(["signed", "skipped", "skipped"]);
    expect(calls.pins).toEqual([{ dealId: "77001", commentId: 901 }]);
    expect(String(calls.timeline[0].comment)).toContain("Vollmacht und Abtretung übersprungen");
    const filed = calls.timeline.find((c) => String(c.comment).startsWith("✅"));
    expect(filed.comment).toContain("Vollmacht und Abtretung übersprungen");
    expect(filed.attachments.map((a: any) => a.filename).join()).not.toMatch(/vollmacht|abtretung/i);
    expect(calls.moves).toHaveLength(1);
    expect(calls.moves[0]).toMatchObject({ dealId: "77001", stageId: STAGES.SIGNING_KASSE_WAIT_DOCS.stageId, categoryId: 38 });
    expect(calls.after).toBe(0);
  });
});
