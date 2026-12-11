// Birth date, Versichertennummer and „Pflegegrad seit“ typed in the app (owner 2026-12-03; the rules:
// @oc/domain insured-data — the same as on the signing form and in the documents).
//  - every field stays optional; a filled invalid one shows its German message under the field and
//    „Weiter“ does not go on (the mechanism of the surrounding fields: Kundendaten's step check names
//    the field and puts the focus on it; the step „Antrag Pflegekasse“ gets a check for exactly these
//    two fields — everything else on it stays voluntary and never blocks)
//  - the date fields are our own typed date / month fields (U-174, shared/ui DateField / MonthField;
//    stored `JJJJ-MM-TT` / `JJJJ-MM` as the browser's pickers did): only checked here (future, over
//    120 years, before 1995), never rewritten
//  - the Versichertennummer is a text field: a valid one is stored normalised when the field is left
//    (`a 123 456 789` → `A123456789`)
// Which fields are checked follows what the page shows: Kundendaten's insurance block and the second
// person only for a Kassenkunde (birth date and number of person 1 not for a Badumbau — there they are
// on the step „Antrag Pflegekasse“).
import { checkBirthDate, checkKvnr, checkPflegegradSeit, type Checked } from "@oc/domain";
import type { StepProblem } from "../../offer/index.js";

type Fields = Record<string, unknown>;
const KD = "Kundendaten";

export const INSURED_CHECKS: Record<string, (v: unknown) => Checked> = {
  kk_geburtsdatum: (v) => checkBirthDate(v), partnerGeburtsdatum: (v) => checkBirthDate(v),
  kk_versichertennr: checkKvnr, partnerKvnr: checkKvnr,
  kk_pflegegradSeit: (v) => checkPflegegradSeit(v), partnerPflegegradSeit: (v) => checkPflegegradSeit(v),
};
/** the text fields whose valid value is stored normalised when the field is left */
export const NORMALISED_ON_LEAVE = new Set(["kk_versichertennr", "partnerKvnr"]);

/** the German message of a filled invalid value, else null */
export const insuredError = (name: string, value: unknown): string | null => INSURED_CHECKS[name]?.(value).error ?? null;

/** the value to store when the field is left: the normalised one for a valid KVNR, else unchanged */
export function onLeave(name: string, value: string): string {
  if (!NORMALISED_ON_LEAVE.has(name)) return value;
  const c = INSURED_CHECKS[name]!(value);
  return c.error ? value : c.value;
}

const LABELS: Record<string, string> = {
  kk_geburtsdatum: "Geburtsdatum", kk_versichertennr: "Versicherungsnummer", kk_pflegegradSeit: "Pflegegrad seit",
  partnerGeburtsdatum: "Geburtsdatum Partner", partnerKvnr: "KVNR Partner", partnerPflegegradSeit: "Pflegegrad seit (Partner)",
};
const sel = (name: string) => `#${KD}-${name}`;

/** Kundendaten: the shown insured fields holding an invalid value — [label on the page, selector] in page order */
export function invalidInsuredFields(type: string | null, kd: Fields): [string, string][] {
  if (kd.payer !== "Kassenkunde") return [];
  const names = [
    ...(type !== "bu" ? ["kk_geburtsdatum", "kk_versichertennr"] : []), "kk_pflegegradSeit",
    ...(kd.twoPersons || kd.partnerFirstName !== undefined ? ["partnerGeburtsdatum", "partnerKvnr", "partnerPflegegradSeit"] : []),
  ];
  return names.filter((n) => insuredError(n, kd[n])).map((n) => [LABELS[n]!, sel(n)]);
}

/** the step „Antrag Pflegekasse“: only its two person fields can stop „Weiter“, and only when filled and invalid */
export function kassenantragInputProblem(kd: Fields): StepProblem | null {
  const bad = (["kk_versichertennr", "kk_geburtsdatum"] as const).filter((n) => insuredError(n, kd[n]));
  if (!bad.length) return null;
  const label = { kk_versichertennr: "Versichertennummer", kk_geburtsdatum: "Geburtsdatum" };
  return { message: `Bitte in „Antrag Pflegekasse“ prüfen: ${bad.map((n) => label[n]).join(", ")}`, focus: sel(bad[0]!) };
}
