// Wandverkleidung „Ihre Auswahl“ — what today's UI shows under the step (script.js initWvProductCard):
//  - VIGOUR (and Badolux, which keeps no VIGOUR panels): one block per panel — per width that is on
//    the main panel (its colour: `wvColor_<width>`, else `wvColor`, else Marmor weiß; quantity
//    `wvQty<width>`), then the extra colours of the 997 and the 1497 width (only with a quantity
//    and a known colour). Sonderdruck panels have no block
//  - a block: the colour's tile picture (else the catalogue's), the catalogue name (else the
//    article number), „<colour> · Art.-Nr. <article>“, „<n> × <net price> €“ („= <total> €“ from
//    two panels on), the catalogue's stock („<n> Auf Lager“ / „0 Auf Bestellung“) and our own
//    stock („<n> Im eigenen Lager“). Only articles the catalogue knows get a block; none: no card
//  - winwall: one block for the first row's decor with its plates per format, the purchase total
//    „Einkauf netto, ohne Zubehör“ (older offers without rows: the decor and plate fields)
//  - v2: the net prices and our own stock are internal (Kundenmodus: the quantity instead)
import { WINWALL_CATALOG, winwallOrderLines } from "@oc/pricing";
import { COLORS, articlesFor } from "../fussboden/wand.js";
import { VG_COLORS } from "./colors.js";
import { decorCode, lineOf, rowsOf } from "./rules.js";

type Fields = Record<string, unknown>;
/** the catalogue's data of one VIGOUR article (`/api/vigor-prices?full=1`) */
export interface Full { name?: string; netPrice?: number; stockQuantity?: number | null; stockText?: string | null; image?: string | null }
export interface Picked {
  name: string; meta: string;
  /** with money (internal); `plain`: the same without money for the Kundenmodus */
  price: string; plain: string;
  img: string;
  stock: { qty: number; inStock: boolean; text: string } | null;
  /** our own stock of the article (internal) */
  own: number;
}
interface Panel { color: string; qty: number; art: string }

const SIZES = [997, 1497] as const;
const SONDER = "sonderdekor";
const key = (c: unknown) => String(c ?? "").trim().toLowerCase();
const known = (c: string) => COLORS.some((x) => key(x.value) === c);
export const eur = (n: number): string => `${n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;

/** the VIGOUR panels of the offer, in today's order */
export function panelsOf(wv: Fields): Panel[] {
  if (lineOf(wv) === "ww") return [];
  const table = (wv.panelConfigs ?? {}) as Record<string, { enabled?: boolean; qty?: unknown; extras?: { color?: unknown; qty?: unknown }[] }>;
  const extraColors = (wv.extraColors ?? {}) as Record<string, { color?: unknown; qty?: unknown }[]>;
  const global = key(wv.wvColor) || "marmor weiß";
  const on = (size: number) => table[`${size}x2550`]?.enabled === true;
  const out: Panel[] = [];
  for (const size of SIZES) {
    if (!on(size)) continue;
    const color = key(wv[`wvColor_${size}`]) || global;
    if (color !== SONDER) out.push({ color, qty: Number(wv[`wvQty${size}`] ?? table[`${size}x2550`]?.qty) || 0, art: articlesFor(color)[size] });
  }
  for (const size of SIZES) {
    if (!on(size)) continue;
    for (const e of extraColors[`${size}x2550`] ?? table[`${size}x2550`]?.extras ?? []) {
      const qty = Math.round(Number(e.qty)) || 0, color = key(e.color);
      if (qty > 0 && color && color !== SONDER && known(color)) out.push({ color, qty, art: articlesFor(color)[size] });
    }
  }
  return out;
}
/** the articles whose catalogue data the card needs */
export const articlesOfCard = (wv: Fields): string[] => [...new Set(panelsOf(wv).map((p) => p.art))].sort();

function vigour(wv: Fields, full: Record<string, Full | undefined>, own: Record<string, number>): Picked[] {
  return panelsOf(wv).flatMap((p): Picked[] => {
    const d = full[p.art];
    if (!d) return [];
    const tile = VG_COLORS.find((c) => key(c.value) === p.color);
    const net = Number(d.netPrice) || 0, stock = Number(d.stockQuantity) || 0;
    return [{
      name: d.name || p.art,
      meta: `${tile ? `${tile.caption} · ` : ""}Art.-Nr. ${p.art}`,
      price: net ? `${p.qty > 0 ? `${p.qty} × ` : ""}${eur(net)}${p.qty > 1 ? ` = ${eur(net * p.qty)}` : ""}` : "",
      plain: p.qty > 0 ? `${p.qty} Stück` : "",
      img: tile?.img || d.image || "",
      stock: { qty: stock, inStock: stock > 0, text: d.stockText || (stock > 0 ? "Der Artikel ist im Lager verfügbar." : "Die Ware ist aktuell nicht verfügbar und muss bestellt werden.") },
      own: Math.max(0, Number(own[p.art]) || 0),
    }];
  });
}

/** winwall: the first row's decor with all its plates (older offers: the decor and plate fields) */
function winwall(wv: Fields): Picked[] {
  const rows = rowsOf(wv);
  const counts: Record<string, number> = { 13: 0, 15: 0, 16: 0, 17: 0 };
  let code: string | null;
  if (rows.length) {
    code = rows[0]!.code;
    for (const r of rows) if (r.code === code && counts[r.fmt] != null) counts[r.fmt]! += r.qty;
  } else {
    code = decorCode(wv.wvWwDecor === "custom" ? wv.wvWwDecorCustom : wv.wvWwDecor);
    for (const f of Object.keys(counts)) counts[f] = Math.max(0, parseInt(String(wv[`wvWwQty_${f}`] ?? ""), 10) || 0);
  }
  if (!code) return [];
  const lines = winwallOrderLines(code, counts) as { productId: string; qty: number; format: { widthCm: number; heightCm: number; price: number } }[];
  if (!lines.length) return [];
  const name = (WINWALL_CATALOG as Record<string, string>)[code];
  const total = lines.reduce((a, l) => a + l.qty * l.format.price, 0);
  return [{
    name: `Wandverkleidung ${name || "Dekor laut Nummer"}`,
    meta: `${code.slice(0, 2)} ${code.slice(2)} · WV-WW · ${lines.map((l) => `${l.qty} × ${l.format.widthCm}×${l.format.heightCm} cm (${l.productId})`).join(" · ")}`,
    price: `${eur(total)} Einkauf netto, ohne Zubehör`, plain: "",
    img: `/assets/winwall/panel/${code}.jpg`, stock: null, own: 0,
  }];
}

/** The blocks of „Ihre Auswahl“. `full`: the catalogue's data per VIGOUR article; `own`: our own stock per article. */
export function selectionOf(wv: Fields, full: Record<string, Full | undefined> = {}, own: Record<string, number> = {}): Picked[] {
  return lineOf(wv) === "ww" ? winwall(wv) : vigour(wv, full, own);
}
