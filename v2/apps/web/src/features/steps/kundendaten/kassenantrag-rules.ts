// Kassenantrag vor Ort (docs/rewrite/KASSENANTRAG-PLAN.md §15, §16) — the rules of the step
// „Antrag Pflegekasse“ (until 2026-12-02 a card with a switch in Kundendaten). It goes to the office,
// never to the Kasse; every answer is voluntary and nothing here ever blocks a step.
//  - the step exists only while the server's switch is on (public config `KASSENANTRAG: true`), for
//    a Badumbau of a Kassenkunde who answered in Kundendaten „Antrag auf Zuschuss bei Pflegekasse
//    gestellt?“ Nein and „Darf EmC2 für Sie diesen Antrag stellen?“ Ja (owner 2026-12-02; the rule:
//    features/offer/steps.ts kassenantragStepShown). Otherwise no step, nothing deleted
//  - stored in the offer, top level `kassenantrag` (outside Kundendaten, so no document, price,
//    customer record or copied offer reads it): { on, hard, entryBeforeCm, consent, files, helper, existing,
//    showerWhy, showerEntryCm, carerStrained, upgradePending }.
//    Every answer given on the step stores `on: true` (the former card switch; an older `on: false`
//    stays until the next answer)
//  - „Was fällt schwer?“: chip texts; an own point is selected at once (stored as text) and proposed
//    to the shared list (an admin confirms it). Own points not in the confirmed list stay as chips
//  - „Wer hilft?“ one of three, tapped again → cleared; „Was ist vorhanden?“ several, „Nichts davon“
//    and the others exclude each other
//  - owner 2026-12-03 (rejections after nine real cases): „Dusche mit Einstieg (Duschwanne)“ joins
//    „Was ist vorhanden?“; while any shower is ticked: „Warum reicht die vorhandene Dusche nicht aus?“
//    (chips + own point, the same mechanism as „Was fällt schwer?“, but NOT proposed to the shared list)
//    and with „Einstieg zu hoch“ an optional cm field. Unticking the shower hides the follow-up and
//    keeps what was stored (the server reads it only while a shower is ticked)
//  - owner 2026-12-04: „Wie oft wird geholfen?“ täglich / mehrmals pro Woche / gelegentlich (only while
//    Angehörige or Pflegedienst help; tapped again → cleared), and „Eigentum oder Miete?“ — Kundendaten
//    asks the same („Angabe zur Wohnsituation“): its answer shows as the default, a tap here stores the
//    step's own answer under `kassenantrag.ownership` (editable after sending, ADR 039). The landlord's
//    consent is NOT asked again: the step shows Kundendaten's answer. Both are counted in the status
//    line (frequency only while asked) and are warn-only
//  - two insured persons (owner 2026-12-04): with „2 Personen“ and a Pflegegrad of the second person,
//    a switch „Person 1 / Person 2“ (names shown) chooses whose care questions are shown (what is hard,
//    who helps, how often, strain, upgrade) and whose Versichertennummer / Geburtsdatum; the bathroom
//    questions appear once. Person 1's care answers stay the flat keys, person 2's go to
//    `kassenantrag.p2` (@oc/domain splitKassenantrag; old offers read as person 1). The status line
//    counts person 2's care answers and its two fields too, marked „(Person 2)“
//  - „Ist die Pflege im Bad für die helfende Person körperlich belastend?“ (only while Angehörige or
//    Pflegedienst helps) and „Wurde eine Höherstufung des Pflegegrads beantragt?“: Ja / Nein, tapped
//    again → cleared. Both are extra facts for the reason, not counted in the status line
//  - „Einstieg heute“ as typed (comma allowed); „danach“ from the chosen tray: Slate 3 cm, Badolux
//    2,6 cm (the Duschwanne's series heights), else the height of the size label „W x L x H cm“ —
//    the same rule as the server's Antragsmappe (modules/kassenantrag/facts.ts trayHeightCm)
//  - Versichertennummer and Geburtsdatum are the Kundendaten fields of the other offer types
//    (`kk_versichertennr`, `kk_geburtsdatum`), so documents and the Antragsmappe read them
//  - status „Antrag: X von N Angaben“ ; internal, never an error. N = 8, plus 1 while a shower is ticked
//    as existing („warum Dusche nicht reicht“), plus 1 while someone helps („wie oft geholfen wird“)
//  - the Kasse: suggestions from the Pflegekassen list while typing (stays free text); a picked one
//    fills „Adresse der Krankenkasse“ only when that is empty and the list address is a full one
//  - „Antrag neu erstellen“ (owner 2026-12-04): the answers stay changeable after the offer was sent
//    or signed (the server does not count them as a change of the offer). When the deal (a Bitrix
//    deal number, not a „t-…“ draft) has an Antragsmappe already, the step shows when it was made and
//    the button; it saves the offer first, then asks the server for a new version of the Mappe
//    (timeline comment + a comment on the office task). Disabled while saving or running. Internal:
//    hidden in the Kundenmodus. The first Mappe is never made here (signing / deal stage do that)
import {
  DEFAULT_KASSENANTRAG_CHIPS, KASSENANTRAG_CHIP_MAX, KASSENANTRAG_EXISTING, KASSENANTRAG_FILES_PER_KEY, KASSENANTRAG_HELP_FREQUENCY, KASSENANTRAG_HELPERS,
  KASSENANTRAG_CARE_KEYS, KASSENANTRAG_P2, answersForPerson, effectiveOwnership, hasExistingShower, hasSecondPerson, kasseAddressPrefill, normalizeKasse, personName, someoneHelps,
  type InsuredPerson, type KassenantragHelpFrequency, type KassenantragOwnership, type KassenantragYesNo, type Pflegekasse,
} from "@oc/domain";
import { isDraftKey } from "@oc/api-contract";
import { kassenantragStepShown } from "../../offer/index.js";
import { isSlate, SERIES_PICTURES } from "../duschwanne/rules.js";
import { dealNumber } from "./uploads.js";

