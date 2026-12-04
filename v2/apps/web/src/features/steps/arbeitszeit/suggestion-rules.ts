// Arbeitszeit — the automatic work-time suggestion as today's page shows it
// (src/public/index.html „Automatischer Vorschlag“, script.js computeArbeitszeitSuggestion /
// renderArbeitszeitSuggestion / applyArbeitszeitSuggestion).
//
//  - today the page works the suggestion out afresh whenever it is shown (also when an offer is
//    opened); here the same: the calculation of the Arbeiten step (`suggestion`) on the offer as it is
//  - one row per timed work item: Arbeit, Menge, Dauer (minutes × quantity, "HH:MM");
//    a row whose task has no time says „Zeit fehlt“ and counts 0
//  - Menge: a whole number as it is, a fraction with one decimal in German ("12,5")
//  - Summe: all rows together, "HH:MM"; no rows → „Noch kein Vorschlag verfügbar.“
//  - „Vorschlag übernehmen“ puts the sum into „Dauer vor Ort“ (as the ±-buttons write a time:
//    "02:30" becomes "2:30") and marks it as automatic. It overwrites what is there without
//    asking, as today. With no rows it does nothing.
import { suggestion } from "../arbeiten/rules.js";
import { typeDuration } from "./rules.js";

type Fields = Record<string, unknown>;
interface StoredRow { key?: unknown; label?: unknown; minutes?: unknown; qty?: unknown; missing?: unknown }

export interface SuggestionRow { key: string; label: string; qty: string; duration: string; missing: boolean }
export interface SuggestionTable { rows: SuggestionRow[]; total: string }
export const NO_SUGGESTION = "Noch kein Vorschlag verfügbar.";
export const TIME_MISSING = "Zeit fehlt";

const hhmm = (minutes: number) => { const s = Math.round(Math.max(0, Number(minutes) || 0)); return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };
const qtyText = (qty: number) => (Number.isInteger(qty) ? String(qty) : qty.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));

/** the suggestion fields of `Arbeitszeit` for the offer as it is now (the Arbeiten step's calculation) */
export function liveSuggestion(offer: Record<string, any> | null | undefined): Fields {
  const o = offer ?? {};
  return suggestion(o.duschwanne ?? {}, o.pricingRules?.azMinutes, o.Arbeitszeit?.autoSuggestedTasks, o.wandverkleidung ?? {}, o.optional);
}

/** the table: rows and the sum, both from the rows the suggestion holds */
export function suggestionTable(fields: Fields): SuggestionTable {
  const stored = Array.isArray(fields.autoSuggestedTasks) ? (fields.autoSuggestedTasks as StoredRow[]) : [];
  let totalMinutes = 0;
  const rows = stored.map((r) => {
    const minutes = Number(r.minutes) || 0, qty = Number(r.qty) || 0;
    const missing = r.missing === true || minutes <= 0;
    if (!missing) totalMinutes += minutes * qty;
    return { key: String(r.key ?? ""), label: String(r.label ?? r.key ?? ""), qty: qtyText(qty), duration: missing ? TIME_MISSING : hhmm(minutes * qty), missing };
  });
  return { rows, total: hhmm(totalMinutes) };
}

/** what „Vorschlag übernehmen“ writes into `Arbeitszeit` (null: no rows, nothing happens). The
 *  suggestion itself is written along, as today's page stores it with the offer. */
export function applySuggestion(fields: Fields): Fields | null {
  const table = suggestionTable(fields);
  if (!table.rows.length) return null;
  return { ...fields, laborHoursHHMM: typeDuration(table.total), laborHoursSource: "auto" };
}
