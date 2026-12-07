// „Payload kopieren“ (admins only, header user menu in an open offer): the offer as pretty JSON on the clipboard.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { copyPayload } from "../src/features/offer/model/copy-payload.js";
import { useOfferStore } from "../src/features/offer/index.js";
import { BASE, USER, fakeServer, renderApp } from "./helpers.js";

afterEach(() => vi.unstubAllGlobals());
const ADMIN = { ...USER, role: "admin" };

describe("copyPayload", () => {
  it("writes 2-space JSON and says ok", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    expect(await copyPayload({ a: 1, b: { c: "x" } }, { writeText })).toEqual({ ok: true });
    expect(writeText).toHaveBeenCalledWith('{\n  "a": 1,\n  "b": {\n    "c": "x"\n  }\n}');
  });
  it("no offer, no clipboard, or refused: the reason, never a throw", async () => {
    expect(await copyPayload(null, { writeText: vi.fn() })).toEqual({ ok: false, reason: "Es ist kein Angebot geöffnet." });
    expect(await copyPayload({}, undefined)).toEqual({ ok: false, reason: "Die Zwischenablage ist in diesem Browser nicht verfügbar." });
    expect(await copyPayload({}, { writeText: vi.fn().mockRejectedValue(new Error("Document is not focused.")) })).toEqual({ ok: false, reason: "Document is not focused." });
  });
});

describe("user menu entry", () => {
  it("an admin in an open offer: copies the payload and confirms", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    fakeServer({ ...BASE, "GET /api/auth/me": { body: { user: ADMIN } } });
    renderApp("/deal/4711/bu/Kundendaten");
    fireEvent.click(await screen.findByTestId("menu-copy-payload"));
    expect(await screen.findByText("Payload kopiert")).toBeInTheDocument();
    await waitFor(() => expect(JSON.parse(writeText.mock.calls[0]![0] as string)).toEqual(JSON.parse(JSON.stringify(useOfferStore.getState().offer))));
  });
  it("a refused clipboard: an error toast with the reason", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn().mockRejectedValue(new Error("Zugriff verweigert")) }, configurable: true });
    fakeServer({ ...BASE, "GET /api/auth/me": { body: { user: ADMIN } } });
    renderApp("/deal/4711/bu/Kundendaten");
    fireEvent.click(await screen.findByTestId("menu-copy-payload"));
    expect(await screen.findByText("Payload nicht kopiert")).toBeInTheDocument();
    expect(screen.getByText("Zugriff verweigert")).toBeInTheDocument();
  });
  it("not for other users, and not on the Hauptmenü", async () => {
    fakeServer(BASE);
    renderApp("/deal/4711/bu/Kundendaten");
    await screen.findByRole("navigation", { name: "Schritte" });
    expect(screen.queryByTestId("menu-copy-payload")).toBeNull();
  });
  it("an admin on the Hauptmenü: no entry", async () => {
    fakeServer({ ...BASE, "GET /api/auth/me": { body: { user: ADMIN } } });
    renderApp("/");
    await screen.findByRole("heading", { name: "Hauptmenü" });
    await screen.findByTestId("menu-admin");
    expect(screen.queryByTestId("menu-copy-payload")).toBeNull();
  });
});
