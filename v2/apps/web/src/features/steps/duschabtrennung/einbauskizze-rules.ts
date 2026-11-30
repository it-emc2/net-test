// Einbauskizze (owner 2026-11-30): how the shower is built in — a top view and ONE sentence, made
// by the app from the Duschwanne size and the VIGOUR configuration, confirmed by the rep with one tap.
// Why: a 100 × 90 tray was laid turned by 90° and the ordered corner-entry door no longer fitted; the
// offer never said which wall the long side goes on, and "links/rechts" had no viewpoint.
//  - viewpoint, always: you stand in the bathroom in front of the shower, the back wall is on top
//  - VIGOUR only; `4_AufbauDuschabtrennung` decides the drawing (AUFBAU). Badewanne, Viertelkreis and
//    values not listed get none
//  - left/right comes from the configuration (`C-35238` „Linke/Rechte Ausführung“, else the door
//    article's „links“/„rechts“): one tile, preselected. Eckeinstieg has no side: the rep picks the wall
//  - the tray's lie follows from the Einbaumaß ranges of the chosen articles (not the nominal sizes);
//    where more than one lie fits (Walk-In, wide Sondermaß ranges) the rep picks it
//  - nothing fits in any lie → a message (Sie-form); it never blocks the step or the offer
//  - stored as `duschabtrennung.einbauskizze`; a change of tray or configuration (`fp`) drops the
//    rep's picks and the confirmation. Pure functions.
import type { Article, Model, State } from "./engine.js";
import { resolved } from "./wizard.js";
import { parseDim, trayFootprint } from "../duschwanne/rules.js";

/** ASSUMPTION, NOT confirmed by the owner (2026-11-30): VIGOUR's „links“/„rechts“ (C-35238, article
 *  names such as „Gleittür Eckhälfte V2 links“) is meant as seen from OUTSIDE, standing in the bathroom in
 *  front of the entry — the drawing's own viewpoint. If VIGOUR means it from inside the shower, set this
 *  to false: every side taken from the configuration and the two Eckeinstieg halves flip, nothing else. */
export const SUPPLIER_SIDE_SEEN_FROM_OUTSIDE = true;

export type Kind = "nische" | "eck" | "eck-kurz" | "eckeinstieg" | "u" | "walkin";
export type Door = "pendel" | "gleit" | "falt" | "fest";
export type Side = "links" | "rechts";
/** where the tray's long side lies: on the back wall, or across (on the side) */
export type LongOn = "rueckwand" | "seite";
export interface Type { kind: Kind; door: Door; /** U-Kabine with corner entry (two halves + one side wall) */ corner?: boolean; /** Walk-In with a glass side wall */ sideWall?: boolean }

