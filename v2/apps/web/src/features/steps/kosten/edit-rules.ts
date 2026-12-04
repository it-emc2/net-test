// Kosten: change a single position (U-014, ADR 024) — the rules of today's add-on
// (v2/apps/server/src/modules/web/addons/kosten-edit.js, storage src/public/OfferOverrides.js):
//  - per position: its description (material positions only; the quantity in front stays as
//    configured) and its net unit price in THIS offer (a line without a unit price, e.g. the
//    Kilometerpauschale: its amount). The catalogue is never touched
//  - a price change needs a reason (≤ 200 characters); a price more than 20 % BELOW the
//    catalogue price shows a warning, no hard limit; a price outside 0 … 100 000 € is refused;
//    an empty description is refused
//  - saving what equals the catalogue removes the change ("nothing changed" = no entry)
//  - offer types Badumbau, Badewannentür, Handlauf, Badelift; a sent offer cannot be changed
//  - the same position listed twice: the first row on the page carries the change
//  - stored as `offerOverrides.lineEdits[]` = { block, id, source, origLabel, label,
//    unitPriceNet, origUnitPriceNet, reason } (cleaned like OfferOverrides.js cleanLines);
//    the server prices it (pricing core lineEditDeltas: (new − catalogue) × quantity on the
//    block) and rewords the documents (wordingRules) — nothing else to send
//  - the list shows each changed position (new value, the catalogue value crossed out, the
//    reason) and one bar: how many changed, the net / gross difference, changes whose position
//    is no longer in the offer; reset per position and all at once
import { eur, type Price, type Row, type Section } from "./rules.js";

type Fields = Record<string, unknown>;
export type Block = "material" | "services";
export interface LineEdit { block: Block; id: string; source: string; origLabel: string; label: string; unitPriceNet: number | null; origUnitPriceNet: number | null; reason: string }
/** a row of the page that can be changed: the priced line behind it */
export interface Target {
  key: string; block: Block; id: string; source: string;
  /** the line's text as priced (stored as `origLabel`) */
  origLabel: string;
  /** the text offered for editing (what the document prints, without the quantity) */
  description: string;
  /** "2 Stk " — stays in front of a new description */
  prefix: string;
  hasUnit: boolean; qty: number; unit: number; lineTotal: number;
}
export interface Draft { desc: string; price: string; reason: string }
export type Checked = { ok: true; edit: LineEdit | null } | { ok: false; field: keyof Draft; error: string };

export const TYPES: readonly string[] = ["bu", "bwt", "hl", "bl"];
export const WARN_BELOW = 0.2;
export const MAX_PRICE = 100000;
export const REASON_MAX = 200;

const obj = (v: unknown): Fields => (v && typeof v === "object" && !Array.isArray(v) ? (v as Fields) : {});
const list = (v: unknown): Fields[] => (Array.isArray(v) ? v.map(obj) : []);
const r2 = (n: number) => Math.round(n * 100) / 100;

// the text the customer document prints (docx-template.js BRAND_NAMES_STRIP), without the quantity
const DOC_BRANDS = /\b(Vigour|TRINNITY|winwall)\b/gi;
const QTY_RE = /^[\d.,]+\s*(?:Stk\.?|Stück|m²|m2|qm|lfm|km|m|h|Std\.?|Set|Paar)?\s+/i;
const docText = (label: unknown) => String(label ?? "").replace(DOC_BRANDS, "").replace(/\s{2,}/g, " ").replace(/^\s*-\s*/, "").trim();
export const description = (label: unknown): string => docText(label).replace(QTY_RE, "").trim();
export const qtyPrefix = (label: unknown): string => { const t = docText(label); return t.slice(0, t.length - description(label).length); };

