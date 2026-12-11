// Accounting API v1 (ADR 047) on an in-memory MongoDB: access, every route, exactness against the
// golden offer documents, frozen prices, lineage / finality, the read log.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "@oc/config";
import { createPricingEngine } from "@oc/pricing";
import { buildApp } from "../src/app.js";
import { registerAccounting } from "../src/modules/accounting/index.js";
import { registerOffersExternal } from "../src/modules/offers/index.js";
import { OfferSend, storeSendFile } from "../src/modules/sends/index.js";
import { BusinessConfig } from "../src/platform/business-config.js";
import { registerDocuments } from "../src/modules/documents/routes.js";
import { vigorPriceFetcher } from "../src/integrations/vigor.js";
// @ts-expect-error plain .mjs list shared with the legacy golden suite
import { expectedDocx } from "../../../../tests/golden/deliberate-differences.mjs";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const G = ROOT + "tests/golden/fixtures/";
const json = (p: string) => JSON.parse(readFileSync(G + p, "utf8"));
const cases: any[] = json("pricing/cases.json");
const snapshots: any[] = json("docs/snapshots.json");
const config: Record<string, unknown> = json("pricing/config.json");
const products: Record<string, any> = json("pricing/products.json");
const vigor: Record<string, number | null> = json("pricing/vigor.json");

const KEY = "acc-test-key-0123456789";
const EXT = "ext-test-key-9876543210";
const BASE = "/api/accounting/v1";

// the pricing engine as the send flow uses it (fixture products and settings) — only to PRODUCE
// the frozen prices a send record stores; the API itself never prices
const productMap = structuredClone(products);
const settings: Record<string, unknown> = { ...config };
const engine = createPricingEngine({
  find: (q: any) => ({ lean: async () => (q?.productId?.$in || []).map((id: string) => productMap[id]).filter(Boolean) }),
  findOne: (q: any) => ({ lean: async () => productMap[q?.productId] ?? null }),
} as any, { cfg: { get: (k: string, fb?: unknown) => (k in settings ? settings[k] : fb) } as any, fetchVigourNetPrices: async (ids: string[]) => new Map(ids.filter((id) => vigor[id] != null).map((id) => [id, vigor[id] as number])) } as any);
const price = async (payload: any) => JSON.parse(JSON.stringify(await engine.computePrices(structuredClone(payload))));

let mongod: MongoMemoryServer;
let app: FastifyInstance;
let closed: FastifyInstance;
const db = () => mongoose.connection.db!;
const get = (url: string, headers: Record<string, string> = { authorization: `Bearer ${KEY}` }) => app.inject({ method: "GET", url, headers });

let seq = 0;
async function send(a: { offerNumber: string; payload: any; pricing?: any; channel?: string; dealId?: string; variantId?: string; startedAt?: Date; signedAt?: Date | null; total?: number | null; offerType?: string; status?: string; identity?: any; ahZoneReading?: string }) {
  const sendId = `send-acc-${String(++seq).padStart(4, "0")}`;
  const startedAt = a.startedAt ?? new Date(Date.UTC(2026, 10, 1, 9, 0, seq));
  await OfferSend.create({
    sendId, channel: a.channel ?? "email", status: a.status ?? "done", dealId: a.dealId ?? "", variantId: a.variantId ?? "", offerNumber: a.offerNumber,
    offerType: a.offerType ?? String(a.payload?.activeOffer || "bu"), payload: a.payload, pricing: a.pricing ?? null, identity: a.identity ?? { offerNumber: a.offerNumber },
    total: a.total ?? (a.pricing ? a.pricing.total : null), selfPayAmount: a.pricing?.selfPayAmount ?? null, signedAt: a.signedAt ?? null,
    ahZoneReading: a.ahZoneReading, startedAt, finishedAt: startedAt,
  });
  return sendId;
}

