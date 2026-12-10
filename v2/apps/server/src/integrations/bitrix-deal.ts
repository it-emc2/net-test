// Bitrix deal WRITES — port of the legacy helpers in src/routes/bitrix.js (updateDealStage,
// updateDealAfterSigning, addTimelineComment, ensurePartnerContact, setDealOfferLink, AH fields).
// Field ids, enum ids, stage ids and the exact request shapes are unchanged: the contract test
// records the outgoing calls of legacy and v2 against the same stub and requires them identical.
import { ahDocHoursFor, ahDocServices, ahDocTravel, ahDocumentInput, ahOfferTotals, type AhZoneReading } from "@oc/pricing";
import { buildQS, type BitrixBatchResult, type BitrixClient } from "./bitrix.js";
import { driveAttachmentIds } from "./bitrix-drive.js";

export const DEAL_ENTITY_TYPE_ID = 2;
export const STAGES = {
  ANG_VERSCHICKT: { stageId: "C38:UC_2ZDNEZ", categoryId: 38 },
  AH_ANG_VERSCHICKT: { stageId: "C52:UC_SNAVG8", categoryId: 52 },
  ZUTEILEN: { stageId: "C72:PREPARATION", categoryId: 72 },
  BESICHTIGUNG: { stageId: "C72:UC_MXCAGT", categoryId: 72 },
  SIGNING_KASSE: { stageId: "C38:UC_ON3GS1", categoryId: 38 },
  SIGNING_SZ: { stageId: "C38:UC_5DII17", categoryId: 38 },
  /** „[VI] ANG angen. warten auf Unterlagen“: signed offer, Vollmacht/Abtretung still to come (owner 2026-12-09) */
  SIGNING_KASSE_WAIT_DOCS: { stageId: "C38:UC_G2XH1W", categoryId: 38 },
  AH_SIGNING: { stageId: "C52:UC_7NLTX7", categoryId: 52 },
} as const;

export const AH_FIELD = {
  ANFAHRTSZONE: "UF_CRM_1711019971",
  STUNDEN_PRO_EINSATZ: "UF_CRM_1711019061",
  ART_DER_LEISTUNG: "UF_CRM_1711017420",
  ANZAHL_ANFAHRTSPAUSCHALEN: "UF_CRM_1737548607",
  MONATLICHER_STUNDENUMFANG: "UF_CRM_1711092227",
  REGELMAESSIGKEIT: "UF_CRM_1711019214",
  GESAMTPREIS_AB: "UF_CRM_1737557386",
  GESAMTPREIS_ANFAHRT: "UF_CRM_1737557868",
  GESAMTBETRAG_AB: "UF_CRM_1737644914",
  GESAMTPREIS_HND: "UF_CRM_1738336465",
  GESAMTBETRAG_HND: "UF_CRM_1738336847",
  TATSAECHLICHER_STUNDENUMFANG: "UF_CRM_1711092423",
} as const;
const AH_ZONE_ENUM: Record<number, string> = { 1: "1928", 2: "1930", 3: "1932", 4: "1934", 5: "1936" };
const AH_LEISTUNG_ENUM = { hnd: "1862", ab: "4316" };
const AH_REGELMAESSIGKEIT_ENUM: Record<string, string> = {
  "Einmalig": "1904", "Wöchentlich": "1906", "14-tägig": "1908", "alle drei Wochen": "4526", "Monatlich": "1910",
  "Vierteljährlich": "1912", "Halbjährlich": "1914", "Jährlich": "4528", "Bei Bedarf": "4524",
};
const UMBAUTAGE_ENUM = { NICHT_ZUTREFFEND: "8436", HALF_DAY: "8444", ONE_DAY: "8438", TWO_DAYS: "8440", THREE_DAYS: "8442" };
const SIGNING_KASSE_FIELDS = {
  UF_CRM_1771944212969: "8396", UF_CRM_1771944969284: "8400", UF_CRM_1772533113350: "8412", UF_CRM_1772533223056: "8418",
};
export const INVOICE_COPY_ENUM: Record<string, string> = { post: "3080", email: "3078" };
export const OFFER_LINK_FIELD = "UF_CRM_1790772236055";
export const DEAL_UPLOADS: Record<string, { field: string; label: string; note: string }> = {
  kasse: { field: "UF_CRM_1741678405915", label: "Bestätigung der Kasse für Wohnumfeldverb. Maßnahmen", note: "Freigabe der Kasse" },
  vermieter: { field: "UF_CRM_1741678430123", label: "Bestätigung vom Vermieter für Umbauten", note: "Bestätigung des Vermieters" },
};

