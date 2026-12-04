// Kassenantrag — routes and filing against an in-memory MongoDB and the recording Bitrix stub
// (helpers/bitrix-stub.ts); the HTML→PDF engine and the offer's print data are stubbed. Invented data.
//  - switch off: every route 404, the public config has no flag (full composition, registerApi)
//  - photos (auth, mime, limits), chips (admin guard, propose dedupes, proposed ≠ confirmed)
//  - filing: exact Bitrix calls in order, idempotent, PDF failure releases the claim, a failed comment / task does not throw
//  - trigger (b): wrong stage 409, no offer 404, happy path, repeat → already
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { loadConfig } from "@oc/config";
import { buildApp } from "../src/app.js";
import { createToken } from "../src/platform/auth.js";
import { connectDb, disconnectDb } from "../src/platform/db.js";
import { BusinessConfig } from "../src/platform/business-config.js";
import { User } from "../src/platform/models.js";
import { BitrixClient, buildQS } from "../src/integrations/bitrix.js";
import { dealWrites } from "../src/integrations/bitrix-deal.js";
import { registerAdmin } from "../src/modules/admin/index.js";
import { registerKassenantrag, type KassenantragService } from "../src/modules/kassenantrag/index.js";
import { registerApi } from "../src/compose.js";
import { BitrixStub, type Handler } from "./helpers/bitrix-stub.js";

const SECRET = "kassenantrag-test-secret-0123456789";
const KEY = "ext-test-key";
let mongod: MongoMemoryServer, app: FastifyInstance, stub: BitrixStub, service: KassenantragService;
const NOW = new Date("2026-12-04T10:00:00Z"); // a Friday → deadline Monday 17:00

const state = { stage: "C38:UC_ON3GS1", magic: "https://plan.example/p/1", commentFails: false, taskFails: false, pdfFails: false };
const H: Record<string, Handler> = {
  "crm.deal.get": (p) => (p.get("id") === "404" ? { error: "", error_description: "Not found" }
    : { result: { ID: p.get("id"), STAGE_ID: state.stage, UF_CRM_1789651509769: "", UF_CRM_1781085449077: state.magic } }),
  "crm.timeline.comment.add": () => (state.commentFails ? { __status: 400, body: { error: "ACCESS_DENIED", error_description: "Access denied" } } : { result: 777 }),
  "tasks.task.add": () => (state.taskFails ? { __status: 400, body: { error: "ACCESS_DENIED", error_description: "no task scope" } } : { result: { task: { id: "9911" } } }),
};
const PDF = Buffer.from("%PDF-1.4\n% Antragsmappe stub\n%%EOF\n");
const htmls: string[] = [];

const tok = (email: string) => ({ authorization: `Bearer ${createToken(email, SECRET)}` });
const USER = tok("ap@example.test"), ADMIN = tok("admin@example.test");
const calls = () => stub.take("v2").map((c) => ({ http: c.http, method: c.method, params: c.params }));
const sent = (http: string, method: string, params: Record<string, unknown>) => ({ http, method, params: buildQS(params) });
const db = () => mongoose.connection.db!;