/** a printed amount cell: „1.234,56 €“ (also negative, with the document's trailing marks) */
const MONEY = /^-?\d{1,3}(\.\d{3})*,\d{2}\s€/;
const euro = (s: string) => Math.round(Number(s.replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", ".")) * 100);
const after = (p: string[], from: number, re: RegExp, n = 1) => { let k = 0; for (let i = from + 1; i < p.length; i++) if (re.test(p[i]!) && ++k === n) return p[i]!; throw new Error(`nothing after ${p[from]}`); };

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "KonfiguratorDB" });
  const cfg = loadConfig({ LOG_LEVEL: "silent", NODE_ENV: "test" });
  app = await buildApp(cfg, { register: async (a) => {
    await registerAccounting(a, { apiKey: KEY, kkPaymentThreshold: () => 2000 });
    await registerOffersExternal(a, { externalApiKey: EXT });
    a.get("/api/protected-probe", async () => ({ ok: true }));
  } });
  closed = await buildApp(cfg, { register: (a) => registerAccounting(a, { apiKey: undefined, kkPaymentThreshold: () => 2000 }) });
}, 120000);

afterAll(async () => {
  await app?.close(); await closed?.close();
  await mongoose.disconnect();
  await mongod?.stop();
});

describe("access", () => {
  beforeAll(async () => { await send({ offerNumber: "ANG-ACC-1", payload: cases[0].payload, pricing: cases[0].expected }); });

  it("valid key in either header → 200", async () => {
    expect((await get(`${BASE}/offers/ANG-ACC-1`)).statusCode).toBe(200);
    expect((await get(`${BASE}/offers/ANG-ACC-1`, { "x-api-key": KEY })).statusCode).toBe(200);
  });
  it("no key / wrong key / key in the query string → 401 access_denied", async () => {
    for (const r of [
      await get(`${BASE}/offers/ANG-ACC-1`, {}),
      await get(`${BASE}/offers/ANG-ACC-1`, { authorization: `Bearer ${KEY}x` }),
      await get(`${BASE}/offers/ANG-ACC-1`, { "x-api-key": KEY.slice(1) }),
      await get(`${BASE}/offers/ANG-ACC-1?apiKey=${KEY}`, {}),
      await get(`${BASE}/offers/ANG-ACC-1?api_key=${KEY}`, { authorization: `Bearer ${KEY}` }), // refused even with a valid header
      await get(`${BASE}/offers/ANG-ACC-1`, { authorization: `Bearer ${KEY}`, "x-api-key": "other" }),
    ]) {
      expect(r.statusCode).toBe(401);
      expect(r.json()).toEqual({ error: { code: "access_denied", message: expect.any(String) } });
    }
  });
  it("EXTERNAL_API_KEY does not open these routes; this key opens nothing else", async () => {
    expect((await get(`${BASE}/offers/ANG-ACC-1`, { "x-api-key": EXT })).statusCode).toBe(401);
    expect((await get(`${BASE}/offers/ANG-ACC-1`, { authorization: `Bearer ${EXT}` })).statusCode).toBe(401);
    expect((await get("/api/offers/external/offers/ANG-ACC-1", { "x-api-key": KEY })).statusCode).toBe(401);
    expect((await get("/api/protected-probe", { "x-api-key": KEY })).statusCode).toBe(401);
    expect((await get("/api/protected-probe", { authorization: `Bearer ${KEY}` })).statusCode).toBe(401);
  });
  it("key not configured → 503 not_configured", async () => {
    const r = await closed.inject({ url: `${BASE}/offers/ANG-ACC-1`, headers: { authorization: `Bearer ${KEY}` } });
    expect(r.statusCode).toBe(503);
    expect(r.json().error.code).toBe("not_configured");
  });
  it("unknown parameters and bad input → 400 invalid_request", async () => {
    expect((await get(`${BASE}/offers/ANG-ACC-1?foo=1`)).json().error.code).toBe("invalid_request");
    expect((await get(`${BASE}/offers`)).json().error.code).toBe("invalid_request");
    expect((await get(`${BASE}/offers?customer=x`)).statusCode).toBe(400);
    expect((await get(`${BASE}/offers?customer=xyz&from=2026-13-40`)).statusCode).toBe(400);
    expect((await get(`${BASE}/offers?deal_id=abc`)).statusCode).toBe(400);
    expect((await get(`${BASE}/offers/ANG-ACC-1?require_final=yes`)).statusCode).toBe(400);
  });
});