// ---------------- AH: numbers for the deal fields (legacy buildAhData().AhBitrix) ----------------
// Every amount from THE AH total function (ADR 028: @oc/pricing ahOfferTotals on the documents'
// reading of the offer, ahDocumentInput) — no own arithmetic; equal to the legacy numbers
// (differential test: test/bitrix-deal.test.ts). The deal fields do not depend on the payer.
const r2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const NO_FUNDING_CONFIG = { entlastungsbetragMonat: 0, steuerabsetzPct: 20, steuerabsetzCapJahr: 4000 };

export interface AhBitrix {
  zoneNum: number; hasHnD: boolean; hasAb: boolean; stundenProEinsatz: number; tatsaechlicherStundenumfang: number;
  regelmaessigkeit: string; monatlicherStundenumfang: number; anzahlAnfahrtspauschalen: number; anfahrtGesamt: number;
  gesamtpreisAB: number; gesamtpreisHnD: number; gesamtbetragAB: number; gesamtbetragHnD: number;
}

/** Legacy buildAhData(body).AhBitrix — differential test: test/bitrix-deal.test.ts — except
 *  „Gesamtbetrag HnD“ / „Gesamtbetrag AB“ (U-072, owner 2026-11-25): legacy added the COMBINED
 *  Anfahrt of both services to each, so an offer with both counted it twice; now each carries its
 *  own Anfahrt (HnD: every HnD visit; AB: the AB visits not shared with HnD — as the price counts
 *  them), and HnD + AB = the offer's net. With one service nothing changes.
 *  `reading`: the zone and services reading of the offer's documents (ADR 028 addendum 2026-11-23; the caller decides). */
export function ahBitrixFromPayload(body: any, reading: AhZoneReading = "document"): AhBitrix {
  const raw = ahDocServices(body, reading);
  const { zoneNum, travelTimeH } = ahDocTravel(body, reading);
  const p = ahOfferTotals(ahDocumentInput(body, NO_FUNDING_CONFIG, reading)).detail;
  const hndSvc = raw.find((s) => s.type === "Haushaltsnahedienstleistungen");
  const abSvc = raw.find((s) => s.type === "Alltagsbegleitung");
  const totalMonatlichH = (p.totalMonatlichH || 0) + (p.abTotalMonatlichH || 0);
  const totalEinsaetze = (p.totalEinsaetze || 0) + p.abAnfahrtEinsaetze;
  const anfahrtGesamt = r2(p.anfahrtTotal + p.abAnfahrtTotal);
  const firstSched = (hndSvc?.schedules || []).find((s: any) => s.dauer) || (abSvc?.schedules || []).find((s: any) => s.dauer);
  return {
    zoneNum,
    hasHnD: raw.some((s) => s.type === "Haushaltsnahedienstleistungen"),
    hasAb: raw.some((s) => s.type === "Alltagsbegleitung"),
    stundenProEinsatz: firstSched ? ahDocHoursFor(firstSched.dauer, reading) : 0,
    tatsaechlicherStundenumfang: firstSched ? r2(ahDocHoursFor(firstSched.dauer, reading) + travelTimeH) : 0,
    regelmaessigkeit: firstSched?.regelmaessigkeit || "",
    monatlicherStundenumfang: r2(totalMonatlichH),
    anzahlAnfahrtspauschalen: r2(totalEinsaetze),
    anfahrtGesamt,
    gesamtpreisAB: p.abLeistungenTotal,
    gesamtpreisHnD: p.leistungenTotal,
    gesamtbetragAB: r2(p.abLeistungenTotal + p.abAnfahrtTotal),
    gesamtbetragHnD: r2(p.leistungenTotal + p.anfahrtTotal),
  };
}

