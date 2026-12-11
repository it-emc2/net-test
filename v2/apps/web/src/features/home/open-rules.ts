// U-173 (owner work order 2026-12-11, replaces the Hauptmenü overview of U-073 / U-086): a deal that
// already has an offer in the React app opens DIRECTLY from the Hauptmenü — from an appointment (the
// offer picker, a type chosen) or by its number („Öffnen“, no type). ONE pure decision:
//
// | Situation                                                          | Decision                        |
// |--------------------------------------------------------------------|---------------------------------|
// | the deal has no variant                                            | new: a new offer, as before     |
// | no type chosen („Öffnen“ with the deal number)                     | open the variant opened last    |
// | a variant of the chosen type (draft, sent or signed)               | open it — several: the one      |
// |                                                                    | opened last of that type, else  |
// |                                                                    | the newest (variantOfType); a   |
// |                                                                    | sent/signed one opens locked as |
// |                                                                    | always, nothing is created      |
// | another type only, NOTHING of the deal sent or signed              | switch: a new variant of the    |
// |                                                                    | chosen type on this deal        |
// |                                                                    | („Angebotsart wechseln“)        |
// | another type only, something of the deal sent or signed            | new-deal: „Weiteres Angebot —   |
// |                                                                    | als neuer Deal“ after ONE       |
// |                                                                    | confirmation                    |
// | another type only, the chosen type cannot be a further offer       | as-before: today's choice       |
// | (Winterdienst / Hausmeister-Service, SECOND_OFFER_TYPES)           | (ADR 027 B)                     |
//
// „Sent“ is the variant status the server derives (variants.ts: a send that reached the customer or
// the old app's Versand state → "sent"; a signing → "signed"; "not-chosen" exists only when another
// variant of the deal is signed). The source of a switch or a new deal: the variant opened last.
import type { DealVariant } from "@oc/api-contract";
import { isNewOfferType, isSecondOfferType, type SecondOfferType } from "@oc/domain";
import { isStepOf, variantOfType, variantSearch } from "../offer/index.js";

export type OpenVariant = Pick<DealVariant, "variantId" | "offerType" | "status" | "isDefault" | "updatedAt">;
export type OpenDecision<V extends OpenVariant = OpenVariant> =
  | { kind: "new" }
  | { kind: "open"; variant: V }
  | { kind: "switch"; type: SecondOfferType; from: V }
  | { kind: "new-deal"; type: SecondOfferType; from: V }
  | { kind: "as-before"; from: V };

/** the variant opened last, else the first */
export const lastOpened = <V extends Pick<DealVariant, "isDefault">>(variants: readonly V[]): V | undefined => variants.find((v) => v.isDefault) ?? variants[0];

/** was anything of this deal sent or signed (as the variant list knows it)? */
export const sentOnDeal = (variants: readonly Pick<DealVariant, "status">[]): boolean => variants.some((v) => v.status !== "draft");

/** What the Hauptmenü does with a deal and the chosen type (null: „Öffnen“ without a type). */
export function decideOpen<V extends OpenVariant>(variants: readonly V[], type: string | null): OpenDecision<V> {
  const from = lastOpened(variants);
  if (!from) return { kind: "new" };
  if (!type) return { kind: "open", variant: from };
  const own = variantOfType(variants, type);
  if (own) return { kind: "open", variant: own };
  if (!isSecondOfferType(type)) return { kind: "as-before", from };
  return sentOnDeal(variants) ? { kind: "new-deal", type, from } : { kind: "switch", type, from };
}

/** the address of a variant; `step` kept when the variant's type has it */
export const variantPath = (dealId: string, v: Pick<DealVariant, "variantId" | "offerType">, step = ""): string =>
  `/deal/${encodeURIComponent(dealId)}/${v.offerType}${step && isNewOfferType(v.offerType) && isStepOf(v.offerType, step) ? `/${step}` : ""}${variantSearch(v.variantId)}`;

export const OPEN_TEXT = {
  /** the lead of the confirmation „Weiteres Angebot anlegen?“ when the picker leads there */
  newDealLead: (deal: string, type: string) => `Zu Auftrag ${deal} wurde bereits ein Angebot versendet. Für das Angebot ${type} wird deshalb ein neuer Auftrag angelegt.`,
} as const;