describe("exactness against the offer documents (golden cases)", () => {
  // every recorded offer document; the send record holds the price the send flow computed
  const docCases = snapshots.filter((s) => s.endpoint === "offer").map((s) => [s.caseId, s] as const);
  it.each(docCases)("%s: totals and printed positions equal the document", async (caseId, snap) => {
    const c = cases.find((x) => x.id === caseId);
    const paragraphs: string[] = expectedDocx(snap.id, snap.docx)["word/document.xml"].paragraphs;
    const nr = `GOLD-${caseId.replace(/[^A-Za-z0-9]/g, "")}`;
    const type = String(c.offerType || c.payload.activeOffer);
    const isAh = type.startsWith("ah");
    let net: number, vat: number, gross: number;
    if (isAh && !paragraphs.some((p) => MONEY.test(p))) {
      // an AH offer without priced services prints no amount: none is given
      await send({ offerNumber: nr, payload: c.payload, pricing: {}, offerType: "ah", total: 0, ahZoneReading: "document" });
      expect((await get(`${BASE}/offers/${nr}`)).json()).toMatchObject({ totals: null, positions: null, amounts_null_reason: { reason: "no_amount_printed" } });
      return;
    }
    if (isAh) {
      const sz = paragraphs.includes("Gesamtbetrag brutto");
      net = euro(after(paragraphs, paragraphs.indexOf(sz ? "Nettobetrag" : "Gesamtbetrag"), MONEY));
      vat = sz ? euro(after(paragraphs, paragraphs.findIndex((p) => /^zzgl\. 7 % MwSt/.test(p)), MONEY)) : 0;
      gross = sz ? euro(after(paragraphs, paragraphs.indexOf("Gesamtbetrag brutto"), MONEY)) : net;
      // the send record keeps the customer amount the document showed (gross SZ / net KK)
      await send({ offerNumber: nr, payload: c.payload, pricing: await price(c.payload), offerType: "ah", total: (sz ? gross : net) / 100, ahZoneReading: "document" });
    } else {
      const i = paragraphs.indexOf("Nettobetrag");
      net = euro(paragraphs[i + 1]!);
      vat = euro(after(paragraphs, paragraphs.findIndex((p, k) => k > i && /MwSt/.test(p)), MONEY));
      gross = euro(after(paragraphs, paragraphs.indexOf("Gesamtsumme"), MONEY));
      await send({ offerNumber: nr, payload: c.payload, pricing: await price(c.payload), offerType: type });
    }
    const r = await get(`${BASE}/offers/${nr}`);
    expect(r.statusCode, r.body.slice(0, 300)).toBe(200);
    const body = r.json();
    expect(body.totals, JSON.stringify(body.amounts_null_reason)).toMatchObject({ net_cents: net, vat_cents: vat, gross_cents: gross });
    expect(body.amount_period).toBe(isAh ? "month" : "once");
    // printed positions: the amount printed in the row of each position number
    const printed = body.positions.filter((p: any) => p.level === "position");
    for (const p of printed) {
      const at = paragraphs.indexOf(p.pos);
      expect(at, `${p.pos} printed`).toBeGreaterThanOrEqual(0);
      const cell = isAh ? after(paragraphs, at, MONEY, 2) : after(paragraphs, at, MONEY);
      if (p.total_net_cents !== null) expect(p.total_net_cents, `${caseId} ${p.pos}`).toBe(euro(cell));
    }
    expect(printed.reduce((a: number, p: any) => a + (p.total_net_cents ?? 0), 0)).toBe(net);
  });

  it("covers BU Kassenkunde and Selbstzahler, BWT, HL, BL and AH", () => {
    const groups = new Set(docCases.map(([id]) => id.split("-").slice(1, 3).join("-")));
    for (const g of ["bu-KK", "bu-SZ", "bwt-KK", "bwt-SZ", "hl-KK", "bl-KK", "bl-SZ", "ah-KK", "ah-SZ"]) expect(groups).toContain(g);
  });
});

