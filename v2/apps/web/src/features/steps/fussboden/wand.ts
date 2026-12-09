// Fußboden, mode "Wandverkleidung als Fußboden" — the rules of today's UI
// (test/fixtures/fussboden-wand.json, v2/scripts/capture-fussboden-wand.cjs; main 4f91a03b, 8d04727c).
//  - its own product line: winwall (plates per format, a decor) or VIGOUR (panels 997 / 1497 ×
//    2550 mm, a colour). Changing the line empties format, quantity and the winwall plates
//  - winwall: the plates 100×205 / 100×250 / 125×250 / 150×250 cm, each with − / +. The proposal is
//    the cheapest mix that covers the floor; it is never shown as a price. The plates follow the
//    proposal when the area or the decor changes — until − / + changed them; "↻ Vorschlag aus
//    Fläche" sets them back. Stored: wallCladdingWwQty (JSON per format) and, for older readers,
//    wallCladdingQty (sum) + wallCladdingPanelSize (the format with the most plates). An offer with
//    only the old fields opens with its one format. Always single plates, no set (8d04727c). No
//    prices on the page for winwall
//  - VIGOUR: the area gives a card per format with the number of panels; the one with the least
//    offcut is recommended. Picking a card stores format and quantity; the quantity can be typed.
//    A later change of the area does NOT change the stored quantity (as today)
//  - changing the mode or switching off keeps everything that was entered
//  - further Dekors (owner 2026-11-25, ADR 029; like "+ weiteres Dekor" of the Wandverkleidung's winwall
//    view): the first Dekor stays in wallCladdingWwDecor / -Custom / -WwQty, every further one with plates
//    is an entry of wallCladdingWwMore (JSON text [{decor, decorCustom, qty}], the last one removed → "").
//    A Dekor without plates writes nothing (kept while the page is open); removing the first promotes the
//    next; VIGOUR empties the field; the plates' proposal is for the area the other Dekors leave
// Owner 2026-12-02: the leftovers of the Wandverkleidung are no longer credited to the floor ("if the
// craftsman saves a plate, that is our profit") — no switch, no hint, no question, no toast, nothing taken
// off the area; the wall step no longer adds or changes the floor. Older offers may still store
// `wallCladdingUseLeftover` / `wallCladdingLeftoverM2` (the price still honours them, @oc/pricing is
// unchanged): the first change on this step clears both (`settled`, `NO_LEFTOVER`), and plates that were
// the proposal for the area minus that credit (or none) become the proposal for the whole area.
import { WINWALL_CATALOG, WINWALL_FORMATS, winwallDecorCode, winwallFloorQty, winwallOrderLines } from "@oc/pricing";
import { VG_COLORS } from "../wandverkleidung/colors.js";
import { WW_DECORS, WW_SWATCHES } from "../wandverkleidung/decors.js";
import { nextDecor, paletteTiles, type PaletteTile } from "../wandverkleidung/simple.js";