type Fields = Record<string, unknown>;
/** the offer's top-level key */
export const KA = "kassenantrag";
export type Helper = "" | (typeof KASSENANTRAG_HELPERS)[number]["value"];
export type Existing = (typeof KASSENANTRAG_EXISTING)[number]["value"];
export interface PhotoRef { id: string; name: string }
export type YesNo = KassenantragYesNo;
export type Frequency = KassenantragHelpFrequency;
export type Ownership = KassenantragOwnership;
export interface Answers {
  on: boolean; hard: string[]; entryBeforeCm: string; consent: boolean; files: PhotoRef[]; helper: Helper; existing: Existing[];
  showerWhy: string[]; showerEntryCm: string; carerStrained: YesNo; upgradePending: YesNo;
  helpFrequency: Frequency; ownership: Ownership;
}

export const TEXT = {
  title: "Antrag an die Pflegekasse vorbereiten",
  hint: "Geht ans Büro, nicht an die Kasse. Jede Angabe ist freiwillig – was fehlt, klärt das Büro.",
  hard: "Was fällt Ihnen im Bad heute schwer?",
  ownPoint: "+ Eigener Punkt",
  ownPointLabel: "Eigener Punkt",
  ownPointAdd: "Hinzufügen",
  helper: "Wer hilft heute beim Waschen?",
  existing: "Was ist schon vorhanden?",
  showerWhy: "Warum reicht die vorhandene Dusche nicht aus?",
  showerEntryLabel: "Einstieg der vorhandenen Dusche in cm",
  carerStrained: "Ist die Pflege im Bad für die helfende Person körperlich belastend?",
  upgradePending: "Wurde eine Höherstufung des Pflegegrads beantragt?",
  helpFrequency: "Wie oft wird geholfen?",
  ownership: "Eigentum oder Miete?",
  ownershipDefault: "Aus Kundendaten übernommen.",
  landlord: "Zustimmung des Vermieters (aus Kundendaten):",
  landlordNone: "nicht angegeben – bitte in Kundendaten ergänzen",
  entry: "Einstieg heute",
  entryLabel: "Einstieg heute in cm",
  after: "→ danach",
  afterMissing: "folgt aus der Duschwanne",
  afterHint: "„Danach“ kommt aus der gewählten Duschwanne.",
  photo: "Foto vom Bad heute",
  photoOptional: "freiwillig",
  optional: "freiwillig",
  photoAdd: "Foto aufnehmen / wählen",
  photoBusy: "Foto wird hochgeladen …",
  photoFull: "Höchstens 4 Fotos.",
  person: "Versicherte Person",
  personSwitch: "Fragen zur Pflege für",
  personSwitchHint: "Je versicherter Person ein eigener Antrag. Die Fragen zum Bad gelten für beide.",
  insuranceNumber: "Versichertennummer (falls zur Hand)",
  birthDate: "Geburtsdatum (falls zur Hand)",
  noKey: "Das Angebot hat noch keinen Auftrag – das Foto kann noch nicht hochgeladen werden.",
  reduceFailed: "Das Foto konnte nicht verkleinert werden. Bitte ein Foto im Format JPEG oder PNG (höchstens 8 MB) wählen.",
  removeFailed: "Das Foto konnte nicht entfernt werden.",
} as const;