export const keyOf = (e: { block: string; id: string; source?: string | null }): string => `${e.block}|${e.id}|${e.source ?? ""}`;
/** "12,5", "1.234,50 €" → 12.5 / 1234.5; "" → null; nonsense → NaN */
export function num(v: unknown): number | null {
  let s = String(v ?? "").trim().replace(/\s|€/g, "");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? r2(n) : NaN;
}
export const money = (n: number): string => n.toFixed(2).replace(".", ",");
const signed = (n: number) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", signDisplay: "exceptZero" }).format(n);

/** May positions be changed on this offer? */
export const editable = (type: string | null | undefined): boolean => TYPES.includes(String(type ?? "").toLowerCase());

/** the priced line behind a row: material by article + source, else a work line by its key */
export function findLine(price: Price | null, id: string, source: string): { block: Block; line: Fields } | null {
  if (!price || !id) return null;
  const mat = list(obj(price.materials).lines).find((l) => String(l.productId || l.id || "").trim() === id && String(l.source ?? "") === source);
  if (mat) return { block: "material", line: mat };
  const svc = source ? undefined : list(obj(price.services).lines).find((l) => String(l.key ?? "") === id);
  return svc ? { block: "services", line: svc } : null;
}
function targetOf(block: Block, line: Fields, id: string, source: string): Target {
  const hasUnit = line.unitPrice != null && Number.isFinite(Number(line.unitPrice));
  const origLabel = String(line.label ?? "");
  return {
    key: keyOf({ block, id, source }), block, id, source, origLabel, description: description(origLabel), prefix: qtyPrefix(origLabel), hasUnit,
    qty: hasUnit ? Number(line.qty ?? 1) || 0 : 1,
    unit: hasUnit ? Number(line.unitPrice) : Number(line.amount ?? line.lineTotal) || 0,
    lineTotal: Number(line.lineTotal ?? line.amount) || 0,
  };
}
/** the rows of the page that can be changed — the first row of a position only */
export function targetsOf(sections: readonly Section[], price: Price | null): Map<Row, Target> {
  const out = new Map<Row, Target>(), seen = new Set<string>();
  for (const s of sections) for (const r of s.rows) {
    if ("subtitle" in r || r.task || !r.id) continue;
    const found = findLine(price, r.id, r.source ?? "");
    if (!found) continue;
    const t = targetOf(found.block, found.line, r.id, r.source ?? "");
    if (seen.has(t.key)) continue;
    seen.add(t.key);
    out.set(r, t);
  }
  return out;
}

const numOrNull = (v: unknown): number | null => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
/** the stored changes, cleaned as today's UI cleans them (rows that change nothing are dropped) */
export function lineEditsOf(overrides: unknown): LineEdit[] {
  return list(obj(overrides).lineEdits).map((r) => ({
    block: r.block === "services" ? "services" as const : "material" as const,
    id: String(r.id ?? "").trim(),
    source: r.source == null ? "" : String(r.source),
    origLabel: String(r.origLabel ?? ""),
    label: String(r.label ?? "").trim(),
    unitPriceNet: numOrNull(r.unitPriceNet),
    origUnitPriceNet: numOrNull(r.origUnitPriceNet),
    reason: String(r.reason ?? "").trim(),
  })).filter((r) => r.id && (r.label || r.unitPriceNet !== null));
}
/** the offer's `offerOverrides` with these changes; the other kinds stay as they are; undefined when nothing is left */
export function withLineEdits(overrides: unknown, edits: readonly LineEdit[]): Fields | undefined {
  const { lineEdits: _old, ...rest } = obj(overrides), clean = lineEditsOf({ lineEdits: edits });
  const next = { ...rest, ...(clean.length ? { lineEdits: clean } : {}) };
  return Object.keys(next).length ? next : undefined;
}
/** the list with this position's change replaced (`null`: removed) */
export function putEdit(edits: readonly LineEdit[], key: string, edit: LineEdit | null): LineEdit[] {
  const rest = edits.filter((e) => keyOf(e) !== key);
  return edit ? [...rest, edit] : rest;
}

