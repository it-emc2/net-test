// Older offers whose floor is covered (partly or only) by leftovers of the Wandverkleidung (ADR 031). Owner
// 2026-12-02: the leftovers are no longer credited — the Fußboden step shows nothing about them and the first
// change there clears `wallCladdingUseLeftover` / `wallCladdingLeftoverM2`, so the floor is priced with plates
// again. Until then the price (@oc/pricing, unchanged) still honours them, and Kosten lists the document's
// display-only plate line in its place, without a price; the sums do not move.
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { arbeitenChanges } from "../src/features/steps/arbeiten/rules.js";
import * as w from "../src/features/steps/fussboden/wand.js";
import { sections, sums } from "../src/features/steps/kosten/rules.js";
import arbeiten from "./fixtures/arbeiten.json" with { type: "json" };
import reference from "./fixtures/fussboden-wand.json" with { type: "json" };
import { BASE, fakeServer, renderApp, type Reply } from "./helpers.js";

type Fields = Record<string, unknown>;
const KEY = "t-0123456789abcdef01234567";
const SERVER: Record<string, Reply> = {
  ...BASE, "GET /admin/api/config/public": { body: { ...arbeiten.config } },
  ...Object.fromEntries(Object.entries(reference.prices).map(([q, body]) => [`GET /api/vigor-prices?${q}`, { body }])),
  ...Object.fromEntries(Object.entries(reference.products).filter(([, p]) => "price" in (p as object)).map(([id, body]) => [`GET /api/products/${id}`, { body }])),
};
const WW_ONLY_REST: Fields = { addWallCladding: "on", wallCladdingSupplier: "ww", wallCladdingWwDecor: "WS229", wallCladdingWwQty: "", wallCladdingQty: "0", wallCladdingArea: "3", wallCladdingUseLeftover: "on", wallCladdingLeftoverM2: "3" };
const part = (el: Element, name: string) => (el.querySelector(`[data-part="${name}"]`)?.textContent ?? "").replace(/\s+/g, " ").trim();
const dw = () => (useOfferStore.getState().offer as Record<string, any>).duschwanne as Fields;

async function openWith(fields: Fields) {
  fakeServer(SERVER);
  renderApp(`/deal/${KEY}/bu/Fussboden`);
  await screen.findByRole("heading", { name: "Fußboden" });
  act(() => {
    useOfferStore.setState((s) => {
      const o = s.offer as Record<string, any>, ch = arbeitenChanges(o, fields) as Record<string, Fields>;
      const next = { ...o, ...Object.fromEntries(Object.entries(ch).map(([k, f]) => [k, { ...(o[k] ?? {}), ...f }])) };
      return { offer: next as never, scratch: {} };
    });
  });
}