/** Legacy buildAhBitrixFields: Anfahrtszone only filled once (never overwritten). */
export function buildAhBitrixFields(payload: unknown, currentZoneValue: unknown, reading: AhZoneReading = "document"): Record<string, unknown> {
  const b = ahBitrixFromPayload(payload || {}, reading);
  const f: Record<string, unknown> = {};
  if (!currentZoneValue) {
    const zoneId = AH_ZONE_ENUM[Math.min(5, Math.max(0, Math.round(b.zoneNum)))];
    if (zoneId) f[AH_FIELD.ANFAHRTSZONE] = zoneId;
  }
  if (b.stundenProEinsatz > 0) f[AH_FIELD.STUNDEN_PRO_EINSATZ] = b.stundenProEinsatz;
  const leistung = [b.hasHnD ? AH_LEISTUNG_ENUM.hnd : null, b.hasAb ? AH_LEISTUNG_ENUM.ab : null].filter(Boolean);
  if (leistung.length) f[AH_FIELD.ART_DER_LEISTUNG] = leistung;
  if (b.anzahlAnfahrtspauschalen > 0) f[AH_FIELD.ANZAHL_ANFAHRTSPAUSCHALEN] = b.anzahlAnfahrtspauschalen;
  if (b.monatlicherStundenumfang > 0) f[AH_FIELD.MONATLICHER_STUNDENUMFANG] = b.monatlicherStundenumfang;
  const regel = AH_REGELMAESSIGKEIT_ENUM[b.regelmaessigkeit];
  if (regel) f[AH_FIELD.REGELMAESSIGKEIT] = regel;
  if (b.gesamtpreisAB > 0) f[AH_FIELD.GESAMTPREIS_AB] = b.gesamtpreisAB;
  if (b.gesamtpreisHnD > 0) f[AH_FIELD.GESAMTPREIS_HND] = b.gesamtpreisHnD;
  if (b.anfahrtGesamt > 0) f[AH_FIELD.GESAMTPREIS_ANFAHRT] = b.anfahrtGesamt;
  if (b.gesamtbetragAB > 0) f[AH_FIELD.GESAMTBETRAG_AB] = b.gesamtbetragAB;
  if (b.gesamtbetragHnD > 0) f[AH_FIELD.GESAMTBETRAG_HND] = b.gesamtbetragHnD;
  if (b.tatsaechlicherStundenumfang > 0) f[AH_FIELD.TATSAECHLICHER_STUNDENUMFANG] = b.tatsaechlicherStundenumfang;
  return f;
}

export function resolveUmbautageEnumId(workDays: unknown, offerType: unknown): string {
  const type = String(offerType || "").toLowerCase();
  if (type === "bwt" || type === "hl") return UMBAUTAGE_ENUM.HALF_DAY;
  switch (Math.round(Number(workDays) || 0)) {
    case 1: return UMBAUTAGE_ENUM.ONE_DAY;
    case 2: return UMBAUTAGE_ENUM.TWO_DAYS;
    case 3: return UMBAUTAGE_ENUM.THREE_DAYS;
    default: return UMBAUTAGE_ENUM.NICHT_ZUTREFFEND;
  }
}

export interface DealStageUpdate {
  dealId: unknown; stageId: string; categoryId?: unknown; opportunity?: unknown; currencyId?: unknown; workDays?: unknown;
  offerType?: unknown; offerNumber?: unknown; finalTotal?: unknown; selfPayAmount?: unknown; extraFields?: Record<string, unknown> | undefined;
}

export const buildInternalNoteComment = (note: unknown) => {
  const text = String(note ?? "").replace(/\r\n?/g, "\n").trim().slice(0, 5000);
  return text ? `🔒 INTERNE NOTIZ (nicht für Kunden)\n\n${text}` : null;
};

/** the signed offer for the stage move after a signature (ADR 027 A, step 3) */
export interface SignedOffer {
  total?: number | null; offerNumber?: string; currencyId?: string;
  /** AH: the payload AS SENT gives the AH fields (buildAhBitrixFields); null = not available → left out */
  ah?: boolean; ahPayload?: unknown;
  /** AH: the zone and services reading of the offer's documents (ADR 028 addendum 2026-11-23); absent = "document" */
  ahZoneReading?: AhZoneReading;
}
/** At a signature the Anfahrtszone is never written: it is filled once, by the first „ANG verschickt“
 *  move, which reads the deal for it — reading it here would cost a second Bitrix call. */
const AH_ZONE_KEEP = "keep";

