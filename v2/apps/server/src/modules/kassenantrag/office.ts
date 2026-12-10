// Kassenantrag — the internal texts for the office (timeline comment, task) and the task's deadline.
// They carry what the letter leaves out: the gaps (facts.ts gapsOf) and how the Kasse wants it.
import { gapsOf, type KassenantragFacts } from "./facts.js";
import { mailDraft } from "./letter-text.js";
import { attachmentList, type AttachmentInput } from "./sentences.js";

export const gapsSentence = (gaps: string[]) => (gaps.length ? `Es fehlt: ${gaps.join(", ")}.` : "Vollständig.");
export const kasseLabel = (f: KassenantragFacts) => f.kasse.name || "Pflegekasse";
/** „Anlagen für die Kasse: a, b, c.“ — the same list as the letter's */
export const attachmentsSentence = (f: KassenantragFacts, a: AttachmentInput) => `Anlagen für die Kasse: ${attachmentList(f, a).join(", ")}.`;

/** one letter of the Mappe filing: its facts and what is attached to it */
export interface MappeLetter { f: KassenantragFacts; att: AttachmentInput }

/** „Person 2 (Max Muster)“ — the label of a letter when the offer has two (owner 2026-12-04) */
export const personLabel = (f: KassenantragFacts) => {
  const name = [f.customer.firstName, f.customer.lastName].filter(Boolean).join(" ");
  return `Person ${f.person}${name ? ` (${name})` : ""}`;
};

/**
 * The gaps of a filing: one letter → its gaps; two letters → the bathroom gaps once, then each
 * person's own gaps marked with the person (facts.ts gapsOf with its scope).
 */
export function combinedGaps(letters: KassenantragFacts[]): string[] {
  if (letters.length <= 1) return letters[0]?.gaps ?? [];
  return [...gapsOf(letters[0]!, "bath"), ...letters.flatMap((f) => gapsOf(f, "person").map((g) => `${personLabel(f)}: ${g}`))];
}

export function timelineComment(letters: MappeLetter[]): string {
  const [one] = letters;
  const gaps = gapsSentence(combinedGaps(letters.map((l) => l.f)));
  if (letters.length === 1) {
    return `Konfigurator: Unterlagen für den Antrag an die ${kasseLabel(one!.f)} liegen bereit (${one!.f.offerNumber}). ${gaps} ${attachmentsSentence(one!.f, one!.att)} ` +
      "Der Antrag wurde NICHT an die Kasse gesendet – das Büro prüft und versendet.";
  }
  const who = letters.map(({ f }) => `${personLabel(f)} an die ${kasseLabel(f)}`).join("; ");
  const attached = letters.map(({ f, att }) => `${personLabel(f)} – ${attachmentsSentence(f, att)}`).join(" ");
  return `Konfigurator: Unterlagen für ${letters.length} Anträge liegen bereit (${one!.f.offerNumber}), je versicherter Person eine Antragsmappe: ${who}. ${gaps} ${attached} ` +
    "Die Anträge wurden NICHT an die Kassen gesendet – das Büro prüft und versendet.";
}
const customerName = (f: KassenantragFacts) => [f.customer.lastName, f.customer.firstName].filter(Boolean).join(" ") || "Kunde";
export const taskTitle = (letters: KassenantragFacts[]) =>
  `Antrag Pflegekasse: ${letters.map((f) => `${customerName(f)} (${kasseLabel(f)})`).join(" und ")} – ${letters[0]?.offerNumber ?? ""}`;

const CHANNEL_TEXT: Record<string, string> = { mail: "per E-Mail", post: "per Post", both: "per E-Mail und per Post", portal: "über das Portal der Kasse", "": "unbekannt – bitte bei der Kasse erfragen" };

