// Positions and totals of a BU-like offer (bu, bwt, hl, bl) from its FROZEN pricing — the same
// numbers the offer DOCX prints (documents/ported/docx-template.ts mapData). All four templates
// (Angebot-10, Angebot-BU-KK-2, Angebot-BWT, Angebot-HL, Angebot-BL) print:
//   001  Auszuführende Arbeiten  = services.sum + grabBonusArbeit                   (ServiceTotal)
//   002  Material                = material_plus_aufschlag + grabBonusMaterial        (MaterialsTotal)
//   003/004 bonus rows (BonusRows): „Aktion“ = −(grabBonusMaterial + grabBonusArbeit),
//        „Neukundenbonus“ = −bonusNeuNet; the first present row is 003, the second 004
//   Nettobetrag = netAfterRabatt_and_Bonus, MwSt = vatOnNet, Gesamtsumme = total
// The BWT „Tür“ row (BwtRows, docx-template ~1637) is built but no template prints it.
// Every amount is read from a numeric pricing field; formatted strings are never parsed.
import { num, toCents } from "./cents.js";

export type PositionKind = "service" | "material" | "ancillary" | "bonus_discount" | "aktion";

export interface Position {
  /** printed position number ("001"); null for a detail line (the offer prints no number for it) */
  pos: string | null;
  /** "position": a row the offer prints with an amount — these rows add up to the net total;
   *  "line": a detail line inside a position (`parent_pos`) — never add these to the positions */
  level: "position" | "line";
  parent_pos: string | null;
  kind: PositionKind;
  title: string;
  text: string | null;
  quantity: number | null;
  unit: string | null;
  unit_price_net_cents: number | null;
  total_net_cents: number | null;
  /** what the line amounts mean: "offer_net" (printed amount), "billing_net" (part of Pos. 001 at
   *  billing rates), "material_line_net" (the material line as stored, before the global Aufschlag of Pos. 002 — BWT Einstiegshilfen carry their own) */
  price_basis: "offer_net" | "billing_net" | "material_line_net";
  /** the engine's line key (services) or product id (materials), for reference */
  ref: string | null;
}

export interface Totals { net_cents: number; vat_cents: number; gross_cents: number; vat_rate: number | null }

/** Nettobetrag / MwSt / Gesamtsumme as printed; null when the frozen pricing lacks one of them */
export function buLikeTotals(pricing: any): Totals | null {
  const net = toCents(pricing?.netAfterRabatt_and_Bonus), vat = toCents(pricing?.vatOnNet), gross = toCents(pricing?.total);
  if (net === null || vat === null || gross === null) return null;
  return { net_cents: net, vat_cents: vat, gross_cents: gross, vat_rate: num(pricing?.taxRate) };
}

const strip = (s: unknown) => String(s ?? "").replace(/^\s*[-•·]\s*/, "").trim();
const ANCILLARY_KEYS = new Set(["fahrzeug", "werkzeuge", "beraeumung", "kilometer"]);

/** The rows the offer prints with a position number (001, 002, 003, 004). */
export function printedPositions(pricing: any, payload: any): Position[] {
  const p = pricing ?? {}, body = payload ?? {};
  const services = p.services ?? {};
  // Aktion Haltegriff display values (docx-template: hasGrabDisplay = grabBonusMaterial !== undefined)
  const hasGrabDisplay = p.grabBonusMaterial !== undefined;
  const grabMat = Number(p.grabBonusMaterial || 0), grabArb = Number(p.grabBonusArbeit || 0);
  const grabTotal = grabMat + grabArb;
  const row = (pos: string, kind: PositionKind, title: string, text: string | null, euros: number): Position => {
    const c = toCents(euros);
    return { pos, level: "position", parent_pos: null, kind, title, text, quantity: 1, unit: "Stk", unit_price_net_cents: c, total_net_cents: c, price_basis: "offer_net", ref: null };
  };
  const out: Position[] = [
    row("001", "service", String(services.title || "Auszuführende Arbeiten"), null, Number(services.sum || 0) + grabArb),
    row("002", "material", String(p.materials?.title || "Material für Badumbau"), null, Number(p.material_plus_aufschlag || 0) + grabMat),
  ];
  // bonus rows exactly as docx-template builds BonusRows
  const flags = p.flags || {}, rabatt = body.rabatt || {};
  const hasBonusGrab = Boolean(flags.bonusGrab ?? rabatt.bonusGrab ?? false);
  const hasBonus300 = p.bonusNeuNet != null ? Number(p.bonusNeuNet) > 0 : Boolean(flags.bonus300 ?? rabatt.bonus300 ?? false);
  let pos = "003";
  if (hasGrabDisplay ? grabTotal > 0 : hasBonusGrab) {
    const refRule = !!body.pricingRules?.grabBonusRefId;
    out.push(row(pos, "aktion", refRule ? "Aktion" : "Aktion: Haltegriff",
      refRule ? "Haltegriff-Bonus - für Ihre Sicherheit 175 € Rabatt auf Ihren gewählten Haltegriff" : "1 Haltegriff gratis im Wert von 175 € inkl. Lieferung und Montage",
      hasGrabDisplay ? -grabTotal : 0));
    pos = "004";
  }
  if (hasBonus300) {
    // the document prints −bonusNeuNet; a snapshot without the field printed the legacy 252,10 €
    out.push(row(pos, "bonus_discount", "Neukundenbonus", null, -Number(p.bonusNeuNet ?? 252.1)));
  }
  return out;
}

/** Detail lines: the service lines of Pos. 001 and the material lines of Pos. 002, as stored. */
export function detailLines(pricing: any): Position[] {
  const p = pricing ?? {};
  const out: Position[] = [];
  for (const l of (p.services?.lines ?? []) as any[]) {
    if (!l) continue;
    const key = String(l.key || "");
    out.push({
      pos: null, level: "line", parent_pos: "001",
      // kind by the engine's line key only: vehicle, machines/tools, Beräumung and km are ancillary
      kind: ANCILLARY_KEYS.has(key) ? "ancillary" : "service",
      title: strip(l.label || l.name), text: l.label ? String(l.label) : null,
      quantity: num(l.qty), unit: l.unit ? String(l.unit) : null,
      unit_price_net_cents: toCents(l.unitPrice), total_net_cents: toCents(l.amount),
      price_basis: "billing_net", ref: key || null,
    });
  }
  const materialLines = (p.materialsDisplayDocx?.lines ?? p.materials?.lines ?? []) as any[];
  for (const l of materialLines) {
    if (!l) continue;
    out.push({
      pos: null, level: "line", parent_pos: "002", kind: "material",
      title: String(l.name || strip(l.label)), text: l.label ? String(l.label) : null,
      quantity: num(l.qty), unit: l.unit ? String(l.unit) : null,
      unit_price_net_cents: toCents(l.unitPrice), total_net_cents: toCents(l.lineTotal),
      price_basis: "material_line_net", ref: l.productId ? String(l.productId) : null,
    });
  }
  return out;
}
