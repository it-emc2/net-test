// The steps of each offer type, in today's order (guard: test/steps.test.ts compares this list
// with the Playwright snapshots of the current UI) — but for Badumbau, where Arbeitszeit moved
// behind the material (owner decision U-011 B4). The other types follow when all their steps
// exist here: until then a step in today's UI goes on in today's order. `built` names the steps that already exist
// as React screens — every other step still opens in today's UI.
import { OFFER_TYPE_TITLES, type NewOfferType } from "@oc/domain";

export const STEPS: Record<NewOfferType, readonly string[]> = {
  // Badumbau (U-011 B4): Arbeitszeit comes after the work and the material — its suggestion is built from them
  // Kassenantrag: v2 only, shown under a condition (SHOWN_WHEN below), right before the Angebotscheck (owner 2026-12-02)
  bu: ["Kundendaten", "Arbeiten", "Duschwanne", "Fussboden", "Wandverkleidung", "DuschabtrennungNeu", "Duschvorhang", "Optional", "Arbeitszeit", "Rabatt", "Kosten", "Kassenantrag", "Angebotscheck", "Zusammenfassung", "Checkliste", "referenzVorher", "referenzNachher"],
  bwt: ["Kundendaten", "Arbeitszeit", "bwtArbeiten", "bwt", "Rabatt", "Kosten", "Zusammenfassung", "referenzNachher"],
  hl: ["Kundendaten", "Arbeitszeit", "hlArbeiten", "hlk", "Rabatt", "Kosten", "Zusammenfassung"],
  bl: ["Kundendaten", "Arbeitszeit", "bl", "Kosten", "Zusammenfassung"],
  ah: ["Kundendaten", "Arbeitszeit", "ah", "Finanzierung", "Kosten", "Zusammenfassung"],
  hms: ["Kundendaten", "Arbeitszeit", "hms", "Kosten", "Zusammenfassung", "referenzVorher", "referenzNachher"],
  wd: ["Kundendaten", "Arbeitszeit", "wd", "Kosten", "Zusammenfassung"],
};

const LABELS: Record<string, string> = {
  Fussboden: "Fußboden", DuschabtrennungNeu: "Duschabtrennung", Optional: "Optionale Produkte", Rabatt: "Aufschlag / Rabatt",
  Zusammenfassung: "Angebotsversand", bwt: "Badewannentür", bwtArbeiten: "Arbeiten", hlArbeiten: "Arbeiten", hlk: "Handläufe",
  Kassenantrag: "Antrag Pflegekasse", bl: "Badelift", ah: "Leistungen", hms: "Hausmeister-Service", wd: "Winterdienst", referenzVorher: "Vorher / Arbeitsschritte", referenzNachher: "Nachher",
};
export const stepLabel = (step: string): string => LABELS[step] ?? step;

export const OFFER_TITLES: Record<NewOfferType, string> = OFFER_TYPE_TITLES;

/** Steps that exist as React screens (phase 4 adds to this list, one screen at a time; each also
 *  needs its route in app/router.tsx). "partly": some sections of the step are still in today's UI. */
export const BUILT_STEPS: ReadonlyMap<string, "complete" | "partly"> = new Map([["Kundendaten", "partly"], ["Kassenantrag", "complete"], ["Arbeitszeit", "partly"], ["Arbeiten", "partly"], ["Duschwanne", "complete"], ["Fussboden", "complete"], ["Wandverkleidung", "partly"], ["DuschabtrennungNeu", "partly"], ["Duschvorhang", "complete"], ["Optional", "partly"], ["Rabatt", "complete"], ["Kosten", "partly"], ["Angebotscheck", "complete"], ["Checkliste", "complete"], ["Zusammenfassung", "partly"], ["bwt", "complete"], ["bwtArbeiten", "complete"], ["hlArbeiten", "complete"], ["hlk", "complete"], ["referenzVorher", "complete"], ["referenzNachher", "complete"], ["ah", "complete"], ["Finanzierung", "complete"], ["bl", "complete"], ["wd", "complete"], ["hms", "complete"]]);

/** Referenzbilder: reachable from the step list, but outside Weiter / Zurück (as today's getFlowSteps) */
export const isReferenzStep = (step: string | undefined): boolean => step === "referenzVorher" || step === "referenzNachher";

/** What decides whether a conditional step exists: the open offer and the server's switches
 *  (public config; a switch is off while it loads). */
export interface StepContext { offer: unknown; flag: (key: string) => boolean }
type Fields = Record<string, unknown>;
const fieldsOf = (v: unknown): Fields => (v && typeof v === "object" && !Array.isArray(v) ? (v as Fields) : {});
/** Kassenantrag vor Ort (owner 2026-12-02): its own step only while the server's switch is on, for a
 *  Badumbau of a Kassenkunde who has not applied yet („Antrag … gestellt?“ Nein) and lets EmC2 apply
 *  („Darf EmC2 … stellen?“ Ja). `kd`: the offer's Kundendaten. */