const PAYLOAD = (ka?: Record<string, unknown>) => ({
  activeOffer: "bu", auftragId: "4711",
  Kundendaten: {
    salutation: "Frau", firstName: "Erika", lastName: "Muster", street: "Musterweg 1", postalCode: "95028", city: "Hof", payer: "Kassenkunde",
    kassenkundeName: "BARMER", kk_geburtsdatum: "1940-02-03", kk_versichertennr: "A123456789", pflegegrad: "3", wohnsituation: "Eigentum",
    emc2_contact: "", ansprechpartner: "ap@example.test",
  },
  duschwanne: { chosenTrayProductId: "DW011", traySize: "80 x 170 x 2.6 cm", workTasks: ["remove_tub", "install_tray"] },
  ...(ka ? { kassenantrag: ka } : {}),
});

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  const cfg = loadConfig({ NODE_ENV: "test", LOG_LEVEL: "silent", MONGODB_URI: mongod.getUri(), MONGODB_DB: "t", AUTH_SECRET: SECRET });
  await connectDb(cfg, { info: () => {} });
  await User.create({ email: "ap@example.test", name: "Test Berater", role: "user", active: true, passwordHash: "x" });
  await User.create({ email: "admin@example.test", name: "Admin", role: "admin", active: true, passwordHash: "x" });
  stub = new BitrixStub(H);
  await stub.start();
  const bx = new BitrixClient({ baseUrl: stub.base("v2"), minGapMs: 0, retries: 0, retryDelayMs: 1, logFailure: async () => {} });
  const deals = dealWrites(bx, { offerLinkBase: "https://oc.example.test" });
  app = await buildApp(cfg, {
    register: async (a) => {
      await registerAdmin(a, { businessConfig: new BusinessConfig(async () => []), authSecret: SECRET, secureCookie: false });
      service = await registerKassenantrag(a, {
        bx, deals, companyName: "EmC2", responsibleId: 2586, externalApiKey: KEY, now: () => NOW,
        log: { warn: () => {}, error: () => {}, info: () => {} },
        renderData: async () => ({ data: { PrimaryServiceLines: [{ ServiceLine: "- Entfernen und Entsorgen der Badewanne inkl. Befliesung" }, { ServiceLine: "- Einbau der Duschwanne" }], MaterialsLines: [{ MaterialLine: "DUSCHWANNE", IsSub: true }, { MaterialLine: "Haltegriff 60 cm" }] } }),
        pdf: { htmlToPdf: async (html: string) => { htmls.push(html); if (state.pdfFails) throw new Error("PDF engine error: HTTP 503"); return PDF; } },
      });
    },
  });
}, 120000);
afterAll(async () => { await app?.close(); await stub?.stop(); await disconnectDb(); await mongod?.stop(); });
beforeEach(async () => {
  Object.assign(state, { stage: "C38:UC_ON3GS1", magic: "https://plan.example/p/1", commentFails: false, taskFails: false, pdfFails: false });
  htmls.length = 0;
  stub.take("v2");
  for (const c of ["kassenantraege", "kassenantrag_files", "offers", "appconfigs"]) await db().collection(c).deleteMany({});
});

// ---------------- switch off / on (full composition) ----------------
describe("feature switch", () => {
  const build = async (on: boolean) => {
    const cfg = loadConfig({ NODE_ENV: "test", LOG_LEVEL: "silent", MONGODB_URI: mongod.getUri(), MONGODB_DB: "t", AUTH_SECRET: SECRET, EXTERNAL_API_KEY: KEY, ...(on ? { KASSENANTRAG: "on" } : {}) });
    return buildApp(cfg, { register: (a) => registerApi(a, { cfg, pdfEngine: { docxToPdf: async () => PDF, htmlToPdf: async () => PDF } }) });
  };
  it("off: every route 404, the public config has no KASSENANTRAG key", async () => {
    const off = await build(false);
    try {
      for (const [method, url, headers] of [["GET", "/api/pflegekassen", USER], ["GET", "/api/kassenantrag/chips", USER], ["POST", "/api/kassenantrag/chips/propose", USER],
        ["GET", "/api/kassenantrag/admin/chips", ADMIN], ["PUT", "/api/kassenantrag/admin/chips", ADMIN], ["POST", "/api/kassenantrag/files", USER], ["GET", "/api/kassenantrag/files/" + "a".repeat(24), USER],
        ["POST", `/api/external/kassenantrag/deal/4711?apiKey=${KEY}`, {}], ["GET", `/api/external/kassenantrag/deal/4711?apiKey=${KEY}`, {}]] as const) {
        const r = await off.inject({ method, url, headers, payload: method === "GET" ? undefined : {} });
        expect(r.statusCode, `${method} ${url}`).toBe(404);
      }
      const pub = await off.inject({ url: "/admin/api/config/public", headers: USER });
      expect(pub.json()).not.toHaveProperty("KASSENANTRAG");
    } finally { await off.close(); }
  });
  it("on: the public config says KASSENANTRAG: true and the list answers", async () => {
    const on = await build(true);
    try {
      expect((await on.inject({ url: "/admin/api/config/public", headers: USER })).json().KASSENANTRAG).toBe(true);
      const r = await on.inject({ url: "/api/pflegekassen", headers: USER });
      expect(r.statusCode).toBe(200);
      expect(r.json().kassen).toHaveLength(29);
    } finally { await on.close(); }
  });
  it("config: KASSENANTRAG only „on“ counts; the responsible id must be a number", () => {
    const base = { NODE_ENV: "test", MONGODB_URI: "mongodb://127.0.0.1:27018" };
    expect(loadConfig({ ...base, KASSENANTRAG: "ON " }).KASSENANTRAG).toBe(true);
    expect(loadConfig({ ...base, KASSENANTRAG: "1" }).KASSENANTRAG).toBe(false);
    expect(loadConfig(base).KASSENANTRAG).toBe(false);
    expect(loadConfig({ ...base, KASSENANTRAG_TASK_RESPONSIBLE: "2586" }).KASSENANTRAG_TASK_RESPONSIBLE).toBe(2586);
    expect(loadConfig(base).KASSENANTRAG_TASK_RESPONSIBLE).toBeUndefined();
    expect(() => loadConfig({ ...base, KASSENANTRAG_TASK_RESPONSIBLE: "HP" })).toThrow(/KASSENANTRAG_TASK_RESPONSIBLE/);
  });
});

