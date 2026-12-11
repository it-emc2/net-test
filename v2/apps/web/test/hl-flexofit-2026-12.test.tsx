// Handlauf, Flexofit 2026-12 (U-177): the Edelstahl fittings (FF_H07 W07 F07 D07 B07 S07) are offered
// indoors too, as the finish „Edelstahl gebürstet“; the Edelstahl material (Stützen, Auflagen,
// Wandanschlüsse) stays außen; stored offers open and price as before (keys unchanged). The tube
// decor 53 „Aluminiumoptik“ carries an internal hint where the decor is chosen, never stored.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { catalogOf, keyOf, tubeNote, OUTSIDE_FITTING_FAMILIES, type Product } from "../src/features/steps/hl/catalog.js";
import { pickAreaPlanned } from "../src/features/steps/hl/plan/edit.js";
import { planForArea } from "../src/features/steps/hl/plan/model.js";
import { applyPlan } from "../src/features/steps/hl/plan/parts.js";
import { availableFinishes, configFields, fittingChoices, newConfig, pickArea, pickFinish, pickTube, rowsOf, workOf, type Fields } from "../src/features/steps/hl/rules.js";
import reference from "./fixtures/hl-konfigurator.json" with { type: "json" };
import { BASE, fakeServer, renderApp } from "./helpers.js";

const cat = catalogOf(reference.products as Product[]);
const EDELSTAHL = ["FF_H07", "FF_W07", "FF_F07", "FF_D07", "FF_B07", "FF_S07"];
const NOTE = "Sieht Edelstahl ähnlich, ist aber nicht identisch (Hinweis Flexofit).";
const keyOfId = (id: string, family?: string) => keyOf(cat.entries.find((e) => e.product.productId === id && (!family || e.family === family))!);

describe("Edelstahl indoors: the catalog", () => {
  it("each Edelstahl fitting keeps its außen entry (same key) and gets one innen entry in its family", () => {
    const fams = EDELSTAHL.map((id) => cat.entries.filter((e) => e.product.productId === id).map((e) => [e.family, e.areas.join("+")]));
    expect(fams).toEqual([
      [["Beschläge Edelstahl außen", "outside"], ["Handlaufhalter innen", "inside"]],
      [["Beschläge Edelstahl außen", "outside"], ["Wandabschlussbogen innen", "inside"]],
      [["Beschläge Edelstahl außen", "outside"], ["Flexo-Gelenk innen", "inside"]],
      [["Beschläge Edelstahl außen", "outside"], ["Decken-/Wand-/Bodenplatte innen", "inside"]],
      [["Beschläge Edelstahl außen", "outside"], ["90-Grad-Bogen innen", "inside"]],
      [["Beschläge Edelstahl außen", "outside"], ["Sonderabschluss innen", "inside"]],
    ]);
    // the key a stored außen offer uses is still there
    expect(cat.byKey.get("Beschläge Edelstahl außen::FF_H07::Handlaufhalter Standard 6 cm bis Handlaufmitte (Edelstahl gebürstet)")?.areas).toEqual(["outside"]);
  });

  it("the Edelstahl material (Stützen, Auflagen, Wandanschlüsse) stays außen only", () => {
    const material = cat.entries.filter((e) => /^FF_(E|KE|KFS)|^FF_A06$|^FF_S0001$/.test(e.product.productId));
    expect(material.length).toBeGreaterThan(5);
    expect(material.every((e) => e.family === "Material Edelstahl außen" && e.areas.join() === "outside")).toBe(true);
  });

  it("innen offers „Edelstahl gebürstet“ as the last finish, with the six fittings (no T-Bogen)", () => {
    expect(availableFinishes(cat)).toEqual(["Schwarz", "Chrom glanz", "Chrom matt", "Messing brüniert", "Weiß", "Messing hochglanz", "Anthrazit", "Nickel gebürstet", "Edelstahl gebürstet"]);
    const c = pickFinish(pickArea(newConfig(1), "inside"), "Edelstahl gebürstet");
    expect(fittingChoices(c, cat).map((f) => [f.label, f.entry.product.productId])).toEqual([
      ["Handlaufhalter", "FF_H07"], ["Decken-/Wand-/Bodenplatte", "FF_D07"], ["Flexo-Gelenk", "FF_F07"], ["Sonderabschluss", "FF_S07"], ["Wandabschlussbogen", "FF_W07"], ["90-Grad-Bogen", "FF_B07"],
    ]);
  });

  it("außen offers exactly the außen families as before (no innen entry, same keys)", () => {
    const c = pickArea(newConfig(1), "outside");
    const choices = fittingChoices(c, cat);
    expect(choices.every((f) => (OUTSIDE_FITTING_FAMILIES as readonly string[]).includes(f.entry.family))).toBe(true);
    expect(choices.filter((f) => EDELSTAHL.includes(f.entry.product.productId))).toHaveLength(6);
  });

  it("the planner derives the Edelstahl brackets and end pieces indoors, priced as the article", () => {
    let c = pickAreaPlanned(newConfig(1), "inside");
    c = { ...c, plan: planForArea(c.plan!, "inside") };
    c = pickTube(c, keyOfId("FF_51"));
    c = applyPlan(pickFinish(c, "Edelstahl gebürstet"), cat);
    const rows = rowsOf(c, cat).filter((r) => r.kind === "fit");
    expect(rows.map((r) => [r.sub, r.key.split("::")[0], r.qty])).toEqual([
      ["", "Aluminiumrohr 35mm", 1], // the Zuschnitt has no finish
      ["Edelstahl gebürstet", "Wandabschlussbogen innen", 2],
      ["Edelstahl gebürstet", "Handlaufhalter innen", 2],
    ]);
    const h07 = rows.find((r) => r.key.includes("::FF_H07::"))!;
    expect(h07.price).toBe(Number(reference.products.find((p) => p.productId === "FF_H07")!.price));
  });
});

