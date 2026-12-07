// The office e-mail of a background completion with failed steps (pure text, no I/O). It goes out
// once when a completion first ends with failed steps and once when the retries are given up —
// by e-mail, because the failing part is usually Bitrix itself. Offer and deal number only: no
// customer name or other personal data.
import type { StepKey } from "./completion-retry.js";

const STEP_LABELS: Record<StepKey, string> = {
  stored: "Speichern der unterschriebenen PDFs",
  email: "Bestätigungs-E-Mail an den Kunden",
  bitrix: "Ablage in Bitrix",
  partnerFiling: "Ablage der Unterlagen bei den Kontakten (Person 1 / Person 2) in Bitrix",
  dealMove: "Verschieben des Deals",
  afterCompletion: "Kassenantrag (Antragsmappe)",
};

export interface Notice { offerNumber: string; dealId: string; failed: StepKey[]; renderFailed: boolean; gaveUp: boolean }

export function officeNotice(n: Notice): { subject: string; text: string } {
  const offer = n.offerNumber || "ohne Nummer";
  const steps = n.renderFailed
    ? ["Erstellen der unterschriebenen PDFs – damit stehen auch alle weiteren Schritte noch aus (E-Mail an den Kunden, Ablage in Bitrix, Verschieben des Deals)"]
    : n.failed.map((k) => (k === "dealMove" && !n.gaveUp
      ? `${STEP_LABELS[k]} – der Server versucht es eine Stunde lang; klappt es nicht, bitte den Deal von Hand verschieben`
      : STEP_LABELS[k]));
  const text = [
    `Angebot: ${offer}`,
    ...(n.dealId ? [`Deal: ${n.dealId}`] : []),
    "",
    "Die Unterschrift des Kunden ist gespeichert. Danach ist fehlgeschlagen:",
    ...steps.map((s) => `- ${s}`),
    "",
    n.gaveUp
      ? "Der Server hat es 24 Stunden lang erfolglos versucht und gibt auf. Bitte die Schritte von Hand nachholen."
      : "Der Server versucht es automatisch erneut, bis 24 Stunden nach dem ersten Fehler. Klappt es, kommt keine weitere E-Mail.",
  ].join("\n");
  const subject = n.gaveUp ? `Online-Unterschrift ${offer}: automatische Versuche eingestellt` : `Online-Unterschrift ${offer}: Nacharbeit läuft`;
  return { subject, text };
}