// ---------------- list, chips ----------------
describe("Pflegekassen and chips", () => {
  it("the list needs a login", async () => {
    expect((await app.inject({ url: "/api/pflegekassen" })).statusCode).toBe(401);
    expect((await app.inject({ url: "/api/pflegekassen", headers: USER })).json().kassen[0].id).toBe("aok-plus");
  });
  it("confirmed chips start with the nine defaults; a proposed chip is not offered until confirmed", async () => {
    expect((await app.inject({ url: "/api/kassenantrag/chips", headers: USER })).json().chips).toHaveLength(9);
    const p = await app.inject({ method: "POST", url: "/api/kassenantrag/chips/propose", headers: USER, payload: { text: "  Kniet schlecht  " } });
    expect(p.json()).toEqual({ ok: true, added: true });
    expect((await app.inject({ url: "/api/kassenantrag/chips", headers: USER })).json().chips).not.toContain("Kniet schlecht");
    expect((await app.inject({ url: "/api/kassenantrag/admin/chips", headers: ADMIN })).json().proposed).toEqual(["Kniet schlecht"]);
  });
  it("propose dedupes case-insensitively against both lists; > 60 characters → 400; at most 60 wait", async () => {
    await app.inject({ method: "POST", url: "/api/kassenantrag/chips/propose", headers: USER, payload: { text: "Kniet schlecht" } });
    for (const text of ["KNIET SCHLECHT", "toilette zu niedrig"]) {
      expect((await app.inject({ method: "POST", url: "/api/kassenantrag/chips/propose", headers: USER, payload: { text } })).json()).toEqual({ ok: true, added: false });
    }
    expect((await app.inject({ method: "POST", url: "/api/kassenantrag/chips/propose", headers: USER, payload: { text: "x".repeat(61) } })).statusCode).toBe(400);
    await db().collection("appconfigs").updateOne({ key: "KASSENANTRAG_CHIPS" }, { $set: { value: { confirmed: ["A"], proposed: Array.from({ length: 60 }, (_, i) => `P${i}`) } } });
    expect((await app.inject({ method: "POST", url: "/api/kassenantrag/chips/propose", headers: USER, payload: { text: "Neu" } })).json().added).toBe(false);
  });
  it("admin guard: a user gets 403 on read and write; the admin replaces both lists (confirm = move, remove = leave out)", async () => {
    expect((await app.inject({ url: "/api/kassenantrag/admin/chips", headers: USER })).statusCode).toBe(403);
    expect((await app.inject({ method: "PUT", url: "/api/kassenantrag/admin/chips", headers: USER, payload: { confirmed: [], proposed: [] } })).statusCode).toBe(403);
    await app.inject({ method: "POST", url: "/api/kassenantrag/chips/propose", headers: USER, payload: { text: "Kniet schlecht" } });
    const r = await app.inject({ method: "PUT", url: "/api/kassenantrag/admin/chips", headers: ADMIN, payload: { confirmed: ["Toilette zu niedrig", " Kniet schlecht", "toilette zu niedrig"], proposed: ["kniet schlecht", "Noch offen"] } });
    expect(r.json()).toEqual({ confirmed: ["Toilette zu niedrig", "Kniet schlecht"], proposed: ["Noch offen"] });
    expect((await app.inject({ url: "/api/kassenantrag/chips", headers: USER })).json().chips).toEqual(["Toilette zu niedrig", "Kniet schlecht"]);
    expect((await app.inject({ method: "PUT", url: "/api/kassenantrag/admin/chips", headers: ADMIN, payload: { confirmed: [""], proposed: [] } })).statusCode).toBe(400);
  });
});