/** 4_AufbauDuschabtrennung → drawing. Multi-part doors share their family's symbol. */
export const AUFBAU: Readonly<Record<string, Type>> = {
  // Nische: door on the front, walls left, back and right
  "053_Pendeltuere_1tlg._Nische": { kind: "nische", door: "pendel" },
  "055_Pendeltuere_1tlg._mit_Festfeld_Nische": { kind: "nische", door: "pendel" },
  "085_Pendeltuere_1tlg._mit_Nebenteil_Nische": { kind: "nische", door: "pendel" },
  "140_Pendeltuere_2tlg._Nische": { kind: "nische", door: "pendel" },
  "320_Gleittuere_2tlg._Nische": { kind: "nische", door: "gleit" },
  "340_Gleittuere_3tlg._Nische": { kind: "nische", door: "gleit" },
  "435_Falt-Pendeltuere_Nische": { kind: "nische", door: "falt" },
  // Ecke mit Seitenwand: door on the front, a glass side wall, walls back + one side
  "015_Pendeltuere_1tlg._Eck_SW": { kind: "eck", door: "pendel" },
  "040_Pendeltuere_1tlg._mit_Festfeld_Eck_SW": { kind: "eck", door: "pendel" },
  "100_Pendeltuere_2tlg._Eck_SW": { kind: "eck", door: "pendel" },
  "305_Gleittuere_2tlg._Eck_SW": { kind: "eck", door: "gleit" },
  "325_Gleittuere_3tlg._Eck_SW": { kind: "eck", door: "gleit" },
  "415_Falt-Pendeltuere_Eck_SW": { kind: "eck", door: "falt" },
  // Ecke mit verkürzter Seitenwand
  "025_Pendeltuere_1tlg._Eck_SWk": { kind: "eck-kurz", door: "pendel" },
  "050_Pendeltuere_1tlg._mit_Festfeld_Eck_SWk": { kind: "eck-kurz", door: "pendel" },
  "105_Pendeltuere_2tlg._Eck_SWk": { kind: "eck-kurz", door: "pendel" },
  "310_Gleittuere_2tlg._Eck_SWk": { kind: "eck-kurz", door: "gleit" },
  "330_Gleittuere_3tlg._Eck_SWk": { kind: "eck-kurz", door: "gleit" },
  "420_Falt-Pendeltuere_Eck_SWk": { kind: "eck-kurz", door: "falt" },
  // Eckeinstieg: two halves meeting at the free corner, each fixed at its wall
  "035_Pendeltuere_1tlg._mit_2_Festfeldern_Eckeinstieg": { kind: "eckeinstieg", door: "pendel" }, // two halves „Pendeltür mit Festfeld Eckhälfte links / rechts“
  "315_Gleittuere_2tlg._Eckeinstieg": { kind: "eckeinstieg", door: "gleit" },
  "335_Gleittuere_3tlg._Eckeinstieg": { kind: "eckeinstieg", door: "gleit" },
  "425_Falt-Pendeltuere_Eckeinstieg": { kind: "eckeinstieg", door: "falt" },
  // U-Kabine: the back wall only
  "120_Pendeltuere_2tlg._mit_2Seitenwaenden_U": { kind: "u", door: "pendel" },
  "350_Gleittueren_2tlg._mit_Seitenwand_U": { kind: "u", door: "gleit", corner: true },
  "355_Gleittueren_3tlg._mit_Seitenwand_U": { kind: "u", door: "gleit", corner: true },
  // Walk-In / freistehend: one side stays open
  "145_Pendeltuere_mit_Festfeld_freistehend": { kind: "walkin", door: "pendel" },
  "430_Falt-Pendeltuere_freistehend": { kind: "walkin", door: "falt" },
  "605_Walk-In_Gleittuere_freistehend": { kind: "walkin", door: "gleit" },
  "607_Walk-In_Gleittuere_freistehend_Seitenwand": { kind: "walkin", door: "gleit", sideWall: true },
  "610_feststehende_Seitenwand": { kind: "walkin", door: "fest" },
  "615_feststehende_Seitenwand 8mm": { kind: "walkin", door: "fest" },
};

export const DOOR1 = "Auswahl_Tuer1", DOOR2 = "Auswahl_Tuer2", WALL1 = "CB-35261", WALL2 = "auswahlSeitenwand2";
/** the key of the LEFT half (as seen from the bathroom) of a two-half door: VIGOUR's „links“ half is Tür 1 */
export const LEFT_HALF = SUPPLIER_SIDE_SEEN_FROM_OUTSIDE ? DOOR1 : DOOR2;
export const other = (s: Side): Side => (s === "links" ? "rechts" : "links");
/** the half on the front: it reaches from the far wall to the entry corner — the left half when the entry is on the right */
export const frontHalf = (entry: Side | null): string => (entry === "rechts" ? LEFT_HALF : LEFT_HALF === DOOR1 ? DOOR2 : DOOR1);

export interface Range { min: number; max: number; type: string }
export interface PartInfo { key: string; name: string; size: string; mm: number | null; range: Range | null }
export interface Tray { a: number; b: number } // cm, a ≥ b
export interface Input { aufbau: string; label: string; type: Type; side: Side | null; parts: PartInfo[]; tray: Tray; fp: string }

