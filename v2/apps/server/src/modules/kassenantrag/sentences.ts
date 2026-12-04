// Kassenantrag — the fixed text blocks of the Antragsmappe, in ONE place (owner 2026-12-04, after
// the office read a trial letter): subject, attachments, ownership, the co-user, the one-measure and
// economy sentences, urgency, Medizinischer Dienst, receipt and deadlines, the modernisation
// sentence. Each is a named constant or a small pure function; a sentence whose fact is unknown is
// left out (returns [] or ""), never replaced by a marker.
import type { KassenantragFacts } from "./facts.js";
import { genderOf, personOf } from "./person.js";

/** a legal reference that never breaks across lines: every space is a non-breaking one */
export const unbreakable = (s: string) => s.replace(/ /g, " ");
export const LAW_40_4 = unbreakable("§ 40 Abs. 4 SGB XI");
export const LAW_40_7 = unbreakable("§ 40 Abs. 7 SGB XI");

// ---------------- subject ----------------
export const SUBJECT_INFORMAL = `Antrag auf Zuschuss für wohnumfeldverbessernde Maßnahmen gemäß ${LAW_40_4}`;
export const SUBJECT_FORM = "Situationsbeschreibung – Anlage zum Antrag auf wohnumfeldverbessernde Maßnahmen";
/** ONE subject line for the letter and the mail: the mode's title and the Versichertennummer (left out when unknown) */
export function subjectLine(f: KassenantragFacts): string {
  const title = f.kasse.mode === "form" ? SUBJECT_FORM : SUBJECT_INFORMAL;
  const kvnr = f.customer.insuranceNumber ? ` – ${unbreakable(`Versichertennummer ${f.customer.insuranceNumber}`)}` : "";
  return title + kvnr;
}

// ---------------- attachments ----------------
/** what really exists besides the letter: photos of the bath in this Mappe, the magicplan link */
export interface AttachmentInput { photos: number; plan: boolean }
/**
 * THE list of attachments (owner 2026-12-04) — the letter, the timeline comment and the office task
 * all read it. Order: Antragsformular (form mode only), Vollmacht, Angebot, Abtretungserklärung,
 * Grundriss and Fotos (only when they exist).
 */
export function attachmentList(f: KassenantragFacts, a: AttachmentInput): string[] {
  const P = personOf(f.customer.salutation);
  // two applications (two insured persons): name whose Vollmacht and Abtretung belong to this letter
  const name = [f.customer.firstName, f.customer.lastName].filter(Boolean).join(" ");
  const whose = f.coUser?.application && name ? `${P.gen} (${name})` : P.gen;
  return [
    ...(f.kasse.mode === "form" ? ["das ausgefüllte Antragsformular der Pflegekasse"] : []),
    `die Vollmacht ${whose}`,
    `das Angebot ${f.offerNumber} zu den geplanten Maßnahmen`,
    `die Abtretungserklärung ${whose}`,
    ...(a.plan ? ["den Grundriss des Bades (Bestandsplan)"] : []),
    ...(a.photos > 0 ? ["Fotos des Bades"] : []),
  ];
}

// ---------------- living situation ----------------
const OWNER_SENTENCE = {
  m: "Der Versicherte ist Eigentümer der Wohnung.",
  f: "Die Versicherte ist Eigentümerin der Wohnung.",
  n: "Die Wohnung ist Eigentum der versicherten Person.",
} as const;
export const TENANT_CONSENT_SENTENCE = "Die Wohnung ist gemietet; die Zustimmung des Vermieters liegt vor.";
export const TENANT_PENDING_SENTENCE = "Die Wohnung ist gemietet; die Zustimmung des Vermieters wird nachgereicht.";
/** person 2's letter: the answer says the home is owned, not that person 2 is its owner — no owner is named */
export const OWNED_HOME_SENTENCE = "Die Wohnung ist selbst genutztes Wohneigentum.";
/** „Eigentum oder Miete?“: owner → the gendered owner sentence (person 1, the customer of the offer); tenant → the landlord sentence; unanswered → none */
export function ownershipSentences(f: KassenantragFacts): string[] {
  if (f.ownership === "eigentum") return [f.person === 2 ? OWNED_HOME_SENTENCE : OWNER_SENTENCE[genderOf(f.customer.salutation)]];
  if (f.ownership === "miete") return [f.landlord === "Ja" ? TENANT_CONSENT_SENTENCE : TENANT_PENDING_SENTENCE];
  return [];
}

