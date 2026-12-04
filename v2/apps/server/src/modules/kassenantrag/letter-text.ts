// Kassenantrag — the letter's text (also the mail body). Two modes (owner 2026-12-04):
//  - „informal“ (Kasse without its own form, or unknown): the letter IS the application
//  - „form“ (the Kasse has its own form, pflegekassen.ts `hasForm`): a „Situationsbeschreibung“
//    attached to the filled form — it describes and reasons, it does not apply a second time
// The letter carries no marker: a missing fact drops its sentence (the office reads the gaps).
import type { KassenantragFacts } from "./facts.js";
import { personOf } from "./person.js";
import { aimText, reasonText } from "./reason.js";
import {
  LAW_40_4, MEDICAL_SERVICE_SENTENCE, RECEIPT_AND_DEADLINE_SENTENCE, attachmentList, coUserSentences, ownershipSentences, subjectLine, urgencySentences, type AttachmentInput,
} from "./sentences.js";

/** what the letter needs besides the facts */
export interface LetterContext extends AttachmentInput { companyName: string }
export interface LetterParts { subject: string; insuredLine: string; addressLine: string; paragraphs: string[] }

/** „Nachname, Vorname“ — "" when both are unknown */
export const nameLastFirst = (f: KassenantragFacts) => [f.customer.lastName, f.customer.firstName].filter(Boolean).join(", ");

/** „unserer Kundin Muster, Erika, geb. 03.02.1940, versichert bei Ihnen unter der Versichertennummer A123456789,“ —
 *  each part only when known; the apposition is closed by a comma */
function onBehalfOf(f: KassenantragFacts): string {
  const c = f.customer;
  const parts = [nameLastFirst(f), c.birthDate && `geb. ${c.birthDate}`, c.insuranceNumber && `versichert bei Ihnen unter der Versichertennummer ${c.insuranceNumber}`].filter(Boolean);
  return [personOf(c.salutation).client, parts.length ? `${parts.join(", ")},` : ""].filter(Boolean).join(" ");
}

/** the line under the subject: „Versicherte: Muster, Erika · geb. … · Vers.-Nr. … · Pflegegrad …“ — unknown parts left out */
function insuredLine(f: KassenantragFacts): string {
  const c = f.customer;
  const parts = [nameLastFirst(f), c.birthDate && `geb. ${c.birthDate}`, c.insuranceNumber && `Vers.-Nr. ${c.insuranceNumber}`, f.pflegegrad && `Pflegegrad ${f.pflegegrad}`].filter(Boolean);
  return parts.length ? `${personOf(c.salutation).label}: ${parts.join(" · ")}` : "";
}

const VOLLMACHT_SENTENCE = "Uns liegt eine Vollmacht vor, die uns berechtigt, diesen Antrag stellvertretend einzureichen und die gesamte Korrespondenz mit Ihnen zu führen.";
const QUESTIONS_SENTENCE = "Für Rückfragen oder ergänzende Unterlagen stehen wir Ihnen jederzeit gerne zur Verfügung.";

/** the opening: who we write for and what this document is */
function openingParagraphs(f: KassenantragFacts): string[] {
  const who = onBehalfOf(f);
  if (f.kasse.mode === "form") {
    return [
      `im Auftrag ${who} übersenden wir Ihnen das ausgefüllte Antragsformular auf Zuschuss für wohnumfeldverbessernde Maßnahmen (${LAW_40_4}). Diese Situationsbeschreibung ist eine Anlage zum Formular; sie beschreibt die Lage im Bad und begründet die geplante Maßnahme.\n${VOLLMACHT_SENTENCE}`,
    ];
  }
  return [
    `wir wenden uns im Auftrag ${who} an Sie.\n${VOLLMACHT_SENTENCE}`,
    `Hiermit beantragen wir den Zuschuss für wohnumfeldverbessernde Maßnahmen gemäß ${LAW_40_4}. Die geplante Maßnahme dient der Anpassung des häuslichen Wohnumfeldes, um die selbstständige Lebensführung zu erleichtern und die häusliche Pflege nachhaltig zu unterstützen.`,
  ];
}

/** „Geplante Maßnahmen“ — only when the offer's lines were read */
const measuresParagraphs = (f: KassenantragFacts): string[] =>
  f.workLines.length ? [`Geplante Maßnahmen (Angebot ${f.offerNumber}):\n${f.workLines.map((l) => `- ${l}`).join("\n")}`] : [];

/** living situation and aim, as a list of what is known */
function livingParagraph(f: KassenantragFacts): string {
  const items = [...ownershipSentences(f), ...coUserSentences(f), `Ziel der Maßnahme: ${aimText(f)}.`];
  return `Angaben zur Wohnsituation:\n${items.map((x) => `- ${x}`).join("\n")}`;
}

/** what we ask of the Kasse: approval (informal only), urgency (with a fall risk), MD on site, receipt and deadlines */
function requestParagraph(f: KassenantragFacts): string {
  return [
    ...(f.kasse.mode === "informal" ? ["Wir bitten um Prüfung und Bewilligung des Zuschusses."] : []),
    ...urgencySentences(f), MEDICAL_SERVICE_SENTENCE, RECEIPT_AND_DEADLINE_SENTENCE, QUESTIONS_SENTENCE,
  ].join(" ");
}

export function letterParts(f: KassenantragFacts, ctx: LetterContext): LetterParts {
  const c = f.customer;
  const paragraphs = [
    "Sehr geehrte Damen und Herren,",
    ...openingParagraphs(f),
    ...measuresParagraphs(f),
    `${f.kasse.mode === "form" ? "Situation und Begründung" : "Begründung"}:\n${reasonText(f).text}`,
    livingParagraph(f),
    `Im Anhang übersenden wir Ihnen:\n${attachmentList(f, ctx).map((x) => `- ${x}`).join("\n")}`,
    requestParagraph(f),
    ["Mit freundlichen Grüßen", ctx.companyName, "Service & Vertrieb", ...(f.signerName ? [`i. A. ${f.signerName}`] : [])].join("\n"),
  ];
  return {
    subject: subjectLine(f),
    insuredLine: insuredLine(f),
    addressLine: [c.street, [c.postalCode, c.city].filter(Boolean).join(" ")].filter(Boolean).join(", "),
    paragraphs,
  };
}
export const letterText = (f: KassenantragFacts, ctx: LetterContext) => letterParts(f, ctx).paragraphs.join("\n\n");

/** the mail to the Kasse: the letter's subject (one line, with the Versichertennummer) and its text */
export const mailDraft = (f: KassenantragFacts, ctx: LetterContext): { subject: string; body: string } => ({ subject: subjectLine(f), body: letterText(f, ctx) });
