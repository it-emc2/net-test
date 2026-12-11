// Duschwanne (Badumbau) — the rules of today's UI (test/fixtures/duschwanne.json,
// v2/scripts/capture-duschwanne.cjs):
//  - the switch: off stores no tray, no accessories and no free item (`trayEnabled: false`);
//    the page keeps what was chosen and it is all there again when switched on
//  - product line: Badolux is `budgetMode: "1"`, Hassmann stores no `budgetMode` (the names the user reads
//    are the brands; "standard" / "premium" stay the internal keys, as today's `data-tier`). A NEW offer
//    preselects Badolux the first time the tray is switched on (`LINE_DEFAULTED`, `defaultLine`); an opened
//    offer never does (absent `budgetMode` = Hassmann, so older offers keep their line).
//    Changing the line drops the picked tray (the other line has other products)
//  - the size is searched in both lines; the active line's three best are offered
//  - a picked tray stores its id (`chosenTrayProductId`, `traySuggestion`) and its size label
//  - a change of the size drops the pick; if it fits the new size it is picked again
//  - accessories are stored by name while ticked; the free item becomes `quickAdd` once it has
//    a name and a price
//  - a Badolux tray (catalogue tray DW…, @oc/pricing hasBadoluxTray) has no Stelzlager (management order
//    2026-12-11): instead of the Stelzlager box the page shows the Unterbau it always comes with, read-only —
//    pricing bills it for every Badolux tray, whatever the stored `stelzlager` says (that value is kept, so a
//    Hassmann tray picked later has its Stelzlager as before)
import type { Tray } from "@oc/api-contract";
import { hasBadoluxTray } from "@oc/pricing";

type Fields = Record<string, unknown>;
export type Line = "premium" | "standard";
export type { Tray };

// ---- the switch ----
/** older offers have no switch: on exactly when something of the tray is in the offer */
export function trayOn(dw: Fields): boolean {
  if (typeof dw.trayEnabled === "boolean") return dw.trayEnabled;
  return !!(dw.chosenTrayProductId || (Array.isArray(dw.quickAdd) && dw.quickAdd.length) || dw.dwCustomName || dw.dwCustomPrice || dw.abdichtSet || dw.drainSet || dw.stelzlager || dw.smallMaterial);
}
export const ACCESSORIES = [
  { name: "abdichtSet", value: "Wannenabdichtband-Set TRWDB", caption: "Wannenabdichtband-Set TRWDB", small: "3,4 m · Nass-/Trockenanbindung, DIN 18534", img: "/assets/4ab307d6db904aac6d543a80540e67ec.jpg" },
  { name: "drainSet", value: "Ablaufgarnitur TRAGD9060", caption: "Ablaufgarnitur TRAGD9060", small: "Rohbauset mit Sifon, BH 60 mm, 90 mm Ablauf", img: "/assets/6cb23edb7f6d925879e1b66555b46953.jpg" },
  { name: "stelzlager", value: "PLA5282", caption: "Stelzlager-Set PLA5282", small: "Plattenlager Pro, justierbar 64–110 mm", img: "/assets/66c7f69e3b6da9039473c86f44789340.jpg" },
  { name: "smallMaterial", value: "Kleinmaterial", caption: "Kleinmaterial", small: "KM02", img: "/assets/f030d384f7446f713c5a34a0633f99fa.jpg" },
] as const;
/** the Standard line shows (and bills) the Siphon Bridge 90 as drain; the stored value is the same */
export const accessoryText = (a: (typeof ACCESSORIES)[number], line: Line) =>
  a.name === "drainSet" && line === "standard" ? { caption: "Siphon Bridge 90 PR95DW001", small: "Badolux · Ablauf 90 mm" } : { caption: a.caption, small: a.small };
/** a Badolux tray is picked: the Unterbau instead of the Stelzlager (always billed with the tray) */
export const badoluxBase = (dw: Fields): boolean => hasBadoluxTray(dw);
export const UNTERBAU = { caption: "Unterbau: 2 Hartschaumplatten und 2K-Schaum", small: "Statt Stelzlager · bei Badolux-Duschwannen immer im Angebot" } as const;
const ALL_ACCESSORIES: Fields =Object.fromEntries(ACCESSORIES.map((a) => [a.name, a.value]));
const CUSTOM_EMPTY: Fields = { dwCustomName: "", dwCustomPrice: "", dwCustomQty: "1", dwCustomId: "" };
/** what is on the page but not stored while the tray is off */
const PARKED = ["quickAdd", "abdichtSet", "drainSet", "stelzlager", "smallMaterial", "traySuggestion", "chosenTrayProductId", "traySize", ...Object.keys(CUSTOM_EMPTY)] as const;

