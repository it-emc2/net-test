// Step status in the step list (U-011 D2): derived from the offer, shown in the sidebar.
// The list is compact (owner 2026-12-04) and nothing is collapsed by default (owner 2026-12-07);
// `showAllSteps` still opens whatever a test closed.
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { BASE, fakeServer, renderApp, showAllSteps } from "./helpers.js";

const KEY = "t-0123456789abcdef01234567";
const patch = (section: string, fields: Record<string, unknown>) => act(() => { (useOfferStore.getState().patch as any)(section, fields); });
const nav = () => screen.getByRole("navigation", { name: "Schritte" });
const showAll = () => showAllSteps(nav());
const link = (label: RegExp) => { showAll(); return within(nav()).getByRole("link", { name: label }); };
const state = (label: RegExp) => link(label).getAttribute("data-state");
async function open() {
  fakeServer({ ...BASE });
  renderApp(`/deal/${KEY}/bu/Optional`);
  await screen.findByRole("navigation", { name: "Schritte" });
}

describe("step status", () => {
  it("done = has content; open = nothing yet; off = switched off (right label, not counted)", async () => {
    await open();
    patch("duschwanne", { trayEnabled: true, chosenTrayProductId: null });
    await waitFor(() => expect(state(/^Duschwanne/)).toBe("open"));
    patch("duschwanne", { chosenTrayProductId: "SLA123" });
    await waitFor(() => expect(state(/^Duschwanne/)).toBe("done"));
    expect(link(/^Duschwanne/)).toHaveAccessibleName("Duschwanne – erledigt");
    patch("duschwanne", { trayEnabled: false });
    await waitFor(() => expect(state(/^Duschwanne/)).toBe("off"));
    expect(link(/^Duschwanne/)).toHaveTextContent(/^Duschwanne$/); // one line: the status is in the name only
    expect(link(/^Duschwanne/)).toHaveAccessibleName("Duschwanne – nicht gewählt");
  });

  it("a step check that finds a problem → warning; its text in the name and the tooltip, not on the row", async () => {
    await open();
    patch("duschwanne", { addFlooring: true });
    await waitFor(() => expect(state(/^Fußboden/)).toBe("warn"));
    const name = link(/^Fußboden/).getAttribute("aria-label")!;
    expect(name.replace("Fußboden – ", "").length).toBeGreaterThan(3);
    expect(link(/^Fußboden/)).toHaveAttribute("title", name);
    expect(link(/^Fußboden/)).toHaveTextContent(/^Fußboden$/);
  });

  it("compact list: groups start open and can be closed; every step is shown, nothing else in the list", async () => {
    fakeServer({ ...BASE });
    renderApp(`/deal/${KEY}/bu/Duschwanne`);
    await screen.findByRole("navigation", { name: "Schritte" });
    patch("duschwanne", { trayEnabled: false, addFlooring: false });
    patch("wandverkleidung", { wvEnabled: false });
    patch("duschabtrennung", { configEnabled: true, curtainEnabled: false });
    const header = (name: RegExp) => within(nav()).getByRole("button", { name });
    // every group starts open
    await waitFor(() => expect(within(nav()).getByRole("link", { name: /^Fußboden/ })).toHaveAttribute("data-state", "off"));
    expect(header(/^II · Material für Badumbau/)).toHaveAttribute("aria-expanded", "true");
    expect(header(/^I · Auszuführende Arbeiten/)).toHaveAttribute("aria-expanded", "true");
    expect(within(nav()).getByRole("link", { name: /^Arbeiten/ })).toBeTruthy();
    // every step is shown, chosen or not; there is no row that hides them and no progress line
    expect(within(nav()).getByRole("link", { name: /^Duschwanne/ })).toHaveAttribute("data-state", "off");
    expect(within(nav()).getByRole("link", { name: /^Duschabtrennung/ })).toBeTruthy();
    expect(within(nav()).queryByRole("button", { name: /nicht gewählt/ })).toBeNull();
    expect(within(nav()).queryByRole("progressbar")).toBeNull();
    // another group closes and opens with its header
    await userEvent.click(header(/^I · Auszuführende Arbeiten/));
    expect(within(nav()).queryByRole("link", { name: /^Arbeiten/ })).toBeNull();
    await userEvent.click(header(/^I · Auszuführende Arbeiten/));
    expect(within(nav()).getByRole("link", { name: /^Arbeiten/ })).toBeTruthy();
    // the header counts done of the counted steps of its group (only the Duschabtrennung counts here)
    expect(header(/^II · Material für Badumbau/)).toHaveTextContent(/0 von 1$/);
  });

  it("Optional: done with one pick; Wandverkleidung: off until switched on", async () => {
    await open();
    await waitFor(() => expect(state(/^Optionale Produkte/)).toBe("open"));
    expect(state(/^Wandverkleidung/)).toBe("off");
    patch("optional", { qty_ABC: "1" });
    await waitFor(() => expect(state(/^Optionale Produkte/)).toBe("done"));
  });

  it("Badewannentür: Arbeiten and the door step have a status; the door step warns while the tub shape or door is missing (U-031)", async () => {
    fakeServer({ ...BASE });
    renderApp(`/deal/${KEY}/bwt/Rabatt`);
    await screen.findByRole("navigation", { name: "Schritte" });
    patch("bwt", { bwtShape: "", bwtDoorType: undefined, workTasks: [], extraTasks: [] });
    await waitFor(() => expect(state(/^Badewannentür/)).toBe("warn"));
    expect(state(/^Arbeiten/)).toBe("open");
    patch("bwt", { bwtShape: "Normal, rechteckig", bwtDoorType: "Universal / Standard Tür", workTasks: ["deliver_install_bwt_door"] });
    await waitFor(() => expect(state(/^Badewannentür/)).toBe("done"));
    expect(state(/^Arbeiten/)).toBe("done");
  });

  it("Angebotscheck: red with the number of open rows", async () => {
    await open();
    await waitFor(() => expect(state(/^Angebotscheck/)).toBe("check"));
    expect(link(/^Angebotscheck/)).toHaveTextContent(/\d+ offen/);
  });

  it("an old offer without switches: statuses come from what is stored", async () => {
    await open();
    patch("duschwanne", { trayEnabled: undefined, chosenTrayProductId: "SLA123" });
    patch("duschabtrennung", { configEnabled: undefined, configurator: { lines: [{ id: "x" }] } });
    await waitFor(() => expect(state(/^Duschwanne/)).toBe("done"));
    expect(state(/^Duschabtrennung/)).toBe("done");
    expect(state(/^Duschvorhang/)).toBe("off");
  });
});
