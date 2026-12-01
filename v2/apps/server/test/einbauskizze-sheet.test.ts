// Einbauskizze (U-112) — the sheet for the Handwerker from the SAVED deal draft, against an in-memory
// MongoDB; the HTML→PDF engine is stubbed (as in kassenantrag-server.test.ts). Invented data.
//  - HTML: title, viewpoint, sentence, facts, status, footer, an inline <svg>; everything escaped
//  - no sheet: an offer without the drawing data (stored before it), without a sentence, no draft → 404
//  - PDF: the engine gets the same page; its failure → 502; login required; variant chosen by ?variant=
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { loadConfig } from "@oc/config";
import { buildApp } from "../src/app.js";
import { createToken } from "../src/platform/auth.js";
import { connectDb, disconnectDb } from "../src/platform/db.js";
import { User } from "../src/platform/models.js";
import { DealDraft } from "../src/modules/deal-drafts/index.js";
import { registerDealDrafts } from "../src/modules/deal-drafts/index.js";
import { registerEinbauskizze } from "../src/modules/einbauskizze/index.js";

const SECRET = "einbauskizze-test-secret-0123456789";
const USER = { authorization: `Bearer ${createToken("ap@example.test", SECRET)}` };
const PDF = Buffer.from("%PDF-1.4\n% Einbauskizze stub\n%%EOF\n");
const pdfCalls: { html: string; opts: unknown }[] = [];
const engine = { fails: false };
let mongod: MongoMemoryServer, app: FastifyInstance;

const TEXT = "Lange Seite (100 cm) an der Rückwand · Wand links · Einstieg an der Ecke vorn rechts";
const SKIZZE = {
  v: 1, kind: "eckeinstieg", aufbau: "315_Gleittuere_2tlg._Eckeinstieg", side: "links", trayLongOn: "rueckwand", confirmed: true, text: TEXT, fp: "V2GE100L+V2GE90R|100x90",
  sheet: {
    type: { kind: "eckeinstieg", door: "gleit" }, label: "Gleittür 2-teilig", tray: { a: 100, b: 90 },
    parts: [{ key: "Auswahl_Tuer1", name: "linke Türhälfte", size: "100 cm", mm: 1000 }, { key: "Auswahl_Tuer2", name: "rechte Türhälfte <b>", size: "90 cm", mm: 900 }],
  },
};
const payload = (e: unknown) => ({ activeOffer: "bu", offerNumber: "ANG2026-1201-101500", Kundendaten: { firstName: "Erika", lastName: "Muster" }, duschabtrennung: { configEnabled: true, ...(e ? { einbauskizze: e } : {}) } });
async function draft(dealId: string, e: unknown, variantId = "v1") {
  await DealDraft.create({ dealId, ...(variantId === "v1" ? {} : { variantId }), offerType: "bu", payload: payload(e), revision: 1, updatedBy: "ap@example.test" });
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  const cfg = loadConfig({ NODE_ENV: "test", LOG_LEVEL: "silent", MONGODB_URI: mongod.getUri(), MONGODB_DB: "t", AUTH_SECRET: SECRET });
  await connectDb(cfg, { info: () => {} });
  await User.create({ email: "ap@example.test", name: "Test Berater", role: "user", active: true, passwordHash: "x" });
  app = await buildApp(cfg, {
    register: async (a) => {
      await registerDealDrafts(a);
      await registerEinbauskizze(a, {
        now: () => new Date("2026-12-01T10:00:00Z"),
        pdf: { htmlToPdf: async (html, opts) => { pdfCalls.push({ html, opts }); if (engine.fails) throw new Error("PDF engine error: HTTP 503"); return PDF; } },
      });
    },
  });
}, 120000);
afterAll(async () => { await app?.close(); await disconnectDb(); await mongod?.stop(); });
beforeEach(async () => { pdfCalls.length = 0; engine.fails = false; await DealDraft.deleteMany({}); });