export function switchTray(dw: Fields, on: boolean, parked: Fields | null): { changes: Fields; parked: Fields | null } {
  if (!on) {
    return {
      changes: { trayEnabled: false, quickAdd: undefined, abdichtSet: undefined, drainSet: undefined, stelzlager: undefined, smallMaterial: undefined, traySuggestion: undefined, chosenTrayProductId: null, traySize: "", ...CUSTOM_EMPTY },
      parked: Object.fromEntries(PARKED.filter((k) => k in dw).map((k) => [k, dw[k]])),
    };
  }
  // nothing remembered (a new offer, or one opened with the tray off): all accessories, as the page starts
  return { changes: { trayEnabled: true, ...(parked ?? ALL_ACCESSORIES) }, parked: null };
}

// ---- product line ----
export const lineOf = (dw: Fields): Line => (dw.budgetMode ? "standard" : "premium");
/** the line below the name: today's UI says "guenstig" / "Vigour · Markenqualitaet" there — left out on purpose, the names alone (UX-CHANGES U-042) */
export const LINE_TEXT: Record<Line, { name: string; brand: string; sub: string }> = {
  standard: { name: "Badolux", brand: "Badolux", sub: "" },
  premium: { name: "Hassmann", brand: "Vigour / Hassmann", sub: "" },
};
/** scratch flag (not part of the offer): the first-switch-on default was used up. The store sets it when an offer is
 *  opened (today's restore sets `__dwLineDefaulted`); a new offer starts without it. */
export const LINE_DEFAULTED = "dwLineDefaulted";
/** `keep`: the picked tray belongs to the line being switched to (the cheaper-offer button) */
export const chooseLine = (line: Line, keep = false): Fields =>
  ({ budgetMode: line === "standard" ? "1" : undefined, ...(keep ? {} : { chosenTrayProductId: null, traySuggestion: undefined }) });

