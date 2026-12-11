// Accounting API (ADR 047): the pure mappings — cents, printed positions, calculation split,
// financing / payment terms — on plain pricing objects (no database).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { toCents } from "../src/modules/accounting/cents.js";
import { buLikeTotals, detailLines, printedPositions } from "../src/modules/accounting/positions.js";
import { calculationOf, isLohnLine } from "../src/modules/accounting/calculation.js";
import { KK_TERMS, SZ_TERMS, financingOf, payerOf } from "../src/modules/accounting/financing.js";
import { presentedKey } from "../src/modules/accounting/guard.js";
import { KK_PAYMENT_OPTIONS } from "../src/modules/documents/ported/signing-docs.js";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const cases: any[] = JSON.parse(readFileSync(ROOT + "tests/golden/fixtures/pricing/cases.json", "utf8"));
const kk = cases.find((c) => c.id === "offers-bu-KK-d46198")!;
const noSigning = { angebotSignedOnline: false, termIdx: null, conflicting: false };

describe("cents", () => {
  it("rounds engine values to whole cents and never invents a value", () => {
    expect(toCents(1438.52)).toBe(143852);
    expect(toCents(1511.8999999999999)).toBe(151190);
    expect(toCents(0.1 + 0.2)).toBe(30);
    expect(toCents(-252.1)).toBe(-25210);
    expect(toCents(-0.001)).toBe(0);
    expect(toCents(null)).toBeNull();
    expect(toCents(undefined)).toBeNull();
    expect(toCents("abc")).toBeNull();
  });
});

describe("positions", () => {
  it("BU: 001 = services.sum, 002 = material_plus_aufschlag, totals as printed", () => {
    const pos = printedPositions(kk.expected, kk.payload);
    expect(pos.map((p) => [p.pos, p.kind, p.total_net_cents])).toEqual([["001", "service", 143852], ["002", "material", 169182]]);
    expect(buLikeTotals(kk.expected)).toEqual({ net_cents: 313034, vat_cents: 59476, gross_cents: 372510, vat_rate: 0.19 });
  });

  it("bonus rows: Aktion first (003), Neukundenbonus next (004); positions add up to the net", () => {
    const p = { ...kk.expected, grabBonusMaterial: 100, grabBonusArbeit: 47.06, bonusNeuNet: 252.1, flags: { bonus_neu: true, bonus_Haltegriff: true } };
    const pos = printedPositions(p, { ...kk.payload, pricingRules: { grabBonusRefId: "CLPESG30" } });
    expect(pos.map((x) => [x.pos, x.kind, x.title, x.total_net_cents])).toEqual([
      ["001", "service", "Auszuführende Arbeiten", 143852 + 4706],
      ["002", "material", "Material für Badumbau", 169182 + 10000],
      ["003", "aktion", "Aktion", -14706],
      ["004", "bonus_discount", "Neukundenbonus", -25210],
    ]);
  });

  it("old snapshot without the Aktion display values: the printed 0,00 € row; legacy bonus amount 252,10 €", () => {
    const { grabBonusMaterial, grabBonusArbeit, bonusNeuNet, ...old } = kk.expected;
    const pos = printedPositions({ ...old, flags: {} }, { rabatt: { bonusGrab: true, bonus300: true } });
    expect(pos.slice(2).map((x) => [x.pos, x.kind, x.total_net_cents])).toEqual([["003", "aktion", 0], ["004", "bonus_discount", -25210]]);
  });

  it("detail lines: kind from the engine key, quantities only from numeric fields", () => {
    const lines = detailLines(kk.expected);
    const svc = lines.filter((l) => l.parent_pos === "001");
    expect(svc.find((l) => l.ref === "kilometer")).toMatchObject({ kind: "ancillary", quantity: null, unit_price_net_cents: null, total_net_cents: 9555 });
    expect(svc.find((l) => l.ref === "facharbeiter")).toMatchObject({ kind: "service", quantity: 7, unit: "Std", unit_price_net_cents: 13900, total_net_cents: 97300 });
    expect(svc.filter((l) => l.kind === "ancillary").map((l) => l.ref)).toEqual(["fahrzeug", "werkzeuge", "beraeumung", "kilometer"]);
    expect(lines.filter((l) => l.parent_pos === "002").every((l) => l.kind === "material" && l.price_basis === "material_line_net")).toBe(true);
    expect(lines.every((l) => l.level === "line" && l.pos === null)).toBe(true);
  });
});

