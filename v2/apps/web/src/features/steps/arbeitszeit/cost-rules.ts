// Arbeitszeit — „Kostenübersicht“ (card „Reisezeit Kosten“) as today's page shows it
// (src/public/index.html #travelCostDebugCard, script.js renderTravelCostDebug). It only shows;
// nothing is stored.
//
// Hours (all from `Arbeitszeit`): work = ArbeitHoursNumeric, travel = ReiseHoursNumeric (there and
// back on every work day), work days = workDays.
//  - nothing yet (work, travel and total all 0) → „Noch keine Arbeitszeitdaten vorhanden.“
//  - full rate 69,50 €/h for Kassenkunde and Selbstzahler; no payer → a request to choose one
//    (not for Badewannentür)
//  - Badewannentür: 1 worker at 79,50 €/h for work and travel; the first free hours of travel
//    (offer's snapshot `pricingRules.bwtTravelTimeFreeHours`, none → 2 h) are not billed; plus
//    vehicle, tools and clearing per work day (business settings, defaults 80 / 7,50 / 4,50 €)
//  - Handläufe: 1 worker, full rate for work and travel
//  - all others: driver (full rate for work and travel) + 2nd worker (full rate for work, 25 or
//    35 €/h for travel — an offer without the value: 25 €/h)
// Numbers as today: two decimals with a comma, no thousands separator ("1234,50 €", "2,50 h").

type Fields = Record<string, unknown>;
export interface CostSection { title: string; rows: [string, string][]; subtotal?: string }
export type CostOverview =
  | { kind: "empty" }
  | { kind: "noPayer" }
  | { kind: "costs"; sections: CostSection[]; total: string; note: string };
/** business settings for Badewannentür (GET /admin/api/config/public) */
export interface BwtRates { fahrzeug: number; werkzeug: number; beraeumung: number }
export const BWT_RATES_DEFAULT: BwtRates = { fahrzeug: 80, werkzeug: 7.5, beraeumung: 4.5 };
export const NO_DATA = "Noch keine Arbeitszeitdaten vorhanden.";

const num = (v: unknown) => Number(v ?? 0) || 0;
export const euro = (n: number): string => `${num(n).toFixed(2).replace(".", ",")} €`;
export const hours = (n: number): string => num(n).toFixed(2).replace(".", ",");
const BWT_RATE = 79.5;

/** the business settings out of the public config (missing or not a number → today's default) */
export function bwtRatesOf(config: unknown): BwtRates {
  const c = (config && typeof config === "object" ? config : {}) as Fields;
  const pick = (key: string, fallback: number) => (typeof c[key] === "number" ? (c[key] as number) : fallback);
  return { fahrzeug: pick("FAHRZEUGBEREITSTELLUNG", 80), werkzeug: pick("WERKZEUG", 7.5), beraeumung: pick("BERAEUMUNG", 4.5) };
}

export function costOverview(type: string | null, az: Fields, payer: unknown, pricingRules: Fields | null | undefined, rates: BwtRates = BWT_RATES_DEFAULT): CostOverview {
  const offer = type || "bu";
  const isBwt = offer === "bwt";
  const labor = num(az.ArbeitHoursNumeric), travel = num(az.ReiseHoursNumeric), total = num(az.totalHoursNumeric);
  const rate = isBwt ? BWT_RATE : payer === "Kassenkunde" || payer === "Selbstzahler" ? 69.5 : 0;
  if (!labor && !travel && !total) return { kind: "empty" };
  if (!rate && !isBwt) return { kind: "noPayer" };
  const times: CostSection = { title: "Zeiten", rows: [["Arbeitszeit", `${hours(labor)} h`], ["Reisezeit gesamt", `${hours(travel)} h`]] };

  if (isBwt) {
    const snap = pricingRules?.bwtTravelTimeFreeHours;
    const free = snap != null ? num(snap) : 2;
    const billed = Math.max(0, travel - free);
    const days = num(az.workDays);
    const work = labor * BWT_RATE, drive = billed * BWT_RATE;
    const fahrzeug = days * rates.fahrzeug, werkzeug = days * rates.werkzeug, beraeumung = days * rates.beraeumung;
    return {
      kind: "costs",
      sections: [
        { title: "Zeiten", rows: [...times.rows, [`davon abrechenbar (abzgl. ${hours(free)} h frei)`, `${hours(billed)} h`]] },
        { title: "Stundensatz", rows: [["1 Facharbeiter", `${euro(BWT_RATE)}/h`]] },
        { title: "Kosten", rows: [
          ["Arbeitskosten", euro(work)], ["Reisezeit Fahrer (abrechenbar)", euro(drive)],
          [`Fahrzeugbereitstellung (${hours(days)} Stk)`, euro(fahrzeug)], [`Werkzeug (${hours(days)} Stk)`, euro(werkzeug)],
          [`Beräumung der Baustelle (${hours(days)} Stk)`, euro(beraeumung)],
        ] },
      ],
      total: euro(work + drive + fahrzeug + werkzeug + beraeumung),
      note: `BWT aktiv: 1 Facharbeiter, 79,50 €/h für Arbeitszeit und Reisezeit. Die ersten ${hours(free)} h Reisezeit sind frei.`,
    };
  }

  const driver: CostSection = { title: "Mitarbeiter 1 (Fahrer)", rows: [["Arbeitszeit", euro(labor * rate)], ["Reisezeit", euro(travel * rate)]], subtotal: euro(labor * rate + travel * rate) };
  if (offer === "hl") {
    return {
      kind: "costs",
      sections: [times, { title: "Stundensatz", rows: [["1 Facharbeiter", `${euro(rate)}/h`]] }, driver],
      total: euro(labor * rate + travel * rate),
      note: `HL aktiv: 1 Facharbeiter, ${euro(rate)}/h für Arbeitszeit und Reisezeit.`,
    };
  }
  const second = Number(az.travelSecondWorkerRate ?? 25) === 35 ? 35 : 25;
  const worker2: CostSection = { title: "Mitarbeiter 2", rows: [["Arbeitszeit", euro(labor * rate)], ["Reisezeit", euro(travel * second)]], subtotal: euro(labor * rate + travel * second) };
  return {
    kind: "costs",
    sections: [times, { title: "Stundensätze", rows: [["Voller Satz / Fahrer", `${euro(rate)}/h`], ["2. Mitarbeiter Reisezeit", `${euro(second)}/h`]] }, driver, worker2],
    total: euro((labor * rate + travel * rate) + (labor * rate + travel * second)), // today's order of the sums
    note: offer === "bu"
      ? "BU aktiv: Reisezeit wird hier separat mit Fahrer + 2. Mitarbeiter visualisiert."
      : `Aktives Angebot: ${offer.toUpperCase()}. Standard für Alt-Angebote ohne gespeicherten Wert bleibt 25 €/h.`,
  };
}
