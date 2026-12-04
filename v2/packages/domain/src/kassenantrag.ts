// Kassenantrag vor Ort (docs/rewrite/KASSENANTRAG-PLAN.md §15) — the shared, pure part: the address
// rules, the chip defaults and the fixed answer lists of the step. ONE source for the web app (step
// „Antrag Pflegekasse“, Kasse picker) and the server (Antragsmappe, office task). The Pflegekassen
// list itself: pflegekassen.ts.
import type { Pflegekasse } from "./pflegekassen.js";

/** a typed address („Musterweg 1, 95028 Hof“ or several lines) as lines */
export const addressLines = (typed: unknown): string[] =>
  String(typed ?? "").split(/\r?\n|,\s*/).map((l) => l.trim()).filter(Boolean);

/**
 * The address window of the letter: a list address with 2 or more lines always wins (a typed
 * „Nordhausen“ was seen live); otherwise the typed name and the typed address; an unknown Kasse
 * → typed. A known Kasse with a short list address and nothing typed keeps its list lines.
 */
export function kasseLetterAddress(kasse: Pflegekasse | null, typedName: unknown, typedAddress: unknown): string[] {
  if (kasse && kasse.address.length >= 2) return [...kasse.address];
  const typed = addressLines(typedAddress);
  const name = String(typedName ?? "").trim() || kasse?.name || "";
  if (!typed.length && kasse) return [...kasse.address];
  return [name, ...typed].filter(Boolean);
}

/** May the list address fill the customer's empty „Adresse der Krankenkasse“? Only when its last
 *  line is „PLZ Ort“ (never a „Pflegeabteilung“-only address). */
export const mayPrefillKasseAddress = (kasse: Pflegekasse | null | undefined): boolean =>
  !!kasse && /^\d{5} /.test(kasse.address[kasse.address.length - 1] ?? "");

/** The text to prefill into „Adresse der Krankenkasse“: the list lines after the Kasse's name,
 *  joined with ", " — null when the rule above says no. */
export const kasseAddressPrefill = (kasse: Pflegekasse | null | undefined): string | null =>
  mayPrefillKasseAddress(kasse) ? kasse!.address.slice(1).join(", ") : null;

// ---------------- the card's answers ----------------
/** „Was fällt schwer?“ — the nine chips to start with (owner 2026-11-30); the shared list lives in the app's configuration */
export const DEFAULT_KASSENANTRAG_CHIPS: readonly string[] = [
  "In die Wanne einsteigen",
  "Aus der Wanne aussteigen",
  "Sicher stehen beim Duschen",
  "Hinsetzen / Aufstehen",
  "Sturz oder Beinahe-Sturz im Bad",
  "Angst vor dem Ausrutschen",
  "Pflegeperson muss beim Waschen helfen",
  "Rollator / Rollstuhl passt nicht",
  "Toilette zu niedrig",
];
/** an own point: trimmed, at most this long */
export const KASSENANTRAG_CHIP_MAX = 60;
/** at most this many own points wait for confirmation */
export const KASSENANTRAG_PROPOSED_MAX = 60;

/** „Wer hilft heute beim Waschen?“ */
export const KASSENANTRAG_HELPERS = [
  { value: "niemand", label: "Niemand" },
  { value: "angehoerige", label: "Angehörige" },
  { value: "pflegedienst", label: "Pflegedienst" },
] as const;
export type KassenantragHelper = (typeof KASSENANTRAG_HELPERS)[number]["value"];
/** someone helps (Angehörige or Pflegedienst) — then „Wie oft?“ and „belastend?“ are asked */
export const someoneHelps = (helper: unknown): boolean => helper === "angehoerige" || helper === "pflegedienst";

/** „Wie oft wird geholfen?“ (owner 2026-12-04; asked while someone helps). `text` is the word the
 *  letter uses in the care sentence („… heute täglich auf die Hilfe … angewiesen“). */
