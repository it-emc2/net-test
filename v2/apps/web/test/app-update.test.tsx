// The check for a new version in the app shell (app/UpdateCheck.tsx): the first answer is this
// page's version; when the page comes back into view with a new one, an untouched page reloads,
// an offer with unsaved changes gets the notice — and „Jetzt aktualisieren“ never reloads while
// the offer could not be saved.
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { BASE, fakeServer, renderApp } from "./helpers.js";

const reload = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("../src/shared/lib/reload.js", () => ({ reloadApp: reload }));
afterEach(() => { vi.unstubAllGlobals(); reload.mockClear(); });

function server() {
  const v = { buildId: "b1" };
  const srv = fakeServer({ ...BASE, "GET /api/version": () => ({ body: { buildId: v.buildId } }) });
  return { srv, v };
}
const backInView = () => act(() => { document.dispatchEvent(new Event("visibilitychange")); });

describe("update check", () => {
  it("same version: nothing; a new one on an untouched page: reload by itself", async () => {
    const { srv, v } = server();
    renderApp("/");
    await waitFor(() => expect(srv.count("GET /api/version")).toBe(1)); // shared with the user menu
    backInView();
    await waitFor(() => expect(srv.count("GET /api/version")).toBe(2));
    expect(reload).not.toHaveBeenCalled();
    v.buildId = "b2";
    backInView();
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Neue Version verfügbar")).toBeNull();
  });

  it("unsaved changes in the open offer: the notice; „Jetzt aktualisieren“ does not reload while saving fails", async () => {
    const { srv, v } = server();
    renderApp("/deal/65462/bu/Kundendaten");
    const first = await screen.findByLabelText("Vorname");
    await waitFor(() => expect(srv.count("GET /api/version")).toBe(1));
    await userEvent.type(first, "Erika");
    expect(useOfferStore.getState().version).not.toBe(useOfferStore.getState().savedVersion);
    v.buildId = "b2";
    backInView();
    expect(await screen.findByText("Neue Version verfügbar")).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Jetzt aktualisieren" })); // a click only: the toast reacts to pointerdown with pointer capture (not in jsdom)
    expect(await screen.findByText(/Ihre Änderungen sind noch nicht gespeichert/)).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });
});
