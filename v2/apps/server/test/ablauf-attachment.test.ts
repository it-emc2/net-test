// U-175 (owner work order 2026-12-11): the sheet „Ablauf des Badumbaus“ goes with every Badumbau
// offer mail as „Ablauf des Badumbaus.pdf“, unless taken out (`excludePreset` holds `ablauf_bu`);
// never with other offer types; a missing file never fails the send (warning only); the send record
// lists it like the other presets. Harness as deal-variants-send.test.ts: in-memory MongoDB, SMTP
// sink, Bitrix stub — nothing leaves the machine. The assets folder is a temp copy (ASSETS_DIR).
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
import { ABLAUF_ID, ABLAUF_NAME, getAblaufAttachment } from "../src/modules/email/builders.js";
import { BitrixStub } from "./helpers/bitrix-stub.js";
import { BITRIX_HANDLERS } from "./helpers/bitrix-fixtures.js";
import { SmtpSink } from "./helpers/smtp-sink.js";
// @ts-expect-error plain JS helper
import { fakePdf } from "./helpers/fake-pdf.mjs";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const fx = (p: string) => JSON.parse(readFileSync(ROOT + "tests/golden/fixtures/" + p, "utf8"));
const SHEET = ROOT + "src/public/assets/Email/ablauf-badumbau.pdf"; // the file the image ships
const SECRET = "contract-test-secret-0123456789abcdef";
const USER = { email: "contract@test.local", password: "contract-pass" };
const MAIL = { SMTP_EMAIL: "angebote@test.local", SMTP_PASS: "smtp-test-pass", SMTP_REPLY_TO: "service@test.local", PUBLIC_BASE_URL: "http://oc.test" };
const ASSETS = mkdtempSync(join(tmpdir(), "oc-ablauf-assets-"));
mkdirSync(join(ASSETS, "Email"));
copyFileSync(SHEET, join(ASSETS, "Email", "ablauf-badumbau.pdf"));
copyFileSync(ROOT + "src/public/assets/Email/Vollmacht.pdf", join(ASSETS, "Email", "Vollmacht.pdf"));
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

let mongod: MongoMemoryServer, v2: FastifyInstance, token = "";
const bx = new BitrixStub(BITRIX_HANDLERS);
const smtp = new SmtpSink();
const warnings: unknown[][] = [];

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
    NODE_ENV: "test", LOG_LEVEL: "silent", MONGODB_URI: uri, MONGODB_DB: "KonfiguratorDB", AUTH_SECRET: SECRET, ASSETS_DIR: ASSETS,
    BITRIX_WEBHOOK_BASE: bx.base("v2"), BITRIX_MIN_GAP_MS: "0", PLANNING_API_BASE_URL: bx.planningBase("v2"), OFFER_LINK_BASE: "http://oc.test",
    OB24_BASE_URL: bx.ob24Base("v2"), OB24_API_KEY: "ob24-test-key", OB24_API_SECRET: "ob24-test-secret", OB24_MODE: "test", EXTERNAL_API_KEY: "ext-test-key",
    SMTP_HOST: "127.0.0.1", SMTP_SEND_PORT: String(smtp.port), SMTP_PORT: String(smtp.port), SIGNING_OFFICE_EMAIL: "buero@test.local", IMAP_HOST: "127.0.0.1", IMAP_PORT: "9", ...MAIL,
  });
  await connectDb(cfg, { info: () => {} });
  v2 = await buildApp(cfg, { register: async (a) => {
    // the request logger is silent here: catch its warnings to see the one about a missing sheet
    a.addHook("onRequest", async (req) => { const warn = req.log.warn.bind(req.log); req.log.warn = ((...args: unknown[]) => { warnings.push(args); return (warn as (...x: unknown[]) => void)(...args); }) as typeof req.log.warn; });
    await registerApi(a, { cfg, mailTls: { rejectUnauthorized: false }, pdfEngine: { docxToPdf: async () => Buffer.from("%PDF-1.4\n% fake docx pdf\n%%EOF\n"), htmlToPdf: async (html: string) => fakePdf(html) } });
  } });
  token = (await v2.inject({ method: "POST", url: "/api/auth/login", headers: { "content-type": "application/json" }, payload: USER })).json().token;
}, 180000);
afterAll(async () => { await v2?.close(); await disconnectDb(); await mongod?.stop(); await bx.stop(); await smtp.stop(); rmSync(ASSETS, { recursive: true, force: true }); });