// ---------------- photos ----------------
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 1)]);
const upload = (over: Record<string, unknown> = {}, headers: Record<string, string> = USER) =>
  app.inject({ method: "POST", url: "/api/kassenantrag/files", headers, payload: { key: "4711", name: "bad.jpg", mime: "image/jpeg", base64: JPEG.toString("base64"), ...over } });

describe("photos", () => {
  it("upload, list, fetch, delete; never without a login", async () => {
    expect((await upload({}, {})).statusCode).toBe(401);
    const r = await upload({ base64: `data:image/jpeg;base64,${JPEG.toString("base64")}` });
    expect(r.statusCode).toBe(201);
    const f = r.json();
    expect(f).toMatchObject({ name: "bad.jpg", mime: "image/jpeg", size: JPEG.length });
    expect((await app.inject({ url: "/api/kassenantrag/files?key=4711", headers: USER })).json().files.map((x: any) => x.id)).toEqual([f.id]);
    expect((await app.inject({ url: `/api/kassenantrag/files/${f.id}` })).statusCode).toBe(401);
    const g = await app.inject({ url: `/api/kassenantrag/files/${f.id}`, headers: USER });
    expect(g.statusCode).toBe(200);
    expect(g.headers["content-type"]).toBe("image/jpeg");
    expect(g.rawPayload.equals(JPEG)).toBe(true);
    expect((await app.inject({ method: "DELETE", url: `/api/kassenantrag/files/${f.id}`, headers: USER })).json()).toEqual({ ok: true });
    expect((await app.inject({ url: `/api/kassenantrag/files/${f.id}`, headers: USER })).statusCode).toBe(404);
    expect((await app.inject({ method: "DELETE", url: "/api/kassenantrag/files/nope", headers: USER })).statusCode).toBe(404);
  });
  it("mime: only JPEG/PNG, and the content must match", async () => {
    expect((await upload({ mime: "application/pdf" })).json().error.code).toBe("KASSENANTRAG_FILE_INVALID");
    expect((await upload({ mime: "image/png" })).json().error.code).toBe("KASSENANTRAG_FILE_INVALID");
    expect((await upload({ base64: Buffer.from("%PDF-1.4").toString("base64") })).statusCode).toBe(400);
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(10)]);
    expect((await upload({ mime: "image/png", name: "a.png", base64: png.toString("base64") })).statusCode).toBe(201);
    expect((await upload({ key: "not a key" })).statusCode).toBe(400);
  });
  it("limits: 8 MB per file (413), 4 files per key (409)", async () => {
    const big = Buffer.concat([JPEG, Buffer.alloc(8 * 1024 * 1024)]);
    const r = await upload({ base64: big.toString("base64") });
    expect(r.statusCode).toBe(413);
    expect(r.json().error.code).toBe("KASSENANTRAG_FILE_TOO_LARGE");
    for (let i = 0; i < 4; i++) expect((await upload({ key: "t-" + "0".repeat(24) })).statusCode).toBe(201);
    const fifth = await upload({ key: "t-" + "0".repeat(24) });
    expect(fifth.statusCode).toBe(409);
    expect(fifth.json().error.code).toBe("KASSENANTRAG_FILE_LIMIT");
    expect((await upload({ key: "4712" })).statusCode).toBe(201); // another offer
  });
});

// ---------------- filing ----------------
const DEADLINE = "2026-12-07T17:00:00+01:00";
const file = (payload: any, trigger: "signing" | "stage" = "signing", dealId = "4711") =>
  service.fileKassenantrag({ dealId, offerNumber: "ANG2026-1204-110000", payload, trigger, by: "ap@example.test" });