const str = (v: unknown) => (v == null ? "" : String(v));
const obj = (v: unknown): Fields => (v && typeof v === "object" && !Array.isArray(v) ? (v as Fields) : {});
const HELPERS: readonly string[] = KASSENANTRAG_HELPERS.map((h) => h.value);
const EXISTING: readonly string[] = KASSENANTRAG_EXISTING.map((e) => e.value);
const FREQUENCIES: readonly string[] = KASSENANTRAG_HELP_FREQUENCY.map((e) => e.value);
const OWNERSHIPS: readonly string[] = ["eigentum", "miete"];

/** the step exists: switch on, Badumbau, Kassenkunde, no application yet and EmC2 may apply (`kd`: the offer's Kundendaten) */
export const showStep = (flag: boolean, type: string | null | undefined, kd: unknown): boolean => kassenantragStepShown(flag, type, kd);

const yesNo = (v: unknown): YesNo => (v === "ja" || v === "nein" ? v : "");

/** the stored answers of one person (default person 1), read loosely (an older or partly stored object):
 *  the shared bathroom answers + that person's care answers */
export function answersOf(stored: unknown, person: InsuredPerson = 1): Answers {
  const k = answersForPerson(stored, person);
  const list = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
  return {
    on: k.on === true,
    hard: list(k.hard),
    entryBeforeCm: str(k.entryBeforeCm),
    consent: k.consent === true,
    files: Array.isArray(k.files) ? k.files.filter((f) => f && typeof f === "object" && str((f as Fields).id)).map((f) => ({ id: str((f as Fields).id), name: str((f as Fields).name) })) : [],
    helper: (HELPERS.includes(str(k.helper)) ? str(k.helper) : "") as Helper,
    existing: list(k.existing).filter((v) => EXISTING.includes(v)) as Existing[],
    showerWhy: list(k.showerWhy),
    showerEntryCm: str(k.showerEntryCm),
    carerStrained: yesNo(k.carerStrained),
    upgradePending: yesNo(k.upgradePending),
    helpFrequency: (FREQUENCIES.includes(str(k.helpFrequency)) ? str(k.helpFrequency) : "") as Frequency,
    ownership: (OWNERSHIPS.includes(str(k.ownership)) ? str(k.ownership) : "") as Ownership,
  };
}

