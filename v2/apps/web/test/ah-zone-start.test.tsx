// Alltagshilfe started from an appointment: the planner's Reisezone (1–5) is chosen as if its zone
// button had been tapped (today: script.js applyPlanningAppointmentToForm). Other offer types and
// an appointment without a usable zone leave Arbeitszeit alone.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { ahZoneMinutes, entryOf, type TodayPayload } from "../src/features/home/planning-rules.js";
import { BASE, fakeServer, renderApp } from "./helpers.js";
import lean from "./fixtures/home-planung-v2.json";

afterEach(() => vi.unstubAllGlobals());

/** today's plan with a zone on the appointment without a deal (b2) */
function today(zone: unknown): TodayPayload {
  const t = structuredClone(lean.today) as unknown as TodayPayload;
  t.plan!.termine.find((x) => x.id === "b2")!.zone = zone as never;
  return t;
}
async function start(zone: unknown, type: "Alltagshilfe" | "Badumbau") {
  const t = today(zone);
  fakeServer({ ...BASE, "GET /api/planning/v2/today": { body: t }, "GET /api/planning/v2/today?date=*": { body: t }, "GET /api/planning/v2/week?from=*": { body: lean.week }, "GET /api/offers/by-deal/*": { body: [] } });
  renderApp("/");
  await waitFor(() => expect(document.querySelector('[data-testid="appointment"][data-id="b2"]')).toBeTruthy());
  const card = document.querySelector('[data-testid="appointment"][data-id="b2"]') as HTMLElement;
  await userEvent.click(within(card).getByRole("button", { name: "In Konfigurator öffnen" }));
  await userEvent.click(await screen.findByRole("button", { name: type }));
  await waitFor(() => expect(useOfferStore.getState().offer?.Kundendaten).toMatchObject({ lastName: "Beispiel" }));
}
const az = () => (useOfferStore.getState().offer as Record<string, any>).Arbeitszeit ?? {};

describe("rule", () => {
  it("zone 1–5 → the zone button's minutes; anything else → nothing", () => {
    expect([1, 2, 3, 4, 5, "3"].map(ahZoneMinutes)).toEqual([10, 20, 30, 40, 50, 30]);
    for (const z of [0, 6, 2.5, -1, null, undefined, "", "x"]) expect(ahZoneMinutes(z)).toBeNull();
  });
  it("the planning entry carries the zone when the plan has one", () => {
    expect(entryOf({ id: "x", status: "planned", zone: 4 }, "", false).zone).toBe(4);
    expect("zone" in entryOf({ id: "x", status: "planned" }, "", false)).toBe(false);
  });
});

describe("offer from an appointment", () => {
  it("Alltagshilfe: zone 3 → travel time 0:30, Reisezone 3, the button shown as chosen", async () => {
    await start(3, "Alltagshilfe");
    await waitFor(() => expect(az()).toMatchObject({ travelTimeHHMM: "0:30", ahTravelZone: 3 }));
    expect(useOfferStore.getState().scratch.zonePressed).toBe(30);
  });
  it("Alltagshilfe without a usable zone: Arbeitszeit stays as it was", async () => {
    await start(7, "Alltagshilfe");
    await new Promise((r) => setTimeout(r, 50));
    expect(az().travelTimeHHMM ?? "").toBe("");
    expect(Number(az().ahTravelZone ?? 0)).toBe(0); // the empty offer's default
  });
  it("another offer type: the zone is not used", async () => {
    await start(3, "Badumbau");
    await new Promise((r) => setTimeout(r, 50));
    expect(az().travelTimeHHMM ?? "").toBe("");
  });
});
