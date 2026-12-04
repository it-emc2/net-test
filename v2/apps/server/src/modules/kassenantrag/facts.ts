// Kassenantrag — the pure core (KASSENANTRAG-PLAN §15). Everything the Antragsmappe and the office
// task say is derived here from the stored offer, without I/O: facts + gaps, the reason text, the
// letter text, the mail draft, the task texts and the task's deadline. Works for an offer WITHOUT a
// `kassenantrag` object (the rep never opened the card): then every answer of the card is a gap.
import {
  KASSENANTRAG_EXISTING, KASSENANTRAG_HELPERS, SHOWER_WHY_ENTRY, findKasse, formatBirthDate, formatKvnr, hasExistingShower, kasseLetterAddress, looseNumber, type Pflegekasse,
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
}

export interface KassenantragFacts {
  offerNumber: string;
  customer: { salutation: string; firstName: string; lastName: string; birthDate: string; insuranceNumber: string; street: string; postalCode: string; city: string };
  kasse: { typedName: string; typedAddress: string; entry: Pflegekasse | null; name: string; letterAddress: string[] };
  pflegegrad: string;
  secondPerson: boolean;
  partnerName: string;
  wohnsituation: string;
  landlord: string;
  workLines: string[];
  /** from the work items: the bathtub goes (→ shower), an old shower is replaced, or not known */
  conversion: "bathtub" | "shower" | null;
  trayChosen: boolean;
  entryBeforeCm: number | null;
  entryAfterCm: number | null;
  /** what is added, read from the offer's lines (Haltegriff, Duschsitz, rutschhemmender Boden) */
  added: string[];
  /** the card */
  cardOn: boolean;
  hard: string[];
  helper: "" | "niemand" | "angehoerige" | "pflegedienst";
  existing: Exclude<(typeof KASSENANTRAG_EXISTING)[number]["value"], "nichts">[];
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
  /** German, for the office */
  gaps: string[];
}

const stripBullet = (s: unknown) => str(s).replace(/^\s*(?:-+|•|–)\s*/, "").trim();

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

// what is added, read from the printed lines. NOT the Duschsitz: a seat is named only when the
// offer really holds one (seatInOffer) — a printed line may name a seat that is not part of the work.
const ADDED: [string, RegExp][] = [
  ["Haltegriff", /haltegriff|stützgriff|wandgriff/i],
  ["rutschhemmender Boden", /rutschhemm|rutschfest|antirutsch/i],
];

/** the seat articles of the step „Optional“ (category SEAT, group `optSeat[]`: Klappsitz DEPKS, Duschhocker 78090000 / CLPESDH) */
export const SEAT_PRODUCT_IDS = ["DEPKS", "78090000", "CLPESDH"] as const;
const SEAT_TEXT = /duschsitz|klappsitz|duschhocker|duschstuhl/i;

/** a Duschsitz is in the offer: a seat article ticked on „Optional“ (`optSeat[]`, `qty_<id>` > 0 or
 *  `opt_<id>`), or a Sonderprodukt (`optional.quickAdd`) with quantity and price whose name is a seat */
export function seatInOffer(payload: Fields): boolean {
  const opt: Fields = payload?.optional ?? {};
  const group = opt["optSeat[]"];
  if (Array.isArray(group) ? group.some((v) => str(v)) : !!str(group)) return true;
  if (SEAT_PRODUCT_IDS.some((id) => looseNumber(opt[`qty_${id}`]) > 0 || opt[`opt_${id}`] === true)) return true;
  const quick = Array.isArray(opt.quickAdd) ? opt.quickAdd : [];
  return quick.some((x: any) => looseNumber(x?.qty) > 0 && looseNumber(x?.price) > 0 && SEAT_TEXT.test(str(x?.label)));
}

