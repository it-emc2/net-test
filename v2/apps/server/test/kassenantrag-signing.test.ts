// Kassenantrag trigger (a): a signature completes (KASSENANTRAG = on). Through the real routes
// (hand-over, customer signing, completion) with the harness of deal-variants-signing.test.ts:
// in-memory MongoDB, SMTP sink, the recording Bitrix stub. Today's completion stays as it is;
// after it, a Badumbau of a Kassenkunde with the Abtretung files the Antragsmappe and the task.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MongoMemoryServer } from "mongodb-memory-server";
import { EJSON } from "bson";
import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { loadConfig } from "@oc/config";
import { buildApp } from "../src/app.js";
import { hashPassword } from "../src/platform/auth.js";
import { connectDb, disconnectDb } from "../src/platform/db.js";
import { registerApi } from "../src/compose.js";
import { BitrixStub, type RecordedCall } from "./helpers/bitrix-stub.js";
import { BITRIX_HANDLERS } from "./helpers/bitrix-fixtures.js";
import { SmtpSink } from "./helpers/smtp-sink.js";
// @ts-expect-error plain JS helper
import { fakePdf } from "./helpers/fake-pdf.mjs";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const fx = (p: string) => JSON.parse(readFileSync(ROOT + "tests/golden/fixtures/" + p, "utf8"));
const SECRET = "contract-test-secret-0123456789abcdef";
const USER = { email: "contract@test.local", password: "contract-pass" };
let mongod: MongoMemoryServer, v2: FastifyInstance, token = "";
let failMappe = false;
const bx = new BitrixStub({
  ...BITRIX_HANDLERS,
  "crm.deal.get": (p, app) => (/^97\d\d$/.test(p.get("id") ?? "") ? { result: { ID: p.get("id"), STAGE_ID: "C38:NEW", OPPORTUNITY: "1", CURRENCY_ID: "EUR", UF_CRM_1789651509769: "https://plan.example/m/1" } } : BITRIX_HANDLERS["crm.deal.get"]!(p, app)),
  "crm.deal.update": () => ({ result: true }),
  "tasks.task.add": () => ({ result: { task: { id: 4242 } } }),
  // U-172: the Mappe also goes to the webhook user's Drive for the task
  profile: () => ({ result: { ID: "1" } }),
  "disk.storage.getlist": () => ({ result: [{ ID: "11", ENTITY_TYPE: "user", ENTITY_ID: "1" }] }),
  "disk.storage.getchildren": () => ({ result: [{ ID: "21", NAME: "Konfigurator – Antragsmappen", TYPE: "folder" }] }),
  "disk.folder.uploadfile": () => ({ result: { ID: 31 } }),
});
/** the calls without the Drive upload (its own test: kassenantrag-task-attachment.test.ts) */
const withoutDrive = (calls: RecordedCall[]) => calls.filter((c) => c.method !== "profile" && !c.method.startsWith("disk."));
const smtp = new SmtpSink();

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  await bx.start(); await smtp.start(0);
  const client = new mongoose.mongo.MongoClient(uri); await client.connect();
  const db = client.db("KonfiguratorDB");
  await db.collection("Products").insertMany(fx("docs/products.json"));
  await db.collection("Services").insertMany(fx("catalog/services.json").map((s: any) => ({ ...s, createdAt: new Date(s.createdAt), updatedAt: new Date(s.updatedAt) })));
  await db.collection("appconfigs").insertMany(Object.entries(fx("pricing/config.json")).map(([key, value]) => ({ key, value })));
  await db.collection("users").insertOne({ email: USER.email, name: "Contract", passwordHash: hashPassword(USER.password), role: "admin", active: true });
  const vigor = fx("docs/vigor-products.json");
  if (vigor.length) await client.db("vigor").collection("products").insertMany(vigor);
  await client.close();
  const cfg = loadConfig({
    NODE_ENV: "test", LOG_LEVEL: "silent", MONGODB_URI: uri, MONGODB_DB: "KonfiguratorDB", AUTH_SECRET: SECRET,
    BITRIX_WEBHOOK_BASE: bx.base("v2"), BITRIX_MIN_GAP_MS: "0", PLANNING_API_BASE_URL: bx.planningBase("v2"), OFFER_LINK_BASE: "http://oc.test",
    SMTP_HOST: "127.0.0.1", SMTP_SEND_PORT: String(smtp.port), SMTP_PORT: String(smtp.port), SMTP_EMAIL: "angebote@test.local", SMTP_PASS: "smtp-test-pass",
    PUBLIC_BASE_URL: "http://oc.test", KASSENANTRAG: "on", KASSENANTRAG_TASK_RESPONSIBLE: "2586",
  });
  await connectDb(cfg, { info: () => {} });
  v2 = await buildApp(cfg, { register: (a) => registerApi(a, { cfg, mailTls: { rejectUnauthorized: false }, pdfEngine: {
    docxToPdf: async () => Buffer.from("%PDF-1.4\n%%EOF\n"),
    htmlToPdf: async (html: string) => { if (failMappe && html.includes("Nachweisblatt")) throw new Error("PDF engine error: HTTP 503"); return fakePdf(html); },
  } }) });
  token = (await v2.inject({ method: "POST", url: "/api/auth/login", headers: { "content-type": "application/json" }, payload: USER })).json().token;
  const { migrateOfferSendIndexes } = await import("../src/modules/sends/store.js"); await migrateOfferSendIndexes();
  const { migrateDealDraftIndexes } = await import("../src/modules/deal-drafts/store.js"); await migrateDealDraftIndexes();
}, 180000);
afterAll(async () => { await v2?.close(); await disconnectDb(); await mongod?.stop(); await bx.stop(); await smtp.stop(); });

