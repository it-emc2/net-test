// SIGNING_COMPLETION=background (owner 2026-12-07): the last signature is answered as soon as it
// is stored; the completion runs afterwards, failed steps are retried by the sweep, the office gets
// an e-mail (not Bitrix). In-memory MongoDB, made-up requests, recording stand-ins for the PDF
// engine, the mailer and Bitrix — no outside service.
import { fileURLToPath } from "node:url";
import { MongoMemoryServer } from "mongodb-memory-server";
import Fastify, { type FastifyInstance } from "fastify";
import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "@oc/config";
import { connectDb, disconnectDb } from "../src/platform/db.js";
import { registerSigning } from "../src/modules/signing/routes.js";
import { whenIdle } from "../src/modules/signing/completion-background.js";
import type { SigningRenderer } from "../src/modules/signing/index.js";
import { SigningRequest } from "../src/platform/models.js";
import { SigningCompletion } from "../src/modules/sends/store.js";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const SECRET = "signing-background-secret-0123456789";
const OFFICE = "buero@example.test";
const MIN = 60 * 1000;

// ---------- stand-ins ----------
let gate: Promise<void> | null = null; // a pending PDF engine
const renderer: SigningRenderer = {
  renderData: async () => ({ data: {}, computed: { selfPayAmount: 0 } }),
  offerPdf: async () => Buffer.from("%PDF-1.4\n%%EOF\n"),
  htmlToPdf: async () => { if (gate) await gate; return Buffer.from("%PDF-1.4\n%%EOF\n"); },
  angebotHtml: () => "<p>Angebot</p>", ahAngebotHtml: () => "<p>AH</p>", vollmachtHtml: () => "<p>V</p>",
  abtretungHtml: () => "<p>A</p>", zusatzblattHtml: () => "<p>Z</p>", abtretungAhHtml: () => "<p>AA</p>",
};
let bitrixDown = false;
let failPartnerOnce = false; // the Person-2 comment fails once (half-way per-person filing)
let partnerCreated = 0;
let comments: string[] = [];
let dealMoves = 0;
let dealDown = false;
let mails: { to: string; subject: string; text: string }[] = [];
const deals = {
  addTimelineComment: async (c: { comment: string }) => {
    if (bitrixDown) throw new Error("Bitrix 503");
    if (failPartnerOnce && c.comment.includes("(Person 2)")) { failPartnerOnce = false; throw new Error("Bitrix 503"); }
    comments.push(c.comment); return { ok: true };
  },
  updateDealAfterSigning: async () => { if (dealDown) throw new Error("Bitrix 503"); dealMoves++; return {}; },
  ensurePartnerContact: async () => { partnerCreated++; return { contactId: 9100, created: true }; },
  getDealContactId: async () => 9000, addTask: async () => null,
};
const mailer = { configured: true, from: "oc@example.test", replyTo: "", send: async (m: any) => { mails.push(m); return { messageId: "x" }; } };
const customerMails = () => mails.filter((m) => m.to === "kunde@example.test");
const officeMails = () => mails.filter((m) => m.to === OFFICE);
const doneNotes = () => comments.filter((c) => c.startsWith("✅ Alle Dokumente unterschrieben"));

let mongod: MongoMemoryServer;
let app: FastifyInstance;
let svc: Awaited<ReturnType<typeof registerSigning>>;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  const cfg = loadConfig({ NODE_ENV: "test", LOG_LEVEL: "silent", MONGODB_URI: mongod.getUri(), MONGODB_DB: "t", AUTH_SECRET: SECRET });
  await connectDb(cfg, { info: () => {} });
  app = Fastify();
  svc = await registerSigning(app, {
    deals: deals as any, renderer, mailer: mailer as any, officeEmail: OFFICE, assetsDir: ROOT + "src/assets",
    signPageFile: ROOT + "src/public/signpage/index.html", apDefaultEmail: "", authSecret: SECRET,
    log: { warn: () => {}, error: () => {} }, completion: "background",
  });
}, 120000);
afterAll(async () => { await app?.close(); await disconnectDb(); await mongod?.stop(); });
beforeEach(async () => {
  await whenIdle();
  gate = null; bitrixDown = false; dealDown = false; failPartnerOnce = false; partnerCreated = 0; comments = []; dealMoves = 0; mails = [];
  await SigningRequest.deleteMany({});
  await SigningCompletion.deleteMany({});
  await mongoose.connection.collection("error_events").deleteMany({});
});

