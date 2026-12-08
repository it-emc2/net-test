// „Handlauf-Zeichnung“ (ADR 045) — the drawings of an offer's Handläufe as HTML for the PDF engine
// (pure). For the customer and the Bitrix deal, so it carries NO prices, no purchase data and never
// the variant's name (variant names never appear on customer documents): per configuration with a
// drawing (`hl.hlConfigurator.state[i].plan`) its name, area, hand side and length, the top and
// the side view (@oc/domain/handlauf-plan, the same geometry as the page) and the parts with
// quantity and unit. The parts are read from the stored state (the entry key's label part), so no
// catalogue is needed. Everything printed is escaped.
import { formatDecimal, planLength, planOf, sideViewSvg, topViewSvg, type Ghost, type Plan } from "@oc/domain/handlauf-plan";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
type Fields = Record<string, any>;

export const SHEET_TITLE = "Handlauf-Zeichnung";
export const SHEET_FOOTER = "Schematische Darstellung, nicht maßstäblich.";
export const SHEET_MARGINS = { top: "12mm", bottom: "12mm", left: "15mm", right: "15mm" };

export interface PartRow { article: string; name: string; qty: number; unit: "m" | "Stk." }
export interface Drawn { name: string; area: string; plan: Plan; parts: PartRow[]; ghosts: Ghost[] }

/** the parts of a stored entry key (`family::productId::label`) */
const keyParts = (key: string) => { const [family = "", id = "", label = ""] = key.split("::"); return { family, id, label: label || id || key }; };
/** the supplier's article number: the product id without the `FF_` prefix (FF_H04 → H04, FF_10 → 10) */
export const articleOf = (productId: string): string => productId.replace(/^FF_/i, "");
/** a tube says what it is: family (with a space before „mm“) and decor, e.g. „Stahlrohr 35 mm · Silber matt“ */
const tubeName = (family: string, label: string) => {
  const fam = family.replace(/(\d)mm\b/, "$1 mm");
  return !fam || label.startsWith(fam) || label.startsWith(family) ? label : `${fam} · ${label}`;
};
const positive = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : 0; };

/** the parts of one stored configuration (as the position list shows them, without prices) */
export function partsOf(s: Fields): PartRow[] {
  const out: PartRow[] = [];
  for (const [k, m] of Object.entries((s?.tubes ?? {}) as Fields)) if (positive(m)) { const e = keyParts(k); out.push({ article: articleOf(e.id), name: tubeName(e.family, e.label), qty: positive(m), unit: "m" }); }
  for (const [k, q] of Object.entries((s?.fittings ?? {}) as Fields)) if (positive(q)) { const e = keyParts(k); out.push({ article: articleOf(e.id), name: e.label, qty: positive(q), unit: "Stk." }); }
  for (const x of Array.isArray(s?.sonderprodukte) ? s.sonderprodukte : []) if (x?.name && positive(x?.qty)) out.push({ article: String(x.articleId ?? "").trim() || "—", name: String(x.name), qty: positive(x.qty), unit: "Stk." });
  return out;
}

/** the configurations of an offer that have a drawing (none → []) */
export function drawnOf(offer: Fields): Drawn[] {
  const state = offer?.hl?.hlConfigurator?.state;
  const list = (Array.isArray(state) ? state : []).map((s: Fields, i: number) => ({ s, plan: planOf(s?.plan), name: String(s?.name || `Handläufe ${i + 1}`), area: String(s?.area || "") }));
  const withPlan = list.filter((x): x is typeof x & { plan: Plan } => !!x.plan);
  return withPlan.map((x) => ({
    name: x.name, area: x.area, plan: x.plan, parts: partsOf(x.s),
    // the other rails of the same staircase, faint in the top view (as on the page)
    ghosts: x.plan.stair ? withPlan.filter((o) => o !== x && o.plan.stair === x.plan.stair && o.area === x.area).map((o) => ({ name: o.name, plan: o.plan })) : [],
  }));
}

const AREA: Record<string, string> = { inside: "Innen", outside: "Außen" };
const metres = (v: number) => `${v.toFixed(2).replace(".", ",")} m`;

function section(d: Drawn, i: number): string {
  const facts = [AREA[d.area], `Handlauf ${d.plan.side === "l" ? "links" : "rechts"}`, `Gesamtlänge ${metres(planLength(d.plan))}`].filter(Boolean).join(" · ");
  const rows = d.parts.map((p) => `<tr><td class="art">${esc(p.article || "—")}</td><td>${esc(p.name)}</td><td class="num">${esc(formatDecimal(p.qty))}</td><td>${p.unit}</td></tr>`).join("");
  return `<section class="hl"${i > 0 ? ' style="break-before: page"' : ""}>
  <h2>${esc(d.name)}</h2>
  <p class="facts">${esc(facts)}</p>
  <h3>Draufsicht · Pfeil zeigt treppauf</h3>
  <div class="fig">${topViewSvg(d.plan, { ghosts: d.ghosts, id: `t${i}`, free: false })}</div>
  <h3>Seitenansicht (abgewickelt)</h3>
  <div class="fig">${sideViewSvg(d.plan, { id: `s${i}`, free: false })}</div>
  ${rows ? `<table><thead><tr><th class="art">Art.-Nr.</th><th>Teil</th><th class="num">Menge</th><th>Einheit</th></tr></thead><tbody>${rows}</tbody></table>` : ""}
  <p class="foot">${esc(SHEET_FOOTER)}</p>
</section>`;
}

export interface SheetHead { offerNumber: string; today: Date }

export function sheetHtml(drawn: readonly Drawn[], h: SheetHead): string {
  const date = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" }).format(h.today);
  const meta = [h.offerNumber ? `Angebot ${h.offerNumber}` : "", `Stand ${date}`].filter(Boolean).join(" · ");
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${esc(SHEET_TITLE)}${h.offerNumber ? ` ${esc(h.offerNumber)}` : ""}</title><style>
@page { size: A4; margin: ${SHEET_MARGINS.top} ${SHEET_MARGINS.right} ${SHEET_MARGINS.bottom} ${SHEET_MARGINS.left}; }
* { box-sizing: border-box; }
html, body { margin: 0; background: #fff; color: #1f2937; }
body { font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt; line-height: 1.35; }
h1 { font-size: 17pt; margin: 0; }
.meta { margin: 0 0 4mm; color: #5b6472; }
.hl { display: flex; flex-direction: column; gap: 2mm; break-inside: avoid; }
h2 { font-size: 13pt; margin: 0; }
h3 { font-size: 10pt; font-weight: 400; color: #5b6472; margin: 1mm 0 0; }
.facts { margin: 0; font-weight: 700; }
.fig { border: 0.3mm solid #c9ced6; border-radius: 2mm; padding: 2mm; display: flex; justify-content: center; }
.fig svg { width: 100%; height: auto; max-height: 85mm; }
table { border-collapse: collapse; width: 100%; margin-top: 2mm; }
th, td { border-bottom: 0.2mm solid #c9ced6; padding: 1mm 2mm; text-align: left; }
th { font-weight: 700; }
.num { text-align: right; }
.art { white-space: nowrap; width: 1%; }
.foot { margin: 2mm 0 0; font-size: 9.5pt; color: #5b6472; }
</style></head><body>
<header><h1>${esc(SHEET_TITLE)}</h1><p class="meta">${esc(meta)}</p></header>
${drawn.map(section).join("\n")}
</body></html>`;
}
