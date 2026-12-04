// Kosten: change a single position (U-014, ADR 024) — the rules of today's add-on kosten-edit.js.
import { lineEditDeltas } from "@oc/pricing";
import { describe, expect, it } from "vitest";
import { check, description, draftOf, editable, findLine, lineEditsOf, lowWarning, num, putEdit, qtyPrefix, shownEdit, summary, targetsOf, withLineEdits, type LineEdit, type Target } from "../src/features/steps/kosten/edit-rules.js";
import { eur, sections } from "../src/features/steps/kosten/rules.js";

const PANEL = { productId: "V1", label: "- 2 Stk Paneel VIGOUR weiß", qty: 2, unitPrice: 100, lineTotal: 200, category: "Wandverkleidung" };
const GRAB = { productId: "G1", label: "- 1 Stk Haltegriff", qty: 1, unitPrice: 50, lineTotal: 50, source: "optional" };
const KM = { key: "kilometer", label: "- Kilometerpauschale", amount: 30 };
const WORK = { key: "facharbeiter", label: "- 5 Std Facharbeiter", qty: 5, unitPrice: 80, amount: 400 };
const PRICE = { services: { sum: 430, lines: [WORK, KM] }, materials: { sum: 250, lines: [PANEL, GRAB] }, materialsDisplayUI: { sum: 200, lines: [PANEL] }, optionalDisplayUI: { sum: 50, lines: [GRAB] }, taxRate: 0.19 };
const target = (id: string, source = ""): Target => {
  const t = [...targetsOf(sections(PRICE), PRICE).values()].find((x) => x.id === id && x.source === source);
  if (!t) throw new Error(`no target ${id}`);
  return t;
};
/** stored exactly as today's UI stores it (OfferOverrides.js cleanLines) */
const OLD: LineEdit = { block: "material", id: "V1", source: "", origLabel: "- 2 Stk Paneel VIGOUR weiß", label: "Paneel matt", unitPriceNet: 90, origUnitPriceNet: 100, reason: "Sonderpreis" };

describe("Kosten edit — which positions", () => {
  it("types Badumbau, Badewannentür, Handlauf, Badelift", () => {
    expect(["bu", "bwt", "hl", "bl", "ah", "wd", "hms", null].map(editable)).toEqual([true, true, true, true, false, false, false, false]);
  });
  it("material by article and source, work by key; every priced row of the page, optional ones too", () => {
    expect(findLine(PRICE, "V1", "")?.block).toBe("material");
    expect(findLine(PRICE, "G1", "")).toBeNull();
    expect(findLine(PRICE, "G1", "optional")?.block).toBe("material");
    expect(findLine(PRICE, "kilometer", "")?.block).toBe("services");
    expect([...targetsOf(sections(PRICE), PRICE).values()].map((t) => t.key)).toEqual(["services|facharbeiter|", "services|kilometer|", "material|V1|", "material|G1|optional"]);
  });
  it("the same position listed twice: only the first row carries the change", () => {
    const twice = { ...PRICE, materialsDisplayUI: { sum: 400, lines: [PANEL, { ...PANEL, category: "Fußboden" }] } };
    const list = sections(twice), t = targetsOf(list, twice);
    expect(list.flatMap((s) => s.rows).filter((r) => !("subtitle" in r) && r.id === "V1").map((r) => t.has(r))).toEqual([true, false]);
  });
  it("a line without unit price is changed by its amount", () => {
    expect(target("kilometer")).toMatchObject({ hasUnit: false, qty: 1, unit: 30 });
    expect(target("facharbeiter")).toMatchObject({ hasUnit: true, qty: 5, unit: 80 });
  });
  it("description: what the document prints, without brand and quantity; the quantity stays in front", () => {
    expect([description(PANEL.label), qtyPrefix(PANEL.label)]).toEqual(["Paneel weiß", "2 Stk "]);
    expect([description("- 1,5 m² Fliese TRINNITY grau"), qtyPrefix("- 1,5 m² Fliese TRINNITY grau")]).toEqual(["Fliese grau", "1,5 m² "]);
  });
});

