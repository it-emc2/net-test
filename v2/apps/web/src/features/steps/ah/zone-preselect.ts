// Alltagshilfe started from an appointment: the planner's Reisezone is chosen as if its zone button
// on Arbeitszeit had been tapped (today: script.js applyPlanningAppointmentToForm clicks
// `.az-zone-btn[data-zone-min]`). Only for the NEW offer the Hauptmenü just started — an existing
// draft never gets here (offer/model/draft.ts prefillNextOffer). As today, the route suggestion
// fills the travel time again once it has the address (the zone is the fallback when it has none).
import { useOfferStore } from "../../offer/index.js";
import { writeArbeitszeit } from "../arbeitszeit/auto-route.js";
import { fromSeconds } from "../arbeitszeit/rules.js";

/** `minutes`: the zone button's one-way travel time (10 … 50). Nothing happens when the offer was left meanwhile. */
export function preselectAhZone(dealId: string, minutes: number): void {
  const s = useOfferStore.getState();
  if (s.dealId !== dealId || (s.offer as Record<string, unknown> | null)?.activeOffer !== "ah") return;
  s.remember("zonePressed", minutes); // the button shows as chosen, as after a tap
  writeArbeitszeit({ travelTimeHHMM: fromSeconds(minutes * 60) });
}
