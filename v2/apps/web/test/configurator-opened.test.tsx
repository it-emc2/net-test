// „Konfigurator geöffnet“ in the activity log: today's UI writes it when a NEW offer starts
// (script.js startOfferFlow → POST /api/bitrix/log-action), once; opening a saved draft writes nothing.
import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { openedEvent } from "../src/features/offer/model/opened-rules.js";
import { BASE, fakeServer, renderApp } from "./helpers.js";

const LOG = "POST /api/bitrix/log-action";
const ANSWER = { body: { ok: true } };
const ROUTE = { "POST /api/routing/suggest-distance": { body: { ok: false } } };

describe("configurator_opened — rules", () => {
  it("the deal number goes along; an offer without one sends an empty deal", () => {
    expect(openedEvent("4711", "bu")).toEqual({ event: "configurator_opened", dealId: "4711", offerType: "bu" });
    expect(openedEvent("t-0123456789abcdef01234567", "ah")).toEqual({ event: "configurator_opened", dealId: "", offerType: "ah" });
  });
});

describe("configurator_opened — when an offer opens", () => {
  it("a new offer of a deal: one entry with the deal and the type", async () => {
    const srv = fakeServer({ ...BASE, [LOG]: ANSWER, ...ROUTE });
    renderApp("/deal/4711/bwt/Arbeitszeit");
    await screen.findByRole("heading", { name: "Anfahrt" });
    await waitFor(() => expect(srv.count(LOG)).toBe(1));
    expect(srv.calls.find((c) => c.key === LOG)!.body).toEqual({ event: "configurator_opened", dealId: "4711", offerType: "bwt" });
  });

  it("a new offer without a deal number: the deal is empty", async () => {
    const srv = fakeServer({ ...BASE, [LOG]: ANSWER, ...ROUTE });
    renderApp("/deal/t-0123456789abcdef0123abcd/bu/Arbeitszeit");
    await screen.findByRole("heading", { name: "Anfahrt" });
    await waitFor(() => expect(srv.count(LOG)).toBe(1));
    expect(srv.calls.find((c) => c.key === LOG)!.body).toMatchObject({ dealId: "", offerType: "bu" });
  });

  it("a saved draft opens without an entry", async () => {
    const payload = { activeOffer: "bu", date: "2026-11-18", Kundendaten: { firstName: "A" } };
    const srv = fakeServer({ ...BASE, [LOG]: ANSWER, ...ROUTE, "GET /api/deals/*/draft": { body: { dealId: "4712", revision: 3, offerType: "bu", payload, updatedAt: "2026-11-18T10:00:00.000Z", updatedBy: "ap@example.test" } } });
    renderApp("/deal/4712/bu/Arbeitszeit");
    await screen.findByRole("heading", { name: "Anfahrt" });
    await new Promise((r) => setTimeout(r, 50));
    expect(srv.count(LOG)).toBe(0);
  });
});
