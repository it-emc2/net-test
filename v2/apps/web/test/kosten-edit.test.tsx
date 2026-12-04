// Kosten: change a single position (U-014, ADR 024) — edit → save → marker → reset on the page.
// The rules themselves: kosten-edit-rules.test.ts.
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { eur as euro } from "../src/features/steps/kosten/rules.js";
import { BASE, fakeServer, renderApp } from "./helpers.js";

const KEY = "t-0123456789abcdef01234567";
const PANEL = { productId: "V1", label: "- 2 Stk Paneel weiß", qty: 2, unitPrice: 100, lineTotal: 200, category: "Wandverkleidung" };
const KM = { key: "kilometer", label: "- Kilometerpauschale", amount: 30 };
const PRICE = { services: { sum: 30, lines: [KM] }, materials: { sum: 200, lines: [PANEL] }, materialsDisplayUI: { sum: 200, lines: [PANEL] }, optionalDisplayUI: { sum: 0, lines: [] }, taxRate: 0.19, total: 273.7 };
const STORED = { block: "material", id: "V1", source: "", origLabel: "- 2 Stk Paneel weiß", label: "", unitPriceNet: 70, origUnitPriceNet: 100, reason: "Sonderpreis laut Absprache" };

/** money as the page shows it, spaces flattened like `part` */
const eur = (n: number) => euro(n).replace(/\s+/g, " ");
const overrides = () => (useOfferStore.getState().offer as Record<string, unknown>).offerOverrides as Record<string, unknown> | undefined;
const panelRow = () => document.querySelector<HTMLElement>('[data-testid="kosten-line"][data-line-id="V1"]')!;
const part = (el: Element, name: string) => (el.querySelector(`[data-part="${name}"]`)?.textContent ?? "").replace(/\s+/g, " ").trim();
async function open(type = "bu") {
  fakeServer({ ...BASE, "POST /api/price": { body: PRICE } });
  renderApp(`/deal/${KEY}/${type}/Kosten`);
  // the list is compact for reading: the row buttons appear only after „Ändern“
  await userEvent.click(await screen.findByRole("button", { name: "Ändern" }));
  await screen.findByRole("button", { name: "Position bearbeiten: Paneel weiß" });
}

