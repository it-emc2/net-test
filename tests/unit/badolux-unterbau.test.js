/**
 * Management order 2026-12-11: a Badolux tray (catalogue tray DW…) gets no Stelzlager any more but
 * its Unterbau — 2 × XPS-KF300-20 (4,24 €) and 4 × SOUDAL-2K-400 (5,18 €) per tray, whatever the
 * Stelzlager box says. Hassmann/Slate trays keep the Stelzlager exactly as before. The same rule in
 * the v2 engine: v2/packages/pricing/test/badolux-unterbau.test.ts. Angebotscheck: the Stelzlager
 * box is not asked for a Badolux tray, its Unterbau must be in the material instead.
 */
import { jest } from "@jest/globals";
import pricingCore, { BADOLUX_BASE, hasBadoluxTray } from "../../src/logic/pricing-core.js";
import { readSelection, runAngebotscheck } from "../../src/public/angebotscheck.js";
import { CONFIG_SCHEMA } from "../../src/services/configService.js";

const PRODUCTS = {
  DW011: { productId: "DW011", name: "Mineral Duschwanne SMC 80x170", price: 203.49, source: "badolux", widthCm: 80, lengthCm: 170, heightCm: 2.6 },
  SLA12090: { productId: "SLA12090", name: "Duschwanne Slate 120x90x3cm Mineralguss weiss Nuovvo", price: 368.55, source: "hassmann", widthCm: 120, lengthCm: 90, heightCm: 3 },
  PLA5282: { productId: "PLA5282", name: "Stelzlager Pro justierbar 64–110 mm", price: 2.69 },
  "XPS-KF300-20": { productId: "XPS-KF300-20", name: "Jackodur KF 300 GL 035 XPS-Platte 20 mm, gefiniert", price: 4.24, source: "HausWerk.shop" },
  "SOUDAL-2K-400": { productId: "SOUDAL-2K-400", name: "SOUDAL Soudafoam 2K Schnellschaum 400 ml", price: 5.18, source: "HausWerk.shop" },
};
let missing = [];
const ProductModel = {
  find: (q) => {
    const docs = (q?.productId?.$in || []).filter((id) => !missing.includes(id)).map((id) => PRODUCTS[id]).filter(Boolean);
    return { lean: async () => docs, select: () => ({ lean: async () => docs }) };
  },
  findOne: (q) => ({ lean: async () => PRODUCTS[q?.productId] || null }),
};
const noDoc = { findOne: () => ({ select: () => ({ sort: () => ({ lean: async () => null }) }) }) };
const engine = (cfgValues = {}) => pricingCore(ProductModel, {
  cfg: { get: (k, def) => (k in cfgValues ? cfgValues[k] : def) },
  fetchVigourNetPrices: async () => new Map(),
  OfferModel: noDoc,
  DraftModel: noDoc,
});
const price = (duschwanne, cfgValues) =>
  engine(cfgValues).computePrices({
    activeOffer: "bu", Kundendaten: { payer: "Selbstzahler" },
    duschwanne: { stelzlager: "PLA5282", stelzlagerQty: "8", ...duschwanne },
    wandverkleidung: {}, optional: {}, rabatt: {}, Arbeitszeit: {},
  });
const line = (r, id) => r.materials.lines.find((l) => l.productId === id);
const ids = (r) => r.materials.lines.map((l) => l.productId);

let info;
beforeAll(() => { info = jest.spyOn(console, "info").mockImplementation(() => {}); });
afterAll(() => info.mockRestore());
afterEach(() => { missing = []; });

