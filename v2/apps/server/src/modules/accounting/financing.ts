// Financing of a BU-like offer from its FROZEN pricing, payer and the payment term the customer
// chose. The payment terms are the ones the offer prints (docx-template.ts PARA_sz_LINES,
// PARA_kk_uber2000_LINES, PARA_kk_unter2000_LINES); the chosen one is the index of the „O …“
// line ticked in the online signature (signing request, document "angebot",
// extraFields.paymentTermIdx — the same index the signed PDF ticks).
//   Selbstzahler: always a choice of three (20 % / 30 % − 1 % Skonto / 40 % − 2 % Skonto,
//                 Skonto „vom Anzahlungsbetrag“)
//   Kassenkunde:  Eigenanteil ≥ KK_PAYMENT_THRESHOLD → choice Flexibel (50 % vorab, ohne Abzug) /
//                 Sparen (100 % vorab − 2 % Skonto); below it no choice: „100 % sofort, ohne Skonto“;
//                 no Eigenanteil → no payment term at all
// The down payment is COMPUTED here (computed: true) from that printed rule; it is null whenever
// the term is not known (not signed online, e.g. on paper) — never guessed.
import { toCents, type NullReason } from "./cents.js";

export interface PaymentTermDef { code: string; label: string; pct: number; skontoPct: number }
export const SZ_TERMS: PaymentTermDef[] = [
  { code: "sz_20", label: "20 % Anzahlung - ohne Abzug", pct: 20, skontoPct: 0 },
  { code: "sz_30_skonto_1", label: "30 % Anzahlung abzüglich 1 % Skonto vom Anzahlungsbetrag", pct: 30, skontoPct: 1 },
  { code: "sz_40_skonto_2", label: "40 % Anzahlung abzüglich 2 % Skonto vom Anzahlungsbetrag", pct: 40, skontoPct: 2 },
];
export const KK_TERMS: PaymentTermDef[] = [
  { code: "kk_flexibel_50", label: "Flexibel: 50 % vorab*, 50 % nach Fertigstellung, ohne Abzug", pct: 50, skontoPct: 0 },
  { code: "kk_sparen_100_skonto_2", label: "Sparen: 100 % vorab*, abzüglich 2 % Skonto", pct: 100, skontoPct: 2 },
];
export const KK_FIXED_TERM: PaymentTermDef = { code: "kk_100_sofort", label: "100 % sofort, ohne Skonto", pct: 100, skontoPct: 0 };

export type Payer = "Selbstzahler" | "Kassenkunde";

/** the payer as the offer document reads it: services.payer ("KK"/"SZ") first, then Kundendaten.payer */
export function payerOf(pricing: any, payload: any): Payer | null {
  const p = String(pricing?.services?.payer || payload?.Kundendaten?.payer || "").toUpperCase();
  return p === "KK" || p === "KASSENKUNDE" ? "Kassenkunde" : p === "SZ" || p === "SELBSTZAHLER" ? "Selbstzahler" : null;
}

export interface SigningFacts {
  /** the offer document („angebot“) was signed online */
  angebotSignedOnline: boolean;
  /** extraFields.paymentTermIdx of that signature; null when none was given */
  termIdx: number | null;
  /** several online signatures with different terms */
  conflicting: boolean;
}