/** how this Kasse wants the application (list entry), or a request to check an unknown Kasse */
function kasseWayLines(f: KassenantragFacts): string[] {
  const k = f.kasse.entry;
  if (!k) return [`Kasse „${f.kasse.typedName || "(keine Angabe)"}“ ist nicht in der Liste, bitte Anschrift prüfen.`, ...(f.kasse.letterAddress.length ? [`Anschrift laut Angebot: ${f.kasse.letterAddress.join(", ")}`] : [])];
  return [
    `Versand: ${CHANNEL_TEXT[k.channel] ?? CHANNEL_TEXT[""]}`,
    ...(k.email && k.channel !== "post" ? [`E-Mail: ${k.email}`] : []),
    `Anschrift: ${f.kasse.letterAddress.join(", ")}`,
    `Formular der Kasse: ${k.form === "formlos" ? "formlos (Anschreiben genügt)" : k.form || (k.hasForm ? "eigenes Formular, Link nicht hinterlegt" : "keines bekannt")}`,
    ...(f.kasse.mode === "form" ? ["Die Mappe enthält die Situationsbeschreibung als Anlage zum Formular – bitte das Formular der Kasse ausfüllen und beilegen."] : []),
  ];
}

/** the part of the task for one letter: attachments, how the Kasse wants it, subject and text to copy */
function letterBlock({ f, att }: MappeLetter, ctx: { companyName: string }, header: boolean): string[] {
  const mail = mailDraft(f, { ...ctx, ...att });
  return [
    "",
    ...(header ? [`=== ${personLabel(f)}: Antrag an die ${kasseLabel(f)} ===`] : []),
    attachmentsSentence(f, att),
    `So möchte die ${kasseLabel(f)} den Antrag:`,
    ...kasseWayLines(f),
    "",
    `Betreff zum Kopieren: ${mail.subject}`,
    "",
    "Text zum Kopieren:",
    mail.body,
  ];
}

/** where the Mappe is: in the timeline only, or attached to the task / comment as well (office request 2026-12-10, U-172) */
export const whereMappe = (filesAttached: boolean, here: "dieser Aufgabe" | "diesem Kommentar") =>
  filesAttached ? `${here} als PDF bei und zusätzlich in der Zeitleiste des Auftrags` : "als PDF in der Zeitleiste des Auftrags";

/** `filesAttached`: the Mappe PDF(s) were uploaded to the Drive and attached to the task (absent = no) */
export function taskDescription(letters: MappeLetter[], a: { companyName: string; trigger: "signing" | "stage"; magicplanLink: string; filesAttached?: boolean }): string {
  const first = letters[0]!.f;
  const two = letters.length > 1;
  const doc = (f: KassenantragFacts) => (f.kasse.mode === "form" ? "Situationsbeschreibung" : "Anschreiben");
  const where = whereMappe(!!a.filesAttached, "dieser Aufgabe");
  return [
    two
      ? `Unterlagen für ${letters.length} Anträge auf Zuschuss (§ 40 Abs. 4 SGB XI), je versicherter Person einer. Die Antragsmappen (je ${letters.map(({ f }) => doc(f)).join(" bzw. ")} + Nachweisblatt) liegen ${where}.`
      : `Unterlagen für den Antrag auf Zuschuss (§ 40 Abs. 4 SGB XI). Die Antragsmappe (${doc(first)} + Nachweisblatt) liegt ${where}.`,
    two ? "Die Anträge wurden NICHT an die Kassen gesendet – bitte prüfen, ergänzen und versenden." : "Der Antrag wurde NICHT an die Kasse gesendet – bitte prüfen, ergänzen und versenden.",
    "",
    `Stand: ${gapsSentence(combinedGaps(letters.map((l) => l.f)))}`,
    ...(first.coUser && !first.coUser.application && !two ? [`Das Bad nutzt außerdem ${first.coUser.name || "eine zweite Person"} (ohne Pflegegrad im Angebot) – kein zweiter Antrag.`] : []),
    ...(a.trigger === "stage" ? ["", `Unterschrift kam nicht über den Konfigurator. Verwendet wurde das neueste Badumbau-Angebot ${first.offerNumber} – bitte prüfen, ob es das unterschriebene ist.`] : []),
    "",
    `Bestandsplan (magicplan): ${a.magicplanLink || "folgt nach der Synchronisierung (Feld „MagicPlan Link“ im Auftrag)"}`,
    `Unterschriebene Unterlagen: ${a.trigger === "signing" ? "in der Notiz „Alle Dokumente unterschrieben“ in der Zeitleiste des Auftrags" : "der Scan im Auftrag"}`,
    ...letters.flatMap((l) => letterBlock(l, a, two)),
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
