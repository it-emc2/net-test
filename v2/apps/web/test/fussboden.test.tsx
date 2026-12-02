// Fußboden (Badumbau) must store and show what today's UI does for the same inputs.
// Reference: fixtures/fussboden.json, recorded from today's UI by v2/scripts/capture-fussboden.cjs
// (with the answers of the price list and the panel lines of the price, replayed here).
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { adhesivePacks, calcTotal, fussbodenProblem, kindOf, panelsFrom, sealingFor, setKind, setMode, standardTiles } from "../src/features/steps/fussboden/rules.js";
import arbeiten from "./fixtures/arbeiten.json" with { type: "json" };
import reference from "./fixtures/fussboden.json" with { type: "json" };
import { BASE, fakeServer, renderApp, type Reply } from "./helpers.js";

const KEY = "t-0123456789abcdef01234567";
const offer = () => useOfferStore.getState().offer as Record<string, any>;
const PRODUCTS: Record<string, Reply> = {
  ...Object.fromEntries(Object.entries(reference.products).filter(([, p]) => "price" in p).map(([id, p]) => [`GET /api/products/${id}`, { body: p }])),
  "GET /api/products?prefix=BP&source=badolux&limit=200": { body: reference.standardFloors },
};
type Scenario = (typeof reference.scenarios)[number];

async function open(lines: unknown[] = []) {
  fakeServer({ ...BASE, "GET /admin/api/config/public": { body: arbeiten.config }, ...PRODUCTS, "POST /api/price": { body: { total: 10, selfPayAmount: 0, materials: { lines } } } });
  const router = renderApp(`/deal/${KEY}/bu/Fussboden`);
  await screen.findByRole("heading", { name: "Fußboden" });
  return { base: structuredClone(offer()), router };
}
const tile = (n: number) => screen.getAllByTestId("fb-tile")[n]!.querySelector("input")!;
async function play(steps: (string | number)[][]) {
  const user = userEvent.setup();
  for (const [kind, a, b, c] of steps) {
    if (kind === "on" || kind === "off") await user.click(screen.getByRole("switch", { name: "Fußboden" }));
    else if (kind === "tab") await user.click(screen.getByRole("tab", { name: a === "wall" ? "Wandverkleidung als Fußboden" : "Fußboden" }));
    else if (kind === "tier") await user.click(within(screen.getByRole("group", { name: "Produktlinie wählen" })).getByRole("button", { name: a === "standard" ? /^Badolux/ : /^Hassmann/ }));
    else if (kind === "confirm") await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: a === "yes" ? /umstellen$/ : "Abbrechen" }));
    else if (kind === "kind") await user.click(screen.getByRole("group", { name: "Umfang" }).querySelector(`input[value="${a}"]`)!);
    else if (kind === "area") fireEvent.change(screen.getByLabelText("Fläche in m²"), { target: { value: a } });
    else if (kind === "color") await user.click(screen.getAllByTestId("fb-tile").find((t) => t.dataset.value!.endsWith(`|${a}`))!.querySelector("input")!);
    else if (kind === "budget") { await waitFor(() => expect(screen.getAllByTestId("fb-tile").length).toBe(reference.standardFloors.length)); await user.click(tile(Number(a) - 1)); }
    else if (kind === "acc") await user.click(screen.getByRole("checkbox", { name: a === "adhesive" ? /^Flächenkleber/ : /^Bodenabdichtung/ }));
    else if (kind === "calc") await user.click(screen.getByRole("button", { name: /^Flächenrechner/ }));
    else if (kind === "row") { fireEvent.change(screen.getByLabelText(`Länge ${a} in m`), { target: { value: b } }); fireEvent.change(screen.getByLabelText(`Breite ${a} in m`), { target: { value: c } }); }
    else if (kind === "row+") await user.click(screen.getByRole("button", { name: "Zeile hinzufügen" }));
    else if (kind === "sign") await user.click(screen.getAllByTestId("fb-calc-row")[Number(a) - 1]!.querySelector("button")!);
    else if (kind === "row-") await user.click(screen.getByRole("button", { name: `Zeile ${a} entfernen` }));
    else if (kind === "apply") await user.click(screen.getByRole("button", { name: "In Fläche übernehmen" }));
    else if (kind === "next") await user.click(screen.getByRole("link", { name: /^Weiter zu/ }));
    else throw new Error(`step not handled: ${kind}`);
    // the Standard coverings come from the price list: wait for them where the line is Standard
    if (kind === "tier" && a === "standard" && !screen.queryByRole("alertdialog")) await waitFor(() => expect(screen.getAllByTestId("fb-tile").length).toBe(reference.standardFloors.length));
  }
}
const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])])) : v);
const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const changed = (base: Record<string, unknown>, now: Record<string, unknown>) => Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(now)])]
  .filter((k) => !same(base[k], now[k])).map((k) => [k, k in now ? now[k] : "<removed>"]));
