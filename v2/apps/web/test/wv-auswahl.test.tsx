// Wandverkleidung „Ihre Auswahl“: what today's UI shows for the chosen panels (script.js
// initWvProductCard). The catalogue data is what today's server answered (fixtures/wv-vigour.json).
import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { ownStockText } from "../src/features/steps/fussboden/wand.js";
import { articlesOfCard, panelsOf, selectionOf, type Full } from "../src/features/steps/wandverkleidung/selection-rules.js";
import { setCustomerMode } from "../src/shared/lib/customer-mode.js";
import vigour from "./fixtures/wv-vigour.json" with { type: "json" };
import { BASE, fakeServer, renderApp } from "./helpers.js";

const KEY = "t-0123456789abcdef01234567";
const FULL = { ...vigour.vigorPrices.V3WVK02, ...vigour.vigorPrices.V3WV02 } as Record<string, Full>;
const table = (q997: number, q1497 = 0) => ({ "997x2550": { enabled: q997 > 0, qty: q997 }, "1497x2550": { enabled: q1497 > 0, qty: q1497 } });
const STEIN_GRAU = { wvEnabled: true, wvSupplier: "hm", wvColor: "Stein grau", wvQty997: "3", panelConfigs: table(3) };

afterEach(() => setCustomerMode(false));

describe("Wandverkleidung „Ihre Auswahl“ — rules", () => {
  it("VIGOUR: one block per panel with picture, name, colour and article, price, stock and own stock", () => {
    expect(selectionOf(STEIN_GRAU, FULL, { V3WVK02: 4 })).toEqual([{
      name: "Wandverkleidung V3 Alu 997x 2550mm", meta: "Stein grau · Art.-Nr. V3WVK02", price: "3 × 175,84 € = 527,52 €", plain: "3 Stück", img: "/assets/stein grau .jpeg",
      stock: { qty: 19, inStock: true, text: "Der Artikel ist im Lager verfügbar. Der Bestand beträgt 19 Stück." }, own: 4,
    }]);
  });

  it("the panels in today's order: the main panel of each width, then the extra colours; Sonderdruck and unknown colours have none", () => {
    const wv = { wvColor: "Marmor weiß", wvColor_1497: "Stein grau", wvQty997: "2", wvQty1497: "1", panelConfigs: table(2, 1),
      extraColors: { "997x2550": [{ color: "Aragon schwarz", qty: 1 }, { color: "Sonderdekor", qty: 2 }, { color: "Lila", qty: 1 }], "1497x2550": [] } };
    expect(panelsOf(wv)).toEqual([{ color: "marmor weiß", qty: 2, art: "V3WVK09" }, { color: "stein grau", qty: 1, art: "V3WV02" }, { color: "aragon schwarz", qty: 1, art: "V3WVK20" }]);
    expect(articlesOfCard(wv)).toEqual(["V3WV02", "V3WVK09", "V3WVK20"]);
    expect(panelsOf({ wvColor: "Sonderdekor", wvQty997: "2", panelConfigs: table(2) })).toEqual([]);
  });

  it("one panel: no total; out of stock: „Auf Bestellung“ with today's text; an article the catalogue does not know: no block", () => {
    const [r] = selectionOf({ ...STEIN_GRAU, wvQty997: "1" }, { V3WVK02: { ...FULL.V3WVK02, stockQuantity: 0, stockText: null } });
    expect([r!.price, r!.stock]).toEqual(["1 × 175,84 €", { qty: 0, inStock: false, text: "Die Ware ist aktuell nicht verfügbar und muss bestellt werden." }]);
    expect(selectionOf(STEIN_GRAU, {})).toEqual([]);
  });

  it("winwall: the first decor with its plates and the purchase total", () => {
    const wv = { wvSupplier: "ww", wvWwRows: JSON.stringify([{ code: "WS203", fmt: "15", qty: 2 }, { code: "WS203", fmt: "17", qty: 1 }, { code: "WS000", fmt: "15", qty: 4 }]) };
    expect(selectionOf(wv)).toEqual([{
      name: "Wandverkleidung Marmor weiß", meta: "WS 203 · WV-WW · 2 × 100×250 cm (WS20315) · 1 × 150×250 cm (WS20317)", price: "482,20 € Einkauf netto, ohne Zubehör", plain: "",
      img: "/assets/winwall/panel/WS203.jpg", stock: null, own: 0,
    }]);
    expect(selectionOf({ wvSupplier: "ww" })).toEqual([]);
  });
});