describe("Einbauskizze sheet — HTML", () => {
  it("title, deal and offer number, viewpoint, the sentence, the facts, the status, the footer and the drawing", async () => {
    await draft("4711", SKIZZE);
    const r = await app.inject({ url: "/api/deals/4711/einbauskizze.html", headers: USER });
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toMatch(/^text\/html/);
    const html = r.body;
    for (const s of ["Einbauskizze Dusche", "Auftrag 4711 · Angebot ANG2026-1201-101500 · Stand 01.12.2026", "Blick aus dem Bad auf die Dusche, Rückwand oben", TEXT,
      "<th>Duschwanne</th><td>100 × 90 cm</td>", "<th>An der Rückwand</th><td>Lange Seite (100 cm)</td>", "<th>Duschabtrennung</th><td>Gleittür 2-teilig</td>",
      "<th>Linke Türhälfte</th><td>100 cm</td>", "Vom Außendienst bestätigt", "Maßgeblich ist diese Zeichnung. Bei Abweichung vor Ort: nicht einbauen, Büro anrufen."]) expect(html).toContain(s);
    expect(html).toContain("<svg");
    // the drawing's own labels, in the SVG
    for (const s of ["RÜCKWAND · 100 cm", "WAND LINKS · 90 cm", "linke Türhälfte · 100 cm", "EINSTIEG ÜBER ECK"]) expect(html).toContain(`>${s}</text>`);
    // stored text is data: escaped, never markup
    expect(html).toContain("Rechte Türhälfte &lt;b&gt;");
    expect(html).not.toContain("Türhälfte <b>");
    // no customer name on the sheet
    expect(html).not.toContain("Muster");
  });
  it("not confirmed: the warning instead", async () => {
    await draft("4712", { ...SKIZZE, confirmed: false });
    const html = (await app.inject({ url: "/api/deals/4712/einbauskizze.html", headers: USER })).body;
    expect(html).toContain("Nicht bestätigt – bitte vor dem Einbau prüfen");
    expect(html).not.toContain("Vom Außendienst bestätigt");
  });
  it("the variant asked for", async () => {
    await draft("4713", SKIZZE);
    await draft("4713", { ...SKIZZE, text: "Anderer Satz", confirmed: false }, "v-0123456789ab");
    expect((await app.inject({ url: "/api/deals/4713/einbauskizze.html?variant=v-0123456789ab", headers: USER })).body).toContain("Anderer Satz");
    expect((await app.inject({ url: "/api/deals/4713/einbauskizze.html?variant=v1", headers: USER })).body).toContain(TEXT);
  });
});

describe("Einbauskizze sheet — nothing to print", () => {
  it("an offer stored before the drawing data existed: 404 EINBAUSKIZZE_NONE, no PDF made", async () => {
    const { sheet: _sheet, ...old } = SKIZZE;
    await draft("4720", old);
    for (const url of ["/api/deals/4720/einbauskizze.html", "/api/deals/4720/einbauskizze.pdf"]) {
      const r = await app.inject({ url, headers: USER });
      expect(r.statusCode, url).toBe(404);
      expect(r.json().error).toMatchObject({ code: "EINBAUSKIZZE_NONE", requestId: expect.any(String) });
    }
    expect(pdfCalls).toHaveLength(0);
  });
  it("no sentence (tray changed, nothing picked) or no Einbauskizze at all: 404", async () => {
    const { text: _t, ...noText } = SKIZZE;
    await draft("4721", noText);
    await draft("4722", null);
    for (const id of ["4721", "4722"]) expect((await app.inject({ url: `/api/deals/${id}/einbauskizze.pdf`, headers: USER })).statusCode).toBe(404);
  });
  it("no draft: 404; a bad deal id or variant: 400", async () => {
    expect((await app.inject({ url: "/api/deals/4799/einbauskizze.pdf", headers: USER })).json().error.code).toBe("NO_DRAFT");
    expect((await app.inject({ url: "/api/deals/abc/einbauskizze.pdf", headers: USER })).statusCode).toBe(400);
    expect((await app.inject({ url: "/api/deals/4711/einbauskizze.pdf?variant=x", headers: USER })).statusCode).toBe(400);
  });
  it("only for logged-in users", async () => {
    await draft("4730", SKIZZE);
    for (const url of ["/api/deals/4730/einbauskizze.html", "/api/deals/4730/einbauskizze.pdf"]) expect((await app.inject({ url })).statusCode, url).toBe(401);
  });
});

describe("Einbauskizze sheet — PDF", () => {
  it("the PDF engine gets the same page, one A4 page with the sheet's margins; the PDF is answered inline", async () => {
    await draft("4740", SKIZZE);
    const r = await app.inject({ url: "/api/deals/4740/einbauskizze.pdf", headers: USER });
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toBe("application/pdf");
    expect(r.headers["content-disposition"]).toBe('inline; filename="Einbauskizze_4740.pdf"');
    expect(r.rawPayload.equals(PDF)).toBe(true);
    expect(pdfCalls).toHaveLength(1);
    expect(pdfCalls[0]!.opts).toEqual({ margin: { top: "12mm", bottom: "12mm", left: "15mm", right: "15mm" } });
    const html = (await app.inject({ url: "/api/deals/4740/einbauskizze.html", headers: USER })).body;
    expect(pdfCalls[0]!.html).toBe(html);
  });
  it("the engine fails: 502 EINBAUSKIZZE_PDF_FAILED", async () => {
    await draft("4741", SKIZZE);
    engine.fails = true;
    const r = await app.inject({ url: "/api/deals/4741/einbauskizze.pdf", headers: USER });
    expect(r.statusCode).toBe(502);
    expect(r.json().error.code).toBe("EINBAUSKIZZE_PDF_FAILED");
  });
});
