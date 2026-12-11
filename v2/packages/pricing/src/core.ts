// @oc/pricing — 1:1 TypeScript port of the legacy src/logic/pricing-core.js
// (synced with main@eb3335de, 2026-11-19). Stage 1 (ADR 013): behaviour identical,
// verified by the pricing golden master + differential fuzz test against the legacy JS.
// Only type annotations were added; no logic was changed. Do not "improve" logic here
// without a golden-master rebuild and an ADR.

/** Mongoose-like Product model: only these two query shapes are used. */
export interface PricingProductModel {
  find(q: { productId: { $in: string[] } }): { lean(): Promise<any[]> };
  findOne(q: { productId: string }): { lean(): Promise<any | null> };
}
/** Offer/Draft model as used for snapshot lookups (optional, server only). */
export interface PricingSnapshotModel {
  findOne(q: Record<string, unknown>): any;
}
export interface PricingDeps {
  /** Admin-tunable business numbers. */
  cfg: { get(key: string, fallback?: unknown): any };
  /** articleNumbers → Map<id, netPrice>; an empty Map is the documented fallback. */
  fetchVigourNetPrices: (ids: string[]) => Promise<Map<string, number>>;
  OfferModel?: PricingSnapshotModel;
  DraftModel?: PricingSnapshotModel;
}

/* eslint-disable no-useless-escape */
/* eslint-disable no-empty */
/* eslint-disable no-unused-vars */
// src/logic/pricing-core.js
//
// The pricing rules, with every server-only dependency injected so this file
// can run unchanged in the browser too (see public/pricing-client.js — offline
// the technician still needs a total). Nothing here may import mongoose, the
// config service or the vigor client directly; src/logic/pricing.js is the
// server wiring that supplies them.

// ---------------------------------------------------------------------------
// Wandverkleidung 3.0 — color → Hassmann article-number mapping.
//
// The configurator's color pickers only carry the color *name* (e.g. "Beton
// grau"), so without this table every color falls back to the default article
// (V3WVK09 = Marmor weiß) and the Hassmann CSV orders the wrong color.
//
// Fill in the real Hassmann article number for each color and panel size.
// Keys are the color name exactly as shown in the UI, lower-cased (see
// normalizeWvColorKey). Leave an entry out / null to keep the default fallback.
//
// Example once the supplier list is available:
//   "beton grau": { "997x2550": "V3WVK11", "1497x2550": "V3WV11" },
// ---------------------------------------------------------------------------
// 997x2550 and 1497x2550 Hassmann/VIGOUR article numbers for every color the
// configurator offers. Keys are the UI color name, lower-cased (see
// normalizeWvColorKey).
const WV_COLOR_ARTICLE = {
  "weiß": { "997x2550": "V3WVK07", "1497x2550": "V3WV07" }, // weiss RAL 9016
  "marmor weiß": { "997x2550": "V3WVK09", "1497x2550": "V3WV09" },
  "struktur weiß": { "997x2550": "V3WVK06", "1497x2550": "V3WV06" },
  "stein beige": { "997x2550": "V3WVK01", "1497x2550": "V3WV01" },
  "aragon grau": { "997x2550": "V3WVK22", "1497x2550": "V3WV22" },
  "stein grau": { "997x2550": "V3WVK02", "1497x2550": "V3WV02" },
  "aragon anthrazit": { "997x2550": "V3WVK21", "1497x2550": "V3WV21" },
  "schiefer grau": { "997x2550": "V3WVK08", "1497x2550": "V3WV08" },
  "schwarzwaldeiche hell": { "997x2550": "V3WVK23", "1497x2550": "V3WV23" },
  "stein anthrazit": { "997x2550": "V3WVK03", "1497x2550": "V3WV03" },
  "kalkstein natur": { "997x2550": "V3WVK05", "1497x2550": "V3WV05" },
  "aragon schwarz": { "997x2550": "V3WVK20", "1497x2550": "V3WV20" },
  "sonderdekor": { "997x2550": "V3WVK999", "1497x2550": "V3WV999" }, // Wunschdekor nach Vorlage
  // Discontinued — no longer offered in the UI, but kept so old saved
  // offers/drafts still resolve to the correct Hassmann article on reopen.
  "beton grau": { "997x2550": "V3WVK31", "1497x2550": "V3WV31" },
  "beton grau metallic": { "997x2550": "V3WVK30", "1497x2550": "V3WV30" },
  "metall oxydant": { "997x2550": "V3WVK10", "1497x2550": "V3WV10" },
};

// Colors billed by their own color-specific article (they have a real priced
// row in the internal Products collection); every other mapped color still
// bills through the shared 997x2550-size default until it's added there too.
const WV_PRICED_COLORS = new Set(["marmor weiß", "kalkstein natur", "aragon schwarz"]);

// Successor article → the article it replaces (owner 2026-12-01: AGD9060 is no longer
// orderable, TRAGD9060 follows it). The successor is billed only when the product list has
// it; until then the line falls back to the old article exactly as before, so a successor
// that is not yet created never yields a line without name and price.
const SUCCESSOR_FALLBACK = new Map<string, string>([["TRAGD9060", "AGD9060"]]);

// Unterbau of a Badolux tray (management order 2026-12-11): a Badolux tray needs no
// Stelzlager any more, it sits on rigid foam boards and 2-component foam. Billed for EVERY
// Badolux tray, whether the Stelzlager box is ticked or not (it is ticked by default but can
// be unticked, and no Badolux offer may go out without the base); quantities per tray from
// the business config. Hassmann/Slate trays and a free item keep the Stelzlager as before.
// `price`/`name` are only the fallback while the product list lacks the article: a missing
// product would otherwise bill 0 € without a word (see the resolve step).
export interface BadoluxBaseArticle { productId: string; qtyKey: string; qty: number; name: string; price: number }
export const BADOLUX_BASE: BadoluxBaseArticle[] = [
  { productId: "XPS-KF300-20", qtyKey: "BU_BADOLUX_XPS_QTY", qty: 2, name: "Jackodur KF 300 GL 035 XPS-Platte 20 mm, gefiniert", price: 4.24 },
  { productId: "SOUDAL-2K-400", qtyKey: "BU_BADOLUX_FOAM_QTY", qty: 4, name: "SOUDAL Soudafoam 2K Schnellschaum 400 ml", price: 5.18 },
];
export const BADOLUX_BASE_TEXT = "Unterbau aus Hartschaumplatten und 2K-Schaum";

// "The tray is a Badolux tray": the catalogue tray picked on the Duschwanne page has a DW…
// id — the same test as the Badolux discount, the tray search (only SLA… and DW… are trays)
// and the supplier Kürzel DW-BX. Deliberately NOT `budgetMode` (the Produktlinie switch):
// offers from before the switch carry a DW tray without it, a tray of the other line can stay
// pinned after a switch, and the switch stays on when the tray is switched off.
export function hasBadoluxTray(dusch: any) {
  return /^DW/i.test(String(dusch?.chosenTrayProductId || "").trim());
}

/** quantity of one base article: the business config, else its default; never negative */
export function badoluxBaseQty(cfg: any, b: BadoluxBaseArticle) {
  const n = Number(cfg?.get?.(b.qtyKey, b.qty));
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : b.qty;
}

