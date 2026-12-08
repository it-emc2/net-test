// „Handlauf-Zeichnung“ (ADR 045) — the PDF of an offer's drawings, from the posted offer; the HTML→PDF
// engine is stubbed (as in einbauskizze-sheet.test.ts). Invented data.
//  - per configuration with a drawing: name, area, side, length, both views, the parts without prices
//  - never a price, never the variant's name; escaped; the footer line
//  - no drawing → 204, no PDF; engine failure → 502; login required
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { loadConfig } from "@oc/config";
import { addSection, newPlan, setJoint } from "@oc/domain/handlauf-plan";
import { buildApp } from "../src/app.js";
import { createToken } from "../src/platform/auth.js";
import { registerHandlaufPlan } from "../src/modules/handlauf-plan/index.js";

const SECRET = "handlauf-plan-test-secret-0123456789";
const USER = { authorization: `Bearer ${createToken("ap@example.test", SECRET)}` };
const PDF = Buffer.from("%PDF-1.4\n% Handlauf stub\n%%EOF\n");
const calls: { html: string; opts: unknown }[] = [];
const engine = { fails: false };
let app: FastifyInstance;

const plan = { ...setJoint(addSection(newPlan("inside"), "inside"), 0, { part: "b90", turn: "l" }), stair: "st1" };
const TUBE = "Stahlrohr 35mm::FF_01::Buche natur", HALTER = "Handlaufhalter innen::FF_H04::Handlaufhalter", CUT = "Stahlrohr 35mm::FF_SL01::Zuschnitt Stahlrohr";
const state = [
  { name: "Treppe <Keller>", area: "inside", finish: "Chrom matt", tubes: { [TUBE]: 4.1 }, fittings: { [HALTER]: 6, [CUT]: 2 }, sonderprodukte: [{ name: "Sonderhalter", price: 99.5, articleId: "X1", qty: 1 }], plan },
  { name: "Gegenseite", area: "inside", finish: "Chrom matt", tubes: {}, fittings: {}, sonderprodukte: [], plan: { ...plan, side: "r" } },
  { name: "Alt ohne Zeichnung", area: "outside", tubes: { "Aluminiumrohr 35mm::FF_55::Silber": 2 }, fittings: {}, sonderprodukte: [] },
];
const offer = (over: Record<string, unknown> = {}) => ({
  activeOffer: "hl", offerNumber: "ANG2026-1208-110000", variantName: "Variante Premium",
  Kundendaten: { firstName: "Erika", lastName: "Muster" },
  hl: { hlConfigurator: { state, lines: [{ label: "Buche natur", category: "Treppe <Keller>", productId: "FF_01", qty: 4.1, price: 31.37, unit: "m" }] } },
  ...over,
});
const post = (body: unknown, headers: Record<string, string> = USER) => app.inject({ method: "POST", url: "/api/handlauf-plan/pdf", headers, payload: body as object });

beforeAll(async () => {
  const cfg = loadConfig({ NODE_ENV: "test", LOG_LEVEL: "silent", AUTH_SECRET: SECRET });
  app = await buildApp(cfg, {
    register: (a) => registerHandlaufPlan(a, {
      now: () => new Date("2026-12-08T10:00:00Z"),
      pdf: { htmlToPdf: async (html, opts) => { calls.push({ html, opts }); if (engine.fails) throw new Error("PDF engine error: HTTP 503"); return PDF; } },
    }),
  });
}, 120000);
afterAll(async () => { await app?.close(); });
beforeEach(() => { calls.length = 0; engine.fails = false; });

describe("Handlauf-Zeichnung", () => {
  it("one PDF with every configuration that has a drawing: name, facts, both views, the parts", async () => {
    const r = await post(offer());
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toBe("application/pdf");
    expect(r.headers["content-disposition"]).toBe('inline; filename="Handlauf-Zeichnung_ANG2026-1208-110000.pdf"');
    expect(r.rawPayload.equals(PDF)).toBe(true);
    const html = calls[0]!.html;
    for (const s of ["Handlauf-Zeichnung", "Angebot ANG2026-1208-110000 · Stand 08.12.2026", "Treppe &lt;Keller&gt;", "Innen · Handlauf links · Gesamtlänge 4,00 m",
      "Gegenseite", "Innen · Handlauf rechts", "Draufsicht · Pfeil zeigt treppauf", "Seitenansicht (abgewickelt)",
      "<th class=\"art\">Art.-Nr.</th><th>Teil</th>",
      "<td class=\"art\">01</td><td>Stahlrohr 35 mm · Buche natur</td><td class=\"num\">4,1</td><td>m</td>",
      "<td class=\"art\">H04</td><td>Handlaufhalter</td><td class=\"num\">6</td><td>Stk.</td>",
      "<td class=\"art\">SL01</td><td>Zuschnitt Stahlrohr</td><td class=\"num\">2</td><td>Stk.</td>",
      "<td class=\"art\">X1</td><td>Sonderhalter</td><td class=\"num\">1</td><td>Stk.</td>",
      "Schematische Darstellung, nicht maßstäblich."]) expect(html).toContain(s);
    expect(html.match(/<svg /g)).toHaveLength(4);
    expect(html).toContain('data-ghost="Gegenseite"'); // the other rail of the same staircase, faint
    expect(html).not.toContain("Alt ohne Zeichnung"); // a configuration without drawing is not drawn
    expect(html).not.toContain("<Keller>");
  });

  it("paper shows no empty points (the dashed „frei“ circles), only brackets and posts; a Sonderprodukt without article „—“", async () => {
    const free = { ...plan, sections: [{ len: 3, slope: "auf", points: ["x", "w", "w", "x"] }] };
    await post(offer({ hl: { hlConfigurator: { state: [{ ...state[0], plan: free, sonderprodukte: [{ name: "Ohne Nummer", price: 5, qty: 1 }] }] } } }));
    const html = calls[0]!.html;
    expect(html).not.toContain("· frei</title>");
    expect(html).not.toContain("stroke-dasharray");
    expect(html.match(/<title>A\d · Wandhalter<\/title>/g)).toHaveLength(4); // A2 and A3, in both views
    expect(html).toContain("<td class=\"art\">—</td><td>Ohne Nummer</td>");
  });

  it("no prices, no purchase data, no variant name, no customer name", async () => {
    await post(offer());
    const html = calls[0]!.html;
    for (const s of ["99,5", "99.5", "31,37", "31.37", "EUR", "€", "Preis", "Variante Premium", "Muster"]) expect(html).not.toContain(s);
  });

  it("no drawing in the offer: 204, no PDF made", async () => {
    expect((await post(offer({ hl: { hlConfigurator: { state: [state[2]], lines: [] } } }))).statusCode).toBe(204);
    expect((await post({ activeOffer: "bu" })).statusCode).toBe(204);
    expect(calls).toHaveLength(0);
  });

  it("the engine fails: 502 with the error shape; login required", async () => {
    engine.fails = true;
    const r = await post(offer());
    expect(r.statusCode).toBe(502);
    expect(r.json().error).toMatchObject({ code: "HANDLAUF_PLAN_PDF_FAILED", requestId: expect.any(String) });
    expect((await post(offer(), {})).statusCode).toBe(401);
  });
});