const offers = EJSON.parse(readFileSync(ROOT + "tests/golden/fixtures/docs-db/offers.json", "utf8")) as any[];
const byNo = (n: string) => JSON.parse(JSON.stringify(offers.find((o) => o.offerNumber === n).payload));
const SZ = byNo("ANG2026-1103-134214"), KASSE = byNo("ANG2026-1104-093242");
const AH_KASSE = (() => {
  const p = JSON.parse(JSON.stringify((fx("ah/payloads.json") as any[]).find((x) => x.payload.Kundendaten?.payer !== "Selbstzahler")?.payload ?? null));
  return p;
})();
const PNG = "data:image/png;base64,iVBORw0KGgo=";
// owner 2026-12-03: the server refuses a Versichertennummer that is not 1 letter + 9 digits (signing/insured.ts)
const FILL = { kk_versichertennr: "K123456789", kassenkundeName: "AOK", geburtsdatum: "01.01.1940", phone: "0170", pflegegrad: "2", kk_pflegegradSeit: "2023", kk_krankenkasseAdresse: "Hof", street: "Weg 1", postalCode: "95028", city: "Hof", firstName: "Erika", lastName: "Muster" };
const db = () => mongoose.connection.db!;
const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));
const call = async (method: string, url: string, body?: unknown) => {
  const r = await v2.inject({ method: method as any, url, headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) }, payload: body as any });
  let j: any = null; try { j = r.json(); } catch { /* */ }
  return { status: r.statusCode, body: j };
};
const rand = () => Math.random().toString(36).slice(2, 10);
async function handOver(dealId: string, nr: string, payload: any) {
  const r = await call("POST", "/api/signing", { payload: { ...payload, offerNumber: nr }, offerNumber: nr, offerType: String(payload.activeOffer || "bu"), dealId, sendEmail: false, sendId: `sig-${nr}-${rand()}` });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.token as string;
}
const bodyFor = (key: string, fill: Record<string, string> = FILL) => key === "angebot" ? { signatureImage: PNG, extraFields: { paymentTermIdx: 0 } } : key === "zusatzblatt" ? { signatureImage: PNG } : { signatureImage: PNG, editedFields: fill };
async function signAll(tok: string, fill: Record<string, string> = FILL): Promise<{ calls: RecordedCall[]; last: any; keys: string[] }> {
  const keys: string[] = (await call("GET", `/api/signing/${tok}`)).body.documents.map((d: any) => d.key);
  for (const k of keys.slice(0, -1)) expect((await call("POST", `/api/signing/${tok}/documents/${k}`, bodyFor(k, fill))).status).toBe(200);
  await wait(); bx.take("v2");
  const k = keys[keys.length - 1]!;
  const last = await call("POST", `/api/signing/${tok}/documents/${k}`, bodyFor(k, fill));
  await wait();
  return { calls: bx.take("v2"), last, keys };
}
const fieldsOf = (c: RecordedCall) => {
  const f: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(c.params)) { const m = /^fields\[([^\]]+)\](.*)$/.exec(k); if (m) f[m[1]! + m[2]!] = v; }
  return f;
};
const record = (dealId: string) => db().collection("kassenantraege").findOne({ _id: dealId as any });