// ---- two insured persons ----
/** the switch „Person 1 / Person 2“ is shown: „2 Personen“ and the second person has a Pflegegrad */
export const asksSecondPerson = (kd: Fields): boolean => hasSecondPerson(kd) && !!str(kd.partnerPflegegrad).trim();
/** „Person 2 (Max Muster)“ */
export const personLabel = (kd: Fields, person: InsuredPerson): string => {
  const name = personName(kd, person);
  return `Person ${person}${name ? ` (${name})` : ""}`;
};
const CARE: readonly string[] = KASSENANTRAG_CARE_KEYS;
/**
 * The stored object after an answer of `person`: shared answers and person 1's care answers are flat
 * keys, person 2's care answers go into `p2`. Other keys are kept.
 */
export function withAnswers(stored: unknown, changes: Partial<Answers>, person: InsuredPerson): Fields {
  const cur = obj(stored);
  if (person === 1) return { ...cur, ...changes };
  const care = Object.fromEntries(Object.entries(changes).filter(([k]) => CARE.includes(k)));
  const shared = Object.fromEntries(Object.entries(changes).filter(([k]) => !CARE.includes(k)));
  return { ...cur, ...shared, [KASSENANTRAG_P2]: { ...obj(cur[KASSENANTRAG_P2]), ...care } };
}
/** the Kundendaten fields of each person's Versichertennummer and Geburtsdatum */
export const INSURED_FIELDS: Record<InsuredPerson, { kvnr: string; birth: string }> = {
  1: { kvnr: "kk_versichertennr", birth: "kk_geburtsdatum" },
  2: { kvnr: "partnerKvnr", birth: "partnerGeburtsdatum" },
};

// ---- „Was fällt schwer?“ ----
/** the chips to offer: the confirmed list (the defaults while it loads or after a failure) */
export const chipsOf = (loaded: readonly string[] | undefined | null): readonly string[] => loaded ?? DEFAULT_KASSENANTRAG_CHIPS;
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
export const isSelected = (hard: readonly string[], text: string): boolean => hard.some((h) => same(h, text));
/** the selected texts that are not offered as chips (own points of this offer) — they show as chips too */
export const ownPoints = (hard: readonly string[], chips: readonly string[]): string[] => hard.filter((h) => !chips.some((c) => same(c, h)));
export const toggleHard = (hard: readonly string[], text: string, on: boolean): string[] =>
  on ? (hard.some((h) => same(h, text)) ? [...hard] : [...hard, text]) : hard.filter((h) => !same(h, text));
/** an own point typed: trimmed and cut to the limit; one that is a chip already selects that chip.
 *  `text` is what to propose to the shared list (null: nothing typed, or a chip that exists) */
export function addOwnPoint(hard: readonly string[], chips: readonly string[], typed: string): { hard: string[]; text: string | null } {
  const t = typed.trim().replace(/\s+/g, " ").slice(0, KASSENANTRAG_CHIP_MAX).trim();
  if (!t) return { hard: [...hard], text: null };
  const chip = chips.find((c) => same(c, t));
  return { hard: toggleHard(hard, chip ?? t, true), text: chip ? null : t };
}

// ---- „Wer hilft?“, „Was ist vorhanden?“ ----
/** tapped again → cleared */
export const pickHelper = (current: Helper, value: Helper): Helper => (current === value ? "" : value);
/** „Nichts davon“ and the others exclude each other */
export function toggleExisting(existing: readonly Existing[], value: Existing, on: boolean): Existing[] {
  if (!on) return existing.filter((e) => e !== value);
  if (value === "nichts") return ["nichts"];
  return [...existing.filter((e) => e !== "nichts" && e !== value), value];
}

// ---- the existing shower, the care situation (owner 2026-12-03) ----
/** a shower is ticked as existing → „Warum reicht die vorhandene Dusche nicht aus?“ is asked */
export const showerExists = (a: Pick<Answers, "existing">): boolean => hasExistingShower(a.existing);
/** „Ist die Pflege … belastend?“ is asked only while Angehörige or the Pflegedienst help */
export const asksStrain = (a: Pick<Answers, "helper">): boolean => someoneHelps(a.helper);
/** „Wie oft wird geholfen?“ — asked like „belastend?“ */
export const asksFrequency = asksStrain;
/** tapped again → cleared */
export const pickFrequency = (current: Frequency, value: Frequency): Frequency => (current === value ? "" : value);

