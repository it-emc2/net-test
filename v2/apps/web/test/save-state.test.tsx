// The header's saving pill: one text per state; a save without an answer whose input is on the
// device is a calm „Nicht gesendet“, not a warning (owner 2026-12-04).
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flushDraft, SaveState, useOfferStore } from "../src/features/offer/index.js";
import { unsentText } from "../src/features/offer/SaveState.js";
import { forgetUnanswered, stopRetry } from "../src/features/offer/model/save-retry.js";
import { usePrefs } from "../src/shared/lib/prefs.js";
import { fakeServer, type Reply } from "./helpers.js";

const PUT = "PUT /api/deals/4711/draft";
const err = (status: number, message: string): Reply => ({ status, body: { error: { code: "X", message, requestId: "t" } } });
const pill = () => screen.getByRole("status", { hidden: true }).closest("p")!;
const roleAlert = () => screen.queryByRole("alert", { hidden: true });
async function saveWith(reply: Reply) {
  fakeServer({ [PUT]: reply });
  act(() => { useOfferStore.getState().start("bu", { date: "2026-12-04" }, "4711"); useOfferStore.getState().patch("Kundendaten", { city: "Hof" }); });
  render(<SaveState />);
  await act(async () => { await flushDraft(); });
}

beforeEach(() => { usePrefs.getState().setAutosave(true); });
afterEach(() => { stopRetry(); forgetUnanswered(); });

describe("SaveState texts", () => {
  it("saved", async () => {
    await saveWith({ body: { dealId: "4711", revision: 1, changed: true } });
    expect(screen.getByTitle(/^Automatisch gespeichert · \d\d:\d\d$/)).toHaveTextContent("Gespeichert");
    expect(pill()).toHaveAttribute("data-save", "ok");
  });

  it("no answer, autosave on: calm, sent again by itself", async () => {
    await saveWith(err(503, "Der Server ist gerade nicht erreichbar."));
    const p = screen.getByTitle("Nicht gesendet – auf diesem Gerät gesichert. Wird automatisch erneut gesendet.");
    expect(p).toHaveTextContent("Nicht gesendet");
    expect(p).toHaveAttribute("data-save", "unsent");
    expect(roleAlert()).toBeNull(); // calm: a status, not an alert
  });

  it("no answer, autosave off: calm, asks for „Speichern“ later", async () => {
    usePrefs.getState().setAutosave(false);
    await saveWith(err(502, "Bad Gateway"));
    expect(screen.getByTitle("Nicht gesendet – auf diesem Gerät gesichert. Bitte tippen Sie später erneut auf „Speichern“.")).toHaveAttribute("data-save", "unsent");
    expect(screen.getByRole("button", { name: "Speichern" })).toBeInTheDocument();
  });

  it("refused (4xx): the warning as before", async () => {
    await saveWith(err(422, "Ungültige Angaben."));
    expect(screen.getByTitle("Nicht gespeichert")).toHaveAttribute("data-save", "bad");
    expect(roleAlert()).toHaveTextContent("Nicht gespeichert");
  });

  it("conflict: the warning as before", async () => {
    await saveWith(err(409, "geändert"));
    expect(screen.getByTitle("Nicht gespeichert – an anderer Stelle geändert")).toHaveAttribute("data-save", "bad");
  });

  it("Hauptmenü after leaving unsent input: says it waits on the device", async () => {
    await saveWith(err(503, "x"));
    act(() => { useOfferStore.getState().close(); });
    expect(screen.getByTitle("Nicht gesendet – auf diesem Gerät gesichert. Wird gesendet, sobald Sie das Angebot wieder öffnen.")).toHaveAttribute("data-save", "unsent");
  });

  it("device storage full: not calm — the page must stay open", () => {
    expect(unsentText({ auto: true, onDevice: false }, true)).toEqual(["Nicht gespeichert", "Nicht gespeichert – keine Verbindung. Wird automatisch erneut gesendet; bitte schließen Sie die Seite bis dahin nicht.", false]);
    expect(unsentText({ auto: false, onDevice: false }, true)[2]).toBe(false);
    expect(unsentText({ auto: true, onDevice: false }, false)).toEqual(["Nicht gespeichert", "Nicht gespeichert – keine Verbindung zum Server", false]);
  });
});