describe("Kosten: change a single position", () => {
  it("row buttons only after „Ändern“; „Fertig“ hides them again, the marker stays", async () => {
    const user = userEvent.setup();
    fakeServer({ ...BASE, "POST /api/price": { body: PRICE } });
    renderApp(`/deal/${KEY}/bu/Kosten`);
    const toggle = await screen.findByRole("button", { name: "Ändern" });
    expect(screen.queryByRole("button", { name: /Position bearbeiten/ })).toBeNull();
    act(() => useOfferStore.getState().setTop({ offerOverrides: { lineEdits: [STORED] } }));
    await waitFor(() => expect(panelRow().dataset.edited).toBe("true"));
    expect(part(panelRow(), "edited")).toBe("geändert");
    expect(within(panelRow()).queryByRole("button")).toBeNull();
    await user.click(toggle);
    expect(within(panelRow()).getByRole("button", { name: "Änderung bearbeiten: Paneel weiß" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Fertig" }));
    expect(within(panelRow()).queryByRole("button")).toBeNull();
  });

  it("edit → warning, reason required → save → marked with the new price → reset", async () => {
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole("button", { name: "Position bearbeiten: Paneel weiß" }));
    const dialog = screen.getByRole("dialog", { name: "Position bearbeiten" });
    expect((within(dialog).getByLabelText("Beschreibung im Angebot") as HTMLTextAreaElement).value).toBe("Paneel weiß");
    const price = within(dialog).getByLabelText("Einzelpreis netto (€)") as HTMLInputElement;
    expect(price.value).toBe("100,00");
    await user.clear(price);
    await user.type(price, "70");
    expect(part(dialog, "warning")).toBe(`Achtung: Der Preis liegt mehr als 20 % unter dem Katalogpreis (${eur(100)}).`);
    await user.click(within(dialog).getByRole("button", { name: "Übernehmen" }));
    expect(within(dialog).getByRole("alert").textContent).toBe("Bitte geben Sie einen Grund für die Preisänderung an.");
    expect(overrides()).toBeUndefined();
    await user.type(within(dialog).getByLabelText("Grund für die Preisänderung"), "Sonderpreis laut Absprache");
    await user.click(within(dialog).getByRole("button", { name: "Übernehmen" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(overrides()).toEqual({ lineEdits: [STORED] }); // the shape today's UI stores
    const row = panelRow();
    expect(row.dataset.edited).toBe("true");
    expect([part(row, "edited"), part(row, "reason"), part(row, "unit-edited"), part(row, "unit"), part(row, "total-edited"), part(row, "total")])
      .toEqual(["geändert", "Grund: Sonderpreis laut Absprache", eur(70), eur(100), eur(140), eur(200)]);
    expect(part(screen.getByTestId("kosten-edit-bar"), "text")).toMatch(/^1 Position geändert · Angebot .60,00 € netto \(.71,40 € brutto\)$/);

    await user.click(within(row).getByRole("button", { name: "Zurücksetzen: Paneel weiß" }));
    expect(overrides()).toBeUndefined();
    await waitFor(() => expect(panelRow().dataset.edited).toBeUndefined());
    expect(screen.queryByTestId("kosten-edit-bar")).toBeNull();
  });

  it("a new description: shown with the quantity, the old one crossed out; no reason needed", async () => {
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole("button", { name: "Position bearbeiten: Paneel weiß" }));
    const desc = screen.getByLabelText("Beschreibung im Angebot");
    await user.clear(desc);
    await user.type(desc, "Paneel matt");
    await user.click(screen.getByRole("button", { name: "Übernehmen" }));
    expect(overrides()).toEqual({ lineEdits: [{ ...STORED, label: "Paneel matt", unitPriceNet: null, reason: "" }] });
    expect([part(panelRow(), "edited-label"), part(panelRow(), "label"), part(panelRow(), "unit")]).toEqual(["2 Stk Paneel matt", "- 2 Stk Paneel weiß [V1]", eur(100)]);
  });

  it("an offer changed in today's UI shows its change; „Alle zurücksetzen“ asks once in the page", async () => {
    const user = userEvent.setup();
    await open();
    act(() => useOfferStore.getState().setTop({ offerOverrides: { extraHinweise: ["Hinweis"], lineEdits: [STORED] } }));
    await waitFor(() => expect(panelRow().dataset.edited).toBe("true"));
    expect(within(panelRow()).getByRole("button", { name: "Änderung bearbeiten: Paneel weiß" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Alle zurücksetzen" }));
    await user.click(within(screen.getByRole("group", { name: "Alle Änderungen zurücksetzen?" })).getByRole("button", { name: "Zurücksetzen" }));
    expect(overrides()).toEqual({ extraHinweise: ["Hinweis"] });
  });

  it("work lines: price only; a sent offer shows the change but cannot be changed", async () => {
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByRole("button", { name: "Position bearbeiten: Kilometerpauschale" }));
    expect(screen.queryByLabelText("Beschreibung im Angebot")).toBeNull();
    expect(screen.getByLabelText("Betrag netto (€)")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Abbrechen" }));
    act(() => useOfferStore.getState().setTop({ offerNumber: "ANG-1", zusammenfassung: { versand: { art: "email", versendetAm: "2026-12-01" } }, offerOverrides: { lineEdits: [STORED] } }));
    await waitFor(() => expect(panelRow().dataset.edited).toBe("true"));
    expect(screen.queryByRole("button", { name: /bearbeiten/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /zurücksetzen/i })).toBeNull();
  });

  it("Winterdienst: no changes offered", async () => {
    fakeServer({ ...BASE, "POST /api/price": { body: PRICE } });
    renderApp(`/deal/${KEY}/wd/Kosten`);
    await screen.findByTestId("kosten-sums");
    expect(screen.queryByRole("button", { name: "Ändern" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Position bearbeiten/ })).toBeNull();
  });
});