const without = (o: Record<string, unknown>, key: string) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== key));
/** the recording is today's HTML: "Badolux guenstig" / "Hassmann Vigour · Markenqualitaet". React shows the names alone
 *  (UX-CHANGES U-042, owner 2026-11-19). The button text is the name and the line below it, without a space. */
const withoutClaims = (t: string) => t.replace(/ ?guenstig/, "").replace(/ ?Vigour · Markenqualitaet/, "");
const squeeze = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, "");
const tiles = () => screen.queryAllByTestId("fb-tile").map((t) => ({ value: t.dataset.value, caption: t.querySelector('[data-part="caption"]')!.textContent, checked: t.querySelector("input")!.checked }));

describe("Fußboden stores and shows what today's UI does", () => {
  it.each(reference.scenarios.map((s) => [s.name, s] as const))("%s", async (_name, scenario: Scenario) => {
    const { base, router } = await open(scenario.priceLines);
    const steps = scenario.steps.filter(([kind]) => kind !== "next");
    await play(steps);
    // `computed` is compared on its own: today's page starts with the unit prices not yet read,
    // so its recorded "before" differs from a new offer's
    const { computed, ...fields } = scenario.duschwanne as Record<string, unknown>;
    await waitFor(() => expect(without(changed(base.duschwanne, offer().duschwanne), "computed")).toEqual(fields));
    if (computed) expect(offer().duschwanne.computed).toEqual(computed);
    expect(changed(base.Arbeitszeit, offer().Arbeitszeit)).toEqual(scenario.arbeitszeit);

    const v = scenario.view;
    expect((screen.getByRole("switch", { name: "Fußboden" }) as HTMLInputElement).checked).toBe(v.on);
    expect(!!screen.queryByRole("tablist")).toBe(v.tabs);
    if (v.tabs) expect(screen.getByRole("tab", { selected: true }).textContent).toBe(v.tab === "wall" ? "Wandverkleidung als Fußboden" : "Fußboden");
    expect(!!document.getElementById("fb-area")).toBe(v.floorShown); // the mode Fußboden (the other mode has a product line too)
    if (v.floorShown) {
      expect(within(screen.getByRole("group", { name: "Produktlinie wählen" })).getByRole("button", { pressed: true }).textContent).toMatch(v.tier === "standard" ? /^Badolux/ : /^Hassmann/);
      expect(within(screen.getByRole("group", { name: "Produktlinie wählen" })).getAllByRole("button").map((b) => b.textContent)).toEqual(v.tierButtons.map(withoutClaims)); // the name, then the line below
      expect(screen.queryByText(/Fußbodenoptionen verfügbar/)?.textContent ?? "").toBe(v.standardEmpty);
      const ask = screen.queryByRole("alertdialog"); // "change the line?": its title, its message and its button, as today's dialog says them
      expect(ask ? [...ask.querySelectorAll("strong, p")].map((n) => n.textContent).concat(ask.querySelector("button")!.textContent) : null).toEqual(v.confirmText);
      expect(screen.getByTestId("fb-tier-line").textContent).toBe(v.tierLine);
      expect((screen.getByRole("group", { name: "Umfang" }).querySelector("input:checked") as HTMLInputElement | null)?.value ?? "").toBe(v.kind);
      expect((screen.getByLabelText("Fläche in m²") as HTMLInputElement).value).toBe(v.area);
      expect(screen.getByRole("button", { name: /^Flächenrechner/ }).textContent).toBe(v.calcToggle);
      expect(!!screen.queryByTestId("fb-calc")).toBe(v.calcOpen);
      if (v.calcOpen) {
        expect(screen.getByTestId("fb-calc-total").textContent).toBe(v.calcTotal);
        expect(screen.getAllByTestId("fb-calc-row").map((r, i) => ({ sign: r.querySelector("button")!.textContent, length: (screen.getByLabelText(`Länge ${i + 1} in m`) as HTMLInputElement).value, width: (screen.getByLabelText(`Breite ${i + 1} in m`) as HTMLInputElement).value, area: r.querySelector('[data-part="area"]')!.textContent })))
          .toEqual(v.calcRows);
      }
      expect(tiles()).toEqual(v.premiumShown ? v.premium : v.standard); // the coverings of the active line, the same one picked
      await waitFor(() => expect(screen.getByTestId("fb-panels").textContent).toBe(v.panels)); // from the price
      expect([(screen.getByRole("checkbox", { name: /^Flächenkleber/ }) as HTMLInputElement).checked, screen.getByTestId("fb-adhesive-hint").textContent]).toEqual([v.adhesive.checked, v.adhesive.hint]);
      expect([(screen.getByRole("checkbox", { name: /^Bodenabdichtung/ }) as HTMLInputElement).checked, screen.getByTestId("fb-sealing-hint").textContent]).toEqual([v.sealing.checked, v.sealing.hint]);
      await waitFor(() => expect(squeeze(screen.queryByTestId("fb-summary")?.textContent).replace(/^IhreAuswahl/, "")).toBe(squeeze(v.summary)));
    }

    if ("next" in scenario && scenario.next) { // "Weiter": goes on, or says what is missing
      await play([["next"]]);
      await waitFor(() => expect(router.state.location.pathname.split("/")[4]).toBe(scenario.next!.step));
      if (scenario.next.alerts.length) expect(await screen.findByText(new RegExp(`^${scenario.next.alerts[0]!.replace(/\.$/, "")}`))).toBeInTheDocument();
    }
  });
});