/**
 * The lines „Geplante Maßnahmen“ for the Kasse: the offer's work lines without the ones that are no
 * measure of their own and without repeats.
 *  - the Trockenbau gap rows (pricing core: one row per `duschwanne.trockenbauAusgleich` entry, text
 *    fixed „Aluprofil für Trockenbau (N mm) statt Verbindungsprofil“) are a material detail of the
 *    Duschabtrennung, not a measure — dropped by their fixed text. There is NO general marker for
 *    internal lines in the offer's work lines; only these generated rows are recognised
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
  for (const l of lines) {
    const key = l.trim().replace(/\s+/g, " ").toLowerCase();
    if (!key || TROCKENBAU_GAP_LINE.test(l.trim()) || seen.has(key)) continue;
    seen.add(key);
    out.push(l.trim());
  }
  return out.filter((l) => !COVERED_BY.some(([it, by]) => it.test(l) && out.some((o) => o !== l && by.test(o))));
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
  const kasseName = entry?.name || typedName;

  const tasks: string[] = Array.isArray(dw.workTasks) ? dw.workTasks.map(String) : [];
  const conversion: KassenantragFacts["conversion"] =
    tasks.includes("remove_tub") || workLines.some((l) => /badewanne/i.test(l) && /entfern/i.test(l)) ? "bathtub"
    : tasks.includes("remove_showertub") || workLines.some((l) => /duschwanne/i.test(l) && /entfern/i.test(l)) ? "shower"
    : null;
  const trayChosen = !!str(dw.chosenTrayProductId) && dw.trayEnabled !== false;
  const entryAfterCm = trayChosen ? trayHeightCm(dw) : null;
  const before = ka ? looseNumber(ka.entryBeforeCm) : 0;
  const entryBeforeCm = before > 0 && before < 200 ? before : null;
  const lines = [...workLines, ...materialLines];
  const added = ADDED.filter(([, re]) => lines.some((l) => re.test(l))).map(([label]) => label);
  if (seatInOffer(p)) added.splice(added[0] === "Haltegriff" ? 1 : 0, 0, "Duschsitz");

  const hard = ka && Array.isArray(ka.hard) ? [...new Set(ka.hard.map(str).filter(Boolean))] : [];
  const helperValues: string[] = KASSENANTRAG_HELPERS.map((h) => h.value);
  const helper = (ka && helperValues.includes(str(ka.helper)) ? str(ka.helper) : "") as KassenantragFacts["helper"];
  const existingValues: string[] = KASSENANTRAG_EXISTING.map((e) => e.value).filter((v) => v !== "nichts");
  const rawExisting: string[] = ka && Array.isArray(ka.existing) ? ka.existing.map(str) : [];
  const existing = existingValues.filter((v) => rawExisting.includes(v)) as KassenantragFacts["existing"];
  const existingAnswered = rawExisting.some((v) => v === "nichts" || existingValues.includes(v));
  const showerExists = hasExistingShower(existing);
  const showerWhy = showerExists && ka && Array.isArray(ka.showerWhy) ? [...new Set(ka.showerWhy.map(str).filter(Boolean))] : [];
  const showerCm = showerWhy.includes(SHOWER_WHY_ENTRY) ? looseNumber(ka?.showerEntryCm) : 0;
  const showerEntryCm = showerCm > 0 && showerCm < 200 ? showerCm : null;
  const yesNo = (v: unknown): boolean | null => (str(v) === "ja" ? true : str(v) === "nein" ? false : null);
  const carerStrained = helper === "angehoerige" || helper === "pflegedienst" ? yesNo(ka?.carerStrained) : null;
  const upgradePending = yesNo(ka?.upgradePending);
  const files = ka && Array.isArray(ka.files) ? ka.files.filter((f: any) => f && str(f.id)).map((f: any) => ({ id: str(f.id), name: str(f.name) })) : [];
  const consent = ka?.consent === true;

  const customer = {
    salutation: str(kd.salutation), firstName: str(kd.firstName), lastName: str(kd.lastName),
    // the step's own field first, then the AH name of it, then what was typed on the signed Vollmacht / Abtretung
    birthDate: formatBirthDate(firstOf(kd.kk_geburtsdatum, kd.ah_geburtsdatum, sg.geburtsdatum)),
    insuranceNumber: formatKvnr(firstOf(kd.kk_versichertennr, kd.ah_versichertenr, sg.kk_versichertennr)),
    street: str(kd.street), postalCode: str(kd.postalCode ?? kd.zip), city: str(kd.city),
  };
  const pflegegrad = firstOf(kd.pflegegrad, sg.pflegegrad);
  const wohnsituation = str(kd.wohnsituation), landlord = str(kd.vermieterGenehmigung);
  const secondPerson = !!kd.twoPersons && kd.twoPersons !== "false";

  const gaps: string[] = [];
  if (!customer.insuranceNumber) gaps.push("Versichertennummer");
  if (!customer.birthDate) gaps.push("Geburtsdatum");
  if (!typedName) gaps.push("Pflegekasse");
  else if (!entry) gaps.push("Pflegekasse nicht in der Liste");
  if (!entry && !typedAddress) gaps.push("Anschrift der Pflegekasse");
  if (!pflegegrad) gaps.push("Pflegegrad");
  if (!wohnsituation) gaps.push("Wohnsituation");
  else if (wohnsituation === "Miete" && landlord !== "Ja") gaps.push("Zustimmung des Vermieters");
  if (!workLines.length) gaps.push("Leistungen des Angebots (bitte aus dem Angebot übernehmen)");
  if (!trayChosen) gaps.push("Duschwanne nicht gewählt");
  else if (entryAfterCm === null) gaps.push("Einstiegshöhe danach (Duschwanne ohne Höhenangabe)");
  if (entryBeforeCm === null) gaps.push("Einstiegshöhe heute");
  if (!hard.length) gaps.push("Angaben, was schwerfällt");
  if (!helper) gaps.push("Angabe, wer heute hilft");
  if (!existingAnswered) gaps.push("Angabe, was schon vorhanden ist");
  if (showerExists && !showerWhy.length) gaps.push("Begründung, warum die vorhandene Dusche nicht ausreicht");
  if (!files.length) gaps.push("Foto vom Bad");
  // no gap for a missing consent tick (owner 2026-12-03): the tick left the step, the signed Vollmacht covers the application

  return {
    offerNumber: input.offerNumber,
    customer,
    kasse: { typedName, typedAddress, entry, name: kasseName, letterAddress: kasseLetterAddress(entry, typedName, typedAddress) },
    pflegegrad,
    secondPerson,
    partnerName: secondPerson ? [str(kd.partnerFirstName), str(kd.partnerLastName)].filter(Boolean).join(" ") : "",
    wohnsituation, landlord, workLines, conversion, trayChosen, entryBeforeCm, entryAfterCm, added,
    cardOn: ka?.on === true, hard, helper, existing, showerWhy, showerEntryCm, carerStrained, upgradePending, consent, files, gaps,
  };
}

// ---------------- the reason ----------------
/**
 * Every gendered word of the letter, the reason and the evidence sheet, from ONE place: the
 * salutation of the insured person — person 1 of the offer (Kundendaten `salutation`, the person
 * whose name, birth date and Versichertennummer the letter carries; person 2 of a two-person offer
 * gets no letter of its own here, see taskDescription).
 *  Herr → „unseres Kunden“, „der Versicherte“, „er“, „die Vollmacht des Versicherten“
 *  Frau → „unserer Kundin“, „die Versicherte“, „sie“, „die Vollmacht der Versicherten“
 *  anything else (Familie, empty) → neutral: „der versicherten Person“, „die versicherte Person“, „sie“
 */