// ---- reading the offer and the configuration ----
/** the tray in the bathroom (cm, long side first): the picked tray's size, else the typed one */
export function trayOf(dw: Record<string, unknown> | undefined): Tray | null {
  const f = trayFootprint(undefined, dw?.traySize) ?? (() => { const w = parseDim(dw?.tray_w_cm), l = parseDim(dw?.tray_l_cm); return w && l ? { w, l } : null; })();
  return f ? { a: Math.max(f.w, f.l), b: Math.min(f.w, f.l) } : null;
}
export const trayKey = (t: Tray | null): string => (t ? `${t.a}x${t.b}` : "");
const sideIn = (s: string): Side | null => (/(^|[^a-z])(links|li\.)/i.test(s) ? "links" : /(^|[^a-z])(rechts|re\.)/i.test(s) ? "rechts" : null);
const seen = (s: Side | null): Side | null => (s && !SUPPLIER_SIDE_SEEN_FROM_OUTSIDE ? other(s) : s);
/** the Einbaumaß of an article: the span of its ranges (mm); the label's numbers when min/max are missing */
export function rangeOf(a: Article | undefined): Range | null {
  let r: Range | null = null;
  for (const e of Array.isArray(a?.einbaumass) ? a!.einbaumass : []) {
    const m = /(\d+)\s*-\s*(\d+)\)?\s*[^\d]*$/.exec(String(e?.label ?? ""));
    const min = Number(e?.min ?? m?.[1]), max = Number(e?.max ?? m?.[2]);
    if (!(min > 0 && max >= min)) continue;
    r = r ? { min: Math.min(r.min, min), max: Math.max(r.max, max), type: r.type } : { min, max, type: String(e?.type ?? "Einbaumaß") };
  }
  return r;
}
const cm = (mm: number) => String(mm / 10).replace(".", ",");
const rangeText = (r: Range) => `${r.type === "Duschwanne" ? "Einbaumaß Duschwanne" : r.type === "Glasmitte" ? "Einbaumaß Glasmitte" : r.type} ${r.min}–${r.max} mm`;

/** What the drawing needs from one VIGOUR card and the Duschwanne; null: no Einbauskizze (incomplete,
 *  no tray size, a construction not drawn). */
export function inputOf(model: Model, state: State, dw: Record<string, unknown> | undefined): Input | null {
  const tray = trayOf(dw), r = tray ? resolved(model, state) : null;
  const aufbau = state.selections["4_AufbauDuschabtrennung"] ?? "", type = AUFBAU[aufbau];
  if (!tray || !r || !type) return null;
  const keys = new Set(r.leaf.components.map((c) => c.key)), lines = r.lines.filter((l) => keys.has(l.key));
  const halves = keys.has(DOOR1) && keys.has(DOOR2);
  const nameOf = (key: string): string => {
    if (halves && (key === DOOR1 || key === DOOR2)) return key === LEFT_HALF ? "linke Türhälfte" : "rechte Türhälfte";
    if (key.startsWith("Auswahl_Tuer")) return "Tür";
    if (type.door === "fest") return "Glas";
    return key === WALL2 ? "zweite Seitenwand" : "Seitenwand";
  };
  const parts = lines.map((l): PartInfo => {
    const a = l.article, w = typeof a.width === "number" ? a.width : Number(a.width) || null;
    return { key: l.key, name: nameOf(l.key), size: w ? `${cm(w)} cm` : String(a.sizeLabel ?? ""), mm: w, range: rangeOf(a) };
  });
  const door = lines.find((l) => l.key === DOOR1) ?? lines[0];
  const side = seen(sideIn(String(state.selections["C-35238"] ?? "").replace(/_/g, " ")) ?? (halves ? null : sideIn(String(door?.article.displayName ?? ""))));
  const label = String(model.params.find((p) => p.id === "4_AufbauDuschabtrennung")?.values.find((v) => v.value === aufbau)?.label ?? aufbau).trim();
  return { aufbau, label, type, side, parts, tray, fp: `${lines.map((l) => l.article.articleNumber).join("+")}|${trayKey(tray)}` };
}

