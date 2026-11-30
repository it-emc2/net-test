// A small VIGOUR catalogue for the Einbauskizze tests: one leaf, the real parameter ids, component
// keys, article names and Einbaumaß ranges as the catalogue has them (db vigor.models "vigour").
import type { Article, Model, State } from "../src/features/steps/duschabtrennung/engine.js";

type R = [type: string, min: number, max: number];
export const art = (articleNumber: string, width: number | null, displayName: string, r?: R, sizeLabel: string | null = null): Article => ({
  articleNumber, width, height: width ? 1950 : null, sizeLabel, net: 100, gros: 150, displayName,
  ...(r ? { einbaumass: [{ type: r[0], min: r[1], max: r[2], label: `${width ?? sizeLabel} (Einbaumaß ${r[0]} ${r[1]} - ${r[2]})` }] } : {}),
});
export interface PartSpec { key: string; label?: string; a: Article }

/** one configured VIGOUR enclosure: model + the wizard state with every part sized */
export function vigour(aufbau: string, label: string, parts: PartSpec[], side?: "LINKS" | "RECHTS", ebs = "001_Eckloesung"): { model: Model; state: State } {
  const ausf = side ? `${aufbau.replace(/^\d+_/, "")}_${side}` : undefined;
  const selections: Record<string, string> = { "1_EBS_Einbausituationen": ebs, "4_AufbauDuschabtrennung": aufbau, ...(ausf ? { "C-35238": ausf } : {}) };
  const model: Model = {
    params: [
      { id: "1_EBS_Einbausituationen", label: "Einbausituationen", values: [{ value: ebs, label: ebs }] },
      { id: "4_AufbauDuschabtrennung", label: "Aufbau", values: [{ value: aufbau, label }] },
      { id: "C-35238", label: "Ausführung der Duschabtrennung", values: ausf ? [{ value: ausf, label: side === "LINKS" ? "Linke Ausführung" : "Rechte Ausführung" }] : [] },
    ],
    leaves: [{ selections, components: parts.map((p) => ({ key: p.key, label: p.label ?? p.key, breite: p.a.width ? [p.a.width] : [], hoehe: [1950], sondermass: p.a.sizeLabel ? [p.a.sizeLabel] : [], articles: [p.a] })) }],
    images: {},
  };
  const sizes = Object.fromEntries(parts.map((p) => [p.key, p.a.sizeLabel ? { sondermass: p.a.sizeLabel } : { width: p.a.width, height: 1950 }]));
  return { model, state: { selections, sizes } };
}

/** Auftrag 65932: Gleittür 2-teilig Eckeinstieg, linke Hälfte 100 cm, rechte Hälfte 90 cm */
export const ECKEINSTIEG = () => vigour("315_Gleittuere_2tlg._Eckeinstieg", "Gleittür 2-teilig", [
  { key: "Auswahl_Tuer1", label: "Auswahl Tür", a: art("V2GE100L", 1000, "Gleittür Eckhälfte V2 links 1000x1950mm", ["Duschwanne", 975, 1004]) },
  { key: "Auswahl_Tuer2", label: "Auswahl Tür", a: art("V2GE90R", 900, "Gleittür Eckhälfte V2 rechts 900x1950mm", ["Duschwanne", 873, 902]) },
]);
