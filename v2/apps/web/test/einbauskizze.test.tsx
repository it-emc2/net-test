// Einbauskizze (owner 2026-11-30) — the card on the step Duschabtrennung: shown under a complete VIGOUR
// enclosure once the tray has a size; opening writes nothing; a tap on the picture stores the sentence,
// the button confirms it; a new tray size takes sentence and confirmation away. The rules: einbauskizze-rules.test.ts.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { BASE, fakeServer, renderApp } from "./helpers.js";
import { ECKEINSTIEG, vigour, art } from "./einbauskizze-model.js";

type Payload = Record<string, any>;
const offer = () => useOfferStore.getState().offer as Payload;
const skizze = () => offer().duschabtrennung?.einbauskizze;

function open(setup: ReturnType<typeof vigour>, duschwanne: Payload) {
  const payload = {
    activeOffer: "bu", Kundendaten: { firstName: "Test", lastName: "Kunde" }, duschwanne,
    duschabtrennung: { configEnabled: true, configurator: { state: [{ ...setup.state, __supplier: "vigour" }], lines: [{ label: "Tür", articleNumber: "X", net: 100, qty: 1 }] }, quickAdd: [{ kind: "config", label: "Tür", qty: 1, price: 100, productId: "X" }] },
  };
  const server = fakeServer({ ...BASE, "GET /api/da-config/model/vigour": { body: setup.model }, "POST /api/bitrix/log-action": { body: { ok: true } },
    "GET /api/deals/*/draft": { body: { dealId: "4711", revision: 3, offerType: "bu", payload, updatedAt: "2026-11-30T10:00:00.000Z", updatedBy: "ap@example.test" } } });
  renderApp("/deal/4711/bu/DuschabtrennungNeu");
  return server;
}

describe("Einbauskizze on the step Duschabtrennung", () => {
  it("Eckeinstieg: the rep picks the wall, confirms; a new tray size takes the sentence away", async () => {
    open(ECKEINSTIEG(), { tray_w_cm: "100", tray_l_cm: "90" });
    const card = await screen.findByTestId("da-einbauskizze");
    expect(within(card).getByRole("heading", { name: "So wird die Dusche eingebaut" })).toBeTruthy();
    expect(card.querySelector('[data-part="what"]')!.textContent).toContain("Duschwanne 100 × 90 cm · Gleittür 2-teilig");
    // two mirror pictures, none picked; nothing stored by opening
    const tiles = within(card).getAllByRole("radio");
    expect(tiles.map((t) => t.getAttribute("aria-label"))).toEqual(["Wand links", "Wand rechts"]);
    expect(card.querySelector('[data-part="answer-missing"]')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 200));
    expect(skizze()).toBeUndefined();

    const user = userEvent.setup();
    await user.click(within(card).getByRole("radio", { name: "Wand links" }));
    const text = "Lange Seite (100 cm) an der Rückwand · Wand links · Einstieg an der Ecke vorn rechts";
    await waitFor(() => expect(skizze()).toMatchObject({ v: 1, kind: "eckeinstieg", side: "links", trayLongOn: "rueckwand", confirmed: false, text }));
    expect(within(screen.getByTestId("da-einbauskizze")).getByRole("img", { name: text })).toBeTruthy();
    expect(screen.getByTestId("da-einbauskizze").querySelector('[data-part="answer"]')!.textContent).toBe(text);
    expect(screen.getByText("Noch nicht bestätigt. Das Angebot lässt sich trotzdem erstellen.")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Stimmt so mit dem Bad überein" }));
    await waitFor(() => expect(skizze()?.confirmed).toBe(true));
    expect(screen.getByRole("button", { name: "Stimmt so mit dem Bad überein" }).getAttribute("aria-pressed")).toBe("true");

    // the same tray typed the other way round: still the same tray
    useOfferStore.getState().patch("duschwanne" as never, { tray_w_cm: "90", tray_l_cm: "100" } as never);
    await new Promise((r) => setTimeout(r, 100));
    expect(skizze()).toMatchObject({ confirmed: true, text });
    // another tray: sentence and confirmation go; these halves fit it in no lie → the message
    useOfferStore.getState().patch("duschwanne" as never, { tray_w_cm: "100", tray_l_cm: "92" } as never);
    await waitFor(() => expect(skizze()).toMatchObject({ confirmed: false, side: null }));
    expect(skizze().text).toBeUndefined();
    expect(within(screen.getByTestId("da-einbauskizze")).getByRole("alert").textContent).toMatch(/^Rechte Türhälfte 90 cm .* passt zu keiner Seite der Duschwanne 100 × 92 cm\. Bitte prüfen Sie/);
  });

  it("Nische, Pendeltür links: one picture, preselected from the configuration; the sentence at once", async () => {
    const s = vigour("053_Pendeltuere_1tlg._Nische", "Pendeltür 1-teilig", [{ key: "Auswahl_Tuer1", a: art("V2PN90L", 900, "Pendeltür 1-tlg. f.Ni. V2 li. 900x1950", ["Verstellbereich", 877, 905]) }], "LINKS", "010_Nischenloesung");
    open(s, { tray_w_cm: "90", tray_l_cm: "120" });
    const card = await screen.findByTestId("da-einbauskizze");
    const tiles = within(card).getAllByRole("radio");
    expect(tiles.map((t) => [t.getAttribute("aria-label"), (t as HTMLInputElement).checked])).toEqual([["Anschlag links", true]]);
    expect(card.querySelector('[data-part="answer"]')!.textContent).toBe("Anschlag LINKS · Griff rechts · Tür öffnet nach außen · Kurze Seite (90 cm) an der Rückwand");
    await new Promise((r) => setTimeout(r, 200));
    expect(skizze()).toBeUndefined(); // shown, not stored: opening writes nothing
  });

  it("no tray size: no card", async () => {
    open(ECKEINSTIEG(), {});
    await screen.findByTestId("da-card");
    await screen.findByTestId("da-summary");
    expect(screen.queryByTestId("da-einbauskizze")).toBeNull();
  });
});
