// Badolux tray: Unterbau instead of Stelzlager (management order 2026-12-11, UX-CHANGES U-178). The Duschwanne
// page shows the Unterbau read-only in place of the Stelzlager box, „Ihre Auswahl“ names it, and the
// Angebotscheck asks for its two articles in the material instead of the ticked Stelzlager box. Hassmann:
// unchanged. Same rules as today's UI (src/public/script.js syncDwBadoluxUnterbau, angebotscheck.js).
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { check } from "../src/features/steps/angebotscheck/rules.js";
import { UNTERBAU, badoluxBase, summary } from "../src/features/steps/duschwanne/rules.js";
import arbeiten from "./fixtures/arbeiten.json" with { type: "json" };
import { BASE, fakeServer, renderApp } from "./helpers.js";

const ACC = { abdichtSet: "Wannenabdichtband-Set TRWDB", drainSet: "Ablaufgarnitur TRAGD9060", smallMaterial: "Kleinmaterial" };
const badolux = { trayEnabled: true, budgetMode: "1", chosenTrayProductId: "DW015", ...ACC, stelzlager: "PLA5282", stelzlagerQty: "8" };
const hassmann = { trayEnabled: true, chosenTrayProductId: "SLA12090", ...ACC, stelzlager: "PLA5282", stelzlagerQty: "8" };

describe("rules", () => {
  it("the catalogue tray decides", () => {
    expect([badoluxBase(badolux), badoluxBase(hassmann), badoluxBase({ ...hassmann, budgetMode: "1" }), badoluxBase({ budgetMode: "1" }), badoluxBase({ chosenTrayProductId: "DW011" })]).toEqual([true, false, false, false, true]);
  });
  it("„Ihre Auswahl“: the Unterbau where the Stelzlager stood — also with the box unticked; Hassmann as before", () => {
    expect(summary(badolux, undefined, "standard")!.items).toEqual(["Wannenabdichtband-Set TRWDB", "Siphon Bridge 90 PR95DW001", UNTERBAU.caption, "Kleinmaterial"]);
    expect(summary({ ...badolux, stelzlager: undefined }, undefined, "standard")!.items).toContain(UNTERBAU.caption);
    expect(summary(hassmann, undefined, "premium")!.items).toEqual(["Wannenabdichtband-Set TRWDB", "Ablaufgarnitur TRAGD9060", "8 × Stelzlager-Set PLA5282", "Kleinmaterial"]);
    expect(UNTERBAU.caption).toBe("Unterbau: 2 Hartschaumplatten und 2K-Schaum");
  });
});

describe("Angebotscheck „Zubehör zur Duschwanne vollständig“", () => {
  const price = (ids: string[]) => ({ materialsDisplayUI: { sum: 1, lines: [{ productId: "DW015", category: "Duschwanne", qty: 1, lineTotal: 1 }, ...ids.map((productId) => ({ productId, qty: 1, lineTotal: 1 }))] } });
  const row = (dw: Record<string, unknown>, ids: string[]) => check({ activeOffer: "bu", duschwanne: dw }, price(ids)).groups.flatMap((g) => g.rows).find((r) => r.id === "duschwanne-zubehoer")!;
  it("Badolux tray with its base in the material: green, the Stelzlager box is not asked", () => {
    expect(row({ ...badolux, stelzlager: undefined }, ["XPS-KF300-20", "SOUDAL-2K-400"]).status).toBe("gruen");
  });
  it("Badolux tray, an article of the base missing: red, naming it", () => {
    const r = row(badolux, ["XPS-KF300-20"]);
    expect([r.status, r.details]).toEqual(["rot", ["Unterbau fehlt im Material: SOUDAL Soudafoam 2K Schnellschaum 400 ml (SOUDAL-2K-400)."]]);
  });
  it("Hassmann tray: the Stelzlager box as before", () => {
    expect(row({ ...hassmann, stelzlager: undefined }, ["PLA5282"]).details).toEqual(["Nicht gewählt: Stelzlager höhenverstellbar Set."]);
  });
});

describe("the page", () => {
  const show = async (dw: Record<string, unknown>) => {
    fakeServer({ ...BASE, "GET /admin/api/config/public": { body: arbeiten.config }, "GET /api/trays/suggest?*": { body: { results: [] } } });
    useOfferStore.getState().close();
    renderApp("/deal/t-0123456789abcdef01234567/bu/Duschwanne");
    await screen.findByRole("heading", { name: "Duschwanne" });
    const o = structuredClone(useOfferStore.getState().offer) as Record<string, any>;
    useOfferStore.getState().patchAll({ duschwanne: { ...o.duschwanne, ...dw } } as any);
  };
  it("Badolux tray: no Stelzlager box and no quantity, the Unterbau read-only", async () => {
    await show(badolux);
    const row = await screen.findByTestId("acc-unterbau");
    expect(row.textContent).toContain(UNTERBAU.caption);
    expect(row.querySelector("input")).toBeNull();
    expect(screen.queryByTestId("acc-stelzlager")).toBeNull();
    expect(screen.queryByTestId("stelzlager-qty")).toBeNull();
  });
  it("Hassmann tray: the Stelzlager box with its quantity, no Unterbau", async () => {
    await show(hassmann);
    expect(await screen.findByTestId("acc-stelzlager")).toBeTruthy();
    expect(screen.getByTestId("stelzlager-qty")).toBeTruthy();
    expect(screen.queryByTestId("acc-unterbau")).toBeNull();
  });
});
