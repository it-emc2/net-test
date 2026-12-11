// Management order 2026-12-11: a Badolux tray (catalogue tray DW…) gets no Stelzlager any more but
// its Unterbau — 2 × XPS-KF300-20 (4,24 €) and 4 × SOUDAL-2K-400 (5,18 €) per tray, in the
// Kleinmaterial group like the Stelzlager, whatever the Stelzlager box says. Hassmann/Slate trays
// keep the Stelzlager exactly as before. Same code as legacy (sync-with-legacy.test.ts);
// tests/unit/badolux-unterbau.test.js checks the old app.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { BADOLUX_BASE, createPricingEngine, hasBadoluxTray } from "../src/index.js";
import { cases, config, deps, fetchVigourNetPrices, ProductModel, products } from "./fixtures.js";

const engine = createPricingEngine(ProductModel, deps);
beforeAll(() => { vi.spyOn(console, "info").mockImplementation(() => {}); });
afterAll(() => { vi.restoreAllMocks(); });

const badolux = cases.find((c) => c.id === "offers-bu-KK-d46198")!; // DW011, no budgetMode, Stelzlager ticked (8)
const hassmann = cases.find((c) => c.id === "offers-bu-KK-d43bbe")!; // SLA12090, Stelzlager ticked (8)
const ids = (r: any) => r.materials.lines.map((l: any) => l.productId);
const line = (r: any, id: string) => r.materials.lines.find((l: any) => l.productId === id);
const dw = (c: typeof badolux, patch: Record<string, unknown>) => {
  const p: any = structuredClone(c.payload);
  p.duschwanne = { ...p.duschwanne, ...patch };
  return p;
};
const r2 = (n: number) => Math.round(n * 100) / 100;

describe("hasBadoluxTray: the catalogue tray decides, not the Produktlinie switch", () => {
  it.each([
    [{ chosenTrayProductId: "DW011" }, true], // offers from before the switch: no budgetMode
    [{ chosenTrayProductId: " dw021 ", budgetMode: "1" }, true],
    [{ chosenTrayProductId: "SLA12090", budgetMode: "1" }, false], // a pinned Hassmann tray under the Badolux line
    [{ chosenTrayProductId: null, budgetMode: "1" }, false], // tray switched off / only a free item
    [{}, false],
    [undefined, false],
  ])("%j → %s", (d, want) => expect(hasBadoluxTray(d)).toBe(want));
});

describe("Badolux tray: Unterbau instead of Stelzlager", () => {
  it("no PLA5282; 2 boards + 4 cans at the agreed prices, in Kleinmaterial", async () => {
    const r: any = await engine.computePrices(structuredClone(badolux.payload));
    expect(ids(r)).not.toContain("PLA5282");
    expect(line(r, "XPS-KF300-20")).toMatchObject({ qty: 2, unitPrice: 4.24, lineTotal: 8.48, category: "Kleinmaterial", label: "- 2 Stk Jackodur KF 300 GL 035 XPS-Platte 20 mm, gefiniert" });
    expect(line(r, "SOUDAL-2K-400")).toMatchObject({ qty: 4, unitPrice: 5.18, lineTotal: 20.72, category: "Kleinmaterial", label: "- 4 Stk SOUDAL Soudafoam 2K Schnellschaum 400 ml" });
  });

  it("material sum: 8 Stelzlager (8 × 2,69) out, 29,20 € base in", async () => {
    const r: any = await engine.computePrices(structuredClone(badolux.payload));
    const stelz = await engine.computePrices(dw(badolux, { chosenTrayProductId: "SLA12090" })) as any; // same offer on a Hassmann tray
    const trayDelta = r2(line(r, "DW011").lineTotal - line(stelz, "SLA12090").lineTotal);
    expect(r2(r.materials.sum - stelz.materials.sum - trayDelta)).toBe(r2(2 * 4.24 + 4 * 5.18 - 8 * 2.69));
  });

  it("also with the Stelzlager box unticked or a different Stelzlager count", async () => {
    for (const patch of [{ stelzlager: undefined }, { stelzlager: "PLA5282", stelzlagerQty: "12" }]) {
      const r: any = await engine.computePrices(dw(badolux, patch));
      expect(ids(r)).not.toContain("PLA5282");
      expect([line(r, "XPS-KF300-20")?.qty, line(r, "SOUDAL-2K-400")?.qty]).toEqual([2, 4]);
    }
  });

  it("once per tray, also under the Badolux line switch", async () => {
    const r: any = await engine.computePrices(dw(badolux, { budgetMode: "1" }));
    expect(ids(r).filter((i: string) => i === "XPS-KF300-20" || i === "SOUDAL-2K-400")).toEqual(["XPS-KF300-20", "SOUDAL-2K-400"]);
  });

  it("no tray (switched off): neither base nor Stelzlager from a stale box", async () => {
    const r: any = await engine.computePrices(dw(badolux, { chosenTrayProductId: null, stelzlager: undefined, budgetMode: "1" }));
    expect(ids(r).some((i: string) => ["PLA5282", "XPS-KF300-20", "SOUDAL-2K-400"].includes(i))).toBe(false);
  });
});

