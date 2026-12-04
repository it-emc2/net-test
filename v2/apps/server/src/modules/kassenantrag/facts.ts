// Kassenantrag — the facts (KASSENANTRAG-PLAN §15): everything the Antragsmappe and the office texts
// say is derived here from the stored offer, without I/O. Works for an offer WITHOUT a `kassenantrag`
// object (the rep never opened the step): then every answer of the step is a gap.
// The texts built from the facts: reason.ts (Begründung), sentences.ts (fixed sentences, subject,
// attachments), letter-text.ts (letter + mail), office.ts (timeline comment, task).
import {
  KASSENANTRAG_EXISTING, KASSENANTRAG_HELP_FREQUENCY, KASSENANTRAG_HELPERS, SHOWER_WHY_ENTRY, applicationModeOf, effectiveOwnership, findKasse, formatBirthDate, formatKvnr,
  hasExistingShower, kasseLetterAddress, looseNumber, replacesTubByShower, someoneHelps,
  type ApplicationMode, type KassenantragHelpFrequency, type KassenantragOwnership, type Pflegekasse,
} from "@oc/domain";

type Fields = Record<string, any>;
const str = (v: unknown) => (v == null ? "" : String(v)).trim();
const firstOf = (...vs: unknown[]) => vs.map(str).find(Boolean) ?? "";

export interface FactsInput {
  payload: Fields;
  offerNumber: string;
  /** the offer's primary service lines as the offer document prints them (getOfferRenderData → PrimaryServiceLines) */
  workLines?: string[];
  /** the offer's material lines as printed (MaterialsLines) — only to see what is added (grab bar, floor …) */
  materialLines?: string[];
  /**
   * what the insured person (person 1) typed into the signed Vollmacht / Abtretung (filing.ts
   * signedPersonFields): geburtsdatum, kk_versichertennr, pflegegrad, kassenkundeName,
   * kk_krankenkasseAdresse. Read only where the offer itself has no value (owner 2026-12-03: the birth
   * date is often typed only on the signing form, which stores it in the signing request, not in the offer).
   */
  signed?: Fields | undefined;
  /** the rep who signs the letter („i. A.“; filing.ts signerOf) — "" when unknown */
  signerName?: string | undefined;
}

export type Helper = "" | (typeof KASSENANTRAG_HELPERS)[number]["value"];
export type Existing = Exclude<(typeof KASSENANTRAG_EXISTING)[number]["value"], "nichts">;

export interface KassenantragFacts {
  offerNumber: string;
  customer: { salutation: string; firstName: string; lastName: string; birthDate: string; insuranceNumber: string; street: string; postalCode: string; city: string };
  /** `mode`: the Kasse has its own form („form“: the letter is a Situationsbeschreibung attached to it) or not („informal“) */
  kasse: { typedName: string; typedAddress: string; entry: Pflegekasse | null; name: string; letterAddress: string[]; mode: ApplicationMode };
  pflegegrad: string;
  secondPerson: boolean;
  partnerName: string;
  /** „Eigentum oder Miete?“: the step's answer, else Kundendaten's; "" unanswered */
  ownership: KassenantragOwnership;
  /** Kundendaten „Genehmigung des Vermieters liegt vor?“ (Ja / Nein / Noch ausstehend / "") — asked there, not twice */
  landlord: string;
  workLines: string[];
  /** from the work items: the bathtub goes (→ shower), an old shower is replaced, or not known */
  conversion: "bathtub" | "shower" | null;
  /** the work tasks replace the bathtub by a shower on its area (remove_tub + install_tray) */
  tubToShower: boolean;
  trayChosen: boolean;
  /** Einstieg heute: ONLY the value typed in the step (`kassenantrag.entryBeforeCm`), never a plan or object height */
  entryBeforeCm: number | null;
  entryAfterCm: number | null;
  /** what is added, read from the offer's lines (Haltegriff, rutschhemmender Boden) — never a seat (owner 2026-12-04) */
  added: string[];
  /** the step */
  cardOn: boolean;
  /** „Was fällt schwer?“ — without own points that name a seat (owner 2026-12-04) */
  hard: string[];
  helper: Helper;
  /** „Wie oft wird geholfen?“ — "" when not asked (nobody helps) or not answered */
  helpFrequency: KassenantragHelpFrequency;
  existing: Existing[];
  /** „Was ist schon vorhanden?“ was answered (also „Nichts davon“) */
  existingAnswered: boolean;
  /** „Warum reicht die vorhandene Dusche nicht aus?“ — the chip texts and own points; [] when no shower exists */
  showerWhy: string[];
  /** the existing shower's entry height (cm), only with the chip „Einstieg zu hoch“ */
  showerEntryCm: number | null;
  /** the care in the bath is physically straining for the helper: true / false / null (not asked or not answered; asked only for Angehörige / Pflegedienst) */
  carerStrained: boolean | null;
  /** a higher Pflegegrad has been applied for: true / false / null (not answered) */
  upgradePending: boolean | null;
  consent: boolean;
  files: { id: string; name: string }[];
  signerName: string;
  /** German, for the office (gapsOf) — never printed in the letter */
  gaps: string[];
}