let n = 0;
async function request(extra: Record<string, unknown> = {}) {
  const token = `bg${++n}`.padEnd(48, "0");
  const offerNumber = `T-BG-${n}`;
  await SigningRequest.create({
    token, offerNumber, offerType: "bu", customerType: "SZ", bitrixEntityType: "deal", bitrixEntityId: String(78000 + n),
    customerEmail: "kunde@example.test", payloadSnapshot: { activeOffer: "bu", offerNumber }, prefill: { city: "Hof", lastName: "Muster" },
    documents: [{ key: "angebot", status: "pending" }], status: "opened", expiresAt: new Date(Date.now() + 86400000), ...extra,
  });
  return { token, offerNumber };
}
const sign = (token: string) =>
  app.inject({ method: "POST", url: `/api/signing/${token}/documents/angebot`, payload: { signatureImage: PNG, editedFields: {}, extraFields: { paymentTermIdx: 0 } } });
const record = async (token: string): Promise<any> => SigningCompletion.findOne({ token }).lean();
async function events(code: string) {
  let found: any[] = [];
  for (let i = 0; i < 40 && !found.length; i++) {
    await new Promise((r) => setTimeout(r, 25));
    found = await mongoose.connection.collection("error_events").find({ code }).toArray();
  }
  return found;
}

describe("background completion: answer first", () => {
  it("answers completed while the PDF engine is still busy; mail, Bitrix and deal move follow", async () => {
    const { token, offerNumber } = await request();
    let release!: () => void;
    gate = new Promise((r) => { release = r; });
    const r = await sign(token);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ ok: true, status: "completed", completed: true, documents: [{ key: "angebot", status: "signed" }] });
    // claimed inside the request, nothing done yet
    expect(await record(token)).toMatchObject({ token, result: null });
    expect(customerMails()).toHaveLength(0);

    // a second submit while the completion runs: answered at once, no second completion
    const again = await sign(token);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ ok: true, completed: true, duplicate: true });

    release();
    await whenIdle();
    expect(customerMails()).toHaveLength(1);
    expect(doneNotes()).toHaveLength(1);
    expect(dealMoves).toBe(1);
    // the note of the last document comes before the completion entry
    expect(comments[0]).toMatch(/^✍️ Dokument „.*" unterschrieben am /);
    expect(comments.indexOf(doneNotes()[0]!)).toBeGreaterThan(0);
    const rec = await record(token);
    expect(rec.result).toMatchObject({ ok: true, stored: true, email: "ok", bitrix: "ok", dealMove: "ok" });
    expect(rec.steps).toEqual({ stored: "ok", email: "ok", bitrix: "ok", partnerFiling: "skipped", dealMove: "ok", afterCompletion: "skipped" });
    expect(rec.nextRetryAt).toBeNull();
    // the signing request keeps the inline shape
    const sr: any = await SigningRequest.findOne({ token }).lean();
    expect(sr.completionResult).toMatchObject({ ok: true, email: "ok", bitrixTimeline: "ok", partnerFiling: "skipped", dealMove: "ok" });
    expect(sr.completionClaimedAt).toBeTruthy();
    expect(officeMails()).toHaveLength(0);
    expect(offerNumber).toBeTruthy();
  });

  it("a failing PDF engine answers 200 (never SIGNING_FAILED) and leaves a retry", async () => {
    const { token } = await request();
    gate = Promise.reject(new Error("Gotenberg down"));
    gate.catch(() => {});
    const r = await sign(token);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ ok: true, completed: true });
    await whenIdle();
    const rec = await record(token);
    expect(rec.result).toMatchObject({ ok: false, error: "Gotenberg down" });
    expect(rec.nextRetryAt).toBeTruthy();
    expect(officeMails()).toHaveLength(1);
    expect(officeMails()[0]!.text).toContain("Erstellen der unterschriebenen PDFs");
    // a repeated submit: no 500 either, and no second run
    const again = await sign(token);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toMatchObject({ completed: true, duplicate: true });
  });
});

