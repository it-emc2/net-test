// Owner 2026-12-01: AGD9060 (Ablaufgarnitur, Premium line) is no longer orderable; its
// successor TRAGD9060 (17.46 € net) is billed once the product list has it. Without the
// record the offer stays exactly as recorded (AGD9060) — the golden master covers that path,
// this file the switch itself. Same code as legacy (sync-with-legacy.test.ts).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createPricingEngine } from "../src/index.js";
import { cases, deps, ProductModel, products } from "./fixtures.js";

const TRAGD9060 = { ...products.AGD9060, productId: "TRAGD9060", price: 17.46 };
const withSuccessor = {
  ...ProductModel,
  find: (q: { productId: { $in: string[] } }) => ({
    lean: async () => (q?.productId?.$in || []).map((id) => (id === "TRAGD9060" ? TRAGD9060 : products[id])).filter(Boolean),
  }),
};
const recorded = createPricingEngine(ProductModel, deps);
const switched = createPricingEngine(withSuccessor as typeof ProductModel, deps);
beforeAll(() => { vi.spyOn(console, "info").mockImplementation(() => {}); });
afterAll(() => { vi.restoreAllMocks(); });

const premium = cases.find((c) => ((c.expected as any).materials?.lines || []).some((l: any) => l.productId === "AGD9060"))!;
const drain = (r: any) => r.materials.lines.find((l: any) => /^(TR)?AGD9060$|^PR95DW001$/.test(l.productId));

describe("Ablaufgarnitur AGD9060 → TRAGD9060", () => {
  it("without a TRAGD9060 record: AGD9060 at 20.20, as recorded", async () => {
    const r: any = await recorded.computePrices(structuredClone(premium.payload));
    expect(drain(r)).toMatchObject({ productId: "AGD9060", unitPrice: 20.2, lineTotal: 20.2 });
  });

  it("with a TRAGD9060 record: TRAGD9060 at 17.46, same name, material sum 2.74 € lower", async () => {
    const before: any = await recorded.computePrices(structuredClone(premium.payload));
    const r: any = await switched.computePrices(structuredClone(premium.payload));
    expect(drain(r)).toMatchObject({ productId: "TRAGD9060", name: products.AGD9060!.name, unitPrice: 17.46, lineTotal: 17.46 });
    expect(r.materials.lines.some((l: any) => l.productId === "AGD9060")).toBe(false);
    expect(Math.round((before.materials.sum - r.materials.sum) * 100) / 100).toBe(2.74);
  });

  it("Standard line: the Siphon Bridge 90 also with a TRAGD9060 record", async () => {
    const payload: any = structuredClone(premium.payload);
    payload.duschwanne = { ...payload.duschwanne, budgetMode: "1" };
    const r: any = await switched.computePrices(payload);
    expect(drain(r)?.productId).toBe("PR95DW001");
  });

  // The successor is maintained in the "vigor" DB (GC price, owner 2026-12-01): no record in
  // the product list is needed then.
  describe("from the vigor DB", () => {
    const live = (price: number | null, fail = false) => createPricingEngine(ProductModel, {
      ...deps,
      fetchVigourNetPrices: async (ids: string[]) => {
        if (fail && ids.includes("TRAGD9060")) throw new Error("vigor down");
        const m = await deps.fetchVigourNetPrices(ids);
        if (price != null && ids.includes("TRAGD9060")) m.set("TRAGD9060", price);
        return m;
      },
    });
    it("vigor has TRAGD9060, the product list does not: TRAGD9060 at vigor's price, name of AGD9060", async () => {
      const r: any = await live(17.46).computePrices(structuredClone(premium.payload));
      expect(drain(r)).toMatchObject({ productId: "TRAGD9060", name: products.AGD9060!.name, unitPrice: 17.46, lineTotal: 17.46 });
      expect(r.materials.lines.some((l: any) => l.productId === "AGD9060")).toBe(false);
    });
    it("vigor's price wins over the product list's", async () => {
      const e = createPricingEngine(withSuccessor as typeof ProductModel, { ...deps, fetchVigourNetPrices: async (ids: string[]) => { const m = await deps.fetchVigourNetPrices(ids); if (ids.includes("TRAGD9060")) m.set("TRAGD9060", 18.1); return m; } });
      const r: any = await e.computePrices(structuredClone(premium.payload));
      expect(drain(r)).toMatchObject({ productId: "TRAGD9060", unitPrice: 18.1 });
    });
    it("vigor without a usable price or unreachable: AGD9060 as recorded", async () => {
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      for (const e of [live(0), live(null, true)]) {
        const r: any = await e.computePrices(structuredClone(premium.payload));
        expect(drain(r)).toMatchObject({ productId: "AGD9060", unitPrice: 20.2 });
      }
      err.mockRestore();
    });
  });
});
