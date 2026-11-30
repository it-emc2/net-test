// „Kein Duschsystem“ / „Kein Thermostat“ (owner 2026-11-30): the explicit answer that the offer
// has no product of that category. Small on purpose (no catalogue): the Angebotscheck and the step
// status read it too.
//  - stored in `optional` as `optShowerNone: true` / `optThermoNone: true`, only while chosen —
//    fields only the React app knows (as `wandverkleidung.wvWcPlate`, ADR 032). The pricing core
//    reads `optional` only through `opt_…` / `qty_…` keys and the product lists, the documents and
//    the server read neither field: no price, work time, document or customer copy changes.
//    Today's UI ignores them and drops them on its next save (form-built payload); the offer is
//    then simply without an answer again, which it accepts as before.
//  - mutually exclusive with the products of its category (rules.ts `chooseNone` / `after`)
type Fields = Record<string, unknown>;

export type NoneCat = "SHOWER" | "THERMO";
export const NONE_FIELD: Readonly<Record<NoneCat, string>> = { SHOWER: "optShowerNone", THERMO: "optThermoNone" };
export const NONE_TEXT: Readonly<Record<NoneCat, string>> = { SHOWER: "Kein Duschsystem", THERMO: "Kein Thermostat" };
export const hasNoneAnswer = (cat: string): cat is NoneCat => cat in NONE_FIELD;
/** is „Kein …“ chosen for this category? */
export const isNone = (opt: Fields | null | undefined, cat: string): boolean => hasNoneAnswer(cat) && opt?.[NONE_FIELD[cat]] === true;
/** any „Kein …“ chosen — an answer on the step like a ticked product */
export const anyNone = (opt: Fields | null | undefined): boolean => (Object.keys(NONE_FIELD) as NoneCat[]).some((c) => isNone(opt, c));
/** why „Kein …“ cannot be chosen right now (null: it can) — the tap sits offset, so a thermostat is required */
export const noneBlocked = (opt: Fields, cat: string): string | null =>
  cat === "THERMO" && opt.showerMount === "versetzt" ? "Nicht möglich: Die Armatur sitzt versetzt – dafür ist ein Thermostat Pflicht." : null;