describe("get_offer, calculation, financing", () => {
  const kk = cases.find((c) => c.id === "offers-bu-KK-d46198");
  const sz = cases.find((c) => c.id === "offers-bu-SZ-d43778");

  it("not_found for an unknown number or version", async () => {
    for (const path of ["", "/calculation", "/financing"]) {
      const r = await get(`${BASE}/offers/ANG-UNKNOWN-1${path}`);
      expect(r.statusCode).toBe(404);
      expect(r.json().error.code).toBe("not_found");
    }
    await send({ offerNumber: "ANG-V-1", payload: kk.payload, pricing: kk.expected });
    expect((await get(`${BASE}/offers/ANG-V-1?version_id=send-nope-0001`)).json().error.code).toBe("not_found");
    expect((await get(`${BASE}/offers/ANG-V-1/files/0123456789abcdef01234567`)).statusCode).toBe(404);
  });

  it("happy path: sent, not final; require_final → 409 not_final on every route", async () => {
    await send({ offerNumber: "ANG-HAPPY-1", payload: kk.payload, pricing: kk.expected, dealId: "70001", variantId: "v1" });
    const r = await get(`${BASE}/offers/ANG-HAPPY-1`);
    expect(r.json()).toMatchObject({
      offer_number: "ANG-HAPPY-1", deal_id: "70001", source: "send_record", offer_type: "bu", status: "sent", final: false, final_reason: "not_signed_in_app",
      totals: { net_cents: 313034, vat_cents: 59476, gross_cents: 372510 }, replaces: [], replaced_by: null,
    });
    expect(r.json().version_id).toMatch(/^send-acc-/);
    for (const path of ["", "/calculation", "/financing"]) {
      const f = await get(`${BASE}/offers/ANG-HAPPY-1${path}?require_final=1`);
      expect(f.statusCode).toBe(409);
      expect(f.json().error.code).toBe("not_final");
    }
    const calc = (await get(`${BASE}/offers/ANG-HAPPY-1/calculation`)).json();
    expect(calc).toMatchObject({ labour: { total_net_cents: 125097, travel_net_cents: 27797 }, basis_note: expect.stringMatching(/not wage cost/) });
    const fin = (await get(`${BASE}/offers/ANG-HAPPY-1/financing`)).json();
    expect(fin).toMatchObject({ payer: "Kassenkunde", self_pay_gross_cents: 372510, kasse_share_approved_cents: null, beihilfe: null, payment_term: { code: "unknown" }, down_payment: null });
  });

  it("signed online with a payment term: final, the signed PDF linked, down payment computed", async () => {
    const id = await send({ offerNumber: "ANG-SIGNED-1", payload: sz.payload, pricing: sz.expected, channel: "signlink", signedAt: new Date("2026-11-05T10:00:00Z") });
    const file = await storeSendFile(id, "signed", "angebot_ANG-SIGNED-1.pdf", Buffer.from("%PDF-signed"));
    await db().collection("signingrequests").insertOne({ token: "tok-signed-1", offerNumber: "ANG-SIGNED-1", status: "completed", completedAt: new Date("2026-11-05T10:00:00Z"), customerType: "SZ", payloadSnapshot: {}, documents: [{ key: "angebot", status: "signed", extraFields: { paymentTermIdx: 1 } }] });
    const r = (await get(`${BASE}/offers/ANG-SIGNED-1?require_final=1`)).json();
    expect(r).toMatchObject({ status: "signed", final: true, final_reason: "signed_in_app", dates: { signed_at: "2026-11-05T10:00:00.000Z" } });
    const doc = r.documents.find((d: any) => d.role === "signed");
    expect(doc).toMatchObject({ filename: "angebot_ANG-SIGNED-1.pdf", sha256: file.sha256 });
    const pdf = await get(doc.url);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(pdf.body).toBe("%PDF-signed");
    expect((await get(doc.url, {})).statusCode).toBe(401);
    const fin = (await get(`${BASE}/offers/ANG-SIGNED-1/financing?require_final=1`)).json();
    expect(fin.payment_term).toEqual({ code: "sz_30_skonto_1", label: "30 % Anzahlung abzüglich 1 % Skonto vom Anzahlungsbetrag", source: "online_signature" });
    const basis = Math.round(sz.expected.selfPayAmount * 100), amount = Math.round(basis * 0.3), skonto = Math.round(amount / 100);
    expect(fin.down_payment).toMatchObject({ computed: true, basis_gross_cents: basis, amount_gross_cents: amount, skonto_cents: skonto, due_gross_cents: amount - skonto });
    // a file of another number is not served under this one
    await send({ offerNumber: "ANG-OTHER-1", payload: sz.payload, pricing: sz.expected });
    expect((await get(doc.url.replace("ANG-SIGNED-1", "ANG-OTHER-1"))).statusCode).toBe(404);
  });

  it("stored offer without send record: source stored_offer; without stored price: pricing_not_stored", async () => {
    await db().collection("offers").insertOne({ offerNumber: "ANG-OLD-1", offerType: "bu", payload: kk.payload, pricing: kk.expected, locked: true, createdAt: new Date("2026-03-01T08:00:00Z") });
    const r = (await get(`${BASE}/offers/ANG-OLD-1`)).json();
    expect(r).toMatchObject({ source: "stored_offer", version_id: "offer:ANG-OLD-1", status: "draft", totals: { gross_cents: 372510 } });
    expect(r.notes.join(" ")).toMatch(/no deal|variant/);
    await db().collection("offers").insertOne({ offerNumber: "ANG-OLD-2", offerType: "bu", payload: kk.payload, locked: true });
    const n = await get(`${BASE}/offers/ANG-OLD-2`);
    expect(n.statusCode).toBe(422);
    expect(n.json().error.code).toBe("pricing_not_stored");
  });

  it("offer types without an exact path are refused", async () => {
    await send({ offerNumber: "ANG-WD-1", payload: { activeOffer: "wd" }, pricing: { total: 0 }, offerType: "wd" });
    const r = await get(`${BASE}/offers/ANG-WD-1`);
    expect(r.statusCode).toBe(422);
    expect(r.json().error.code).toBe("unsupported_offer_type");
    const ah = cases.find((c) => c.id === "offers-ah-SZ-775fc1");
    await send({ offerNumber: "ANG-AH-1", payload: ah.payload, pricing: {}, offerType: "ah", total: null });
    expect((await get(`${BASE}/offers/ANG-AH-1/calculation`)).json().error.code).toBe("unsupported_offer_type");
    expect((await get(`${BASE}/offers/ANG-AH-1/financing`)).json().error.code).toBe("unsupported_offer_type");
    // AH without a stored total to verify against: amounts null, never recomputed blind
    const body = (await get(`${BASE}/offers/ANG-AH-1`)).json();
    expect(body).toMatchObject({ totals: null, positions: null, amounts_null_reason: { reason: "not_verifiable" } });
  });

  it("hand-edited document: amounts null with a reason", async () => {
    await send({ offerNumber: "ANG-HAND-1", payload: kk.payload, pricing: kk.expected, identity: { offerNumber: "ANG-HAND-1", handEdited: "abc123" } });
    const r = (await get(`${BASE}/offers/ANG-HAND-1`)).json();
    expect(r).toMatchObject({ totals: null, positions: null, amounts_null_reason: { reason: "hand_edited_document" } });
    expect((await get(`${BASE}/offers/ANG-HAND-1/financing`)).json()).toMatchObject({ financing: null, financing_null_reason: { reason: "hand_edited_document" } });
  });

  it("calculation without timeBreakdown → employees null, not_stored", async () => {
    const old = structuredClone(kk.expected);
    delete old.services.timeBreakdown;
    await send({ offerNumber: "ANG-NOTB-1", payload: kk.payload, pricing: old });
    const c = (await get(`${BASE}/offers/ANG-NOTB-1/calculation`)).json();
    expect(c.employees).toBeNull();
    expect(c.employees_null_reason.reason).toBe("not_stored");
  });
});