// ---- the lie of the tray ----
export interface Choice { side: Side | null; longOn: LongOn | null }
/** the tray's sides for a lie: W along the back wall (and the front), D the depth */
export const dims = (t: Tray, longOn: LongOn | null) => (longOn === "seite" ? { W: t.b, D: t.a } : { W: t.a, D: t.b });
/** which part sits along W (front) and which along D (side) — for Eckeinstieg / U with corner entry it follows the side */
export function needs(type: Type, side: Side | null): { key: string; along: "W" | "D" }[] {
  const halves = (entry: Side | null) => { const f = frontHalf(entry); return [{ key: f, along: "W" as const }, { key: f === DOOR1 ? DOOR2 : DOOR1, along: "D" as const }]; };
  switch (type.kind) {
    case "eckeinstieg": return halves(side ? other(side) : null); // side = the wall; the entry is at the other front corner
    case "u": return type.corner ? [...halves(side), { key: WALL1, along: "D" }] : [{ key: DOOR1, along: "W" }, { key: WALL1, along: "D" }, { key: WALL2, along: "D" }];
    case "walkin": return [{ key: DOOR1, along: "W" }, { key: WALL1, along: type.sideWall ? "D" : "W" }];
    default: return [{ key: DOOR1, along: "W" }, { key: WALL1, along: "D" }];
  }
}
/** Walk-In glass stands on the tray and may be shorter: it must not be longer than the tray's side */
const fitsSide = (p: PartInfo, sideCm: number, walkIn: boolean): boolean => {
  const mm = sideCm * 10;
  if (!p.range) return true; // nothing known (Sondermaß without range) — nothing to check
  return walkIn ? p.range.min <= mm : p.range.min <= mm && mm <= p.range.max;
};
export function fits(input: Input, c: Choice): boolean {
  const d = dims(input.tray, c.longOn), walkIn = input.type.kind === "walkin";
  return needs(input.type, c.side).every((n) => { const p = input.parts.find((x) => x.key === n.key); return !p || fitsSide(p, d[n.along], walkIn); });
}
/** every lie the configuration allows, and the ones that fit */
export function choicesOf(input: Input): Choice[] {
  const sides: (Side | null)[] = input.side ? [input.side] : input.type.kind === "eckeinstieg" ? ["links", "rechts"] : [null];
  const longs: (LongOn | null)[] = input.tray.a === input.tray.b ? [null] : ["rueckwand", "seite"];
  return sides.flatMap((side) => longs.map((longOn) => ({ side, longOn }))).filter((c) => fits(input, c));
}
/** nothing fits: what does not, in words */
export function problemOf(input: Input): string | null {
  if (choicesOf(input).length) return null;
  const { a, b } = input.tray, walkIn = input.type.kind === "walkin", tray = `${cm(a * 10)} × ${cm(b * 10)} cm`;
  const alone = input.parts.filter((p) => p.range && !fitsSide(p, a, walkIn) && !fitsSide(p, b, walkIn));
  const what = alone.length
    ? alone.map((p) => `${p.name} ${p.size} (${rangeText(p.range!)}) ${walkIn ? "ist länger als jede Seite" : "passt zu keiner Seite"} der Duschwanne ${tray}.`).join(" ")
    : `${input.parts.filter((p) => p.range).map((p) => `${p.name} ${p.size}`).join(" und ")} passen in keiner Lage gemeinsam zur Duschwanne ${tray}.`;
  return `${what[0]!.toUpperCase()}${what.slice(1)} Bitte prüfen Sie die Maße der Duschwanne und der Duschabtrennung.`;
}

