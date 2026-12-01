// Einbauskizze (owner 2026-11-30) — the rules: which construction is drawn, where left/right comes
// from, the tray's lie by the Einbaumaß ranges, the fit message, the one sentence and what is stored.
// The page: einbauskizze.test.tsx.
import { describe, expect, it } from "vitest";
import {
  AUFBAU, SUPPLIER_SIDE_SEEN_FROM_OUTSIDE, choicesOf, documentLine, inputOf, recordOf, trayOf, viewOf, type Input,
} from "../src/features/steps/duschabtrennung/einbauskizze-rules.js";
import { einbauDrawing as drawingOf, einbauSheetOf } from "@oc/domain";
import { ECKEINSTIEG, art, vigour } from "./einbauskizze-model.js";

const tray = (w: number, l: number) => ({ tray_w_cm: String(w), tray_l_cm: String(l) });
const input = (s: ReturnType<typeof vigour>, dw: Record<string, unknown>): Input => { const i = inputOf(s.model, s.state, dw); if (!i) throw new Error("no input"); return i; };
const texts = (i: Input, c: Parameters<typeof drawingOf>[1], small = false) => drawingOf(i, c, small).shapes.flatMap((x) => (x.t === "text" ? [x.s] : []));

/** every value of 4_AufbauDuschabtrennung in the catalogue (db vigor.models "vigour", 2026-11-30) */
const ALL = [
  "015_Pendeltuere_1tlg._Eck_SW", "040_Pendeltuere_1tlg._mit_Festfeld_Eck_SW", "100_Pendeltuere_2tlg._Eck_SW", "305_Gleittuere_2tlg._Eck_SW", "325_Gleittuere_3tlg._Eck_SW",
  "415_Falt-Pendeltuere_Eck_SW", "035_Pendeltuere_1tlg._mit_2_Festfeldern_Eckeinstieg", "315_Gleittuere_2tlg._Eckeinstieg", "335_Gleittuere_3tlg._Eckeinstieg",
  "425_Falt-Pendeltuere_Eckeinstieg", "025_Pendeltuere_1tlg._Eck_SWk", "050_Pendeltuere_1tlg._mit_Festfeld_Eck_SWk", "105_Pendeltuere_2tlg._Eck_SWk", "310_Gleittuere_2tlg._Eck_SWk",
  "330_Gleittuere_3tlg._Eck_SWk", "420_Falt-Pendeltuere_Eck_SWk", "145_Pendeltuere_mit_Festfeld_freistehend", "430_Falt-Pendeltuere_freistehend", "605_Walk-In_Gleittuere_freistehend",
  "607_Walk-In_Gleittuere_freistehend_Seitenwand", "610_feststehende_Seitenwand", "615_feststehende_Seitenwand 8mm", "053_Pendeltuere_1tlg._Nische", "055_Pendeltuere_1tlg._mit_Festfeld_Nische",
  "085_Pendeltuere_1tlg._mit_Nebenteil_Nische", "140_Pendeltuere_2tlg._Nische", "320_Gleittuere_2tlg._Nische", "340_Gleittuere_3tlg._Nische", "435_Falt-Pendeltuere_Nische",
  "120_Pendeltuere_2tlg._mit_2Seitenwaenden_U", "350_Gleittueren_2tlg._mit_Seitenwand_U", "355_Gleittueren_3tlg._mit_Seitenwand_U", "405_Faltpendeltuer_Badewanne", "505_Faltwand_2tlg._Badewanne",
  "510_Faltwand_2tlg._mit_Seitenwand_Badewanne", "515_Faltwand_3tlg._Badewanne", "520_Faltwand_3tlg._mit_Seitenwand_Badewanne", "095_Pendeltuere_2tlg._Eck_Rund", "345_Gleittuere_4tlg._Eck_Rund",
];