/**
 * Who else uses the bath (Kundendaten „2 Personen“). The Kassen ask whether a second application is
 * filed for the co-user (owner 2026-12-04):
 *  - the other person gets an Antrag too → named, with its Kasse
 *  - the other person has no Pflegegrad → named as co-user, no second application
 *  - one person only → the sentence of the one-person offer
 */
export function coUserSentences(f: KassenantragFacts): string[] {
  const c = f.coUser;
  if (!c) return ["Weitere pflegebedürftige Personen nutzen das Bad nicht."];
  if (!c.application) return [c.name ? `Das Bad wird außerdem von ${c.name} genutzt.` : "Das Bad wird außerdem von einer weiteren Person genutzt."];
  const who = c.name ? `eine weitere pflegebedürftige Person (${c.name})` : "eine weitere pflegebedürftige Person";
  return [`Das Bad nutzt außerdem ${who}; für sie wird ein eigener Antrag ${c.kasseName ? `bei der ${c.kasseName}` : "bei ihrer Pflegekasse"} gestellt.`];
}

// ---------------- the measure ----------------
export const MODERNISATION_SENTENCE = "Es handelt sich nicht um eine Modernisierung, sondern um eine Anpassung des Wohnumfeldes an die pflegebedingten Einschränkungen.";
export const SINGLE_MEASURE_SENTENCE = "Der Rückbau der Badewanne und der Einbau der Dusche mit den dazugehörigen Folgearbeiten (Abdichtung, Wandverkleidung, Versetzen von Armatur und Ablauf) bilden eine einheitliche Maßnahme.";
export const ECONOMY_SENTENCE = "Die Dusche auf der Fläche der bisherigen Badewanne ist die wirtschaftlichste geeignete Lösung.";
/** one measure + economy — ONLY when the offer replaces the bathtub by a shower (work tasks remove_tub + install_tray) */
export const singleMeasureSentences = (f: KassenantragFacts): string[] => (f.tubToShower ? [SINGLE_MEASURE_SENTENCE, ECONOMY_SENTENCE] : []);

// ---------------- requests to the Kasse ----------------
export const URGENCY_SENTENCE = "Wegen der Sturzgefahr bitten wir um eine zügige Bearbeitung.";
/** the answers that state a risk of falling — only then the urgency sentence (never claimed without them) */
export const FALL_RISK_HARD = ["In die Wanne einsteigen", "Aus der Wanne aussteigen", "Sicher stehen beim Duschen", "Sturz oder Beinahe-Sturz im Bad", "Angst vor dem Ausrutschen"] as const;
export const FALL_RISK_SHOWER = ["Einstieg zu hoch", "Rutschig / kein fester Halt"] as const;
export const hasFallRisk = (f: KassenantragFacts): boolean =>
  f.hard.some((h) => (FALL_RISK_HARD as readonly string[]).includes(h)) || f.showerWhy.some((w) => (FALL_RISK_SHOWER as readonly string[]).includes(w));
export const urgencySentences = (f: KassenantragFacts): string[] => (hasFallRisk(f) ? [URGENCY_SENTENCE] : []);

export const MEDICAL_SERVICE_SENTENCE = "Sollte der Medizinische Dienst beteiligt werden, bitten wir um eine Begutachtung vor Ort.";

// TO BE CONFIRMED BY THE OFFICE (Controlling): the exact wording of the request for a confirmation of
// receipt and a decision within the statutory deadlines. Change it here only.
export const RECEIPT_AND_DEADLINE_SENTENCE = `Wir bitten um eine Eingangsbestätigung und um eine Entscheidung innerhalb der Fristen des ${LAW_40_7}.`;