// ---- the sentence ----
const up = (s: Side) => s.toUpperCase();
export function trayText(t: Tray, longOn: LongOn | null): string {
  if (!longOn || t.a === t.b) return "";
  return longOn === "rueckwand" ? `Lange Seite (${cm(t.a * 10)} cm) an der Rückwand` : `Kurze Seite (${cm(t.b * 10)} cm) an der Rückwand`;
}
function doorText(door: Door, s: Side | null): string {
  if (door === "gleit" && s) return `Einstieg ${up(s)} · Tür schiebt nach ${other(s)} · festes Glas ${other(s)}`;
  const word = door === "falt" ? "Falttür" : "Tür";
  return s ? `Anschlag ${up(s)} · Griff ${other(s)} · ${word} öffnet nach außen` : `Anschlag beidseitig · ${word === "Tür" ? "Türen öffnen" : "Falttüren öffnen"} nach außen`;
}
/** The one sentence above the drawing; null while a pick is missing. */
export function textOf(input: Input, c: Choice): string | null {
  const { type } = input, s = c.side, tray = trayText(input.tray, c.longOn);
  const needSide = type.kind === "eckeinstieg" || (type.kind === "u" && type.corner) || type.kind === "walkin" || (type.door === "gleit" && type.kind !== "u");
  if ((needSide && !s) || (input.tray.a !== input.tray.b && !c.longOn)) return null;
  const join = (...xs: string[]) => xs.filter(Boolean).join(" · ");
  switch (type.kind) {
    case "nische": return join(doorText(type.door, s), tray);
    case "eck": return join(doorText(type.door, s), s ? `Wand ${s} · Seitenwand ${other(s)}` : "", tray);
    case "eck-kurz": return join(doorText(type.door, s), s ? `Wand ${s} · verkürzte Seitenwand ${other(s)}` : "", tray);
    case "eckeinstieg": return join(tray, `Wand ${s} · Einstieg an der Ecke vorn ${other(s!)}`);
    case "u": return type.corner ? join("Nur Rückwand", `Seitenwand ${other(s!)} · Einstieg an der Ecke vorn ${s}`, tray) : join("Nur Rückwand", "Seitenwände links und rechts", doorText(type.door, s), tray);
    case "walkin": {
      const o = other(s!);
      if (type.door === "fest") return join(`Festes Glas an der Wand ${up(s!)}`, `${o} offen (Einstieg)`, tray);
      if (type.door === "gleit") return join(`Einstieg ${up(s!)} offen · Tür schiebt nach ${o}`, type.sideWall ? `Seitenwand ${o} · nur Rückwand` : `Wand ${o}`, tray);
      return join(`Anschlag ${up(s!)} an der Wand · Griff ${o}`, `${o} offen`, tray);
    }
  }
}

// ---- what is stored ----
export interface Stored { v: 1; kind: Kind; aufbau: string; side: Side | null; trayLongOn: LongOn | null; confirmed: boolean; text?: string; fp: string }
export interface View { input: Input; choices: Choice[]; sides: (Side | null)[]; longOns: (LongOn | null)[]; choice: Choice; problem: string | null; text: string | null; confirmed: boolean }
const uniq = <T,>(xs: T[]) => [...new Set(xs)];
/** the page's state: the stored picks while the inputs are the same, else what the configuration forces */
export function viewOf(input: Input, stored?: Partial<Stored> | null): View {
  const choices = choicesOf(input), same = stored?.fp === input.fp;
  const sides = uniq(choices.map((c) => c.side));
  const side = sides.length === 1 ? sides[0]! : same && sides.includes(stored?.side ?? null) ? stored!.side ?? null : null;
  const longOns = uniq(choices.filter((c) => c.side === side).map((c) => c.longOn)); // none while the side is still open
  const longOn = longOns.length === 1 ? longOns[0]! : same && longOns.includes(stored?.trayLongOn ?? null) ? stored!.trayLongOn ?? null : null;
  const choice = { side, longOn };
  const ok = choices.some((c) => c.side === side && c.longOn === longOn);
  const text = ok ? textOf(input, choice) : null;
  return { input, choices, sides, longOns, choice, problem: problemOf(input), text, confirmed: !!(same && stored?.confirmed && text && stored.text === text) };
}
/** the record for the offer; `change`: a tap (a tile, or the confirmation) */
export function recordOf(view: View, change: { side?: Side | null; longOn?: LongOn | null; confirmed?: boolean } = {}): Stored {
  const v = "side" in change || "longOn" in change
    ? viewOf(view.input, { fp: view.input.fp, side: "side" in change ? change.side! : view.choice.side, trayLongOn: "longOn" in change ? change.longOn! : "side" in change ? null : view.choice.longOn })
    : view;
  const confirmed = !!v.text && (change.confirmed ?? (v === view ? view.confirmed : false));
  return { v: 1, kind: v.input.type.kind, aufbau: v.input.aufbau, side: v.choice.side, trayLongOn: v.choice.longOn, confirmed, ...(v.text ? { text: v.text } : {}), fp: v.input.fp };
}
/** the line on the offer document (src/routes/docx-template.js prints exactly this) */
export const documentLine = (text: string): string => `Einbau: ${text} (Blick aus dem Bad auf die Dusche, Rückwand oben)`;