describe("Einbauskizze — what is drawn", () => {
  it("every Aufbau of the catalogue except Badewanne, Viertelkreis and the Eckeinstieg Pendeltür with 2 Festfeldern", () => {
    expect(ALL).toHaveLength(39);
    expect(ALL.filter((v) => !AUFBAU[v])).toEqual(["405_Faltpendeltuer_Badewanne", "505_Faltwand_2tlg._Badewanne",
      "510_Faltwand_2tlg._mit_Seitenwand_Badewanne", "515_Faltwand_3tlg._Badewanne", "520_Faltwand_3tlg._mit_Seitenwand_Badewanne", "095_Pendeltuere_2tlg._Eck_Rund", "345_Gleittuere_4tlg._Eck_Rund"]);
    expect(Object.keys(AUFBAU).every((k) => ALL.includes(k))).toBe(true);
  });

  it("none without a tray size, while the configuration is incomplete, or for a Badewanne", () => {
    const e = ECKEINSTIEG();
    expect(inputOf(e.model, e.state, {})).toBeNull();
    expect(inputOf(e.model, { ...e.state, sizes: {} }, tray(100, 90))).toBeNull();
    const bw = vigour("505_Faltwand_2tlg._Badewanne", "Faltwand 2-teilig", [{ key: "Auswahl_Tuer1", a: art("V1FW110L", 1100, "Faltwand V1 links", ["Badewanne", 1080, 1110]) }], "LINKS", "020_Badewannenloesung");
    expect(inputOf(bw.model, bw.state, tray(170, 75))).toBeNull();
  });

  it("the tray: the picked tray's size first, else the typed one; long side first", () => {
    expect(trayOf({ traySize: "90 x 120 x 3 cm", tray_w_cm: "80", tray_l_cm: "80" })).toEqual({ a: 120, b: 90 });
    expect(trayOf({ tray_w_cm: "90", tray_l_cm: "100" })).toEqual({ a: 100, b: 90 });
    expect(trayOf({ tray_w_cm: "90" })).toBeNull();
  });
});

describe("Einbauskizze — Eckeinstieg (Auftrag 65932)", () => {
  const i = input(ECKEINSTIEG(), tray(100, 90));
  it("no side from the configuration: the rep picks the wall; each wall has exactly one lie that fits", () => {
    expect(i.side).toBeNull();
    expect(choicesOf(i)).toEqual([{ side: "links", longOn: "rueckwand" }, { side: "rechts", longOn: "seite" }]);
    const v = viewOf(i);
    expect(v.sides).toEqual(["links", "rechts"]);
    expect(v.text).toBeNull(); // nothing picked yet
  });
  it("the sentence says the lie of the tray, the wall and the entry corner", () => {
    expect(recordOf(viewOf(i), { side: "links" }).text).toBe("Lange Seite (100 cm) an der Rückwand · Wand links · Einstieg an der Ecke vorn rechts");
    expect(recordOf(viewOf(i), { side: "rechts" }).text).toBe("Kurze Seite (90 cm) an der Rückwand · Wand rechts · Einstieg an der Ecke vorn links");
  });
  it("the drawing: the left half on the front with the wall on the left, the right half on the right side", () => {
    expect(SUPPLIER_SIDE_SEEN_FROM_OUTSIDE).toBe(true);
    const t = texts(i, { side: "links", longOn: "rueckwand" });
    expect(t).toEqual(expect.arrayContaining(["RÜCKWAND · 100 cm", "WAND LINKS · 90 cm", "linke Türhälfte · 100 cm", "rechte Türhälfte · 90 cm", "EINSTIEG ÜBER ECK"]));
    expect(t).not.toContain("WAND RECHTS · 90 cm");
    expect(texts(i, { side: "links", longOn: "rueckwand" }, true)).toEqual([]); // a tile: no texts
  });
  it("a door that fits neither side: the message says what does not fit", () => {
    const big = vigour("315_Gleittuere_2tlg._Eckeinstieg", "Gleittür 2-teilig", [
      { key: "Auswahl_Tuer1", a: art("V2GE120L", 1200, "Gleittür Eckhälfte V2 links", ["Duschwanne", 1175, 1204]) },
      { key: "Auswahl_Tuer2", a: art("V2GE90R", 900, "Gleittür Eckhälfte V2 rechts", ["Duschwanne", 873, 902]) },
    ]);
    const v = viewOf(input(big, tray(100, 90)));
    expect(v.problem).toBe("Linke Türhälfte 120 cm (Einbaumaß Duschwanne 1175–1204 mm) passt zu keiner Seite der Duschwanne 100 × 90 cm. Bitte prüfen Sie die Maße der Duschwanne und der Duschabtrennung.");
    expect(v.text).toBeNull();
  });
});