// ---- „Eigentum oder Miete?“ (owner 2026-12-04) ----
/** what the step shows as chosen: its own answer, else Kundendaten's `wohnsituation` */
export const ownershipShown = (a: Pick<Answers, "ownership">, kd: Fields): Ownership => effectiveOwnership(a.ownership, kd.wohnsituation);
/** the shown answer comes from Kundendaten (the step has none of its own) */
export const ownershipFromKundendaten = (a: Pick<Answers, "ownership">, kd: Fields): boolean => !a.ownership && !!ownershipShown(a, kd);
/** a tap stores the step's own answer; tapping the step's own answer again clears it (Kundendaten's counts again) */
export const pickOwnership = (current: Ownership, value: Ownership): Ownership => (current === value ? "" : value);
/** the landlord's consent as Kundendaten holds it — shown, never asked twice */
export const landlordText = (kd: Fields): string => str(kd.vermieterGenehmigung).trim() || TEXT.landlordNone;
/** Ja / Nein, tapped again → cleared */
export const pickYesNo = (current: YesNo, value: YesNo): YesNo => (current === value ? "" : value);

/**
 * Like-for-like (Angebotscheck, Kassenkunde): the work items replace an item by the same kind WITHOUT
 * the conversion bathtub → shower — the Kassen often reject that as a modernisation. Read from the
 * ticked work tasks (`duschwanne.workTasks`), which the Umbauart sets and a hand change overrides, so
 * they are what the offer prints:
 *  - "shower": old tray out (remove_showertub) and a new tray in (install_tray), no bathtub removed
 *  - "bathtub": bathtub out (remove_tub) and a new bathtub in (install_bathtub), no tray in, no tray out
 *  - anything with remove_tub + install_tray is the tub → shower conversion: never like-for-like
 * Not detected: an Umbauart without these tasks (ohne Rückbau), free tasks, a Sitzbadewanne.
 */
export function likeForLike(duschwanne: unknown): "shower" | "bathtub" | null {
  const t = new Set(Array.isArray(obj(duschwanne).workTasks) ? (obj(duschwanne).workTasks as unknown[]).map(String) : []);
  if (t.has("remove_tub") && t.has("install_tray")) return null;
  if (t.has("remove_showertub") && t.has("install_tray") && !t.has("remove_tub")) return "shower";
  if (t.has("remove_tub") && t.has("install_bathtub") && !t.has("install_tray") && !t.has("remove_showertub")) return "bathtub";
  return null;
}

// ---- Einstieg ----
export const QUICK_PICKS = ["45", "50", "55", "60"] as const;
/** the series heights of the Duschwanne step: Badolux (standard) and Hassmann Slate (premium) */
const seriesCm = (line: "standard" | "premium") => SERIES_PICTURES.find((s) => s.line === line)!.heightCm;
/** the entry height after the work from the offer's Duschwanne, null when no tray is chosen or its height is unknown */
export function entryAfterCm(duschwanne: unknown): number | null {
  const dw = obj(duschwanne);
  const id = str(dw.chosenTrayProductId).trim();
  if (!id || dw.trayEnabled === false) return null;
  if (isSlate(id)) return seriesCm("premium");
  if (/^DW/i.test(id)) return seriesCm("standard");
  const m = /\d+(?:[.,]\d+)?\s*x\s*\d+(?:[.,]\d+)?\s*x\s*(\d+(?:[.,]\d+)?)\s*cm\s*$/i.exec(str(dw.traySize).trim());
  const n = m ? Number(m[1]!.replace(",", ".")) : NaN;
  return Number.isFinite(n) && n > 0 && n < 100 ? n : null;
}
export const cmText = (n: number): string => `${String(n).replace(".", ",")} cm`;