describe("filing", () => {
  it("once: deal read → comment with the Antragsmappe → task (override responsible, auditors [6, 2586], deal link, deadline); record stored", async () => {
    const photo = await upload();
    const r = await file(PAYLOAD({ on: true, hard: ["In die Wanne einsteigen"], entryBeforeCm: "55", consent: true, files: [{ id: photo.json().id, name: "bad.jpg" }], helper: "pflegedienst", existing: ["nichts"] }));
    expect(r).toEqual({ ok: true, already: false, status: "filed", gaps: [], taskId: "9911", commentId: "777" });
    const c = calls();
    expect(c.map((x) => x.method)).toEqual(["crm.deal.get", "crm.timeline.comment.add", "tasks.task.add"]);
    expect(c[0]).toEqual(sent("GET", "crm.deal.get", { id: 4711 }));
    expect(c[1]).toEqual(sent("POST", "crm.timeline.comment.add", { fields: {
      ENTITY_ID: 4711, ENTITY_TYPE: "deal",
      COMMENT: "Konfigurator: Unterlagen für den Antrag an die BARMER liegen bereit (ANG2026-1204-110000). Vollständig. Der Antrag wurde NICHT an die Kasse gesendet – das Büro prüft und versendet.",
      FILES: [["Antragsmappe_ANG2026-1204-110000.pdf", PDF.toString("base64")]],
    } }));
    const task = new URLSearchParams(c[2]!.params);
    expect(task.get("fields[TITLE]")).toBe("Antrag Pflegekasse: Muster Erika (BARMER) – ANG2026-1204-110000");
    expect(task.get("fields[RESPONSIBLE_ID]")).toBe("2586");
    expect([task.get("fields[AUDITORS][0]"), task.get("fields[AUDITORS][1]")]).toEqual(["6", "2586"]);
    expect(task.get("fields[UF_CRM_TASK][0]")).toBe("D_4711");
    expect(task.get("fields[DEADLINE]")).toBe(DEADLINE);
    const desc = task.get("fields[DESCRIPTION]")!;
    expect(desc).toContain("Stand: Vollständig.");
    expect(desc).toContain("E-Mail: service@barmer.de");
    expect(desc).toContain("Bestandsplan (magicplan): https://plan.example/p/1");
    expect(desc).toContain("Unterschriebene Unterlagen: in der Notiz „Alle Dokumente unterschrieben“");
    expect(htmls[0]).toContain("data:image/jpeg;base64,");
    expect(htmls[0]).toContain("i. A. Test Berater");
    expect(htmls[0]).toContain("Hilfe beim Waschen heute: Pflegedienst");
    // the reason built from the answers (owner 2026-12-03) — in the task's copy text and in the Mappe; no stock paragraph
    for (const t of [desc, htmls[0]!]) {
      expect(t).toContain("Im Bad befindet sich heute eine Badewanne; die Einstiegshöhe beträgt ca. 55 cm.");
      expect(t).toContain("Beim Waschen ist die Versicherte heute auf die Hilfe eines Pflegedienstes angewiesen. Die Maßnahme erleichtert die häusliche Pflege erheblich.");
      expect(t).toContain("Die Einstiegshöhe sinkt dabei von ca. 55 cm auf ca. 2,6 cm.");
      expect(t).not.toContain("Aufgrund der bestehenden körperlichen Einschränkungen");
    }
    const rec: any = await db().collection("kassenantraege").findOne({ _id: "4711" as any });
    expect(rec).toMatchObject({ dealId: "4711", offerNumber: "ANG2026-1204-110000", trigger: "signing", status: "filed", gaps: [], taskId: "9911", commentId: "777", by: "ap@example.test" });
  });

  it("without override the task goes to 248 (Controlling)", async () => {
    const bx = new BitrixClient({ baseUrl: stub.base("v2"), minGapMs: 0, retries: 0, retryDelayMs: 1, logFailure: async () => {} });
    const { kassenantragService } = await import("../src/modules/kassenantrag/filing.js");
    const s = kassenantragService({ bx, deals: dealWrites(bx, { offerLinkBase: "x" }), companyName: "EmC2", renderData: async () => ({ data: {} }), pdf: { htmlToPdf: async () => PDF }, log: { warn: () => {}, error: () => {} }, now: () => NOW });
    await s.fileKassenantrag({ dealId: "4800", offerNumber: "N1", payload: PAYLOAD(), trigger: "signing", by: "x" });
    expect(new URLSearchParams(calls().find((c) => c.method === "tasks.task.add")!.params).get("fields[RESPONSIBLE_ID]")).toBe("248");
  });

  it("twice: the second does nothing (no Bitrix call)", async () => {
    await file(PAYLOAD());
    calls();
    expect(await file(PAYLOAD(), "stage")).toEqual({ ok: true, already: true });
    expect(calls()).toEqual([]);
  });

  it("no card: the gaps go into comment, task and record", async () => {
    const r = await file(PAYLOAD());
    expect(r).toMatchObject({ status: "filed", gaps: ["Einstiegshöhe heute", "Angaben, was schwerfällt", "Angabe, wer heute hilft", "Angabe, was schon vorhanden ist", "Foto vom Bad"] });
    const c = calls();
    expect(new URLSearchParams(c[1]!.params).get("fields[COMMENT]")).toContain("Es fehlt: Einstiegshöhe heute, Angaben, was schwerfällt, Angabe, wer heute hilft");
  });

  it("PDF failure: throws, nothing filed in Bitrix, the claim is released so a later trigger can retry", async () => {
    state.pdfFails = true;
    await expect(file(PAYLOAD())).rejects.toThrow(/PDF engine error/);
    expect(calls().map((c) => c.method)).toEqual(["crm.deal.get"]);
    expect(await db().collection("kassenantraege").countDocuments({})).toBe(0);
    state.pdfFails = false;
    expect(await file(PAYLOAD())).toMatchObject({ already: false, status: "filed" });
  });

  it("a failed comment or task does not throw; the outcome is stored", async () => {
    state.commentFails = true;
    expect(await file(PAYLOAD())).toMatchObject({ status: "partial", commentId: null, taskId: "9911" });
    state.commentFails = false; state.taskFails = true;
    expect(await file(PAYLOAD(), "signing", "4712")).toMatchObject({ status: "partial", commentId: "777", taskId: null });
    const recs: any[] = await db().collection("kassenantraege").find({}).sort({ _id: 1 }).toArray();
    expect(recs.map((x) => [x._id, x.status, !!x.commentError, !!x.taskError])).toEqual([["4711", "partial", true, false], ["4712", "partial", false, true]]);
  });
});