describe("trigger (a): signature complete", () => {
  it("Badumbau + Kassenkunde + Abtretung, no card: today's completion unchanged, then deal read → Antragsmappe → task", async () => {
    const DEAL = "9701";
    const { calls: all, last, keys } = await signAll(await handOver(DEAL, "KA-1", KASSE));
    expect(all.map((c) => c.method)).toContain("disk.folder.uploadfile");
    const calls = withoutDrive(all);
    expect(keys).toContain("abtretung");
    expect(last.status).toBe(200);
    expect(last.body).toMatchObject({ completed: true });
    const methods = calls.map((c) => c.method);
    expect(methods.slice(-3)).toEqual(["crm.deal.get", "crm.timeline.comment.add", "tasks.task.add"]);
    expect(methods.indexOf("crm.item.update")).toBeLessThan(methods.length - 3); // after today's deal move
    const note = fieldsOf(calls[calls.length - 2]!);
    expect(note.COMMENT).toMatch(/^Konfigurator: Unterlagen für den Antrag an die .+ liegen bereit \(KA-1\)\. Es fehlt: .*Angaben, was schwerfällt.*Der Antrag wurde NICHT an die Kasse gesendet – das Büro prüft und versendet\.$/);
    expect(new URLSearchParams(calls[calls.length - 2]!.params).get("fields[FILES][0][0]")).toBe("Antragsmappe_KA-1.pdf");
    const tp = new URLSearchParams(calls[calls.length - 1]!.params);
    expect(tp.get("fields[RESPONSIBLE_ID]")).toBe("2586");
    expect(tp.get("fields[UF_CRM_TASK][0]")).toBe(`D_${DEAL}`);
    expect([tp.get("fields[AUDITORS][0]"), tp.get("fields[AUDITORS][1]")]).toEqual(["6", "2586"]);
    expect(tp.get("fields[DEADLINE]")).toMatch(/^\d{4}-\d{2}-\d{2}T17:00:00\+0[12]:00$/);
    expect(tp.get("fields[DESCRIPTION]")).toContain("Bestandsplan (magicplan): https://plan.example/m/1");
    expect(tp.get("fields[UF_TASK_WEBDAV_FILES][0]")).toBe("n31");
    expect(await record(DEAL)).toMatchObject({ trigger: "signing", offerNumber: "KA-1", status: "filed", taskId: "4242", taskFiles: ["31"] });
  });

  it("with a card: its answers are used (fewer gaps)", async () => {
    const DEAL = "9702";
    const withCard = { ...KASSE, kassenantrag: { on: true, hard: ["In die Wanne einsteigen"], entryBeforeCm: "55", consent: true, files: [], helper: "angehoerige", existing: ["nichts"] } };
    await signAll(await handOver(DEAL, "KA-2", withCard));
    const rec: any = await record(DEAL);
    expect(rec.status).toBe("filed");
    expect(rec.gaps).not.toContain("Angaben, was schwerfällt");
    expect(rec.gaps).not.toContain("Einstiegshöhe heute");
    expect(rec.gaps).not.toContain("Angabe, wer heute hilft");
    expect(rec.gaps).toContain("Foto vom Bad");
  });

  it("Selbstzahler: nothing (no deal read, no note, no task, no record)", async () => {
    const DEAL = "9703";
    const { calls } = await signAll(await handOver(DEAL, "KA-3", SZ));
    expect(calls.map((c) => c.method)).not.toContain("tasks.task.add");
    expect(calls.filter((c) => c.method === "crm.timeline.comment.add").map((c) => fieldsOf(c).COMMENT).some((t) => /Konfigurator: Unterlagen/.test(t ?? ""))).toBe(false);
    expect(await record(DEAL)).toBeNull();
  });

  it("Kassenkunde without the Abtretung, and another offer type (AH): nothing", async () => {
    const noAbtretung = { ...KASSE, docSelection: { ...KASSE.docSelection, abtretung: false } };
    const a = await signAll(await handOver("9704", "KA-4", noAbtretung));
    expect(a.keys).not.toContain("abtretung");
    expect(a.calls.map((c) => c.method)).not.toContain("tasks.task.add");
    expect(await record("9704")).toBeNull();
    if (AH_KASSE) {
      const b = await signAll(await handOver("9705", "KA-5", AH_KASSE));
      expect(b.calls.map((c) => c.method)).not.toContain("tasks.task.add");
      expect(await record("9705")).toBeNull();
    }
  });

  it("a failing Antragsmappe never changes the signing answer; the claim is released", async () => {
    failMappe = true;
    try {
      const { last } = await signAll(await handOver("9706", "KA-6", KASSE));
      expect(last.status).toBe(200);
      expect(last.body).toMatchObject({ completed: true });
      expect(await record("9706")).toBeNull();
    } finally { failMappe = false; }
  });
});