const stripBullet = (s: unknown) => str(s).replace(/^\s*(?:-+|•|–)\s*/, "").trim();
const listOf = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.map(str).filter(Boolean))] : []);
const yesNo = (v: unknown): boolean | null => (str(v) === "ja" ? true : str(v) === "nein" ? false : null);
/** a typed height in cm (comma allowed); outside 0 < cm < 200 → null */
const typedCm = (v: unknown): number | null => {
  const n = looseNumber(v);
  return n > 0 && n < 200 ? n : null;
};

/** the entry height after the work, from the chosen tray: Slate 3 cm, Badolux 2,6 cm, else the height in „W x L x H cm“ */
export function trayHeightCm(dw: Fields): number | null {
  const id = str(dw?.chosenTrayProductId);
  if (/^SLA/i.test(id)) return 3;
  if (/^DW/i.test(id)) return 2.6;
  const m = /x\s*([\d.,]+)\s*cm\s*$/i.exec(str(dw?.traySize));
  if (m && /x.*x/i.test(str(dw?.traySize))) {
    const n = Number(m[1]!.replace(",", "."));
    if (Number.isFinite(n) && n > 0 && n < 100) return n;
  }
  return null;
}

/**
 * A seat is never named to the Kasse — not in the reason, not in the measures (owner 2026-12-04:
 * a Duschhocker, Duschsitz or Klappsitz is a Hilfsmittel, not a wohnumfeldverbessernde Maßnahme).
 * Lines and own points that name one are left out.
 */
export const SEAT_WORDS = /dusch(?:sitz|hocker|stuhl)|klappsitz|hocker/i;
export const namesSeat = (text: string): boolean => SEAT_WORDS.test(text);

// what is added, read from the printed lines — never a seat (see SEAT_WORDS)
const ADDED: [string, RegExp][] = [
  ["Haltegriff", /haltegriff|stützgriff|wandgriff/i],
  ["rutschhemmender Boden", /rutschhemm|rutschfest|antirutsch/i],
];

/**
 * The lines „Geplante Maßnahmen“ for the Kasse: the offer's work lines without the ones that are no
 * measure of their own and without repeats.
 *  - the Trockenbau gap rows (pricing core: one row per `duschwanne.trockenbauAusgleich` entry, text
 *    fixed „Aluprofil für Trockenbau (N mm) statt Verbindungsprofil“) are a material detail of the
 *    Duschabtrennung, not a measure — dropped by their fixed text. There is NO general marker for
 *    internal lines in the offer's work lines; only these generated rows are recognised
 *  - lines that name a seat (SEAT_WORDS)
 *  - exact repeats (after trimming, any case) are dropped
 *  - the Optional article line „Austausch eines Thermostats“ is dropped when a work item already
 *    names the thermostat (both are fixed texts of the pricing core: „Auswechseln eines
 *    Aufputz-Thermostats“, „Auswechseln des Duschsystems inkl. Aufputz-Thermostat“)
 */