type Fields = Record<string, unknown>;
export type Supplier = "ww" | "hm";
export const SUPPLIERS: readonly { value: Supplier; name: string; sub: string }[] = [{ value: "ww", name: "winwall", sub: "WV-WW" }, { value: "hm", name: "VIGOUR", sub: "Haßmann · WV-HM" }];
/** the colours the floor can be ordered in (VIGOUR) — today's tiles, without Sonderdekor */
export const COLORS = VG_COLORS.filter((c) => WV_ARTICLE_KEY(c.value) in WV_ARTICLES());
function WV_ARTICLE_KEY(v: string) { return v.trim().toLowerCase(); }
function WV_ARTICLES(): Record<string, { 997: string; 1497: string }> {
  return {
    "weiß": { 997: "V3WVK07", 1497: "V3WV07" }, "marmor weiß": { 997: "V3WVK09", 1497: "V3WV09" }, "struktur weiß": { 997: "V3WVK06", 1497: "V3WV06" }, "stein beige": { 997: "V3WVK01", 1497: "V3WV01" },
    "aragon grau": { 997: "V3WVK22", 1497: "V3WV22" }, "stein grau": { 997: "V3WVK02", 1497: "V3WV02" }, "aragon anthrazit": { 997: "V3WVK21", 1497: "V3WV21" }, "schiefer grau": { 997: "V3WVK08", 1497: "V3WV08" },
    "schwarzwaldeiche hell": { 997: "V3WVK23", 1497: "V3WV23" }, "stein anthrazit": { 997: "V3WVK03", 1497: "V3WV03" }, "kalkstein natur": { 997: "V3WVK05", 1497: "V3WV05" }, "aragon schwarz": { 997: "V3WVK20", 1497: "V3WV20" },
  };
}
const PANEL_M2: Record<string, number> = { 997: 0.997 * 2.55, 1497: 1.497 * 2.55 };
/** VIGOUR panel height in mm (the width is the format code: 997 / 1497 mm) */
const PANEL_HEIGHT_MM = 2550;
/** the winwall plates of the floor, all single plates (no sets since 8d04727c) */
export const WW_FORMATS = ["13", "15", "16", "17"] as const;
const num = (v: unknown) => Number(String(v ?? "").replace(",", ".")) || 0;
export const m2 = (n: number): string => n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const catalog = WINWALL_CATALOG as Record<string, string>;
const wwFormat = (code: unknown) => WINWALL_FORMATS.find((f) => f.code === String(code))!;
const plateM2 = (code: string) => { const f = wwFormat(code); return (f.widthCm * f.heightCm) / 10000; };
const nice = (code: string) => `${code.slice(0, 2)} ${code.slice(2)}`;
const nameOf = (code: string) => catalog[code] || nice(code);

// ---- reading the offer ----
/** an offer from before the line existed has no field: VIGOUR */
export const supplierOf = (dw: Fields): Supplier => (dw.wallCladdingSupplier === "ww" ? "ww" : "hm");
export const areaOf = (dw: Fields): number => num(dw.wallCladdingArea);
export const colorOf = (dw: Fields): string => String(dw.wallCladdingColor || "Marmor weiß");
export const articlesFor = (color: string): { 997: string; 1497: string } => WV_ARTICLES()[WV_ARTICLE_KEY(color)] ?? WV_ARTICLES()["marmor weiß"]!;
export const articlesOf = (dw: Fields): { 997: string; 1497: string } => articlesFor(colorOf(dw));
/** our own stock of a VIGOUR colour on its tile (today's `.wv-tile-own-badge`, internal):
 *  „Lager: 997: 3 / 1497: 1“, only the widths in stock; none or not a VIGOUR article: "".
 *  `own`: WV_OWN_LAGER of the business settings (article → pieces). Used by Fußboden and Wandverkleidung. */