describe("background completion: retries", () => {
  it("Bitrix down: no 500, result marked, office mailed once; the sweep files it later without a second customer mail", async () => {
    const { token, offerNumber } = await request();
    bitrixDown = true;
    const r = await sign(token);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ ok: true, completed: true });
    await whenIdle();

    let rec = await record(token);
    expect(rec.steps).toMatchObject({ stored: "ok", email: "ok", bitrix: "failed", dealMove: "ok" });
    expect(rec.attempts).toBe(1);
    const first = new Date(rec.firstFailedAt).getTime();
    expect(new Date(rec.nextRetryAt).getTime()).toBe(first + 2 * MIN);
    expect(customerMails()).toHaveLength(1);
    expect(officeMails()).toHaveLength(1);
    const notice = officeMails()[0]!;
    expect(notice.subject).toContain(offerNumber);
    expect(notice.text).toContain("Ablage in Bitrix");
    expect(notice.text).toContain("Unterschrift des Kunden ist gespeichert");
    expect(notice.text).toContain("versucht es automatisch erneut");
    expect(notice.text).not.toContain("Muster");
    const logged = await events("SIGNING_STEPS_FAILED");
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({ area: "signing.completion", severity: "error" });
    expect(String(logged[0]!.message)).toContain("bitrix");

    // not due yet: nothing happens
    bitrixDown = false;
    expect(await svc.runSigningSweep!(new Date(first + 1 * MIN))).toMatchObject({ retried: 0 });
    expect(doneNotes()).toHaveLength(0);

    // due: only the failed step runs
    expect(await svc.runSigningSweep!(new Date(first + 3 * MIN))).toMatchObject({ retried: 1 });
    expect(doneNotes()).toHaveLength(1);
    expect(customerMails()).toHaveLength(1);
    expect(dealMoves).toBe(1);
    expect(officeMails()).toHaveLength(1); // no "all good" mail
    rec = await record(token);
    expect(rec.steps.bitrix).toBe("ok");
    expect(rec.nextRetryAt).toBeNull();
    expect(rec.attempts).toBe(2);

    // and never again
    expect(await svc.runSigningSweep!(new Date(first + 60 * MIN))).toMatchObject({ retried: 0 });
    expect(doneNotes()).toHaveLength(1);
  });

  it("gives up 24 hours after the first failure: one more office mail, then nothing", async () => {
    const { token } = await request();
    bitrixDown = true;
    await sign(token);
    await whenIdle();
    const first = new Date((await record(token)).firstFailedAt).getTime();
    expect(officeMails()).toHaveLength(1);

    // a retry that fails again: no second mail
    expect(await svc.runSigningSweep!(new Date(first + 2 * MIN))).toMatchObject({ retried: 1 });
    expect(new Date((await record(token)).nextRetryAt).getTime()).toBe(first + 5 * MIN);
    expect(officeMails()).toHaveLength(1);

    expect(await svc.runSigningSweep!(new Date(first + 24 * 60 * MIN + MIN))).toMatchObject({ retried: 1 });
    const rec = await record(token);
    expect(rec.gaveUpAt).toBeTruthy();
    expect(rec.nextRetryAt).toBeNull();
    expect(officeMails()).toHaveLength(2);
    expect(officeMails()[1]!.text).toContain("gibt auf");
    expect(await events("SIGNING_RETRY_GAVE_UP")).toHaveLength(1);
    expect(customerMails()).toHaveLength(1);
    expect(dealMoves).toBe(1);

    expect(await svc.runSigningSweep!(new Date(first + 25 * 60 * MIN))).toMatchObject({ retried: 0 });
    expect(officeMails()).toHaveLength(2);
  });
});

