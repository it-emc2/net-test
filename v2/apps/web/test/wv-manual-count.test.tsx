// Wandverkleidung, line Badolux: „Anzahl Paneele manuell“ (owner 2026-12-09, keep it; U-171).
// Rules (manual-count.ts) and the field under the Keramico calculator (ManualCount.tsx).
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import * as bx from "../src/features/steps/wandverkleidung/keramico.js";
import { cleanInput, manualOf, manualView, rowsCarryPanels } from "../src/features/steps/wandverkleidung/manual-count.js";
import { BASE, fakeServer, renderApp, toClassic } from "./helpers.js";

type Fields = Record<string, any>;
const wvOf = () => (useOfferStore.getState().offer as Fields).wandverkleidung as Fields;
const ROWS = bx.fromRows({}, [{ pid: "WP002", name: "Standard-Dekor steingrau", qty: 2 }]).wvKRows as string;

describe("manual-count rules", () => {
  it("reads the stored count as the price does: empty and 0 are none, comma and rounding", () => {
    expect([undefined, "", "0", "abc", "3", "3,6", 7].map((v) => manualOf({ wvKQty: v }))).toEqual([0, 0, 0, 0, 3, 4, 7]);
  });
  it("typing keeps whole panels 0–200", () => {
    expect(["", "12", "1a2", "007", "0", "250", "3,5", " 4 "].map(cleanInput)).toEqual(["", "12", "12", "7", "0", "200", "35", "4"]);
  });
  it("rows with panels win over the manual count", () => {
    expect(rowsCarryPanels({})).toBe(false);
    expect(rowsCarryPanels({ wvKRows: "" })).toBe(false);
    expect(rowsCarryPanels({ wvKRows: "[]" })).toBe(false);
    expect(rowsCarryPanels({ wvKRows: JSON.stringify([{ pid: "WP001", qty: 0 }]) })).toBe(false);
    expect(rowsCarryPanels({ wvKRows: ROWS })).toBe(true);
  });
  it("no manual count: placeholder with the calculated count, no note, no button", () => {
    expect(manualView({}, 4)).toMatchObject({ value: "", placeholder: "berechnet: 4", applies: false, reset: false, note: "", low: false });
    expect(manualView({ wvKQty: "0" }, 0)).toMatchObject({ value: "0", placeholder: "berechnet", reset: false, note: "" });
  });
  it("a manual count: today's note, „weniger als berechnet“ when lower", () => {
    expect(manualView({ wvKQty: "6" }, 4)).toMatchObject({ applies: true, reset: true, low: false, note: "Manuell festgelegt — berechnet wären 4." });
    expect(manualView({ wvKQty: "3" }, 4)).toMatchObject({ applies: true, reset: true, low: true, note: "Manuell festgelegt — berechnet wären 4 (weniger als berechnet!)." });
  });
  it("a manual count next to rows with panels: shown as not used", () => {
    expect(manualView({ wvKQty: "3", wvKRows: ROWS }, 4)).toMatchObject({ applies: false, reset: true, low: false, note: "Wird nicht verwendet: Die Menge kommt aus den Dekor-Zeilen unten." });
  });
});

let n = 0;
/** a saved offer (draft) with these Wandverkleidung fields, opened on the step, in the calculator view */
async function opened(wv: Fields) {
  cleanup();
  const payload = { activeOffer: "bu", wandverkleidung: wv }, deal = String(5800 + ++n);
  fakeServer({ ...BASE, [`GET /api/deals/${deal}/draft`]: { body: { dealId: deal, offerType: "bu", payload, revision: 3, updatedAt: "2026-12-09T10:00:00Z", updatedBy: "x" } } });
  renderApp(`/deal/${deal}/bu/Wandverkleidung`);
  await screen.findByRole("heading", { name: "Wandverkleidung" });
  const user = userEvent.setup();
  await toClassic(user);
  return user;
}
const OLD = { wvEnabled: true, wvBudgetMode: "1", wvColor: "WP002|Standard-Dekor steingrau", wvKSituation: "wand", wvKBack: "300", wvKQty: "3" };
const calculated = bx.planOf(OLD).gesamt;
const field = () => screen.getByLabelText("Anzahl Paneele manuell") as HTMLInputElement;
const note = () => screen.queryByTestId("kc-qty-note")?.textContent ?? "";
const resetButton = () => screen.queryByRole("button", { name: "Berechnete Menge verwenden" });

describe("„Anzahl Paneele manuell“ under the Keramico calculator", () => {
  it("shows the manual count of an older offer, with the note and the button", async () => {
    expect(calculated).toBeGreaterThan(3);
    await opened(OLD);
    expect(field().value).toBe("3");
    expect(field().type).toBe("text");
    expect(field().inputMode).toBe("numeric");
    expect(note()).toBe(`Manuell festgelegt — berechnet wären ${calculated} (weniger als berechnet!).`);
    expect(resetButton()).toBeTruthy();
  });

  it("typing stores wvKQty as today; the reset clears it and the calculated count is back", async () => {
    const { wvKQty: _, ...noManual } = OLD;
    const user = await opened(noManual);
    expect(field().value).toBe("");
    expect(field().placeholder).toBe(`berechnet: ${calculated}`);
    expect(resetButton()).toBeNull();
    expect(note()).toBe("");

    fireEvent.change(field(), { target: { value: "12" } });
    await waitFor(() => expect(wvOf().wvKQty).toBe("12"));
    expect(field().value).toBe("12");
    expect(note()).toBe(`Manuell festgelegt — berechnet wären ${calculated}.`);
    expect(screen.getAllByTestId("bx-row").map((r) => r.querySelector('[data-part="qty"]')?.textContent)).toEqual(["12"]); // the price's count

    await user.click(resetButton()!);
    await waitFor(() => expect(wvOf().wvKQty).toBe(""));
    expect(field().value).toBe("");
    expect(resetButton()).toBeNull();
    expect(note()).toBe("");
    expect(screen.getAllByTestId("bx-row").map((r) => r.querySelector('[data-part="qty"]')?.textContent)).toEqual([String(calculated)]);
  });

  it("hidden on the other lines (today: data-only=\"standard\")", async () => {
    for (const wv of [
      { wvEnabled: true, wvSupplier: "hm", wvKSituation: "wand", wvKBack: "300", wvKQty: "3" },
      { wvEnabled: true, wvSupplier: "ww", wvKSituation: "wand", wvKBack: "300", wvKQty: "3" },
    ]) {
      await opened(wv);
      expect(screen.getAllByTestId("kc-wall").length).toBeGreaterThan(0); // the calculator is there
      expect(screen.queryByTestId("kc-manual")).toBeNull();
      expect(screen.queryByLabelText("Anzahl Paneele manuell")).toBeNull();
    }
  });
});