// ---------------- trigger (b) ----------------
describe("photos after filing (owner 2026-11-30)", () => {
  const twoPhotos = async () => {
    const ids: string[] = [];
    for (const name of ["a.jpg", "b.jpg"]) ids.push((await upload({ key: "4711", name })).json().id);
    return ids;
  };
  it("stored in the deal → the Mappe's photos leave the app's database; another deal's photo stays", async () => {
    const ids = await twoPhotos();
    const other = (await upload({ key: "4999", name: "c.jpg" })).json().id;
    await file(PAYLOAD({ on: true, files: ids.map((id) => ({ id, name: "x.jpg" })) }));
    expect(htmls.at(-1)).toContain("data:image/jpeg;base64,"); // they are in the PDF
    const left = (await db().collection("kassenantrag_files").find({}).toArray()).map((x) => String(x._id));
    expect(left).toEqual([other]);
    expect((await db().collection("kassenantraege").findOne({ _id: "4711" as any }))?.photosDeleted).toBe(2);
  });
  it("the comment with the PDF failed → the photos stay (they exist nowhere else)", async () => {
    const ids = await twoPhotos();
    state.commentFails = true;
    await file(PAYLOAD({ on: true, files: ids.map((id) => ({ id, name: "x.jpg" })) }));
    state.commentFails = false;
    expect(await db().collection("kassenantrag_files").countDocuments({})).toBe(2);
  });
});

const ext = (dealId: string, method: "GET" | "POST" = "POST", key = KEY) =>
  app.inject({ method, url: `/api/external/kassenantrag/deal/${dealId}?apiKey=${key}`, ...(method === "POST" ? { headers: { "content-type": "application/x-www-form-urlencoded" }, payload: "document_id%5B%5D=crm&auth%5Bdomain%5D=x" } : {}) });