export function ownStockText(own: Record<string, number>, color: string): string {
  const art = WV_ARTICLES()[WV_ARTICLE_KEY(color)];
  if (!art) return "";
  const parts = ([997, 1497] as const).filter((z) => (Number(own[art[z]]) || 0) > 0).map((z) => `${z}: ${own[art[z]]}`);
  return parts.length ? `Lager: ${parts.join(" / ")}` : "";
}
const isTile = (code: string) => WW_DECORS.some((d) => d.value === code);
/** the winwall decor of the floor: a tile, or "Anderes Dekor" with a typed number (the engine's reading) */
export function decorOf(dw: Fields): { code: string | null; name: string | null; label: string } {
  const v = String(dw.wallCladdingWwDecor ?? "");
  const code = winwallDecorCode(v === "custom" ? dw.wallCladdingWwDecorCustom : v) as string | null, name = (code && catalog[code]) || null;
  return { code, name, label: code ? `${name ? `${name} · ` : ""}${nice(code)}` : "" };
}
/** the hint under "Anderes Dekor" */
export function customHint(dw: Fields): { text: string; kind: "" | "ok" | "warn" } {
  const typed = String(dw.wallCladdingWwDecorCustom ?? "").trim();
  if (!typed) return { text: "Dekor-Nr. (z. B. NW 230) oder Artikel-Nr. vom Muster (z. B. 23015).", kind: "" };
  const code = winwallDecorCode(typed) as string | null;
  if (!code) return { text: "Nicht erkannt – Dekor-Nr. (NW 230) oder Artikel-Nr. mit Format 13/15/16/17 (23015).", kind: "warn" };
  return catalog[code] ? { text: `✓ ${catalog[code]} (${nice(code)})`, kind: "ok" } : { text: `${nice(code)} ist nicht im winwall-Katalog – Nummer bitte prüfen.`, kind: "warn" };
}
export type { PaletteTile };
/** the palette of the Wandverkleidung simple view (shared): the tiles, NW 230 after NW 216, and the floor's own decor when it is none of them */
export const paletteOf = (dw: Fields): PaletteTile[] => paletteTiles(decorOf(dw).code);
/** a palette tile: a decor with a tile is stored as the tile, any other as "Anderes Dekor" with its number */
export const pickDecor = (code: string): Fields => (isTile(code) ? { wallCladdingWwDecor: code, wallCladdingWwDecorCustom: "" } : { wallCladdingWwDecor: "custom", wallCladdingWwDecorCustom: nice(code) });
/** typing in "Anderes Dekor": a number that reads as a decor selects it (its tile, else "custom"); the text stays */
export function typeDecor(text: string): Fields {
  const code = winwallDecorCode(text.trim()) as string | null;
  return { wallCladdingWwDecorCustom: text, ...(code ? { wallCladdingWwDecor: isTile(code) ? code : "custom" } : {}) };
}
export const swatchOf = (code: string | null): string => (code && WW_SWATCHES.has(code) ? `/assets/winwall/${code}.jpg` : "");
export { WW_DECORS };

// ---- winwall plates ----
export type Qty = Record<(typeof WW_FORMATS)[number], number>;
export const zero = (): Qty => ({ 13: 0, 15: 0, 16: 0, 17: 0 });
const sum = (q: Qty) => WW_FORMATS.reduce((a, c) => a + (q[c] || 0), 0);
const areaOfQty = (q: Qty) => WW_FORMATS.reduce((a, c) => a + (q[c] || 0) * plateM2(c), 0);
export const sameQty = (a: Qty, b: Qty): boolean => WW_FORMATS.every((c) => (a[c] || 0) === (b[c] || 0));
/** the floor's plates: wallCladdingWwQty; an offer with only the old fields has its one format */
export function qtyOf(dw: Fields): Qty {
  const q = winwallFloorQty(dw.wallCladdingWwQty) as Qty | null;
  if (q) return { ...zero(), ...q };
  const size = String(dw.wallCladdingPanelSize ?? ""), n = Math.round(num(dw.wallCladdingQty));
  return !dw.wallCladdingWwQty && supplierOf(dw) === "ww" && n > 0 && (WW_FORMATS as readonly string[]).includes(size) ? { ...zero(), [size]: n } : zero();
}
/** what is stored for these plates: the JSON, the sum, and the format with the most plates (older readers) */
export function qtyFields(q: Qty): Fields {
  const n = sum(q);
  return { wallCladdingWwQty: n ? JSON.stringify({ 13: q[13], 15: q[15], 16: q[16], 17: q[17] }) : "", wallCladdingQty: String(n), wallCladdingPanelSize: n ? WW_FORMATS.reduce<string>((a, c) => ((q[c] || 0) > (q[a as keyof Qty] || 0) ? c : a), "15") : "" };
}
/** the cheapest set of plates that covers the area (fewer m², then fewer plates on a tie); up to 24 per format */
export function bestOf(area: number): Qty {
  if (!(area > 0)) return zero();
  const P = Object.fromEntries(WW_FORMATS.map((c) => [c, wwFormat(c).price])) as Qty, M = Object.fromEntries(WW_FORMATS.map((c) => [c, plateM2(c)])) as Qty;
  const max = Math.min(24, Math.ceil(area / M[13] - 1e-9));
  let top: { q: Qty; cost: number; m: number; n: number } | null = null;
  for (let a = 0; a <= max; a++) for (let b = 0; b <= max; b++) for (let c = 0; c <= max; c++) for (let d = 0; d <= max; d++) {
    const m = a * M[13] + b * M[15] + c * M[16] + d * M[17];
    if (m + 1e-9 < area) continue;
    const cost = a * P[13] + b * P[15] + c * P[16] + d * P[17], n = a + b + c + d;
    if (!top || cost < top.cost - 0.005 || (Math.abs(cost - top.cost) < 0.005 && (m < top.m - 1e-9 || (Math.abs(m - top.m) < 1e-9 && n < top.n)))) top = { q: { 13: a, 15: b, 16: c, 17: d }, cost, m, n };
  }
  return top ? top.q : zero();
}
/** the first Dekor's proposal: the area the further Dekors' plates leave (one Dekor: the whole floor) */
export const proposalOf = (dw: Fields): Qty => bestOf(Math.max(0, areaOf(dw) - moreM2(dw)));
/** Dekor `i`'s proposal: the area the other Dekors' plates leave, never negative */
export const proposalFor = (dw: Fields, dekore: readonly Dekor[], i: number): Qty =>
  bestOf(Math.max(0, areaOf(dw) - dekore.reduce((a, d, j) => (j === i ? a : a + areaOfQty(d.qty)), 0)));
