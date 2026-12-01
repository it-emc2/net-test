// Office 2026-12-01: the completion files the Hassmann Warenkorb of the SIGNED offer
// („Hassmann_Warenkorb_<Nr>_unterschrieben.csv“) with the signed documents — built by the very
// handler of POST /material-overview/hassmann-cart from the request's stored payload. Best
// effort: a failing cart never fails the signing; no cart for service-only offers; not twice.
// Also covers the drain successor (AGD9060 → TRAGD9060) in the cart: `ART;TRAGD9060;1`.
// In-memory MongoDB, made-up requests, recording Bitrix stand-in, no outside service.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { MongoMemoryServer } from "mongodb-memory-server";
import Fastify, { type FastifyInstance } from "fastify";
import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "@oc/config";
import { connectDb, disconnectDb } from "../src/platform/db.js";
import { registerSigning } from "../src/modules/signing/routes.js";
import { registerDocuments, type HassmannCart } from "../src/modules/documents/index.js";
import type { SigningRenderer } from "../src/modules/signing/index.js";
import { SigningRequest } from "../src/platform/models.js";
import { SigningCompletion } from "../src/modules/sends/store.js";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const fx = (p: string) => JSON.parse(readFileSync(ROOT + "tests/golden/fixtures/" + p, "utf8"));
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const SECRET = "signing-cart-secret-0123456789abcdef";
const NOTE_OK = "Der angehängte Hassmann-Warenkorb entspricht dem Stand des unterschriebenen Angebots.";
const NOTE_FAILED = "Der Hassmann-Warenkorb konnte nicht erstellt werden.";
const config: Record<string, unknown> = fx("pricing/config.json");
// a recorded Premium Badumbau with the Ablaufgarnitur (pricing golden case)
const PREMIUM: any = (fx("pricing/cases.json") as any[]).find((c) => c.id === "offers-bu-KK-d46198").payload;

const renderer: SigningRenderer = {
  renderData: async () => ({ data: {}, computed: { selfPayAmount: 0 } }),
  offerPdf: async () => Buffer.from("%PDF-1.4\n%%EOF\n"),
  htmlToPdf: async () => Buffer.from("%PDF-1.4\n%%EOF\n"),
  angebotHtml: () => "<p>Angebot</p>", ahAngebotHtml: () => "<p>AH</p>", vollmachtHtml: () => "<p>V</p>",
  abtretungHtml: () => "<p>A</p>", zusatzblattHtml: () => "<p>Z</p>", abtretungAhHtml: () => "<p>AA</p>",
};

let mongod: MongoMemoryServer;
let realCart: HassmannCart;
const apps: FastifyInstance[] = [];
type Comment = { entityId: unknown; comment: string; attachments: { filename: string; base64: string }[] };

/** a signing app whose Bitrix timeline comments are recorded */
async function signingApp(hassmannCart: HassmannCart | undefined, extra: { cartTimeoutMs?: number } = {}) {
  const comments: Comment[] = [];
  const app = Fastify();
  const deals = {
    addTimelineComment: async (c: Comment) => { comments.push(c); return { ok: true }; },
    updateDealAfterSigning: async () => ({}), ensurePartnerContact: async () => null, getDealContactId: async () => null, addTask: async () => null,
  };
  const svc = await registerSigning(app, {
    deals: deals as any, renderer, mailer: { configured: false } as any, assetsDir: ROOT + "src/assets",
    signPageFile: ROOT + "src/public/signpage/index.html", apDefaultEmail: "", authSecret: SECRET,
    log: { warn: () => {}, error: () => {} }, hassmannCart, ...extra,
  });
  apps.push(app);
  return { app, svc, comments };
}