describe("test run 2026-12-02: birth date / KVNR / Pflegegrad seit typed on the signing form (owner 2026-12-03)", () => {
  it("typed only on the signed Vollmacht / Abtretung: the Antragsmappe and the task have them, normalised", async () => {
    const DEAL = "9707";
    const kasse = { ...KASSE, Kundendaten: { ...KASSE.Kundendaten, kk_geburtsdatum: "", kk_versichertennr: "", salutation: "Herr" } };
    const { calls } = await signAll(await handOver(DEAL, "KA-7", kasse),{ ...FILL, geburtsdatum: "12122000", kk_versichertennr: "a 123 456 789", kk_pflegegradSeit: "2024-06" });
    const rec: any = await record(DEAL);
    expect(rec.status).toBe("filed");
    expect(rec.gaps).not.toContain("Geburtsdatum");
    expect(rec.gaps).not.toContain("Versichertennummer");
    const desc = new URLSearchParams(calls[calls.length - 1]!.params).get("fields[DESCRIPTION]")!;
    expect(desc).toContain("geb. 12.12.2000, versichert bei Ihnen unter der Versichertennummer A123456789");
    expect(desc).toContain("im Auftrag unseres Kunden ");
    expect(desc).not.toContain("[Geburtsdatum fehlt]");
    const sr: any = await db().collection("signingrequests").findOne({ offerNumber: "KA-7" });
    const v = sr.documents.find((d: any) => d.key === "vollmacht");
    expect(v.editedFields).toMatchObject({ geburtsdatum: "12.12.2000", kk_versichertennr: "A123456789" }); // stored normalised
    expect(sr.documents.find((d: any) => d.key === "abtretung").editedFields.kk_pflegegradSeit).toBe("06/2024");
  });

  it("invalid values are refused with the German message; nothing is signed", async () => {
    const tok = await handOver("9708", "KA-8", KASSE);
    const kvnr = await call("POST", `/api/signing/${tok}/documents/vollmacht`, bodyFor("vollmacht", { ...FILL, kk_versichertennr: "K1" }));
    expect(kvnr.status).toBe(400);
    expect(kvnr.body.error.message).toBe("Die Versichertennummer besteht aus einem Buchstaben und 9 Ziffern (z. B. A123456789).");
    const born = await call("POST", `/api/signing/${tok}/documents/vollmacht`, bodyFor("vollmacht", { ...FILL, geburtsdatum: "31.02.1940" }));
    expect(born.status).toBe(400);
    expect(born.body.error.message).toBe("Bitte ein gültiges Geburtsdatum eingeben (TT.MM.JJJJ).");
    // „Pflegegrad seit“ is not on the Vollmacht: a future one stored in the offer does not stop it …
    expect((await call("POST", `/api/signing/${tok}/documents/vollmacht`, bodyFor("vollmacht", FILL))).status).toBe(200);
    // … but on the Abtretung it does
    const since = await call("POST", `/api/signing/${tok}/documents/abtretung`, bodyFor("abtretung", { ...FILL, kk_pflegegradSeit: "2028-11" }));
    expect(since.status).toBe(400);
    expect(since.body.error.message).toBe("„Pflegegrad seit“ darf nicht in der Zukunft liegen.");
    const sr: any = await db().collection("signingrequests").findOne({ offerNumber: "KA-8" });
    expect(sr.documents.find((d: any) => d.key === "abtretung").status).toBe("pending");
  });

  it("the Vollmacht / Abtretung print a stored birth date TT.MM.JJJJ and „Pflegegrad seit“ MM/JJJJ (stored data unchanged)", async () => {
    const kasse = { ...KASSE, Kundendaten: { ...KASSE.Kundendaten, kk_geburtsdatum: "2000-12-12", kk_pflegegradSeit: "2024-06" } };
    const tok = await handOver("9709", "KA-9", kasse);
    const html = async (key: string) => (await v2.inject({ method: "GET", url: `/api/signing/${tok}/documents/${key}/html` })).body;
    const v = await html("vollmacht");
    expect(v).toContain("12.12.2000");
    expect(v).not.toContain("2000-12-12");
    const a = await html("abtretung");
    expect(a).toContain("06/2024");
    expect(a).not.toContain("2024-06");
    const sr: any = await db().collection("signingrequests").findOne({ offerNumber: "KA-9" });
    expect(sr.prefill.geburtsdatum).toBe("2000-12-12");
    expect(sr.payloadSnapshot.Kundendaten.kk_pflegegradSeit).toBe("2024-06");
  });
});
