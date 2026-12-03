// Kassenantrag vor Ort (docs/rewrite/KASSENANTRAG-PLAN.md §15, §16) — the rules of the step
// „Antrag Pflegekasse“ (until 2026-12-02 a card with a switch in Kundendaten). It goes to the office,
// never to the Kasse; every answer is voluntary and nothing here ever blocks a step.
//  - the step exists only while the server's switch is on (public config `KASSENANTRAG: true`), for
//    a Badumbau of a Kassenkunde who answered in Kundendaten „Antrag auf Zuschuss bei Pflegekasse
//    gestellt?“ Nein and „Darf EmC2 für Sie diesen Antrag stellen?“ Ja (owner 2026-12-02; the rule:
//    features/offer/steps.ts kassenantragStepShown). Otherwise no step, nothing deleted
//  - stored in the offer, top level `kassenantrag` (outside Kundendaten, so no document, price,
//    customer record or copied offer reads it): { on, hard, entryBeforeCm, consent, files, helper, existing }.
//    Every answer given on the step stores `on: true` (the former card switch; an older `on: false`
//    stays until the next answer)
//  - „Was fällt schwer?“: chip texts; an own point is selected at once (stored as text) and proposed
//    to the shared list (an admin confirms it). Own points not in the confirmed list stay as chips
//  - „Wer hilft?“ one of three, tapped again → cleared; „Was ist vorhanden?“ several, „Nichts davon“
//    and the others exclude each other
//  - „Einstieg heute“ as typed (comma allowed); „danach“ from the chosen tray: Slate 3 cm, Badolux
//    2,6 cm (the Duschwanne's series heights), else the height of the size label „W x L x H cm“ —
//    the same rule as the server's Antragsmappe (modules/kassenantrag/facts.ts trayHeightCm)
//  - Versichertennummer and Geburtsdatum are the Kundendaten fields of the other offer types
//    (`kk_versichertennr`, `kk_geburtsdatum`), so documents and the Antragsmappe read them
//  - status „Antrag: X von 7 Angaben“ ; internal, never an error
//  - the Kasse: suggestions from the Pflegekassen list while typing (stays free text); a picked one
//    fills „Adresse der Krankenkasse“ only when that is empty and the list address is a full one
import {
  DEFAULT_KASSENANTRAG_CHIPS, KASSENANTRAG_CHIP_MAX, KASSENANTRAG_EXISTING, KASSENANTRAG_FILES_PER_KEY, KASSENANTRAG_HELPERS,
  kasseAddressPrefill, normalizeKasse, type Pflegekasse,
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
export interface Answers { on: boolean; hard: string[]; entryBeforeCm: string; consent: boolean; files: PhotoRef[]; helper: Helper; existing: Existing[] }

export const TEXT = {
  title: "Antrag an die Pflegekasse vorbereiten",
  hint: "Geht ans Büro, nicht an die Kasse. Jede Angabe ist freiwillig – was fehlt, klärt das Büro.",
  hard: "Was fällt Ihnen im Bad heute schwer?",
  ownPoint: "+ Eigener Punkt",
  ownPointLabel: "Eigener Punkt",
  ownPointAdd: "Hinzufügen",
  helper: "Wer hilft heute beim Waschen?",
  existing: "Was ist schon vorhanden?",
  entry: "Einstieg heute",
  entryLabel: "Einstieg heute in cm",
  after: "→ danach",
  afterMissing: "folgt aus der Duschwanne",
  afterHint: "„Danach“ kommt aus der gewählten Duschwanne.",
  photo: "Foto vom Bad heute",
  photoOptional: "freiwillig",
  photoAdd: "Foto aufnehmen / wählen",
  photoBusy: "Foto wird hochgeladen …",
  photoFull: "Höchstens 4 Fotos.",
  person: "Versicherte Person",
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

/** the step exists: switch on, Badumbau, Kassenkunde, no application yet and EmC2 may apply (`kd`: the offer's Kundendaten) */
export const showStep = (flag: boolean, type: string | null | undefined, kd: unknown): boolean => kassenantragStepShown(flag, type, kd);

/** the stored answers, read loosely (an older or partly stored object) */
export function answersOf(stored: unknown): Answers {
  const k = obj(stored);
  const list = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
  return {
    on: k.on === true,
    hard: list(k.hard),
    entryBeforeCm: str(k.entryBeforeCm),
    consent: k.consent === true,
    files: Array.isArray(k.files) ? k.files.filter((f) => f && typeof f === "object" && str((f as Fields).id)).map((f) => ({ id: str((f as Fields).id), name: str((f as Fields).name) })) : [],
    helper: (HELPERS.includes(str(k.helper)) ? str(k.helper) : "") as Helper,
    existing: list(k.existing).filter((v) => EXISTING.includes(v)) as Existing[],
  };
}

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
export const STATUS_PARTS = ["schwerfällt", "wer hilft", "vorhanden", "Einstieg heute", "Foto", "Versichertennummer", "Geburtsdatum"] as const;
export interface Status { count: number; total: number; missing: string[] }
/** the seven answers counted. No consent tick (owner 2026-12-03): EmC2 applies under the signed Vollmacht; `consent` stays in the stored shape for older offers. */
export function statusOf(a: Answers, kd: Fields): Status {
  const given = [a.hard.length > 0, !!a.helper, a.existing.length > 0, !!a.entryBeforeCm.trim(), a.files.length > 0, !!str(kd.kk_versichertennr).trim(), !!str(kd.kk_geburtsdatum).trim()];
  return { count: given.filter(Boolean).length, total: given.length, missing: STATUS_PARTS.filter((_, i) => !given[i]) };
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