describe("stored offers open and price as before", () => {
  it.each(reference.scenarios.filter((s) => /außen/.test(s.name)).map((s) => [s.name, s] as const))("%s — reopened, the same lines", (_n, s) => {
    const stored = { ...structuredClone(reference.base), ...structuredClone(s.hl) } as Fields;
    const w = workOf(stored);
    const again = configFields(stored, w.configs, cat);
    expect(again.quickAdd).toEqual((s.hl as Fields).quickAdd);
    expect(again.hlConfigurator).toEqual((s.hl as Fields).hlConfigurator);
  });
});

describe("Aluminiumoptik hint (decor 53)", () => {
  it("is a hint of FF_53 only", () => {
    expect(tubeNote(reference.products.find((p) => p.productId === "FF_53") as Product)).toBe(NOTE);
    expect(tubeNote(reference.products.find((p) => p.productId === "FF_51") as Product)).toBe("");
  });

  it("shows where the decor is chosen, stays after the pick, and is never stored", async () => {
    const KEY = "t-0123456789abcdef01234567";
    fakeServer({ ...BASE, "GET /api/products?source=flexofit&limit=500": { body: reference.products } });
    renderApp(`/deal/${KEY}/hl/hlk`);
    await screen.findByRole("heading", { name: "Handläufe", level: 2 });
    await waitFor(() => expect(screen.queryByText("Produkte werden geladen …")).toBeNull());
    const user = userEvent.setup();
    await user.click(within(screen.getByTestId("hl-head")).getByRole("button", { name: "Innen" }));
    expect(screen.getAllByTestId("hl-tube-note").map((n) => n.textContent)).toEqual([`Aluminiumoptik: ${NOTE}`]);
    await user.click(screen.getAllByTestId("hl-tube").find((b) => b.textContent!.includes("FF_53 ·"))!);
    await waitFor(() => expect(screen.getAllByTestId("hl-tube")).toHaveLength(1)); // folded
    expect(screen.getAllByTestId("hl-tube-note").map((n) => n.textContent)).toEqual([`Aluminiumoptik: ${NOTE}`]);
    await user.click(within(screen.getByRole("group", { name: "Oberfläche" })).getByRole("button", { name: "Edelstahl gebürstet" }));
    const offer = () => useOfferStore.getState().offer as Record<string, any>;
    await waitFor(() => expect((offer().hl.quickAdd ?? []).some((r: Record<string, unknown>) => r.productId === "FF_H07")).toBe(true));
    expect(JSON.stringify(offer())).not.toContain("nicht identisch");
  });
});
