// Handlauf-Planer · the drawing of the active configuration: sections editor, the end pieces, side
// view, top view and the bar for the tapped point. The selected section and point are page state. A configuration stored before the planner shows a button that
// creates its drawing instead (its stored quantities stay until then).
import { PencilRuler } from "lucide-react";
import { useMemo, useState } from "react";
import type { Catalog } from "../catalog.js";
import type { Config } from "../rules.js";
import { onActive } from "../state.js";
import { BOX, HINT, LAB, TEXT_BTN } from "../ui.js";
import { startPlan } from "./edit.js";
import { Ends } from "./Ends.js";
import { setPoint, type Plan, type PointKind } from "./model.js";
import { derive } from "./parts.js";
import { PdfButton } from "./PdfButton.js";
import { PointBar } from "./PointBar.js";
import { Sections } from "./Sections.js";
import { SideView } from "./SideView.js";
import { TopView } from "./TopView.js";
import type { Ghost } from "./top-geometry.js";

/** the other rails of the same staircase (same stair id and area), drawn faint in the top view */
export const siblingsOf = (c: Config, all: readonly Config[]): Ghost[] =>
  c.plan?.stair ? all.filter((x) => x.id !== c.id && x.plan && x.plan.stair === c.plan!.stair && x.area === c.area).map((x) => ({ name: x.name, plan: x.plan! })) : [];

export function PlanEditor({ c, cat, all }: { c: Config; cat: Catalog; all: readonly Config[] }) {
  const [picked, setPicked] = useState<{ id: string; at: [number, number] } | null>(null);
  const [section, setSection] = useState<{ id: string; i: number } | null>(null);
  const ghosts = useMemo(() => siblingsOf(c, all), [c, all]);
  if (!c.plan) return (
    <div className="flex flex-wrap items-center gap-3" data-testid="hl-plan-start">
      <p className={HINT}>Diese Konfiguration wurde ohne Zeichnung angelegt; die Positionen unten sind wie gespeichert.</p>
      <button type="button" className={TEXT_BTN} onClick={() => onActive(cat, startPlan)}><PencilRuler aria-hidden />Mit Zeichnung planen</button>
    </div>
  );
  const plan = c.plan, area = c.area;
  const at = picked && picked.id === c.id ? picked.at : null;
  const sel = at && plan.sections[at[0]]?.points[at[1]] ? at : null;
  const onPlan = (fn: (p: Plan) => Plan) => onActive(cat, (x) => (x.plan ? { ...x, plan: fn(x.plan) } : x));
  const onSelect = (i: number, q: number) => setPicked({ id: c.id, at: [i, q] });
  const shown = section && section.id === c.id && section.i < plan.sections.length ? section.i : null;
  const onKind = (k: PointKind) => sel && onPlan((p) => setPoint(p, sel[0], sel[1], k, area));
  return (
    <section className="grid gap-2" data-testid="hl-plan" aria-label="Handlauf-Planer">
      <Sections plan={plan} area={area} selected={shown} onSelect={(i) => setSection({ id: c.id, i })} onPlan={onPlan} />
      <Ends plan={plan} area={area} cat={cat} onPlan={onPlan} />
      {derive(c, cat).needsFinish ? <p className={HINT} role="status" data-testid="hl-needs-finish">Oberfläche wählen — erst dann werden Halter, Gelenke und Abschlüsse berechnet.</p> : null}
      <div className={LAB}>Seitenansicht (abgewickelt)</div>
      <div className={BOX + " p-2"}><SideView plan={plan} sel={sel} section={shown} onSelect={onSelect} /></div>
      <div className={LAB}>Draufsicht · Pfeil zeigt treppauf</div>
      <div className={BOX + " p-2"}><TopView plan={plan} ghosts={ghosts} sel={sel} section={shown} onSelect={onSelect} /></div>
      <PointBar c={c} cat={cat} sel={sel} onKind={onKind} />
      <div><PdfButton /></div>
    </section>
  );
}