describe("frozen price", () => {
  it("a later product price or labour rate change does not move the sent numbers", async () => {
    const c = cases.find((x) => x.id === "offers-bu-SZ-d43778");
    const sent = await price(c.payload);
    await send({ offerNumber: "ANG-FROZEN-1", payload: c.payload, pricing: sent });
    const before = (await get(`${BASE}/offers/ANG-FROZEN-1`)).json();
    const calcBefore = (await get(`${BASE}/offers/ANG-FROZEN-1/calculation`)).json();
    // change every product price and the labour rates — the engine would price differently now
    for (const p of Object.values(productMap)) if (p && typeof p.price === "number") p.price = p.price * 2 + 1;
    settings.LABOR_RATE_SZ = 99; settings.LABOR_RATE_KK = 99;
    const now = await price(c.payload);
    expect(now.total).not.toBe(sent.total);
    expect((await get(`${BASE}/offers/ANG-FROZEN-1`)).json()).toEqual(before);
    expect((await get(`${BASE}/offers/ANG-FROZEN-1/calculation`)).json()).toEqual(calcBefore);
    expect(before.totals.gross_cents).toBe(Math.round(sent.total * 100));
    for (const p of Object.keys(productMap)) productMap[p] = structuredClone(products[p]);
    delete settings.LABOR_RATE_SZ; delete settings.LABOR_RATE_KK;
  });
});

