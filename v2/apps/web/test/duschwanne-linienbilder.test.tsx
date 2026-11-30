// Duschwanne: the chosen line's picture with its height stands above the size fields before anything
// is typed (Badolux: Riviera, Hassmann: Slate); a tap shows the picture large and changes nothing; the second measure is „Tiefe“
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
  it("only the chosen line's picture, with name and height, above the size fields; the line switch switches it; a tap enlarges and changes nothing", async () => {
    fakeServer({ ...BASE, "GET /admin/api/config/public": { body: arbeiten.config }, "GET /api/trays/suggest?*": { body: { results: [] } } });
    renderApp(`/deal/${KEY}/bu/Duschwanne`);
    await screen.findByRole("heading", { name: "Duschwanne" });
    const user = userEvent.setup();
    await user.click(screen.getByRole("switch", { name: "Duschwanne" }));
    const shown = () => { const f = screen.getByTestId("dw-series"); return [f.dataset.line, f.querySelector('[data-part="name"]')!.textContent, f.querySelector('[data-part="height"]')!.textContent, f.querySelector("img")!.getAttribute("src")]; };
    const BADOLUX = ["standard", "Badolux · Riviera", "Höhe 2,6 cm", "/assets/badolux/riviera.webp"], SLATE = ["premium", "Hassmann · Slate", "Höhe 3 cm", "/assets/slate-color-weiss.jpg"];
    await screen.findByTestId("dw-series");
    expect(screen.getAllByTestId("dw-series").length).toBe(1);
    const first = shown();
    expect([BADOLUX, SLATE]).toContainEqual(first);
    // above the size fields, and no size typed
    const width = screen.getByLabelText("Breite in cm") as HTMLInputElement;
    expect(width.value).toBe("");
    expect(screen.getByTestId("dw-series").compareDocumentPosition(width) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByLabelText("Tiefe in cm")).toBeInTheDocument();
    expect(screen.queryByLabelText("Länge in cm")).toBeNull();
    // a tap enlarges and changes nothing
    const before = structuredClone(offer().duschwanne);
    await user.click(screen.getByRole("button", { name: `${first[1]} – vergrößern` }));
    expect(screen.getByTestId("dw-series-lightbox").querySelector("img")?.getAttribute("src")).toBe(first[3]);
    expect(offer().duschwanne).toEqual(before);
    await user.keyboard("{Escape}");
    // the other line shows the other tray, and only that one
    const other = first[0] === "standard" ? "Hassmann" : "Badolux";
    await user.click(screen.getAllByRole("button", { name: new RegExp(`^${other}`) }).find((b) => !/vergrößern/.test(b.getAttribute("aria-label") ?? ""))!);
    expect(screen.getAllByTestId("dw-series").length).toBe(1);
    expect(shown()).toEqual(first[0] === "standard" ? SLATE : BADOLUX);
  });
});