describe("Kosten edit — the form", () => {
  it("opens with the catalogue values, or the stored change", () => {
    expect(draftOf(target("V1"), undefined)).toEqual({ desc: "Paneel weiß", price: "100,00", reason: "" });
    expect(draftOf(target("V1"), OLD)).toEqual({ desc: "Paneel matt", price: "90,00", reason: "Sonderpreis" });
  });
  it("German numbers", () => {
    expect([num("12,5"), num("1.234,50 €"), num("12.5"), num(""), num("abc")]).toEqual([12.5, 1234.5, 12.5, null, NaN]);
  });
  it("warning only when more than 20 % below the catalogue price (no hard limit)", () => {
    const t = target("V1");
    expect(lowWarning(t, "80,00")).toBe(""); // exactly −20 %
    expect(lowWarning(t, "79,99")).toBe(`Achtung: Der Preis liegt mehr als 20 % unter dem Katalogpreis (${eur(100)}).`);
    expect(lowWarning(t, "500")).toBe(""); // above: no warning
    expect(lowWarning(t, "")).toBe("");
    expect(check(t, { desc: "Paneel weiß", price: "1", reason: "Kulanz" })).toMatchObject({ ok: true }); // a warning does not stop saving
  });
  it("refuses a price outside 0 … 100 000 €, an empty description, a price change without reason", () => {
    const t = target("V1");
    expect(check(t, { desc: "x", price: "-1", reason: "r" })).toEqual({ ok: false, field: "price", error: "Bitte geben Sie einen gültigen Preis ein (0 bis 100.000 €)." });
    expect(check(t, { desc: "x", price: "100000,01", reason: "r" })).toMatchObject({ ok: false, field: "price" });
    expect(check(t, { desc: "x", price: "abc", reason: "r" })).toMatchObject({ ok: false, field: "price" });
    expect(check(t, { desc: "  ", price: "100", reason: "" })).toEqual({ ok: false, field: "desc", error: "Die Beschreibung darf nicht leer sein." });
    expect(check(t, { desc: "Paneel weiß", price: "95", reason: " " })).toEqual({ ok: false, field: "reason", error: "Bitte geben Sie einen Grund für die Preisänderung an." });
  });
  it("stores what changed; a new description needs no reason; nothing changed = no entry (reset)", () => {
    const t = target("V1");
    expect(check(t, { desc: "Paneel  matt ", price: "100,00", reason: "" })).toEqual({ ok: true, edit: { block: "material", id: "V1", source: "", origLabel: PANEL.label, label: "Paneel matt", unitPriceNet: null, origUnitPriceNet: 100, reason: "" } });
    expect(check(t, { desc: "Paneel weiß", price: "90", reason: " Sonderpreis " })).toEqual({ ok: true, edit: { block: "material", id: "V1", source: "", origLabel: PANEL.label, label: "", unitPriceNet: 90, origUnitPriceNet: 100, reason: "Sonderpreis" } });
    expect(check(t, { desc: "Paneel weiß", price: "100,004", reason: "egal" })).toEqual({ ok: true, edit: null });
  });
  it("work lines: price only, the description is not offered", () => {
    expect(check(target("kilometer"), { desc: "", price: "20", reason: "kurz" })).toEqual({ ok: true, edit: { block: "services", id: "kilometer", source: "", origLabel: "- Kilometerpauschale", label: "", unitPriceNet: 20, origUnitPriceNet: 30, reason: "kurz" } });
  });
});

describe("Kosten edit — storage (the shape today's UI and the server read)", () => {
  it("an offer changed in today's UI reads back unchanged and is written back in the same shape", () => {
    const overrides = { textReplacements: [{ from: "a", to: "b" }], lineEdits: [OLD, { id: "", label: "drop" }, { block: "material", id: "X", label: "", unitPriceNet: null }] };
    expect(lineEditsOf(overrides)).toEqual([OLD]);
    expect(withLineEdits(overrides, lineEditsOf(overrides))).toEqual({ textReplacements: [{ from: "a", to: "b" }], lineEdits: [OLD] });
    expect(JSON.parse(JSON.stringify(withLineEdits(undefined, [OLD])))).toEqual({ lineEdits: [OLD] });
  });
  it("reset: one position, all; nothing left = no offerOverrides at all", () => {
    const other: LineEdit = { ...OLD, id: "G1", source: "optional", label: "", reason: "x", unitPriceNet: 40, origUnitPriceNet: 50 };
    expect(putEdit([OLD, other], "material|V1|", null)).toEqual([other]);
    expect(putEdit([OLD], "material|V1|", { ...OLD, unitPriceNet: 80 })).toEqual([{ ...OLD, unitPriceNet: 80 }]);
    expect(withLineEdits({ lineEdits: [OLD] }, [])).toBeUndefined();
    expect(withLineEdits({ extraHinweise: ["h"], lineEdits: [OLD] }, [])).toEqual({ extraHinweise: ["h"] });
  });
  it("the server's pricing core applies what is stored: (new − catalogue) × quantity", () => {
    const edit = (check(target("V1"), { desc: "Paneel weiß", price: "90", reason: "Sonderpreis" }) as { edit: LineEdit }).edit;
    const r = lineEditDeltas({ offerOverrides: withLineEdits(undefined, [edit]) }, PRICE.materials.lines, PRICE.services.lines);
    expect([r.material, r.services, r.applied.length]).toEqual([-20, 0, 1]);
  });
});

describe("Kosten edit — what the list shows", () => {
  it("new text with the quantity, new unit price, new total, the reason", () => {
    expect(shownEdit(target("V1"), OLD)).toEqual({ label: "2 Stk Paneel matt", unit: eur(90), total: eur(180), reason: "Grund: Sonderpreis" });
    expect(shownEdit(target("kilometer"), { ...OLD, block: "services", id: "kilometer", label: "", unitPriceNet: 20 })).toEqual({ label: null, unit: null, total: eur(20), reason: "Grund: Sonderpreis" });
  });
  it("the bar: count, net and gross difference, changes whose position is gone", () => {
    const ts = [...targetsOf(sections(PRICE), PRICE).values()];
    expect(summary([], ts, 0.19)).toBe("");
    const signed = (n: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", signDisplay: "exceptZero" }).format(n);
    expect(summary([OLD], ts, 0.19)).toBe(`1 Position geändert · Angebot ${signed(-20)} netto (${signed(-23.8)} brutto)`);
    expect(summary([{ ...OLD, unitPriceNet: null }, { ...OLD, id: "GONE" }], ts, undefined)).toBe("1 Position geändert · 1 Änderung gehört zu Positionen, die nicht mehr im Angebot sind");
  });
});