export function financingOf(a: { pricing: any; payload: any; signing: SigningFacts; kkThreshold: number }) {
  const p = a.pricing ?? {};
  const payer = payerOf(p, a.payload);
  const selfPay = toCents(p.selfPayAmount);
  const subsidyMax = toCents(p.subsidyAmount_max ?? p.subsidyAmount);
  const notInApp: NullReason = { reason: "not_in_app", detail: "the app does not record this" };

  let term: { code: string; label: string; source: "online_signature" | "fixed_below_threshold" | "unknown" } | null = null;
  let def: PaymentTermDef | null = null;
  let termNull: NullReason | null = null;
  if (!payer) termNull = { reason: "payer_unknown" };
  else if (a.signing.conflicting) { term = { code: "unknown", label: "", source: "unknown" }; termNull = { reason: "conflicting_signatures" }; }
  else if (payer === "Selbstzahler") {
    def = a.signing.termIdx !== null ? SZ_TERMS[a.signing.termIdx] ?? null : null;
    if (def) term = { code: def.code, label: def.label, source: "online_signature" };
    else { term = { code: "unknown", label: "", source: "unknown" }; termNull = { reason: "not_signed_online", detail: "chosen on paper or not yet signed" }; }
  } else if (!selfPay || selfPay <= 0) {
    termNull = { reason: "no_self_pay", detail: "no Eigenanteil: the offer prints no payment term" };
  } else {
    def = a.signing.termIdx !== null ? KK_TERMS[a.signing.termIdx] ?? null : null;
    if (def) term = { code: def.code, label: def.label, source: "online_signature" };
    else if (a.signing.angebotSignedOnline && a.signing.termIdx === null) {
      // signed online without a term: the offer offered no choice, i.e. it was below the threshold
      def = KK_FIXED_TERM; term = { code: def.code, label: def.label, source: "fixed_below_threshold" };
    } else if (selfPay < Math.round(a.kkThreshold * 100)) {
      // not signed online: below today's KK_PAYMENT_THRESHOLD the offer has one fixed term
      def = KK_FIXED_TERM; term = { code: def.code, label: def.label, source: "fixed_below_threshold" };
    } else { term = { code: "unknown", label: "", source: "unknown" }; termNull = { reason: "not_signed_online", detail: "chosen on paper or not yet signed" }; }
  }

  // down payment: basis = the self-pay gross (Eigenanteil / Gesamtsumme without Zuschuss)
  let downPayment: Record<string, unknown> | null = null;
  let downNull: NullReason | null = null;
  if (!def || selfPay === null) downNull = termNull ?? { reason: "no_payment_term" };
  else if (payer === "Selbstzahler" && (subsidyMax ?? 0) > 0) downNull = { reason: "basis_ambiguous", detail: "Selbstzahler offer with a Zuschuss: the printed terms do not say which amount the percentage applies to" };
  else {
    const amount = Math.round((selfPay * def.pct) / 100);
    const skonto = Math.round((amount * def.skontoPct) / 100);
    downPayment = {
      computed: true,
      percent: def.pct,
      basis_gross_cents: selfPay,
      amount_gross_cents: amount,
      skonto_percent: def.skontoPct,
      skonto_cents: skonto,
      due_gross_cents: amount - skonto,
      formula: `amount = round(basis × ${def.pct} %); skonto = round(amount × ${def.skontoPct} %); due = amount − skonto (cents, half up)`,
    };
  }

  return {
    payer,
    ...(payer ? {} : { payer_null_reason: { reason: "payer_unknown" } }),
    total_gross_cents: toCents(p.total),
    // the Kasse claim the Eigenanteil is computed with: Zuschuss less Wohnumfeld amounts already received
    kasse_share_requested_cents: subsidyMax,
    // the Zuschuss the offer prints in „Ihr Eigenanteil beträgt … Zuschusses … i.H.v.“ (only when > 0)
    kasse_share_printed_cents: (toCents(p.subsidyAmount) ?? 0) > 0 ? toCents(p.subsidyAmount) : null,
    kasse_share_approved_cents: null, kasse_share_approved_null_reason: notInApp,
    beihilfe: null, beihilfe_null_reason: notInApp,
    self_pay_gross_cents: selfPay,
    payment_term: term,
    ...(termNull ? { payment_term_null_reason: termNull } : {}),
    kk_payment_threshold_current_cents: payer === "Kassenkunde" ? Math.round(a.kkThreshold * 100) : null,
    down_payment: downPayment,
    ...(downNull ? { down_payment_null_reason: downNull } : {}),
  };
}