/** a NEW deal (ADR 027 B, a second offer type for the same customer) */
export interface NewDeal {
  categoryId: number; stageId: string; title: string; sourceId: string; contactId: number;
  /** external id of the creation: lets a later retry find a deal whose create answer was lost */
  originatorId: string; originId: string;
  /** user fields by their original names (UF_CRM_…) */
  ufFields: Record<string, unknown>;
}
/** the person of „Hauptkontakt“ (Kundendaten): the insured person as typed in the offer */
export interface MainContactPerson { salutation?: string | undefined; firstName: string; lastName: string; street?: string | undefined; postalCode?: string | undefined; city?: string | undefined; phone?: string | undefined; email?: string | undefined }
export type MainContactOutcome =
  | { kind: "done"; contactId: number; created: boolean; commentFailed: boolean }
  /** the deal's contact is not the one the user saw (someone changed the deal meanwhile) */
  | { kind: "moved"; contactId: number | null }
  /** more than one contact fits the insured person — a human decides */
  | { kind: "ambiguous"; candidates: string[] }
  | { kind: "no-deal" };
/** the reverse of customerOfContact's salutation (Familie has no Bitrix honorific here) */
const HONORIFIC_OF: Record<string, string> = { Frau: "HNR_DE_1", Herr: "HNR_DE_2" };
const multiValues = (list: unknown): string[] => (Array.isArray(list) ? list : []).map((x: any) => String(x?.VALUE ?? "").trim()).filter(Boolean);
const digitsOf = (v: string) => v.replace(/\D/g, "");
const contactName = (c: any) => [c?.NAME, c?.LAST_NAME].map((s) => String(s ?? "").trim()).filter(Boolean).join(" ");

/** the create call returned without an error but also without an id — the deal may exist (outcome unknown) */
export class DealCreateNoIdError extends Error { override name = "DealCreateNoIdError"; }

