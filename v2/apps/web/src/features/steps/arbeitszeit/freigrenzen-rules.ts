// Arbeitszeit · Badewannentür — „Aktuelle Freigrenzen übernehmen“ for old offers, as today's page
// (src/public/index.html #bwtFreigrenzenRow, script.js syncBwtFreigrenzenToggle and the restore path).
//
//  - The free limits of a Badewannentür offer (km and travel time that are not billed) are a
//    snapshot in `pricingRules.bwtKmFreeThreshold` / `bwtTravelTimeFreeHours`. An offer saved before
//    that snapshot existed has neither: it keeps the historical 200 km / 2 h, whatever the admin
//    panel says now (pricing core and cost-rules read it the same way).
//  - Only such an OPENED old offer shows the tick box (a new offer always carries the snapshot).
//    It stays visible while the offer is open, also after it was ticked.
//  - Ticked = the offer's limits equal the current admin settings (BWT_KM_FREE_THRESHOLD,
//    BWT_TRAVEL_TIME_FREE_HOURS; missing → 200 / 2).
//  - Tick: both current values go into the snapshot. Untick: back to the historical 200 km / 2 h —
//    today writes 200 / 2, here the snapshot is removed again, which prices exactly the same.
//  - Nothing is saved by itself; the next save of the offer carries it, as today.

type Fields = Record<string, unknown>;
export interface FreeLimits { km: number; hours: number }
export const HISTORIC_LIMITS: FreeLimits = { km: 200, hours: 2 };

const has = (v: unknown) => v !== undefined && v !== null;

/** the current admin settings (GET /admin/api/config/public); missing → 200 km / 2 h */
export function liveLimits(config: unknown): FreeLimits {
  const c = (config && typeof config === "object" ? config : {}) as Fields;
  const pick = (key: string, fallback: number) => (typeof c[key] === "number" ? (c[key] as number) : fallback);
  return { km: pick("BWT_KM_FREE_THRESHOLD", HISTORIC_LIMITS.km), hours: pick("BWT_TRAVEL_TIME_FREE_HOURS", HISTORIC_LIMITS.hours) };
}

/** the offer predates the snapshot: neither limit is stored */
export function isLegacyLimits(pricingRules: Fields | null | undefined): boolean {
  return !has(pricingRules?.bwtKmFreeThreshold) && !has(pricingRules?.bwtTravelTimeFreeHours);
}

/** the limits the offer is priced with */
export function offerLimits(pricingRules: Fields | null | undefined): FreeLimits {
  const km = pricingRules?.bwtKmFreeThreshold, hours = pricingRules?.bwtTravelTimeFreeHours;
  return { km: has(km) ? Number(km) : HISTORIC_LIMITS.km, hours: has(hours) ? Number(hours) : HISTORIC_LIMITS.hours };
}

/** the tick box is ticked when the offer already uses the current settings */
export function limitsTaken(pricingRules: Fields | null | undefined, live: FreeLimits): boolean {
  const own = offerLimits(pricingRules);
  return own.km === live.km && own.hours === live.hours;
}

/** the `pricingRules` fields to patch for a tick (current values) or an untick (snapshot removed) */
export function limitsPatch(on: boolean, live: FreeLimits): Fields {
  return on
    ? { bwtKmFreeThreshold: live.km, bwtTravelTimeFreeHours: live.hours }
    : { bwtKmFreeThreshold: undefined, bwtTravelTimeFreeHours: undefined };
}
