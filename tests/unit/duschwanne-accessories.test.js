/**
 * Duschwanne accessories by line (decided 2026-10-19): the Ablaufgarnitur is the
 * Siphon Bridge 90 (PR95DW001) on the Standard (Badolux) line and AGD9060 on
 * Premium; Kleinmaterial is KM02 on both — AC004 is not used any more.
 * Owner 2026-12-01: the Premium drain is TRAGD9060 (successor of AGD9060, 17.46 €) once
 * the product list has it; without the record the line stays AGD9060 as before.
 */
import pricingCore from "../../src/logic/pricing-core.js";

const PRODUCTS = {
  AGD9060: { productId: "AGD9060", name: "Ablaufgarnitur", price: 20.2 },
  PR95DW001: { productId: "PR95DW001", name: "Siphon Bridge 90", price: 25.08, source: "badolux" },
  KM02: { productId: "KM02", name: "Kleinmaterial groß", price: 150 },
  AGB001: { productId: "AGB001", name: "Abfluss", price: 33.42 },
  AC004: { productId: "AC004", name: "1KU-PU-Kleber", price: 7.59 },
};
const TRAGD9060 = { productId: "TRAGD9060", name: "Ablaufgarnitur", price: 17.46 };
let withSuccessor = false;
let vigor = new Map(); // what the "vigor" DB answers for the successor
const ProductModel = {
  find: (q) => {
    const list = withSuccessor ? { ...PRODUCTS, TRAGD9060 } : PRODUCTS;
    const docs = (q?.productId?.$in || []).map((id) => list[id]).filter(Boolean);
    return { lean: async () => docs, select: () => ({ lean: async () => docs }) };
  },
  findOne: () => ({ lean: async () => null }),
};
const noDoc = { findOne: () => ({ select: () => ({ lean: async () => null }), lean: async () => null }) };
const { computePrices } = pricingCore(ProductModel, {
  cfg: { get: (_k, def) => def },
  fetchVigourNetPrices: async (ids) => new Map([...vigor].filter(([id]) => ids.includes(id))),
  OfferModel: noDoc,
  DraftModel: noDoc,
});

const lines = async (duschwanne) =>
  (await computePrices({
    activeOffer: "bu",
    Kundendaten: { payer: "Selbstzahler" },
    duschwanne: { drainSet: "on", smallMaterial: "on", ...duschwanne },
    wandverkleidung: {}, optional: {}, rabatt: {}, Arbeitszeit: {},
  })).materials.lines;
const ids = async (duschwanne) => (await lines(duschwanne)).map((l) => l.productId);

afterEach(() => { withSuccessor = false; vigor = new Map(); });

test("Premium without a TRAGD9060 record: AGD9060 + KM02, as before", async () => {
  expect(await ids({})).toEqual(["AGD9060", "KM02"]);
  const drain = (await lines({}))[0];
  expect(drain).toMatchObject({ productId: "AGD9060", unitPrice: 20.2, lineTotal: 20.2 });
});

test("Premium with a TRAGD9060 record: TRAGD9060 at 17.46 + KM02", async () => {
  withSuccessor = true;
  expect(await ids({})).toEqual(["TRAGD9060", "KM02"]);
  const drain = (await lines({}))[0];
  expect(drain).toMatchObject({ productId: "TRAGD9060", name: "Ablaufgarnitur", unitPrice: 17.46, lineTotal: 17.46 });
});

test("Standard with a TRAGD9060 record: still the Siphon Bridge 90", async () => {
  withSuccessor = true;
  expect(await ids({ budgetMode: "1" })).toEqual(["PR95DW001", "KM02"]);
});

test("Standard: Siphon Bridge 90 + KM02, no AGB001 / AC004 (also not via the retired extra row)", async () => {
  expect(await ids({ budgetMode: "1", drainBadolux: "on" })).toEqual(["PR95DW001", "KM02"]);
});

// Owner 2026-12-01: TRAGD9060 is maintained in the "vigor" DB (GC price) — no record in the
// product list is needed; the name is the replaced article's.
test("Premium, TRAGD9060 only in the vigor DB: TRAGD9060 at vigor's price, name of AGD9060", async () => {
  vigor = new Map([["TRAGD9060", 17.46]]);
  expect(await ids({})).toEqual(["TRAGD9060", "KM02"]);
  expect((await lines({}))[0]).toMatchObject({ productId: "TRAGD9060", name: "Ablaufgarnitur", unitPrice: 17.46, lineTotal: 17.46 });
});

test("Premium, vigor's price wins over the product list's", async () => {
  withSuccessor = true;
  vigor = new Map([["TRAGD9060", 18.1]]);
  expect((await lines({}))[0]).toMatchObject({ productId: "TRAGD9060", unitPrice: 18.1 });
});