/** the plates follow the proposal unless − / + changed them. `last`: the proposal they were last set
 *  to (null = not known: a new or reopened offer — then only empty plates follow) */
export function follow(dw: Fields, last: Qty | null): Fields {
  const best = proposalOf(dw), cur = qtyOf(dw);
  const untouched = last ? sameQty(cur, last) : !sum(cur);
  return untouched && !sameQty(cur, best) ? qtyFields(best) : {};
}
export const stepPlate = (dw: Fields, fmt: string, d: number): Fields => { const q = qtyOf(dw); q[fmt as keyof Qty] = Math.max(0, (q[fmt as keyof Qty] || 0) + d); return qtyFields(q); };
export interface Plate { code: string; size: string; best: string; qty: number; img: string; widthCm: number; heightCm: number }
export interface Plates { plates: Plate[]; total: { text: string; small: string; short: boolean }; resync: boolean }
/** the four plates of the open Dekor (`active`) as the page shows them, the total under them (every Dekor) and whether "↻ Vorschlag" is offered */
export function platesOf(dw: Fields, dekore: readonly Dekor[] = dekoreOf(dw), active = 0): Plates {
  const i = dekore[active] ? active : 0;
  const cur = i ? dekore[i]!.qty : qtyOf(dw), best = proposalFor(dw, dekore.length ? dekore : [firstOf(dw)], i), img = (i ? codeOf(dekore[i]!) : decorOf(dw).code) || "WS203";
  const n = dekore.reduce((a, d) => a + sum(d.qty), 0), m = dekore.reduce((a, d) => a + areaOfQty(d.qty), 0), full = areaOf(dw), short = full > 0 && m + 1e-9 < full;
  return {
    plates: WW_FORMATS.map((c) => { const f = wwFormat(c); return { code: c, size: `${f.widthCm} × ${f.heightCm} cm`, best: best[c] ? `Vorschlag: ${best[c]}` : "", qty: cur[c], img, widthCm: f.widthCm, heightCm: f.heightCm }; }),
    total: { text: `${n} ${n === 1 ? "Platte" : "Platten"} · ${m2(m)} m²${dekore.length > 1 ? ` · ${dekore.length} Dekore` : ""}`, small: short ? `Es fehlen ${m2(full - m)} m²` : full > 0 && n ? `Verschnitt ${m2(m - full)} m²` : "", short },
    resync: full > 0 && !sameQty(cur, best),
  };
}

