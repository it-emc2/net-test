// Alltagshilfe (ah): the pricing engine stores an empty shell for AH, so the printed amounts come
// from THE AH total function (@oc/pricing ahOfferTotals, ADR 028) on the frozen payload, read with
// the zone reading the number went out with (send record `ahZoneReading`, absent = "document").
// The hourly rates are code constants, so a later rate change would move a recomputed amount.
// Therefore an AH amount is only given when it is VERIFIED: the recomputed customer amount
// (gross for a Selbstzahler, net for a Kassenkunde) must equal, to the cent, the `total` a send
// record of the number stored at send time. Otherwise the amounts are null (`not_verifiable`).
// Amounts are MONTHLY (amount_period "month"). Deductions and Eigenanteil depend on today's
// settings (Entlastungsbetrag) and are not given here.
import { AH_CONSTANTS, ahDocServices, ahDocumentInput, ahOfferTotals, type AhZoneReading } from "@oc/pricing";
import { toCents } from "./cents.js";
import type { Position, Totals } from "./positions.js";

const HND = "Haushaltsnahedienstleistungen", AB = "Alltagsbegleitung";
// net, VAT and gross do not depend on these settings (only deductions do) — fixed so that nothing
// of today's configuration enters an AH amount of this API
const NEUTRAL_CONFIG = { entlastungsbetragMonat: 0, steuerabsetzPct: 0, steuerabsetzCapJahr: 0 };

export interface AhResult {
  totals: Totals | null;
  positions: Position[] | null;
  /** why totals/positions are null */
  reason: string | null;
}

/**
 * @param sentTotal the `total` of a send record of this number (euros) — the customer amount at send time;
 *                  null when no send record carries one (hand-over, old app, never sent)
 */
export function ahOffer(payload: any, reading: AhZoneReading, sentTotal: number | null): AhResult {
  if (!payload || typeof payload !== "object") return { totals: null, positions: null, reason: "payload_not_stored" };
  const t = ahOfferTotals(ahDocumentInput(payload, NEUTRAL_CONFIG, reading));
  // an AH offer without services prints no amount at all (the document leaves „Gesamtbetrag“ empty)
  if (!(t.net > 0)) return { totals: null, positions: null, reason: "no_amount_printed" };
  const sent = toCents(sentTotal);
  if (sent === null) return { totals: null, positions: null, reason: "not_verifiable" };
  if (toCents(t.customerAmount) !== sent) return { totals: null, positions: null, reason: "not_verifiable" };
  const totals: Totals = { net_cents: toCents(t.net)!, vat_cents: toCents(t.vat)!, gross_cents: toCents(t.gross)!, vat_rate: t.vatRate };
  return { totals, positions: ahPositions(payload, reading, t.detail), reason: null };
}

/** the rows of the AH offer table: „1.“ Anfahrtspauschale, then one row per service („2.“, „3.“) */
function ahPositions(payload: any, reading: AhZoneReading, d: any): Position[] {
  const trips = Number(d.totalEinsaetze || 0) + Number(d.abAnfahrtEinsaetze || 0);
  const out: Position[] = [{
    pos: "1.", level: "position", parent_pos: null, kind: "ancillary", title: "Anfahrtspauschale Alltagshilfe", text: null,
    quantity: trips > 0 ? trips : null, unit: trips > 0 ? "Einsätze/Monat" : null,
    unit_price_net_cents: trips > 0 ? toCents(AH_CONSTANTS.ANFAHRT_PER_EINSATZ) : null,
    // the document prints r2(HnD Anfahrt + AB Anfahrt) only when there are trips
    total_net_cents: trips > 0 ? toCents(Math.round((Number(d.anfahrtTotal) + Number(d.abAnfahrtTotal) + Number.EPSILON) * 100) / 100) : null,
    price_basis: "offer_net", ref: "anfahrt",
  }];
  ahDocServices(payload, reading).forEach((svc: any, idx: number) => {
    const hnd = svc?.type === HND && d.totalMonatlichH > 0, ab = svc?.type === AB && d.abTotalMonatlichH > 0;
    out.push({
      pos: `${idx + 2}.`, level: "position", parent_pos: null, kind: "service",
      title: svc?.type === HND ? "Angebot zur Unterstützung im Haushalt" : svc?.type === AB ? "Angebot zur Unterstützung im Alltag" : String(svc?.type || "Dienstleistung"),
      text: svc?.type === HND ? "Haushaltsnahe Dienstleistung" : svc?.type === AB ? "Alltagsbegleitung" : null,
      quantity: hnd ? d.totalMonatlichH : ab ? d.abTotalMonatlichH : null, unit: hnd || ab ? "h/Monat" : null,
      unit_price_net_cents: hnd ? toCents(AH_CONSTANTS.STUNDENSATZ_HND) : ab ? toCents(AH_CONSTANTS.STUNDENSATZ_AB) : null,
      total_net_cents: hnd ? toCents(d.leistungenTotal) : ab ? toCents(d.abLeistungenTotal) : null,
      price_basis: "offer_net", ref: svc?.type ? String(svc.type) : null,
    });
  });
  return out;
}