export const TROCKENBAU_GAP_LINE = /^Aluprofil für Trockenbau(?: \(\d+(?:[.,]\d+)? mm\))? statt Verbindungsprofil$/i;
const COVERED_BY: [RegExp, RegExp][] = [
  [/^Austausch eines Thermostats$/i, /Aufputz-Thermostat/i],
];
export function measureLines(lines: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of lines) {
    const l = raw.trim();
    const key = l.replace(/\s+/g, " ").toLowerCase();
    if (!key || TROCKENBAU_GAP_LINE.test(l) || namesSeat(l) || seen.has(key)) continue;
    seen.add(key);
    out.push(l);
  }
  return out.filter((l) => !COVERED_BY.some(([it, by]) => it.test(l) && out.some((o) => o !== l && by.test(o))));
}

/** bathtub out → "bathtub", old tray out → "shower", from the work tasks or the printed lines */
function conversionOf(tasks: string[], workLines: string[]): KassenantragFacts["conversion"] {
  if (tasks.includes("remove_tub") || workLines.some((l) => /badewanne/i.test(l) && /entfern/i.test(l))) return "bathtub";
  if (tasks.includes("remove_showertub") || workLines.some((l) => /duschwanne/i.test(l) && /entfern/i.test(l))) return "shower";
  return null;
}

/** the answers of the step, read loosely (an older or partly stored object) */
function careAnswers(ka: Fields | null) {
  const helperValues: string[] = KASSENANTRAG_HELPERS.map((h) => h.value);
  const helper = (ka && helperValues.includes(str(ka.helper)) ? str(ka.helper) : "") as Helper;
  const frequencies: string[] = KASSENANTRAG_HELP_FREQUENCY.map((h) => h.value);
  const helpFrequency = (someoneHelps(helper) && frequencies.includes(str(ka?.helpFrequency)) ? str(ka?.helpFrequency) : "") as KassenantragHelpFrequency;
  return {
    hard: listOf(ka?.hard).filter((t) => !namesSeat(t)),
    helper,
    helpFrequency,
    carerStrained: someoneHelps(helper) ? yesNo(ka?.carerStrained) : null,
    upgradePending: yesNo(ka?.upgradePending),
  };
}

/** what is in the bath today and why an existing shower is not enough */
function bathAnswers(ka: Fields | null) {
  const existingValues: string[] = KASSENANTRAG_EXISTING.map((e) => e.value).filter((v) => v !== "nichts");
  const rawExisting = listOf(ka?.existing);
  const existing = existingValues.filter((v) => rawExisting.includes(v)) as Existing[];
  const showerWhy = hasExistingShower(existing) ? listOf(ka?.showerWhy).filter((t) => !namesSeat(t)) : [];
  return {
    existing,
    existingAnswered: rawExisting.some((v) => v === "nichts" || existingValues.includes(v)),
    showerWhy,
    showerEntryCm: showerWhy.includes(SHOWER_WHY_ENTRY) ? typedCm(ka?.showerEntryCm) : null,
    entryBeforeCm: typedCm(ka?.entryBeforeCm),
    files: Array.isArray(ka?.files) ? ka!.files.filter((f: any) => f && str(f.id)).map((f: any) => ({ id: str(f.id), name: str(f.name) })) : [],
  };
}