// ---- status ----
export const STATUS_PARTS = ["schwerfällt", "wer hilft", "vorhanden", "Einstieg heute", "Foto", "Versichertennummer", "Geburtsdatum", "Eigentum oder Miete"] as const;
/** counted only while a shower is ticked as existing */
export const STATUS_SHOWER_PART = "warum Dusche nicht reicht";
/** counted only while someone helps */
export const STATUS_FREQUENCY_PART = "wie oft geholfen wird";
export interface Status { count: number; total: number; missing: string[] }
/** the eight answers counted, plus the reason for the existing shower while one is ticked and how
 *  often someone helps while someone does. Not
 *  counted: „belastend?“ and „Höherstufung?“ (extra facts; „Nein“ is as complete as „Ja“). No consent
 *  tick (owner 2026-12-03): EmC2 applies under the signed Vollmacht; `consent` stays in the stored shape for older offers. */
export function statusOf(a: Answers, kd: Fields, second?: Answers | null): Status {
  const parts: [string, boolean][] = [
    [STATUS_PARTS[0], a.hard.length > 0], [STATUS_PARTS[1], !!a.helper],
    ...(asksFrequency(a) ? [[STATUS_FREQUENCY_PART, !!a.helpFrequency] as [string, boolean]] : []),
    [STATUS_PARTS[2], a.existing.length > 0],
    ...(showerExists(a) ? [[STATUS_SHOWER_PART, a.showerWhy.length > 0] as [string, boolean]] : []),
    [STATUS_PARTS[3], !!a.entryBeforeCm.trim()], [STATUS_PARTS[4], a.files.length > 0],
    [STATUS_PARTS[5], !!str(kd.kk_versichertennr).trim()], [STATUS_PARTS[6], !!str(kd.kk_geburtsdatum).trim()],
    [STATUS_PARTS[7], !!ownershipShown(a, kd)],
    ...(second ? secondPersonParts(second, kd) : []),
  ];
  return { count: parts.filter(([, g]) => g).length, total: parts.length, missing: parts.filter(([, g]) => !g).map(([n]) => n) };
}
/** person 2's own answers in the status: care answers and its two fields, marked „(Person 2)“ */
function secondPersonParts(b: Answers, kd: Fields): [string, boolean][] {
  const mark = (name: string) => `${name} (Person 2)`;
  return [
    [mark(STATUS_PARTS[0]), b.hard.length > 0], [mark(STATUS_PARTS[1]), !!b.helper],
    ...(asksFrequency(b) ? [[mark(STATUS_FREQUENCY_PART), !!b.helpFrequency] as [string, boolean]] : []),
    [mark(STATUS_PARTS[5]), !!str(kd[INSURED_FIELDS[2].kvnr]).trim()], [mark(STATUS_PARTS[6]), !!str(kd[INSURED_FIELDS[2].birth]).trim()],
  ];
}
export const statusLine = (s: Status): string => `Antrag: ${s.count} von ${s.total} Angaben`;
export const missingLine = (s: Status): string => (s.missing.length ? `fehlt: ${s.missing.join(", ")} – kein Hindernis, das Büro wird informiert.` : "");

// ---- the Kasse ----
/** the list entries whose name or an alias contains the typed text (normalized); none for less than 2 characters */
export function kasseSuggestions(typed: unknown, list: readonly Pflegekasse[], max = 6): Pflegekasse[] {
  const t = normalizeKasse(typed);
  if (t.length < 2) return [];
  if (list.some((k) => normalizeKasse(k.name) === t)) return []; // a picked or fully typed name asks nothing more
  return list.filter((k) => [k.name, ...k.aliases].some((n) => normalizeKasse(n).includes(t))).slice(0, max);
}
/** the changes when a Kasse is picked: its name, and its address only into an EMPTY address field
 *  and only when the list address is a full one (kasseAddressPrefill) */
