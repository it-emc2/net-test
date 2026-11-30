// Duschwanne: every tray the step offers shows its picture before it is chosen; a tap on the picture
// shows it large and does NOT choose the tray; „Auswählen“ chooses (owner 2026-11-30). Trays without
// a picture keep the outline, which chooses as before.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import arbeiten from "./fixtures/arbeiten.json" with { type: "json" };
import { BASE, fakeServer, renderApp } from "./helpers.js";

const KEY = "t-0123456789abcdef01234567";
const offer = () => useOfferStore.getState().offer as Record<string, any>;
const TRAYS = [
  { productId: "DW090120", name: "Duschwanne Riviera 90 x 120", source: "badolux", widthCm: 90, lengthCm: 120, price: 300, image: "/assets/duschwanne/DW090120.jpg" },
  { productId: "DW090121", name: "Duschwanne Riviera 90 x 121", source: "badolux", widthCm: 90, lengthCm: 121, price: 310 },
];

async function open(results: unknown[]) {
  fakeServer({ ...BASE, "GET /admin/api/config/public": { body: arbeiten.config }, "GET /api/trays/suggest?*": { body: { results } } });
  renderApp(`/deal/${KEY}/bu/Duschwanne`);
  await screen.findByRole("heading", { name: "Duschwanne" });
  const user = userEvent.setup();
  await user.click(screen.getByRole("switch", { name: "Duschwanne" }));
  fireEvent.change(screen.getByLabelText("Breite in cm"), { target: { value: "90" } });
  fireEvent.change(screen.getByLabelText("Tiefe in cm"), { target: { value: "120" } });
  await waitFor(() => expect(screen.getAllByTestId("tray-card").length).toBeGreaterThan(0));
  return user;
}

describe("Duschwanne: a tray's picture without choosing it", () => {
  it("the picture shows before the choice; a tap shows it large and chooses nothing", async () => {
    const user = await open(TRAYS);
    const card = screen.getAllByTestId("tray-card").find((c) => c.dataset.id === "DW090120")!;
    expect(card.querySelector('[data-part="picture"] img')?.getAttribute("src")).toBe("/assets/duschwanne/DW090120.jpg");
    const before = structuredClone(offer().duschwanne);
    await user.click(within(card).getByRole("button", { name: /^Bild vergrößern: / }));
    const box = screen.getByTestId("tray-lightbox");
    expect(box.querySelector("img")?.getAttribute("src")).toBe("/assets/duschwanne/DW090120.jpg");
    expect(offer().duschwanne.chosenTrayProductId ?? "").toBe(before.chosenTrayProductId ?? "");
    expect(card.dataset.selected).toBe("false");
    // closing the large view (the backdrop and the button) does not choose either
    await user.click(box);
    expect(screen.queryByTestId("tray-lightbox")).toBeNull();
    await user.click(within(card).getByRole("button", { name: /^Bild vergrößern: / }));
    await user.click(within(screen.getByTestId("tray-lightbox")).getByRole("button", { name: "Schließen" }));
    expect(offer().duschwanne).toEqual(before);
    // the choice is its own, visible control
    expect(card.querySelector('[data-part="choose"]')?.textContent).toBe("Auswählen");
    await user.click(card.querySelector('[data-part="choose"]')!);
    await waitFor(() => expect(offer().duschwanne.chosenTrayProductId).toBe("DW090120"));
    const chosen = screen.getAllByTestId("tray-card").find((c) => c.dataset.id === "DW090120")!;
    expect(chosen.dataset.selected).toBe("true");
    expect(chosen.querySelector('[data-part="choose"]')?.textContent).toBe("Ausgewählt");
  });

  it("a tray without a picture keeps its outline, which chooses as before (no large view)", async () => {
    const user = await open([{ productId: "XY1", name: "Sonderwanne", source: "hassmann", widthCm: 90, lengthCm: 120, price: 1 }].concat(TRAYS as never[]));
    const card = await waitFor(() => screen.getAllByTestId("tray-card").find((c) => c.dataset.id === "XY1")!);
    expect(card.querySelector('[data-part="picture"] img')).toBeNull();
    expect(card.querySelector('[data-part="picture"] svg rect')).not.toBeNull();
    expect(within(card).queryByRole("button", { name: /^Bild vergrößern/ })).toBeNull();
    await user.click(card.querySelector('[data-part="picture"]')!);
    await waitFor(() => expect(offer().duschwanne.chosenTrayProductId).toBe("XY1"));
  });
});