describe("Einbauskizze — side from the configuration, lie from the ranges", () => {
  it("Nische, Pendeltür links: the tile is fixed, the lie follows from the door", () => {
    const s = vigour("053_Pendeltuere_1tlg._Nische", "Pendeltür 1-teilig", [{ key: "Auswahl_Tuer1", a: art("V2PN90L", 900, "Pendeltür 1-tlg. f.Ni. V2 li. 900x1950", ["Verstellbereich", 877, 905]) }], "LINKS", "010_Nischenloesung");
    const v = viewOf(input(s, tray(120, 90)));
    expect(v.sides).toEqual(["links"]);
    expect(v.longOns).toEqual(["seite"]);
    expect(v.text).toBe("Anschlag LINKS · Griff rechts · Tür öffnet nach außen · Kurze Seite (90 cm) an der Rückwand");
    expect(texts(v.input, v.choice)).toEqual(expect.arrayContaining(["ANSCHLAG", "(Scharnier)", "Griff", "Tür · 90 cm", "WAND LINKS · 120 cm", "WAND RECHTS · 120 cm"]));
  });
  it("without C-35238 the door article's „li.“/„re.“ decides", () => {
    const s = vigour("053_Pendeltuere_1tlg._Nische", "Pendeltür 1-teilig", [{ key: "Auswahl_Tuer1", a: art("V2PN90R", 900, "Pendeltür 1-tlg. f.Ni. V2 re. 900x1950", ["Verstellbereich", 877, 905]) }], undefined, "010_Nischenloesung");
    expect(input(s, tray(90, 90)).side).toBe("rechts");
  });
  it("Nische, Gleittür rechts, square tray: no tray part in the sentence", () => {
    const s = vigour("320_Gleittuere_2tlg._Nische", "Gleittür 2-teilig", [{ key: "Auswahl_Tuer1", a: art("V2GN100R", 1000, "Gleittür für Nische V2 rechts", ["Verstellbereich", 968, 1005]) }], "RECHTS", "010_Nischenloesung");
    expect(viewOf(input(s, tray(100, 100))).text).toBe("Einstieg RECHTS · Tür schiebt nach links · festes Glas links");
  });
  it("Ecke mit Seitenwand: wall on the door's side, the glass side wall opposite; both ranges decide the lie", () => {
    const s = vigour("015_Pendeltuere_1tlg._Eck_SW", "Pendeltür 1-teilig", [
      { key: "Auswahl_Tuer1", a: art("V2PT100R", 1000, "Pendeltür 1-tlg.f.SW V2 rechts", ["Duschwanne", 975, 1004]) },
      { key: "CB-35261", a: art("V2PS80L", 800, "Seitenwand f.PT V2 links", ["Duschwanne", 773, 802]) },
    ], "RECHTS");
    const v = viewOf(input(s, tray(100, 80)));
    expect(v.text).toBe("Anschlag RECHTS · Griff links · Tür öffnet nach außen · Wand rechts · Seitenwand links · Lange Seite (100 cm) an der Rückwand");
    // the same parts on a 100 × 100 tray: the side wall fits no side together with the door
    expect(viewOf(input(s, tray(100, 100))).problem).toBe("Seitenwand 80 cm (Einbaumaß Duschwanne 773–802 mm) passt zu keiner Seite der Duschwanne 100 × 100 cm. Bitte prüfen Sie die Maße der Duschwanne und der Duschabtrennung.");
  });
  it("parts that each fit a side but not together: one message for both", () => {
    const s = vigour("015_Pendeltuere_1tlg._Eck_SW", "Pendeltür 1-teilig", [
      { key: "Auswahl_Tuer1", a: art("V2PT100L", 1000, "Pendeltür V2 links", ["Duschwanne", 975, 1004]) },
      { key: "CB-35261", a: art("V2PS100R", 1000, "Seitenwand V2 rechts", ["Duschwanne", 973, 1002]) },
    ], "LINKS");
    expect(viewOf(input(s, tray(100, 90))).problem).toBe("Tür 100 cm und Seitenwand 100 cm passen in keiner Lage gemeinsam zur Duschwanne 100 × 90 cm. Bitte prüfen Sie die Maße der Duschwanne und der Duschabtrennung.");
  });
  it("U-Kabine with two side walls and a 2-teilig Pendeltür: symmetric, no tile", () => {
    const s = vigour("120_Pendeltuere_2tlg._mit_2Seitenwaenden_U", "Pendeltür 2-teilig mit 2 Seitenwänden", [
      { key: "Auswahl_Tuer1", a: art("V2PT290N", 900, "Pendeltür 2-tlg. für SW V2", ["Duschwanne", 882, 919]) },
      { key: "CB-35261", a: art("V2PS290", 900, "Seitenwand f.PT.2-tlg. V2", ["Duschwanne", 873, 902]) },
      { key: "auswahlSeitenwand2", a: art("V2PS290", 900, "Seitenwand f.PT.2-tlg. V2", ["Duschwanne", 873, 902]) },
    ], undefined, "015_Raumloesung");
    const v = viewOf(input(s, tray(90, 90)));
    expect(v.sides).toEqual([null]);
    expect(v.text).toBe("Nur Rückwand · Seitenwände links und rechts · Anschlag beidseitig · Türen öffnen nach außen");
  });
});