export function kassenantragFacts(input: FactsInput): KassenantragFacts {
  const p = input.payload ?? {};
  const kd: Fields = p.Kundendaten ?? {};
  const dw: Fields = p.duschwanne ?? {};
  const ka: Fields | null = p.kassenantrag && typeof p.kassenantrag === "object" ? p.kassenantrag : null;
  const sg: Fields = input.signed ?? {};
  const workLines = measureLines((input.workLines ?? []).map(stripBullet).filter(Boolean));
  const materialLines = (input.materialLines ?? []).map(stripBullet).filter(Boolean);

  const typedName = firstOf(kd.kassenkundeName, sg.kassenkundeName), typedAddress = firstOf(kd.kk_krankenkasseAdresse, sg.kk_krankenkasseAdresse);
  const entry = findKasse(typedName);

  const tasks: string[] = Array.isArray(dw.workTasks) ? dw.workTasks.map(String) : [];
  const trayChosen = !!str(dw.chosenTrayProductId) && dw.trayEnabled !== false;
  const lines = [...workLines, ...materialLines];
  const secondPerson = !!kd.twoPersons && kd.twoPersons !== "false";

  const facts: KassenantragFacts = {
    offerNumber: input.offerNumber,
    customer: {
      salutation: str(kd.salutation), firstName: str(kd.firstName), lastName: str(kd.lastName),
      // the step's own field first, then the AH name of it, then what was typed on the signed Vollmacht / Abtretung
      birthDate: formatBirthDate(firstOf(kd.kk_geburtsdatum, kd.ah_geburtsdatum, sg.geburtsdatum)),
      insuranceNumber: formatKvnr(firstOf(kd.kk_versichertennr, kd.ah_versichertenr, sg.kk_versichertennr)),
      street: str(kd.street), postalCode: str(kd.postalCode ?? kd.zip), city: str(kd.city),
    },
    kasse: { typedName, typedAddress, entry, name: entry?.name || typedName, letterAddress: kasseLetterAddress(entry, typedName, typedAddress), mode: applicationModeOf(entry) },
    pflegegrad: firstOf(kd.pflegegrad, sg.pflegegrad),
    secondPerson,
    partnerName: secondPerson ? [str(kd.partnerFirstName), str(kd.partnerLastName)].filter(Boolean).join(" ") : "",
    ownership: effectiveOwnership(ka?.ownership, kd.wohnsituation),
    landlord: str(kd.vermieterGenehmigung),
    workLines,
    conversion: conversionOf(tasks, workLines),
    tubToShower: replacesTubByShower(tasks),
    trayChosen,
    entryAfterCm: trayChosen ? trayHeightCm(dw) : null,
    added: ADDED.filter(([, re]) => lines.some((l) => re.test(l))).map(([label]) => label),
    cardOn: ka?.on === true,
    ...careAnswers(ka),
    ...bathAnswers(ka),
    consent: ka?.consent === true,
    signerName: str(input.signerName),
    gaps: [],
  };
  facts.gaps = gapsOf(facts);
  return facts;
}

/**
 * THE list of what is missing, in German for the office — the timeline comment, the office task and
 * the rebuild comment read it (office.ts). The letter never shows a gap: a missing answer drops its
 * sentence there (owner 2026-12-04). No gap for a missing consent tick (owner 2026-12-03: the signed
 * Vollmacht covers the application).
 */
export function gapsOf(f: KassenantragFacts): string[] {
  const k = f.kasse;
  const rules: [boolean, string][] = [
    [!f.customer.insuranceNumber, "Versichertennummer"],
    [!f.customer.birthDate, "Geburtsdatum"],
    [!k.typedName, "Pflegekasse"],
    [!!k.typedName && !k.entry, "Pflegekasse nicht in der Liste"],
    [!k.entry && !k.typedAddress, "Anschrift der Pflegekasse"],
    [!f.pflegegrad, "Pflegegrad"],
    [!f.ownership, "Angabe Eigentum oder Miete"],
    [f.ownership === "miete" && f.landlord !== "Ja", "Zustimmung des Vermieters"],
    [!f.workLines.length, "Leistungen des Angebots (bitte aus dem Angebot übernehmen)"],
    [!f.trayChosen, "Duschwanne nicht gewählt"],
    [f.trayChosen && f.entryAfterCm === null, "Einstiegshöhe danach (Duschwanne ohne Höhenangabe)"],
    [f.entryBeforeCm === null, "Einstiegshöhe heute"],
    [!f.hard.length, "Angaben, was schwerfällt"],
    [!f.helper, "Angabe, wer heute hilft"],
    [someoneHelps(f.helper) && !f.helpFrequency, "Angabe, wie oft geholfen wird"],
    [!f.existingAnswered, "Angabe, was schon vorhanden ist"],
    [hasExistingShower(f.existing) && !f.showerWhy.length, "Begründung, warum die vorhandene Dusche nicht ausreicht"],
    [!f.files.length, "Foto vom Bad"],
    [!f.signerName, "Name für „i. A.“ (Ansprechpartner im Angebot)"],
  ];
  return rules.filter(([missing]) => missing).map(([, text]) => text);
}
