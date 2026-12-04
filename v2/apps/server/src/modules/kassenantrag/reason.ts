// Kassenantrag — the reason („Begründung“), built ONLY from what the rep entered and what the offer
// holds (owner 2026-12-03 — replaces the stock paragraph the Kassen rejected). No AI call, no marker:
// an unanswered question drops its sentence (owner 2026-12-04); the office reads the gaps in the task.
import { KASSENANTRAG_HELP_FREQUENCY, someoneHelps } from "@oc/domain";
import type { KassenantragFacts } from "./facts.js";
import { personOf, type Person } from "./person.js";
import { MODERNISATION_SENTENCE, singleMeasureSentences } from "./sentences.js";

/** „bodengleich“ only up to this entry height after the work (cm); above it the shower is „flach“ (owner 2026-12-03) */
export const LEVEL_ENTRY_MAX_CM = 2;
/** the new shower in the reason: „bodengleichen“ when the entry after is known and ≤ LEVEL_ENTRY_MAX_CM, else „flachen“ */
export const showerAdjective = (entryAfterCm: number | null) => (entryAfterCm !== null && entryAfterCm <= LEVEL_ENTRY_MAX_CM ? "bodengleichen" : "flachen");
export const cm = (n: number) => `ca. ${String(n).replace(".", ",")} cm`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** „a, b und c“ */
export const andList = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} und ${xs[xs.length - 1]}` : xs[0] ?? "");
const quoted = (xs: string[]) => andList(xs.map((x) => `„${x}“`));

/** the aim when the step says nothing about help (letter list „Ziel der Maßnahme“) */
export const AIM_TEXT = "die häusliche Pflege wird erheblich erleichtert";

/** the clause of each fixed „Warum reicht die vorhandene Dusche nicht aus?“ chip (subject: the shower, feminine). Never names a seat (owner 2026-12-04). */
const SHOWER_WHY_CLAUSE: Record<string, (entryCm: number | null) => string> = {
  "Einstieg zu hoch": (n) => (n !== null ? `der Einstieg ist mit ${cm(n)} zu hoch` : "der Einstieg ist zu hoch"),
  "Zu eng für Hilfe oder Sitz": () => "sie bietet zu wenig Platz für eine helfende Person und zum sicheren Sitzen",
  "Kein sicheres Sitzen möglich": () => "ein sicheres Sitzen ist darin nicht möglich",
  "Rutschig / kein fester Halt": () => "der Boden ist rutschig und bietet keinen festen Halt",
  "Tür oder Vorhang hindert beim Einsteigen": () => "die Duschtür oder der Vorhang behindert das Einsteigen",
};

/** the sentence of each fixed „Was fällt schwer?“ chip (entering / leaving the tub: hardSentences) */
const HARD_CLAUSE: Record<string, (P: Person) => string> = {
  "Sicher stehen beim Duschen": (P) => `beim Duschen kann ${P.he} nicht mehr sicher stehen`,
  "Hinsetzen / Aufstehen": (P) => `das Hinsetzen und Aufstehen im Bad fällt ${P.him} schwer`,
  "Sturz oder Beinahe-Sturz im Bad": () => "im Bad kam es bereits zu einem Sturz bzw. Beinahe-Sturz",
  "Angst vor dem Ausrutschen": (P) => `aus Angst vor dem Ausrutschen nutzt ${P.he} das Bad nur noch eingeschränkt`,
  "Pflegeperson muss beim Waschen helfen": (P) => `beim Waschen ist ${P.he} auf die Hilfe einer Pflegeperson angewiesen`,
  "Rollator / Rollstuhl passt nicht": () => "mit Rollator bzw. Rollstuhl ist der Duschbereich nicht erreichbar",
  "Toilette zu niedrig": (P) => `die Toilette ist für ${P.it} zu niedrig`,
};
const TUB_IN = "In die Wanne einsteigen", TUB_OUT = "Aus der Wanne aussteigen";

/**
 * The aim in the Kassen's own words (owner 2026-12-03: one of three purposes suffices — 1. care at
 * home made possible at all, 2. overburdening prevented / care considerably eased, 3. dependence on
 * personal help reduced / a largely independent life restored). Follows ONLY from „Wer hilft?“ and
 * „belastend?“; nothing answered → both aims named as aims, no fact claimed.
 */
export function purposeSentence(f: KassenantragFacts): string {
  if (f.helper === "niemand") return "Die Maßnahme verringert die Abhängigkeit von personeller Hilfe und stellt eine möglichst selbstständige Lebensführung wieder her.";
  if (someoneHelps(f.helper)) {
    return f.carerStrained === true
      ? `Die Maßnahme verhindert eine Überforderung ${carers(f)} und erleichtert die häusliche Pflege erheblich.`
      : "Die Maßnahme erleichtert die häusliche Pflege erheblich.";
  }
  return "Ziel der Maßnahme ist, die häusliche Pflege erheblich zu erleichtern, die Abhängigkeit von personeller Hilfe zu verringern und eine möglichst selbstständige Lebensführung wiederherzustellen.";
}
const carers = (f: KassenantragFacts) => (f.helper === "angehoerige" ? "der Pflegeperson" : "der Pflegekräfte");

/** „Ziel der Maßnahme“ in the letter — the same purpose as the reason */
export function aimText(f: KassenantragFacts): string {
  if (f.helper === "niemand") return "die Abhängigkeit von personeller Hilfe wird verringert und eine möglichst selbstständige Lebensführung wiederhergestellt";
  if (someoneHelps(f.helper) && f.carerStrained === true) return `eine Überforderung ${carers(f)} wird verhindert und die häusliche Pflege erheblich erleichtert`;
  if (f.helper) return AIM_TEXT;
  return `${AIM_TEXT} und eine möglichst selbstständige Lebensführung wiederhergestellt`;
}

/** 1. Ist-Zustand: what is in the bath today and its entry height (typed only), aids that exist, why an existing shower is not enough */
function todaySentences(f: KassenantragFacts): string[] {
  const out: string[] = [];
  const level = f.existing.includes("ebenerdige-dusche"), stepped = f.existing.includes("dusche");
  const fixture = f.conversion === "bathtub" ? "eine Badewanne"
    : f.conversion === "shower" ? (level && !stepped ? "eine ebenerdige Dusche" : "eine Dusche mit Duschwanne") : "";
  const height = f.entryBeforeCm !== null ? cm(f.entryBeforeCm) : "";
  if (fixture) out.push(`Im Bad befindet sich heute ${fixture}${height ? `; die Einstiegshöhe beträgt ${height}` : ""}.`);
  else if (height) out.push(`Die Einstiegshöhe beträgt heute ${height}.`);

  const grabs = f.existing.includes("haltegriffe"), lift = f.existing.includes("wannenlift");
  if (grabs && lift) out.push("Vorhanden sind bereits Haltegriffe und ein Wannenlift; diese Hilfen reichen nicht mehr aus.");
  else if (grabs) out.push("Vorhanden sind bereits Haltegriffe; sie reichen nicht mehr aus.");
  else if (lift) out.push("Vorhanden ist bereits ein Wannenlift; er reicht nicht mehr aus.");

  // an existing shower without a reason: no sentence (the office reads the gap in the task)
  if ((level || stepped) && f.showerWhy.length) {
    // the shower just named as today's fixture is „diese Dusche“
    const subject = f.conversion === "shower" ? "Diese Dusche" : level && !stepped ? "Die vorhandene ebenerdige Dusche" : stepped && !level ? "Die vorhandene Dusche mit Duschwanne" : "Die vorhandene Dusche";
    const clauses = f.showerWhy.filter((w) => SHOWER_WHY_CLAUSE[w]).map((w) => SHOWER_WHY_CLAUSE[w]!(f.showerEntryCm));
    const own = f.showerWhy.filter((w) => !SHOWER_WHY_CLAUSE[w]);
    out.push(clauses.length ? `${subject} reicht nicht aus: ${cap(andList(clauses))}.` : `${subject} reicht nicht aus.`);
    if (own.length) out.push(`${own.length > 1 ? "Als weitere Gründe wurden" : clauses.length ? "Als weiterer Grund wurde" : "Als Grund wurde"} angegeben: ${quoted(own)}.`);
  }
  return out;
}

/** 2. what is hard (the chips of „Was fällt schwer?“ and own points), one sentence */
function hardSentences(f: KassenantragFacts, P: Person): string[] {
  const tub = f.conversion === "shower" ? "Duschwanne" : f.conversion === "bathtub" ? "Badewanne" : "Wanne";
  const h = new Set(f.hard);
  const problems: string[] = [];
  if (h.has(TUB_IN) && h.has(TUB_OUT)) problems.push(`der Ein- und Ausstieg in die bzw. aus der vorhandenen ${tub} ist für ${P.dat} nicht mehr sicher möglich`);
  else if (h.has(TUB_IN)) problems.push(`der Einstieg in die vorhandene ${tub} ist für ${P.dat} nicht mehr sicher möglich`);
  else if (h.has(TUB_OUT)) problems.push(`das Aussteigen aus der ${tub} ist für ${P.dat} nur noch mit großer Mühe und Sturzgefahr möglich`);
  const own: string[] = [];
  for (const t of f.hard) {
    if (t === TUB_IN || t === TUB_OUT) continue;
    if (HARD_CLAUSE[t]) problems.push(HARD_CLAUSE[t]!(P));
    else own.push(`„${t}“`);
  }
  if (own.length) problems.push(`zudem bereitet ${P.him} Folgendes Schwierigkeiten: ${own.join(", ")}`);
  return problems.length ? [cap(problems.join("; ")) + "."] : [];
}

/** „täglich “ / „mehrmals pro Woche “ / "" — the frequency word in the care sentence */
const frequencyWord = (f: KassenantragFacts) => {
  const text = KASSENANTRAG_HELP_FREQUENCY.find((x) => x.value === f.helpFrequency)?.text;
  return text ? `${text} ` : "";
};

/** 3. care situation: Pflegegrad, pending upgrade, who helps and how often, strain on the helper */
function careSentences(f: KassenantragFacts, P: Person): string[] {
  const out: string[] = [];
  const grad = f.pflegegrad.trim();
  const applied = /^beantragt$/i.test(grad);
  if (/^[1-5]$/.test(grad)) out.push(`${P.Nom} ist in Pflegegrad ${grad} eingestuft.`);
  else if (applied) out.push("Ein Pflegegrad ist beantragt.");
  if (f.upgradePending === true && !applied) out.push("Eine Höherstufung des Pflegegrads ist beantragt.");
  if (f.helper === "angehoerige") out.push(`Beim Waschen ist ${P.nom} heute ${frequencyWord(f)}auf die Hilfe von Angehörigen angewiesen.`);
  if (f.helper === "pflegedienst") out.push(`Beim Waschen ist ${P.nom} heute ${frequencyWord(f)}auf die Hilfe eines Pflegedienstes angewiesen.`);
  if (f.helper === "niemand") out.push(`${P.Nom} wäscht sich bislang ohne fremde Hilfe.`);
  if (f.carerStrained === true) out.push(`Die Hilfe im Bad ist für ${f.helper === "angehoerige" ? "die Angehörigen" : "die Pflegekräfte"} körperlich belastend.`);
  return out;
}

/** 5. what the measure changes: the conversion with the added items, entry before → after */
function changeSentences(f: KassenantragFacts): string[] {
  const out: string[] = [];
  const shower = `eine ${showerAdjective(f.entryAfterCm).replace(/n$/, "")} Dusche`;
  const withItems = f.added.length ? ` mit ${andList(f.added)}` : "";
  if (f.conversion === "bathtub") out.push(`Dazu wird die Badewanne durch ${shower}${withItems} ersetzt.`);
  else if (f.conversion === "shower") out.push(`Dazu wird die vorhandene Dusche durch ${shower}${withItems} ersetzt.`);
  else if (f.trayChosen) out.push(`Dazu wird ${shower}${withItems} eingebaut.`);
  else if (f.added.length) out.push(`Dazu wird das Bad${withItems} ausgestattet.`);
  if (f.entryBeforeCm !== null && f.entryAfterCm !== null) out.push(`Die Einstiegshöhe sinkt dabei von ${cm(f.entryBeforeCm)} auf ${cm(f.entryAfterCm)}.`);
  else if (f.entryAfterCm !== null) out.push(`Die Einstiegshöhe beträgt danach nur noch ${cm(f.entryAfterCm)}.`);
  return out;
}

/**
 * The reason. Order, each sentence only when its fact exists:
 *  1. Ist-Zustand  2. what is hard  3. care situation  4. purpose  5. what the measure changes
 *  6. tub → shower only: one measure, the most economical solution (sentences.ts)
 *  7. the sentence that separates the measure from a modernisation
 * `individual` = 1–5, `text` = all.
 */
export function reasonText(f: KassenantragFacts): { individual: string; text: string } {
  const P = personOf(f.customer.salutation);
  const individual = [
    ...todaySentences(f), ...hardSentences(f, P), ...careSentences(f, P), purposeSentence(f), ...changeSentences(f),
  ].join(" ");
  return { individual, text: [individual, ...singleMeasureSentences(f), MODERNISATION_SENTENCE].filter(Boolean).join(" ") };
}