describe("Einbauskizze — Walk-In", () => {
  const s = vigour("607_Walk-In_Gleittuere_freistehend_Seitenwand", "Walk-In Gleittür mit Seitenwand", [
    { key: "Auswahl_Tuer1", a: art("V5WG100L", 1000, "Gleittür Walk In V5 links 1000x2000mm", ["Verstellbereich", 976, 1001]) },
    { key: "CB-35261", a: art("V5WGS75R", null, "Seitenw.f.Gleittür frei.V5 re. 750x2000", undefined, "Sondermaß 1") },
  ], "LINKS", "005_Walk-In_Loesung");
  it("the side from the configuration; the lie is the rep's choice where both fit", () => {
    const v = viewOf(input(s, tray(120, 100)));
    expect(v.sides).toEqual(["links"]);
    expect(v.longOns).toEqual(["rueckwand", "seite"]);
    expect(v.text).toBeNull();
    expect(recordOf(v, { longOn: "rueckwand" }).text).toBe("Einstieg LINKS offen · Tür schiebt nach rechts · Seitenwand rechts · nur Rückwand · Lange Seite (120 cm) an der Rückwand");
  });
  it("the glass may be shorter than the tray's side, not longer: only the lie where it fits", () => {
    expect(viewOf(input(s, tray(140, 90))).longOns).toEqual(["rueckwand"]);
  });
  it("drawn: the side wall on the wall's other side, the open side labelled", () => {
    const t = texts(input(s, tray(120, 100)), { side: "links", longOn: "rueckwand" });
    expect(t).toEqual(expect.arrayContaining(["Seitenwand · Sondermaß 1", "OFFEN · EINSTIEG", "Tür · 100 cm", "RÜCKWAND · 120 cm"]));
    expect(t.some((x) => x.startsWith("WAND "))).toBe(false); // the back wall only
  });
});

describe("Einbauskizze — what is stored", () => {
  const i = input(ECKEINSTIEG(), tray(100, 90));
  it("picks and confirmation stay while tray and articles are the same", () => {
    const picked = recordOf(viewOf(i), { side: "links" });
    expect(picked).toEqual({ v: 1, kind: "eckeinstieg", aufbau: "315_Gleittuere_2tlg._Eckeinstieg", side: "links", trayLongOn: "rueckwand", confirmed: false, text: expect.any(String), fp: "V2GE100L+V2GE90R|100x90",
      // the drawing data for the server's sheet: no catalogue needed, no Einbaumaß ranges
      sheet: { type: { kind: "eckeinstieg", door: "gleit" }, label: "Gleittür 2-teilig", tray: { a: 100, b: 90 },
        parts: [{ key: "Auswahl_Tuer1", name: "linke Türhälfte", size: "100 cm", mm: 1000 }, { key: "Auswahl_Tuer2", name: "rechte Türhälfte", size: "90 cm", mm: 900 }] } });
    const confirmed = recordOf(viewOf(i, picked), { confirmed: true });
    expect(confirmed.confirmed).toBe(true);
    expect(recordOf(viewOf(i, confirmed))).toEqual(confirmed); // stable: storing it again changes nothing
  });
  it("another tray size: the picks and the confirmation go", () => {
    const confirmed = recordOf(viewOf(i, recordOf(viewOf(i), { side: "links" })), { confirmed: true });
    const other = input(ECKEINSTIEG(), tray(100, 92));
    const v = viewOf(other, confirmed);
    expect(v.confirmed).toBe(false);
    expect(v.choice.side).toBeNull();
  });
  it("the sheet for the Handwerker: the stored record alone gives the very drawing of the card", () => {
    const stored = recordOf(viewOf(i, recordOf(viewOf(i), { side: "links" })), { confirmed: true });
    const back = einbauSheetOf(JSON.parse(JSON.stringify(stored))); // as it comes back from the saved draft
    expect(back).toMatchObject({ text: stored.text, confirmed: true, choice: { side: "links", longOn: "rueckwand" } });
    expect(drawingOf(back!.input, back!.choice)).toEqual(drawingOf(i, { side: "links", longOn: "rueckwand" }));
    // a record stored before the drawing data existed: no sheet
    const { sheet: _sheet, ...old } = stored;
    expect(einbauSheetOf(old)).toBeNull();
  });
  it("no confirmation without a sentence", () => {
    expect(recordOf(viewOf(i), { confirmed: true }).confirmed).toBe(false);
  });
  it("the line on the offer document", () => {
    expect(documentLine("Anschlag LINKS · Griff rechts · Tür öffnet nach außen")).toBe("Einbau: Anschlag LINKS · Griff rechts · Tür öffnet nach außen (Blick aus dem Bad auf die Dusche, Rückwand oben)");
  });
});