describe("calculation", () => {
  it("the split of the page „Selbstzahler – Arbeitskostenanteil“", () => {
    const c = calculationOf(kk.expected, kk.payload);
    expect(c.labour).toMatchObject({ total_net_cents: 97300 + 27797, on_site_net_cents: 97300, travel_net_cents: 27797 });
    expect(c.ancillary).toEqual({ vehicle_net_cents: 8000, machines_tools_net_cents: 750, site_clearance_net_cents: 450, km_net_cents: 9555, total_net_cents: 18755 });
    expect(c.employees).toHaveLength(2);
    expect(c.employees![1]).toMatchObject({ label: "Mitarbeiter 2", rate_travel_net_cents: 3500, travel_net_cents: 9310 });
    expect(c.material).toMatchObject({ markup_rate: 0.35, markup_net_cents: 43862, markup_base_net_cents: 125320 });
    expect(c.basis_note).toMatch(/billing rates/);
  });

  it("no timeBreakdown (old offer): employees null, not_stored — never today's rates", () => {
    const p = structuredClone(kk.expected);
    delete p.services.timeBreakdown;
    const c = calculationOf(p, kk.payload);
    expect(c.employees).toBeNull();
    expect(c.employees_null_reason).toEqual(expect.objectContaining({ reason: "not_stored" }));
    expect(c.labour).toMatchObject({ total_net_cents: 125097, on_site_net_cents: null, travel_net_cents: null });
  });

  it("Lohn rule = kalkulation.ts classifyCostType", () => {
    expect(isLohnLine({ key: "reisezeit" })).toBe(true);
    expect(isLohnLine({ label: "- 2 Std Anfahrt" })).toBe(true);
    expect(isLohnLine({ key: "kilometer", label: "- 273 km Kilometerpauschale" })).toBe(false);
  });
});