describe("Wandverkleidung „Ihre Auswahl“ — on the step", () => {
  async function open() {
    fakeServer({ ...BASE, "GET /admin/api/config/public": { body: { WV_OWN_LAGER: { V3WVK02: 4 } } }, "GET /api/vigor-prices?ids=V3WVK02&full=1": { body: vigour.vigorPrices.V3WVK02 } });
    renderApp(`/deal/${KEY}/bu/Wandverkleidung`);
    await screen.findByRole("heading", { name: "Wandverkleidung" });
    act(() => useOfferStore.getState().patch("wandverkleidung" as never, STEIN_GRAU as never));
    return screen.findByTestId("wv-selected");
  }
  const part = (el: HTMLElement, name: string) => el.querySelector(`[data-part="${name}"]`)?.textContent ?? null;

  it("the chosen decor's picture, article, price and stock", async () => {
    const card = await open();
    expect(card.querySelector("img")!.getAttribute("src")).toBe("/assets/stein grau .jpeg");
    expect([part(card, "name"), part(card, "meta"), part(card, "price")]).toEqual(["Wandverkleidung V3 Alu 997x 2550mm", "Stein grau · Art.-Nr. V3WVK02", "3 × 175,84 € = 527,52 €"]);
    await waitFor(() => expect(part(card, "own")).toBe("4 Im eigenen Lager"));
    expect(within(card).getByTitle("Der Artikel ist im Lager verfügbar. Der Bestand beträgt 19 Stück.").textContent).toBe("19 Auf Lager");
  });

  it("Kundenmodus: the quantity instead of the price, no own stock", async () => {
    const card = await open();
    await waitFor(() => expect(part(card, "own")).not.toBeNull());
    act(() => setCustomerMode(true));
    expect(part(card, "price")).toBe("3 Stück");
    expect(part(card, "own")).toBeNull();
  });
});

describe("own stock on the VIGOUR colour tiles (today's `.wv-tile-own-badge`)", () => {
  it("rules: the widths in stock, none → nothing; Sonderdekor and unknown colours have none", () => {
    expect(ownStockText({ V3WVK02: 4, V3WV02: 1 }, "Stein grau")).toBe("Lager: 997: 4 / 1497: 1");
    expect(ownStockText({ V3WV02: 2 }, "stein grau")).toBe("Lager: 1497: 2");
    expect(ownStockText({ V3WVK02: 0 }, "Stein grau")).toBe("");
    expect(ownStockText({ V3WVK09: 3 }, "Sonderdekor")).toBe("");
    expect(ownStockText({ V3WVK09: 3 }, "Lila")).toBe("");
  });

  it("on the step: the tile shows our stock, the Kundenmodus hides it", async () => {
    fakeServer({ ...BASE, "GET /admin/api/config/public": { body: { WV_OWN_LAGER: { V3WVK02: 4, V3WV02: 1 } } }, "GET /api/vigor-prices?ids=V3WVK02&full=1": { body: vigour.vigorPrices.V3WVK02 } });
    renderApp(`/deal/${KEY}/bu/Wandverkleidung`);
    await screen.findByRole("heading", { name: "Wandverkleidung" });
    act(() => useOfferStore.getState().patch("wandverkleidung" as never, STEIN_GRAU as never));
    const colors = await screen.findByTestId("vgs-colors");
    const own = (code: string) => colors.querySelector(`[data-code="${code}"] [data-part="own"]`)?.textContent ?? null;
    await waitFor(() => expect(own("Stein grau")).toBe("Lager: 997: 4 / 1497: 1"));
    expect(own("Marmor weiß")).toBeNull();
    act(() => setCustomerMode(true));
    expect(own("Stein grau")).toBeNull();
  });
});