export function pickKasse(kasse: Pflegekasse, currentAddress: unknown): Fields {
  const address = str(currentAddress).trim() ? null : kasseAddressPrefill(kasse);
  return { kassenkundeName: kasse.name, ...(address ? { kk_krankenkasseAdresse: address } : {}) };
}

// ---- photos ----
export const PHOTO_LIMIT = KASSENANTRAG_FILES_PER_KEY;
/** the key the photos are kept under on the server: the offer's deal number, else the key the
 *  offer was opened under (a deal number or a temporary „t-…“ key); "" when there is none */
export function photoKey(offer: Fields | null | undefined, openedUnder: string | null | undefined): string {
  const deal = dealNumber(offer, openedUnder);
  if (isDraftKey(deal)) return deal;
  return isDraftKey(openedUnder) ? openedUnder : "";
}

// ---------------- „Antrag neu erstellen“ ----------------
export const REBUILD = {
  title: "Antragsmappe",
  action: "Antrag neu erstellen",
  busy: "Wird neu erstellt …",
  running: "Die Antragsmappe wird gerade erstellt. Bitte versuchen Sie es in einer Minute erneut.",
  saveFailed: "Das Angebot konnte nicht gespeichert werden – die Antragsmappe wurde nicht neu erstellt. Bitte prüfen Sie die Verbindung und versuchen Sie es erneut.",
  saveConflict: "Dieses Angebot wurde inzwischen an anderer Stelle geändert – die Antragsmappe wurde nicht neu erstellt. Bitte laden Sie zuerst den neueren Stand.",
  failed: "Die Antragsmappe konnte nicht neu erstellt werden.",
} as const;

/** TT.MM.JJJJ (Berlin) of a date the server sent; "" when there is none */
export const dayOf = (v: unknown): string => {
  const d = v instanceof Date ? v : typeof v === "string" && v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" }).format(d) : "";
};
/** the deal the Mappe belongs to: only a Bitrix deal number (a „t-…“ draft has no Mappe) */
export const rebuildDeal = (dealId: string | null | undefined): string | null => (dealId && /^\d{1,12}$/.test(dealId) ? dealId : null);

/** the line above the button */
export function rebuildExplain(s: { createdAt: unknown; version: number; rebuiltAt: unknown }): string {
  const first = `Die Antragsmappe wurde am ${dayOf(s.createdAt)} erstellt.`;
  const newest = s.version > 1 && dayOf(s.rebuiltAt) ? ` Zuletzt neu erstellt am ${dayOf(s.rebuiltAt)} (Version ${s.version}).` : "";
  return `${first}${newest} Nach einer Korrektur können Sie sie hier neu erstellen; das Büro erhält die neue Fassung in der Aufgabe.`;
}

export interface RebuildOutcome { version: number; taskComment: "added" | "failed" | "no-task"; photosMissing: number; photosIn: { version: number; at: unknown } | null }
/** what the user reads after a rebuild: `kind` success / warning (the office task was not reached) */
export function rebuildDone(r: RebuildOutcome): { kind: "success" | "warning"; text: string } {
  const parts = [`Die Antragsmappe wurde neu erstellt (Version ${r.version}) und liegt im Auftrag.`];
  if (r.taskComment === "added") parts.push("Das Büro findet den Hinweis in der Aufgabe.");
  else if (r.taskComment === "no-task") parts.push("Zu dieser Mappe gibt es keine Aufgabe – bitte geben Sie dem Büro Bescheid.");
  else parts.push("Der Hinweis in der Aufgabe konnte nicht geschrieben werden – bitte geben Sie dem Büro Bescheid.");
  if (r.photosMissing > 0) {
    const at = r.photosIn ? dayOf(r.photosIn.at) : "";
    parts.push(r.photosIn && at ? `Die Fotos vom Bad sind nicht enthalten; sie liegen der Mappe vom ${at} bei.` : "Die Fotos vom Bad sind nicht enthalten.");
  }
  return { kind: r.taskComment === "added" ? "success" : "warning", text: parts.join(" ") };
}