export interface Person {
  nom: string; dat: string; acc: string; he: string; him: string; it: string; Nom: string;
  /** after „im Auftrag“ (genitive, with the noun): „unseres Kunden“ / „unserer Kundin“ / „der versicherten Person“ */
  client: string;
  /** genitive of the insured: „des Versicherten“ / „der Versicherten“ / „der versicherten Person“ */
  gen: string;
}
export type Gender = "m" | "f" | "n";
export const genderOf = (salutation: string): Gender => (/^\s*herr/i.test(salutation) ? "m" : /^\s*frau/i.test(salutation) ? "f" : "n");
export function personOf(salutation: string): Person {
  const g = genderOf(salutation);
  if (g === "m") return { nom: "der Versicherte", dat: "den Versicherten", acc: "den Versicherten", he: "er", him: "ihm", it: "ihn", Nom: "Der Versicherte", client: "unseres Kunden", gen: "des Versicherten" };
  if (g === "f") return { nom: "die Versicherte", dat: "die Versicherte", acc: "die Versicherte", he: "sie", him: "ihr", it: "sie", Nom: "Die Versicherte", client: "unserer Kundin", gen: "der Versicherten" };
  return { nom: "die versicherte Person", dat: "die versicherte Person", acc: "die versicherte Person", he: "sie", him: "ihr", it: "sie", Nom: "Die versicherte Person", client: "der versicherten Person", gen: "der versicherten Person" };
}