const storeOffer = (offerNumber: string, payload: any, createdAt: Date, offerType = "bu") =>
  db().collection("offers").insertOne({ offerNumber, offerType, payload: { ...payload, offerNumber }, createdAt, updatedAt: createdAt });

describe("trigger (b): the deal reached „[VI] Antrag an Kasse stellen“", () => {
  it("key required (header or ?apiKey); wrong key 401", async () => {
    expect((await app.inject({ method: "POST", url: "/api/external/kassenantrag/deal/4711" })).statusCode).toBe(401);
    expect((await ext("4711", "POST", "wrong-key-xx")).statusCode).toBe(401);
  });
  it("wrong stage → 409 with the stage, nothing created", async () => {
    state.stage = "C38:NEW";
    const r = await ext("4711");
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toMatchObject({ code: "KASSENANTRAG_WRONG_STAGE", stageId: "C38:NEW" });
    expect(await db().collection("kassenantraege").countDocuments({})).toBe(0);
  });
  it("unknown deal → 404", async () => expect((await ext("404")).json().error.code).toBe("DEAL_NOT_FOUND"));
  it("no Badumbau offer of a Kassenkunde → 404, nothing created", async () => {
    await storeOffer("SZ-1", { ...PAYLOAD(), Kundendaten: { ...PAYLOAD().Kundendaten, payer: "Selbstzahler" } }, new Date("2026-12-01"));
    await storeOffer("AH-1", { ...PAYLOAD(), activeOffer: "ah" }, new Date("2026-12-02"), "ah");
    const r = await ext("4711");
    expect(r.statusCode).toBe(404);
    expect(r.json().error).toMatchObject({ code: "KASSENANTRAG_NO_OFFER", message: "kein Badumbau-Angebot eines Kassenkunden zu diesem Auftrag" });
    expect(calls().map((c) => c.method)).toEqual(["crm.deal.get"]);
    expect(await db().collection("kassenantraege").countDocuments({})).toBe(0);
  });
  it("happy path: the NEWEST bu offer of a Kassenkunde, the deal read once, the stage sentence; repeat (GET too) → already", async () => {
    await storeOffer("ANG-OLD", PAYLOAD(), new Date("2026-11-01"));
    await storeOffer("ANG-NEW", PAYLOAD(), new Date("2026-11-20"));
    await storeOffer("SZ-NEWEST", { ...PAYLOAD(), Kundendaten: { ...PAYLOAD().Kundendaten, payer: "Selbstzahler" } }, new Date("2026-11-25"));
    const r = await ext("4711");
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ ok: true, taskId: "9911" });
    expect(r.json().gaps).toContain("Foto vom Bad");
    const c = calls();
    expect(c.map((x) => x.method)).toEqual(["crm.deal.get", "crm.timeline.comment.add", "tasks.task.add"]);
    const task = new URLSearchParams(c[2]!.params);
    expect(task.get("fields[TITLE]")).toBe("Antrag Pflegekasse: Muster Erika (BARMER) – ANG-NEW");
    expect(task.get("fields[DESCRIPTION]")).toContain("Unterschrift kam nicht über den Konfigurator. Verwendet wurde das neueste Badumbau-Angebot ANG-NEW – bitte prüfen, ob es das unterschriebene ist.");
    expect(task.get("fields[DESCRIPTION]")).toContain("Unterschriebene Unterlagen: der Scan im Auftrag");
    expect(await db().collection("kassenantraege").findOne({ _id: "4711" as any })).toMatchObject({ trigger: "stage", offerNumber: "ANG-NEW" });
    const again = await ext("4711", "GET");
    expect(again.json()).toEqual({ ok: true, already: true });
    expect(calls().map((x) => x.method)).toEqual(["crm.deal.get"]);
  });
  it("PDF failure → 502, a later call files", async () => {
    await storeOffer("ANG-1", PAYLOAD(), new Date("2026-11-20"));
    state.pdfFails = true;
    expect((await ext("4711")).json().error.code).toBe("KASSENANTRAG_PDF_FAILED");
    state.pdfFails = false;
    expect((await ext("4711")).json()).toMatchObject({ ok: true, taskId: "9911" });
  });
});