describe("pricing", () => {
  test("Badolux tray: no Stelzlager, 2 boards + 4 cans, totals 8,48 + 20,72 €", async () => {
    const r = await price({ chosenTrayProductId: "DW011" });
    expect(ids(r)).not.toContain("PLA5282");
    expect(line(r, "XPS-KF300-20")).toMatchObject({ qty: 2, unitPrice: 4.24, lineTotal: 8.48, category: "Kleinmaterial" });
    expect(line(r, "SOUDAL-2K-400")).toMatchObject({ qty: 4, unitPrice: 5.18, lineTotal: 20.72, category: "Kleinmaterial" });
  });

  test("Badolux tray with the Stelzlager box unticked: the base all the same", async () => {
    const r = await price({ chosenTrayProductId: "DW011", stelzlager: undefined });
    expect([line(r, "XPS-KF300-20")?.qty, line(r, "SOUDAL-2K-400")?.qty]).toEqual([2, 4]);
  });

  test("Hassmann tray: 8 Stelzlager as before, no base", async () => {
    const r = await price({ chosenTrayProductId: "SLA12090" });
    expect(line(r, "PLA5282")).toMatchObject({ qty: 8, unitPrice: 2.69, lineTotal: 21.52, label: "- 1 Set Stelzlager Pro justierbar 64–110 mm" });
    expect(ids(r)).not.toContain("XPS-KF300-20");
    expect(ids(r)).not.toContain("SOUDAL-2K-400");
  });

  test("the tray decides, not the Produktlinie switch", async () => {
    expect(ids(await price({ chosenTrayProductId: "DW011" }))).toContain("XPS-KF300-20"); // no budgetMode (older offers)
    expect(ids(await price({ chosenTrayProductId: "SLA12090", budgetMode: "1" }))).toContain("PLA5282");
    expect(hasBadoluxTray({ chosenTrayProductId: null, budgetMode: "1" })).toBe(false);
  });

  test("quantities from the business config", async () => {
    const r = await price({ chosenTrayProductId: "DW011" }, { BU_BADOLUX_XPS_QTY: 3, BU_BADOLUX_FOAM_QTY: 6 });
    expect([line(r, "XPS-KF300-20").lineTotal, line(r, "SOUDAL-2K-400").lineTotal]).toEqual([12.72, 31.08]);
    const none = await price({ chosenTrayProductId: "DW011" }, { BU_BADOLUX_XPS_QTY: 0 });
    expect(line(none, "XPS-KF300-20")).toBeUndefined();
  });

  test("the config schema holds both quantities with the defaults 2 and 4", () => {
    const by = Object.fromEntries(CONFIG_SCHEMA.map((d) => [d.key, d.value]));
    expect([by.BU_BADOLUX_XPS_QTY, by.BU_BADOLUX_FOAM_QTY]).toEqual([2, 4]);
    expect(BADOLUX_BASE.map((b) => b.qty)).toEqual([2, 4]);
  });

  test("an article missing in the product list bills the agreed price, loudly — never 0 €", async () => {
    missing = ["XPS-KF300-20", "SOUDAL-2K-400"];
    const err = jest.spyOn(console, "error").mockImplementation(() => {});
    const r = await price({ chosenTrayProductId: "DW011" });
    expect(line(r, "XPS-KF300-20")).toMatchObject({ unitPrice: 4.24, name: "Jackodur KF 300 GL 035 XPS-Platte 20 mm, gefiniert" });
    expect(line(r, "SOUDAL-2K-400")).toMatchObject({ unitPrice: 5.18 });
    expect(err.mock.calls.filter((c) => /missing in Products/.test(String(c[0])))).toHaveLength(2);
    err.mockRestore();
  });
});

describe("Angebotscheck: Zubehör zur Duschwanne", () => {
  const ACCESSORIES = ["TRWDB", "AGD9060", "KM02", "PLA5282"];
  const page = (trayId, ticked) => {
    document.body.innerHTML =
      '<input type="checkbox" name="duschwanne[workTasks][]" value="install_tray" checked />' +
      `<input type="hidden" id="chosenTrayProductId" value="${trayId}" />` +
      ACCESSORIES.map((pid) => `<input type="checkbox" data-product-id="${pid}" ${ticked.includes(pid) ? "checked" : ""} />`).join("");
  };
  const pricing = (extra = []) => ({
    servicesDisplayUI: { sum: 1, lines: [{ label: "Montage", lineTotal: 1 }] },
    materialsDisplayUI: { sum: 1, lines: [{ productId: "DW011", category: "Duschwanne", qty: 1, lineTotal: 1 }, ...extra] },
    optionalDisplayUI: { sum: 0, lines: [] },
  });
  const BASE = [{ productId: "XPS-KF300-20", qty: 2, lineTotal: 8.48 }, { productId: "SOUDAL-2K-400", qty: 4, lineTotal: 20.72 }];
  const zubehoer = (p) => runAngebotscheck(p, readSelection(p)).groups.flatMap((g) => g.rows).find((r) => r.id === "duschwanne-zubehoer");

  test("Badolux tray: Stelzlager box unticked is fine when the base is in the material", () => {
    page("DW011", ["TRWDB", "AGD9060", "KM02"]);
    expect(zubehoer(pricing(BASE)).status).toBe("gruen");
  });
  test("Badolux tray without the base in the material: red, naming the articles, not Stelzlager", () => {
    page("DW011", ACCESSORIES);
    const r = zubehoer(pricing([BASE[1]]));
    expect(r.status).toBe("rot");
    expect(r.details).toEqual(["Unterbau fehlt im Material: Jackodur KF 300 GL 035 XPS-Platte 20 mm, gefiniert (XPS-KF300-20)."]);
  });
  test("Hassmann tray: Stelzlager still asked for", () => {
    page("SLA12090", ["TRWDB", "AGD9060", "KM02"]);
    expect(zubehoer(pricing()).details).toEqual(["Nicht gewählt: Stelzlager höhenverstellbar Set."]);
  });
});
