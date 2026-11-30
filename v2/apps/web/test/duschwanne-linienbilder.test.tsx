// Duschwanne: both series' pictures with their height stand above the size fields before anything
// is typed; a tap shows the picture large and changes nothing; the second measure is „Tiefe“
// (owner 2026-11-30).
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { SERIES_PICTURES, seriesHeight } from "../src/features/steps/duschwanne/rules.js";
import arbeiten from "./fixtures/arbeiten.json" with { type: "json" };
import { BASE, fakeServer, renderApp } from "./helpers.js";

const KEY = "t-0123456789abcdef01234567";
const offer = () => useOfferStore.getState().offer as Record<string, any>;

describe("Duschwanne: the two series before a size is typed", () => {
  it("rules: one picture and one height per line", () => {
    expect(SERIES_PICTURES.map((s) => [s.line, s.name, seriesHeight(s.heightCm)])).toEqual([
      ["standard", "Badolux · Riviera", "Höhe 2,6 cm"], ["premium", "Hassmann · Slate", "Höhe 3 cm"],
    ]);
  });
  it("both pictures with name and height above the size fields; a tap enlarges and changes nothing", async () => {
    fakeServer({ ...BASE, "GET /admin/api/config/public": { body: arbeiten.config }, "GET /api/trays/suggest?*": { body: { results: [] } } });
    renderApp(`/deal/${KEY}/bu/Duschwanne`);
    await screen.findByRole("heading", { name: "Duschwanne" });
    const user = userEvent.setup();
    await user.click(screen.getByRole("switch", { name: "Duschwanne" }));
    const box = await screen.findByTestId("dw-series");
    const figs = [...box.querySelectorAll("figure")];
    expect(figs.map((f) => [f.dataset.line, f.querySelector('[data-part="name"]')!.textContent, f.querySelector('[data-part="height"]')!.textContent, f.querySelector("img")!.getAttribute("src")])).toEqual([
      ["standard", "Badolux · Riviera", "Höhe 2,6 cm", "/assets/badolux/riviera.webp"],
      ["premium", "Hassmann · Slate", "Höhe 3 cm", "/assets/slate-color-weiss.jpg"],
    ]);
    // above the size fields, and no size typed
    const width = screen.getByLabelText("Breite in cm") as HTMLInputElement;
    expect(width.value).toBe("");
    expect(box.compareDocumentPosition(width) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByLabelText("Tiefe in cm")).toBeInTheDocument();
    expect(screen.queryByLabelText("Länge in cm")).toBeNull();
    // exactly one line is marked as the current one
    expect(figs.filter((f) => f.dataset.active).length).toBe(1);
    const before = structuredClone(offer().duschwanne);
    await user.click(screen.getByRole("button", { name: "Hassmann · Slate – vergrößern" }));
    expect(screen.getByTestId("dw-series-lightbox").querySelector("img")?.getAttribute("src")).toBe("/assets/slate-color-weiss.jpg");
    expect(offer().duschwanne).toEqual(before);
  });
});