export const kassenantragStepShown = (flag: boolean, type: string | null | undefined, kd: unknown): boolean => {
  const k = fieldsOf(kd);
  return flag && type === "bu" && k.payer === "Kassenkunde" && k.pflegekasseAntrag === "Nein" && k.pflegekasseEmc2Antrag === "Ja";
};
/** Steps that exist only under a condition. A hidden one is not in the step list nor on the way of
 *  Weiter / Zurück, and its address falls back to the first step; nothing stored is deleted. */
const SHOWN_WHEN: Record<string, (type: NewOfferType, ctx: StepContext) => boolean> = {
  Kassenantrag: (type, { offer, flag }) => kassenantragStepShown(flag("KASSENANTRAG"), type, fieldsOf(offer).Kundendaten),
};
export const isConditionalStep = (step: string | undefined): boolean => !!step && Object.hasOwn(SHOWN_WHEN, step);
/** the steps of this offer as they are now (the step list); without `ctx` every step the type can have */
export const visibleSteps = (type: NewOfferType, ctx?: StepContext): string[] => STEPS[type].filter((s) => !ctx || (SHOWN_WHEN[s]?.(type, ctx) ?? true));
/** the steps Weiter / Zurück lead through (see visibleSteps) */
export const flowSteps = (type: NewOfferType, ctx?: StepContext): readonly string[] => visibleSteps(type, ctx).filter((s) => !isReferenzStep(s));

export const isStepOf = (type: NewOfferType, step: string | undefined): step is string => !!step && STEPS[type].includes(step);
export const firstStep = (type: NewOfferType): string => STEPS[type][0]!;

/** Numbered groups of the step list (as in today's sidebar; other offer types have a flat list). */
export interface StepGroup { title: string; num?: string; steps: readonly string[] }
export const STEP_GROUPS: Partial<Record<NewOfferType, readonly StepGroup[]>> = {
  bu: [
    { title: "Auszuführende Arbeiten", num: "I", steps: ["Arbeiten"] },
    { title: "Material für Badumbau", num: "II", steps: ["Duschwanne", "Fussboden", "Wandverkleidung", "DuschabtrennungNeu", "Duschvorhang"] },
    { title: "Zusammenfassung", steps: ["Angebotscheck", "Zusammenfassung", "Checkliste"] },
  ],
  bwt: [{ title: "Auszuführende Arbeiten", num: "I", steps: ["Arbeitszeit", "bwtArbeiten"] }],
  hl: [
    { title: "Auszuführende Arbeiten", num: "I", steps: ["Arbeitszeit", "hlArbeiten"] },
    { title: "Material für Handläufe", num: "II", steps: ["hlk"] },
  ],
};
/** the group that starts with this step, if any */
export const groupStartingAt = (type: NewOfferType, step: string): StepGroup | undefined =>
  STEP_GROUPS[type]?.find((g) => g.steps[0] === step);

/** What a step still needs before "Weiter" goes on. */
export interface StepProblem {
  message: string;
  /** the step the missing entry is on, when it is not this one */
  goTo?: string;
  /** selector of the first control to fill in */
  focus?: string;
}
const CHECKS = new Map<string, () => StepProblem | null>();
/** A screen says what its step needs (the frame around the steps does not know the screens). */
export const setStepCheck = (step: string, check: () => StepProblem | null): void => { CHECKS.set(step, check); };
export const checkStep = (step: string): StepProblem | null => CHECKS.get(step)?.() ?? null;

/** A screen may ask one question before its step is left (Kundendaten: the deal's main contact).
 *  It gets `go` (the way on) and answers true when it took over — then it calls `go` itself once
 *  answered; false: nothing to ask, the way goes on at once. Registered while the screen is mounted. */
export type StepLeave = (go: () => void) => boolean;
const LEAVES = new Map<string, StepLeave>();
export const setStepLeave = (step: string, leave: StepLeave | null): void => { if (leave) LEAVES.set(step, leave); else LEAVES.delete(step); };
/** true: the step holds the user for its question (the caller does not go on now) */
export const askBeforeLeaving = (step: string, go: () => void): boolean => {
  const leave = LEAVES.get(step);
  if (!leave) return false;
  try { return leave(go); } catch { return false; } // a broken question never blocks the way on
};

/** What the step list shows for a step (U-011 D2). Derived from the offer, never stored. */
export type StepStatus =
  | { kind: "warn"; reason: string }   // the step's own check finds a problem
  | { kind: "check"; open: number }    // Angebotscheck: rows still open
  | { kind: "off" }                    // material step switched off → does not count
  | { kind: "done" }                   // no problem and has content
  | { kind: "open" }                   // no content yet
  | { kind: "none" };                  // a step without a status rule (summary, costs …)
type StatusFn = (type: NewOfferType, offer: unknown, price: unknown, flag?: (key: string) => boolean) => Record<string, StepStatus>;
let STATUSES: StatusFn = () => ({});
/** The step screens say how a step's status follows from the offer (the frame does not know them). */
export const setStepStatuses = (fn: StatusFn): void => { STATUSES = fn; };
export const stepStatuses: StatusFn = (type, offer, price, flag) => (offer ? STATUSES(type, offer, price, flag) : {});
