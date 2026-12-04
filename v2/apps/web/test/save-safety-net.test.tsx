// Save safety net (owner 2026-12-04): what was typed stays on the device and is sent again until
// the server has it. Not full offline: opening, pricing and planning still need the server.
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTOSAVE_MS, flushDraft, useOfferStore } from "../src/features/offer/index.js";
import { DEVICE_COPY_MAX_MS, DEVICE_COPY_MS, settleSnapshot } from "../src/features/offer/model/device-copy.js";
import { forgetUnanswered, retryPending, stopRetry } from "../src/features/offer/model/save-retry.js";
import { usePrefs } from "../src/shared/lib/prefs.js";
import { BASE, fakeServer, renderApp, type Reply } from "./helpers.js";

const S = () => useOfferStore.getState();
const SNAP = "oc.snapshot.4711";
const PATH = "/deal/4711/bu/Kundendaten";
const PUT = "PUT /api/deals/4711/draft";
const snap = () => JSON.parse(localStorage.getItem(SNAP) ?? "null") as { revision: number; payload: { Kundendaten: Record<string, unknown> } } | null;
const draft = (revision: number, payload: Record<string, unknown> = { activeOffer: "bu", Kundendaten: { city: "Hof" } }): Reply => ({ body: { dealId: "4711", offerType: "bu", payload, revision, updatedAt: "2026-12-04T10:00:00Z", updatedBy: "x" } });
const ok = (revision: number): Reply => ({ body: { dealId: "4711", revision, changed: true } });
const err = (status: number, message = "Der Server ist gerade nicht erreichbar."): Reply => ({ status, body: { error: { code: "X", message, requestId: "t" } } });
const UNSENT_AUTO = "Nicht gesendet – auf diesem Gerät gesichert. Wird automatisch erneut gesendet.";
const UNSENT_MANUAL = "Nicht gesendet – auf diesem Gerät gesichert. Bitte tippen Sie später erneut auf „Speichern“.";
/** the fake server, but every PUT fails without an answer while `down()` (a dead connection) */
function noConnectionWhile(down: () => boolean) {
  const inner = globalThis.fetch;
  vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => (down() && init.method === "PUT" ? Promise.reject(new TypeError("Failed to fetch")) : inner(url, init)));
}
const type = (city: string) => act(() => { S().patch("Kundendaten", { city }); });

beforeEach(() => { localStorage.clear(); usePrefs.getState().setAutosave(true); });
afterEach(() => { stopRetry(); forgetUnanswered(); });

describe("device copy while typing", () => {
  it("is written shortly after a change (no page hide needed) and dropped once the server has it", async () => {
    const s = fakeServer({ ...BASE, "GET /api/deals/4711/draft": draft(2), [PUT]: ok(3) });
    renderApp(PATH);
    await screen.findByLabelText("Vorname");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    type("Bamberg");
    expect(snap()).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(DEVICE_COPY_MS); });
    expect(snap()).toMatchObject({ revision: 2, payload: { Kundendaten: { city: "Bamberg" } } });
    expect(s.count(PUT)).toBe(0); // the device first, the server after the autosave delay
    await act(async () => { await vi.advanceTimersByTimeAsync(AUTOSAVE_MS); });
    vi.useRealTimers();
    await waitFor(() => expect(s.count(PUT)).toBe(1));
    await waitFor(() => expect(snap()).toBeNull());
  });

  it("typing without a pause is on the device after at most a second", async () => {
    fakeServer({ ...BASE, "GET /api/deals/4711/draft": draft(2), [PUT]: ok(3) });
    renderApp(PATH);
    await screen.findByLabelText("Vorname");
    vi.useFakeTimers({ shouldAdvanceTime: true });
    for (let i = 0; i < 8; i++) { type(`Ort ${i}`); await act(async () => { await vi.advanceTimersByTimeAsync(DEVICE_COPY_MS / 2); }); } // a change every 150 ms
    expect(snap()?.payload.Kundendaten.city).toMatch(/^Ort [4-7]$/); // written although the debounce never ran out
    expect(DEVICE_COPY_MAX_MS).toBeLessThanOrEqual(1000);
  });
});