let n = 0;
async function request(payload: any, offerType: string, docs: string[] = ["angebot"]) {
  const token = `cart${++n}`.padEnd(48, "0");
  const offerNumber = `T-CART-${n}`;
  await SigningRequest.create({
    token, offerNumber, offerType, customerType: "SZ", bitrixEntityType: "deal", bitrixEntityId: String(77000 + n),
    payloadSnapshot: { ...structuredClone(payload), offerNumber }, prefill: { city: "Hof" },
    documents: docs.map((key) => ({ key, status: "pending" })), status: "opened", expiresAt: new Date(Date.now() + 86400000),
  });
  return { token, offerNumber };
}
const sign = (app: FastifyInstance, token: string, key = "angebot") =>
  app.inject({ method: "POST", url: `/api/signing/${token}/documents/${key}`, payload: { signatureImage: PNG, editedFields: {}, extraFields: { paymentTermIdx: 0 } } });
const done = (comments: Comment[]) => comments.find((c) => c.comment.startsWith("✅ Alle Dokumente unterschrieben"))!;
const csvOf = (c: Comment, name: string) => {
  const a = c.attachments.find((x) => x.filename === name);
  return a ? Buffer.from(a.base64, "base64").toString("utf8") : null;
};

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  const cfg = loadConfig({ NODE_ENV: "test", LOG_LEVEL: "silent", MONGODB_URI: mongod.getUri(), MONGODB_DB: "t", AUTH_SECRET: SECRET });
  await connectDb(cfg, { info: () => {} });
  const products = (fx("docs/products.json") as any[]).map(({ _id, ...p }) => p);
  const agd = products.find((p) => p.productId === "AGD9060");
  // the successor record the owner creates in the product list (same fields as AGD9060, 17.46 €)
  await mongoose.connection.db!.collection("Products").insertMany([...products, { ...agd, productId: "TRAGD9060", price: 17.46 }]);
  const docs = Fastify();
  apps.push(docs);
  ({ hassmannCart: realCart } = await registerDocuments(docs, {
    businessConfig: { get: (k: string, fb?: unknown) => (k in config ? config[k] : fb) },
    fetchVigourNetPrices: async () => new Map(), vigorUri: mongod.getUri(), root: ROOT,
    log: { debug: () => {}, warn: () => {}, error: () => {} },
    pdf: { docxToPdf: async () => Buffer.alloc(0), htmlToPdf: async () => Buffer.alloc(0) },
  }));
}, 120000);
afterAll(async () => { for (const a of apps) await a.close(); await disconnectDb(); await mongod?.stop(); });