describe("Hassmann tray: Stelzlager exactly as before", () => {
  it("PLA5282 × 8, no base articles — the recorded result unchanged", async () => {
    const r: any = await engine.computePrices(structuredClone(hassmann.payload));
    expect(line(r, "PLA5282")).toMatchObject({ qty: 8, unitPrice: 2.69, label: "- 1 Set Stelzlager Pro justierbar 64–110 mm" });
    expect(ids(r).some((i: string) => i === "XPS-KF300-20" || i === "SOUDAL-2K-400")).toBe(false);
    expect((r as any).materials.sum).toBe((hassmann.expected as any).materials.sum);
  });
  it("Slate tray under the Badolux line (pinned): still Stelzlager", async () => {
    const r: any = await engine.computePrices(dw(hassmann, { budgetMode: "1" }));
    expect(ids(r)).toContain("PLA5282");
    expect(ids(r)).not.toContain("XPS-KF300-20");
  });
});

describe("quantities from the business config", () => {
  const withCfg = (extra: Record<string, unknown>) =>
    createPricingEngine(ProductModel, { ...deps, cfg: { get: (k: string, fb?: unknown) => (k in extra ? extra[k] : k in config ? config[k] : fb) } });
  it("BU_BADOLUX_XPS_QTY / BU_BADOLUX_FOAM_QTY are respected", async () => {
    const r: any = await withCfg({ BU_BADOLUX_XPS_QTY: 3, BU_BADOLUX_FOAM_QTY: 6 }).computePrices(structuredClone(badolux.payload));
    expect(line(r, "XPS-KF300-20")).toMatchObject({ qty: 3, lineTotal: 12.72 });
    expect(line(r, "SOUDAL-2K-400")).toMatchObject({ qty: 6, lineTotal: 31.08 });
  });
  it("0 bills none of that article; nonsense falls back to the default", async () => {
    const r: any = await withCfg({ BU_BADOLUX_XPS_QTY: 0, BU_BADOLUX_FOAM_QTY: "abc" }).computePrices(structuredClone(badolux.payload));
    expect(line(r, "XPS-KF300-20")).toBeUndefined();
    expect(line(r, "SOUDAL-2K-400")?.qty).toBe(4);
  });
  it("defaults: 2 and 4", () => expect(BADOLUX_BASE.map((b) => [b.productId, b.qtyKey, b.qty, b.price])).toEqual([
    ["XPS-KF300-20", "BU_BADOLUX_XPS_QTY", 2, 4.24], ["SOUDAL-2K-400", "BU_BADOLUX_FOAM_QTY", 4, 5.18],
  ]));
});