describe("an older offer with a leftover-only floor (owner 2026-12-02: no leftovers any more)", () => {
  it("opened: nothing about leftovers, the plates are short of the whole floor; nothing is stored by opening", { timeout: 20000 }, async () => {
    await openWith(WW_ONLY_REST);
    const total = await screen.findByTestId("wc-total");
    expect([part(total, "text"), part(total, "small"), total.dataset.short]).toEqual(["0 Platten · 0,00 m²", "Es fehlen 3,00 m²", "true"]);
    expect([screen.queryByTestId("wc-rest"), screen.queryByTestId("wc-rest-note"), screen.queryByText(/Reste/)]).toEqual([null, null, null]);
    await waitFor(() => expect(screen.getAllByTestId("wc-selected").map((r) => part(r, "name"))).toEqual(["Flächenkleber 600 ml"]));
    expect([dw().wallCladdingUseLeftover, dw().wallCladdingLeftoverM2]).toEqual(["on", "3"]);
  });

  it("the first change on the step (here „Umfang“) clears both fields and puts in the plates for the whole floor", { timeout: 20000 }, async () => {
    await openWith(WW_ONLY_REST);
    await userEvent.setup().click(await screen.findByRole("radio", { name: "Gesamter Badboden" }));
    expect([dw().wallCladdingUseLeftover, dw().wallCladdingLeftoverM2, dw().wallCladdingKind, dw().floorKind]).toEqual([undefined, "", "Gesamtes-Bad", undefined]);
    expect(dw().wallCladdingWwQty).toBe(w.qtyFields(w.bestOf(3)).wallCladdingWwQty);
    expect(within(screen.getByTestId("wc-total")).queryByText(/Es fehlen/)).toBeNull();
  });

  it("VIGOUR, the area changed: both fields cleared, the picked format gets the panels for the area", { timeout: 20000 }, async () => {
    await openWith({ addWallCladding: "on", wallCladdingSupplier: "hm", wallCladdingColor: "Weiß", wallCladdingArea: "3", wallCladdingPanelSize: "997", wallCladdingQty: "1", wallCladdingUseLeftover: "on", wallCladdingLeftoverM2: "1.5" });
    fireEvent.change(await screen.findByLabelText("Fläche (m²)"), { target: { value: "6" } });
    const s6 = w.suggestion({ wallCladdingArea: "6" })!;
    expect([dw().wallCladdingUseLeftover, dw().wallCladdingLeftoverM2, dw().wallCladdingQty]).toEqual([undefined, "", String(s6.options.find((o) => o.size === "997")!.qty)]);
  });

  it("the mode Fußboden: its first change clears both fields too", { timeout: 20000 }, async () => {
    await openWith({ ...WW_ONLY_REST, addWallCladding: undefined, addFlooring: true });
    await userEvent.setup().click(await screen.findByRole("radio", { name: "Nur Fehlstellen" }));
    expect([dw().wallCladdingUseLeftover, dw().wallCladdingLeftoverM2, dw().floorKind]).toEqual([undefined, "", "Fehlstellen"]);
  });
});

describe("Kosten: the document's display-only line", () => {
  const adhesive = { productId: "R_4260602", label: "- 5 Pkg Flächenkleber (1 Pkg je 0.6 m²)", qty: 5, unitPrice: 11.82, lineTotal: 59.1, category: "Fußboden" };
  const wall = { productId: "V3WVK09", label: "- 2 Stk Wandverkleidung 3.0 Alu 997×2550 mm (Marmor weiß)", qty: 2, unitPrice: 300, lineTotal: 600, category: "Wandverkleidung" };
  const shown = { productId: null, name: "Aluverbundplatte (Marmor weiß)", qty: 1, unitPrice: 0, lineTotal: 0, label: "- 1 Stk Aluverbundplatte (Marmor weiß)", category: "Fußboden", displayOnly: true, note: "aus Resten der Wandverkleidung" };
  const price = (docx: unknown[]) => ({
    services: { title: "Auszuführende Arbeiten", lines: [], sum: 0 }, materials: { title: "Material für Badumbau", lines: [adhesive, wall], sum: 659.1 },
    materialsDisplayUI: { title: "Material für Badumbau", lines: [adhesive, wall], sum: 659.1 }, materialsDisplayDocx: { lines: docx }, optionalDisplayUI: { lines: [], sum: 0 },
    markupPct: 0.3, markup: 197.73, markupBase: 659.1, netAfterRabatt_and_Bonus: 856.83, vatOnNet: 162.8, total: 1019.63, taxRate: 0.19,
  });

  it("listed before the floor's Flächenkleber, quantity 1, no unit price, no total, with its note; the sums are the same", () => {
    const with_ = price([shown, adhesive, wall]), without = price([adhesive, wall]);
    const mat = (p: Record<string, unknown>) => sections(p).find((s) => s.num === "II")!;
    expect(mat(with_).rows).toEqual([
      { subtitle: "FUSSBODEN" },
      { id: "", label: "- 1 Stk Aluverbundplatte (Marmor weiß)", tags: [], qty: "1", unit: "", total: "", note: "(aus Resten der Wandverkleidung)" },
      ...mat(without).rows.slice(1),
    ]);
    expect(mat(with_).footer).toBe(mat(without).footer);
    expect(sums(with_)).toEqual(sums(without));
  });
});