// ---- several Dekors (wallCladdingWwMore, ADR 029) ----
/** one winwall Dekor of the floor: what the first one keeps in its three fields */
export interface Dekor { decor: string; decorCustom: string; qty: Qty }
const qtyIn = (raw: unknown): Qty => ({ ...zero(), ...((winwallFloorQty(raw) as Qty | null) ?? {}) });
const qtyJson = (q: Qty) => ({ 13: q[13] || 0, 15: q[15] || 0, 16: q[16] || 0, 17: q[17] || 0 });
/** the further Dekors as stored (JSON text, or a list) */
export function moreOf(dw: Fields): Dekor[] {
  let a: unknown = dw.wallCladdingWwMore;
  if (typeof a === "string") { try { a = a.trim() ? JSON.parse(a) : []; } catch { a = []; } }
  return (Array.isArray(a) ? a : []).filter((r): r is Fields => !!r && typeof r === "object").map((r) => ({ decor: String(r.decor ?? ""), decorCustom: String(r.decorCustom ?? ""), qty: qtyIn(r.qty) }));
}
/** what is stored for the further Dekors: the JSON text, "" when there is none */
export const moreFields = (list: readonly Dekor[]): Fields => ({ wallCladdingWwMore: list.length ? JSON.stringify(list.map((d) => ({ decor: d.decor, decorCustom: d.decorCustom, qty: qtyJson(d.qty) }))) : "" });
const moreM2 = (dw: Fields): number => (supplierOf(dw) === "ww" ? moreOf(dw).reduce((a, d) => a + areaOfQty(d.qty), 0) : 0);
export const firstOf = (dw: Fields): Dekor => ({ decor: String(dw.wallCladdingWwDecor ?? ""), decorCustom: String(dw.wallCladdingWwDecorCustom ?? ""), qty: qtyOf(dw) });
/** every Dekor of the floor: the first, the stored further ones, then the ones without plates yet (`pending`, not stored) */
export const dekoreOf = (dw: Fields, pending: readonly Dekor[] = []): Dekor[] => [firstOf(dw), ...moreOf(dw), ...pending];
/** a Dekor in the first Dekor's field names — decorOf, customHint, pickDecor, typeDecor, stepPlate work on it */
export const asFields = (d: Dekor): Fields => ({ wallCladdingSupplier: "ww", wallCladdingWwDecor: d.decor, wallCladdingWwDecorCustom: d.decorCustom, wallCladdingWwQty: sum(d.qty) ? JSON.stringify(qtyJson(d.qty)) : "" });
export const codeOf = (d: Dekor): string | null => decorOf(asFields(d)).code;
const plates = (d: Dekor) => sum(d.qty);
/** the result of a change of the Dekors: what is stored, the Dekors without plates, the open one */
export interface Dekore { fields: Fields; pending: Dekor[]; active: number }
const after = (d: Dekor, change: Fields): Dekor => ({
  decor: "wallCladdingWwDecor" in change ? String(change.wallCladdingWwDecor ?? "") : d.decor,
  decorCustom: "wallCladdingWwDecorCustom" in change ? String(change.wallCladdingWwDecorCustom ?? "") : d.decorCustom,
  qty: "wallCladdingWwQty" in change ? qtyIn(change.wallCladdingWwQty) : d.qty,
});
const sameMore = (a: readonly Dekor[], b: readonly Dekor[]) => JSON.stringify(moreFields(a)) === JSON.stringify(moreFields(b));
/** a change of Dekor `i`, given in the first Dekor's field names (pickDecor, typeDecor, stepPlate, qtyFields).
 *  The first Dekor: the change itself. A further one with plates is stored; without plates it is kept, not stored */