export const KASSENANTRAG_HELP_FREQUENCY = [
  { value: "taeglich", label: "Täglich", text: "täglich" },
  { value: "mehrmals-woche", label: "Mehrmals pro Woche", text: "mehrmals pro Woche" },
  { value: "gelegentlich", label: "Gelegentlich", text: "gelegentlich" },
] as const;
export type KassenantragHelpFrequency = "" | (typeof KASSENANTRAG_HELP_FREQUENCY)[number]["value"];

/** „Eigentum oder Miete?“ (owner 2026-12-04). Kundendaten asks the same („Angabe zur Wohnsituation“,
 *  `wohnsituation` = "Eigentum" | "Miete"); the step's answer is stored under `kassenantrag` (so it stays
 *  editable after the offer was sent) and wins, Kundendaten's answer is the default. */
export const KASSENANTRAG_OWNERSHIP = [
  { value: "eigentum", label: "Eigentum" },
  { value: "miete", label: "Miete" },
] as const;
export type KassenantragOwnership = "" | (typeof KASSENANTRAG_OWNERSHIP)[number]["value"];
const ownershipOf = (v: unknown): KassenantragOwnership => {
  const s = String(v ?? "").trim().toLowerCase();
  return s === "eigentum" || s === "miete" ? s : "";
};
/** the answer that counts: the step's own, else Kundendaten's `wohnsituation`, else "" (unanswered) */
export const effectiveOwnership = (stepAnswer: unknown, kundendatenWohnsituation: unknown): KassenantragOwnership =>
  ownershipOf(stepAnswer) || ownershipOf(kundendatenWohnsituation);

/**
 * The offer replaces the bathtub by a shower (Umbauart „Wanne zu Dusche“): the work tasks
 * (`duschwanne.workTasks`) remove the tub AND install a tray. Not detected: free tasks, an Umbauart
 * without these tasks. The same reading as the Angebotscheck's like-for-like rule.
 */
export function replacesTubByShower(workTasks: unknown): boolean {
  const t = Array.isArray(workTasks) ? workTasks.map(String) : [];
  return t.includes("remove_tub") && t.includes("install_tray");
}

/** „Was ist schon vorhanden?“ — „nichts“ excludes the others (the web enforces it; the server reads „nichts“ as none).
 *  „dusche“ (owner 2026-12-03): a shower WITH an entry step — the Kassen reject when any shower exists and the application says nothing about it */
export const KASSENANTRAG_EXISTING = [
  { value: "ebenerdige-dusche", label: "Ebenerdige Dusche" },
  { value: "dusche", label: "Dusche mit Einstieg (Duschwanne)" },
  { value: "haltegriffe", label: "Haltegriffe" },
  { value: "wannenlift", label: "Wannenlift" },
  { value: "nichts", label: "Nichts davon" },
] as const;
export type KassenantragExisting = (typeof KASSENANTRAG_EXISTING)[number]["value"];

/** the „existing“ values that are a shower — each asks „Warum reicht die vorhandene Dusche nicht aus?“ */
export const KASSENANTRAG_SHOWERS: readonly string[] = ["ebenerdige-dusche", "dusche"];
/** a shower is ticked as existing */
export const hasExistingShower = (existing: readonly unknown[] | null | undefined): boolean =>
  Array.isArray(existing) && existing.some((v) => KASSENANTRAG_SHOWERS.includes(String(v)));

/** „Warum reicht die vorhandene Dusche nicht aus?“ — the fixed chips (stored as these TEXTS, like „hard“;
 *  an own point is stored as its text too). The server turns each into a clause of the reason. */
export const KASSENANTRAG_SHOWER_WHY: readonly string[] = [
  "Einstieg zu hoch",
  "Zu eng für Hilfe oder Sitz",
  "Kein sicheres Sitzen möglich",
  "Rutschig / kein fester Halt",
  "Tür oder Vorhang hindert beim Einsteigen",
];
/** the chip that asks for the existing shower's entry height (cm) */
export const SHOWER_WHY_ENTRY = "Einstieg zu hoch";