/** the form when it opens: the stored change, else the catalogue values */
export const draftOf = (t: Target, e: LineEdit | undefined): Draft => ({
  desc: e?.label || t.description,
  price: money(e?.unitPriceNet ?? t.unit),
  reason: e?.reason ?? "",
});
/** the warning under the price: more than 20 % below the catalogue price, "" otherwise */
export function lowWarning(t: Target, price: string): string {
  const p = num(price);
  return p != null && !Number.isNaN(p) && t.unit > 0 && p < t.unit * (1 - WARN_BELOW) ? `Achtung: Der Preis liegt mehr als 20 % unter dem Katalogpreis (${eur(t.unit)}).` : "";
}
/** "Übernehmen": the change to store (null = nothing differs from the catalogue), or what is wrong */
export function check(t: Target, d: Draft): Checked {
  const p = num(d.price);
  if (p == null || Number.isNaN(p) || p < 0 || p > MAX_PRICE) return { ok: false, field: "price", error: "Bitte geben Sie einen gültigen Preis ein (0 bis 100.000 €)." };
  const priceChanged = Math.abs(p - t.unit) >= 0.005, isMat = t.block === "material";
  const desc = isMat ? d.desc.replace(/\s+/g, " ").trim() : "";
  if (isMat && !desc) return { ok: false, field: "desc", error: "Die Beschreibung darf nicht leer sein." };
  const descChanged = isMat && desc !== t.description, reason = d.reason.trim().slice(0, REASON_MAX);
  if (priceChanged && !reason) return { ok: false, field: "reason", error: "Bitte geben Sie einen Grund für die Preisänderung an." };
  if (!priceChanged && !descChanged) return { ok: true, edit: null };
  return { ok: true, edit: { block: t.block, id: t.id, source: t.source, origLabel: t.origLabel, label: descChanged ? desc : "", unitPriceNet: priceChanged ? p : null, origUnitPriceNet: t.unit, reason: priceChanged ? reason : "" } };
}

/** what a changed row shows: new text, new unit price and total (null = unchanged) */
export function shownEdit(t: Target, e: LineEdit): { label: string | null; unit: string | null; total: string | null; reason: string } {
  const priced = e.unitPriceNet != null, delta = priced ? r2((e.unitPriceNet! - t.unit) * t.qty) : 0;
  return {
    label: e.label ? `${t.prefix}${e.label}` : null,
    unit: priced && t.hasUnit ? eur(e.unitPriceNet) : null,
    total: priced ? eur(t.lineTotal + delta) : null,
    reason: priced && e.reason ? `Grund: ${e.reason}` : "",
  };
}
/** the bar above the list: "2 Positionen geändert · Angebot −20,00 € netto (−23,80 € brutto) · …"; "" without changes */
export function summary(edits: readonly LineEdit[], targets: Iterable<Target>, taxRate: unknown): string {
  if (!edits.length) return "";
  const byKey = new Map([...targets].map((t) => [t.key, t]));
  let shown = 0, delta = 0;
  for (const e of edits) {
    const t = byKey.get(keyOf(e));
    if (!t) continue;
    shown++;
    if (e.unitPriceNet != null) delta += r2((e.unitPriceNet - t.unit) * t.qty);
  }
  const tax = Number.isFinite(Number(taxRate)) && Number(taxRate) > 0 ? Number(taxRate) : 0.19, missing = edits.length - shown;
  let text = `${shown} ${shown === 1 ? "Position" : "Positionen"} geändert`;
  if (Math.abs(delta) >= 0.005) text += ` · Angebot ${signed(delta)} netto (${signed(delta * (1 + tax))} brutto)`;
  if (missing > 0) text += ` · ${missing} ${missing === 1 ? "Änderung gehört" : "Änderungen gehören"} zu Positionen, die nicht mehr im Angebot sind`;
  return text;
}
