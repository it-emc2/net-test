// The session ends while an offer is being edited (expired on the server): the next call answers
// 401. What was typed goes to the device, the login form takes the page's place (the address
// stays), and after the login the offer is open again with the input and is saved.
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { flushDraft, useOfferStore } from "../src/features/offer/index.js";
import { endsSession } from "../src/shared/api/index.js";
import { usePrefs } from "../src/shared/lib/prefs.js";
import { BASE, fakeServer, renderApp, USER, type Reply } from "./helpers.js";

const S = () => useOfferStore.getState();
const SNAP = "oc.snapshot.4711";
const PUT = "PUT /api/deals/4711/draft";
const snap = () => JSON.parse(localStorage.getItem(SNAP) ?? "null") as { revision: number; payload: { Kundendaten: Record<string, unknown> } } | null;
const draft: Reply = { body: { dealId: "4711", offerType: "bu", payload: { activeOffer: "bu", Kundendaten: { city: "Hof" } }, revision: 2, updatedAt: "2026-12-04T10:00:00Z", updatedBy: "x" } };
const unauthorized = (message = "Bitte anmelden"): Reply => ({ status: 401, body: { error: { code: "UNAUTHORIZED", message, requestId: "t" } } });

beforeEach(() => { localStorage.clear(); usePrefs.getState().setAutosave(true); });

describe("session ended while editing", () => {
  it("save answers 401 → device copy, login form in place, no error → after login the typed input is saved", async () => {
    let signedIn = true;
    const s = fakeServer({
      ...BASE,
      "GET /api/deals/4711/draft": draft,
      [PUT]: () => (signedIn ? { body: { dealId: "4711", revision: 3, changed: true } } : unauthorized()),
      "POST /api/auth/login": () => { signedIn = true; return { body: { token: "t", user: USER } }; },
    });
    renderApp("/deal/4711/bu/Kundendaten");
    await screen.findByLabelText("Vorname");
    signedIn = false; // the session expires on the server
    act(() => { S().patch("Kundendaten", { city: "Bamberg" }); });
    await act(async () => { await flushDraft(); });

    expect(await screen.findByRole("heading", { name: "Anmeldung" })).toBeTruthy();
    expect(snap()).toMatchObject({ revision: 2, payload: { Kundendaten: { city: "Bamberg" } } });
    expect(screen.queryByText(/Nicht gespeichert/)).toBeNull(); // no red toast: the login form says it all

    const user = userEvent.setup();
    await user.type(screen.getByLabelText("E-Mail"), "ap@example.test");
    await user.type(screen.getByLabelText("Passwort"), "geheim");
    await user.click(screen.getByRole("button", { name: "Anmelden" }));

    await screen.findByLabelText("Vorname");
    expect(S().offer?.Kundendaten).toMatchObject({ city: "Bamberg" });
    await waitFor(() => expect(s.calls.filter((c) => c.key === PUT && (c.body as { payload: { Kundendaten: { city: string } } }).payload.Kundendaten.city === "Bamberg")).toHaveLength(2), { timeout: 5000 });
    await waitFor(() => expect(S().revision).toBe(3));
    expect(snap()).toBeNull(); // the server has it now
  });

  it("a wrong password stays an error of the login form", async () => {
    fakeServer({ ...BASE, "GET /api/auth/me": unauthorized("Nicht angemeldet"), "POST /api/auth/login": unauthorized("E-Mail oder Passwort falsch") });
    renderApp("/");
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("E-Mail"), "ap@example.test");
    await user.type(screen.getByLabelText("Passwort"), "falsch");
    await user.click(screen.getByRole("button", { name: "Anmelden" }));
    expect(await screen.findByText("E-Mail oder Passwort falsch")).toBeTruthy();
  });

  it("only 401 of a call made while signed in ends the session — not the login or the session question", () => {
    expect(endsSession(401, "saveDealDraft")).toBe(true);
    expect(endsSession(401)).toBe(true); // a document route
    expect(endsSession(401, "confirmPassword")).toBe(false); // a wrong password in the send release, not a lost session
    expect(endsSession(401, "adminSettings", "INVALID_CREDENTIALS")).toBe(false); // any "wrong password" answer, whatever the route
    expect(endsSession(401, "saveDealDraft", "UNAUTHORIZED")).toBe(true);
    expect(endsSession(401, "login")).toBe(false);
    expect(endsSession(401, "me")).toBe(false);
    expect(endsSession(403, "saveDealDraft")).toBe(false);
  });
});