describe("versions, lineage, lists", () => {
  const kk = cases.find((c) => c.id === "offers-bu-KK-d46198");
  const kk2 = cases.find((c) => c.id === "offers-bu-KK-d43bbe");

  it("replaces / replaced_by from the variant's send records; a newer signed version ends finality", async () => {
    await send({ offerNumber: "ANG-L-1", payload: kk.payload, pricing: kk.expected, dealId: "80001", variantId: "v1", startedAt: new Date("2026-10-01T08:00:00Z"), signedAt: new Date("2026-10-02T08:00:00Z") });
    await send({ offerNumber: "ANG-L-2", payload: kk2.payload, pricing: kk2.expected, dealId: "80001", variantId: "v1", startedAt: new Date("2026-10-10T08:00:00Z") });
    await send({ offerNumber: "ANG-L-X", payload: kk2.payload, pricing: kk2.expected, dealId: "80001", variantId: "v-other", startedAt: new Date("2026-10-11T08:00:00Z") });
    const first = (await get(`${BASE}/offers/ANG-L-1`)).json();
    expect(first).toMatchObject({ replaces: [], replaced_by: "ANG-L-2", status: "signed", final: true, variant: { id: "v1" } });
    const second = (await get(`${BASE}/offers/ANG-L-2`)).json();
    expect(second).toMatchObject({ replaces: ["ANG-L-1"], replaced_by: null, status: "sent", final: false });
    await OfferSend.updateOne({ offerNumber: "ANG-L-2" }, { $set: { signedAt: new Date("2026-10-12T08:00:00Z") } });
    expect((await get(`${BASE}/offers/ANG-L-1`)).json()).toMatchObject({ final: false, final_reason: "newer_version_signed" });
  });

  it("send records without a variant give no links and say so", async () => {
    await send({ offerNumber: "ANG-NV-1", payload: kk.payload, pricing: kk.expected, dealId: "80002" });
    const r = (await get(`${BASE}/offers/ANG-NV-1`)).json();
    expect(r).toMatchObject({ replaces: [], replaced_by: null });
    expect(r.notes.join(" ")).toMatch(/no variant/);
  });

  it("a specific version by version_id; list_offers of a deal, newest first", async () => {
    const a = await send({ offerNumber: "ANG-D-1", payload: kk.payload, pricing: kk.expected, dealId: "80003", channel: "bitrix", startedAt: new Date("2026-09-01T08:00:00Z") });
    const b = await send({ offerNumber: "ANG-D-1", payload: kk.payload, pricing: kk.expected, dealId: "80003", startedAt: new Date("2026-09-02T08:00:00Z") });
    await send({ offerNumber: "ANG-D-2", payload: kk2.payload, pricing: kk2.expected, dealId: "80003", startedAt: new Date("2026-09-20T08:00:00Z") });
    expect((await get(`${BASE}/offers/ANG-D-1`)).json().version_id).toBe(b);
    expect((await get(`${BASE}/offers/ANG-D-1?version_id=${a}`)).json().version_id).toBe(a);
    const list = (await get(`${BASE}/offers?deal_id=80003`)).json();
    expect(list.offers.map((o: any) => o.offer_number)).toEqual(["ANG-D-2", "ANG-D-1"]);
    expect(list.offers[1]).toMatchObject({ version_id: b, version_ids: [b, a], totals: { gross_cents: 372510 }, deal_id: "80003", status: "sent" });
    expect(list.offers[1].positions).toBeUndefined();
  });

  it("search_offers by customer and date range", async () => {
    const p = structuredClone(kk.payload);
    p.Kundendaten.lastName = "Musterkundin";
    await send({ offerNumber: "ANG-S-1", payload: p, pricing: kk.expected, startedAt: new Date("2026-08-15T08:00:00Z") });
    await send({ offerNumber: "ANG-S-2", payload: p, pricing: kk.expected, startedAt: new Date("2026-09-15T08:00:00Z") });
    const all = (await get(`${BASE}/offers?customer=musterkund`)).json();
    expect(all.offers.map((o: any) => o.offer_number)).toEqual(["ANG-S-2", "ANG-S-1"]);
    const aug = (await get(`${BASE}/offers?customer=musterkund&from=2026-08-01&to=2026-08-31`)).json();
    expect(aug.offers.map((o: any) => o.offer_number)).toEqual(["ANG-S-1"]);
    expect((await get(`${BASE}/offers?customer=nobody-here`)).json()).toMatchObject({ offers: [], count: 0 });
  });
});

