// Einbauskizze (ADR 037, U-112): the shared drawing and the stored record read back for the
// Handwerker's sheet. The catalogue rules (which construction, side, lie) are tested in the web
// app (apps/web/test/einbauskizze-rules.test.ts).
import { describe, expect, it } from "vitest";
import { einbauDrawing, einbauSheetOf, einbauTrayText, type EinbauSheetData, type SkizzeShape } from "../src/index.js";

const HALVES: EinbauSheetData = {
  type: { kind: "eckeinstieg", door: "pendel" }, label: "Pendeltür 1-teilig mit 2 Festfeldern", tray: { a: 100, b: 90 },
  parts: [{ key: "Auswahl_Tuer1", name: "linke Türhälfte", size: "100 cm", mm: 1000 }, { key: "Auswahl_Tuer2", name: "rechte Türhälfte", size: "90 cm", mm: 900 }],
};
const STORED = {
  v: 1, kind: "eckeinstieg", aufbau: "035_Pendeltuere_1tlg._mit_2_Festfeldern_Eckeinstieg", side: "links", trayLongOn: "rueckwand", confirmed: true,
  text: "Lange Seite (100 cm) an der Rückwand · Wand links · Einstieg an der Ecke vorn rechts", fp: "A+B|100x90", sheet: HALVES,
};
const solid = (shapes: SkizzeShape[]) => shapes.filter((s): s is Extract<SkizzeShape, { t: "line" }> => s.t === "line" && s.role === "glass" && !s.dash && s.width === 5);
const dots = (shapes: SkizzeShape[]) => shapes.filter((s): s is Extract<SkizzeShape, { t: "dot" }> => s.t === "dot").map((s) => s.c.map(r3));
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const pts = (...ps: [number, number][]) => ps.map((p) => p.map(r3));

describe("Einbauskizze drawing — Pendeltür mit 2 Festfeldern, Eckeinstieg (035)", () => {
  // wall left → entry over the right front corner; tray 100 × 90, long side on the back wall
  const d = einbauDrawing(HALVES, { side: "links", longOn: "rueckwand" });
  const rect = d.shapes.find((s) => s.t === "rect") as Extract<SkizzeShape, { t: "rect" }>;
  const ox = rect.x, oy = rect.y, rx = rect.x + rect.w, by = rect.y + rect.h;
  it("each half: fixed glass from the wall end to the middle (schematic half/half)", () => {
    const fixed = solid(d.shapes).filter((l) => (l.a[1] === by && l.b[1] === by) || (l.a[0] === rx && l.b[0] === rx));
    expect(fixed.map((l) => pts(l.a, l.b))).toEqual([pts([ox, by], [ox + rect.w / 2, by]), pts([rx, oy], [rx, oy + rect.h / 2])]);
  });
  it("the swing leaf is hinged where the fixed panel ends — not at the wall, not at the corner", () => {
    expect(dots(d.shapes)).toEqual(pts([ox + rect.w / 2, by], [rx, oy + rect.h / 2]));
    expect(d.shapes.filter((s) => s.t === "arc")).toHaveLength(2);
  });
  it("labels unchanged: both halves, the corner entry", () => {
    const texts = d.shapes.flatMap((s) => (s.t === "text" ? [s.s] : []));
    expect(texts).toEqual(expect.arrayContaining(["linke Türhälfte · 100 cm", "rechte Türhälfte · 90 cm", "EINSTIEG ÜBER ECK", "WAND LINKS · 90 cm"]));
  });
  it("a Gleittür corner entry keeps its two sliding halves (no fixed-panel split)", () => {
    const g = einbauDrawing({ ...HALVES, type: { kind: "eckeinstieg", door: "gleit" } }, { side: "links", longOn: "rueckwand" });
    expect(dots(g.shapes)).toEqual([]);
  });
});

describe("Einbauskizze — the stored record read back (einbauSheetOf)", () => {
  it("a complete record: input, choice, sentence, confirmation", () => {
    expect(einbauSheetOf(STORED)).toEqual({ input: HALVES, choice: { side: "links", longOn: "rueckwand" }, text: STORED.text, confirmed: true });
    expect(einbauSheetOf({ ...STORED, confirmed: false })!.confirmed).toBe(false);
  });
  it("nothing to print: no sentence, no drawing data (older records), unknown version", () => {
    const { text: _t, ...noText } = STORED;
    const { sheet: _s, ...old } = STORED;
    for (const x of [undefined, null, "x", noText, { ...STORED, text: "  " }, old, { ...STORED, v: 2 }]) expect(einbauSheetOf(x)).toBeNull();
  });
  it("data that does not hold together is refused, not drawn", () => {
    const bad = [
      { ...STORED, fp: "A+B|100x92" }, // the fingerprint names another tray
      { ...STORED, side: "oben" }, { ...STORED, trayLongOn: "quer" },
      { ...STORED, sheet: { ...HALVES, type: { kind: "rund", door: "pendel" } } },
      { ...STORED, sheet: { ...HALVES, type: { kind: "eck", door: "<script>" } } },
      { ...STORED, sheet: { ...HALVES, tray: { a: 90, b: 100 } } },
      { ...STORED, sheet: { ...HALVES, tray: { a: "100", b: 90 } } },
      { ...STORED, sheet: { ...HALVES, parts: [{ key: "k", name: 5, size: "1", mm: null }] } },
      { ...STORED, sheet: { ...HALVES, parts: Array.from({ length: 9 }, () => HALVES.parts[0]) } },
    ];
    for (const x of bad) expect(einbauSheetOf(x), JSON.stringify(x).slice(0, 120)).toBeNull();
  });
  it("a square tray: no lie in words", () => {
    expect(einbauTrayText({ a: 90, b: 90 }, null)).toBe("");
    expect(einbauTrayText({ a: 100, b: 90 }, "seite")).toBe("Kurze Seite (90 cm) an der Rückwand");
  });
});