describe("sent again until the server has it", () => {
  it("server error → calm „Nicht gesendet“, kept on the device → back online → saved, device copy dropped", async () => {
    let down = true;
    const s = fakeServer({ ...BASE, "GET /api/deals/4711/draft": draft(2), [PUT]: () => (down ? err(503) : ok(3)) });
    renderApp(PATH);
    await screen.findByLabelText("Vorname");
    type("Bamberg");
    await act(async () => { await flushDraft(); });
    expect(await screen.findByTitle(UNSENT_AUTO)).toHaveAttribute("data-save", "unsent");
    expect(snap()?.payload.Kundendaten.city).toBe("Bamberg");
    expect(retryPending()).toBe(true);
    down = false;
    act(() => { window.dispatchEvent(new Event("online")); });
    await screen.findByTitle(/^Automatisch gespeichert · /);
    expect(s.count(PUT)).toBe(2);
    expect(s.calls.filter((c) => c.key === PUT).map((c) => (c.body as { baseRevision: number }).baseRevision)).toEqual([2, 2]);
    expect(snap()).toBeNull();
    expect(S().revision).toBe(3);
    expect(retryPending()).toBe(false);
  });

  it("no connection → sent again by the timer (5 s), and on return to the page", async () => {
    let down = true;
    const s = fakeServer({ ...BASE, "GET /api/deals/4711/draft": draft(2), [PUT]: ok(3) });
    noConnectionWhile(() => down);
    renderApp(PATH);
    await screen.findByLabelText("Vorname");
    type("Bamberg");
    await act(async () => { await flushDraft(); });
    await screen.findByTitle(UNSENT_AUTO);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await act(async () => { await vi.advanceTimersByTimeAsync(5_000); }); // retry 1, still down
    await screen.findByTitle(UNSENT_AUTO);
    act(() => { document.dispatchEvent(new Event("visibilitychange")); }); // jsdom: "visible" → back in the app
    await screen.findByTitle(UNSENT_AUTO);
    down = false;
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); }); // retry 3 after the longer delay
    vi.useRealTimers();
    await screen.findByTitle(/^Automatisch gespeichert · /);
    expect(s.count(PUT)).toBe(1); // only the successful one reached the (fake) server
    expect(snap()).toBeNull();
  });

  it("a 409 (changed elsewhere) is never sent again by itself", async () => {
    const s = fakeServer({ ...BASE, "GET /api/deals/4711/draft": draft(2), [PUT]: err(409, "Der Entwurf wurde inzwischen geändert.") });
    renderApp(PATH);
    await screen.findByLabelText("Vorname");
    type("Bamberg");
    await act(async () => { await flushDraft(); });
    await screen.findByTitle("Nicht gespeichert – an anderer Stelle geändert");
    expect(retryPending()).toBe(false);
    act(() => { window.dispatchEvent(new Event("online")); document.dispatchEvent(new Event("visibilitychange")); });
    await new Promise((r) => setTimeout(r, 50));
    expect(s.count(PUT)).toBe(1);
    await waitFor(() => expect(snap()?.payload.Kundendaten.city).toBe("Bamberg")); // the input stays on the device (the user decides under „Versionen“)
  });

  it("another 4xx shows its message and is not sent again blindly", async () => {
    const s = fakeServer({ ...BASE, "GET /api/deals/4711/draft": draft(2), [PUT]: err(422, "Ungültige Angaben.") });
    renderApp(PATH);
    await screen.findByLabelText("Vorname");
    type("Bamberg");
    let r: unknown;
    await act(async () => { r = await flushDraft(); });
    expect(r).toEqual({ state: "failed", message: "Ungültige Angaben." });
    expect(screen.getByTitle("Nicht gespeichert")).toHaveAttribute("data-save", "bad");
    act(() => { window.dispatchEvent(new Event("online")); });
    await new Promise((r) => setTimeout(r, 50));
    expect(s.count(PUT)).toBe(1);
    expect(retryPending()).toBe(false);
  });

  it("autosave off: nothing is sent by itself, but the input is on the device", async () => {
    usePrefs.getState().setAutosave(false);
    let down = true;
    const s = fakeServer({ ...BASE, "GET /api/deals/4711/draft": draft(2), [PUT]: () => (down ? err(503) : ok(3)) });
    renderApp(PATH);
    await userEvent.type(await screen.findByLabelText("Vorname"), "Erika");
    await waitFor(() => expect(snap()?.payload.Kundendaten.firstName).toBe("Erika")); // no page hide
    await userEvent.click(screen.getByRole("button", { name: "Speichern" }));
    await screen.findByTitle(UNSENT_MANUAL);
    expect(retryPending()).toBe(false);
    down = false;
    act(() => { window.dispatchEvent(new Event("online")); document.dispatchEvent(new Event("visibilitychange")); });
    await new Promise((r) => setTimeout(r, 50));
    expect(s.count(PUT)).toBe(1);
    expect(snap()?.payload.Kundendaten.firstName).toBe("Erika");
    await userEvent.click(screen.getByRole("button", { name: "Speichern" })); // the user sends it
    await screen.findByTitle(/^Gespeichert · /);
    expect(snap()).toBeNull();
  });

  it("an answer lost after the server stored it: the 409 of the next try is recognised as this device's own save", async () => {
    let stored: unknown = null, served = draft(2);
    const s = fakeServer({ ...BASE, "GET /api/deals/4711/draft": () => served, [PUT]: ok(9) });
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
      if (init.method !== "PUT") return inner(url, init);
      const body = JSON.parse(String(init.body)) as { payload: Record<string, unknown>; baseRevision: number };
      if (!stored) { stored = body.payload; served = draft(3, body.payload); return Promise.reject(new TypeError("Failed to fetch")); } // landed, answer lost
      if (body.baseRevision !== 3) return Promise.resolve(new Response(JSON.stringify(err(409).body), { status: 409 }));
      return inner(url, init);
    });
    renderApp(PATH);
    await screen.findByLabelText("Vorname");
    type("Bamberg");
    await act(async () => { await flushDraft(); });
    await screen.findByTitle(UNSENT_AUTO);
    act(() => { window.dispatchEvent(new Event("online")); });
    await screen.findByTitle(/^Automatisch gespeichert · /);
    expect(S().revision).toBe(3);
    expect(S().version).toBe(S().savedVersion);
    expect(snap()).toBeNull();
    type("Coburg"); // goes on from the adopted revision
    await act(async () => { await flushDraft(); });
    expect(S().revision).toBe(9);
    expect(s.calls.filter((c) => c.key === "GET /api/deals/4711/draft").length).toBe(2); // open + the one check
  });
});