describe("financing", () => {
  const sz = (selfPay: number, extra: object = {}) => ({ services: { payer: "SZ" }, total: selfPay, selfPayAmount: selfPay, subsidyAmount: 0, subsidyAmount_max: 0, ...extra });
  const kkP = (selfPay: number) => ({ services: { payer: "KK" }, total: selfPay + 4180, selfPayAmount: selfPay, subsidyAmount: 4180, subsidyAmount_max: 4180 });

  it("payer as the document reads it", () => {
    expect(payerOf({ services: { payer: "KK" } }, {})).toBe("Kassenkunde");
    expect(payerOf({}, { Kundendaten: { payer: "Selbstzahler" } })).toBe("Selbstzahler");
    expect(payerOf({}, {})).toBeNull();
  });

  it("labels match the signing page (KK) and the printed lines (SZ)", () => {
    expect(KK_TERMS.map((t) => t.label)).toEqual(KK_PAYMENT_OPTIONS);
    expect(SZ_TERMS.map((t) => t.pct)).toEqual([20, 30, 40]);
  });

  it.each([
    [0, 20, 0, 200000, 40000, 0, 40000],
    [1, 30, 1, 200000, 60000, 600, 59400],
    [2, 40, 2, 200000, 80000, 1600, 78400],
  ])("Selbstzahler option %i: %i %% down payment, %i %% Skonto", (idx, pct, skonto, basis, amount, sk, due) => {
    const f = financingOf({ pricing: sz(2000), payload: {}, signing: { angebotSignedOnline: true, termIdx: idx, conflicting: false }, kkThreshold: 2000 });
    expect(f.payment_term).toMatchObject({ code: SZ_TERMS[idx]!.code, source: "online_signature" });
    expect(f.down_payment).toEqual(expect.objectContaining({ computed: true, percent: pct, skonto_percent: skonto, basis_gross_cents: basis, amount_gross_cents: amount, skonto_cents: sk, due_gross_cents: due }));
    expect(f.kasse_share_approved_cents).toBeNull();
    expect(f.beihilfe).toBeNull();
  });

  it("Selbstzahler signed on paper: term unknown, no down payment", () => {
    const f = financingOf({ pricing: sz(2000), payload: {}, signing: noSigning, kkThreshold: 2000 });
    expect(f.payment_term).toMatchObject({ code: "unknown", source: "unknown" });
    expect(f.down_payment).toBeNull();
    expect(f.down_payment_null_reason).toMatchObject({ reason: "not_signed_online" });
  });

  it("Kassenkunde above the threshold: Flexibel / Sparen from the signature", () => {
    const flex = financingOf({ pricing: kkP(3000), payload: {}, signing: { angebotSignedOnline: true, termIdx: 0, conflicting: false }, kkThreshold: 2000 });
    expect(flex).toMatchObject({ payer: "Kassenkunde", kasse_share_requested_cents: 418000, self_pay_gross_cents: 300000, payment_term: { code: "kk_flexibel_50" } });
    expect(flex.down_payment).toMatchObject({ amount_gross_cents: 150000, skonto_cents: 0, due_gross_cents: 150000 });
    const spar = financingOf({ pricing: kkP(3000), payload: {}, signing: { angebotSignedOnline: true, termIdx: 1, conflicting: false }, kkThreshold: 2000 });
    expect(spar.down_payment).toMatchObject({ amount_gross_cents: 300000, skonto_cents: 6000, due_gross_cents: 294000 });
  });

  it("Kassenkunde below the threshold: the one fixed term", () => {
    const f = financingOf({ pricing: kkP(1500), payload: {}, signing: noSigning, kkThreshold: 2000 });
    expect(f.payment_term).toMatchObject({ code: "kk_100_sofort", source: "fixed_below_threshold" });
    expect(f.down_payment).toMatchObject({ percent: 100, due_gross_cents: 150000 });
    // signed online without a term (no choice was offered): fixed, whatever today's threshold
    const g = financingOf({ pricing: kkP(2500), payload: {}, signing: { angebotSignedOnline: true, termIdx: null, conflicting: false }, kkThreshold: 2000 });
    expect(g.payment_term).toMatchObject({ code: "kk_100_sofort", source: "fixed_below_threshold" });
  });

  it("Kassenkunde above the threshold, not signed online: unknown; no Eigenanteil: no term", () => {
    expect(financingOf({ pricing: kkP(3000), payload: {}, signing: noSigning, kkThreshold: 2000 }).down_payment).toBeNull();
    const none = financingOf({ pricing: kkP(0), payload: {}, signing: noSigning, kkThreshold: 2000 });
    expect(none.payment_term).toBeNull();
    expect(none.payment_term_null_reason).toMatchObject({ reason: "no_self_pay" });
  });

  it("conflicting signatures and a Selbstzahler with Zuschuss give no down payment", () => {
    expect(financingOf({ pricing: sz(2000), payload: {}, signing: { angebotSignedOnline: true, termIdx: null, conflicting: true }, kkThreshold: 2000 }).payment_term_null_reason).toMatchObject({ reason: "conflicting_signatures" });
    const amb = financingOf({ pricing: sz(1000, { subsidyAmount: 4180, subsidyAmount_max: 4180 }), payload: {}, signing: { angebotSignedOnline: true, termIdx: 0, conflicting: false }, kkThreshold: 2000 });
    expect(amb.down_payment_null_reason).toMatchObject({ reason: "basis_ambiguous" });
  });
});

describe("key header", () => {
  it("Bearer or X-API-Key; two different keys are refused", () => {
    expect(presentedKey({ authorization: "Bearer abc" })).toBe("abc");
    expect(presentedKey({ "x-api-key": "abc" })).toBe("abc");
    expect(presentedKey({ authorization: "Bearer abc", "x-api-key": "xyz" })).toBeNull();
    expect(presentedKey({ authorization: "Basic abc" })).toBe("");
  });
});