/** „bodengleich“ only up to this entry height after the work (cm); above it the shower is „flach“ (owner 2026-12-03) */
export const LEVEL_ENTRY_MAX_CM = 2;
/** the new shower in the reason: „bodengleichen“ when the entry after is known and ≤ LEVEL_ENTRY_MAX_CM, else „flachen“ */
export const showerAdjective = (entryAfterCm: number | null) => (entryAfterCm !== null && entryAfterCm <= LEVEL_ENTRY_MAX_CM ? "bodengleichen" : "flachen");
const cm = (n: number) => `ca. ${String(n).replace(".", ",")} cm`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const MODERNISATION_SENTENCE = "Es handelt sich nicht um eine Modernisierung, sondern um eine Anpassung des Wohnumfeldes an die pflegebedingten Einschränkungen.";
export const LEVEL_SHOWER_MARKER = "[BITTE ERGÄNZEN: warum]";

/** the clause of each fixed „Warum reicht die vorhandene Dusche nicht aus?“ chip (subject: the shower, feminine) */
const SHOWER_WHY_CLAUSE: Record<string, (entryCm: number | null) => string> = {
  "Einstieg zu hoch": (n) => (n !== null ? `der Einstieg ist mit ${cm(n)} zu hoch` : "der Einstieg ist zu hoch"),
  "Zu eng für Hilfe oder Sitz": () => "sie ist zu eng für eine helfende Person oder einen Duschsitz",
  "Kein sicheres Sitzen möglich": () => "ein sicheres Sitzen ist darin nicht möglich",
  "Rutschig / kein fester Halt": () => "der Boden ist rutschig und bietet keinen festen Halt",
  "Tür oder Vorhang hindert beim Einsteigen": () => "die Duschtür oder der Vorhang behindert das Einsteigen",
};
/** „a, b und c“ */
const andList = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} und ${xs[xs.length - 1]}` : xs[0] ?? "");
const quoted = (xs: string[]) => andList(xs.map((x) => `„${x}“`));

/**
 * The aim in the Kassen's own words (owner 2026-12-03: one of three purposes suffices — 1. care at
 * home made possible at all, 2. overburdening prevented / care considerably eased, 3. dependence on
 * personal help reduced / a largely independent life restored). Follows ONLY from „Wer hilft?“ and
 * „belastend?“; nothing answered → both aims named as aims, no fact claimed.
 */
export function purposeSentence(f: KassenantragFacts): string {
  if (f.helper === "niemand") return "Die Maßnahme verringert die Abhängigkeit von personeller Hilfe und stellt eine möglichst selbstständige Lebensführung wieder her.";
  if (f.helper === "angehoerige" || f.helper === "pflegedienst") {
    return f.carerStrained === true
      ? `Die Maßnahme verhindert eine Überforderung ${f.helper === "angehoerige" ? "der Pflegeperson" : "der Pflegekräfte"} und erleichtert die häusliche Pflege erheblich.`
      : "Die Maßnahme erleichtert die häusliche Pflege erheblich.";
  }
  return "Ziel der Maßnahme ist, die häusliche Pflege erheblich zu erleichtern, die Abhängigkeit von personeller Hilfe zu verringern und eine möglichst selbstständige Lebensführung wiederherzustellen.";
}
/** „Ziel der Maßnahme“ in the letter's list — the same purpose as the reason */
export function aimText(f: KassenantragFacts): string {
  if (f.helper === "niemand") return "die Abhängigkeit von personeller Hilfe wird verringert und eine möglichst selbstständige Lebensführung wiederhergestellt";
  if ((f.helper === "angehoerige" || f.helper === "pflegedienst") && f.carerStrained === true)
    return `eine Überforderung ${f.helper === "angehoerige" ? "der Pflegeperson" : "der Pflegekräfte"} wird verhindert und die häusliche Pflege erheblich erleichtert`;
  if (f.helper) return AIM_TEXT;
  return `${AIM_TEXT} und eine möglichst selbstständige Lebensführung wiederhergestellt`;
}

/**
 * The reason, built ONLY from what the rep entered and what the offer holds (owner 2026-12-03 —
 * replaces the stock paragraph the Kassen rejected). Order, each sentence only when its fact exists:
 *  1. Ist-Zustand: what is in the bath today (from the work items) and its entry height; aids that
 *     exist; an existing shower: why it is not sufficient (chips, own points, cm) — or, without a
 *     reason, the marker for the office (never an invented reason)
 *  2. what is hard (the chips of „Was fällt schwer?“)
 *  3. care situation: Pflegegrad, pending upgrade, who helps, strain on the helper
 *  4. purpose (purposeSentence)
 *  5. what the measure changes: the conversion with the added items, entry before → after
 *  6. the sentence that separates the measure from a modernisation
 * `individual` = 1–5, `text` = individual + the modernisation sentence.
 */
export function reasonText(f: KassenantragFacts): { individual: string; text: string } {
  const P = personOf(f.customer.salutation);
  const parts: string[] = [];

  // 1. Ist-Zustand
  const level = f.existing.includes("ebenerdige-dusche"), stepped = f.existing.includes("dusche");
  const fixture = f.conversion === "bathtub" ? "eine Badewanne"
    : f.conversion === "shower" ? (level && !stepped ? "eine ebenerdige Dusche" : "eine Dusche mit Duschwanne") : "";
  const height = f.entryBeforeCm !== null ? cm(f.entryBeforeCm) : "";
  if (fixture) parts.push(`Im Bad befindet sich heute ${fixture}${height ? `; die Einstiegshöhe beträgt ${height}` : ""}.`);
  else if (height) parts.push(`Die Einstiegshöhe beträgt heute ${height}.`);
  const aids = [f.existing.includes("haltegriffe") ? "Haltegriffe" : "", f.existing.includes("wannenlift") ? "ein Wannenlift" : ""].filter(Boolean);
  if (aids.length === 2) parts.push("Vorhanden sind bereits Haltegriffe und ein Wannenlift; diese Hilfen reichen nicht mehr aus.");
  else if (aids[0] === "Haltegriffe") parts.push("Vorhanden sind bereits Haltegriffe; sie reichen nicht mehr aus.");
  else if (aids[0]) parts.push("Vorhanden ist bereits ein Wannenlift; er reicht nicht mehr aus.");
  if (level || stepped) {
    if (!f.showerWhy.length) parts.push(`Die vorhandene Dusche kann in ihrem jetzigen Zustand nicht sicher genutzt werden; ${LEVEL_SHOWER_MARKER}`);
    else {
      // the shower just named as today's fixture is „diese Dusche“
      const subject = f.conversion === "shower" ? "Diese Dusche" : level && !stepped ? "Die vorhandene ebenerdige Dusche" : stepped && !level ? "Die vorhandene Dusche mit Duschwanne" : "Die vorhandene Dusche";
      const clauses = f.showerWhy.filter((w) => SHOWER_WHY_CLAUSE[w]).map((w) => SHOWER_WHY_CLAUSE[w]!(f.showerEntryCm));
      const own = f.showerWhy.filter((w) => !SHOWER_WHY_CLAUSE[w]);
      parts.push(clauses.length ? `${subject} reicht nicht aus: ${cap(andList(clauses))}.` : `${subject} reicht nicht aus.`);
      if (own.length) parts.push(`${own.length > 1 ? "Als weitere Gründe wurden" : clauses.length ? "Als weiterer Grund wurde" : "Als Grund wurde"} angegeben: ${quoted(own)}.`);
    }
  }

  // 2. what is hard
  const tub = f.conversion === "shower" ? "Duschwanne" : f.conversion === "bathtub" ? "Badewanne" : "Wanne";
  const h = new Set(f.hard);
  const problems: string[] = [];
  const inn = h.has("In die Wanne einsteigen"), out = h.has("Aus der Wanne aussteigen");
  if (inn && out) problems.push(`der Ein- und Ausstieg in die bzw. aus der vorhandenen ${tub} ist für ${P.dat} nicht mehr sicher möglich`);
  else if (inn) problems.push(`der Einstieg in die vorhandene ${tub} ist für ${P.dat} nicht mehr sicher möglich`);
  else if (out) problems.push(`das Aussteigen aus der ${tub} ist für ${P.dat} nur noch mit großer Mühe und Sturzgefahr möglich`);
  const FIXED: Record<string, string> = {
    "Sicher stehen beim Duschen": `beim Duschen kann ${P.he} nicht mehr sicher stehen`,
    "Hinsetzen / Aufstehen": `das Hinsetzen und Aufstehen im Bad fällt ${P.him} schwer`,
    "Sturz oder Beinahe-Sturz im Bad": "im Bad kam es bereits zu einem Sturz bzw. Beinahe-Sturz",
    "Angst vor dem Ausrutschen": `aus Angst vor dem Ausrutschen nutzt ${P.he} das Bad nur noch eingeschränkt`,
    "Pflegeperson muss beim Waschen helfen": `beim Waschen ist ${P.he} auf die Hilfe einer Pflegeperson angewiesen`,
    "Rollator / Rollstuhl passt nicht": "mit Rollator bzw. Rollstuhl ist der Duschbereich nicht erreichbar",
    "Toilette zu niedrig": `die Toilette ist für ${P.it} zu niedrig`,
  };
  const own: string[] = [];
  for (const t of f.hard) {
    if (t === "In die Wanne einsteigen" || t === "Aus der Wanne aussteigen") continue;
    if (FIXED[t]) problems.push(FIXED[t]!);
    else own.push(`„${t}“`);
  }
  if (own.length) problems.push(`zudem bereitet ${P.him} Folgendes Schwierigkeiten: ${own.join(", ")}`);
  if (problems.length) parts.push(cap(problems.join("; ")) + ".");

  // 3. care situation
  const grad = f.pflegegrad.trim();
  if (/^[1-5]$/.test(grad)) parts.push(`${P.Nom} ist in Pflegegrad ${grad} eingestuft.`);
  else if (/^beantragt$/i.test(grad)) parts.push("Ein Pflegegrad ist beantragt.");
  if (f.upgradePending === true && !/^beantragt$/i.test(grad)) parts.push("Eine Höherstufung des Pflegegrads ist beantragt.");
  if (f.helper === "angehoerige") parts.push(`Beim Waschen ist ${P.nom} heute auf die Hilfe von Angehörigen angewiesen.`);
  if (f.helper === "pflegedienst") parts.push(`Beim Waschen ist ${P.nom} heute auf die Hilfe eines Pflegedienstes angewiesen.`);
  if (f.helper === "niemand") parts.push(`${P.Nom} wäscht sich bislang ohne fremde Hilfe.`);
  if (f.carerStrained === true) parts.push(`Die Hilfe im Bad ist für ${f.helper === "angehoerige" ? "die Angehörigen" : "die Pflegekräfte"} körperlich belastend.`);

  // 4. purpose
  parts.push(purposeSentence(f));

  // 5. what the measure changes
  const shower = `eine ${showerAdjective(f.entryAfterCm).replace(/n$/, "")} Dusche`;
  const withItems = f.added.length ? ` mit ${andList(f.added)}` : "";
  if (f.conversion === "bathtub") parts.push(`Dazu wird die Badewanne durch ${shower}${withItems} ersetzt.`);
  else if (f.conversion === "shower") parts.push(`Dazu wird die vorhandene Dusche durch ${shower}${withItems} ersetzt.`);
  else if (f.trayChosen) parts.push(`Dazu wird ${shower}${withItems} eingebaut.`);
  else if (f.added.length) parts.push(`Dazu wird das Bad${withItems} ausgestattet.`);
  if (f.entryBeforeCm !== null && f.entryAfterCm !== null) parts.push(`Die Einstiegshöhe sinkt dabei von ${cm(f.entryBeforeCm)} auf ${cm(f.entryAfterCm)}.`);
  else if (f.entryAfterCm !== null) parts.push(`Die Einstiegshöhe beträgt danach nur noch ${cm(f.entryAfterCm)}.`);

  const individual = parts.join(" ");
  return { individual, text: [individual, MODERNISATION_SENTENCE].filter(Boolean).join(" ") };
}

// ---------------- the letter text (also the mail body) ----------------
const wohnText = (f: KassenantragFacts) =>
  f.wohnsituation === "Eigentum" ? "Eigentum"
  : f.wohnsituation === "Miete" ? (f.landlord === "Ja" ? "Mietwohnung – Zustimmung des Vermieters liegt vor" : "Mietwohnung – Zustimmung des Vermieters wird nachgereicht")
  : f.wohnsituation || "[keine Angabe]";
export const nameLastFirst = (f: KassenantragFacts) => [f.customer.lastName, f.customer.firstName].filter(Boolean).join(", ") || "[Name fehlt]";
const or = (v: string, missing: string) => v || `[${missing} fehlt]`;

export interface LetterParts { subject: string; insuredLine: string; addressLine: string; paragraphs: string[] }
export const LETTER_SUBJECT = "Antrag auf Zuschuss für wohnumfeldverbessernde Maßnahmen gemäß § 40 Abs. 4 SGB XI";
export const AIM_TEXT = "die häusliche Pflege wird erheblich erleichtert";

/** „Im Anhang übersenden wir Ihnen:“ — the Nachweisblatt is part of every Antragsmappe (letter.ts mappeHtml) */
export function attachmentList(f: KassenantragFacts, a: { evidenceSheet: boolean } = { evidenceSheet: true }): string[] {
  const P = personOf(f.customer.salutation);
  return [
    `die Vollmacht ${P.gen}`,
    "das Angebot zu den geplanten wohnumfeldverbessernden Maßnahmen",
    "die Abtretungserklärung",
    ...(a.evidenceSheet ? ["das Nachweisblatt (Einstieg vorher / nachher, Begründung)"] : []),
  ];
}

export function letterParts(f: KassenantragFacts, signerName: string, companyName: string): LetterParts {
  const c = f.customer;
  const P = personOf(c.salutation);
  const r = reasonText(f);
  const paragraphs = [
    "Sehr geehrte Damen und Herren,",
    `wir wenden uns im Auftrag ${P.client} ${nameLastFirst(f)}, geb. ${or(c.birthDate, "Geburtsdatum")}, versichert bei Ihnen unter der Versichertennummer ${or(c.insuranceNumber, "Versichertennummer")}, an Sie.\n` +
      "Uns liegt eine Vollmacht vor, die uns berechtigt, diesen Antrag stellvertretend einzureichen und die gesamte Korrespondenz mit Ihnen zu führen.",
    "Hiermit beantragen wir den Zuschuss für wohnumfeldverbessernde Maßnahmen gemäß § 40 Abs. 4 SGB XI. Die geplante Maßnahme dient der Anpassung des häuslichen Wohnumfeldes, um die selbstständige Lebensführung zu erleichtern und die häusliche Pflege nachhaltig zu unterstützen.",
    `Geplante Maßnahmen (Angebot ${f.offerNumber}):\n` + (f.workLines.length ? f.workLines.map((l) => `- ${l}`).join("\n") : "- [bitte aus dem Angebot übernehmen]"),
    `Begründung:\n${r.text}`,
    "Angaben zur Wohnsituation:\n" +
      `- Wohnsituation: ${wohnText(f)}\n` +
      `- Weitere pflegebedürftige Personen, die das Bad nutzen: ${f.secondPerson ? "1" : "keine"}\n` +
      `- Ziel der Maßnahme: ${aimText(f)}`,
    "Im Anhang übersenden wir Ihnen:\n" + attachmentList(f).map((x) => `- ${x}`).join("\n"),
    "Wir bitten um Prüfung und Bewilligung des Zuschusses sowie um eine schriftliche Rückmeldung über das weitere Vorgehen. Für Rückfragen oder ergänzende Unterlagen stehen wir Ihnen jederzeit gerne zur Verfügung.",
    `Mit freundlichen Grüßen\n${companyName}\nService & Vertrieb\ni. A. ${signerName || "[Name fehlt]"}`,
  ];
  return {
    subject: LETTER_SUBJECT,
    insuredLine: `${{ m: "Versicherter", f: "Versicherte", n: "Versicherte Person" }[genderOf(c.salutation)]}: ${nameLastFirst(f)} · geb. ${or(c.birthDate, "Geburtsdatum")} · Vers.-Nr. ${or(c.insuranceNumber, "Versichertennummer")} · Pflegegrad ${or(f.pflegegrad, "Pflegegrad")}`,
    addressLine: [c.street, [c.postalCode, c.city].filter(Boolean).join(" ")].filter(Boolean).join(", "),
    paragraphs,
  };
}
export const letterText = (f: KassenantragFacts, signerName: string, companyName: string) => letterParts(f, signerName, companyName).paragraphs.join("\n\n");

/** subject short on purpose (a Kasse's mailbox sorts by it); body = the letter text */
export function mailDraft(f: KassenantragFacts, opts: { signerName?: string; companyName?: string } = {}): { subject: string; body: string } {
  const name = [f.customer.lastName, f.customer.firstName].filter(Boolean).join(" ");
  return {
    subject: `Wohnumfeldverbesserung – ${name} – KVNR: ${f.customer.insuranceNumber || "(fehlt)"}`,
    body: letterText(f, opts.signerName ?? "", opts.companyName ?? "EmC2"),
  };
}

// ---------------- the office: comment, task, deadline ----------------
export const gapsSentence = (gaps: string[]) => (gaps.length ? `Es fehlt: ${gaps.join(", ")}.` : "Vollständig.");
export const kasseLabel = (f: KassenantragFacts) => f.kasse.name || "Pflegekasse";

export function timelineComment(f: KassenantragFacts): string {
  return `Konfigurator: Unterlagen für den Antrag an die ${kasseLabel(f)} liegen bereit (${f.offerNumber}). ${gapsSentence(f.gaps)} ` +
    "Der Antrag wurde NICHT an die Kasse gesendet – das Büro prüft und versendet.";
}
export const taskTitle = (f: KassenantragFacts) =>
  `Antrag Pflegekasse: ${[f.customer.lastName, f.customer.firstName].filter(Boolean).join(" ") || "Kunde"} (${kasseLabel(f)}) – ${f.offerNumber}`;

export function taskDescription(f: KassenantragFacts, a: { trigger: "signing" | "stage"; magicplanLink: string; signerName: string; companyName: string }): string {
  const k = f.kasse.entry;
  const how = k
    ? [
        `Versand: ${k.channel === "mail" ? "per E-Mail" : k.channel === "post" ? "per Post" : "per E-Mail und per Post"}`,
        ...(k.email && k.channel !== "post" ? [`E-Mail: ${k.email}`] : []),
        `Anschrift: ${f.kasse.letterAddress.join(", ")}`,
        `Formular der Kasse: ${k.form === "formlos" ? "formlos (Anschreiben genügt)" : k.form || "keines bekannt"}`,
      ]
    : [`Kasse „${f.kasse.typedName || "(keine Angabe)"}“ ist nicht in der Liste, bitte Anschrift prüfen.`, ...(f.kasse.letterAddress.length ? [`Anschrift laut Angebot: ${f.kasse.letterAddress.join(", ")}`] : [])];
  const mail = mailDraft(f, { signerName: a.signerName, companyName: a.companyName });
  return [
    "Unterlagen für den Antrag auf Zuschuss (§ 40 Abs. 4 SGB XI). Die Antragsmappe (Anschreiben + Nachweisblatt) liegt als PDF in der Zeitleiste des Auftrags.",
    "Der Antrag wurde NICHT an die Kasse gesendet – bitte prüfen, ergänzen und versenden.",
    "",
    `Stand: ${gapsSentence(f.gaps)}`,
    ...(f.secondPerson ? [`Zweite Person mit Pflegegrad: ${f.partnerName || "(Name fehlt)"} – eigener Antrag nötig, nicht im Paket enthalten.`] : []),
    ...(a.trigger === "stage" ? ["", `Unterschrift kam nicht über den Konfigurator. Verwendet wurde das neueste Badumbau-Angebot ${f.offerNumber} – bitte prüfen, ob es das unterschriebene ist.`] : []),
    "",
    `So möchte die ${kasseLabel(f)} den Antrag:`,
    ...how,
    "",
    `Bestandsplan (magicplan): ${a.magicplanLink || "folgt nach der Synchronisierung (Feld „MagicPlan Link“ im Auftrag)"}`,
    `Unterschriebene Unterlagen: ${a.trigger === "signing" ? "in der Notiz „Alle Dokumente unterschrieben“ in der Zeitleiste des Auftrags" : "der Scan im Auftrag"}`,
    "",
    `Betreff zum Kopieren: ${mail.subject}`,
    "",
    "Text zum Kopieren:",
    mail.body,
  ].join("\n");
}

/** the next working day (Mon–Fri; holidays ignored) at 17:00 Europe/Berlin, ISO with the Berlin offset */
export function nextBusinessDeadline(now: Date): string {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  const day = new Date(Date.UTC(y, m - 1, d, 12));
  do day.setUTCDate(day.getUTCDate() + 1); while ([0, 6].includes(day.getUTCDay()));
  // the Berlin offset on that day at 17:00 (15:00 UTC is 16:00 or 17:00 Berlin — same day, same offset)
  const probe = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 15));
  const off = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", timeZoneName: "longOffset" }).formatToParts(probe).find((x) => x.type === "timeZoneName")?.value ?? "GMT+01:00";
  const offset = /GMT([+-]\d{2}:\d{2})/.exec(off)?.[1] ?? "+00:00";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}T17:00:00${offset}`;
}