// ---- size and search ----
/** "90" / "90,5" → number; nothing usable → null (today's parseNum) */
export function parseDim(v: unknown): number | null {
  const raw = String(v ?? "").trim();
  if (!raw) return null;
  const n = Number(raw.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}
/** the two searches for a size: [Premium (Slate series), Standard (Badolux)]; null: no size entered */
export function searches(w: unknown, l: unknown): { premium: string; standard: string } | null {
  const b = parseDim(w), len = parseDim(l);
  if (b === null && len === null) return null;
  const base = [b !== null ? `w=${b}` : "", len !== null ? `l=${len}` : ""].filter(Boolean).join("&");
  return { premium: `${base}&series=SLA`, standard: `${base}&source=badolux` };
}
/** the size the offer stores for a tray: "120 x 90 x 3 cm" (only with all three measures) */
export const sizeLabel = (p: Tray): string => (p.widthCm && p.lengthCm && p.heightCm ? `${p.widthCm} x ${p.lengthCm} x ${p.heightCm} cm` : "");
export const changeSize = (w: string, l: string): Fields => ({ tray_w_cm: w, tray_l_cm: l, chosenTrayProductId: null, traySuggestion: undefined, traySize: "" });
/** picking a tray; the colour is only for Slate trays — any other goes back to white */
export const pickTray = (p: Tray): Fields => ({ chosenTrayProductId: p.productId, traySuggestion: p.productId, traySize: sizeLabel(p), ...(isSlate(p.productId) ? {} : { trayColor: "Weiss" }) });
export const isSlate = (pid: unknown): boolean => /^SLA/i.test(String(pid ?? "").trim());

// ---- what a result row says ----
/** "Duschwanne Slate 120x90x3cm Mineralguss weiss Nuovvo" → "Slate 120 × 90 × 3 cm, Mineralguss weiß" */
export function shortTrayName(name: unknown): string {
  let s = String(name ?? "").replace(/\bDuschwanne\b/gi, " ").replace(/\bNuovvo\b/gi, " ");
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*[x×]\s*(\d+(?:[.,]\d+)?)(?:\s*[x×]\s*(\d+(?:[.,]\d+)?))?\s*(?:cm)?/i, (_m, a, b, c) => ` ${[a, b, c].filter(Boolean).join(" × ")} cm,`);
  s = s.replace(/\bweiss\b/gi, "weiß").replace(/\s+/g, " ").replace(/\s+,/g, ",").trim();
  return s.replace(/,$/, "") || String(name ?? "");
}
/** Badolux trays are the Riviera series */
export function badoluxTrayName(p: Tray): string {
  const dims = [p.widthCm, p.lengthCm, p.heightCm].filter(Boolean).map((v) => String(v).replace(".", ","));
  return dims.length >= 2 ? `Riviera ${dims.join(" × ")} cm` : shortTrayName(p.name || p.productId);
}
export const trayTitle = (p: Tray, line: Line): string => (line === "standard" ? badoluxTrayName(p) : shortTrayName(p.name || p.productId || "Duschwanne"));
export const euro = (n: unknown): string => Number(n).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const priceText = (p: Tray): string => (p.price != null ? `${euro(p.price)} €` : "");
const SOON: Record<number, string> = { 3: "Verbundhaus 2–5 Tage", 6: "Zentrallager 24 h", 9: "Nachtverbund bis 18 Uhr" };
/** stock, only for articles the stock database knows */
export function stockText(p: Tray): { kind: "in" | "soon" | "out"; text: string } | null {
  if (p.stockQuantity == null && p.stockText == null) return null;
  const qty = Number(p.stockQuantity) || 0;
  if (qty > 0) return { kind: "in", text: `${qty} auf Lager` };
  const soon = SOON[Number(p.stockSymbol)];
  return soon ? { kind: "soon", text: soon } : { kind: "out", text: "Auf Bestellung" };
}
/** size and article number, where the title does not say them already */
export function trayExtras(p: Tray, title: string): string {
  const size = [p.widthCm, p.lengthCm].filter(Boolean).join(" × "), rev = [p.lengthCm, p.widthCm].filter(Boolean).join(" × ");
  return [size && !title.includes(size) && !title.includes(rev) ? `${size} cm` : "", p.articleNumber ? `Art.-Nr. ${p.articleNumber}` : ""].filter(Boolean).join(" · ");
}

/** A Premium tray is picked and Badolux has the same size cheaper → the offer to switch. */
export function cheaper(picked: Tray | undefined, standard: readonly Tray[]): { tray: Tray; text: string; detail: string } | null {
  if (!picked) return null;
  const key = (p: Tray) => [Number(p.widthCm), Number(p.lengthCm)].sort((a, b) => a - b).join("x");
  const alt = standard.filter((b) => key(b) === key(picked) && Number.isFinite(Number(b.price))).sort((a, b) => Number(a.price) - Number(b.price))[0];
  const save = alt ? Number(picked.price) - Number(alt.price) : 0;
  if (!alt || !(save >= 0.01)) return null;
  return {
    tray: alt, text: `Diese Größe gibt es auch als Badolux — ${euro(save)} € günstiger.`,
    detail: `${badoluxTrayName(alt)} · ${euro(alt.price)} € statt ${euro(picked.price)} € (Duschwanne, netto). Die Ablaufgarnitur wechselt dabei zur Siphon Bridge 90, statt der Stelzlager kommt der Unterbau aus Hartschaumplatten und 2K-Schaum.`,
  };
}

// ---- accessories, quantity, free item ----
export const toggleAccessory = (name: string, value: string, on: boolean): Fields => ({ [name]: on ? value : undefined });
export const stepQty = (qty: unknown, delta: number): Fields => {
  const v = parseInt(String(qty), 10) || 8;
  const next = v + delta;
  return next >= 1 && next <= 99 ? { stelzlagerQty: String(next) } : {};
};
/** the free item: in the offer (`quickAdd`) once it has a name and a price */
export function customItem(dw: Fields, change: Fields): Fields {
  const c = { ...dw, ...change };
  const name = String(c.dwCustomName ?? "").trim(), price = String(c.dwCustomPrice ?? "").trim();
  return { ...change, quickAdd: name && price ? [{ label: name, price, qty: Math.max(1, parseInt(String(c.dwCustomQty), 10) || 1), productId: String(c.dwCustomId ?? "").trim() }] : undefined };
}