describe("background completion: the deal move only within the first hour", () => {
  it("only the deal move fails: retried up to the 60-minute run, then given up at once (one give-up mail)", async () => {
    const { token } = await request();
    dealDown = true;
    await sign(token);
    await whenIdle();
    const first = new Date((await record(token)).firstFailedAt).getTime();
    expect(officeMails()).toHaveLength(1);
    expect(officeMails()[0]!.text).toContain("Verschieben des Deals – der Server versucht es eine Stunde lang");
    for (const [due, next] of [[2, 5], [5, 15], [15, 30], [30, 60]] as const) {
      expect(await svc.runSigningSweep!(new Date(first + due * MIN))).toMatchObject({ retried: 1 });
      expect(new Date((await record(token)).nextRetryAt).getTime()).toBe(first + next * MIN);
    }
    // the first hourly retry is the last one for the deal move
    expect(await svc.runSigningSweep!(new Date(first + 60 * MIN))).toMatchObject({ retried: 1 });
    const rec = await record(token);
    expect(rec.gaveUpAt).toBeTruthy();
    expect(rec.nextRetryAt).toBeNull();
    expect(officeMails()).toHaveLength(2);
    expect(officeMails()[1]!.text).toContain("- Verschieben des Deals\n");
    expect(officeMails()[1]!.text).toContain("gibt auf");
    expect(await svc.runSigningSweep!(new Date(first + 120 * MIN))).toMatchObject({ retried: 0 });
    expect(customerMails()).toHaveLength(1);
    expect(doneNotes()).toHaveLength(1);
  });

  it("deal move and Bitrix fail: after the hour only Bitrix is retried — the deal is never moved late", async () => {
    const { token } = await request();
    dealDown = true; bitrixDown = true;
    await sign(token);
    await whenIdle();
    const first = new Date((await record(token)).firstFailedAt).getTime();
    expect(await svc.runSigningSweep!(new Date(first + 60 * MIN))).toMatchObject({ retried: 1 });
    expect(new Date((await record(token)).nextRetryAt).getTime()).toBe(first + 120 * MIN);
    dealDown = false; bitrixDown = false;
    expect(await svc.runSigningSweep!(new Date(first + 120 * MIN))).toMatchObject({ retried: 1 });
    const rec = await record(token);
    expect(rec.steps).toMatchObject({ bitrix: "ok", dealMove: "failed" });
    expect(dealMoves).toBe(0);
    expect(doneNotes()).toHaveLength(1);
    // nothing left that may be retried: given up, the give-up mail names the deal move
    expect(rec.gaveUpAt).toBeTruthy();
    expect(officeMails()).toHaveLength(2);
    expect(officeMails()[1]!.text).toContain("- Verschieben des Deals");
  });
});