describe("Fußboden — rules", () => {
  it("quantities: adhesive per 0,6 m², sealing set for 7 m² and a roll per further 5 m² (with 15 % offcut)", () => {
    expect([0, 0.6, 0.61, 4.5, 12.5].map(adhesivePacks)).toEqual([0, 1, 2, 8, 21]);
    expect([sealingFor(4, true), sealingFor(12, true), sealingFor(12, false)].map((s) => [s.sets, s.rolls])).toEqual([[1, 0], [1, 2], [0, 0]]);
    expect(calcTotal([{ subtract: false, length: "3.2", width: "1.8" }, { subtract: true, length: "10", width: "10" }])).toBe(0); // never below 0
  });

  it("the Standard coverings are the Badolux plates of the price list; the panels are what the price says", () => {
    expect(standardTiles([{ productId: "BP002", name: "Hydroträgerplatte grau", source: "badolux" }, { productId: "BP001", name: "Hydroträgerplatte steingrau", source: "Badolux" }, { productId: "XX1", name: "x", source: "badolux" }, { productId: "BP9", name: "y", source: "other" }]).map((t) => [t.value, t.caption]))
      .toEqual([["BP001|Hydroträgerplatte steingrau", "steingrau"], ["BP002|Hydroträgerplatte grau", "grau"]]);
    const price = { materials: { lines: [{ productId: "V5FB02", label: "Fußboden individ. 5.0", qty: 3 }, { productId: "V5FB02", label: "- 18 Stk Fußboden-Paneele", qty: 18 }] } };
    expect([panelsFrom(price, { flooringProduct: ["V5FB02|Lava-Beige"] }), panelsFrom(price, {}), panelsFrom(null, {})]).toEqual([18, 18, 0]);
  });

  it("typing the area is ONE change of the offer", async () => {
    await open();
    await play([["on"]]);
    const before = useOfferStore.getState().version;
    await play([["area", "4,5"]]);
    expect(useOfferStore.getState().version).toBe(before + 1);
  });
});