// ---- the picture of a tray (row and "Ihre Auswahl") ----
// The catalog has no picture per article. Order:
//  1. `image` on the Products document (path under /assets/… or a full URL) — a picture added later needs no code change
//  2. the series picture today's UI already has: Slate (Hassmann, `SLA…`) = the Slate photo in its colour
//     (src/public/assets/slate-color-<farbe>.jpg); Badolux (Riviera, `DW…`, source "badolux") = src/public/assets/badolux/riviera.webp
//  3. none (or the file is missing) → a neutral outline in the tray's width : length ratio
export const RIVIERA_IMAGE = "/assets/badolux/riviera.webp";
export function trayImage(p: Tray | undefined, pid: unknown, line: Line, color = "Weiss"): string | null {
  const id = String(p?.productId ?? pid ?? "");
  if (isSlate(id) && color !== "Weiss") return colorImage(color); // the colour picked shows (no catalog picture per colour)
  const own = typeof p?.image === "string" ? p.image.trim() : "";
  if (own) return own;
  if (isSlate(id)) return colorImage("Weiss");
  const badolux = p?.source != null ? String(p.source).toLowerCase() === "badolux" : line === "standard";
  return badolux && /^DW/i.test(id) ? RIVIERA_IMAGE : null;
}
// ---- the two series, shown before any size is typed (owner 2026-11-30) ----
// Each line has ONE picture and ONE height for all its trays (catalogue: every Slate tray 3 cm,
// every Badolux Riviera tray 2,6 cm), so both can be shown to the customer at once.
export const SERIES_PICTURES: readonly { line: Line; src: string; name: string; heightCm: number }[] = [
  { line: "standard", src: RIVIERA_IMAGE, name: "Badolux · Riviera", heightCm: 2.6 },
  { line: "premium", src: "/assets/slate-color-weiss.jpg", name: "Hassmann · Slate", heightCm: 3 },
];
export const seriesHeight = (cm: number): string => `Höhe ${String(cm).replace(".", ",")} cm`;
/** width and length for the outline: the tray's numbers, else the stored size label ("120 x 90 x 3 cm") */
export function trayFootprint(p: Tray | undefined, label?: unknown): { w: number; l: number } | null {
  const w = Number(p?.widthCm), l = Number(p?.lengthCm);
  if (w > 0 && l > 0) return { w, l };
  const m = String(label ?? "").match(/(\d+(?:[.,]\d+)?)\s*x\s*(\d+(?:[.,]\d+)?)/i);
  return m ? { w: parseDim(m[1])!, l: parseDim(m[2])! } : null;
}

// ---- "Ihre Auswahl" ----
export const COLORS = [
  { value: "Weiss", label: "Weiß" }, { value: "Elfenbein", label: "Elfenbein" }, { value: "Steingrau", label: "Steingrau" },
  { value: "Beton", label: "Beton" }, { value: "Anthrazit", label: "Anthrazit" }, { value: "Schwarz", label: "Schwarz" },
] as const;
export const colorImage = (value: string) => `/assets/slate-color-${value.toLowerCase()}.jpg`;
export function summary(dw: Fields, tray: Tray | undefined, line: Line): { title: string; sub: string; price: string; items: string[] } | null {
  const pid = String(dw.chosenTrayProductId ?? "");
  if (!pid) return null;
  const color = COLORS.find((c) => c.value === dw.trayColor) ?? COLORS[0];
  const slate = isSlate(pid);
  let title = tray ? trayTitle(tray, line) : String(dw.traySize || pid);
  if (slate && color.value !== "Weiss") title = title.replace(/\bwei(?:ß|ss)/i, color.label); // Slate names always say "weiß"
  const kind = slate ? `Slate · Farbe ${color.label}` : line === "standard" ? "Badolux · extraflach" : "Hassmann";
  const sub = [kind, `Art.-Nr. ${tray?.articleNumber || pid}`].join(" · ");
  // the catalogue price on its own: the page hides it in the Kundenmodus (shown as „ · <price>“ after `sub`)
  const price = tray ? priceText(tray) : "";
  const base = badoluxBase(dw);
  const items = ACCESSORIES.flatMap((a) =>
    a.name === "stelzlager" && base ? [UNTERBAU.caption]
    : dw[a.name] ? [(a.name === "stelzlager" ? `${dw.stelzlagerQty || 8} × ` : "") + accessoryText(a, line).caption] : []);
  return { title, sub, price, items };
}