describe("read log", () => {
  it("one row per request: key name, route, number, result — never the key", async () => {
    await db().collection("accounting_reads").deleteMany({});
    await get(`${BASE}/offers/ANG-UNKNOWN-2`);
    await get(`${BASE}/offers?deal_id=80003`);
    await get(`${BASE}/offers/ANG-UNKNOWN-2`, { authorization: "Bearer wrong" });
    await expect.poll(() => db().collection("accounting_reads").countDocuments()).toBe(3);
    const rows = await db().collection("accounting_reads").find({}).sort({ at: 1, _id: 1 }).toArray();
    expect(rows.map((r) => [r.who, r.route, r.offerNumber, r.dealId, r.status, r.result])).toEqual([
      ["ACCOUNTING_API_KEY", `${BASE}/offers/:offerNumber`, "ANG-UNKNOWN-2", "", 404, "not_found"],
      ["ACCOUNTING_API_KEY", `${BASE}/offers`, "", "80003", 200, "ok"],
      ["", `${BASE}/offers/:offerNumber`, "", "", 401, "access_denied"],
    ]);
    expect(JSON.stringify(rows)).not.toContain(KEY);
  });

  it("nothing but the read log is written", async () => {
    const names = async () => (await db().listCollections().toArray()).map((c) => c.name).sort();
    const counts = async () => Object.fromEntries(await Promise.all((await names()).map(async (n) => [n, await db().collection(n).countDocuments()])));
    const before = await counts();
    await get(`${BASE}/offers/ANG-HAPPY-1`); await get(`${BASE}/offers/ANG-HAPPY-1/calculation`); await get(`${BASE}/offers/ANG-HAPPY-1/financing`); await get(`${BASE}/offers?deal_id=70001`);
    await expect.poll(async () => (await counts()).accounting_reads).toBe(before.accounting_reads + 4);
    const now = await counts();
    expect({ ...now, accounting_reads: 0 }).toEqual({ ...before, accounting_reads: 0 });
  });
});

