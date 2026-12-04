// „An Planung übergeben“ (P7-5 option A, ADR 022): the field worker hands the deal of today's
// appointment to planning — POST /api/bitrix/deal/:id/move-zuteilen moves it to the Bitrix stage „Zuteilen“.
// Today (add-on ux.js, the rule of the former quick save in DraftsManager.js):
//  - offered when the offer has a deal number (`auftragId`, digits only), the deal is on today's
//    planning list, and the deal is not known as done (stage „Zuteilen“ or later in this session)
//  - no question before; the button says „Wird übergeben …“ while it runs, then a success
//    message; a failure: „Die Übergabe an die Planung hat nicht geklappt. …“, the button can be pressed again
// v2, on purpose: a confirmation before the move (owner), a cancelled appointment is not offered,
// a sent offer is not offered (its deal is in „ANG verschickt“ already — „Zuteilen“ would move it back),
// and after the hand-over the success stays instead of the button for the rest of the session.
// Pure functions — no React, no DOM.
type Fields = Record<string, unknown>;
const obj = (v: unknown): Fields => (v && typeof v === "object" && !Array.isArray(v) ? (v as Fields) : {});
const DEAL_RE = /^\d{1,12}$/;

export const TEXT = {
  action: "An Planung übergeben",
  busy: "Wird übergeben …",
  hint: "Termin hat stattgefunden – Deal in Bitrix nach „Zuteilen“ verschieben",
  title: "An Planung übergeben?",
  question: (deal: string) => `Der Termin hat stattgefunden: Deal ${deal} wird in Bitrix in die Phase „Zuteilen“ verschoben. Danach teilt die Planung den Auftrag zu.`,
  confirm: "Übergeben",
  cancel: "Abbrechen",
  done: (deal: string) => `Deal ${deal} ist an die Planung übergeben („Zuteilen“).`,
  failed: "Die Übergabe an die Planung hat nicht geklappt. Bitte versuchen Sie es gleich noch einmal.",
  retry: "Erneut versuchen",
} as const;

/** the deal number of the offer, "" when there is none (or it is not a Bitrix deal number) */
export function dealOf(offer: Fields): string {
  const id = String(offer.auftragId ?? obj(offer.mail).auftragId ?? "").trim();
  return DEAL_RE.test(id) ? id : "";
}

/** the deal has an appointment on today's plan that was not cancelled */
export function onTodaysPlan(today: unknown, deal: string): boolean {
  const termine = obj(obj(today).plan).termine;
  return !!deal && Array.isArray(termine) && termine.some((t) => String(obj(t).dealId ?? "") === deal && obj(t).status !== "cancelled");
}

export type HandOverView = "hidden" | "offer" | "done";
/** what the offer shows: nothing, the button, or the success of a hand-over in this session */
export function handOverView(a: { deal: string; today: unknown; sent: boolean; handedOver: boolean }): HandOverView {
  if (!a.deal) return "hidden";
  if (a.handedOver) return "done";
  return !a.sent && onTodaysPlan(a.today, a.deal) ? "offer" : "hidden";
}
