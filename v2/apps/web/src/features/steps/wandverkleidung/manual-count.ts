// Wandverkleidung, line Badolux (Keramico): „Anzahl Paneele manuell“ — the rules of today's UI
// (src/public/index.html `.kc-manual`, src/public/script.js initKeramicoCalc, owner 2026-12-09: keep it):
//  - shown on the line Standard only (`data-only="standard"`: hidden on VIGOUR and winwall)
//  - the field stores `wvKQty` as typed: whole panels 0–200, empty = no manual count
//  - empty or 0 = the calculated count is used; above 0 it replaces the calculated count in the
//    price (pricing core: `manualQty > 0 ? manualQty : plan.gesamt`), but only while the offer has
//    no Dekor rows with panels (`wvKRows`) — rows carry their own quantities and win
//  - with a manual count: the button „Berechnete Menge verwenden“ (clears the field) and the note
//    „Manuell festgelegt — berechnet wären N.“, „ (weniger als berechnet!)“ when lower
//  - placeholder „berechnet: N“ while the walls give panels, else „berechnet“
type Fields = Record<string, unknown>;

export const LABEL = "Anzahl Paneele manuell";
export const RESET = "Berechnete Menge verwenden";
export const MAX = 200;

/** the manual count as the price reads it: rounded, 0 = none */
export const manualOf = (wv: Fields): number => Math.max(0, Math.round(Number(String(wv.wvKQty ?? "").replace(",", ".")) || 0));

/** what is typed → the stored text: digits only, at most 200, empty stays empty */
export function cleanInput(text: string): string {
  const digits = text.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  return digits === "" ? "" : String(Math.min(MAX, Number(digits)));
}

/** whether Dekor rows with panels are stored — then the price takes the rows, not the manual count */
export function rowsCarryPanels(wv: Fields): boolean {
  const raw = String(wv.wvKRows ?? "").trim();
  if (!raw.startsWith("[")) return false;
  try {
    const arr: unknown = JSON.parse(raw);
    return Array.isArray(arr) && arr.some((r) => /^WP/i.test(String(r?.pid ?? "").trim()) && Math.round(Number(r?.qty) || 0) > 0);
  } catch { return false; }
}

export interface ManualView {
  value: string; placeholder: string; manual: number;
  /** the manual count is what the price takes */
  applies: boolean;
  /** the button „Berechnete Menge verwenden“ */
  reset: boolean;
  note: string;
  /** lower than calculated (today's `is-low`) */
  low: boolean;
}

export function manualView(wv: Fields, calculated: number): ManualView {
  const manual = manualOf(wv);
  const applies = manual > 0 && !rowsCarryPanels(wv);
  const low = applies && manual < calculated;
  const note = manual <= 0 ? ""
    : applies ? `Manuell festgelegt — berechnet wären ${calculated}${low ? " (weniger als berechnet!)" : ""}.`
    : "Wird nicht verwendet: Die Menge kommt aus den Dekor-Zeilen unten.";
  return { value: String(wv.wvKQty ?? ""), placeholder: calculated > 0 ? `berechnet: ${calculated}` : "berechnet", manual, applies, reset: manual > 0, note, low };
}