describe("„Umfang“ is asked once, before the mode (owner 2026-12-02)", () => {
  const radios = () => screen.getAllByRole("radio", { name: /^(Nur Fehlstellen|Gesamter Badboden)$/ });
  const checked = () => (radios().find((r) => (r as HTMLInputElement).checked) as HTMLInputElement | undefined)?.value ?? "";
  const dw = () => offer().duschwanne as Record<string, unknown>;

  it("one choice above Fußboden / Wandverkleidung als Fußboden, in both modes; it writes the active mode's field", async () => {
    await open();
    await play([["on"]]);
    expect(radios()).toHaveLength(2);
    const umfang = screen.getByRole("group", { name: "Umfang" }), tabs = screen.getByRole("tablist");
    expect(umfang.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // asked first
    await play([["kind", "Fehlstellen"]]);
    expect([dw().floorKind, dw().wallCladdingKind]).toEqual(["Fehlstellen", undefined]);
    await play([["tab", "wall"]]);
    expect(radios()).toHaveLength(2); // still once
    expect([checked(), dw().wallCladdingKind]).toEqual(["Fehlstellen", "Fehlstellen"]); // carried over
    await play([["kind", "Gesamtes-Bad"]]);
    expect([dw().floorKind, dw().wallCladdingKind]).toEqual([undefined, "Gesamtes-Bad"]); // the floor mode's own was emptied when it was left, as today
    await play([["tab", "floor"]]);
    expect([checked(), dw().floorKind, dw().wallCladdingKind]).toEqual(["Gesamtes-Bad", "Gesamtes-Bad", "Gesamtes-Bad"]);
    await play([["off"]]);
    expect(screen.queryByRole("group", { name: "Umfang" })).toBeNull(); // switched off: only the switch
  });

  it("an older offer whose two fields differ shows the active mode's answer", async () => {
    await open();
    act(() => useOfferStore.getState().patch("duschwanne", { addWallCladding: "on", addFlooring: false, floorKind: "Gesamtes-Bad", wallCladdingKind: "Fehlstellen" }));
    await waitFor(() => expect(checked()).toBe("Fehlstellen"));
  });

  it("„Weiter“ without „Umfang“ in the mode Fußboden points at the one choice", async () => {
    await open();
    await play([["on"], ["area", "4"], ["next"]]);
    await waitFor(() => expect((document.activeElement as HTMLInputElement | null)?.name).toBe("fb-kind")); // the step check focuses the one choice
    expect(fussbodenProblem({ addFlooring: true, floorArea: "4", flooringProduct: ["V5FB02|Lava-Beige"], floorAdhesive: ["x"] })).toEqual({ message: "Bitte füllen Sie alle Pflichtfelder in „Fußboden\" aus: Umfang", focus: '[name="fb-kind"]' });
    expect(document.querySelectorAll('[name="fb-kind"]')).toHaveLength(2); // the two radios of the one choice
  });

  it("the rules: the active field is read and written; a change of the mode carries it, switching off and on does not invent one", () => {
    const wall = { addWallCladding: "on", addFlooring: false, floorKind: "Gesamtes-Bad", wallCladdingKind: "Fehlstellen" };
    expect([kindOf(wall), kindOf({ addFlooring: true, floorKind: "Gesamtes-Bad", wallCladdingKind: "Fehlstellen" }), kindOf({})]).toEqual(["Fehlstellen", "Gesamtes-Bad", ""]);
    expect([setKind(wall, "Gesamtes-Bad"), setKind({ addFlooring: true }, "Fehlstellen")]).toEqual([{ wallCladdingKind: "Gesamtes-Bad" }, { floorKind: "Fehlstellen" }]);
    expect(setMode(wall, true, "floor")).toMatchObject({ addFlooring: true, floorKind: "Fehlstellen" });
    expect(setMode({ addFlooring: true, floorKind: "Gesamtes-Bad" }, true, "wall")).toMatchObject({ addWallCladding: "on", floorKind: undefined, wallCladdingKind: "Gesamtes-Bad" });
    expect(setMode(wall, false, "wall")).not.toHaveProperty("floorKind");
    expect(setMode({ wallCladdingKind: "Fehlstellen" }, true, "floor")).not.toHaveProperty("floorKind"); // from off: nothing carried
  });
});