describe("leaving with unsent input", () => {
  it("a save that lands after the offer was left re-bases newer device input on the new revision", () => {
    const put = (revision: number, version: number, opening = 5) => localStorage.setItem(SNAP, JSON.stringify({ at: 1, revision, offerType: "bu", payload: { activeOffer: "bu", Kundendaten: { city: "Coburg" } }, opening, version }));
    put(2, 4);
    settleSnapshot(SNAP, 5, 3, 2, 3); // version 3 landed as revision 3; the copy holds version 4
    expect(snap()?.revision).toBe(3);
    put(2, 3);
    settleSnapshot(SNAP, 5, 3, 2, 3); // the copy holds nothing newer: left for the next opening to drop
    expect(snap()?.revision).toBe(2);
    put(2, 9, 4);
    settleSnapshot(SNAP, 5, 3, 2, 3); // another opening's copy: unchanged
    expect(snap()?.revision).toBe(2);
  });

  async function leaveUnsent(getDraft: () => Reply, put: () => Reply) {
    const s = fakeServer({ ...BASE, "GET /api/deals/4711/draft": () => getDraft(), [PUT]: () => put() });
    const router = renderApp(PATH);
    await userEvent.type(await screen.findByLabelText("Vorname"), "Erika");
    await userEvent.click(screen.getAllByRole("button", { name: "Zum Hauptmenü" })[0]!);
    await screen.findByRole("heading", { name: "Hauptmenü" });
    return { s, router };
  }

  it("Hauptmenü while the server is down: kept on the device, sent when the offer is opened again", async () => {
    let down = true;
    const { s, router } = await leaveUnsent(() => draft(2), () => (down ? err(503) : ok(3)));
    expect(snap()).toMatchObject({ revision: 2, payload: { Kundendaten: { firstName: "Erika" } } });
    expect(screen.getByTitle("Nicht gesendet – auf diesem Gerät gesichert. Wird gesendet, sobald Sie das Angebot wieder öffnen.")).toBeInTheDocument();
    down = false;
    await act(async () => { await router.navigate(PATH); });
    expect(await screen.findByLabelText("Vorname")).toHaveValue("Erika");
    await waitFor(() => expect(s.count(PUT)).toBeGreaterThanOrEqual(2), { timeout: AUTOSAVE_MS + 2000 });
    await waitFor(() => expect(snap()).toBeNull());
    expect(S().revision).toBe(3);
  });

  it("…but if the draft was saved elsewhere meanwhile (newer revision), the device input is dropped (today's rule)", async () => {
    let rev = 2;
    const { router } = await leaveUnsent(() => draft(rev), () => err(503));
    expect(snap()?.payload.Kundendaten.firstName).toBe("Erika");
    rev = 3; // another device saved
    await act(async () => { await router.navigate(PATH); });
    await waitFor(() => expect(S().revision).toBe(3));
    expect(screen.getByLabelText("Vorname")).toHaveValue("");
    expect(snap()).toBeNull(); // lost: see the report (remedy proposed, not built)
  });
});