describe("the Hassmann cart of the signed offer", () => {
  it("is filed with the signed PDFs, named …_unterschrieben.csv, rows from the request's stored payload (TRAGD9060)", async () => {
    const { app, comments } = await signingApp(realCart);
    const { token, offerNumber } = await request(PREMIUM, "bu");
    // the current draft of that number differs (no tray at all) — the cart must not follow it
    await mongoose.connection.db!.collection("drafts").insertOne({ offerNumber, payload: { activeOffer: "bu", offerNumber, duschwanne: {} } });
    const r = await sign(app, token);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ ok: true, completed: true });
    const c = done(comments);
    const name = `Hassmann_Warenkorb_${offerNumber}_unterschrieben.csv`;
    expect(c.attachments.map((a) => a.filename)).toEqual([`angebot_${offerNumber}.pdf`, name]);
    expect(c.comment).toBe(`✅ Alle Dokumente unterschrieben (${offerNumber})\nSignierte PDFs sind angehängt.\n${NOTE_OK}`);
    const csv = csvOf(c, name)!;
    expect(csv).toBe(await realCart({ ...PREMIUM, offerNumber })); // the very cart of the send-time route
    const rows = csv.replace(/^﻿/, "").split("\r\n");
    expect(rows).toContain("ART;TRAGD9060;1");
    expect(rows.some((row) => row.startsWith("ART;AGD9060;"))).toBe(false);
    // recorded on the v2 completion record; the stored SigningRequest keeps legacy's shape
    expect(((await SigningCompletion.findOne({ token }).lean()) as any).result).toMatchObject({ ok: true, hassmannCart: "attached" });
    expect(((await SigningRequest.findOne({ token }).lean()) as any).completionResult).not.toHaveProperty("hassmannCart");
  });

  it("the admin push after that completion does not attach it a second time", async () => {
    const { app, svc, comments } = await signingApp(realCart);
    const { token, offerNumber } = await request(PREMIUM, "bu");
    expect((await sign(app, token)).statusCode).toBe(200);
    const sr: any = await SigningRequest.findOne({ token });
    await svc.sendSignedDocsToBitrix(sr);
    const manual = comments.find((c) => c.comment.startsWith("📎"))!;
    expect(manual.attachments.map((a) => a.filename)).toEqual([`angebot_${offerNumber}.pdf`]);
    expect(manual.comment).not.toContain("Warenkorb");
    expect(comments.flatMap((c) => c.attachments).filter((a) => a.filename.endsWith("_unterschrieben.csv"))).toHaveLength(1);
  });

  it("the admin push of a request whose Angebot is signed but not completed attaches it (once)", async () => {
    const { app, svc, comments } = await signingApp(realCart);
    const { token, offerNumber } = await request(PREMIUM, "bu", ["angebot", "vollmacht"]);
    expect((await sign(app, token)).json()).toMatchObject({ ok: true, completed: false });
    await svc.sendSignedDocsToBitrix(await SigningRequest.findOne({ token }));
    const manual = comments.find((c) => c.comment.startsWith("📎"))!;
    expect(manual.attachments.map((a) => a.filename)).toEqual([`angebot_${offerNumber}.pdf`, `Hassmann_Warenkorb_${offerNumber}_unterschrieben.csv`]);
    expect(manual.comment.split("\n").at(-1)).toBe(NOTE_OK);
  });

  it("service-only offers (WD, HMS) get no cart and today's comment text", async () => {
    for (const type of ["wd", "hms"]) {
      let called = 0;
      const { app, comments } = await signingApp(async (p) => { called++; return realCart(p); });
      const { token, offerNumber } = await request({ activeOffer: type }, type);
      expect((await sign(app, token)).statusCode).toBe(200);
      const c = done(comments);
      expect(c.comment).toBe(`✅ Alle Dokumente unterschrieben (${offerNumber})\nSignierte PDFs sind angehängt.`);
      expect(c.attachments.map((a) => a.filename)).toEqual([`angebot_${offerNumber}.pdf`]);
      expect(called).toBe(0);
    }
  });

  it("an empty cart (no Hassmann article) attaches nothing and adds no line", async () => {
    const { app, comments } = await signingApp(async () => "﻿");
    const { token, offerNumber } = await request(PREMIUM, "bu");
    expect((await sign(app, token)).statusCode).toBe(200);
    const c = done(comments);
    expect(c.comment).toBe(`✅ Alle Dokumente unterschrieben (${offerNumber})\nSignierte PDFs sind angehängt.`);
    expect(c.attachments).toHaveLength(1);
  });

  it("a failing or hanging cart builder never fails the signing: PDFs filed, one German line says so", async () => {
    const failing = await signingApp(async () => { throw new Error("DB down"); });
    const hanging = await signingApp(() => new Promise<string>(() => {}), { cartTimeoutMs: 50 });
    for (const { app, comments } of [failing, hanging]) {
      const { token, offerNumber } = await request(PREMIUM, "bu");
      const r = await sign(app, token);
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json()).toMatchObject({ ok: true, completed: true });
      const c = done(comments);
      expect(c.comment).toBe(`✅ Alle Dokumente unterschrieben (${offerNumber})\nSignierte PDFs sind angehängt.\n${NOTE_FAILED}`);
      expect(c.attachments.map((a) => a.filename)).toEqual([`angebot_${offerNumber}.pdf`]);
      const sr: any = await SigningRequest.findOne({ token }).lean();
      expect(sr.status).toBe("completed");
      expect(((await SigningCompletion.findOne({ token }).lean()) as any).result).toMatchObject({ ok: true, hassmannCart: "failed" });
    }
  });
});