export function editDekor(dw: Fields, pending: readonly Dekor[], active: number, i: number, change: Fields): Dekore {
  if (i === 0) return { fields: change, pending: [...pending], active };
  const more = moreOf(dw), next = [...more], wait = [...pending];
  const s = i - 1, d = s < more.length ? more[s]! : wait[s - more.length];
  if (!d) return { fields: {}, pending: wait, active };
  const nd = after(d, change);
  if (s < more.length) {
    if (plates(nd)) next[s] = nd;
    else { next.splice(s, 1); wait.unshift(nd); active = active === i ? 1 + next.length : active > i && active <= more.length ? active - 1 : active; } // no plates left: kept, after the stored ones
  } else if (plates(nd)) { // its first plate: stored, after the stored ones
    const to = 1 + more.length;
    wait.splice(s - more.length, 1); next.push(nd);
    active = active === i ? to : active >= to && active < i ? active + 1 : active;
  }
  else wait[s - more.length] = nd;
  return { fields: sameMore(next, more) ? {} : moreFields(next), pending: wait, active };
}
/** "+ weiteres Dekor": the first palette decor no Dekor has (the Wandverkleidung's rule), without plates, opened */
export function addDekor(dw: Fields, pending: readonly Dekor[]): Dekore {
  const all = dekoreOf(dw, pending), code = nextDecor(all.map(codeOf).filter((c): c is string => !!c));
  const d: Dekor = { ...(isTile(code) ? { decor: code, decorCustom: "" } : { decor: "custom", decorCustom: nice(code) }), qty: zero() };
  return { fields: {}, pending: [...pending, d], active: all.length };
}
/** × on Dekor `i` (only while there are two or more): the first → the next one takes its place in the three fields */
export function removeDekor(dw: Fields, pending: readonly Dekor[], active: number, i: number): Dekore {
  const all = dekoreOf(dw, pending), more = moreOf(dw), wait = [...pending];
  if (all.length < 2 || !all[i]) return { fields: {}, pending: wait, active };
  const nextActive = active > i ? active - 1 : Math.min(active, all.length - 2);
  if (i === 0) {
    const d = all[1]!;
    const first: Fields = { wallCladdingWwDecor: d.decor, wallCladdingWwDecorCustom: d.decorCustom, ...qtyFields(d.qty) };
    if (more.length) return { fields: { ...first, ...moreFields(more.slice(1)) }, pending: wait, active: nextActive };
    wait.shift();
    return { fields: first, pending: wait, active: nextActive };
  }
  if (i - 1 < more.length) return { fields: moreFields(more.filter((_, j) => j !== i - 1)), pending: wait, active: nextActive };
  wait.splice(i - 1 - more.length, 1);
  return { fields: {}, pending: wait, active: nextActive };
}
/** the Dekor chips: "Marmor weiß · 4 Stk", × while there are two or more */
export function chipsOf(dekore: readonly Dekor[], active: number): { name: string; text: string; pressed: boolean; removable: boolean; img: string | undefined }[] {
  return dekore.map((d, i) => {
    const code = codeOf(d) ?? (i === 0 && !d.decor ? "WS203" : null), name = code ? nameOf(code) : d.decorCustom.trim() || "Anderes Dekor";
    return { name, text: `${name} · ${plates(d)} Stk`, pressed: i === active, removable: dekore.length > 1, img: swatchOf(code) || undefined };
  });
}
/** further Dekors with plates but no valid Dekor-Nr.: not priced (the red line under the plates, as on the wall) */
export function badDekore(dw: Fields): string | null {
  if (supplierOf(dw) !== "ww") return null;
  const bad = moreOf(dw).filter((d) => !codeOf(d) && plates(d) > 0);
  if (!bad.length) return null;
  const n = bad.reduce((a, d) => a + plates(d), 0);
  const txt = [...new Set(bad.map((d) => d.decorCustom.trim()).filter(Boolean))].join(", ");
  return `${n} ${n === 1 ? "Platte" : "Platten"} mit ungültiger Dekor-Nr.${txt ? ` (${txt})` : ""} – fehlen im Preis.`;
}