/** Ja / Nein answers („carerStrained“, „upgradePending“); tapped again → "" (not answered) */
export const KASSENANTRAG_YES_NO = [
  { value: "ja", label: "Ja" },
  { value: "nein", label: "Nein" },
] as const;
export type KassenantragYesNo = "" | (typeof KASSENANTRAG_YES_NO)[number]["value"];

// ---------------- two insured persons (owner 2026-12-04) ----------------
// One Antrag per insured person: the care questions are asked per person, the bathroom questions
// once. Stored shape (no migration): person 1's care answers stay the flat keys they always were;
// person 2's care answers live in `kassenantrag.p2`. Everything else is shared (the bathroom: what
// exists and why a shower is not enough, heights, Eigentum / Miete, photos).
export type InsuredPerson = 1 | 2;
/** the answers asked per person */
export const KASSENANTRAG_CARE_KEYS = ["hard", "helper", "helpFrequency", "carerStrained", "upgradePending"] as const;
export type KassenantragCareKey = (typeof KASSENANTRAG_CARE_KEYS)[number];
/** where person 2's care answers are stored */
export const KASSENANTRAG_P2 = "p2";

type Loose = Record<string, unknown>;
const looseObject = (v: unknown): Loose => (v && typeof v === "object" && !Array.isArray(v) ? (v as Loose) : {});
const pick = (o: Loose, keys: readonly string[]): Loose => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));

/**
 * The stored answers as { shared, care: { 1, 2 } } — a pure normalizing read: an old payload (flat
 * answers only) is person 1 with an empty person 2.
 */
export function splitKassenantrag(stored: unknown): { shared: Loose; care: Record<InsuredPerson, Loose> } {
  const all = looseObject(stored);
  const careKeys: readonly string[] = KASSENANTRAG_CARE_KEYS;
  const shared = Object.fromEntries(Object.entries(all).filter(([k]) => !careKeys.includes(k) && k !== KASSENANTRAG_P2));
  return { shared, care: { 1: pick(all, careKeys), 2: pick(looseObject(all[KASSENANTRAG_P2]), careKeys) } };
}
/** the flat answers of ONE person (the shape of a one-person offer): shared + that person's care answers */
export function answersForPerson(stored: unknown, person: InsuredPerson): Loose {
  const { shared, care } = splitKassenantrag(stored);
  return { ...shared, ...care[person] };
}

const filled = (v: unknown) => String(v ?? "").trim() !== "";
/** Kundendaten holds a second person („2 Personen“) */
export const hasSecondPerson = (kd: unknown): boolean => {
  const k = looseObject(kd);
  return !!k.twoPersons && k.twoPersons !== "false";
};
/** the persons who get an Antrag: each with a Pflegegrad; person 1 also when nobody has one (as before, the gap tells the office) */
export function insuredPersons(kd: unknown): InsuredPerson[] {
  const k = looseObject(kd);
  const second = hasSecondPerson(k) && filled(k.partnerPflegegrad);
  return second && !filled(k.pflegegrad) ? [2] : second ? [1, 2] : [1];
}
/** „Erika Muster“ of person 1 or 2 ("" when no name is typed) */
export function personName(kd: unknown, person: InsuredPerson): string {
  const k = looseObject(kd);
  const parts = person === 1 ? [k.firstName, k.lastName] : [k.partnerFirstName, k.partnerLastName];
  return parts.map((x) => String(x ?? "").trim()).filter(Boolean).join(" ");
}

/** the photo upload: types and limits (server and web) */
export const KASSENANTRAG_FILE_MIMES = ["image/jpeg", "image/png"] as const;
export const KASSENANTRAG_FILE_MAX_BYTES = 8 * 1024 * 1024;
export const KASSENANTRAG_FILES_PER_KEY = 4;
