// Kassenantrag — the internal texts for the office (timeline comment, task) and the task's deadline.
// They carry what the letter leaves out: the gaps (facts.ts gapsOf) and how the Kasse wants it.
import type { KassenantragFacts } from "./facts.js";
import { mailDraft, type LetterContext } from "./letter-text.js";
import { attachmentList, type AttachmentInput } from "./sentences.js";

export const gapsSentence = (gaps: string[]) => (gaps.length ? `Es fehlt: ${gaps.join(", ")}.` : "Vollständig.");
export const kasseLabel = (f: KassenantragFacts) => f.kasse.name || "Pflegekasse";
/** „Anlagen für die Kasse: a, b, c.“ — the same list as the letter's */
export const attachmentsSentence = (f: KassenantragFacts, a: AttachmentInput) => `Anlagen für die Kasse: ${attachmentList(f, a).join(", ")}.`;

export function timelineComment(f: KassenantragFacts, a: AttachmentInput): string {
  return `Konfigurator: Unterlagen für den Antrag an die ${kasseLabel(f)} liegen bereit (${f.offerNumber}). ${gapsSentence(f.gaps)} ${attachmentsSentence(f, a)} ` +
    "Der Antrag wurde NICHT an die Kasse gesendet – das Büro prüft und versendet.";
}
export const taskTitle = (f: KassenantragFacts) =>
  `Antrag Pflegekasse: ${[f.customer.lastName, f.customer.firstName].filter(Boolean).join(" ") || "Kunde"} (${kasseLabel(f)}) – ${f.offerNumber}`;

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

export function taskDescription(f: KassenantragFacts, a: LetterContext & { trigger: "signing" | "stage"; magicplanLink: string }): string {
  const mail = mailDraft(f, a);
  return [
    `Unterlagen für den Antrag auf Zuschuss (§ 40 Abs. 4 SGB XI). Die Antragsmappe (${f.kasse.mode === "form" ? "Situationsbeschreibung" : "Anschreiben"} + Nachweisblatt) liegt als PDF in der Zeitleiste des Auftrags.`,
    "Der Antrag wurde NICHT an die Kasse gesendet – bitte prüfen, ergänzen und versenden.",
    "",
    `Stand: ${gapsSentence(f.gaps)}`,
    attachmentsSentence(f, a),
    ...(f.secondPerson ? [`Zweite Person mit Pflegegrad: ${f.partnerName || "(Name fehlt)"} – eigener Antrag nötig, nicht im Paket enthalten.`] : []),
    ...(a.trigger === "stage" ? ["", `Unterschrift kam nicht über den Konfigurator. Verwendet wurde das neueste Badumbau-Angebot ${f.offerNumber} – bitte prüfen, ob es das unterschriebene ist.`] : []),
    "",
    `So möchte die ${kasseLabel(f)} den Antrag:`,
    ...kasseWayLines(f),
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