// ---- VIGOUR formats ----
export interface Option { size: string; qty: number; covered: number; waste: number }
export interface Suggestion { area: number; options: Option[]; best: string }
/** A card per format for the area; the least offcut is recommended (the wide one on a tie) */
export function suggestion(dw: Fields): Suggestion | null {
  const area = areaOf(dw);
  if (area <= 0) return null;
  const options = ["997", "1497"].map((s) => { const qty = Math.ceil(area / PANEL_M2[s]!); return { size: s, qty, covered: qty * PANEL_M2[s]!, waste: qty * PANEL_M2[s]! - area }; });
  return { area, options, best: options[1]!.waste <= options[0]!.waste ? "1497" : "997" };
}
const eur = (n: number) => `${m2(n)} €`;
export interface Card extends Option { widthMm: number; heightMm: number; title: string; best: boolean; selected: boolean; count: string; coverage: string; price: string; unit: string; label: string }
/** the VIGOUR cards as the page shows them (winwall has plates instead). `prices`: net price per article */
export function cardsOf(dw: Fields, s: Suggestion | null, prices: Record<string, number> = {}): Card[] {
  if (supplierOf(dw) === "ww" || !s) return [];
  const picked = String(dw.wallCladdingPanelSize ?? ""), art = articlesOf(dw);
  return s.options.map((o) => {
    const selected = picked === o.size, unit = prices[art[o.size as "997" | "1497"]] || 0;
    return { ...o, widthMm: Number(o.size), heightMm: PANEL_HEIGHT_MM, title: `${o.size}×${PANEL_HEIGHT_MM} mm`, best: s.best === o.size, selected, count: `${o.qty} Stück`, coverage: `${m2(o.covered)} m² abgedeckt · ${m2(o.waste)} m² Verschnitt`, price: unit > 0 ? eur(unit * o.qty) : "", unit: unit > 0 ? `(${eur(unit)} / Stk.)` : "", label: selected ? "✓ Ausgewählt" : "Auswählen" };
  });
}

// ---- changes ----
/** what every change on this step stores for the leftovers older offers may still credit (owner 2026-12-02: none) */
export const NO_LEFTOVER: Fields = { wallCladdingUseLeftover: undefined, wallCladdingLeftoverM2: "" };
/** an older offer that still credits the wall's leftovers (the price honours the two fields until they are cleared) */
export const creditsLeftover = (dw: Fields): boolean => !!dw.wallCladdingUseLeftover || num(dw.wallCladdingLeftoverM2) > 0;
/** the change an older offer's first write gets on top: the floor priced with plates again. winwall: plates that
 *  were the proposal for the area minus the credit (or none) become the proposal for the whole area; VIGOUR: the
 *  picked format gets at least the panels for the whole area, none picked → the recommended card. Hand-set plates stay. */
function withoutLeftover(dw: Fields, next: Fields, change: Fields): Fields {
  if (!creditsLeftover(dw) || !num(next.wallCladdingArea)) return {};
  if (supplierOf(next) === "ww") {
    if ("wallCladdingWwQty" in change) return {};
    const cur = qtyOf(next), before = bestOf(Math.max(0, areaOf(next) - num(dw.wallCladdingLeftoverM2) - moreM2(next))), best = proposalOf(next);
    return (!sum(cur) || sameQty(cur, before)) && !sameQty(cur, best) ? qtyFields(best) : {};
  }
  if ("wallCladdingQty" in change || "wallCladdingPanelSize" in change) return {};
  const s = suggestion(next);
  if (!s) return {};
  const o = s.options.find((x) => x.size === String(next.wallCladdingPanelSize ?? ""));
  if (!o) return pickCard(s.options.find((x) => x.size === s.best)!);
  return num(next.wallCladdingQty) < o.qty ? { wallCladdingQty: String(o.qty) } : {};
}
/** What follows from every change in this mode: the leftover fields of an older offer are cleared
 *  (`NO_LEFTOVER`, with `withoutLeftover`). winwall: with `last` given (the area, the decor or the line
 *  changed) the plates follow the proposal (`follow`); another line starts without a known proposal. */