function normalizeWvColorKey(color: any) {
  return String(color || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

// Resolve the article number for a WV panel color.
// Priority: explicit pid embedded in the value ("pid|color") > mapped article
// number for (color, size) > provided fallback (the size default).
export function resolveWvArticle(size: any, colorDisplay: any, explicitPid: any, fallbackPid: any) {
  if (explicitPid) return explicitPid;
  let key = normalizeWvColorKey(colorDisplay);
  // "Sonderdekor 12345" / "sonderdekor <nr>" all map to the Sonderdekor entry.
  if (key.startsWith("sonderdekor")) key = "sonderdekor";
  const entry = (WV_COLOR_ARTICLE as any)[key];
  const mapped = entry && entry[size];
  return mapped || fallbackPid;
}

// Aufschlag applies only to material we order at Hassmann. Products sourced
// elsewhere are billed through at cost — list their article number here to
// exempt them from the markup (and from the Zuschlag column in the Kalkulation).
// Slate tray colour → vigor article suffix (Weiß is the base article).
const SLATE_COLOR_SUFFIX = {
  Weiss: "",
  Elfenbein: "EF",
  Steingrau: "ST",
  Beton: "BT",
  Anthrazit: "AZ",
  Schwarz: "SW",
};

export const NO_MARKUP_IDS = new Set([
  "DUSCHKORB01", // Duschkorb ohne Bohren, Edelstahl Silber
  "78090000", // Duschhocker mit Soft-Drehsitz und Ablage, max 150 kg
  "140322", // Lieferkosten Badewannentür — logistics fee, not Hassmann material
  "WS-ZUSCHNITT", // winwall Zuschnitt — service, billed at cost
  "WS-FRACHT", // winwall Lieferkosten — logistics fee
  "WS-FRACHT-GROSS", // winwall Lieferkosten Großplatte — logistics fee
]);

// JSON.stringify with object keys sorted at every level, so two payloads with
// the same content but different key insertion order still fingerprint the
// same (plain JSON.stringify does not guarantee that).
function stableStringify(value: any): any {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k): any => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

// Stable fingerprint of the parts of a payload that affect price, so
// computePrices() can tell "nothing priced changed since last save" from
// "recompute". A false mismatch just costs an extra (still-correct) recompute.
// Keramico WP950 panels (Badolux) are 95 × 255 cm. Mirrors the „Bedarf
// berechnen" rule on cleverbad.de, Badolux's own shop: every wall is planned on
// its own in 95-cm strips from its start, the last strip is cut to the rest.
// Offcuts are NOT carried round a corner (the shop's text suggests they are, its
// code doesn't). Shared with the calculator in script.js so the drawing and the
// offer can never disagree.
export const KERAMICO_PANEL_CM = 95;
export const KERAMICO_HEIGHT_CM = 255;
export const KERAMICO_SITUATIONS = {
  wand: { label: "Eine Wand", walls: ["back"] },
  ecke: { label: "Ecke", walls: ["links", "back"] },
  u: { label: "U-Form", walls: ["links", "back", "rechts"] },
};
// Saw cut per height cut: a 51-cm strip fits 4×, not 5×, into one 255-cm panel.
export const KERAMICO_CUT_CM = 0.5;

/**
 * Columns per wall in 95-cm strips (see above). With a cladding height below the
 * panel height, one panel is cut into ⌊(255 + cut) ÷ (height + cut)⌋ strips, so
 * several columns come out of one panel (e.g. 50 cm → 5 strips per panel).
 * `reuse: false` (Sonder-Dekor: the motif runs over the whole panel) keeps one
 * panel per column and only shortens it. Without a height it is the plain rule.
 * `platte` = the panel a column is cut from, `feld` = the column (1-based).
 */
export function keramicoPanelPlan(situation: any, widths = {}, { heightCm = null, reuse = true } = {}) {
  const sit = (KERAMICO_SITUATIONS as any)[situation] ? situation : "wand";
  const panelMm = KERAMICO_PANEL_CM * 10;
  const pieces: any[] = [];
  const walls = planWalls(sit, widths, (key: any, index: any, mm: any) => {
    for (let x = 0; x < mm; x += panelMm) {
      const w = Math.min(panelMm, mm - x);
      pieces.push({ wall: index, key, start: x / 10, breite: w / 10, zuschnitt: w < panelMm - 5, size: KERAMICO_PANEL_CM });
    }
  });
  return finishPlan(sit, walls, pieces, heightCm, reuse);
}

// Vigour Wandverkleidung 3.0 Alu: two widths (997 / 1497 mm), both 2550 mm high.
// Same walls and height rule as Keramico; per wall any mix of the two widths,
// the last piece cut to the rest. The mix is the one that is cheapest for us over
// the whole job (net purchase price per panel, `prices` = { 997, 1497 }; without
// prices the least panel width = least waste), then the fewest pieces.
export const VIGOUR_SIZES = [1497, 997];

// Badolux accessories for the Keramico panels (Standard line, cleverbad.de article
// numbers = our productIds). Quantities are typed by hand.
// Sonder-Dekor (WP007) on the Standard rows: fixed price per panel, the user only names the motif.
export const KERAMICO_SONDER_PRICE = 136;
export const BADOLUX_WV_ACCESSORIES = ["PR101VBM3", "PR47VBM02", "PR59VBM03", "PR59VBM05", "PR59VBM07", "PRI130VBM01", "PRI130VBM02"];
export function vigourPanelPlan(situation: any, widths = {}, { heightCm = null, prices = {} } = {}) {
  const sit = (KERAMICO_SITUATIONS as any)[situation] ? situation : "wand";
  const wallMm: any[] = [];
  const walls = planWalls(sit, widths, (key: any, index: any, mm: any) => wallMm.push({ key, index, mm }));
  // Per wall: for each count of 1497s the fewest 997s that still cover it.
  const options = wallMm.map(({ mm }) => {
    const out: any[] = [];
    for (let b = 0; b <= Math.ceil(mm / 1497); b++) {
      const a = Math.max(0, Math.ceil((mm - b * 1497 - 5) / 997));
      if (!out.some((o) => o.a === a && o.b === b)) out.push({ a, b });
    }
    return out;
  });
  const H = Number(String(heightCm ?? "").replace(",", ".")) || 0;
  const perPanel = H > 0 && H < KERAMICO_HEIGHT_CM - 0.5
    ? Math.max(1, Math.floor((KERAMICO_HEIGHT_CM + KERAMICO_CUT_CM) / (H + KERAMICO_CUT_CM)))
    : 1;
  const unit = { 997: Number((prices as any)[997]) > 0 ? Number((prices as any)[997]) : 99.7, 1497: Number((prices as any)[1497]) > 0 ? Number((prices as any)[1497]) : 149.7 };
  let best: any = null;
  const walk = (i: any, picked: any) => {
    if (i === options.length) {
      const a = picked.reduce((n: any, o: any) => n + o.a, 0);
      const b = picked.reduce((n: any, o: any) => n + o.b, 0);
      const cost = Math.ceil(a / perPanel) * unit[997] + Math.ceil(b / perPanel) * unit[1497];
      if (!best || cost < best.cost - 0.005 || (Math.abs(cost - best.cost) <= 0.005 && a + b < best.n))
        best = { cost, n: a + b, picked: [...picked] };
      return;
    }
    for (const o of options[i]!) walk(i + 1, [...picked, o]);
  };
  walk(0, []);
  const pieces: any[] = [];
  wallMm.forEach(({ key, index, mm }, i) => {
    const { a, b } = best.picked[i];
    let x = 0;
    for (const size of [...Array(b).fill(1497), ...Array(a).fill(997)]) {
      const w = Math.min(size, mm - x);
      if (w <= 0) break;
      pieces.push({ wall: index, key, start: x / 10, breite: w / 10, zuschnitt: w < size - 5, size: size / 10 });
      x += w;
    }
  });
  const plan = finishPlan(sit, walls, pieces, heightCm, true);
  const n = (size: any) => plan.panels.filter((p) => p.size === size / 10).length;
  return { ...plan, qty997: n(997), qty1497: n(1497) };
}

// ---------------------------------------------------------------------------
// winwall Wandverkleidung (3 mm Aluverbund), second supplier next to VIGOUR,
// default for new offers since 2026-10. Article = WS + decor code + format code.
// Net dealer prices: winwall Händlerpreisliste 2026 (Stand 03/2026).
// Every decor of the winwall catalogue 2026 (Prospekt), code → name. Any of them
// can be ordered via "Anderes Dekor"; WS and NW (Naturstein) both exist.
export const WINWALL_CATALOG = {
  WS000: "weiß",
  WS002: "blütenweiß",
  WS101: "cremeweiß",
  WS004: "papyrusweiß",
  WS130: "beige",
  WS005: "silbergrau",
  WS047: "hellblau",
  WS160: "ocean",
  WS151: "lindgrün",
  WS132: "sand",
  WS120: "hellgrau",
  // Plain colours on winwall.com that were missing here (2026-11-18).
  WS023: "koralle",
  WS046: "türkis",
  WS081: "sand (Basics)",
  WS110: "elfenbein",
  WS121: "grau",
  WS140: "hellblau (Trend)",
  WS170: "lachs",
  WS233: "Beton",
  WS232: "Beton hell",
  WS234: "Beton dunkel",
  WS229: "Struktur steingrau",
  WS228: "Struktur hellgrau",
  WS226: "Struktur dunkelgrau",
  WS227: "Struktur anthrazit",
  WS213: "Lava",
  WS243: "Beton weiß",
  WS503: "Beton gespachtelt light",
  WS502: "Beton gespachtelt grey",
  WS501: "Beton gespachtelt dark",
  WS504: "Beton gespachtelt mediterran",
  WS203: "Marmor weiß",
  WS204: "Marmor grau",
  WS202: "Marmor gelb",
  WS214: "Kalkstein",
  WS212: "Jura Marmor",
  WS219: "Sandstein geschliffen",
  WS210: "Feinsteinzeug",
  WS225: "Kalkstein beige",
  NW220: "Limestone ivory",
  NW221: "Limestone taupe",
  NW222: "Limestone pearl",
  NW215: "Marble Pur",
  NW230: "Marble Copper Vein",
  NW216: "Marble Alabaster",
  NW218: "Marble Graphite",
  WS293: "Ahorn Norwegen",
  WS280: "Kernbuche",
  WS294: "Kirsche",
  WS292: "Walnuss",
  WS299: "Altholz Planken",
  WS297: "Scandi Style",
  WS281: "Zebrano",
  WS282: "Manio",
  WS296: "Altholz",
  WS298: "Rosewood",
  WS290: "Eiche hell",
  WS291: "Eiche rustikal",
  WS289: "Eiche dunkel",
  WS240: "Backstein",
  WS350: "Vintage Fliesen grau",
  WS247: "Steinwand beige",
  WS248: "Steinwand grau",
  WS242: "Verblender bunt",
  WS241: "Verblender beige",
  WS271: "Zementfliesen Portugal",
  WS351: "Vintage Fliesen beige",
  WS270: "Fliesen Heritage",
  WS405: "Ornament bronze",
  WS403: "soft Rhombus black-gold",
  WS260: "Leinen salbei",
  WS401: "Violett",
  WS330: "Leder Buffalo",
  WS257: "Lochblech",
  WS261: "Leinen creme",
  WS332: "Leder vintage",
  WS402: "Gold",
  WS258: "Riffelblech",
  WS251: "Rost",
  WS254: "Rost braun",
  WS302: "Nordsee",
  WS301: "Düne",
  WS309: "Birkenwald",
  WS411: "Wand der Kunst",
  WS408: "Märchenwald",
  WS407: "Seehund Otto",
  WS406: "Flip-Flops",
  WS409: "yellow duck",
  WS410: "Colorful shapes",
};
// The decors shown as tiles (agreed 2026-10-30). Older offers may hold other
// codes (e.g. WS204) — they reopen under "Anderes Dekor".
export const WINWALL_DECORS = ["WS000", "WS243", "WS503", "WS228", "WS229", "WS227", "WS203", "WS219",
  "NW220", "NW222", "WS225", "NW215", "NW216", "WS210", "WS290"].map((code) => ({ code, name: (WINWALL_CATALOG as any)[code] }));

// "ws 233" / "NW220" / digits only ("230": NW when the catalog has NW230, else WS —
// saved before 2026-10-30 as digits = WS) / article no. from the Muster ("23013" or
// "NW 23013" = decor 230 + format 13, ANG2026-1117-115333) → "NW230"; else null.
const WW_TYPED = /^(WS|NW)?(\d{3})(\d{2})?$/;
export function winwallDecorCode(v: any) {
  const m = String(v ?? "").replace(/\s+/g, "").toUpperCase().match(WW_TYPED);
  if (!m || (m[3] && !WINWALL_SINGLE_FORMATS.includes(m[3]))) return null;
  return m[1] ? m[1] + m[2] : (WINWALL_CATALOG as any)["NW" + m[2]] ? "NW" + m[2] : "WS" + m[2];
}
/** Format code inside a typed article no. ("23013" → "13"); else null. */
export function winwallArticleFormat(v: any) {
  const m = String(v ?? "").replace(/\s+/g, "").toUpperCase().match(WW_TYPED);
  return m?.[3] && WINWALL_SINGLE_FORMATS.includes(m[3]) ? m[3] : null;
}
/** Decor of a Wandverkleidung payload: the tile, or the typed number for "Anderes Dekor". */
export function winwallDecor(wv: any) {
  const code = winwallDecorCode(wv?.wvWwDecor === "custom" ? wv?.wvWwDecorCustom : wv?.wvWwDecor) || "WS203";
  return { code, name: (WINWALL_CATALOG as any)[code] || null };
}
// One entry per panel format = one article (decor + code). winwall has NO two-panel set (owner 2026-12-11):
// every panel is ordered and billed singly. Net purchase prices: management price table 2026-12-11.
export const WINWALL_FORMATS = [
  { code: "13", widthCm: 100, heightCm: 205, price: 111.47 },
  { code: "15", widthCm: 100, heightCm: 250, price: 154.1 },
  { code: "16", widthCm: 125, heightCm: 250, price: 173.53 },
  { code: "17", widthCm: 150, heightCm: 250, price: 246.79 },
];
export const WINWALL_SINGLE_FORMATS = ["13", "15", "16", "17"];
export const WINWALL_EXTRAS = [
  { id: "WS80110", name: "winwall Abschlussprofil 2550 mm, Alu eloxiert", price: 22.68 },
  { id: "WS80111", name: "winwall Inneneckprofil 2550 mm, Alu eloxiert", price: 22.68 },
  { id: "WS80112", name: "winwall Außeneckprofil 2550 mm, Alu eloxiert", price: 22.68 },
  { id: "WS80113", name: "winwall Verbindungsprofil 2550 mm, Alu eloxiert", price: 22.68 },
  { id: "WS80102", name: "winwall Silikonkleber Novasil S800 weiß, Kartusche 290 ml", price: 10.5 },
  // sealing sets (not panel sets): net prices of the management price table 2026-12-11
  { id: "WS80301", name: "winwall Abdichtungsset 5 m² (DIN 18534-1)", price: 135.8 },
  { id: "WS80302", name: "winwall Abdichtungsset 6,25 m² (DIN 18534-1)", price: 166.19 },
  { id: "WS-ZUSCHNITT", name: "winwall Zuschnitt (gerade Schnitte, je Platte)", price: 10 },
  { id: "WS-FRACHT", name: "winwall Lieferkosten je Bestellung", price: 45.5 },
  { id: "WS-FRACHT-GROSS", name: "winwall Lieferkosten Großplatte", price: 85 },
];
export const WINWALL_PROFILES = { abschluss: "WS80110", innenecke: "WS80111", aussenecke: "WS80112", verbindung: "WS80113" };

const wwFormat = (code: any) => WINWALL_FORMATS.find((f) => f.code === code);

/**
 * Panel plan for winwall from the wall widths (same walls and strip rule as the
 * Keramico/Vigour calculator). Up to 205 cm cladding height only 100 × 205 is
 * used — by far the cheapest per cm; above that the cheapest mix of
 * 100/125/150 × 250 over the whole job. Returns `qty` per format code.
 */
export function winwallPanelPlan(situation: any, widths = {}, { heightCm = null } = {}) {
  const sit = (KERAMICO_SITUATIONS as any)[situation] ? situation : "wand";
  const H = Number(String(heightCm ?? "").replace(",", ".")) || 0;
  const low = H > 0 && H <= 205.5;
  const codes = low ? ["13"] : ["17", "16", "15"];
  const panelH = low ? 205 : 250;
  const wallMm: any[] = [];
  const walls = planWalls(sit, widths, (key: any, index: any, mm: any) => wallMm.push({ key, index, mm }));
  const perPanel = H > 0 && H < panelH - 0.5
    ? Math.max(1, Math.floor((panelH + KERAMICO_CUT_CM) / (H + KERAMICO_CUT_CM)))
    : 1;
  // Per wall: counts of the wider formats; the narrowest fills the rest.
  const [narrow, ...wide]: any[] = [...codes].reverse();
  const options = wallMm.map(({ mm }) => {
    const out: any[] = [];
    const rec = (i: any, counts: any, rest: any) => {
      if (i === wide.length) {
        const n = Math.max(0, Math.ceil((rest - 5) / (wwFormat(narrow)!.widthCm * 10)));
        out.push({ ...counts, [narrow]: n });
        return;
      }
      const w = wwFormat(wide[i])!.widthCm * 10;
      for (let c = 0; c <= Math.ceil(rest / w); c++) rec(i + 1, { ...counts, [wide[i]]: c }, Math.max(0, rest - c * w));
    };
    rec(0, {}, mm);
    return out;
  });
  let best: any = null;
  const walk = (i: any, picked: any) => {
    if (i === options.length) {
      const tot = {};
      for (const o of picked) for (const [c, n] of Object.entries(o)) (tot as any)[c] = ((tot as any)[c] || 0) + n;
      const cost = Object.entries(tot).reduce((a, [c, n]) => a + Math.ceil((n as any) / perPanel) * wwFormat(c)!.price, 0);
      const n = Object.values(tot).reduce((a, b) => (a as any) + (b as any), 0);
      if (!best || cost < best.cost - 0.005 || (Math.abs(cost - best.cost) <= 0.005 && (n as any) < best.n)) best = { cost, n, picked: [...picked] };
      return;
    }
    for (const o of options[i]!) walk(i + 1, [...picked, o]);
  };
  walk(0, []);
  const pieces: any[] = [];
  wallMm.forEach(({ key, index, mm }, i) => {
    let x = 0;
    for (const c of codes) {
      for (let k = 0; k < (best.picked[i][c] || 0); k++) {
        const size = wwFormat(c)!.widthCm;
        const w = Math.min(size * 10, mm - x);
        if (w <= 0) break;
        pieces.push({ wall: index, key, start: x / 10, breite: w / 10, zuschnitt: w < size * 10 - 5, size, format: c });
        x += w;
      }
    }
  });
  const plan = finishPlan(sit, walls, pieces, heightCm, true, panelH);
  const qty = {};
  for (const c of codes) (qty as any)[c] = plan.panels.filter((p) => p.size === wwFormat(c)!.widthCm).length;
  return { ...plan, qty };
}

// ---------------------------------------------------------------------------
// Supplier codes (Kürzel) for offer, Bitrix deal and order lists, and the
// "Qualität und Normen" text per product (wording as agreed 2026-10, SW/TR).
export const SUPPLIER_QUALITY = {
  "WV-HM": "Brandklasse B2 nach DIN 4102-1",
  "DW-SL": "Rutschfestigkeit Klasse C nach DIN 51097",
  // ponytail: DW-BX (Badolux) follows once SW has the data sheet; DW-HM / WV-BX have none yet.
};

/**
 * { wv, dw } codes for the materials actually in the offer (null = none).
 * WV: WV-WW winwall · WV-BX Badolux/Keramico · WV-HM Haßmann/VIGOUR.
 * fb (only winwall on the Fußboden tab): WV-WW.
 * DW: DW-SL Slate · DW-BX Badolux · DW-HM Haßmann · DW-FP Freier Posten.
 */
export function supplierCodes(payload: any, lines = []) {
  const has = (cat: any) => lines.some((l) => (l as any)?.category === cat);
  const wv = payload?.wandverkleidung || {};
  const decor = String(wv.wvColor || "").split("|", 1)[0]!.trim();
  const keramico = /^WP/i.test(decor);
  const badoluxLine = wv.wvBudgetMode === "1" || wv.wvBudgetMode === 1 || wv.wvBudgetMode === true;
  // winwall on the Fußboden tab (Wandverkleidung als Fußboden): its own Kürzel for the Fußboden heading.
  const dd = payload?.duschwanne || {};
  const floorWw = !!dd.addWallCladding && dd.wallCladdingSupplier === "ww" && has("Fußboden");
  const wvCode = !has("Wandverkleidung")
    ? floorWw ? "WV-WW" : null
    : keramico || badoluxLine ? "WV-BX"
    : wv.wvSupplier === "ww" ? "WV-WW"
    : "WV-HM";
  const tray = String(payload?.duschwanne?.chosenTrayProductId || "").trim();
  const dwCode = !has("Duschwanne")
    ? null
    : !tray ? "DW-FP"
    : /^SLA/i.test(tray) ? "DW-SL"
    : /^DW/i.test(tray) ? "DW-BX" // same rule pricing uses for the Badolux discount
    : "DW-HM";
  return { wv: wvCode, dw: dwCode, ...(floorWw ? { fb: "WV-WW" } : {}) };
}

// Kürzel per product line (owner 2026-11-27): in the offer each line of these sections carries the
// Kürzel of ITS supplier, only for that supplier's own products — not one per section heading.
export const LINE_CODE_CATEGORIES = ["Fußboden", "Wandverkleidung", "Duschwanne", "Duschabtrennung"];

/**
 * The supplier Kürzel of ONE material line (`materials.lines` / display copies), null = none.
 * Read from the line: productId, hassmannArticle, category, displayOnly.
 *  - winwall (WS…/NW…: plates, profiles, Abdichtungsset, Zuschnitt) → WV-WW, in any of the four sections
 *  - VIGOUR wall panels (V3WV…/V3WVK…, also a floor plate billed under another id whose
 *    hassmannArticle is one), VIGOUR profiles V3A/V3V, TRINNITY Wandabdichtung TRWDSET… → WV-HM
 *  - Badolux/Keramico panels WP…, Badolux wall accessories (BADOLUX_WV_ACCESSORIES) → WV-BX
 *  - Duschwanne: the catalogue tray (SLA… DW-SL, DW… DW-BX, else DW-HM), any other line there
 *    (the Freier Posten) DW-FP
 *  - everything else (Ramsauer adhesive/silicone, floor panels, floor sealing, shower screens,
 *    Aluprofil für Trockenbau …) → null; no codes are defined for those yet.
 * Needs the payload only where the line cannot tell: the catalogue tray vs. a Freier Posten
 * (chosenTrayProductId — the free item's id is typed by the user) and the supplier of the
 * leftover-only floor plate (ADR 031, a line without id: wallCladdingSupplier).
 */
export function lineSupplierCode(line: any, payload: any) {
  const cat = line?.category;
  if (!LINE_CODE_CATEGORIES.includes(cat)) return null;
  const id = String(line?.productId || line?.id || "").trim();
  if (cat === "Duschwanne") {
    const tray = String(payload?.duschwanne?.chosenTrayProductId || "").trim();
    if (!tray || !id.toUpperCase().startsWith(tray.toUpperCase())) return "DW-FP";
    return /^SLA/i.test(tray) ? "DW-SL" : /^DW/i.test(tray) ? "DW-BX" : "DW-HM";
  }
  if (line?.displayOnly && cat === "Fußboden")
    return payload?.duschwanne?.wallCladdingSupplier === "ww" ? "WV-WW" : "WV-HM";
  if (/^(WS|NW)/i.test(id)) return "WV-WW";
  if (/^WP\d/i.test(id) || BADOLUX_WV_ACCESSORIES.includes(id)) return "WV-BX";
  if (/^V3(WVK?\d|A$|V$)/i.test(id) || /^V3WVK?\d/i.test(String(line?.hassmannArticle || "")) || /^TRWDSET/i.test(id)) return "WV-HM";
  return null;
}

/** Panels per format → order lines, one per format at the single price. No sets
 *  (2026-11-16: 4 panels = 4 Stk, no set discount). */
export function winwallOrderLines(decor: any, qtyByFormat = {}) {
  const lines = [];
  decor = winwallDecorCode(decor) || "WS203";
  for (const code of WINWALL_SINGLE_FORMATS) {
    const n = Math.max(0, Math.round(Number((qtyByFormat as any)[code]) || 0));
    if (n) lines.push({ productId: `${decor}${code}`, qty: n, format: wwFormat(code), panels: n });
  }
  return lines;
}

/**
 * Usable winwall leftover from the offcut strips: every plate is cut down to the
 * cladding height, the strip above it (width × (plate height − height)) goes to the
 * floor. Same usable share and minimum as winwallLeftoverM2. Plates shorter than the
 * height give nothing. null below the minimum or without a height.
 */
export function winwallStripLeftoverM2(qtyByFormat = {}, heightCm = 0, usable = 0.8, min = 0.5) {
  const h = Number(heightCm) || 0;
  if (!(h > 0)) return null;
  let strips = 0;
  for (const code of WINWALL_SINGLE_FORMATS) {
    const n = Math.max(0, Math.round(Number((qtyByFormat as any)[code]) || 0));
    const f = wwFormat(code);
    strips += (n * f!.widthCm * Math.max(0, f!.heightCm - h)) / 10000;
  }
  const m2 = Math.round(strips * usable * 100) / 100;
  return m2 >= min && m2 > 0 ? m2 : null;
}

/** Floor plates per winwall format from wallCladdingWwQty ({"13":0,"15":2,…} as JSON); null when absent/empty. */
export function winwallFloorQty(raw: any) {
  let o = raw;
  if (typeof o === "string") { try { o = JSON.parse(o); } catch { return null; } }
  if (!o || typeof o !== "object") return null;
  const q = {};
  for (const code of WINWALL_SINGLE_FORMATS) (q as any)[code] = Math.max(0, Math.round(Number(o[code]) || 0));
  return Object.values(q).some(Boolean) ? q : null;
}

/**
 * Further floor Dekors (wallCladdingWwMore, 2026-11-25): [{decor, decorCustom, qty}] as JSON
 * text or array — decor/decorCustom like wallCladdingWwDecor/-Custom, qty like wallCladdingWwQty.
 * The first Dekor stays in those three fields. → [{code, name, qty}] with plates; an entry
 * without a valid Dekor-Nr. is left out (like a wall row), an absent field gives [].
 */
export function winwallFloorMore(raw: any) {
  let arr = raw;
  if (typeof arr === "string") { try { arr = JSON.parse(arr); } catch { return []; } }
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const r of arr) {
    const code = winwallDecorCode(r?.decor === "custom" ? r?.decorCustom : r?.decor);
    const qty = winwallFloorQty(r?.qty);
    if (code && qty) out.push({ code, name: (WINWALL_CATALOG as any)[code] || null, qty });
  }
  return out;
}

/**
 * Floor covered ONLY by leftovers of the Wandverkleidung (ADR 031, owner 2026-11-26): the floor is
 * on as „Wandverkleidung als Fußboden“, „Reste anrechnen“ is on, no Dekor has plates and an area
 * is typed. The adhesive is billed for that area; no plate is priced.
 */
export function wallCladdingLeftoverOnly(dusch: any) {
  const d = dusch || {};
  const ww = d.wallCladdingSupplier === "ww";
  const wwQty = ww ? winwallFloorQty(d.wallCladdingWwQty) : null;
  const qty = wwQty ? Object.values(wwQty).reduce((a: any, b: any) => a + b, 0) : Number(d.wallCladdingQty || 0) || 0;
  const moreQty = (ww ? winwallFloorMore(d.wallCladdingWwMore) : []).reduce((a: any, m: any) => a + Object.values(m.qty).reduce((x: any, y: any) => x + y, 0), 0);
  return !!d.addWallCladding && !!d.wallCladdingUseLeftover && qty === 0 && moreQty === 0 &&
    (Number(String(d.wallCladdingArea ?? "").replace(",", ".")) || 0) > 0;
}

/**
 * The plate line shown for a leftover-only floor (ADR 031): „- 1 Stk Aluverbundplatte“ in the
 * wording of the bought plate lines (winwall: „— Dekor: <Name> (<WS 229>)“, VIGOUR: „(<Farbe>)“;
 * the floor's own Dekor / colour, none when none is set), no price. DISPLAY ONLY (`displayOnly`):
 * it goes into materialsDisplayDocx (Angebot, PDF, signing page) and never into materials.lines —
 * totals, Aufschlag, order lists, Hassmann CSV, winwall cart, material overview and plate counts
 * do not see it. `note` is for the app (in brackets, hidden in Kundenmodus), never for a document.
 */
export function floorLeftoverLine(dusch: any) {
  if (!wallCladdingLeftoverOnly(dusch)) return null;
  let text = "Aluverbundplatte";
  let color = null;
  if (dusch.wallCladdingSupplier === "ww") {
    const code = winwallDecorCode(dusch.wallCladdingWwDecor === "custom" ? dusch.wallCladdingWwDecorCustom : dusch.wallCladdingWwDecor);
    const name = code ? (WINWALL_CATALOG as any)[code] || null : null;
    if (code) text += ` — Dekor: ${name ? `${name} ` : ""}(${code.slice(0, 2)} ${code.slice(2)})`;
  } else {
    color = String(dusch.wallCladdingColor || "").trim() || null;
    if (color) text += ` (${color})`;
  }
  const label = `- 1 Stk ${text}`;
  return {
    productId: null, name: text, color, qty: 1, unit: null, unitPrice: 0, lineTotal: 0, label, labelLines: [label],
    source: null, finish: null, currentNet: null, hassmannArticle: null, hassmannQty: null, docxHide: false,
    category: "Fußboden", displayOnly: true, note: "aus Resten der Wandverkleidung",
  };
}

/** Puts floorLeftoverLine() into a display list: before the floor's (last) Flächenkleber, else after the last Fußboden line, else at the end. */
export function withFloorLeftoverLine(lines: any[], dusch: any) {
  const line = floorLeftoverLine(dusch);
  if (!line) return lines;
  let at = -1;
  let after = lines.length;
  lines.forEach((l: any, i: number) => {
    if (l?.category !== "Fußboden") return;
    after = i + 1;
    if (l?.productId === "R_4260602") at = i;
  });
  lines.splice(at >= 0 ? at : after, 0, line);
  return lines;
}

/**
 * Usable winwall leftover for the Fußboden: what the ordered wall panels deliver
 * (Σ qty × width × height) minus the wall area, times the usable share. null below
 * the minimum, without a wall area or without panels.
 */
export function winwallLeftoverM2(qtyByFormat = {}, wallAreaM2 = 0, usable = 0.8, min = 0.5) {
  const area = Number(wallAreaM2) || 0;
  if (!(area > 0)) return null;
  let delivered = 0;
  for (const code of WINWALL_SINGLE_FORMATS) {
    const n = Math.max(0, Math.round(Number((qtyByFormat as any)[code]) || 0));
    const f = wwFormat(code);
    delivered += (n * f!.widthCm * f!.heightCm) / 10000;
  }
  const m2 = Math.round(Math.max(0, delivered - area) * usable * 100) / 100;
  return m2 >= min && m2 > 0 ? m2 : null;
}

/**
 * Verbindungsprofile from the wall plan (2026-10-30): only at joints on a straight
 * wall (columns − 1 per wall), none at corners. Abschluss-, Innen- and
 * Außeneckprofile are not calculated — picked by hand.
 */
export function winwallProfileSuggestion(plan: any) {
  const perWall = new Map();
  for (const p of plan?.pieces || []) perWall.set(p.wall, (perWall.get(p.wall) || 0) + 1);
  return { WS80113: [...perWall.values()].reduce((a, n) => a + Math.max(0, n - 1), 0) };
}

/**
 * Area the Abdichtungsset covers (2026-11-12): a typed Wandfläche wins; else the
 * wall area from the calculator (Σ widths × height) plus every panel beyond the
 * wall plan (e.g. one for the WC box); without walls, what the panels cover.
 */
export function winwallSealingArea(wv: any, qtyByFormat = {}) {
  const num = (v: any) => Number(String(v ?? "").replace(",", ".")) || 0;
  const typed = num(wv?.wvArea);
  if (typed > 0) return typed;
  const m2 = (c: any) => (wwFormat(c)!.widthCm * wwFormat(c)!.heightCm) / 10000;
  const q = (c: any) => Math.max(0, Math.round(num((qtyByFormat as any)[c])));
  const plan = winwallPanelPlan(wv?.wvKSituation, { links: wv?.wvKLinks, back: wv?.wvKBack, rechts: wv?.wvKRechts }, { heightCm: wv?.wvKHoehe });
  if (!plan.pieces.length) return WINWALL_SINGLE_FORMATS.reduce((a, c) => a + q(c) * m2(c), 0);
  const H = num(wv?.wvKHoehe) || plan.panelHeightCm;
  const wall = (plan.walls.reduce((a: any, w: any) => a + w.cm, 0) * H) / 10000;
  return wall + WINWALL_SINGLE_FORMATS.reduce((a, c) => a + Math.max(0, q(c) - ((plan.qty as any)[c] || 0)) * m2(c), 0);
}

/** Sealing sets for `areaM2`: one 6,25 m² set for 5–6,25 m², otherwise 5 m² sets until covered. */
export function winwallSealingSets(areaM2: any) {
  const a = Number(areaM2) || 0;
  if (a <= 0) return [];
  if (a > 5 && a <= 6.25) return [{ productId: "WS80302", qty: 1 }];
  return [{ productId: "WS80301", qty: Math.ceil(a / 5 - 1e-9) }];
}

// Abdichtungsset: by area, unless a Menge was typed (wvWwSealingQty, additive) —
// then that many 5-m² sets (WS80301).
function sealingLines(wv: any, area: any) {
  const manual = Math.round(Number(String(wv?.wvWwSealingQty ?? "").replace(",", ".")) || 0);
  return manual > 0 ? [{ productId: "WS80301", qty: manual }] : winwallSealingSets(area);
}

function planWalls(sit: any, widths: any, each: any) {
  return (KERAMICO_SITUATIONS as any)[sit].walls.map((key: any, index: any) => {
    const cm = Number(String(widths?.[key] ?? "").replace(",", ".")) || 0;
    const mm = cm > 0 ? Math.round(cm * 10) : 0;
    if (mm > 0) each(key, index, mm);
    return { key, index, cm: mm / 10 };
  });
}

// Height reuse, panel numbers and cut counts, per panel width (`size`, cm).
function finishPlan(sit: any, walls: any, pieces: any, heightCm: any, reuse: any, panelH = KERAMICO_HEIGHT_CM) {
  const H = Number(String(heightCm ?? "").replace(",", ".")) || 0;
  const low = H > 0 && H < panelH - 0.5;
  const perPanel = low && reuse
    ? Math.max(1, Math.floor((panelH + KERAMICO_CUT_CM) / (H + KERAMICO_CUT_CM)))
    : 1;
  pieces.forEach((p: any, i: any) => { p.feld = i + 1; });
  const panels: any[] = [];
  for (const size of [...new Set(pieces.map((p: any) => p.size))]) {
    pieces.filter((p: any) => p.size === size).forEach((p: any, i: any) => {
      if (i % perPanel === 0) panels.push({ size, strips: 0 });
      p.platte = panels.length;
      panels[panels.length - 1].strips++;
    });
  }
  const gesamt = panels.length;
  // Height cuts: one per strip taken from a panel; the last strip needs none when
  // it ends exactly at the panel's end.
  let hoehenSchnitte = 0;
  if (low) {
    for (const { strips } of panels) {
      const rest = panelH - strips * H - (strips - 1) * KERAMICO_CUT_CM;
      hoehenSchnitte += rest > 0.5 ? strips : strips - 1;
    }
  }
  const breitenSchnitte = pieces.filter((p: any) => p.zuschnitt).length;
  const total = walls.reduce((a: any, w: any) => a + w.cm, 0);
  return {
    situation: sit,
    walls,
    pieces,
    panels,
    panelHeightCm: panelH,
    heightCm: low ? H : null,
    perPanel,
    gesamt,
    breitenSchnitte,
    hoehenSchnitte,
    schnitte: breitenSchnitte + hoehenSchnitte,
    verschnitt: Math.round((pieces.reduce((a: any, p: any) => a + p.size, 0) - total) * 10) / 10,
  };
}

export function computeFingerprint(payload: any) {
  // zusammenfassung (Versandstatus, Checkliste) is workflow state, not a price
  // input — the same reasoning as duschwanne.trayEnabled below.
  const { pricing, forceRecompute, zusammenfassung, ...rest } = payload || {};
  // duschwanne.trayEnabled is a UI switch, not a price input — what it changes
  // (the tray keys being present or not) is already in the payload. Leaving it
  // in would give every offer saved before the switch existed a new
  // fingerprint, and a locked offer would be repriced on its next open.
  if (rest.duschwanne && "trayEnabled" in rest.duschwanne) {
    const { trayEnabled, ...dw } = rest.duschwanne;
    rest.duschwanne = dw;
  }
  // Same for the Duschabtrennung (neu) / Duschvorhang switches.
  if (rest.duschabtrennung && ("configEnabled" in rest.duschabtrennung || "curtainEnabled" in rest.duschabtrennung)) {
    const { configEnabled, curtainEnabled, ...da } = rest.duschabtrennung;
    rest.duschabtrennung = da;
  }
  // wvSupplier "hm" (VIGOUR) is what a missing field already means: a reopened
  // old offer gains it without anything priced changing. "ww" does change the price.
  if (rest.wandverkleidung?.wvSupplier === "hm") {
    const { wvSupplier, ...wv } = rest.wandverkleidung;
    rest.wandverkleidung = wv;
  }
  // Dekor rows (wvKRows / wvWwRows, 2026-11): an empty field is "no rows" — what a
  // missing field already means — so reopening an old offer must not change its fingerprint.
  if (rest.wandverkleidung && (rest.wandverkleidung.wvKRows === "" || rest.wandverkleidung.wvWwRows === "")) {
    const { wvKRows, wvWwRows, ...wv } = rest.wandverkleidung;
    rest.wandverkleidung = {
      ...wv,
      ...(wvKRows ? { wvKRows } : {}),
      ...(wvWwRows ? { wvWwRows } : {}),
    };
  }
  // Further floor Dekors (wallCladdingWwMore, 2026-11-25): empty = none = a missing field.
  const wcMore = rest.duschwanne?.wallCladdingWwMore;
  if (rest.duschwanne && typeof rest.duschwanne === "object" && "wallCladdingWwMore" in rest.duschwanne &&
      (wcMore == null || wcMore === "" || wcMore === "[]" || (Array.isArray(wcMore) && !wcMore.length))) {
    const { wallCladdingWwMore, ...dw } = rest.duschwanne;
    rest.duschwanne = dw;
  }
  return stableStringify(rest);
}

// Net price changes the user set by hand, per position: { services, material }.
// Anything not a finite number within ±100 000 € is ignored.
export function sumPriceAdjustments(payload: any) {
  const out = { services: 0, material: 0 };
  const rows = payload?.offerOverrides?.priceAdjustments;
  for (const r of Array.isArray(rows) ? rows : []) {
    const amt = Number(r?.amountNet);
    if (!Number.isFinite(amt) || Math.abs(amt) > 100000) continue;
    const key = r?.target === "material" ? "material" : r?.target === "services" ? "services" : null;
    if (key) out[key] = Math.round((out[key] + amt) * 100) / 100;
  }
  return out;
}

// Price set for a single position on the Kosten page (payload.offerOverrides.lineEdits):
// { block: "material"|"services", id, source?, unitPriceNet } = the position's net unit
// price in THIS offer. The difference × quantity moves its block exactly like a hand-set
// adjustment (net, after Aufschlag, not discounted). The line itself keeps the catalogue
// price, so Aufschlag, Bestellliste and Kalkulation still see the real purchase cost.
// Unknown positions and anything outside 0 … 100 000 € are ignored.
export function lineEditDeltas(payload: any, materialLines: any, serviceLines: any) {
  const out: any = { services: 0, material: 0, applied: [] };
  const rows = payload?.offerOverrides?.lineEdits;
  if (!Array.isArray(rows)) return out;
  const r2 = (n: any) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  const seen = new Set();
  for (const e of rows) {
    if (e?.unitPriceNet === null || e?.unitPriceNet === undefined || e?.unitPriceNet === "") continue;
    const unit = Number(e.unitPriceNet);
    if (!Number.isFinite(unit) || unit < 0 || unit > 100000) continue;
    const block = e?.block === "services" ? "services" : e?.block === "material" ? "material" : null;
    const id = String(e?.id ?? "").trim();
    if (!block || !id) continue;
    const source = e?.source == null ? "" : String(e.source);
    const k = `${block}|${id}|${source}`;
    if (seen.has(k)) continue;
    const lines = Array.isArray(block === "services" ? serviceLines : materialLines)
      ? (block === "services" ? serviceLines : materialLines)
      : [];
    const line = lines.find((l: any) =>
      block === "services"
        ? String(l?.key ?? "") === id
        : String(l?.productId ?? l?.id ?? "").trim() === id && String(l?.source ?? "") === source,
    );
    if (!line) continue;
    seen.add(k);
    // lines without a unit price (e.g. Kilometerpauschale) carry only their amount
    const hasUnit = line.unitPrice != null && Number.isFinite(Number(line.unitPrice));
    const qty = hasUnit ? Number(line.qty ?? 1) || 0 : 1;
    const original = hasUnit ? Number(line.unitPrice) : Number(line.amount ?? line.lineTotal ?? 0) || 0;
    const deltaNet = r2((unit - original) * qty);
    out[block] = r2(out[block] + deltaNet);
    out.applied.push({ block, id, source, qty, originalUnitNet: original, unitNet: unit, deltaNet });
  }
  return out;
}

/** One material line as built by computeMaterials (legacy shape, open for extra fields). */
export interface MaterialLine {
  id: string;
  qty: number;
  label?: string | null;
  source?: string | null;
  unitOverride?: number | null;
  meta?: Record<string, any>;
  perM2Base?: number;
  category?: string | null;
  [k: string]: any;
}

export default (ProductModel: PricingProductModel, deps: PricingDeps = {} as PricingDeps) => {
  const {
    // { get(key, fallback) } — admin-tunable business numbers.
    cfg,
    // (articleNumbers) => Promise<Map<id, netPrice>>; an empty Map is the
    // documented fallback (keep the configurator snapshot price).
    fetchVigourNetPrices,
    // Optional: mongoose Offer/Draft models, server-only. Absent in the
    // browser bundle, where every call is a fresh (uncached) computation.
    OfferModel,
    DraftModel,
  } = deps;
  if (!cfg || typeof cfg.get !== "function") {
    throw new Error("pricing-core: deps.cfg with get(key, fallback) is required");
  }
  if (typeof fetchVigourNetPrices !== "function") {
    throw new Error("pricing-core: deps.fetchVigourNetPrices is required");
  }

  // Fetch the most recently saved pricing snapshot for `Model` matching
  // `query`, if any — a plain read, no fingerprint/toggle decision. Exposed
  // separately (not just folded into lookupCachedPricing) because
  // computeMaterials() also needs the raw snapshot to detect drift on
  // plain DB-priced lines, not just to decide whether to serve it verbatim.
  async function fetchPriorSnapshot(Model: any, query: any) {
    if (!Model) return null;
    try {
      return await Model.findOne(query)
        .select("pricing pricingFingerprint locked")
        .sort({ updatedAt: -1 })
        .lean();
    } catch (e) {
      console.warn("[pricing] cache lookup failed, recomputing:", (e as any)?.message || e);
      return null;
    }
  }

  // Decide what to do with a fetched snapshot: serve it verbatim (fingerprint
  // match), serve it stale (auto-recompute disabled), or null to mean "no
  // usable cache hit here, try the next source / recompute".
  function cachedResponseFor(existing: any, payload: any) {
    if (!existing?.pricing) return null;
    // A snapshot that still bills Stelzlager for a Badolux tray was priced under the old rule
    // (management order 2026-12-11): never served, so an unsent draft switches to the Unterbau
    // on its next calculation. Sent (locked) offers never get here — they keep their price.
    if (hasBadoluxTray(payload?.duschwanne) &&
        (existing.pricing?.materials?.lines || []).some((l: any) => l?.productId === "PLA5282")) return null;
    if (existing.pricingFingerprint === computeFingerprint(payload)) {
      const { _locked, ...cached } = JSON.parse(JSON.stringify(existing.pricing));
      return cached;
    }
    // Priced inputs changed, but the admin has auto-recompute turned off:
    // keep serving the last computed snapshot until someone hits "Preis
    // neu berechnen" (payload.forceRecompute), rather than silently
    // repricing on every open.
    if (cfg.get("AUTO_RECOMPUTE_PRICING", true) === false) {
      console.warn("[pricing] auto-recompute disabled — serving stale snapshot");
      // _stale tells the UI to show the "price may be outdated, recompute?"
      // hint — never persisted, just a response flag.
      return { ...JSON.parse(JSON.stringify(existing.pricing)), _stale: true };
    }
    return null;
  }

  // Kosten-Details (internal ordering view) view of the Aktion-Haltegriff: the free
  // grab bar is still ordered and paid for by us, so the quantity must stay
  // truthful. Only annotate the line; never rewrite its qty.
  function markGrabFreeInUI(list: any, freeId: any, partial = false) {
    if (!freeId) return;
    const row = list?.find((l: any) => (l.productId || l.id) === freeId);
    if (!row) return;

    const base = (row.label || row.name || row.productId || "")
      .replace(/\s*\(hidden\)\s*$/, "")
      .trim();
    if (/gratis/i.test(base)) return; // already annotated

    row.label = partial
      ? `${base} · 30-cm-Wert gratis (Bonus)`
      : `${base} · davon 1 gratis (Bonus)`;
  }

  // --- helper: include selected tray as a material line ---

  async function getProductsByIds(ids: any) {
    const unique = [...new Set<string>((ids || []).filter(Boolean))];
    if (!unique.length) return new Map();
    const docs = await ProductModel.find({ productId: { $in: unique } }).lean();
    const map = new Map();
    for (const d of docs) {
      map.set(d.productId, {
        price: Number(d.price) || 0,
        name: d.name || "",
      });
    }
    return map;
  }

  // --- helper: live Vigour net prices for Duschabtrennung configurator lines ---
  // The configurator prices its lines from the build-time snapshot
  // public/configurator/vigor-model.json (meta.builtAt), so a client-sent price can
  // be weeks stale. The "vigor" DB is refreshed daily, so we re-read the net price
  // server-side here — this runs for every consumer of the pricing factory (save,
  // PDF, DOCX, e-mail, Kalkulation), so no path can quote a stale price.
  //
  // Failure is always LOUD, never silent: a DB outage, a missing article or a
  // non-positive price logs and falls back to the snapshot price, so an offer can
  // still be produced offline — but the log says which articles were not verified.
  async function getLiveVigourNetPrices(articleNumbers: any) {
    const ids = [
      ...new Set(
        (articleNumbers || []).map((a: any) => String(a || "").trim()).filter(Boolean),
      ),
    ];
    if (!ids.length) return new Map();

    const prices = await fetchVigourNetPrices((ids as any));

    const missing = ids.filter((id) => !prices.has((id as any)));
    if (missing.length) {
      console.error(
        `[pricing] vigor live price: no usable netPrice for ${missing.length}/${ids.length} ` +
          `article(s) [${missing.join(", ")}] — keeping configurator snapshot price. ` +
          `Check that these articles exist in vigor.products with netPrice > 0.`,
      );
    }
    return prices;
  }

  const round2 = (n: any) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  const ceilSafe = (n: any) => Math.ceil((Number(n) || 0) - 1e-12);

  // --- active offer / Bereich helpers ---
  function getActiveOffer(payload: any) {
    // default to 'bu' for backward compatibility
    const k = payload?.activeOffer;
    if (k === "bu" || k === "bwt" || k === "hl" || k === "bl" || k === "ah" || k === "hms" || k === "wd") {
      return k;
    }

    return "bu";
  }

  function getMaterialsTitle(offerKey: any) {
    switch (offerKey) {
      case "bwt":
        return "Material für Badewannentür";
      case "hl":
        return "Material für Handläufe";
      case "bl":
        return "Material für Badelift";
      case "bu":
      default:
        return "Material für Badumbau";
    }
  }

  function collectSelections(payload: any) {
    const out: any[] = [];
    const opt = payload?.optional || {};
    // --- quantities for Haltegriffe (esp. CLPESG30) ---
     const cl30Qty =
      Number(opt?.qty_CLPESG30 ?? (opt?.opt_CLPESG30 ? 1 : 0)) || 0;
    const cl40Qty =
      Number(opt?.qty_CLPESG40 ?? (opt?.opt_CLPESG40 ? 1 : 0)) || 0;
    // if you also use the other grab bars anywhere, define them too (optional):
    const cl60Qty =
      Number(opt?.qty_CLPESG60 ?? (opt?.opt_CLPESG60 ? 1 : 0)) || 0;
    const cl80Qty =
      Number(opt?.qty_CLPESG80 ?? (opt?.opt_CLPESG80 ? 1 : 0)) || 0;

    const aliasToId = { CL_BASIN: "CL" };
    const push = (id: any, qtyRaw: any, checked: any) => {
      const qtyNum =
        qtyRaw !== undefined && qtyRaw !== null && qtyRaw !== ""
          ? Number(qtyRaw)
          : checked
            ? 1
            : 0;
      const qty = Number.isFinite(qtyNum) ? qtyNum : 0;
      if ((checked || qty > 0) && qty > 0) out.push({ productId: id, qty });
    };
    for (const [key, val] of Object.entries(opt)) {
      if (key.startsWith("opt_")) {
        const k = key.slice(4);
        // BASIN_SONDER is a free-text Waschbecken item priced through
        // optional.quickAdd (custom label/price), not a real catalog SKU —
        // skip it here or it prices a second time as a phantom 0€ line.
        if (k === "BASIN_SONDER") continue;
        const id = (aliasToId as any)[k] || k;
        push(id, opt[`qty_${k}`], Boolean(val));
      } else if (key.startsWith("qty_")) {
  const k = key.slice(4);
  if (k === "BASIN_SONDER") continue;
  // Legacy drafts: WC alias seat tiles posted qty_alias_<id>__pair_<wc> (UI mirror only).
  if (k.startsWith("alias_")) continue;

  // ✅ IMPORTANT: if we already have opt_<k>, it will handle qty_<k> there
  // so we must NOT push again here (prevents duplicates)
  if (opt[`opt_${k}`] !== undefined) continue;

  const id = (aliasToId as any)[k] || k;
  const qty = val;
  const checked = Boolean(opt[`opt_${k}`]);
  push(id, qty, checked);
}

    }
    return out;
  }

//  Detect which selected items belong to REHA
function extractRehaIdsFromOptional(opt: any) {
  const out = new Set();

  // optReha[] is expected to exist because your checkboxes use name="optReha[]"
  const raw = opt?.["optReha[]"];

  const addFromVal = (v: any) => {
    const s = String(v ?? "").trim();
    if (!s) return;

    // common case: "VitaL Hüftkissen schwarz 24081000" -> last token is the id
    const m = s.match(/(\d{5,})\s*$/);
    if (m) out.add(m[1]);
  };

  if (Array.isArray(raw)) {
    for (const v of raw) addFromVal(v);
  } else if (raw) {
    // sometimes payload sends a single string instead of array
    addFromVal(raw);
  }

  return out;
}

// Convert REHA DB price (gross) → net
function grossToNet(gross: any, taxRate: any) {
  const g = Number(gross);
  if (!Number.isFinite(g)) return 0;

  const r = Number(taxRate);
  if (!Number.isFinite(r) || r <= 0) return g;

  // taxRate in this file is 0.19
  return g / (1 + r);
}

  // Prefer numeric payload.pricing.markupPct; fallback to Kundendaten.aufschlag like "35%".
  const extractMarkupPct = (payload: any) => {
    const fromNumeric = payload?.pricing?.markupPct;
    if (typeof fromNumeric === "number" && Number.isFinite(fromNumeric)) {
      return fromNumeric;
    }
    const a = payload?.Kundendaten?.aufschlag;
    if (!a) return 0.35; // safe default
    const m = String(a)
      .trim()
      .match(/^(\d+(?:[.,]\d+)?)\%$/);
    if (m) {
      const n = Number(m[1]!.replace(",", "."));
      if (Number.isFinite(n)) return n / 100;
    }
    return 0.35;
  };

  // Build zero-cost "work notes" for DOCX and UI
  function computeWorkNotes(payload: any) {
    const opt = payload?.optional || {};
    // wvEnabled === false = WV checkbox unticked; missing key = legacy offer (on).
    const wvOn = payload?.wandverkleidung?.wvEnabled !== false;
    const kind = wvOn ? payload?.wandverkleidung?.wvKind || "" : "";
    const dusch = payload?.duschwanne || {};
    // Fußboden can come from the Fußboden tab or from WV-Paneelen ("Wandverkleidung als Fußboden").
    const wvFloor = !!dusch?.addWallCladding && !dusch?.addFlooring;
    const floorKind = (wvFloor ? dusch?.wallCladdingKind : dusch?.floorKind) || "";
    const hasFlooring = !!dusch?.addFlooring || !!dusch?.addWallCladding;

    const picked = new Set();

    // Wandverkleidung
    if (kind === "Fehlstellen") picked.add("Schließen der Fehlstellen");
    if (kind === "Deckenhoch")
      picked.add("Verkleidung deckenhoch im Dusch-/Wannenbereich");
    if (kind === "Duschabtrennung")
      picked.add("Verkleidung bis zur Höhe des Fliesenspiegels im Dusch-/Wannenbereich");
    if (kind === "Fliesenspiegel")
      picked.add("Verkleidung bis zur Höhe des Fliesenspiegels im Dusch-/Wannenbereich");
    if (kind === "Innenraum-der-Kabine")
      picked.add("Verkleidung im Innenraum der Kabine");
    if (kind === "alle-Bad-Wände") picked.add("Verkleidung deckenhoch aller Bad-Wände");
    // v2 (2026-11-27): further Ausführungen; the height of "halbhoch" is printed when it is given
    if (kind === "Fliesenspiegel-Duschbereich")
      picked.add("Verkleidung bis zur Höhe des Fliesenspiegels im Dusch-/Wannenbereich");
    if (kind === "alle-Bad-Wände-halbhoch") {
      const cm = String(payload?.wandverkleidung?.wvKindHoehe ?? "").trim();
      picked.add(
        cm
          ? `Verkleidung aller Bad-Wände bis in einer Höhe von ${cm} cm`
          : "Verkleidung halbhoch aller Bad-Wände",
      );
    }

    // Fußboden
    if (hasFlooring && floorKind === "Fehlstellen") {
      picked.add("Schließen der Fehlstellen im Fußbodenbereich");
    }
    if (hasFlooring && floorKind === "Gesamtes-Bad") {
      picked.add("Fußbodenverkleidung im gesamten Badbereich");
    }

    // Generic detector: true if non-empty array/string, or qty > 0
    const chosen = (flag: any, qty: any) => {
      if (Array.isArray(flag) && flag.length > 0) return true;
      if (typeof flag === "string" && flag.trim() !== "") return true;
      if (flag === true) return true;
      const q = Number(qty);
      return Number.isFinite(q) && q > 0;
    };

    // IMPORTANT: your keys include [] in their names
    // const shower = chosen( opt["optShower[]"], opt.qty_V22WS1R ||  opt.qty_TEMPDSU250 || opt.qty_V22BG903R ||opt.qty_V22DS250E,);

    const grab = chosen(
      opt["optGrab[]"],
      opt.qty_CLPESG30 || opt.qty_CLPESG40 || opt.qty_CLPESG60 || opt.qty_CLPESG80,
    );
    const fold = chosen(opt["optFold[]"], opt.qty_DEPSKG60 || opt.qty_DEPSKG85);
    const basin = chosen(opt["optBasin[]"], opt.qty_CL60 || opt.qty_COAIR40);
    const tap = chosen(opt["optBasinTap[]"], opt.qty_CL_BASIN || opt.qty_DEPOH || opt.qty_ONSHB);
    const thermo = chosen(
      opt["optThermo[]"],
      opt.qty_CLTB || opt.qty_DEPTB || opt.qty_CLB,
    );
    const seat = chosen(opt["optSeat[]"], opt.qty_DEPKS);

    // if (shower) picked.add("Auswechseln des Duschsystems");
    if (grab) picked.add("Anbringen zusätzlicher Haltegriffe");
    if (fold) picked.add("Anbringen zusätzlicher Stützklappgriffe");
    if (basin) picked.add("Auswechseln eines Waschtisches");
    if (tap) picked.add("Einbau einer Einhand-Waschtischbatterie");
    if (thermo) picked.add("Austausch eines Thermostats");
    //if (seat)   picked.add('Einbau einer Duschhocker es');

    // >>> robust DW workTasks parse (handles odd literal keys like "duschwanne[workTasks][]")
    function normalizeDWTasks(payload: any) {
      const dw = payload?.duschwanne ?? {};
      const out: any[] = [];

      const addVal = (v: any) => {
        if (!v) return;
        if (Array.isArray(v)) {
          out.push(...v);
          return;
        }
        if (typeof v === "string") {
          // try JSON array first; else comma-separated; else single value
          try {
            const parsed = JSON.parse(v);
            if (Array.isArray(parsed)) {
              out.push(...parsed);
              return;
            }
          } catch {}
          const parts = v.includes(",") ? v.split(",") : [v];
          out.push(...parts.map((s) => s.trim()).filter(Boolean));
          return;
        }
      };
      const addExtraVal = (v: any) => {
        if (!v) return;
        if (Array.isArray(v)) {
          for (const x of v) {
            const s = String(x ?? "").trim();
            if (s) out.push(s);
          }
          return;
        }
        if (typeof v === "string") {
          const s = v.trim();
          if (s) out.push(s);
          return;
        }
      };

      // Existing sources (checkbox tasks)
      addVal(dw.workTasks);
      addVal(dw["workTasks[]"]);
      addVal(payload?.["duschwanne[workTasks][]"]);
      addVal(payload?.["duschwanne.workTasks"]);
      addVal(payload?.duschwanne_workTasks);

      // ✅ NEW: free-text extra tasks (no comma-splitting)
      addExtraVal(dw.extraTasks);
      addExtraVal(dw["extraTasks[]"]);
      addExtraVal(payload?.["duschwanne[extraTasks][]"]);
      addExtraVal(payload?.["duschwanne.extraTasks"]);
      addExtraVal(payload?.duschwanne_extraTasks);

      // Catch any weird nesting under duschwanne, e.g. "duschwanne[extraTasks][]"
      for (const [k, v] of Object.entries(dw)) {
        if (/worktasks/i.test(k)) {
          addVal(v); // checkbox-style lists: keep comma-splitting
        } else if (/extratasks?/i.test(k)) {
          addExtraVal(v); // free text: NO comma-splitting
        }
      }

      // de-dup & return
      return Array.from(new Set(out));
    }

    const MAP_DW = {
      // Badewanne
      remove_tub: "Entfernen und Entsorgen der Badewanne inkl. Befliesung",
      install_bathtub: "Einbau der Badewanne",
      install_bathtub_screen: "Einbau des Wannenaufsatzes",
      // Duschwanne
      remove_showertub: "Entfernen und Entsorgen der Duschwanne inkl. Befliesung",
      remove_enclosure: "Entfernen und Entsorgen der Duschabtrennung",
      install_tray: "Einbau der Duschwanne",
      install_sitzbath: "Einbau einer Sitzbadewanne inkl. Tür",
      // Duschabtrennung
      remove_shower_curtain: "Entfernen und Entsorgen des Duschvorhangs",
      install_shower_curtain: "Einbau eines Duschvorhangs",
      install_enclosure: "Einbau der Duschabtrennung",
      install_box_enclosure: "Einbau, Verkleiden eines Kastens im Duschbereich",
      install_distance_profile: "Einbau eines Abstandsprofils",
      trockenbau_duschbereich: "Trockenbau im Duschbereich",
      // Thermostat / Duschsystem
      close_valve: "Stilllegen der Armatur",
      relocate_faucet: "Versetzen, Verlegen einer Armatur",
      relocate_drain: "Versetzen, verlegen eines Abflusses",
      convert_faucet: "Umbau einer Unterputz-Armatur in eine Aufputz-Armatur",
      replace_thermostat: "Auswechseln eines Aufputz-Thermostats",
      replace_shower_no_thermo: "Auswechseln des Duschsystems ohne Thermostat",
      replace_shower_with_thermo: "Auswechseln des Duschsystems inkl. Aufputz-Thermostat",
      replace_shower_system: "Auswechseln des Duschsystems", // legacy fallback
      install_shower_basket: "Einbau eines Duschkorbes",
      // Waschbecken
      remove_sink: "Entfernen und Entsorgen eines Waschbeckens",
      install_sink: "Einbau eines Waschbeckens",
      replace_sink_faucet: "Auswechseln einer Waschbecken-Armatur",
      // Bademöbel
      remove_furniture: "Entfernen und Entsorgen von Bademöbel",
      install_furniture: "Einbau von Bademöbel",
      // Toilette
      remove_toilet: "Entfernen und Entsorgen einer Toilette",
      install_toilet: "Einbau einer Toilette",
      install_shower_wc: "Einbau eines Dusch-WCs",
      trockenbau_wc: "Trockenbau für das WC",
      install_lifting_unit: "Einbau einer Schmutzwasserhebeanlage",
    };

    const dwTasks = normalizeDWTasks(payload);
    for (const key of dwTasks) {
      const k = String(key).trim();
      if (k === "wandverkleidung_duschbereich") {
        if (!wvOn) continue;
        const cm = String(payload?.duschwanne?.wandverkleidungHoehe ?? "").trim();
        picked.add(
          `Wandverkleidung in Duschbereich${cm ? ` bis in einer Höhe von ${cm} cm` : ""}`,
        );
        continue;
      }
      const mapped = (MAP_DW as any)[k];
      picked.add(mapped || k); // <-- keep free-text as-is if no mapping exists
    }

    // <<< end robust parse

    const notes = Array.from(picked).map((txt) => ({
      key: "worknote",
      label: `- ${txt}`,
      amount: 0,
    }));

    // Aluprofil-für-Trockenbau rows can repeat with the same width, so they can't
    // go through the `picked` Set (it dedupes identical text) — appended here
    // as their own bullets instead, one per gap.
    const tbRows = Array.isArray(payload?.duschwanne?.trockenbauAusgleich)
      ? payload.duschwanne.trockenbauAusgleich
      : [];
    for (const r of tbRows) {
      const mm = String(
        (r && typeof r === "object" ? r.widthMm : r) ?? "",
      ).trim();
      notes.push({
        key: "worknote",
        label: `- Aluprofil für Trockenbau${mm ? ` (${mm} mm)` : ""} statt Verbindungsprofil`,
        amount: 0,
      });
    }

    // HL: same idea as the DW block above — the (always-checked) "Liefern und
    // Montieren" task plus the free "Weitere Arbeiten" lines from the HL
    // Arbeiten tab, shown on the Kosten tab's "Auszuführende Arbeiten" list.
    if (getActiveOffer(payload) === "hl") {
      const hl = payload?.hl || {};
      const hlWorkTasks = Array.isArray(hl.workTasks) ? hl.workTasks : [];
      if (hlWorkTasks.includes("deliver_install_hl_handrail")) {
        notes.push({
          key: "worknote",
          label: "- Liefern und Montieren der nachfolgend aufgeführten Handläufe",
          amount: 0,
        });
      }
      const hlExtraTasks = (Array.isArray(hl.extraTasks) ? hl.extraTasks : [])
        .map((t: any) => String(t || "").trim())
        .filter(Boolean);
      for (const t of hlExtraTasks) {
        notes.push({ key: "worknote", label: `- ${t}`, amount: 0 });
      }
    }

    return notes;
  }

  async function computeMaterials(payload: any, priorSnapshot: any, isLockedOffer = false) {
    const offer = getActiveOffer(payload); // 'bu' | 'bwt' | 'hl'
    const markupPctForBwt = extractMarkupPct(payload); // 0.35 for "35%", etc.

    // Filled by the Duschabtrennung quick-add block below: for an offer that was
    // already quoted, the difference between the quoted price and today's vigor
    // price, so the Kosten page can show the margin before parts are ordered.
    let vigorPriceDrift = null;

    const dusch = payload?.duschwanne || {};
    // Unticked WV checkbox: hidden form values stay in the payload but bill nothing.
    const wv = payload?.wandverkleidung?.wvEnabled === false ? {} : payload?.wandverkleidung || {};
    const opt = payload?.optional || {};
    const bwt = payload?.bwt || {};
    const hl = payload?.hl || {};

    // For Haltegriff counts (used by UI logic later)
    let grabTotalQty = 0;
    let cl30Qty = 0;

    const lines = [];
    const idsNeeded = new Set();

    const round2 = (n: any) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
    const ceilSafe = (n: any) => Math.ceil((Number(n) || 0) - 1e-12);

    // normalize "1.234,56", "1234.56", "100", "1.234,56 €" → Number
    const parseMoneyStrict = (v: any) => {
      if (typeof v === "number" && Number.isFinite(v)) return v;
      let s = String(v ?? "").trim();
      if (!s) return 0;
      // drop currency symbols & extraneous chars, keep digits and separators
      const cleaned = s
        .replace(/[^\d,.\-]/g, "")
        .replace(/\s+/g, "")
        .replace(/\./g, "")
        .replace(",", ".");
      const n = parseFloat(cleaned);
      return Number.isFinite(n) ? n : 0;
    };

    // Material category for the Angebot PDF grouping (Kleinmaterial, Fußboden,
    // Wandverkleidung, Zubehör, Duschwanne, Duschabtrennung). Set via setCat()
    // before each block below; lines pushed without a category fall back to
    // "Weiteres" at render time.
    let _cat: any = null;
    const setCat = (c: any) => { _cat = c; };

    // helper to push unresolved lines; we resolve names/prices at the end
   const add = (id: any, qty: any, labelOverride?: any, unitOverride?: any, source?: any, meta?: any) => {
  const q = Number(qty) || 0;
  if (!id || q <= 0) return;
  idsNeeded.add(id);
  lines.push({
    id,
    qty: q,
    label: labelOverride || null,
    unitOverride: Number.isFinite(unitOverride) ? Number(unitOverride) : null,
    source: source || null,
    meta: meta || null,          // ✅ add this
    docxHide: !!meta?.docxHide,  // optional convenience
    category: _cat,
  });
};

    // ------- Duschwanne ancillary
    setCat("Kleinmaterial");
    if (dusch.abdichtSet) add("TRWDB", 1);

    // Ablaufgarnitur follows the Duschwanne line (decided 2026-10-19): Standard
    // (Badolux) = Siphon Bridge 90 (PR95DW001, cleverbad.de article), Premium =
    // TRAGD9060 (successor of AGD9060, owner 2026-12-01; AGD9060 while the product list
    // has no TRAGD9060, see SUCCESSOR_FALLBACK). Same test for the Standard line as
    // production used for its old AGB001 swap. Kleinmaterial is KM02 on both lines —
    // AC004 is not used any more.
    // The interim extra row "drainBadolux" (AGB001) is retired: with the swap it
    // would bill a second drain.
    const isStandardLine =
      !!dusch?.budgetMode || dusch?.budgetMode === "1" || dusch?.budgetMode === 1 || dusch?.budgetMode === true;
    if (dusch.drainSet) add(isStandardLine ? "PR95DW001" : "TRAGD9060", 1);
    if (dusch.smallMaterial) add("KM02", 1);
    // Badolux tray: the Unterbau instead of Stelzlager, whatever the Stelzlager box says
    // (BADOLUX_BASE above). Every other tray: Stelzlager as before.
    if (hasBadoluxTray(dusch)) {
      for (const b of BADOLUX_BASE) add(b.productId, badoluxBaseQty(cfg, b), null, null, null, { fallback: b });
    } else if (dusch.stelzlager) {
      const stelzQty = Math.max(1, parseInt(dusch.stelzlagerQty, 10) || cfg.get('BU_STELZLAGER_DEFAULT_QTY', 8));
      add("PLA5282", stelzQty);
    }

    // ------- Fußboden
    setCat("Fußboden");
    const addFlooring = !!dusch.addFlooring;
    const floorArea =
      Number(String(dusch.floorArea ?? "").replace(",", ".")) || 0;

    if (addFlooring && floorArea > 0) {
      const floorWaste = cfg.get('BU_FLOOR_WASTE_FACTOR', 1.15);

      // minimal inline color extraction from the first selected item
      const fp = Array.isArray(dusch.flooringProduct)
        ? dusch.flooringProduct[0] || ""
        : "";
      const color = fp.includes("|") ? fp.split("|", 2)[1].trim() : "";
      const floorPid =
        fp && fp.includes("|") ? fp.split("|", 2)[0].trim() : "V5FB02";

      // Badolux-Hydroträgerplatten (BP*) are sold per PACK of 1,49 m², not per
      // 0,3-m² panel like V5FB02/AVP-W. Dividing them by the panel size billed a
      // 12-m² floor as 46 units instead of 10 — about 4,6× too much. Decided by
      // the product, not by the Fußboden Produktlinie flag: that flag only picks
      // which tiles are offered, and a BP product comes in packs either way.
      const isPackFloor = /^BP/i.test(floorPid);
      const floorUnitSize = isPackFloor
        ? cfg.get('BU_FLOOR_PACK_SIZE_M2_STANDARD', 1.49)
        : cfg.get('BU_FLOOR_PANEL_SIZE_M2', 0.3);
      // Einheiten (Paneele bzw. Pakete) inkl. Verschnitt, immer aufgerundet
      const panels = ceilSafe((floorArea * floorWaste) / floorUnitSize);
      const floorPanelSize = floorUnitSize;
      const unitLabel = String(floorUnitSize).replace(".", ",");

      // AVP-W is named after its section caption ("Aluverbundplatte weiß");
      // the V5FB02 variants keep the generic "Fußboden-Paneele … Farbe: X" form.
      const floorLabel = isPackFloor
        ? `- ${panels} Pkg Hydroträgerplatte (1 Pkg = ${unitLabel} m²)${color ? " — Farbe: " + color : ""}`
        : floorPid === "AVP-W"
          ? `- ${panels} Stk Aluverbundplatte weiß (1 Paneele = ${floorPanelSize} m²)`
          : `- ${panels} Stk Fußboden-Paneele (1 Paneele = ${floorPanelSize} m²)${color ? " — Farbe: " + color : ""}`;

      // Hassmann export article. V5FB02 is the billing id for all five colors;
      // the order needs the color-specific V5FB0x. AVP-W is billed per 0.3 m²
      // Paneele but physically a V3WVK07 WV panel (997×2550 mm) → order those.
      const FLOOR_HASSMANN = {
        "Schiefer-Beige": "V5FB01", "Lava-Beige": "V5FB02", "Loft-Grau": "V5FB03",
        "Speckstein-Schwarz": "V5FB04", "Eiche-Natur": "V5FB05",
      };
      const floorMeta =
        floorPid === "AVP-W"
          ? {
              hassmannArticle: "V3WVK07",
              hassmannQty: ceilSafe((floorArea * floorWaste) / (0.997 * 2.55)),
            }
          : floorPid === "V5FB02" && (FLOOR_HASSMANN as any)[color]
            ? { hassmannArticle: (FLOOR_HASSMANN as any)[color] }
            : null;
      add(floorPid, panels, floorLabel, null, null, floorMeta);

      // Flächenkleber
      const adhesiveCoverage = cfg.get('BU_FLOOR_ADHESIVE_COVERAGE', 0.6);
      const packs = ceilSafe(floorArea / adhesiveCoverage);
      if (packs > 0)
        add(
          "R_4260602",
          packs,
          `- ${packs} Pkg Flächenkleber (1 Pkg je ${adhesiveCoverage} m²)`,
        );

      // Bodenabdichtung: whole Hassmann units, like the GC Abdichtungsplaner —
      // 1 Set TRBDSET7 (7 m²) + Dichtbahn-Rollen TRDB10 (10 m × 0,5 m = 5 m²)
      // for the area beyond the set. Billed as ordered, no per-m² price.
      const floorSealingOn = !!(dusch.floorSealing || dusch["floorSealing[]"]);
      if (floorSealingOn) {
        const effM2 = round2(floorArea * floorWaste);
        if (effM2 > 0) {
          const setM2 = cfg.get('BU_FLOOR_SEAL_SET_M2', 7);
          const rollM2 = cfg.get('BU_FLOOR_SEAL_ROLL_M2', 5);
          const rolls = ceilSafe(Math.max(0, effM2 - setM2) / rollM2);
          idsNeeded.add("TRBDSET7");
          lines.push({
            id: "TRBDSET7",
            qty: 1,
            label: `- 1 Set Trinnity Bodenabdichtung (${setM2} m²)`,
            source: null,
            category: _cat,
          });
          if (rolls > 0) {
            idsNeeded.add("TRDB10");
            lines.push({
              id: "TRDB10",
              qty: rolls,
              label: `- ${rolls} Rolle${rolls > 1 ? "n" : ""} Trinnity Dichtbahn 10 m (Erweiterung, ${effM2} m² inkl. ${Math.round((floorWaste - 1) * 100)}% Verschnitt)`,
              source: null,
              category: _cat,
            });
          }
        }
      }

      // individ. 5.0 V5FB02 — Menge = eingegebene m², Preis/Einheit = DB-Preis von V5FB02
      // const m2 = round2(floorArea);
      // if (m2 > 0) {
      //   add('V5FB02', m2, `- ${m2} m² Fußboden individ.5.0 V5FB02`);
      // }
    }

    // ------- Fußboden aus Wandverkleidung-Paneelen (Fußboden-Tab: Flächen-Empfehlung)
    setCat("Fußboden");
    // winwall floor: plates per format (wallCladdingWwQty); older offers have one size + qty.
    const wcWwQty = dusch.wallCladdingSupplier === "ww" ? winwallFloorQty(dusch.wallCladdingWwQty) : null;
    const wallCladdingQty = wcWwQty ? Object.values(wcWwQty).reduce((a, b) => (a as any) + (b as any), 0) : Number(dusch.wallCladdingQty || 0) || 0;
    // Further Dekors (wallCladdingWwMore, 2026-11-25): their plates count everywhere the
    // first Dekor's do (lines, adhesive area). Absent = [] = everything as before.
    const wcMore = dusch.wallCladdingSupplier === "ww" ? winwallFloorMore(dusch.wallCladdingWwMore) : [];
    const wcMoreQty = wcMore.reduce((a: any, m: any) => a + Object.values(m.qty).reduce((x, y) => (x as any) + (y as any), 0), 0);
    // Leftovers from the Wandverkleidung can cover the whole floor (qty 0): no
    // priced panel line then, but the adhesive is still billed for the full floor area.
    // (The offer shows an unpriced plate line instead — floorLeftoverLine(), ADR 031.)
    const wcLeftoverOnly = wallCladdingLeftoverOnly(dusch);
    if (dusch.addWallCladding && ((wallCladdingQty as any) > 0 || wcMoreQty > 0 || wcLeftoverOnly)) {
      const wallCladdingSize = String(dusch.wallCladdingPanelSize || "997").trim();
      const wallCladdingSizeKey = wallCladdingSize === "1497" ? "1497x2550" : "997x2550";
      const wallCladdingColor = String(dusch.wallCladdingColor || "Marmor weiß").trim();
      const wallCladdingFallbackPid = wallCladdingSizeKey === "1497x2550" ? "V3WV09" : "V3WVK09";
      // winwall floor (only when the offer says so; a missing supplier = VIGOUR as before)
      const wcWinwall = dusch.wallCladdingSupplier === "ww";
      // hassmannArticle = color-specific article (for Hassmann CSV)
      const wallCladdingHassmannPid = wcWinwall ? null : resolveWvArticle(wallCladdingSizeKey, wallCladdingColor, null, wallCladdingFallbackPid);
      if (wcWinwall) {
        const decor = winwallDecor({ wvWwDecor: dusch.wallCladdingWwDecor, wvWwDecorCustom: dusch.wallCladdingWwDecorCustom });
        // One group per Dekor: the first, then each further one; the same Dekor twice = one line per format.
        const wcGroups = [{ decor, qty: wcWwQty || { [wallCladdingSize]: wallCladdingQty } }];
        for (const m of wcMore) {
          const g = wcGroups.find((x) => x.decor.code === m.code);
          if (!g) { wcGroups.push({ decor: { code: m.code, name: m.name }, qty: m.qty }); continue; }
          const sum = { ...g.qty };
          for (const c of WINWALL_SINGLE_FORMATS) (sum as any)[c] = (Number((sum as any)[c]) || 0) + (m.qty as any)[c];
          g.qty = sum;
        }
        for (const g of wcGroups) {
          const decorText = `${g.decor.name ? `${g.decor.name} ` : ""}(${g.decor.code.slice(0, 2)} ${g.decor.code.slice(2)})`;
          for (const l of winwallOrderLines(g.decor.code, g.qty)) {
            const f = l.format;
            const mm = `${f!.widthCm * 10}×${f!.heightCm * 10} mm`;
            // Same word as the VIGOUR floor ("Aluverbundplatte (Farbe)") — Angebot, Kosten, signing.
            add(l.productId, l.qty, `- ${l.panels} Stk Aluverbundplatte ${mm} — Dekor: ${decorText}`, f!.price, null,
              { name: `Aluverbundplatte ${mm} — Dekor: ${decorText}` });
          }
        }
      } else if ((wallCladdingQty as any) > 0)
        add(
          wallCladdingHassmannPid,
          wallCladdingQty,
          `- ${wallCladdingQty} Stk Aluverbundplatte (${wallCladdingColor})`,
          null,
          null,
          { color: wallCladdingColor, hassmannArticle: wallCladdingHassmannPid },
        );

      // Flächenkleber — same rule as the regular Fußboden; no area entered → panel coverage.
      const wwFmt = wcWinwall ? WINWALL_FORMATS.find((f) => f.code === wallCladdingSize) : null;
      const wcArea =
        Number(String(dusch.wallCladdingArea ?? "").replace(",", ".")) ||
        (wcWwQty
          ? WINWALL_FORMATS.reduce((a, f) => a + ((wcWwQty as any)[f.code] || 0) * f.widthCm * f.heightCm, 0) / 10000
          : wwFmt
          ? ((wallCladdingQty as any) * wwFmt.widthCm * wwFmt.heightCm) / 10000
          : (wallCladdingQty as any) * (wallCladdingSize === "1497" ? 1.497 : 0.997) * 2.55) +
          wcMore.reduce((a: any, m: any) => a + WINWALL_FORMATS.reduce((s, f) => s + ((m.qty as any)[f.code] || 0) * f.widthCm * f.heightCm, 0) / 10000, 0);
      const wcCoverage = cfg.get('BU_FLOOR_ADHESIVE_COVERAGE', 0.6);
      const wcPacks = ceilSafe(wcArea / wcCoverage);
      if (wcPacks > 0)
        add("R_4260602", wcPacks, `- ${wcPacks} Pkg Flächenkleber (1 Pkg je ${wcCoverage} m²)`);
    }

    // ------- Wandverkleidung
    setCat("Wandverkleidung");
    // Keramico Standard-Wandpaneele (WP001–WP007, 950×2550 mm = 2,4225 m² each) are
    // a different product from the 997/1497×2550 Alu panels: they are priced from
    // the wall AREA, not from panel counts. Riding them on wvQty997/wvQty1497
    // billed "Wandverkleidung 3.0 Alu 997×2550 mm" quantities for narrow planks.
    // So when the decor is a Keramico panel, the Alu quantities and extras are
    // forced to 0 — every Alu line and every Alu-derived fallback (Flächenkleber,
    // Verbindungsprofile) drops out — and one Keramico line is added from the
    // wall widths of the Keramico calculator (wvK*)
    // further down. No saved offer carries a WP* decor, so none is affected.
    const wvColorRaw = String(wv?.wvColor || "").trim();
    const keramicoPid = wvColorRaw.includes("|") ? wvColorRaw.split("|", 1)[0]!.trim() : "";
    // Standard (Badolux) rows (since 2026-11): one entry per Dekor, JSON in wvKRows
    // [{pid,name,qty,price?}]. A missing wvKRows = the single-decor way of older drafts.
    let kRows = null;
    const kRowsRaw = String(wv?.wvKRows ?? "").trim();
    if (kRowsRaw.startsWith("[")) {
      try {
        const arr = JSON.parse(kRowsRaw);
        if (Array.isArray(arr)) {
          kRows = arr
            .map((r) => ({
              pid: String(r?.pid || "").trim(),
              name: String(r?.name || "").trim(),
              qty: Math.max(0, Math.round(Number(r?.qty) || 0)),
              price: r?.price == null || r.price === "" ? null : Number(String(r.price).replace(",", ".")),
            }))
            .filter((r) => /^WP/i.test(r.pid) && r.qty > 0);
        }
      } catch { /* not JSON → legacy path */ }
    }
    const isKeramico = /^WP/i.test(keramicoPid) || !!kRows?.length;
    // winwall (since 2026-10): its own panels and accessories replace the VIGOUR
    // ones. Only offers that say so explicitly — a missing wvSupplier (every
    // older offer) is VIGOUR, priced exactly as before.
    const isWinwall = !isKeramico && wv?.wvSupplier === "ww";
    // Standard rows use winwall's accessory set (profiles, Flächenkleber, Abdichtungsset).
    const wwStyleAcc = isWinwall || !!kRows?.length;

    // Main panel quantity (user picks one color + qty here)
    const qty997 = isKeramico || isWinwall ? 0 : Number(wv?.wvQty997 || 0) || 0;
    const qty1497 = isKeramico || isWinwall ? 0 : Number(wv?.wvQty1497 || 0) || 0;

    // OLD global color (fallback)
    const wvColor = String(wv?.wvColor || "").trim();

    // NEW: per-panel config (comes from buildPayload.panelConfigs)
    const panelCfg = wv?.panelConfigs || {};
    const cfg997 = panelCfg["997x2550"] || {};
    const cfg1497 = panelCfg["1497x2550"] || {};

    const color997 = String(cfg997.color || wvColor).trim();
    const color1497 = String(cfg1497.color || wvColor).trim();
    const sonderConfigNr = String(wv?.wvSonderConfigNr || "").trim();
    const formatWvColor = (rawColor: any) => {
      const raw = String(rawColor || "").trim();
      if (!raw) return "";
      if (/^Sonder\s*Dekor$/i.test(raw) || /^Sonderdekor$/i.test(raw)) {
        return sonderConfigNr ? `Sonderdekor ${sonderConfigNr}` : "Sonderdekor";
      }
      return raw;
    };

    // Extras = additional panels of the same size in different colors. They
    // are read first because they count toward the totals used by every
    // derived calculation below (Flächenkleber, Verbindungsprofile, …).
    const readExtras = (panelKey: any) => {
      const fromTop = Array.isArray(wv?.extraColors?.[panelKey])
        ? wv.extraColors[panelKey]
        : null;
      if (fromTop && fromTop.length) return fromTop;
      const fromCfg = Array.isArray(panelCfg?.[panelKey]?.extras)
        ? panelCfg[panelKey].extras
        : null;
      return fromCfg || [];
    };

    const extras997 = isKeramico || isWinwall ? [] : readExtras("997x2550");
    const extras1497 = isKeramico || isWinwall ? [] : readExtras("1497x2550");
    const sumQty = (rows: any) =>
      rows.reduce((acc: any, r: any) => acc + (Number(r?.qty) || 0), 0);
    const extrasQty997 = sumQty(extras997);
    const extrasQty1497 = sumQty(extras1497);

    // Effective totals = main + extras. Used for every derived qty below.
    const effectiveQty997 = qty997 + extrasQty997;
    const effectiveQty1497 = qty1497 + extrasQty1497;
    const totalPanels = effectiveQty997 + effectiveQty1497;

  if (qty997 > 0) {
  const raw = String(color997 || "").trim();
  const hasPid = raw.includes("|");
  const pid = hasPid ? raw.split("|", 1)[0]!.trim() : "";
  const display = formatWvColor(hasPid ? raw.split("|").slice(1).join("|").trim() : raw);

  const base = `- ${qty997} Stk Wandverkleidung 3.0 Alu 997×2550 mm`;
  const label = display ? `${base} — Farbe: ${display}` : base;

  // All color-specific articles exist in the Vigor DB with live net prices —
  // bill directly on the color article (hassmannArticle = billing article).
  const article997 = resolveWvArticle("997x2550", display, pid, "V3WVK09");
  add(pid || article997, qty997, label, null, null, {
    color: display,
    hassmannArticle: article997,
  });
}
if (qty1497 > 0) {
  const raw = String(color1497 || "").trim();
  const hasPid = raw.includes("|");
  const pid = hasPid ? raw.split("|", 1)[0]!.trim() : "";
  const display = formatWvColor(hasPid ? raw.split("|").slice(1).join("|").trim() : raw);

  const base = `- ${qty1497} Stk Wandverkleidung 3.0 Alu 1497×2550 mm`;
  const label = display ? `${base} — Farbe: ${display}` : base;

  const article1497 = resolveWvArticle("1497x2550", display, pid, "V3WV09");
  add(pid || article1497, qty1497, label, null, null, {
    color: display,
    hassmannArticle: article1497,
  });
}

// Each extra-color row gets its own materials line at its own qty so the
// Angebot/DOCX lists every color the user added.
const addExtras = (rows: any, panelLabel: any, size: any, defaultPid: any) => {
  for (const row of rows) {
    const q = Number(row?.qty) || 0;
    if (q <= 0) continue;
    const raw = String(row?.color || "").trim();
    if (!raw) continue;
    const hasPid = raw.includes("|");
    const pid = hasPid ? raw.split("|", 1)[0]!.trim() : "";
    const display = formatWvColor(
      hasPid ? raw.split("|").slice(1).join("|").trim() : raw,
    );
    const base = `- ${q} Stk Wandverkleidung 3.0 Alu ${panelLabel}`;
    const label = display ? `${base} — Farbe: ${display}` : base;
    const article = resolveWvArticle(size, display, pid, defaultPid);
    add(pid || article, q, label, null, null, {
      color: display,
      hassmannArticle: article,
    });
  }
};
addExtras(extras997, "997×2550 mm", "997x2550", "V3WVK09");
addExtras(extras1497, "1497×2550 mm", "1497x2550", "V3WV09");

    // Keramico Standard-Wandpaneele: quantity from the wall widths, the same
    // rule as the calculator on the page (keramicoPanelPlan above).
    let keramicoQty = 0;
    if (kRows?.length) {
      // One line per Dekor row. Standard-Dekore get the supplier discount, the
      // Sonder-Dekor (WP007) none and carries the name + price per panel the
      // user typed from cleverbad.de; the price per panel is fixed (KERAMICO_SONDER_PRICE).
      for (const r of kRows) {
        keramicoQty += r.qty;
        const isSonder = /^WP007$/i.test(r.pid);
        const display = formatWvColor(r.name.replace(/^(Standard-Dekor|Wandpaneel)\s+/i, ""));
        const kDiscount = /^WP00[1-6]$/i.test(r.pid) ? cfg.get('BU_WV_STANDARD_DISCOUNT', 0.10) : 0;
        const custom = isSonder ? KERAMICO_SONDER_PRICE : undefined;
        add(
          r.pid,
          r.qty,
          `- ${r.qty} Stk Wandpaneel 950×2550 mm${display ? " — " + (isSonder ? "Motiv: " : "Farbe: ") + display : ""}`,
          custom,
          null,
          kDiscount > 0 ? { discount: kDiscount } : null,
        );
      }
    } else if (isKeramico) {
      // Sonder-Dekor (WP007) prints one motif over the whole panel → no strip reuse.
      const plan = keramicoPanelPlan(
        wv?.wvKSituation,
        { links: wv?.wvKLinks, back: wv?.wvKBack, rechts: wv?.wvKRechts },
        { heightCm: wv?.wvKHoehe, reuse: !/^WP007$/i.test(keramicoPid) },
      );
      // A quantity typed in the calculator overrides the computed one.
      const manualQty = Math.round(Number(String(wv?.wvKQty ?? "").replace(",", ".")) || 0);
      const kQty = manualQty > 0 ? manualQty : plan.gesamt;
      keramicoQty = kQty;
      if (kQty > 0) {
        const display = formatWvColor(wvColorRaw.split("|").slice(1).join("|").trim());
        const widthsTxt = plan.walls
          .filter((w: any) => w.cm > 0)
          .map((w: any) => String(w.cm).replace(".", ","))
          .join(" + ");
        const cutsTxt = plan.schnitte === 1 ? "1 Zuschnitt" : `${plan.schnitte} Zuschnitte`;
        // Sonder-Dekor: the motif picked in the cleverbad.de scroller ("SKU|Name",
        // or "eigen|…" for a customer's own image).
        const [motifSku, ...motifName] = String(wv?.wvMotif || "").split("|");
        const motifTxt = /^WP007$/i.test(keramicoPid) && motifName.length
          ? ` — Motiv: ${motifName.join("|").trim()}${motifSku && motifSku !== "eigen" ? ` (${motifSku})` : ""}`
          : "";
        // Badolux grants −10 % on the six Standard-Dekore (WP001–006) only, not
        // on the Sonder-Dekor WP007. Admin key; 0 switches it off.
        const kDiscount = /^WP00[1-6]$/i.test(keramicoPid)
          ? cfg.get('BU_WV_STANDARD_DISCOUNT', 0.10)
          : 0;
        const details = [
          widthsTxt ? `${(KERAMICO_SITUATIONS as any)[plan.situation].label}: ${widthsTxt} cm` : "",
          plan.heightCm ? `Höhe ${String(plan.heightCm).replace(".", ",")} cm` : "",
          widthsTxt ? cutsTxt : "",
          manualQty > 0 ? "Menge manuell" : "",
        ].filter(Boolean).join(", ");
        add(
          keramicoPid,
          kQty,
          `- ${kQty} Stk Wandpaneel 950×2550 mm${display ? " — Farbe: " + display : ""}${motifTxt}${details ? ` (${details})` : ""}`,
          undefined,
          null,
          kDiscount > 0 ? { discount: kDiscount } : null,
        );
      }
    }

    // ------- winwall panels + accessories
    let winwallPanels = 0;
    if (isWinwall) {
      // One group per decor: rows (wvWwRows, since 2026-11) or the single decor + the
      // four quantity fields of older offers.
      const groups = new Map();
      let rowsMode = false;
      const rowsRaw = String(wv?.wvWwRows ?? "").trim();
      if (rowsRaw.startsWith("[")) {
        try {
          const arr = JSON.parse(rowsRaw);
          if (Array.isArray(arr)) {
            rowsMode = true;
            for (const r of arr) {
              const code = winwallDecorCode(r?.code);
              const fmt = String(r?.fmt ?? "");
              const qty = Math.max(0, Math.round(Number(r?.qty) || 0));
              if (!code || !WINWALL_SINGLE_FORMATS.includes(fmt) || qty <= 0) continue;
              const g = groups.get(code) || {};
              g[fmt] = (Number(g[fmt]) || 0) + qty;
              groups.set(code, g);
            }
          }
        } catch { /* not JSON → single decor */ }
      }
      if (!rowsMode) {
        const qtyByFormat = {};
        for (const c of WINWALL_SINGLE_FORMATS) (qtyByFormat as any)[c] = wv?.[`wvWwQty_${c}`];
        groups.set(winwallDecor(wv).code, qtyByFormat);
      }
      const totals = {}; // panels per format over all decors, for the sealing area
      for (const g of groups.values()) for (const c of WINWALL_SINGLE_FORMATS) (totals as any)[c] = ((totals as any)[c] || 0) + (Number(g[c]) || 0);
      for (const [code, qtyByFormat] of groups) {
        const decor = { code, name: (WINWALL_CATALOG as any)[code] || null };
        const decorText = `${decor.name ? `${decor.name} ` : ""}(${decor.code.slice(0, 2)} ${decor.code.slice(2)})`;
        for (const l of winwallOrderLines(decor.code, qtyByFormat)) {
          const f = l.format;
          winwallPanels += l.panels;
          // Price from the price list: any decor (also a typed one) costs the same per format.
          // Worded like VIGOUR ("Wandverkleidung 3.0 Alu 997×2550 mm — Farbe: …"), not the
          // DB's "Duschrückwand"; the same plate on the Fußboden is "Aluverbundplatte".
          const mm = `${f!.widthCm * 10}×${f!.heightCm * 10} mm`;
          add(l.productId, l.qty, `- ${l.panels} Stk Wandverkleidung Alu ${mm} — Dekor: ${decorText}`, f!.price, null,
            { name: `Wandverkleidung Alu ${mm} — Dekor: ${decorText}` });
        }
      }
      // Profiles + adhesive: switch + quantity, like the Badolux accessories.
      const wwQty = (sku: any) => (wv?.[`wvWw_${sku}`] ? Math.round(Number(String(wv?.[`wvWwQty_${sku}`] ?? "").replace(",", ".")) || 0) : 0);
      for (const sku of Object.values(WINWALL_PROFILES)) {
        if (wwQty(sku) > 0) add(sku, wwQty(sku));
      }
      // Adhesive: the Flächenkleber of the VIGOUR line from our stock (TR 2026-10-30),
      // not winwall's Novasil — so it stays out of the winwall cart. Silikon for the
      // joints is in the Kleinmaterial flat rate.
      if (wwQty("R_4260602") > 0)
        add("R_4260602", wwQty("R_4260602"), `- ${wwQty("R_4260602")} Pkg Flächenkleber (Wandverkleidung)`);
      // Sealing sets by area: Wandfläche, else wall plan + extra panels (winwallSealingArea).
      if (wv?.wvWwSealing) {
        const area = winwallSealingArea(wv, totals);
        for (const l of sealingLines(wv, area)) add(l.productId, l.qty, undefined, WINWALL_EXTRAS.find((x) => x.id === l.productId)!.price);
      }
      if (wv?.wvWwCut && winwallPanels > 0) add("WS-ZUSCHNITT", winwallPanels, `- ${winwallPanels} × Zuschnitt winwall (je Platte)`);
      // No freight per offer: winwall is ordered in collective orders for several
      // customers, so the freight (45,50 € / 85 € Großplatte) is not a job cost.
    }

    // Standard rows: winwall's accessory set (switch + quantity each), no Haßmann set.
    if (kRows?.length) {
      const wwQty = (sku: any) => (wv?.[`wvWw_${sku}`] ? Math.round(Number(String(wv?.[`wvWwQty_${sku}`] ?? "").replace(",", ".")) || 0) : 0);
      for (const sku of Object.values(WINWALL_PROFILES)) {
        if (wwQty(sku) > 0) add(sku, wwQty(sku));
      }
      if (wwQty("R_4260602") > 0)
        add("R_4260602", wwQty("R_4260602"), `- ${wwQty("R_4260602")} Pkg Flächenkleber (Wandverkleidung)`);
      if (wv?.wvWwSealing) {
        const area = Number(String(wv?.wvArea ?? "").replace(",", ".")) || keramicoQty * 2.4225;
        for (const l of sealingLines(wv, area)) add(l.productId, l.qty, undefined, WINWALL_EXTRAS.find((x) => x.id === l.productId)!.price);
      }
    }

    if (wv?.wvSealing && !wwStyleAcc) add("TRWDSET5", 1);
    if (wv?.flechenkleber && !wwStyleAcc) {
      const userQtyAdh = Number(wv?.wvFlachenQty);
      const fallbackAdh = 2 * effectiveQty997 + 2 * effectiveQty1497 + 2 * keramicoQty;
      const qAdh =
        Number.isFinite(userQtyAdh) && userQtyAdh > 0
          ? userQtyAdh
          : fallbackAdh;
      if (qAdh > 0)
        add("R_4260602", qAdh, `- ${qAdh} Pkg Flächenkleber (Wandverkleidung)`);
    }
    let endProfilesQty = 0;
    if (wv?.wvEndProfile && !wwStyleAcc) {
      endProfilesQty = Number(wv?.wvEndProfileQty) || 0;
      if (endProfilesQty > 0) add("V3A", endProfilesQty);
    }
    // Prefer explicit user-entered qty from the WV form
    const userRaw = wv?.wvV3VQty;
    const userV3VQty = Math.max(0, parseInt(userRaw, 10) || 0);
    const corners = Number(wv?.wvCornersCount || 0) || 0;

    // If the user provided a value (including 0), use it; else fall back to (panels - 1)
    if (wwStyleAcc) {
      // winwall (and Standard rows) bring their own Verbindungsprofil (WS80113) above.
    } else if (
      userRaw !== undefined &&
      userRaw !== null &&
      String(userRaw).trim() !== ""
    ) {
      if (userV3VQty > 0) {
        add("V3V", userV3VQty, `- ${userV3VQty} Stk Verbindungsprofil(e)`);
      }
    } else if (totalPanels + keramicoQty >= 2) {
      const qV3V = Math.max(0, totalPanels + keramicoQty - 1 - corners);
      add(
        "V3V",
        qV3V,
        `- ${qV3V} Stk Verbindungsprofil(e) (Plattenanzahl - 1 - ecken)`,
      );
    }
    for (const sku of BADOLUX_WV_ACCESSORIES) {
      const q = Math.round(Number(String(wv?.[`wvBxQty_${sku}`] ?? "").replace(",", ".")) || 0);
      if (wv?.[`wvBx_${sku}`] && q > 0) add(sku, q);
    }
    if (wv?.wvSilikon && !wwStyleAcc) {
      const userQtySilikon = Number(wv?.wvSilikonQty);
      const qtyAbschlussprofil = endProfilesQty;
      // this is the qty of V3A
      let qSilikon;
      if (Number.isFinite(userQtySilikon) && userQtySilikon > 0) {
        // take user choice, but minimum is qty of Abschlussprofil
        qSilikon = Math.max(userQtySilikon, qtyAbschlussprofil);
      } else {
        // if user did not enter a valid value, fall back to Abschlussprofil qty
        qSilikon = qtyAbschlussprofil;
      }
      if (qSilikon > 0) {
        setCat("Kleinmaterial");
        add("2000302", qSilikon);
      }
    }
    setCat(null);
    // ------- BWT · Badewannentür materials -------
    if (offer === "bwt") {
      // Example: standard door quantity
      // Tür-Varianten: jede ausgewählte Tür einzeln mit ihrer Menge hinzufügen
      const doors = [
        { qty: Number(bwt?.bwtDoorStdQty || 0) || 0, pid: "1226" },
        { qty: Number(bwt?.bwtDoorBudgetQty || 0) || 0, pid: "1225" },
        { qty: Number(bwt?.bwtDoorIndWienGlasQty || 0) || 0, pid: "1228" },
        { qty: Number(bwt?.bwtDoorVariodoorQty || 0) || 0, pid: "1320" },
        { qty: Number(bwt?.bwtDoorIndWienQty || 0) || 0, pid: "1227" },
      ];

      const doorInfoById = payload?.bwt?.doorInfoById || {};
      // ponytail: placeholder caption lines (empty "Höhe cm" etc.) can end up
      // saved in older drafts alongside the real "Höhe: 20 cm" value lines;
      // strip them here so both old and new drafts render without duplicates.
      const PLACEHOLDER_DOOR_LINE_RE = /^•?\s*(höhe|breite|standardbreiten?|tiefe\s*[ou])\b(?!:)/i;

for (const door of doors) {
  if (!door.qty) continue;

  let infoLines = Array.isArray(doorInfoById[String(door.pid)])
    ? doorInfoById[String(door.pid)]
    : [];
  if (door.pid === "1227" || door.pid === "1228") {
    infoLines = infoLines.filter(
      (line: any) => !PLACEHOLDER_DOOR_LINE_RE.test(String(line || "").trim())
    );
  }

  add(door.pid, door.qty, null, null, null, { doorInfoLines: infoLines });
}


      // Aids / Haltegriffe quantities (40 / 60 / 80 cm)
      const aidsHg30Qty = Number(bwt?.bwtAidsHaltegriff30Qty || 0) || 0;
      const aidsHg40Qty = Number(bwt?.bwtAidsHaltegriff40Qty || 0) || 0;
      const aidsHg60Qty = Number(bwt?.bwtAidsHaltegriff60Qty || 0) || 0;
      const aidsHg80Qty = Number(bwt?.bwtAidsHaltegriff80Qty || 0) || 0;

      // Helper so BWT Haltegriffe are included in grabTotalQty / cl40Qty
      const addGrab = (pid: any, qty: any) => {
        const q = Number(qty) || 0;
        if (q <= 0) return;

        add(
          pid,
          q,
          null, // use DB name as label
          null, // use DB price as unit
          null,
        );

        // keep global grab counts in sync (used later in pricing/UI logic)
        grabTotalQty += q;
        if (pid === "CLPESG30") {
          cl30Qty += q;
        }
      };
      addGrab("CLPESG30", aidsHg30Qty);
      addGrab("CLPESG40", aidsHg40Qty);
      addGrab("CLPESG60", aidsHg60Qty);
      addGrab("CLPESG80", aidsHg80Qty);

      // BWT: Freier Posten (Zusätzliche Positionen BWT) → as materials
      if (Array.isArray(bwt?.quickAdd) && bwt.quickAdd.length) {
        for (const row of bwt.quickAdd) {
          if (!row) continue;

          const qty = Number(row.qty ?? 0) || 0;
          if (qty <= 0) continue;

          // robust parse of "1.234,56", "1234.56", "799,00 €", etc.
          const unitPrice = parseMoneyStrict(row.price);
          if (!Number.isFinite(unitPrice) || unitPrice <= 0) continue;

          // base name / Bezeichnung
          const rawLabel = String(row.label ?? row.name ?? "").trim();
          const rawPid = String(row.productId ?? "").trim();

          const pid = rawPid || "BWT_CUSTOM";

          // build "name [id]" part
          let base = rawLabel;
          if (rawLabel && rawPid) {
            base = `${rawLabel} [${rawPid}]`;
          }

          // qty formatting (e.g. "3" instead of "3.0")
          let qtyDisplay = "";
          if (Number.isFinite(qty)) {
            qtyDisplay = Number.isInteger(qty) ? String(qty) : String(qty);
          }

          // final label: "qty Stk name [id]"
          let label = base || null;
          if (base && qtyDisplay) {
            label = `- ${qtyDisplay} Stk ${base}`;
          }

          // add(id, qty, labelOverride, unitOverride, source)
          add(
            pid,
            qty,
            label, // e.g. "3 Stk Filterpatrone [FP-123]"
            unitPrice, // user-entered unit price
            "BWT_EXTRA", // 🔹 mark as Freier Posten (BWT) for DOCX
          );
        }
      }

      // bwt[bwtinfoTasks][] can later be mapped to extra materials or work notes if needed.
    }

// ------- HL · Handlauf materials -------
if (offer === "hl") {
  // --------------------------------------------------
  // A) PIPES (canonical only)
  // --------------------------------------------------
  const pipeRows = Array.isArray(hl?.pipes) ? hl.pipes : [];

  for (let i = 0; i < pipeRows.length; i++) {
    const p = pipeRows[i];
    if (!p) continue;

    // MUST be DB productId (FF_*)
    const pid = String(p.productId || "").trim();
    if (!pid) continue;

    const qty = Number(p.qty ?? 1) || 1;

    const diameter = String(p.diameter || "").trim() || "⌀35mm";
    const pipeType = String(p.type || "").trim();

    // lengthCm is already canonical (number in cm) from collectHL()
    const lengthCm = Number(p.lengthCm ?? 0) || 0;

    const quality = String(p.quality || "").trim();
    const color = String(p.color || "").trim();

    //const title = `Edelstahl-Rohr ${diameter}${pipeType ? ` (${pipeType})` : ""}`;
    const title = `Edelstahl-Rohr ${diameter}${quality ? ` (${quality})` : ""}${color ? ` (${color})` : ""}`;

    // HL pipes are sold per meter → qty represents meters, not Stück
    const meters = lengthCm > 0 ? lengthCm / 100 : qty;
    const metersLabel = Number.isInteger(meters)
      ? String(meters)
      : String(meters).replace(".", ",");

    const info: any[] = [];
    //if (pipeType) info.push(`Rohr-Typ: ${pipeType}`);
    //if (quality) info.push(`Qualität: ${quality}`);
    //if (color) info.push(`Farbe: ${color}`);

    const label =
      `- ${metersLabel} m ${title}` +
      (info.length ? `\n${info.map((t) => "   • " + t).join("\n")}` : "");

    add(pid, qty, label, null, "hl_pipe", {
      color,
      lengthCm,
      quality,
      unit: "m",
      meters,
    });
  }

  // --------------------------------------------------
  // B) EXTRAS (canonical only: hl.extras map of FF_* -> qty)
  // --------------------------------------------------
  if (hl?.extras && typeof hl.extras === "object" && !Array.isArray(hl.extras)) {
    for (const [pidRaw, qtyRaw] of Object.entries(hl.extras)) {
      const pid = String(pidRaw || "").trim();
      const q = Number(qtyRaw ?? 0) || 0;

      // Only accept real DB ids (prevents hlBefFlexoGelenk etc)
      if (!pid.startsWith("FF_")) continue;
      if (q <= 0) continue;

      add(pid, q, null, null, "hl_extra");
    }
  }
}

    // ------- HL: quickAdd (user-entered, no DB) → as material lines
    try {
      const qa = payload?.hl?.quickAdd || [];
      if (Array.isArray(qa) && qa.length) {
        // Keep normal rows first, logistik (Speditionskosten) always last
        const sorted = [...qa].sort((a, b) => {
          const aLog = String(a?.productId || "") === "HL_LOGISTIK" ? 1 : 0;
          const bLog = String(b?.productId || "") === "HL_LOGISTIK" ? 1 : 0;
          return aLog - bLog;
        });

        for (const row of sorted) {
          if (!row) continue;

          const qty = Number(row?.qty ?? 0) || 0;
          if (qty <= 0) continue;

          const unitPrice = parseMoneyStrict(row?.price);
          if (!Number.isFinite(unitPrice) || unitPrice <= 0) continue;

          const rawLabel = String(row?.label ?? row?.name ?? "").trim();
          const rawPid = String(row?.productId ?? "").trim();

          const pid = rawPid || "HL_CUSTOM";
          // No product ID in Angebot label — UI can still decorate with [pid] for internal view
          const base = rawLabel || pid;

          // Explicit unit hint (tubes = "m"), else: decimal qty → meters, integer → Stück
          const isMeters = String(row?.unit || "").toLowerCase() === "m" || !Number.isInteger(qty);
          const unitLabel = isMeters ? "m" : "Stk";
          const qtyStr = Number.isInteger(qty)
            ? String(qty)
            : String(qty).replace(".", ",");

          const label = `- ${qtyStr} ${unitLabel} ${base}`;

          setCat(row?.category || "Lieferkosten");
          add(pid, qty, label, unitPrice, "hl_quickadd", {
            unit: isMeters ? "m" : null,
          });
        }
      }
    } catch (e) {
      console.warn("[pricing] hl quick-add failed:", (e as any)?.message || e);
    }

    // ------- HL: permanent Lieferkosten (admin-configured, replaces the old
    // manual "Speditionskosten" HL-tab field for NEW offers). If this payload
    // already carries its own HL_LOGISTIK row — a legacy/reopened offer that
    // was saved with a manually-typed Speditionskosten value — that value
    // wins and we do NOT add a second line, so old offers keep pricing
    // exactly as before.
    try {
      if (offer === "hl") {
        const qa = payload?.hl?.quickAdd || [];
        const hasLegacyLogistik =
          Array.isArray(qa) && qa.some((r) => String(r?.productId || "") === "HL_LOGISTIK");
        if (!hasLegacyLogistik) {
          const lieferPrice = Number(cfg.get("HL_LIEFERKOSTEN", 95));
          if (lieferPrice > 0) {
            setCat("Lieferkosten");
            add(
              "HL_LOGISTIK",
              1,
              "- 1 Stk zzgl. Speditionskosten lange Rohre",
              lieferPrice,
              "hl_lieferkosten_default",
            );
          }
        }
      }
    } catch (e) {
      console.warn("[pricing] hl permanent Lieferkosten failed:", (e as any)?.message || e);
    }

    // ------- BL · Badelift materials -------
    try {
      const qa = payload?.bl?.quickAdd || [];
      if (Array.isArray(qa) && qa.length) {
        for (const row of qa) {
          if (!row) continue;

          const qty = Number(row?.qty ?? 0) || 0;
          if (qty <= 0) continue;

          const rawLabel = String(row?.label ?? row?.name ?? "").trim();
          const rawPid = String(row?.productId ?? "").trim();
          if (!rawPid) continue;

          if (row.kind === "bl-custom") {
            const unitPrice = parseMoneyStrict(row?.price);
            if (!Number.isFinite(unitPrice) || unitPrice <= 0) continue;

            const base = rawLabel ? `${rawLabel} [${rawPid}]` : rawPid;
            const label = `- ${Number.isInteger(qty) ? qty : String(qty)} Stk ${base}`;
            add(rawPid, qty, label, unitPrice, "bl_quickadd_custom");
            continue;
          }

          const label = rawLabel
            ? `- ${Number.isInteger(qty) ? qty : String(qty)} Stk ${rawLabel}`
            : null;

          add(rawPid, qty, label, null, "bl_quickadd");
        }
      }
    } catch (e) {
      console.warn("[pricing] bl quick-add failed:", (e as any)?.message || e);
    }

    // ------- OPTIONALS as material lines (tagged so UI can filter them out of Material/Debug)
    try {
      const selections = collectSelections(payload); // [{productId, qty}]
      const isGrabId = (id: any) =>
  id === "CLPESG30" || id === "CLPESG40" || id === "CLPESG60" || id === "CLPESG80";


      const optGrabTotal = selections
        .filter((s) => isGrabId(s.productId))
        .reduce((a, s) => a + (Number(s.qty) || 0), 0);

      const optCl30 = selections
        .filter((s) => s.productId === "CLPESG30")
        .reduce((a, s) => a + (Number(s.qty) || 0), 0);

      // 🔹 accumulate instead of overwrite
      grabTotalQty += optGrabTotal;
      cl30Qty += optCl30;

      const rehaIds = extractRehaIdsFromOptional(opt);
      let hasReha = false;

      for (const s of selections) {
        const pid = String(s.productId || "").trim();
        const isReha = rehaIds.has(pid);

        if (isReha) hasReha = true;
 if (pid.startsWith("240") || isReha) {
    console.log("[REHA DEBUG] pid", pid, "isReha?", isReha, "sourceRaw optReha[] =", opt?.["optReha[]"]);
  }
        // IMPORTANT: still an "optional", but categorized
        add(pid, s.qty, null, null, isReha ? "optional_reha" : "optional");
      }

      // add delivery once if any REHA picked
      if (hasReha) {
  idsNeeded.add("REHA_DELIVERY");
  lines.push({
    id: "REHA_DELIVERY",
    qty: 1,
    label: "Lieferung (REHA-Team)",
    unitOverride: 6,
    source: "optional",
    docxHide: true, // ✅ hide only in generated file
  });
}


    } catch (e) {
      console.warn("[pricing] optional->materials failed:", (e as any)?.message || e);
    }

    // ------- Sonderduschabtrennung Hassmann (user-entered net price)
    // ------- Duschabtrennung Quick-Add (Hassmann) rows (Pendeltür, Gleittür, Falt-Pendeltür, Walk-In)
    setCat("Duschabtrennung");
    try {
      const KIND_TO_LABEL = {
        PANDELTUER: "Pendeltür Hassmann",
        GLEITUR: "Gleittür Hassmann",
        FLATPANELTUER: "Falt-Pendeltür Hassmann",
        WALKIN_OHNE_TUER: "Walk-In Hassmann",
        SONDER: "Sonderduschabtrennung Hassmann",
      };

      const qa = payload?.duschabtrennung?.quickAdd || [];
      if (Array.isArray(qa) && qa.length) {
        // Read the configurator rows' current price from the daily-updated vigor DB.
        // Only `kind: "config"` rows carry a Vigour/Badolux article number; Hassmann
        // free-text rows keep their entered price.
        //
        // What happens with that price depends on whether this offer was already
        // quoted, i.e. whether an offer number travels with the payload:
        //   fresh quote (no offerNumber) → use the live price, the DB is the truth;
        //   saved offer (offerNumber)    → KEEP the quoted price and only report the
        //                                  difference, because reprints, PDFs and the
        //                                  Kalkulation must match what the customer
        //                                  got. Silently repricing would hide exactly
        //                                  the loss the reopened offer is checked for
        //                                  (quoted 600, today 620 → -20 margin).
        const savedOfferNumber = String(payload?.offerNumber || "").trim();
        // A forced recompute ("Preis neu berechnen") means "give me today's
        // real price for everything", same as the dedicated Vigor-refresh
        // button (__forceLiveVigorPricing) — so it should also adopt a
        // higher/lower live Vigor price here, not just report the drift and
        // keep the quoted one.
        //
        // Gated on `isLockedOffer` (an actual sent Offer, DB-verified —
        // see computePrices) rather than "offerNumber is non-empty": every
        // draft gets an offerNumber from the moment it's created, long
        // before anything is saved, so a string-truthiness check treated
        // every fresh draft as "already quoted" and showed phantom price
        // drift. Only a truly sent, locked offer keeps its old price.
        const isSavedOffer = isLockedOffer && payload?.forceRecompute !== true;
        const driftLines = [];
        let liveNet = new Map();
        const configIds = qa
          .filter((x) => String(x?.kind || "").toUpperCase() === "CONFIG")
          .map((x) => String(x?.productId || "").trim())
          .filter(Boolean);
        if (configIds.length) {
          try {
            liveNet = await getLiveVigourNetPrices(configIds);
            console.info(
              `[pricing] vigor live price: resolved ${liveNet.size}/${new Set(configIds).size} article(s)`,
            );
          } catch (e) {
            console.error(
              "[pricing] vigor live price lookup FAILED (vigor DB unreachable?) — " +
                `pricing ${new Set(configIds).size} configurator article(s) from the ` +
                "configurator snapshot instead, which may be stale:",
              (e as any)?.message || e,
            );
          }
        }

        for (const x of qa) {
          const qty = Number(x?.qty) || 0;
          let price = parseMoneyStrict(x?.price) || 0; // parses "1.099,00" etc.
          if (qty <= 0 || price <= 0) continue;

          const kindUp = String(x?.kind || "GEN").toUpperCase();
          const pid = String(x?.productId || "").trim() || `HASS_${kindUp}`;

          // For "Freier Posten" we already receive exact label via collector.
          const base =
            String(x?.label || "").trim() ||
            (KIND_TO_LABEL as any)[kindUp] ||
            "Duschabtrennung (Hassmann)";
          const label = `- ${qty} Stk ${base}`;
          // "config" = Duschabtrennung (neu) configurator lines (Vigour/Badolux):
          // tagged with their own source so the Kosten UI can skip appending [articleNumber]
          // to these (unlike Hassmann free-text rows, which keep it).
          const isConfig = kindUp === "CONFIG";

          const live = Number(liveNet.get(pid)) || 0;
          const changed = live > 0 && Math.abs(live - price) >= 0.005;
          if (changed && !isSavedOffer) {
            console.info(
              `[pricing] vigor live price: ${pid} ${price} → ${live} EUR net ` +
                "(configurator snapshot was out of date)",
            );
            price = live;
          } else if (changed) {
            // Quoted price stays. Record the delta for the Kosten page / log.
            driftLines.push({
              productId: pid,
              name: base,
              qty,
              quotedNet: price,
              currentNet: live,
              deltaTotal: round2((live - price) * qty),
            });
          }

          // Duschvorhang lines ride along in this array but get their own heading
          setCat(x?.group === "Duschvorhang" ? "Duschvorhang" : "Duschabtrennung");
          add(
            pid,
            qty,
            label,
            price,
            isConfig ? "vigour_config" : null,
            isConfig
              ? {
                  finish: x.finish || null,
                  // Only set when it differs from the quoted price, so the UI can
                  // treat "present" as "worth showing".
                  currentNet: isSavedOffer && changed ? live : null,
                }
              : null,
          );
        }

        if (driftLines.length) {
          const totalDelta = round2(
            driftLines.reduce((a, d) => a + (d.deltaTotal || 0), 0),
          );
          vigorPriceDrift = {
            offerNumber: savedOfferNumber,
            lines: driftLines,
            totalDelta,
          };
          console.warn(
            `[pricing] vigor price drift on saved offer ${savedOfferNumber}: ` +
              `${driftLines.length} article(s), material now ${totalDelta > 0 ? "+" : ""}` +
              `${totalDelta} EUR vs. quoted — quoted prices kept. ` +
              driftLines
                .map((d) => `${d.productId} ${d.quotedNet}→${d.currentNet}`)
                .join(", "),
          );
        }
      }
    } catch (e) {
      console.warn(
        "[pricing] quickAdd (Hassmann) merge failed:",
        (e as any)?.message || e,
      );
    }
    setCat(null);
    // OPTIONAL → Sonderprodukte quick-add
    try {
      const oq = payload?.optional?.quickAdd || [];
      if (Array.isArray(oq) && oq.length) {
        for (const x of oq) {
          const qty = Number(x?.qty) || 0;
          const price = parseMoneyStrict(x?.price) || 0;
          if (qty <= 0 || price <= 0) continue;

          const pid = String(x?.productId || "").trim() || "OPT_CUSTOM";
          const base = String(x?.label || "").trim() || "Sonderprodukt";
          const label = `- ${qty} Stk ${base}`;

          // subgroup null/undefined: follow your Optional pricing bucket
          add(pid, qty, label, price, "optional");
        }
      }
    } catch (e) {
      console.warn("[pricing] optional quick-add failed:", e);
    }

    // ------- Duschwanne: Freier Posten (custom tray not found in DB search)
    setCat("Duschwanne");
    try {
      const dwQa = payload?.duschwanne?.quickAdd || [];
      if (Array.isArray(dwQa) && dwQa.length) {
        for (const x of dwQa) {
          const qty = Math.max(1, Number(x?.qty) || 0);
          const price = parseMoneyStrict(x?.price) || 0;
          const base = String(x?.label || "").trim();
          if (!base || price <= 0) continue;

          const pid = String(x?.productId || "").trim() || "DW_CUSTOM";
          add(pid, qty, `- ${qty} Stk ${base}`, price);
        }
      }
    } catch (e) {
      console.warn("[pricing] Duschwanne quickAdd (Freier Posten) failed:", (e as any)?.message || e);
    }
    setCat(null);

    // ------- Duschabtrennung: Aluprofil für Trockenbau statt Verbindungsprofil
    // (Arbeiten-Tab repeater). Flat price per gap, included in the normal
    // Aufschlag base like any other Duschabtrennung material line — not in
    // NO_MARKUP_IDS.
    setCat("Duschabtrennung");
    try {
      const TROCKENBAU_AUSGLEICH_PRICE = 50;
      const tbRows = payload?.duschwanne?.trockenbauAusgleich || [];
      if (Array.isArray(tbRows) && tbRows.length) {
        tbRows.forEach((r, i) => {
          const mm = String(
            (r && typeof r === "object" ? r.widthMm : r) ?? "",
          ).trim();
          add(
            `TB_AUSGLEICH_${i}`,
            1,
            `- Aluprofil für Trockenbau${mm ? ` (${mm} mm)` : ""}`,
            TROCKENBAU_AUSGLEICH_PRICE,
          );
        });
      }
    } catch (e) {
      console.warn(
        "[pricing] Aluprofil für Trockenbau (Duschabtrennung) failed:",
        (e as any)?.message || e,
      );
    }
    setCat(null);

    // ------- Resolve names/prices once
    for (const id of [...idsNeeded] as string[]) if (SUCCESSOR_FALLBACK.has(id)) idsNeeded.add(SUCCESSOR_FALLBACK.get(id));
    const productMap = await getProductsByIds([...idsNeeded]);
    // A successor is taken from the daily-refreshed "vigor" DB first (owner 2026-12-01:
    // TRAGD9060 is maintained there, GC price): its live net price bills the line, and the
    // name comes from the internal record of the successor or, failing that, of the article
    // it replaces. Not in vigor and not in the product list: back to the old article.
    const successorIds = [...new Set(lines.map((l) => l.id).filter((id) => SUCCESSOR_FALLBACK.has(id)))];
    let successorLive = new Map();
    if (successorIds.length) {
      try { successorLive = (await fetchVigourNetPrices(successorIds)) || new Map(); }
      catch (e: any) { console.error(`[pricing] vigor live price for successor article(s) [${successorIds.join(", ")}] failed: ${e?.message || e}`); }
    }
    for (const l of lines) {
      if (!SUCCESSOR_FALLBACK.has(l.id)) continue;
      const old = SUCCESSOR_FALLBACK.get(l.id)!;
      const live = Number(successorLive.get(l.id));
      if (live > 0) {
        const own = productMap.get(l.id), prev = productMap.get(old);
        productMap.set(l.id, { price: live, name: (own?.name || prev?.name || "") });
      } else if (!productMap.has(l.id)) l.id = old;
    }

    // WV panel articles (V3WV* / V3WVK*) are priced in Vigor, not in the
    // internal BU Products collection. Look them up live before resolution.
    const wvArticleIds = [...new Set(lines.map(l => l.id).filter(id => /^V3WVK?\d/.test(id)))];
    const vigorWvPrices = wvArticleIds.length ? await getLiveVigourNetPrices(wvArticleIds) : new Map();

    // Drift on plain DB-priced lines (Optionale Produkte, Material, etc.) —
    // same "keep quoted, warn about the difference" contract the Vigor
    // Duschabtrennung check already applies below, extended to every other
    // line, which previously had no such protection: a DB price change
    // silently altered an already-quoted total with no warning at all.
    const priorMaterialLines = priorSnapshot?.pricing?.materials?.lines || [];
    const priorUnitById = new Map<string, number>(
      priorMaterialLines.map((pl: any) => [pl.productId, Number(pl.unitPrice) || 0]),
    );
    const productDriftLines: any[] = [];

    const resolved: any[] = lines.map((l) => {
      // A product missing from the list bills 0 € under its bare id. A line that carries
      // a fallback (the Badolux Unterbau) bills that price instead, and says so in the log.
      const fallback = !productMap.has(l.id) ? (l as any).meta?.fallback : null;
      if (fallback) console.error(`[pricing] ${l.id} missing in Products — billed at the fallback ${fallback.price} € (create it: v2/scripts/badolux-unterbau-products-2026-12.cjs)`);
      const prod = productMap.get(l.id) || (fallback ? { price: fallback.price, name: fallback.name } : { price: 0, name: "" });

      let unit;
      if ((l as any).perM2Base && prod.price) {
        unit = round2((Number(prod.price) || 0) / Number((l as any).perM2Base)); // €/m² from set
      } else if (Number.isFinite(l.unitOverride)) {
        unit = Number(l.unitOverride);
      } else if (vigorWvPrices.has(l.id)) {
        unit = Number(vigorWvPrices.get(l.id)) || 0;
      } else {
        unit = Number(prod.price) || 0;
      }

      // ✅ HL pipe pricing: DB price is €/lfm, multiply by length (m)
if (l.source === "hl_pipe") {
  const cm = Number((l as any)?.meta?.lengthCm ?? 0) || 0;
  if (cm > 0 && Number(prod.price) > 0) {
    const meters = cm / 100;
    unit = round2(Number(prod.price) * meters);
  }
}

      // 👇 special rule for Fußboden-Paneele
      if (l.id === "V5FB02" || l.id === "AVP-W") {
        unit = round2(unit / 8);
      }
      if (l.source === "optional_reha") {
      unit = round2(grossToNet(unit, cfg.get('TAX_RATE', 0.19)));
    }
      // Supplier discount off the DB price (e.g. Keramico −10 %), set per line.
      const lineDiscount = Number((l as any)?.meta?.discount) || 0;
      if (lineDiscount > 0 && lineDiscount < 1) unit = round2(unit * (1 - lineDiscount));


      const displayNameBase = (prod.name || "").trim() || (l as any).meta?.name || l.id;
      const metaColor = typeof (l as any)?.meta?.color === "string" ? (l as any).meta.color.trim() : "";
      const isWvPanel = /^V3WVK?\d/.test(l.id);

      // WV panels picked on the Fußboden tab are "Aluverbundplatte"; picked on
      // the Wandverkleidung tab they keep the "Wandverkleidung" name.
      const wvBase = l.category === "Fußboden"
        ? "Aluverbundplatte"
        : `Wandverkleidung 3.0 Alu ${/^V3WVK/.test(l.id) ? "997" : "1497"}×2550 mm`;
      // winwall plates: our own name (Wand: "Wandverkleidung Alu …", Fußboden: "Aluverbundplatte …"),
      // never the DB's "winwall Duschrückwand …". Accessories (WS80xxx) keep the DB name.
      const isWwPlate = /^(WS|NW)[0-7]\d{2}(13|15|16|17)$/.test(l.id) && !!(l as any).meta?.name;
      const displayName = isWvPanel
        ? (metaColor ? `${wvBase} (${metaColor})` : wvBase)
        : isWwPlate ? (l as any).meta.name : displayNameBase;

      const builtLabel = l.id === "PLA5282"
        ? `- 1 Set ${displayNameBase}`
        : `- ${l.qty} Stk ${displayName}`;
      const label = l.label || builtLabel;

      let finalLabel = label;
// --- BWT: Universal / Standard Tür (1226) color suffix for Kosten/UI ---
if (offer === "bwt" && String(l.id || "").trim() === "1226") {
  const raw = String(payload?.bwt?.tray_color || payload?.bwt?.bwtDoorStdColor || "").trim();
  const c = { "weiß": "Weiß", Beige: "Bahama Beige", bahama_beige: "Bahama Beige", manhattan: "Manhattan" }[raw] || raw;
  if (c && !/—\s*Farbe:/i.test(finalLabel)) {
    finalLabel += ` — Farbe: ${c}`;
  }
}


// helper: remove any leading bullets/dashes/spaces from incoming lines
const cleanInfoLine = (t: any) =>
  String(t ?? "")
    .replace(/^[\s•·\-–—]+/g, "")   // ✅ removes "• ", "-", "–", etc
    .trim();

const rawInfoLines = (l as any)?.meta?.doorInfoLines;
const infoLines = Array.isArray(rawInfoLines)
  ? rawInfoLines.map(cleanInfoLine).filter(Boolean)
  : [];

if (infoLines.length) {
  // newline based (safe for UI + DOCX)
  finalLabel += "\n" + infoLines.map((t) => "   • " + t).join("\n");
}

      // Line was quoted before on a SENT offer (isLockedOffer, DB-verified)
      // and its live DB price has since moved: keep billing the quoted
      // price and flag the difference, exactly like the Vigor check below
      // — but for any plain DB-priced line, not just Duschabtrennung config
      // rows. Gated on isLockedOffer, not just "a priorSnapshot exists",
      // because priorSnapshot can also be an unsent Draft's own last save —
      // that's not a quote to protect, just this draft's previous state,
      // and comparing against it produced phantom drift on every edit.
      // forceRecompute ("Preis neu berechnen") skips this and adopts the
      // live price, same as it already does for Vigor lines.
      let lineCurrentNet = null;
      if (isLockedOffer && payload?.forceRecompute !== true) {
        const priorUnit = priorUnitById.get(l.id) || 0;
        if (priorUnit > 0 && Math.abs(unit - priorUnit) >= 0.005) {
          lineCurrentNet = unit;
          productDriftLines.push({
            productId: l.id,
            name: displayName,
            qty: l.qty,
            quotedNet: priorUnit,
            currentNet: unit,
            deltaTotal: round2((unit - priorUnit) * l.qty),
          });
          unit = priorUnit;
        }
      }

      // --- BWT: Einstiegshilfen (Haltegriffe) ---
      let lineTotal;
      if (offer === "bwt") {
        const pid = String(l.id || "").trim();
        const isBwtGrab =
          (pid === "CLPESG30" || pid === "CLPESG40" || pid === "CLPESG60" || pid === "CLPESG80") &&
          l.source !== "optional"; // only the BWT page "zusätzliche Einstiegshilfen", not global optionals

        if (isBwtGrab && markupPctForBwt > 0) {
          // unitPrice stays = DB price
          // lineTotal gets DB price * (1 + Aufschlag) * qty
          lineTotal = round2(unit * (1 + markupPctForBwt) * l.qty);
        } else {
          lineTotal = round2(unit * l.qty);
        }
      } else {
        // non-BWT: normal calculation
        lineTotal = round2(unit * l.qty);
      }

      // For HL pipes: display qty = meters (line total already €/lfm * meters)
      const isHlPipe = l.source === "hl_pipe";
      const displayQty = isHlPipe
        ? Number((l as any)?.meta?.meters ?? ((l as any)?.meta?.lengthCm ?? 0) / 100) || l.qty
        : l.qty;
      const displayUnit = (l as any)?.meta?.unit || null;

      return {
  productId: l.id,
  name: displayName,
color: metaColor || null,
  qty: displayQty,
  unit: displayUnit,
  unitPrice: unit,
  lineTotal,
  label: finalLabel,                 // still available everywhere
  labelLines: [label, ...infoLines],  // ✅ NEW: UI can render true multiline easily
  source: l.source || null,
  finish: (l as any)?.meta?.finish || null,
  // Today's vigor net price when it differs from the quoted one (saved offers only).
  currentNet: (l as any)?.meta?.currentNet ?? lineCurrentNet,
  hassmannArticle: (l as any)?.meta?.hassmannArticle || null,
  hassmannQty: (l as any)?.meta?.hassmannQty || null,
  docxHide: !!l.docxHide,
  category: l.category || null,
};

    });

    const sum = round2(resolved.reduce((a, x) => a + (x.lineTotal || 0), 0));

    // Return grabCounts at materials-level; UI or computePrices can bubble it up
    const GRAB_IDS = ["CLPESG30", "CLPESG40", "CLPESG60", "CLPESG80"];
    const grabQtyById = Object.fromEntries(
      GRAB_IDS.map((id) => {
        const row = resolved.find((l) => (l.productId || l.id) === id);
        return [id, Number(row?.qty || 0) || 0];
      }),
    );
    const grabTotal = GRAB_IDS.reduce((a, id) => a + (grabQtyById[id] || 0), 0);
    // Aktion Haltegriff: the free one is the first eligible article in the offer.
    // The eligible list is the offer's own snapshot (pricingRules.grabBonusIds,
    // taken from GRAB_BONUS_IDS at save time), so later admin edits never
    // reprice a saved offer. Absent → the historical 30 cm-only rule.
    const grabBonusIds = Array.isArray(payload?.pricingRules?.grabBonusIds)
      ? payload.pricingRules.grabBonusIds
      : ["CLPESG30"];
    const freeId =
      grabBonusIds.find((id: any) =>
        resolved.some((l) => (l.productId || l.id) === id && Number(l.qty) > 0),
      ) || null;
    // Offers with pricingRules.grabBonusRefId only get that article's value
    // free (the 30 cm bar); a longer bar pays the difference. Absent → the
    // whole free unit is free, as before.
    const grabBonusRefId = payload?.pricingRules?.grabBonusRefId || null;
    let refUnit = null;
    if (freeId && grabBonusRefId) {
      const refLine = resolved.find((l) => (l.productId || l.id) === grabBonusRefId);
      refUnit = refLine
        ? Number(refLine.unitPrice) || 0
        : (await getProductsByIds([grabBonusRefId])).get(grabBonusRefId)?.price || 0;
    }

    // Merge in drift from plain DB-priced lines — same shape as the Vigor
    // drift above, just a different price source, so the existing
    // Kosten-Details banner renders both without any UI change.
    if (productDriftLines.length) {
      const productTotalDelta = round2(
        productDriftLines.reduce((a, d) => a + (d.deltaTotal || 0), 0),
      );
      vigorPriceDrift = vigorPriceDrift
        ? {
            ...vigorPriceDrift,
            lines: [...vigorPriceDrift.lines, ...productDriftLines],
            totalDelta: round2(vigorPriceDrift.totalDelta + productTotalDelta),
          }
        : {
            offerNumber: String(payload?.offerNumber || "").trim(),
            lines: productDriftLines,
            totalDelta: productTotalDelta,
          };
    }

    return {
      title: getMaterialsTitle(offer),
      lines: resolved,
      sum,
      vigorPriceDrift,
      grabCounts: {
        cl30: grabQtyById.CLPESG30 || 0,
        cl40: grabQtyById.CLPESG40 || 0,
        cl60: grabQtyById.CLPESG60 || 0,
        cl80: grabQtyById.CLPESG80 || 0,
        total: grabTotal,
        freeId,
        refUnit,
      },
    };
  }

  // Services (zones removed)
  function computeServiceCosts(payload: any) {
    const offer = getActiveOffer(payload);
    const b = payload?.Kundendaten || {};
    const arbeits = payload?.Arbeitszeit || {};

    const payer =
      b.payer === "Kassenkunde" ? "KK" : b.payer === "Selbstzahler" ? "SZ" : "";

    const workDays = Number(arbeits.workDays ?? b.workDays ?? 0) || 0;
    const travelDaysRaw = Number(arbeits.travelDays ?? b.travelDays);
    const travelDays = Number.isFinite(travelDaysRaw)
      ? Math.max(0, travelDaysRaw)
      : Math.max(0, workDays || 1);

    // NEW: distance from Arbeitszeit, fallback to Kundendaten
    const oneWayKm = Number(arbeits.distanceKm ?? b.distanceKm ?? 0) || 0;
    const roundTripKm = Math.max(0, oneWayKm * 2 * travelDays);

    // NEW: hours from Arbeitszeit, fallback to old Kundendaten keys
    const total_hours_numeric =
      Number(b.totalHoursNumeric ?? arbeits.totalHoursNumeric ?? 0) || 0;

    const total_hours_HH_mm =
      String(arbeits.totalHoursHHMM ?? b.totalHoursHHMM ?? "") || "";

    const reise_hours_numeric =
      Number(arbeits.ReiseHoursNumeric ?? b.ReiseHoursNumeric ?? 0) || 0;

    const Arbeitszeit_hours_numeric =
      Number(arbeits.ArbeitHoursNumeric ?? b.ArbeitHoursNumeric ?? 0) || 0;

    const laborHours = Arbeitszeit_hours_numeric;

    const isBwt = offer === "bwt";
    const isSingleWorker = isBwt || offer === "hl";
    const handwerkerCount = isSingleWorker ? 1 : 2;
    const laborRateKK = cfg.get('LABOR_RATE_KK', 69.5);
    const laborRateSZ = cfg.get('LABOR_RATE_SZ', 69.5);
    const bwtLaborRate = cfg.get('LABOR_RATE_BWT', 79.5);
    const kmRate = cfg.get('KM_RATE', 0.35);
    const travelSecondWorkerRateRaw =
      Number(arbeits.travelSecondWorkerRate ?? b.travelSecondWorkerRate ?? 25) || 25;
    const sitz_reise_Rate = travelSecondWorkerRateRaw === 35 ? 35 : 25;

    const fahrzeugbereitstellung = cfg.get('FAHRZEUGBEREITSTELLUNG', 80.0);
    const werkzeug = cfg.get('WERKZEUG', 7.5);
    const beraeumung = cfg.get('BERAEUMUNG', 4.5);
    const kilometerpauschale = round2(roundTripKm * kmRate);
    const laborRate = isBwt
      ? bwtLaborRate
      : payer === "KK" ? laborRateKK : payer === "SZ" ? laborRateSZ : 0;

    const formatQty = (n: any) => Number(n || 0).toFixed(2).replace(".", ",");

    const lines = [];
    lines.push({
      key: "fahrzeug",
      label: `- ${formatQty(workDays)} Stk Fahrzeugbereitstellung`,
      qty: workDays,
      unitPrice: round2(fahrzeugbereitstellung),
      amount: round2(fahrzeugbereitstellung * workDays),
    });
    lines.push({
      key: "werkzeuge",
      label: `- ${formatQty(
        workDays,
      )} Stk Bereitstellung und Vorhaltung von Maschinen & Werkzeugen`,
      qty: workDays,
      unitPrice: round2(werkzeug),
      amount: round2(werkzeug * workDays),
    });
    lines.push({
      key: "beraeumung",
      label: `- ${formatQty(workDays)} Stk Beräumung der Baustelle`,
      qty: workDays,
      unitPrice: round2(beraeumung),
      amount: round2(beraeumung * workDays),
    });
    if (roundTripKm > 0) {
      lines.push({
        key: "kilometer",
        label: `- ${roundTripKm} km Kilometerpauschale `,
        amount: kilometerpauschale,
      });
    }
    if (total_hours_numeric > 0 && laborRate > 0) {
      // Split into two transparent lines so each line's shown math reconciles
      // with its amount. Work hours are billed at handwerkerCount × laborRate;
      // travel hours differ (BWT: same rate, 1 worker; sonst: driver at
      // laborRate + second worker at the reduced sitz_reise_Rate).
      // Each line carries qty (Std) and unitPrice (€/Std) so the Kosten table
      // reconciles: Menge × Einzelpreis = Gesamt. For work hours the unit price
      // is the crew rate (handwerkerCount × laborRate); for travel it's the
      // per-hour travel rate (BWT: bwtLaborRate; sonst: driver + reduced 2nd worker).
      if (Arbeitszeit_hours_numeric > 0) {
        const arbeitUnit = round2(handwerkerCount * laborRate);
        lines.push({
          key: "facharbeiter",
          label: `- ${formatQty(Arbeitszeit_hours_numeric)} Std Arbeitszeit × ${handwerkerCount} Facharbeiter × ${formatQty(laborRate)} €`,
          qty: Arbeitszeit_hours_numeric,
          unit: "Std",
          unitPrice: arbeitUnit,
          amount: round2(Arbeitszeit_hours_numeric * arbeitUnit),
          docxHide: true,
        });
      }
      if (reise_hours_numeric > 0) {
        const reiseUnit = isSingleWorker
          ? round2(laborRate)
          : round2(laborRate + sitz_reise_Rate);
        const reiseLabel = isSingleWorker
          ? `- ${formatQty(reise_hours_numeric)} Std Anfahrt × ${handwerkerCount} Facharbeiter × ${formatQty(laborRate)} €`
          : `- ${formatQty(reise_hours_numeric)} Std Anfahrt × (${formatQty(laborRate)} € + ${formatQty(sitz_reise_Rate)} €)`;
        lines.push({
          key: "reisezeit",
          label: reiseLabel,
          qty: reise_hours_numeric,
          unit: "Std",
          unitPrice: reiseUnit,
          amount: round2(reise_hours_numeric * reiseUnit),
          docxHide: true,
        });
      }
    }
    let extraAufgabeAmount = 0;

    // Extra Arbeitszeit: nur für BWT-Angebote berücksichtigen
    let extraHours = 0;
    if (offer === "bwt") {
      extraHours = Number(arbeits.extraHoursTotal ?? 0) || 0;

      if (extraHours > 0 && laborRate > 0) {
        const extraAmount = round2(extraHours * handwerkerCount * laborRate);
        extraAufgabeAmount = extraAmount; // 🔹 remember for Zwischensumme

        lines.push({
          key: "extraAufgabe",
          label: "- extra Aufgabe",
          amount: extraAmount,
        });
      }
    }

    // Work notes unchanged
    try {
      const notes = computeWorkNotes(payload);
      for (const n of notes) lines.push(n);
    } catch (e) {
      console.warn("[pricing] computeWorkNotes failed:", (e as any)?.message || e);
    }

    const posTitle = "Auszuführende Arbeiten";
    const sum = round2(lines.reduce((a, x) => a + (x.amount || 0), 0));

    // Per-employee time + cost breakdown (Kalkulation-only reporting, not
    // billing). Every crew member works the same on-site/travel hours; what
    // differs is their billing rate — same split the BU Arbeitszeit tab's
    // "Mitarbeiter 1 (Fahrer)" / "Mitarbeiter 2" debug preview shows, but
    // using the actual rates that drive the Facharbeiter/Reisezeit lines
    // above, so per-employee costs sum exactly to that Lohn total.
    const employees = [];
    if (isSingleWorker) {
      employees.push({
        label: isBwt ? "Facharbeiter" : "Mitarbeiter 1 (Fahrer)",
        onSiteHours: laborHours,
        travelHours: reise_hours_numeric,
        onSiteRate: laborRate,
        travelRate: laborRate,
      });
    } else if (handwerkerCount > 0) {
      employees.push({
        label: "Mitarbeiter 1 (Fahrer)",
        onSiteHours: laborHours,
        travelHours: reise_hours_numeric,
        onSiteRate: laborRate,
        travelRate: laborRate,
      });
      if (handwerkerCount > 1) {
        employees.push({
          label: "Mitarbeiter 2",
          onSiteHours: laborHours,
          travelHours: reise_hours_numeric,
          onSiteRate: laborRate,
          travelRate: sitz_reise_Rate,
        });
      }
    }
    const timeBreakdown = {
      workHoursOverall: round2(laborHours * employees.length),
      travelHoursOverall: round2(reise_hours_numeric * employees.length),
      totalHoursOverall: round2((laborHours + reise_hours_numeric) * employees.length),
      employees: employees.map((e) => {
        const onSiteCost = round2(e.onSiteHours * e.onSiteRate);
        const travelCost = round2(e.travelHours * e.travelRate);
        return {
          ...e,
          totalHours: round2(e.onSiteHours + e.travelHours),
          onSiteCost,
          travelCost,
          totalCost: round2(onSiteCost + travelCost),
        };
      }),
    };

    return {
      title: posTitle,
      lines,
      sum,
      payer,
      zoneLabel: "",
      distanceKm: roundTripKm,
      laborHours,
      reiseHours: reise_hours_numeric,
      laborRate,
      isBwt,
      extraAufgabeAmount,
      travelSecondWorkerRate: sitz_reise_Rate,
      timeBreakdown,
    };
  }

  // --- BWT: "Enthält je Einheit" rows, with real prices from DB ---
  async function computeBwtIncludedLines(payload: any) {
    const offer = getActiveOffer(payload);
    if (offer !== "bwt") return [];

    const b = payload?.Arbeitszeit || {};
    const bwt = payload?.bwt || {};

    // distance (same logic as in computeServiceCosts)
    const travelDaysRaw = Number(b.travelDays ?? b.workDays ?? 0);
    const travelDays = Number.isFinite(travelDaysRaw)
      ? Math.max(0, travelDaysRaw)
      : 1;
    // Freigrenzen (km/Reisezeit): buildPayload() snapshots the admin-config
    // value that was live at save time into pricingRules (see script.js).
    // If the admin later tightens/removes the free allowance, offers already
    // saved keep the number they were quoted with instead of silently
    // repricing on reopen. A payload with no snapshot predates this
    // mechanism entirely — those keep the historical 200 km / 2 h that has
    // always applied, NOT whatever the admin has configured right now.
    const pr = payload?.pricingRules || {};
    const kmFreeThreshold = pr.bwtKmFreeThreshold != null
      ? Number(pr.bwtKmFreeThreshold)
      : 200;

    const oneWayKm = Number(b.distanceKm || 0) || 0;
    const roundTripKm = Math.max(0, oneWayKm * 2 * travelDays);
    const billedKm = Math.max(0, roundTripKm - kmFreeThreshold);
    const kmRate = cfg.get('KM_RATE', 0.35);
    const kmAmount = round2(billedKm * kmRate);

    // door quantity: sum of ALL BWT door variants, only real qty > 0
    const rawDoorQty =
      (Number(bwt?.bwtDoorStdQty || 0) || 0) +
      (Number(bwt?.bwtDoorBudgetQty || 0) || 0) +
      (Number(bwt?.bwtDoorIndWienGlasQty || 0) || 0) +
      (Number(bwt?.bwtDoorVariodoorQty || 0) || 0) +
      (Number(bwt?.bwtDoorIndWienQty || 0) || 0);

    const doorQty = rawDoorQty > 0 ? rawDoorQty : 0;
    const hasDoor = doorQty > 0;

    const out = [];

    // Same four lines BU shows (Fahrzeugbereitstellung/Werkzeug/Beräumung
    // priced per Arbeitstag — same config keys computeServiceCosts() uses),
    // plus BWT's own Kilometerpauschale/Facharbeiter/Reisezeit math below.
    const workDays = Number(b.workDays ?? 0) || 0;
    const formatQty = (n: any) => Number(n || 0).toFixed(2).replace(".", ",");
    if (workDays > 0) {
      const fahrzeugbereitstellung = cfg.get('FAHRZEUGBEREITSTELLUNG', 80.0);
      const werkzeug = cfg.get('WERKZEUG', 7.5);
      const beraeumung = cfg.get('BERAEUMUNG', 4.5);
      out.push({
        key: "fahrzeug",
        label: `- ${formatQty(workDays)} Stk Fahrzeugbereitstellung`,
        qty: workDays,
        unitPrice: round2(fahrzeugbereitstellung),
        lineTotal: round2(fahrzeugbereitstellung * workDays),
      });
      out.push({
        key: "werkzeuge",
        label: `- ${formatQty(workDays)} Stk Bereitstellung und Vorhaltung von Maschinen & Werkzeugen`,
        qty: workDays,
        unitPrice: round2(werkzeug),
        lineTotal: round2(werkzeug * workDays),
      });
      out.push({
        key: "beraeumung",
        label: `- ${formatQty(workDays)} Stk Beräumung der Baustelle`,
        qty: workDays,
        unitPrice: round2(beraeumung),
        lineTotal: round2(beraeumung * workDays),
      });
    }

    // Kilometerpauschale (already reduced by the free-km threshold) — its own
    // line, not combined with Reisezeit.
    if (kmAmount > 0) {
      out.push({
        key: "kilometer",
        label: `- ${roundTripKm} km Kilometerpauschale`,
        qty: 1,
        unitPrice: kmAmount,
        lineTotal: kmAmount,
      });
    }

    // Labor only (Kilometerpauschale/Reisezeit, Facharbeiter). Lieferkosten,
    // Tür and Kleinmaterial are genuine materials — computeBwtMaterialExtras
    // below builds those as priced material lines instead.
    return out;
  }

  // Lieferkosten Badewannentür (140322) + Kleinmaterial (KM02) as priced
  // material-line objects — same shape computeMaterials produces, so callers
  // can push them straight into materials.lines / materials.sum.
  async function computeBwtMaterialExtras(payload: any) {
    const offer = getActiveOffer(payload);
    if (offer !== "bwt") return [];

    const bwt = payload?.bwt || {};

    const rawDoorQty =
      (Number(bwt?.bwtDoorStdQty || 0) || 0) +
      (Number(bwt?.bwtDoorBudgetQty || 0) || 0) +
      (Number(bwt?.bwtDoorIndWienGlasQty || 0) || 0) +
      (Number(bwt?.bwtDoorVariodoorQty || 0) || 0) +
      (Number(bwt?.bwtDoorIndWienQty || 0) || 0);

    const doorQty = rawDoorQty > 0 ? rawDoorQty : 0;
    if (doorQty <= 0) return [];

    const qtyStr = doorQty.toFixed(2).replace(/\.00$/, "");

    const ids = ["140322", "KM02"];
    const map = await getProductsByIds(ids);

    // Lieferkosten Badewannentür: admin-editable via config (falls back to the
    // product DB price for 140322, then to the schema default 59,00 €).
    const lieferPrice = Number(
      cfg.get('BWT_LIEFERKOSTEN', Number(map.get("140322")?.price || 0)),
    );
    const kleinPrice = Number(map.get("KM02")?.price || 0);

    const out = [];

    if (lieferPrice > 0) {
      out.push({
        productId: "140322",
        name: map.get("140322")?.name || "Lieferkosten Badewannentür",
        qty: doorQty,
        unitPrice: lieferPrice,
        lineTotal: round2(lieferPrice * doorQty),
        label: `- ${qtyStr} Stk Lieferkosten Badewannentür`,
        category: "Kleinmaterial",
      });
    }

    if (kleinPrice > 0) {
      out.push({
        productId: "KM02",
        name: map.get("KM02")?.name || "Kleinmaterial",
        qty: doorQty,
        unitPrice: kleinPrice,
        lineTotal: round2(kleinPrice * doorQty),
        label: `- ${qtyStr} Stk Kleinmaterial`,
        category: "Kleinmaterial",
      });
    }

    return out;
  }

  return {
    computePrices: async (payload: any) => {
      const savedOfferNumber = String(payload?.offerNumber || "").trim();

      // 1) A saved Offer marked `locked` is a finalized, sent document — its
      // price is immutable. Checked against the DB record itself, never a
      // client-supplied flag, and never bypassed by `forceRecompute`: that
      // is the actual guarantee. Editing a sent offer means saving it as a
      // new Entwurf, which gets its own offer number (routes/drafts.js
      // freshNumberIfSent) and therefore prices against current values.
      let existingOfferSnapshot = null;
      if (savedOfferNumber) {
        existingOfferSnapshot = await fetchPriorSnapshot(OfferModel, { offerNumber: savedOfferNumber });
        if (existingOfferSnapshot?.locked && existingOfferSnapshot?.pricing) {
          // _locked tells the UI why edits don't move the price (response flag, never persisted).
          return { ...JSON.parse(JSON.stringify(existingOfferSnapshot.pricing)), _locked: true };
        }
      }

      // 2) Not a sent offer: check for a
      // server-computed snapshot from the last save, subject to the
      // AUTO_RECOMPUTE_PRICING admin toggle — this is what lets an edited
      // offer/draft keep showing its last price instead of recomputing when
      // auto-recompute is disabled. Offer (a finalized/invoiced price) takes
      // priority over Draft (a work-in-progress snapshot) when a number
      // somehow matches both.
      // Kept beyond this block (not just a local const) — computeMaterials()
      // reuses the same snapshot to flag drift on plain DB-priced lines
      // (Optionale Produkte, Material, ...), not just to decide whether to
      // serve it verbatim here.
      let priorSnapshot = null;
      if (savedOfferNumber && payload?.forceRecompute !== true) {
        const fromOffer = cachedResponseFor(existingOfferSnapshot, payload);
        if (fromOffer) return fromOffer;
        if (existingOfferSnapshot?.pricing) priorSnapshot = existingOfferSnapshot;

        if (!priorSnapshot) {
          const existingDraft = await fetchPriorSnapshot(DraftModel, { offerNumber: savedOfferNumber });
          const fromDraft = cachedResponseFor(existingDraft, payload);
          if (fromDraft) return fromDraft;
          if (existingDraft?.pricing) priorSnapshot = existingDraft;
        }
      }

      // AH, HMS, WD compute pricing client-side — return empty shell to avoid BU fallback
      const _offerKey = String(
        payload?.activeOffer || payload?.currentOfferKey || payload?.offerType || ""
      ).toLowerCase();
      if (_offerKey === "ah" || _offerKey === "hms" || _offerKey === "wd") {
        return {
          total: 0, selfPayAmount: 0, markup: 0, markupPct: 0,
          netAfterRabatt_and_Bonus: 0, material_afterRabatt_and_aufschlag: 0,
          materials: { title: "", lines: [], sum: 0 },
          services: { title: "", lines: [], sum: 0 },
          items: [], _clientSideOffer: true,
        };
      }
      const selections = collectSelections(payload);
      const ids = [...new Set(selections.map((s) => s.productId))];
      const productMap = await getProductsByIds(ids);

      const items = selections.map((s) => {
        const prod = productMap.get(s.productId) || { price: 0 };
        const unit = prod.price;
        const qty = s.qty || 1;
        return {
          productId: s.productId,
          qty,
          unitPrice: unit,
          lineTotal: round2(unit * qty),
        };
      });

      let materials: any = { title: "", lines: [], sum: 0 };
      try {
        materials = await computeMaterials(payload, priorSnapshot, !!existingOfferSnapshot?.locked);
      } catch (e) {
        console.error("[pricing] computeMaterials failed:", e);
      }

      let services: any = {
        title: "",
        lines: [],
        sum: 0,
        payer: "",
        zoneLabel: "",
        distanceKm: 0,
        laborHours: 0,
        laborRate: 0,
      };
      try {
        services = computeServiceCosts(payload) || services;
      } catch (e) {
        console.error("[pricing] computeServiceCosts failed:", e);
      }
      const originalServicesSum = Number(services?.sum || 0);
      // figure out active offer here
      const offer =
        payload?.activeOffer ||
        payload?.currentOfferKey ||
        payload?.offerType ||
        "bu";

      // --- BWT: Enthält-je-Einheit rows with real prices (labor only — the
      // "Auszuführende Arbeiten" position) ---
      let bwtIncludedDisplayUI: any[] = [];
      // --- BWT: Lieferkosten + Kleinmaterial as priced material lines (the
      // "Material für Badewannentür" position) ---
      let bwtMaterialExtrasTotal = 0;
      if (offer === "bwt") {
        try {
          bwtIncludedDisplayUI = await computeBwtIncludedLines(payload);
        } catch (e) {
          console.error("[pricing] computeBwtIncludedLines failed:", e);
        }

        try {
          const extras = await computeBwtMaterialExtras(payload);
          for (const line of extras) {
            materials.lines.push(line);
            materials.sum = round2((materials.sum || 0) + line.lineTotal);
            bwtMaterialExtrasTotal = round2(bwtMaterialExtrasTotal + line.lineTotal);
          }
        } catch (e) {
          console.error("[pricing] computeBwtMaterialExtras failed:", e);
        }

        // Arbeitszeit (Facharbeiter/Reisezeit hours), with the price math
        // spelled out in the label ("- 18,00 Std Arbeitszeit × 2 Facharbeiter
        // × 69,50 €"): shown on the Kosten tab's "Enthält je Einheit" list so
        // the calculation is visible there, but kept out of the offer PDF —
        // computeServiceCosts already marks these docxHide:true, and the docx
        // builder skips any line with that flag.
        (services.lines || [])
          .filter((l: any) => l?.key === "facharbeiter" || l?.key === "reisezeit")
          .forEach((l: any) => {
            bwtIncludedDisplayUI.push({
              productId: l.key,
              label: l.label,
              qty: Number(l.qty || 0),
              unit: l.unit || "",
              unitPrice: Number(l.unitPrice || 0),
              lineTotal: Number(l.amount || 0),
              docxHide: true,
            });
          });

        // Service lines shown under "Auszuführende Arbeiten" are the BWT labor
        // rows, not whatever computeServiceCosts produced generically.
        services.lines = bwtIncludedDisplayUI;
      }

      // --- BWT: Summe Leistungen aus den BWT-Leistungszeilen + Extra Arbeitszeit ---
      let bwtLeistungenSum = 0;
      if (
        offer === "bwt" &&
        Array.isArray(bwtIncludedDisplayUI) &&
        bwtIncludedDisplayUI.length
      ) {
        bwtLeistungenSum = round2(
          bwtIncludedDisplayUI.reduce(
            (acc, row) => acc + (Number(row.lineTotal) || 0),
            0,
          ),
        );

        // Extra Arbeitszeit from Arbeitszeit page (computed in computeServiceCosts)
        const extraAufgabe = Number(services?.extraAufgabeAmount || 0);

        // For BWT: base BWT-Leistungen + Extra Arbeitszeit
        const bwtServicesTotal = round2(bwtLeistungenSum + extraAufgabe);

        services.sum = bwtServicesTotal;
      }

      // --- add the selected Duschwanne (from smart search) as a material line ---
      // --- add selected Badewanne + (optional) Wannenaufsatz as material lines ---
try {
  const dw = payload?.duschwanne || {};
  const bathtubPid = dw.chosenBathtubProductId;
  // Backwards compatible: accept either new or old field names
  const screenPid =
    dw.wannenaufsatzProductId ||
    dw.chosenScreenProductId ||
    payload?.chosenScreenProductId ||
    null;

  // Both articles are picked straight out of the vigor catalog, which is also
  // where their price lives — so quote the live net price. A vigor outage must
  // not drop the line: it falls back to the snapshot the configurator saved with
  // the selection, then to the internal Products price.
  let live = new Map();
  try {
    const zubIds = Array.isArray(dw.wanneZubehoer) ? dw.wanneZubehoer.map((z: any) => z?.articleNumber) : [];
    live = await getLiveVigourNetPrices([bathtubPid, screenPid, ...zubIds].filter(Boolean));
  } catch (e) {
    console.error(
      "[pricing] vigor live price lookup failed for Wanne lines — using snapshot:",
      (e as any)?.message || e,
    );
  }

  // Customer-facing text (Kostentabelle + PDF): the brand-free description saved
  // with the selection (lib/wanneDescribe.js, built by the catalog route). Offers
  // saved before it existed keep the plain generic word. This file also runs in
  // the browser, so it must not import the catalog.
  const wanneDesc = (_pid: any, saved: any, generic: any) => String(saved || "").trim() || generic;

  const addWanneLine = async (pid: any, snapName: any, snapPrice: any, label: any) => {
    if (!pid) return;
    const already = (materials?.lines || []).some(
      (l: any) => l?.productId === pid || l?.id === pid,
    );
    if (already) return;

    const p = await ProductModel.findOne({ productId: pid }).lean();
    const unit = Number(live.get(pid) ?? snapPrice ?? p?.price ?? 0);
    if (!(unit > 0)) return;

    const line = {
      productId: pid,
      name: snapName || p?.name || pid,
      qty: 1,
      unitPrice: unit,
      lineTotal: round2(unit),
      label: `- 1 Stk ${label}`,
      category: "Badewanne", // own group in the Kosten tab and the Angebot PDF
    };
    materials.lines.push(line);
    materials.sum = round2((materials.sum || 0) + line.lineTotal);
  };

  await addWanneLine(
    bathtubPid,
    dw.chosenBathtubName,
    dw.chosenBathtubPrice,
    wanneDesc(bathtubPid, dw.chosenBathtubDesc, "Badewanne"),
  );
  await addWanneLine(
    screenPid,
    dw.chosenScreenName,
    dw.chosenScreenPrice,
    wanneDesc(screenPid, dw.chosenScreenDesc, "Wannenaufsatz"),
  );
  // Required accessories saved with the tub (e.g. IRISNS for an Iris niche):
  // live vigor price, falling back to the price saved with the selection.
  if (bathtubPid && Array.isArray(dw.wanneZubehoer)) {
    for (const z of dw.wanneZubehoer) {
      if (!z?.articleNumber) continue;
      await addWanneLine(z.articleNumber, z.name, z.netPrice, wanneDesc(z.articleNumber, z.desc, z.articleNumber));
    }
  }
} catch (e) {
  console.warn("[pricing] addBathtubLines failed:", (e as any)?.message || e);
}
      let selectedTray = null;

      try {
        const pid = payload?.duschwanne?.chosenTrayProductId;
        const sizeLabel = (payload?.duschwanne?.traySize || "").trim();

        if (pid) {
          const already = (materials?.lines || []).some(
            (l: any) => l?.productId === pid || l?.id === pid,
          );

          if (!already) {
            const p = await ProductModel.findOne({ productId: pid }).lean();
            if (p) {
              let unit = Number(p.price || 0);

              // Badolux trays are shown at a configurable discount off the list
              // price (default 20 %). DB price is left untouched; the discounted
              // unit flows into unitPrice/lineTotal/selectedTray below, so both
              // the Kosten tab and the PDF reflect it.
              const isBadolux =
                String(p.source || "").toLowerCase() === "badolux" ||
                /^DW/i.test(String(p.productId || ""));
              if (isBadolux) {
                const badoluxDiscount = cfg.get("BU_BADOLUX_DISCOUNT", 0.25);
                unit = round2(unit * (1 - badoluxDiscount));
              }

              const qty = 1; // ← add this
              const isSlateTray = String(p.productId || "").startsWith("SLA");
              // dynamic color (backward compatible)
              const trayColorRaw = String(payload?.duschwanne?.trayColor || "").trim();
              const trayColor = trayColorRaw || "Weiss";
              const colorName = trayColor === "Weiss" ? "Weiß" : trayColor;
              const colorSuffix = isSlateTray ? ` — Farbe: ${colorName}` : "";

              // Slate colours are separate vigor articles: base id + suffix
              // (Weiß = base id). Quote that article at its live vigor price;
              // vigor down / article missing → base article at the DB price.
              let articleId = p.productId;
              let name = p.name || "";
              if (isSlateTray) {
                const sfx = (SLATE_COLOR_SUFFIX as any)[trayColor] ?? "";
                let live = new Map();
                try {
                  live = await getLiveVigourNetPrices([p.productId + sfx]);
                } catch (e) {
                  console.error("[pricing] vigor live price lookup failed for Slate tray:", (e as any)?.message || e);
                }
                if (live.has(p.productId + sfx)) {
                  articleId = p.productId + sfx;
                  unit = live.get(articleId);
                  name = name.replace(/\bwei(ss|ß)\b/i, colorName);
                }
              }

              const line = {
                productId: articleId,
                name,
                qty,
                unitPrice: unit,
                lineTotal: round2(unit * qty),
                label: sizeLabel
                ? `- ${qty} Stk Duschwanne ${sizeLabel}${colorSuffix}`
                : `- ${qty} Stk Duschwanne${colorSuffix}`,
                category: "Duschwanne",
              };
              materials.lines.push(line);
              materials.sum = round2((materials.sum || 0) + line.lineTotal);

              selectedTray = {
                productId: p.productId,
                name,
                sizeLabel,
                unitPrice: unit,
              };
            }
          }
        }
      } catch (e) {
        console.warn("[pricing] addSelectedTrayLine failed:", (e as any)?.message || e);
      }

      // Hand-set price changes (payload.offerOverrides.priceAdjustments, net €):
      // "services" moves position 001 (Auszuführende Arbeiten), "material" position 002.
      // Applied before the totals, so MwSt, Gesamt, Selbstkostenanteil and the
      // Bitrix amount all follow.
      const adj = sumPriceAdjustments(payload);
      // … plus prices set for single positions on the Kosten page (lineEdits).
      const lineAdj = lineEditDeltas(payload, materials?.lines, services?.lines);
      const adjServices = round2(adj.services + lineAdj.services);
      const adjMaterial = round2(adj.material + lineAdj.material);
      if (adjServices) {
        services = { ...services, sum: round2(Number(services?.sum || 0) + adjServices) };
      }

      // ----- UI/DOCX display adjustments for Haltegriff-Bonus (presentation only) -----
      // ---- HALTEGRIFF + DISPLAY PREP ----
      const grabCounts = materials?.grabCounts || { cl30: 0, total: 0 };
      const bonusHG = !!payload?.rabatt?.bonusGrab;

      // Split materials into non-optional (for UI) and all (for DOCX)
      const allMatLines = Array.isArray(materials?.lines)
        ? materials.lines.map((x: any) => ({ ...x }))
        : [];
      const isOptionalSource = (src: any) =>
      src === "optional" || src === "optional_reha";

      const optLines = allMatLines.filter((l: any) => isOptionalSource(l.source));
      const nonOptLines = allMatLines.filter((l: any) => !isOptionalSource(l.source));


      // Sums
      const optSum = optLines.reduce(
        (a: any, x: any) => a + (Number(x.lineTotal) || 0),
        0,
      );
      const nonOptSum = (materials?.sum || 0) - optSum;

      // --- UI MATERIALS: show ONLY non-optional under “Material für Badumbau”
      const uiMaterials = nonOptLines.map((x: any) => ({ ...x }));
      // --- UI OPTIONALS: show ONLY optional under “Additional gewählte Produkte”
      const uiOptionals = optLines.map((x: any) => ({ ...x }));

      // --- DOCX MATERIALS: include everything (business rule)
    
     const docxMaterials = allMatLines
  .filter((l: any) => !l.docxHide)
  .map((x: any) => ({ ...x }));
      // Leftover-only floor: the plate the customer sees, without a price (ADR 031) — document copy only.
      withFloorLeftoverLine(docxMaterials, payload?.duschwanne || {});


      // --- SERVICES display copies
      const uiServices = (services?.lines || []).map((x: any) => ({ ...x }));
      const docxServices = (services?.lines || []).map((x: any) => ({ ...x }));

      // ===== Apply bonus presentation rules =====
      const freeId = grabCounts?.freeId || null;

      // UI rules (presentation only)
      if (bonusHG && grabCounts.total > 0) {
        // The Kosten tab is the internal
        // ordering view, and the free grab bar still has to be BOUGHT. Keep the
        // real qty/price and just flag which one is free — the money side is
        // already covered by the "Bonus / Gratis" row in the Summen.
        markGrabFreeInUI(
          uiOptionals,
          freeId,
          grabCounts.refUnit != null && freeId !== payload?.pricingRules?.grabBonusRefId,
        );
      }

      // DOCX: the free grab bar always stays listed in Material with its real
      // qty — the Angebot prices it at GRAB_BONUS_MATERIAL_NET and takes it
      // back off in the "Aktion: Haltegriff" row.

      // Pack adjusted displays (presentation only; totals remain from server truth)
      const materialsDisplayUI = {
        title: materials.title,
        sum: nonOptSum,
        lines: uiMaterials,
      };
      const optionalDisplayUI = { sum: optSum, lines: uiOptionals };
      const materialsDisplayDocx = {
        title: materials.title,
        lines: docxMaterials,
      };
      const servicesDisplayUI = { ...services, lines: uiServices };
      const servicesDisplayDocx = { ...services, lines: docxServices };

      //const productsSubtotal = round2((items || []).reduce((sum, i) => sum + (i?.lineTotal || 0), 0) +(materials?.sum ?? 0));
      const productsSubtotal = round2(Number(materials?.sum || 0));

      // Extract and enforce markup rules
      let markupPct = extractMarkupPct(payload);
      const payer = payload?.Kundendaten?.payer || "";
      // Bonus checkboxes in Rabatt Menu --
      const flags = {
        bonus_neu: !!payload?.rabatt?.bonus300,
        bonus_Haltegriff: !!payload?.rabatt?.bonusGrab,
      };

      // Markup base = material sum. Kleinmaterial (KM02 / AC004) counts toward
      // the Aufschlag only for offers created under the new pricing rules;
      // legacy drafts/offers (flag absent) keep it excluded so their totals
      // don't drift when reopened.
      const includeKleinInMarkup =
        payload?.pricingRules?.kleinInAufschlag === true;
      const lines = Array.isArray(materials?.lines) ? materials.lines : [];
      let markupBase = 0;
      // Ids that carry a price but no Aufschlag — the Kosten tab shows them.
      const markupExemptIds = [];

      for (const row of lines) {
        const id = String(row?.productId || row?.id || "").trim();
        const qty = Number(row?.qty ?? row?.quantity ?? 0) || 0;
        const unitPrice = Number(row?.unitPrice ?? 0) || 0;
        if (!qty || !unitPrice) continue;
        if (!includeKleinInMarkup && (id === "KM02" || id === "AC004")) {
          markupExemptIds.push(id);
          continue;
        }
        if (NO_MARKUP_IDS.has(id)) {
          markupExemptIds.push(id);
          continue;
        }
        // BWT Einstiegshilfen already carry the Aufschlag in their lineTotal
        // (from when BWT had no global Aufschlag). Offers with
        // pricingRules.bwtGrabSingleAufschlag don't add it a second time;
        // older ones keep their double-counted price.
        if (
          payload?.pricingRules?.bwtGrabSingleAufschlag === true &&
          offer === "bwt" &&
          /^CLPESG(30|40|60|80)$/.test(id) &&
          row?.source !== "optional"
        ) {
          continue;
        }
        // The free Aktion-Haltegriff carries no Aufschlag on its free part
        // (the whole unit, or only the 30 cm value under grabBonusRefId).
        const isFree =
          flags.bonus_Haltegriff && id === materials?.grabCounts?.freeId;
        const refUnit = materials?.grabCounts?.refUnit;
        const freeValue = !isFree ? 0 : refUnit != null ? Math.min(refUnit, unitPrice) : unitPrice;
        markupBase += qty * unitPrice - freeValue;
      }

      // Final markup using the existing percentage
      const markup = round2(markupBase * (markupPct || 0));

      // Nettobetrag
      const baseSubtotal = round2(
        productsSubtotal + (services?.sum ?? 0) + markup + adjMaterial,
      );
      const TAX_RATE = cfg.get('TAX_RATE', 0.19);
      const baseVat = round2(baseSubtotal * TAX_RATE);
      const base_total = round2(baseSubtotal + baseVat);
      // --- Rabatt on MATERIAL only (percent from payload.rabatt.materialDiscountPct) ---
      const materialPct = Number(payload?.rabatt?.materialDiscountPct || 0); // 0..0.09
      // BWT: Lieferkosten + Kleinmaterial live in materials.lines (for PDF/UI
      // display), but they're a delivery fee/consumable, not discountable
      // material — same price behavior as before they were reclassified.
      const rabattBase =
        offer === "bwt"
          ? Math.max(0, (productsSubtotal || 0) - bwtMaterialExtrasTotal)
          : productsSubtotal || 0;
      const rabattAmount = round2(rabattBase * materialPct);

      // VAT is applied AFTER discount on net amount:
      const netAfterRabatt = round2((baseSubtotal || 0) - rabattAmount);

      //  show material + aufschlag in angebote file

      //const Vat_on_net_AfterDiscount = round2(netAfterDiscount * TAX_RATE);
      const totalAfterRabatt = round2(netAfterRabatt * (1 + TAX_RATE));

      // Neukundenbonus: amount + threshold come from the offer's own snapshot
      // (pricingRules, written by buildPayload from the admin config at save
      // time). No snapshot → offer predates the rule change and keeps the old
      // 252,10 € netto (300 € brutto) / 3.000 € rule, threshold unenforced
      // here exactly as before.
      const bonusRules = payload?.pricingRules || {};
      const bonusNeuLegacy = bonusRules.bonusNeuGross == null;
      const bonusNeuThreshold = bonusNeuLegacy ? 3000 : Number(bonusRules.bonusNeuThreshold) || 0;
      const bonusNeuGrossDisplay = bonusNeuLegacy ? 300 : Number(bonusRules.bonusNeuGross) || 0;
      const bonusNeuValue = bonusNeuLegacy
        ? 252.1
        : round2(bonusNeuGrossDisplay / (1 + TAX_RATE));
      if (!bonusNeuLegacy && !(totalAfterRabatt > bonusNeuThreshold)) flags.bonus_neu = false;
      let bonusGross = 0;
      let bonus_neu = 0;
      if (flags.bonus_neu) {
        bonusGross += bonusNeuValue;
        bonus_neu += bonusNeuValue;
      }
      // Angebot display of the free grab bar: fixed Material + Arbeit values
      // (= 175 € brutto) added to Pos. 001/002 and taken back off in its own
      // bonus row. Net effect 0; only set while the bonus actually applies.
      let grabBonusMaterial = 0;
      let grabBonusArbeit = 0;
      let grabBonusReal = 0; // what the free unit really costs (part of bonusGross)
      if (flags.bonus_Haltegriff) {
        const freeId = materials?.grabCounts?.freeId;
        if (freeId) {
          const freeLine = (materials?.lines || []).find(
            (l: any) => (l.productId || l.id) === freeId,
          );
          const qty = Number(freeLine?.qty) || 0;
          // per-unit price as billed (BWT grabs carry their Aufschlag in lineTotal)
          const unit = qty ? (Number(freeLine?.lineTotal) || 0) / qty : 0;
          // grabBonusRefId: only the 30 cm share of it (incl. its BWT Aufschlag)
          const refUnit = materials?.grabCounts?.refUnit;
          const listUnit = Number(freeLine?.unitPrice) || 0;
          const share = refUnit != null && listUnit > 0 ? Math.min(1, refUnit / listUnit) : 1;
          grabBonusReal = round2(unit * share);
          bonusGross += grabBonusReal;
          grabBonusMaterial = cfg.get('GRAB_BONUS_MATERIAL_NET', 100);
          grabBonusArbeit = cfg.get('GRAB_BONUS_LABOR_NET', 47.06);
        }
      }

      const netAfterRabatt_and_Bonus = round2(
        Math.max(0, netAfterRabatt - bonusGross),
      );
      // material and aufschlag but without neu bonus if exist
      const material_plus_aufschlag =
        netAfterRabatt_and_Bonus - (services?.sum ?? 0) + bonus_neu;
      const material_afterRabatt_and_aufschlag =
        netAfterRabatt_and_Bonus - (services?.sum ?? 0) - markup;

      const vatOnNet = round2((netAfterRabatt_and_Bonus || 0) * TAX_RATE);
      const total = round2((netAfterRabatt_and_Bonus || 0) + vatOnNet);

      // -------- NEW: Zuschuss/Selbstkostenanteil --------
      const b = payload?.Kundendaten || {};

      // Accept string or array; pick the first non-empty if it's an array
      const rawOptionSrc =
        b?.budgetOption ?? b?.budgetOptionsPanel ?? b?.budgetOptions ?? "";
      const rawOption = Array.isArray(rawOptionSrc)
        ? rawOptionSrc.find((v) => v != null && String(v).trim() !== "") || ""
        : rawOptionSrc;

      // Canonicalize: underscores->spaces, collapse whitespace, uppercase
      const option = String(rawOption)
        .toUpperCase()
        .replace(/_/g, " ")
        .replace(/\s+/g, " ")
        .trim();

      // Copay from any field you might use
      const zuzahlungRaw =
        Number(b?.zuzahlung ?? b?.copay ?? b?.copayAmount ?? 0) || 0;
      const prior = Number(b?.wohnumfeld?.amount) || 0;
      let subsidyAmount = 0;
      let subsidyAmount_max = 0; // changed if prior different from 0
      switch (option) {
        case "4180 MAXIMAL":
        case "MAX_4180":
        case "4180_MAXIMAL":
        case "MAXIMAL_4180":
          subsidyAmount = cfg.get('SUBSIDY_AMOUNT_4180', 4180);
          break;

        case "4180 MIT ZUZAHLUNG":
        case "KUNDE_MIT_ZUZAHLUNG":
        case "4180_KUNDE_MIT_ZUZAHLUNG":
        case "ZUSZAHLUNG_CA":
          subsidyAmount = cfg.get('SUBSIDY_AMOUNT_4180', 4180);
          break;

        case "ZWEI PERSONEN MIT PFLEGEGRAD":
        case "ZWEI_PERSONEN_8360":
        case "2_PERSONEN_MIT_PFLEGEGRAD":
        case "8360_ZWEI_PERSONEN":
          subsidyAmount = cfg.get('SUBSIDY_AMOUNT_8360', 8360);
          break;

        default:
          subsidyAmount = 0;
      }
      subsidyAmount_max = subsidyAmount;
      // subtract prior Wohnumfeld amount (KK only)

      if (payer === "Kassenkunde" && b?.wohnumfeld?.done) {
        // prevent negative subsidy

        subsidyAmount_max = Math.max(0, subsidyAmount - Math.max(0, prior)); //   // we substract prior (wohnumfeldAmount ) if exist from money help pfelegebudget
      }

      const selfPayAmount = round2(
        Math.max(0, Number(total) - Number(subsidyAmount_max)),
      );

      return {
        // before discount:
        items,
        materials,
        productsSubtotal,
        services,
        Nettobetrag: baseSubtotal,
        markupPct,
        markup,
        markupBase: round2(markupBase),
        markupExemptIds: [...new Set(markupExemptIds)],
        vatOnNet,
        taxRate: TAX_RATE, // so the UI can label the MwSt. row with the real rate
        total,
        netAfterRabatt_and_Bonus,

        // values after discount
        netAfterRabatt,
        materialDiscountPct: materialPct, // for the slider label in UI
        rabattAmount,
        totalAfterRabatt,
        baseVat,
        base_total,

        // rabatt + bonus:
        bonusGross,
        bonusNeuNet: bonus_neu,
        bonusNeuGross: bonusNeuGrossDisplay,
        bonusNeuThreshold,
        bonusNeuLegacy,
        grabBonusMaterial,
        grabBonusArbeit,
        grabBonusReal,
        bonusFlags: flags,
        flags: flags,

        // NEW: Zuschuss/Selbstkostenanteil for UI + DOCX
        subsidyKind: option,
        subsidyInput: Math.max(0, zuzahlungRaw),
        subsidyAmount, // money help pfelegebudget
        prior, //  wohnumfeldAmount
        subsidyAmount_max,
        selfPayAmount,
        selectedTray,
        // Kürzel per supplier (Angebot, Deal, Bestellliste) — see supplierCodes().
        supplierCodes: supplierCodes(payload, materials?.lines || []),

        // NEW display-only blocks
        grabCounts,

        // presentation-only copies
        materialsDisplayUI,
        optionalDisplayUI,
        servicesDisplayUI,

        materialsDisplayDocx,
        servicesDisplayDocx,

        // hand-set price changes that went into the totals (net €), for display/audit
        priceAdjustments: adj,
        // prices set for single positions (only present when one applied)
        ...(lineAdj.applied.length ? { lineEdits: lineAdj } : {}),

        // Produkte + Material in kosten-details
        material_afterRabatt_and_aufschlag,
        // BWT-only helper for "Enthält je Einheit"
        bwtIncludedDisplayUI,

        // BU we show in the angebote this amount instead of pure material
        material_plus_aufschlag,
      };
    },
    // Pure on the payload (no DB) — lets the Kalkulation backfill time
    // reporting for locked offers whose snapshot predates timeBreakdown.
    computeServiceCosts,
  };
};