export function dealWrites(bx: BitrixClient, opts: { offerLinkBase: string }) {
  async function updateDealStage(u: DealStageUpdate) {
    const numericId = Number(u.dealId);
    if (!Number.isFinite(numericId) || numericId <= 0) throw new Error("dealId must be a positive number");
    if (!u.stageId || !String(u.stageId).trim()) throw new Error("stageId is required");
    const fields: Record<string, unknown> = {};
    if (u.categoryId !== undefined && u.categoryId !== null && String(u.categoryId) !== "") fields.categoryId = Number(u.categoryId);
    fields.stageId = String(u.stageId).trim();
    const isAh = String(u.offerType || "").toLowerCase() === "ah";
    const amount = Number(u.opportunity);
    // AH too since ADR 028 (owner 2026-11-20): the monthly amount (gross Selbstzahler / net Kasse)
    if (Number.isFinite(amount) && amount > 0) {
      fields.opportunity = amount;
      fields.isManualOpportunity = "Y";
      fields.currencyId = String(u.currencyId || "EUR").trim() || "EUR";
    }
    if (!isAh && (u.workDays !== undefined || u.offerType !== undefined)) fields.UF_CRM_1775019866756 = resolveUmbautageEnumId(u.workDays, u.offerType);
    const finalTotal = Number(u.finalTotal);
    if (!isAh && Number.isFinite(finalTotal) && finalTotal > 0) fields.UF_CRM_1768391021079 = finalTotal;
    if (!isAh && u.offerNumber && String(u.offerNumber).trim()) fields.UF_CRM_1776156870205 = String(u.offerNumber).trim();
    const selfPay = Number(u.selfPayAmount);
    if (!isAh && Number.isFinite(selfPay) && selfPay >= 0) fields.UF_CRM_1757490052931 = selfPay;
    if (u.extraFields) Object.assign(fields, u.extraFields);
    return bx.post("crm.item.update", { entityTypeId: DEAL_ENTITY_TYPE_ID, id: numericId, fields, useOriginalUfNames: "Y" });
  }

  /**
   * Stage move after a completed signature (legacy fields unchanged). `signedOffer` (ADR 027 A,
   * step 3; the caller passes it for non-AH deals only): the signed offer's sent total, its number
   * and its link go into the SAME update — the deal shows the signed offer, also an older variant.
   */
  async function updateDealAfterSigning(a: {
    dealId: unknown; customerType?: unknown; categoryId?: number; stageId?: string; selfPayAmount?: unknown;
    signedOffer?: SignedOffer | undefined;
  }) {
    const numericId = Number(a.dealId);
    if (!Number.isFinite(numericId) || numericId <= 0) throw new Error("dealId must be a positive number");
    const isKasse = String(a.customerType || "").toUpperCase() === "KASSE";
    const fields: Record<string, unknown> = {
      categoryId: a.categoryId ?? STAGES.SIGNING_KASSE.categoryId,
      stageId: a.stageId ?? (isKasse ? STAGES.SIGNING_KASSE.stageId : STAGES.SIGNING_SZ.stageId),
    };
    if (isKasse && a.categoryId === undefined) Object.assign(fields, SIGNING_KASSE_FIELDS);
    const selfPay = Number(a.selfPayAmount);
    if (isKasse && Number.isFinite(selfPay) && selfPay >= 0) fields.UF_CRM_1757490052931 = selfPay;
    if (a.signedOffer) Object.assign(fields, signedOfferFields(a.signedOffer));
    return bx.post("crm.item.update", { entityTypeId: DEAL_ENTITY_TYPE_ID, id: numericId, fields, useOriginalUfNames: "Y" });
  }

  /** amount (as „ANG verschickt“ writes it), final total, offer number and offer link of one offer;
   *  AH (owner 2026-11-20): the AH fields of the „ANG verschickt“ move + the link + (ADR 028) the deal
   *  amount as the move writes it (opportunity, manual, currency) — no final total, no number, as the move */
  function signedOfferFields(o: SignedOffer): Record<string, unknown> {
    const f: Record<string, unknown> = {};
    if (o.ah) {
      if (o.ahPayload) Object.assign(f, buildAhBitrixFields(o.ahPayload, AH_ZONE_KEEP, o.ahZoneReading));
      const amount = Number(o.total);
      if (Number.isFinite(amount) && amount > 0) {
        f.opportunity = amount;
        f.isManualOpportunity = "Y";
        f.currencyId = String(o.currencyId || "EUR").trim() || "EUR";
      }
      const n = String(o.offerNumber || "").trim();
      if (n) f[OFFER_LINK_FIELD] = `${opts.offerLinkBase}/?offer=${encodeURIComponent(n)}`;
      return f;
    }
    const total = Number(o.total);
    if (Number.isFinite(total) && total > 0) {
      f.opportunity = total;
      f.isManualOpportunity = "Y";
      f.currencyId = String(o.currencyId || "EUR").trim() || "EUR";
      f.UF_CRM_1768391021079 = total;
    }
    const n = String(o.offerNumber || "").trim();
    if (n) {
      f.UF_CRM_1776156870205 = n;
      f[OFFER_LINK_FIELD] = `${opts.offerLinkBase}/?offer=${encodeURIComponent(n)}`;
    }
    return f;
  }

  async function addTimelineComment(a: { entityType: string; entityId: unknown; comment: unknown; attachments?: unknown }) {
    const numericId = Number(a.entityId);
    if (!a.entityType) throw new Error("entityType is required");
    if (!Number.isFinite(numericId) || numericId <= 0) throw new Error("entityId must be a positive number");
    if (!a.comment || !String(a.comment).trim()) throw new Error("comment is required");
    const files = (Array.isArray(a.attachments) ? a.attachments : [])
      .map((i: any) => ({ filename: String(i?.filename || "").trim(), base64: String(i?.base64 || i?.content || "").trim() }))
      .filter((i) => i.filename && i.base64)
      .map((i) => [i.filename, i.base64]);
    const fields: Record<string, unknown> = { ENTITY_ID: numericId, ENTITY_TYPE: a.entityType, COMMENT: String(a.comment).trim() };
    if (files.length) fields.FILES = files;
    return bx.post("crm.timeline.comment.add", { fields });
  }

  /** pins a timeline entry on a deal (Bitrix allows three pinned entries) */
  async function pinTimelineComment(a: { dealId: unknown; commentId: unknown }) {
    return bx.post("crm.timeline.item.pin", { id: Number(a.commentId), ownerTypeId: DEAL_ENTITY_TYPE_ID, ownerId: Number(a.dealId) });
  }

  async function getDealContactId(dealId: unknown) {
    const d = await bx.get("crm.deal.get", { id: Number(dealId) });
    const id = Number(d?.result?.CONTACT_ID);
    return Number.isFinite(id) && id > 0 ? id : null;
  }

  /** Never modifies an existing contact; >1 candidate → ambiguous (a human decides). */
  async function ensurePartnerContact(p: { dealId?: unknown; firstName?: unknown; lastName?: unknown; postalCode?: unknown; city?: unknown; street?: unknown; phone?: unknown; email?: unknown }, log?: (m: string) => void) {
    const first = String(p.firstName || "").trim(), last = String(p.lastName || "").trim();
    if (!first || !last) throw new Error("partner first/last name required");
    const plz = String(p.postalCode || "").trim();
    const found = await bx.post("crm.contact.list", { filter: { NAME: first, LAST_NAME: last }, select: ["ID", "ADDRESS_POSTAL_CODE"] });
    const candidates = (Array.isArray(found?.result) ? found.result : []).filter((c: any) => {
      const cp = String(c.ADDRESS_POSTAL_CODE || "").trim();
      return !plz || !cp || cp === plz;
    });
    if (candidates.length > 1) return { ambiguous: true, candidates: candidates.map((c: any) => c.ID) };
    let contactId: number, created = false;
    if (candidates.length === 1) contactId = Number(candidates[0].ID);
    else {
      const fields = {
        NAME: first, LAST_NAME: last, OPENED: "Y",
        ...(p.phone ? { PHONE: [{ VALUE: String(p.phone), VALUE_TYPE: "WORK" }] } : {}),
        ...(p.email ? { EMAIL: [{ VALUE: String(p.email), VALUE_TYPE: "WORK" }] } : {}),
        ...(p.street ? { ADDRESS: String(p.street) } : {}),
        ...(plz ? { ADDRESS_POSTAL_CODE: plz } : {}),
        ...(p.city ? { ADDRESS_CITY: String(p.city) } : {}),
      };
      const added = await bx.post("crm.contact.add", { fields });
      contactId = Number(added?.result);
      if (!Number.isFinite(contactId) || contactId <= 0) throw new Error("crm.contact.add returned no id");
      created = true;
    }
    if (p.dealId) {
      try { await bx.post("crm.deal.contact.add", { id: Number(p.dealId), fields: { CONTACT_ID: contactId, IS_PRIMARY: "N" } }); }
      catch (err) { log?.(`deal.contact.add: ${(err as Error)?.message || err}`); } // already linked is fine
    }
    return { contactId, created };
  }

  /**
   * The deal's main contact (Kundendaten, owner 2026-11-27) — never overwrites a contact with
   * another person; the spirit of ensurePartnerContact:
   *  1. crm.deal.get: the deal's CONTACT_ID must still be `expectedContactId` (else "moved", nothing written)
   *  2. crm.contact.get of that contact (its name for the note; its phone / e-mail for the rule below)
   *  rename: 3. crm.contact.update of the SAME contact, NAME + LAST_NAME only
   *  replace: 3. crm.contact.list by NAME + LAST_NAME (the old contact left out, the PLZ rule of
   *     ensurePartnerContact): >1 → "ambiguous" (nothing written), 1 → used unchanged, 0 → crm.contact.add
   *     (HONORIFIC when Frau / Herr, address; PHONE / EMAIL only when NOT the old contact's — a family
   *     member's number is not copied onto the insured person)
   *     4. crm.deal.contact.items.get + crm.deal.contact.items.set: every linked contact kept, the new one
   *     first (SORT 10, IS_PRIMARY Y), the others after it in their order (IS_PRIMARY N) — no other deal field
   *  last: a timeline note on the deal; a failed note does not fail the change (`commentFailed`)
   */
  async function changeMainContact(a: { dealId: number; mode: "replace" | "rename"; expectedContactId: number; person: MainContactPerson; by: string }, log?: (m: string, err?: unknown) => void): Promise<MainContactOutcome> {
    const first = String(a.person.firstName || "").trim(), last = String(a.person.lastName || "").trim();
    if (!first || !last) throw new Error("first and last name required");
    const deal = (await bx.get("crm.deal.get", { id: a.dealId }))?.result;
    if (!deal || typeof deal !== "object") return { kind: "no-deal" };
    const current = Number(deal.CONTACT_ID) || 0;
    if (current !== a.expectedContactId) return { kind: "moved", contactId: current || null };
    const old = (await bx.get("crm.contact.get", { id: current }))?.result ?? {};
    const oldName = contactName(old) || `Kontakt ${current}`, newName = `${first} ${last}`;
    const note = async (comment: string) => {
      try { await addTimelineComment({ entityType: "deal", entityId: a.dealId, comment }); return false; }
      catch (err) { log?.("main contact: timeline comment failed", err); return true; }
    };
    if (a.mode === "rename") {
      await bx.post("crm.contact.update", { id: current, fields: { NAME: first, LAST_NAME: last } });
      const commentFailed = await note(`Konfigurator: Name des Kontakts korrigiert von ${oldName} auf ${newName} (ID ${current}). Geändert durch ${a.by}.`);
      return { kind: "done", contactId: current, created: false, commentFailed };
    }
    const plz = String(a.person.postalCode || "").trim();
    const found = await bx.post("crm.contact.list", { filter: { NAME: first, LAST_NAME: last }, select: ["ID", "ADDRESS_POSTAL_CODE"] });
    const candidates = (Array.isArray(found?.result) ? found.result : []).filter((c: any) => {
      if (Number(c?.ID) === current) return false; // the old contact is the other person
      const cp = String(c?.ADDRESS_POSTAL_CODE || "").trim();
      return !plz || !cp || cp === plz;
    });
    if (candidates.length > 1) return { kind: "ambiguous", candidates: candidates.map((c: any) => String(c.ID)) };
    let contactId: number, created = false;
    if (candidates.length === 1) contactId = Number(candidates[0].ID);
    else {
      const honorific = HONORIFIC_OF[String(a.person.salutation || "").trim()];
      const phone = String(a.person.phone || "").trim(), email = String(a.person.email || "").trim();
      const oldPhones = new Set(multiValues(old.PHONE).map(digitsOf).filter(Boolean));
      const oldEmails = new Set(multiValues(old.EMAIL).map((e) => e.toLowerCase()));
      const street = String(a.person.street || "").trim(), city = String(a.person.city || "").trim();
      const fields = {
        NAME: first, LAST_NAME: last, OPENED: "Y",
        ...(honorific ? { HONORIFIC: honorific } : {}),
        ...(phone && !oldPhones.has(digitsOf(phone)) ? { PHONE: [{ VALUE: phone, VALUE_TYPE: "WORK" }] } : {}),
        ...(email && !oldEmails.has(email.toLowerCase()) ? { EMAIL: [{ VALUE: email, VALUE_TYPE: "WORK" }] } : {}),
        ...(street ? { ADDRESS: street } : {}),
        ...(plz ? { ADDRESS_POSTAL_CODE: plz } : {}),
        ...(city ? { ADDRESS_CITY: city } : {}),
      };
      const added = await bx.post("crm.contact.add", { fields });
      contactId = Number(added?.result);
      if (!Number.isFinite(contactId) || contactId <= 0) throw new Error("crm.contact.add returned no id");
      created = true;
    }
    const linked = await bx.post("crm.deal.contact.items.get", { id: a.dealId });
    const others = (Array.isArray(linked?.result) ? linked.result : [])
      .filter((i: any) => Number(i?.CONTACT_ID) > 0 && Number(i.CONTACT_ID) !== contactId)
      .sort((x: any, y: any) => (Number(x.SORT) || 0) - (Number(y.SORT) || 0));
    if (!others.some((i: any) => Number(i.CONTACT_ID) === current)) others.push({ CONTACT_ID: current }); // the old contact always stays
    const items = [
      { CONTACT_ID: contactId, SORT: 10, IS_PRIMARY: "Y" },
      ...others.map((i: any, n: number) => ({ CONTACT_ID: Number(i.CONTACT_ID), SORT: (n + 2) * 10, ...(i.ROLE_ID ? { ROLE_ID: i.ROLE_ID } : {}), IS_PRIMARY: "N" })),
    ];
    await bx.post("crm.deal.contact.items.set", { id: a.dealId, items });
    const commentFailed = await note(`Konfigurator: Hauptkontakt geändert von ${oldName} (ID ${current}, bleibt als Ansprechpartner am Auftrag) auf ${newName} (ID ${contactId}, ${created ? "neu angelegt" : "bestehender Kontakt"}). Geändert durch ${a.by}.`);
    return { kind: "done", contactId, created, commentFailed };
  }

  /** Best-effort: never throws, so a Bitrix hiccup can't fail an offer send. */
  async function setDealOfferLink(dealId: unknown, offerNumber: unknown) {
    const id = String(dealId || "").trim(), n = String(offerNumber || "").trim();
    if (!id || !n) return { skipped: true };
    try {
      await bx.post("crm.deal.update", { id, fields: { [OFFER_LINK_FIELD]: `${opts.offerLinkBase}/?offer=${encodeURIComponent(n)}` } });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: (err as Error)?.message || String(err) };
    }
  }

  /**
   * A NEW deal in ONE call (ADR 027 B): crm.item.add (entityTypeId 2, original UF names) sets pipeline,
   * stage, title, source, the contact, the external id and the user fields together; Bitrix runs the
   * automation rules of the stage after saving. No responsible person is sent (the stage's rule sets it).
   * Returns the new deal's id; an answer without one throws DealCreateNoIdError (outcome unknown).
   */
  async function createDeal(d: NewDeal): Promise<number> {
    if (!(Number.isInteger(d.contactId) && d.contactId > 0)) throw new Error("contactId must be a positive number");
    const fields: Record<string, unknown> = {
      categoryId: d.categoryId, stageId: d.stageId, title: d.title, sourceId: d.sourceId,
      contactId: d.contactId, contactIds: [d.contactId],
      originatorId: d.originatorId, originId: d.originId,
      ...d.ufFields,
    };
    const r = await bx.post("crm.item.add", { entityTypeId: DEAL_ENTITY_TYPE_ID, fields, useOriginalUfNames: "Y" });
    const id = Number(r?.result?.item?.id);
    if (!Number.isFinite(id) || id <= 0) throw new DealCreateNoIdError("crm.item.add returned no id");
    return id;
  }

  /** the deal made with this external id (originatorId + originId), or null — one crm.item.list call */
  async function findDealByOrigin(originatorId: string, originId: string): Promise<number | null> {
    const r = await bx.post("crm.item.list", { entityTypeId: DEAL_ENTITY_TYPE_ID, filter: { originatorId, originId }, select: ["id"] });
    const items: any[] = Array.isArray(r?.result?.items) ? r.result.items : [];
    const id = Number(items[0]?.id);
    return Number.isFinite(id) && id > 0 ? id : null;
  }

  /** several timeline notes on deals in ONE request (batch); per-note failures are in `result_error` */
  async function addTimelineComments(notes: { dealId: number; comment: string }[]): Promise<BitrixBatchResult> {
    const cmd: Record<string, string> = {};
    notes.forEach((n, i) => { cmd[`c${i}`] = `crm.timeline.comment.add?${buildQS({ fields: { ENTITY_ID: n.dealId, ENTITY_TYPE: "deal", COMMENT: n.comment } })}`; });
    return bx.batch(cmd);
  }

  /** a Bitrix task (main PR #321: "Neuen Link anfordern" on an expired signing link) */
  const addTask = (fields: Record<string, unknown>) => bx.post("tasks.task.add", { fields });
  /** a comment on an existing Bitrix task (Kassenantrag: „Antrag neu erstellen“ points the office task to the new Mappe);
   *  `driveFileIds`: Drive files attached to the comment (UF_FORUM_MESSAGE_DOC, ids with the prefix „n“) */
  const addTaskComment = (taskId: unknown, message: string, driveFileIds: string[] = []) => {
    const id = Number(taskId);
    if (!Number.isFinite(id) || id <= 0) throw new Error("taskId must be a positive number");
    if (!String(message ?? "").trim()) throw new Error("message is required");
    const fields: Record<string, unknown> = { POST_MESSAGE: String(message).trim() };
    if (driveFileIds.length) fields.UF_FORUM_MESSAGE_DOC = driveAttachmentIds(driveFileIds);
    return bx.post("task.commentitem.add", { TASKID: id, FIELDS: fields });
  };
  return { updateDealStage, updateDealAfterSigning, addTimelineComment, pinTimelineComment, getDealContactId, ensurePartnerContact, changeMainContact, setDealOfferLink, addTask, addTaskComment, createDeal, findDealByOrigin, addTimelineComments };
}
export type DealWrites = ReturnType<typeof dealWrites>;