export function settled(dw: Fields, change: Fields, last?: Qty | null): Fields {
  const out: Fields = { ...change, ...NO_LEFTOVER };
  Object.assign(out, withoutLeftover(dw, { ...dw, ...out }, change));
  const next = { ...dw, ...out };
  if (supplierOf(next) === "ww" && last !== undefined) Object.assign(out, follow(next, "wallCladdingSupplier" in change && supplierOf(dw) !== "ww" ? null : last));
  return out;
}
/** another line: format, quantity and plates belong to the line that is left */
export const setSupplier = (dw: Fields, to: Supplier): Fields => (supplierOf(dw) === to ? {} : { wallCladdingSupplier: to, wallCladdingPanelSize: "", wallCladdingQty: "", wallCladdingWwQty: "", ...(dw.wallCladdingWwMore ? { wallCladdingWwMore: "" } : {}) });
export const pickCard = (o: Pick<Option, "size" | "qty">): Fields => ({ wallCladdingPanelSize: o.size, wallCladdingQty: String(o.qty) });
export const setQty = (text: string): Fields => ({ wallCladdingQty: String(Number(text) || 0) });

// ---- "Ihre Auswahl" ----
export interface Selected { name: string; meta: string; price: string; /** `price` without money (Kundenmodus); absent: `price` holds none */ plain?: string; img: string; stock?: { qty: number; inStock: boolean; text: string } | null; own?: number }
export interface Full { name?: string; netPrice?: number; stockQuantity?: number | null; stockText?: string | null; image?: string }
/** `full`: the catalogue's data of the VIGOUR article; `adhesive`: the unit price of the adhesive; `own`: our own stock per article */
export function selection(dw: Fields, full: Full | null | undefined, adhesive: number, own: Record<string, number> = {}): Selected[] {
  const rows: Selected[] = [], qty = num(dw.wallCladdingQty), area = areaOf(dw), ww = supplierOf(dw) === "ww";
  const colour = COLORS.find((c) => c.value === colorOf(dw)), dec = decorOf(dw);
  if (ww) {
    // one row per Dekor with plates (a further Dekor without a valid number is not priced: no row)
    dekoreOf(dw).forEach((d, i) => {
      const dd = i ? decorOf(asFields(d)) : dec;
      if (i && !dd.code) return;
      const code = dd.code || "WS203";
      const lines = winwallOrderLines(code, i ? d.qty : qtyOf(dw)) as { productId: string; qty: number; format: { widthCm: number; heightCm: number } }[];
      if (lines.length) rows.push({ name: "Aluverbundplatte", meta: `${dd.label} · Art.-Nr. ${lines.map((l) => l.productId).join(", ")}`, price: lines.map((l) => `${l.qty} × ${l.format.widthCm}×${l.format.heightCm} cm`).join(" · "), img: `/assets/winwall/${code}.jpg` });
    });
  } else if (full) {
    const art = articlesOf(dw)[dw.wallCladdingPanelSize === "1497" ? 1497 : 997], net = Number(full.netPrice) || 0;
    rows.push({
      name: full.name || art, meta: `${colorOf(dw)} · Art.-Nr. ${art}`, price: net ? `${qty > 0 ? `${qty} × ` : ""}${eur(net)}${qty > 1 ? ` = ${eur(net * qty)}` : ""}` : "", plain: qty > 0 ? `${qty} Stück` : "", img: colour?.img || full.image || "",
      stock: { qty: Number(full.stockQuantity) || 0, inStock: Number(full.stockQuantity) > 0, text: full.stockText || (Number(full.stockQuantity) > 0 ? "Der Artikel ist im Lager verfügbar." : "Die Ware ist aktuell nicht verfügbar und muss bestellt werden.") }, own: own[art] || 0,
    });
  }
  if (area > 0) {
    const packs = Math.ceil(area / 0.6 - 1e-12);
    rows.push({ name: "Flächenkleber 600 ml", meta: `Art.-Nr. R_4260602 · 1 Pkg je 0,60 m² · ${m2(area)} m² Boden`, price: adhesive > 0 && !ww ? `${packs} × ${eur(adhesive)} = ${eur(adhesive * packs)}` : `${packs} Pkg`, plain: `${packs} Pkg`, img: "/assets/Flächen-Kleber.PNG" });
  }
  return rows;
}
