// The activity-log entry „Konfigurator geöffnet“ (`useractionlogs`, event `configurator_opened`), as
// today's UI writes it (src/public/script.js startOfferFlow → POST /api/bitrix/log-action):
//  - when: a NEW offer is started (Hauptmenü tile, a deal's type choice, an appointment) — once per
//    start. Opening a saved draft (or the device copy of an unsaved one) writes nothing, as today.
//  - what: { event, dealId, offerType }; dealId is the deal number, "" for an offer without one
//    (today: the empty „Auftrags-ID“ field); offerType the short type ("bu", "ah", …).
//  - read by: the admin panel's „Aktivitäten“ log and its event filter (features/admin/rules.ts).
//  - best effort: a failed request changes nothing for the user.
import { DEAL_NUMBER_RE } from "@oc/api-contract";

export interface OpenedEvent { event: "configurator_opened"; dealId: string; offerType: string }

/** the body for POST /api/bitrix/log-action; `dealId` is the deal number or a temporary draft key */
export function openedEvent(dealId: string, offerType: string): OpenedEvent {
  return { event: "configurator_opened", dealId: DEAL_NUMBER_RE.test(dealId) ? dealId : "", offerType };
}