const offers = EJSON.parse(readFileSync(ROOT + "tests/golden/fixtures/docs-db/offers.json", "utf8")) as any[];
const BU = offers.find((o) => o.offerType === "bu").payload;
const BWT = offers.find((o) => o.offerType === "bwt").payload;
const db = () => mongoose.connection.db!;
type Field = string | { filename: string; content: Buffer | string };
let seq = 0;
async function send(type: string, payload: any, extra: Record<string, Field> = {}) {
  const nr = `ABL-${++seq}`, sendId = `ablauf-send-${String(seq).padStart(4, "0")}`;
  const fields: Record<string, Field> = { to: "kunde@example.invalid", subject: "Ihr Angebot", offerNumber: nr, offerType: type, body: "Hallo {{SIGN_LINK}}", payload: JSON.stringify({ ...payload, offerNumber: nr, activeOffer: type }), dealId: "", sendId, ...extra };
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) { if (typeof v === "string") fd.append(k, v); else fd.append(k, new Blob([v.content]), v.filename); }
  const rq = new Request("http://x/", { method: "POST", body: fd });
  smtp.take(); warnings.length = 0;
  const r = await v2.inject({ method: "POST", url: "/api/email/send-offer", headers: { authorization: `Bearer ${token}`, "content-type": rq.headers.get("content-type")! }, payload: Buffer.from(await rq.arrayBuffer()) });
  const mails = smtp.take();
  const record: any = await db().collection("offer_sends").findOne({ sendId });
  return { status: r.statusCode, body: r.json(), mails, record, names: (mails[0]?.mail.attachments ?? []).map((a) => a.filename) };
}
const ablaufWarnings = () => warnings.filter((w) => w.some((x) => typeof x === "string" && x.includes("Ablauf des Badumbaus")));

describe("U-175: „Ablauf des Badumbaus“ with the Badumbau offer mail", () => {
  it("Badumbau, Kassenkunde and Selbstzahler: the mail carries the sheet under the customer-facing name; answer and send record list it", async () => {
    for (const payer of ["Kassenkunde", "Selbstzahler"]) {
      const o = await send("bu", { ...BU, Kundendaten: { ...BU.Kundendaten, payer } }, { excludePreset: JSON.stringify(["abtretung", "barrierefrei"]) });
      expect(o.status, JSON.stringify(o.body).slice(0, 300)).toBe(200);
      expect(o.mails).toHaveLength(1);
      expect(o.names).toContain(ABLAUF_NAME);
      expect(o.names).not.toContain("ablauf-badumbau.pdf");
      const att = o.mails[0]!.mail.attachments.find((a) => a.filename === ABLAUF_NAME)!;
      expect([att.contentType, sha(att.content)]).toEqual(["application/pdf", sha(readFileSync(SHEET))]);
      expect(o.body.attachmentNames).toContain(ABLAUF_NAME);
      expect(o.record.files.filter((f: any) => f.filename === ABLAUF_NAME)).toEqual([expect.objectContaining({ role: "preset", size: readFileSync(SHEET).length, sha256: sha(readFileSync(SHEET)) })]);
      expect(ablaufWarnings()).toEqual([]);
    }
  }, 60000);

  it("taken out in the Versand step (excludePreset): not in the mail, the answer or the record", async () => {
    const o = await send("bu", BU, { excludePreset: JSON.stringify(["vollmacht", ABLAUF_ID]) });
    expect(o.status).toBe(200);
    expect(o.names).not.toContain(ABLAUF_NAME);
    expect(o.body.attachmentNames).not.toContain(ABLAUF_NAME);
    expect(o.record.files.map((f: any) => f.filename)).not.toContain(ABLAUF_NAME);
    expect(ablaufWarnings()).toEqual([]);
  }, 60000);

  it("a hand-edited Word offer instead of the generated one: the sheet still goes along", async () => {
    const o = await send("bu", BU, { editedDocx: { filename: "Angebot bearbeitet.docx", content: "PK-fake-docx" } });
    expect(o.status, JSON.stringify(o.body).slice(0, 300)).toBe(200);
    expect(o.names).toContain(ABLAUF_NAME);
  }, 60000);

  it("other offer types never carry it", async () => {
    const o = await send("bwt", BWT);
    expect(o.status).toBe(200);
    expect(o.names).not.toContain(ABLAUF_NAME);
    for (const type of ["bwt", "ah", "hl", "bl", "hms", "wd", ""]) expect(getAblaufAttachment(ASSETS, new Set(), type), type).toEqual({ attachment: null, missing: false });
  }, 60000);

  it("the file missing on the server: the mail goes out without it, a warning is logged", async () => {
    const at = join(ASSETS, "Email", "ablauf-badumbau.pdf"), away = `${at}.away`;
    renameSync(at, away);
    try {
      expect(getAblaufAttachment(ASSETS, new Set(), "bu")).toEqual({ attachment: null, missing: true });
      const o = await send("bu", BU);
      expect(o.status, JSON.stringify(o.body).slice(0, 300)).toBe(200);
      expect(o.mails).toHaveLength(1);
      expect(o.names).not.toContain(ABLAUF_NAME);
      expect(o.record.status).toBe("done");
      expect(ablaufWarnings()).toHaveLength(1);
      // taken out anyway: nothing missing, no warning
      expect((await send("bu", BU, { excludePreset: JSON.stringify([ABLAUF_ID]) })).status).toBe(200);
      expect(ablaufWarnings()).toEqual([]);
    } finally { renameSync(away, at); }
  }, 60000);
});