describe("articles missing in the product list: never 0 € in silence", () => {
  it("bills the agreed price and name, and logs an error", async () => {
    const without = {
      ...ProductModel,
      find: (q: { productId: { $in: string[] } }) => ({
        lean: async () => (q?.productId?.$in || []).filter((id) => !id.startsWith("XPS-") && !id.startsWith("SOUDAL-")).map((id) => products[id]).filter(Boolean),
      }),
    };
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const r: any = await createPricingEngine(without as typeof ProductModel, deps).computePrices(structuredClone(badolux.payload));
    expect(line(r, "XPS-KF300-20")).toMatchObject({ unitPrice: 4.24, lineTotal: 8.48, name: "Jackodur KF 300 GL 035 XPS-Platte 20 mm, gefiniert" });
    expect(line(r, "SOUDAL-2K-400")).toMatchObject({ unitPrice: 5.18, lineTotal: 20.72 });
    expect(err.mock.calls.map((c) => String(c[0])).filter((m) => /missing in Products/.test(m))).toHaveLength(2);
    err.mockRestore();
  });
  it("the product list's price wins once the article exists", async () => {
    const dearer = { ...ProductModel, find: (q: { productId: { $in: string[] } }) => ({ lean: async () => (q?.productId?.$in || []).map((id) => (id === "XPS-KF300-20" ? { ...products[id], price: 5 } : products[id])).filter(Boolean) }) };
    const r: any = await createPricingEngine(dearer as typeof ProductModel, deps).computePrices(structuredClone(badolux.payload));
    expect(line(r, "XPS-KF300-20")).toMatchObject({ unitPrice: 5, lineTotal: 10 });
  });
});

describe("stored offers", () => {
  const model = (doc: unknown) => ({ findOne: () => ({ select: () => ({ sort: () => ({ lean: async () => doc }) }) }) });
  const payload = () => ({ ...structuredClone(badolux.payload), offerNumber: "ANG-TEST-1" });
  const oldPricing = () => structuredClone(badolux.expected) as any;
  // the snapshot as saved before the change: Stelzlager instead of the base
  const beforeChange = () => {
    const p = oldPricing();
    p.materials.lines = p.materials.lines.filter((l: any) => !["XPS-KF300-20", "SOUDAL-2K-400"].includes(l.productId)).concat([{ productId: "PLA5282", qty: 8, unitPrice: 2.69, lineTotal: 21.52 }]);
    return p;
  };
  it("a sent (locked) offer keeps its stored price and lines — Stelzlager and all", async () => {
    const { computeFingerprint } = await import("../src/index.js");
    const stored = beforeChange();
    const e = createPricingEngine(ProductModel, { ...deps, OfferModel: model({ locked: true, pricing: stored, pricingFingerprint: computeFingerprint(payload()) }) as any });
    const r: any = await e.computePrices(payload());
    expect(r._locked).toBe(true);
    expect(ids(r)).toContain("PLA5282");
    expect(r.materials.lines).toEqual(stored.materials.lines);
  });
  it("an unsent draft with the old Stelzlager snapshot is calculated again (same fingerprint): base instead of Stelzlager", async () => {
    const { computeFingerprint } = await import("../src/index.js");
    const e = createPricingEngine(ProductModel, { ...deps, DraftModel: model({ pricing: beforeChange(), pricingFingerprint: computeFingerprint(payload()) }) as any });
    const r: any = await e.computePrices(payload());
    expect(ids(r)).not.toContain("PLA5282");
    expect(line(r, "XPS-KF300-20")?.qty).toBe(2);
  });
  it("…also when auto-recompute is switched off", async () => {
    const { computeFingerprint } = await import("../src/index.js");
    const cfg = { get: (k: string, fb?: unknown) => (k === "AUTO_RECOMPUTE_PRICING" ? false : k in config ? config[k] : fb) };
    const e = createPricingEngine(ProductModel, { cfg, fetchVigourNetPrices, DraftModel: model({ pricing: beforeChange(), pricingFingerprint: "other" }) as any });
    const r: any = await e.computePrices(payload());
    expect(r._stale).toBeUndefined();
    expect(ids(r)).not.toContain("PLA5282");
  });
  it("a draft already priced with the base is still served from its snapshot", async () => {
    const { computeFingerprint } = await import("../src/index.js");
    const snap = { ...oldPricing(), marker: "cached" };
    const e = createPricingEngine(ProductModel, { ...deps, DraftModel: model({ pricing: snap, pricingFingerprint: computeFingerprint(payload()) }) as any });
    const r: any = await e.computePrices(payload());
    expect(r.marker).toBe("cached");
  });
});