describe("same split as the Kalkulation page „Selbstzahler – Arbeitskostenanteil“", () => {
  let docs: FastifyInstance;
  const html: string[] = [];
  beforeAll(async () => {
    const client = mongoose.connection.getClient();
    await client.db("KonfiguratorDB").collection("Products").deleteMany({});
    await client.db("KonfiguratorDB").collection("Products").insertMany(json("docs/products.json"));
    await client.db("vigor").collection("products").insertMany(json("docs/vigor-products.json"));
    const businessConfig = new BusinessConfig(async () => Object.entries(config).map(([key, value]) => ({ key, value })) as any);
    await businessConfig.init({ info() {}, warn() {}, error() {} } as any);
    docs = Fastify({ bodyLimit: 25 * 1024 * 1024 });
    const quiet = () => {};
    await registerDocuments(docs, {
      businessConfig, fetchVigourNetPrices: vigorPriceFetcher(mongod.getUri()), vigorUri: mongod.getUri(), root: ROOT,
      log: { debug: quiet, warn: quiet, error: quiet },
      pdf: { docxToPdf: async () => Buffer.from("%PDF-test"), htmlToPdf: async (h: string) => { html.push(h); return Buffer.from("%PDF-test"); } },
    });
    await docs.ready();
  }, 120000);
  afterAll(async () => { await docs?.close(); });

  const fmt = (cents: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(cents / 100);
  const cell = (h: string, label: string) => new RegExp(`<td>${label.replace(/[()]/g, "\\$&")}</td><td class="num">([^<]+)</td>`).exec(h)?.[1];

  it.each(cases.filter((c) => c.id.startsWith("offers-") && c.payer === "SZ" && ["bu", "bwt"].includes(c.offerType)).slice(0, 4).map((c) => [c.id, c]))("%s", async (_id, c: any) => {
    html.length = 0;
    const r = await docs.inject({ method: "POST", url: "/kalkulation/pdf-v2", payload: structuredClone(c.payload) });
    expect(r.statusCode, r.body.slice(0, 200)).toBe(200);
    const page = html[0]!;
    const nr = `KALK-${c.id.replace(/[^A-Za-z0-9]/g, "")}`;
    await send({ offerNumber: nr, payload: c.payload, pricing: await price(c.payload), offerType: c.offerType });
    const calc = (await get(`${BASE}/offers/${nr}/calculation`)).json();
    expect(cell(page, "Arbeitskostenanteil (Lohn)")).toBe(fmt(calc.labour.total_net_cents));
    expect(cell(page, "Fahrzeug, Maschinen, Ber&auml;umung, Kilometer (Nebenleistungen)")).toBe(fmt(calc.ancillary.total_net_cents));
    expect(cell(page, "Material (inkl. Aufschlag)")).toBe(fmt(calc.material.incl_markup_net_cents));
    expect(cell(page, "Nettobetrag")).toBe(fmt(calc.net_cents));
    expect(page).toContain(`<td class="num">${fmt(calc.labour.on_site_net_cents)}</td><td class="num">${fmt(calc.labour.travel_net_cents)}</td><td class="num">${fmt(calc.labour.total_net_cents)}</td></tr>`);
  });
});
