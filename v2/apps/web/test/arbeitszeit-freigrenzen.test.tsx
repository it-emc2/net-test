// Arbeitszeit · Badewannentür: „Aktuelle Freigrenzen übernehmen“ for offers saved before the free
// limits were stored (src/public/script.js syncBwtFreigrenzenToggle, restore path).
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { HISTORIC_LIMITS, isLegacyLimits, limitsPatch, limitsTaken, liveLimits, offerLimits } from "../src/features/steps/arbeitszeit/freigrenzen-rules.js";
import { BASE, fakeServer, renderApp } from "./helpers.js";

const LIVE = { km: 100, hours: 1 };

describe("free limits — rules", () => {
  it("an offer without either snapshot is an old one and keeps 200 km / 2 h", () => {
    expect(isLegacyLimits(undefined)).toBe(true);
    expect(isLegacyLimits({ kleinInAufschlag: true })).toBe(true);
    expect(isLegacyLimits({ bwtKmFreeThreshold: 0 })).toBe(false);
    expect(isLegacyLimits({ bwtTravelTimeFreeHours: 1 })).toBe(false);
    expect(offerLimits({})).toEqual(HISTORIC_LIMITS);
    expect(offerLimits({ bwtKmFreeThreshold: 50, bwtTravelTimeFreeHours: 0 })).toEqual({ km: 50, hours: 0 });
  });

  it("current settings from the public config; missing → 200 / 2", () => {
    expect(liveLimits({ BWT_KM_FREE_THRESHOLD: 100, BWT_TRAVEL_TIME_FREE_HOURS: 1 })).toEqual(LIVE);
    expect(liveLimits(undefined)).toEqual(HISTORIC_LIMITS);
    expect(liveLimits({ BWT_KM_FREE_THRESHOLD: "x" })).toEqual(HISTORIC_LIMITS);
  });

  it("ticked when the offer's limits equal the current ones; tick writes them, untick removes the snapshot", () => {
    expect(limitsTaken({}, LIVE)).toBe(false);
    expect(limitsTaken({}, HISTORIC_LIMITS)).toBe(true);
    expect(limitsTaken({ bwtKmFreeThreshold: 100, bwtTravelTimeFreeHours: 1 }, LIVE)).toBe(true);
    expect(limitsPatch(true, LIVE)).toEqual({ bwtKmFreeThreshold: 100, bwtTravelTimeFreeHours: 1 });
    expect(limitsPatch(false, LIVE)).toEqual({ bwtKmFreeThreshold: undefined, bwtTravelTimeFreeHours: undefined });
  });
});

const AZ = { laborHoursHHMM: "7:00", ArbeitHoursNumeric: 7, travelOneWayHHMM: "1:30", ReiseHoursNumeric: 3, totalHoursNumeric: 10, workDays: 1 };
const CONFIG = { BWT_KM_FREE_THRESHOLD: 100, BWT_TRAVEL_TIME_FREE_HOURS: 1 };
let n = 0;

function open(pricingRules: Record<string, unknown> | undefined) {
  const payload = { activeOffer: "bwt", date: "2026-01-10", Kundendaten: { firstName: "A" }, Arbeitszeit: AZ, ...(pricingRules ? { pricingRules } : {}) };
  fakeServer({
    ...BASE, "GET /admin/api/config/public": { body: CONFIG }, "POST /api/routing/suggest-distance": { body: { ok: false } },
    "GET /api/deals/*/draft": { body: { dealId: "4711", revision: 3, offerType: "bwt", payload, updatedAt: "2026-01-10T10:00:00.000Z", updatedBy: "ap@example.test" } },
  });
  renderApp(`/deal/t-0123456789abcdef0123456${n++}/bwt/Arbeitszeit`);
}
const rules = () => (useOfferStore.getState().offer as Record<string, any>).pricingRules;

describe("Arbeitszeit page: „Aktuelle Freigrenzen übernehmen“", () => {
  it("an old offer shows the box unticked; ticking takes the current limits, unticking goes back to 200 km / 2 h", async () => {
    open({ kleinInAufschlag: false });
    const row = await screen.findByTestId("az-bwt-limits");
    expect(row.textContent).toContain("Aktuelle Freigrenzen übernehmen. Dieses Angebot wurde vor der Freigrenzen-Speicherung erstellt");
    const box = within(row).getByRole("checkbox");
    expect(box).not.toBeChecked();
    expect(screen.getByTestId("az-costs").textContent).toContain("davon abrechenbar (abzgl. 2,00 h frei)");

    await userEvent.click(row);
    expect(rules()).toEqual({ kleinInAufschlag: false, bwtKmFreeThreshold: 100, bwtTravelTimeFreeHours: 1 });
    expect(within(screen.getByTestId("az-bwt-limits")).getByRole("checkbox")).toBeChecked();
    expect(screen.getByTestId("az-costs").textContent).toContain("davon abrechenbar (abzgl. 1,00 h frei)");

    await userEvent.click(screen.getByTestId("az-bwt-limits"));
    expect(rules()).toEqual({ kleinInAufschlag: false });
    expect(screen.getByTestId("az-costs").textContent).toContain("davon abrechenbar (abzgl. 2,00 h frei)");
  });

  it("an offer with the snapshot shows no box", async () => {
    open({ bwtKmFreeThreshold: 200, bwtTravelTimeFreeHours: 2 });
    await screen.findByTestId("az-costs-total");
    expect(screen.queryByTestId("az-bwt-limits")).toBeNull();
  });
});