describe("background completion: per-person filing that failed half-way", () => {
  it("the retry posts only what is missing: no second contact, no second Person-1 comment", async () => {
    const now = new Date();
    const { token } = await request({
      status: "completed", completedAt: new Date(now.getTime() - 5 * MIN), payloadSnapshot: { activeOffer: "bu", Kundendaten: { partnerFirstName: "P", partnerLastName: "Zwei" } },
      documents: ["angebot", "vollmacht_p2"].map((key) => ({ key, status: "signed", signatureImage: PNG, signedAt: now })),
    });
    await SigningCompletion.create({ token, claimedAt: new Date(now.getTime() - 11 * MIN), result: null });
    failPartnerOnce = true;
    expect(await svc.runSigningSweep!(now)).toMatchObject({ stale: 1 });
    let rec = await record(token);
    expect(rec.steps).toMatchObject({ bitrix: "ok", partnerFiling: "failed" });
    expect(rec.partnerDone).toEqual(["main"]);
    expect(((await SigningRequest.findOne({ token }).lean()) as any).partnerContactId).toBe("9100");
    const first = new Date(rec.firstFailedAt).getTime();
    expect(await svc.runSigningSweep!(new Date(first + 2 * MIN))).toMatchObject({ retried: 1 });
    rec = await record(token);
    expect(rec.steps.partnerFiling).toBe("ok");
    expect(partnerCreated).toBe(1);
    expect(comments.filter((c) => c.includes("(Person 1)"))).toHaveLength(1);
    expect(comments.filter((c) => c.includes("(Person 2)"))).toHaveLength(1);
    expect(comments.filter((c) => c.startsWith("👥"))).toHaveLength(1);
    expect(doneNotes()).toHaveLength(1);
    expect(customerMails()).toHaveLength(1);
  });
});

describe("background completion: crash and restart", () => {
  const signedDocs = [{ key: "angebot", status: "signed", signatureImage: PNG, signedAt: new Date() }];

  it("a claimed completion without a result older than the stale limit is run by the sweep", async () => {
    const now = new Date();
    const { token } = await request({ status: "completed", completedAt: new Date(now.getTime() - 15 * MIN), completionClaimedAt: new Date(now.getTime() - 11 * MIN), documents: signedDocs });
    await SigningCompletion.create({ token, claimedAt: new Date(now.getTime() - 11 * MIN), result: null });
    expect(await svc.runSigningSweep!(now)).toMatchObject({ stale: 1 });
    expect(doneNotes()).toHaveLength(1);
    expect(customerMails()).toHaveLength(1);
    expect((await record(token)).result).toMatchObject({ ok: true, bitrix: "ok" });
  });

  it("an unfinished completion older than a day is left alone", async () => {
    const now = new Date();
    const old = new Date(now.getTime() - 25 * 60 * MIN);
    const { token } = await request({ status: "completed", completedAt: old, completionClaimedAt: old, documents: signedDocs });
    await SigningCompletion.create({ token, claimedAt: old, result: null });
    expect(await svc.runSigningSweep!(now)).toMatchObject({ stale: 0 });
    expect(doneNotes()).toHaveLength(0);
    expect(customerMails()).toHaveLength(0);
    expect((await record(token)).result).toBeNull();
  });

  it("a fresh claim is left alone (its request is still running it)", async () => {
    const now = new Date();
    const { token } = await request({ status: "completed", completedAt: now, completionClaimedAt: now, documents: signedDocs });
    await SigningCompletion.create({ token, claimedAt: new Date(now.getTime() - 1 * MIN), result: null });
    expect(await svc.runSigningSweep!(now)).toEqual({ stale: 0, retried: 0 });
    expect(doneNotes()).toHaveLength(0);
  });

  it("a fully signed request without a completion record is never touched by the sweep (old app's requests)", async () => {
    const now = new Date();
    const { token } = await request({ status: "completed", completedAt: new Date(now.getTime() - 5 * MIN), documents: signedDocs });
    expect(await svc.runSigningSweep!(now)).toEqual({ stale: 0, retried: 0 });
    expect(await svc.runSigningSweep!(new Date(now.getTime() + 2 * 60 * MIN))).toEqual({ stale: 0, retried: 0 });
    expect(comments).toHaveLength(0);
    expect(mails).toHaveLength(0);
    expect(dealMoves).toBe(0);
    expect(await record(token)).toBeNull();
    expect(((await SigningRequest.findOne({ token }).lean()) as any).completionClaimedAt).toBeNull();
  });
});
