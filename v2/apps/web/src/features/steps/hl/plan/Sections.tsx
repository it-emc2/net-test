// Handlauf-Planer · the sections editor: per section length, slope, number of points, remove;
// between two sections the joint (part and turn); „+ Abschnitt“.
import { Minus, Plus, X } from "lucide-react";
import { Fragment } from "react";
import type { Area } from "../rules.js";
import { Chips, Commit, ICON_BTN, INPUT, Select, TEXT_BTN } from "../ui.js";
import { LIMITS } from "./assumptions.js";
import { SECTION_LETTERS, addSection, removeSection, setJoint, setLen, setSlope, stepPoints, type Joint, type Plan, type Slope } from "./model.js";

const SLOPES = [["auf", "auf", "Treppe auf"], ["ab", "ab", "Treppe ab"], ["eben", "eben", "eben"]] as const;
const PARTS = [["flex", "Flexo-Gelenk"], ["b90", "90°-Bogen"], ["durch", "durchgehend"]] as const;
const TURNS = [["l", "↰ links"], ["g", "gerade"], ["r", "rechts ↱"]] as const;

export function Sections({ plan, area, onPlan }: { plan: Plan; area: Area; onPlan: (fn: (p: Plan) => Plan) => void }) {
  const n = plan.sections.length;
  return (
    <div className="grid gap-1.5" data-testid="hl-sections">
      {plan.sections.map((s, i) => {
        const name = `Abschnitt ${SECTION_LETTERS[i]}`;
        return (
          <Fragment key={i}>
            <div role="group" aria-label={name} className="flex flex-wrap items-center gap-x-1.5 gap-y-1" data-testid="hl-section">
              <span className="min-w-[5.75rem] whitespace-nowrap font-semibold">{name}</span>
              <span className="inline-flex items-center gap-1">
                <Commit aria-label={`Länge ${name} in Metern`} type="number" inputMode="decimal" min={LIMITS.len.min} max={LIMITS.len.max} step={LIMITS.len.step}
                  value={String(s.len)} onCommit={(v) => onPlan((p) => setLen(p, i, v, area))} className={INPUT + " w-[4.5rem] text-right"} />m
              </span>
              <Chips label={`Neigung ${name}`} value={s.slope} options={SLOPES} onChange={(v: Slope) => onPlan((p) => setSlope(p, i, v))} />
              <span role="group" aria-label={`Punkte ${name}`} className="inline-flex items-center gap-0.5">
                <span className="ml-1 text-[0.9rem] text-muted-foreground">Punkte</span>
                <button type="button" className={ICON_BTN} aria-label={`${name}: ein Punkt weniger`} disabled={s.points.length <= LIMITS.points.min} onClick={() => onPlan((p) => stepPoints(p, i, -1, area))}><Minus aria-hidden /></button>
                <output className="min-w-6 text-center font-semibold tabular-nums" data-part="points">{s.points.length}</output>
                <button type="button" className={ICON_BTN} aria-label={`${name}: ein Punkt mehr`} disabled={s.points.length >= LIMITS.points.max} onClick={() => onPlan((p) => stepPoints(p, i, 1, area))}><Plus aria-hidden /></button>
              </span>
              {n > 1 ? <button type="button" className={ICON_BTN} aria-label={`${name} entfernen`} onClick={() => onPlan((p) => removeSection(p, i))}><X aria-hidden /></button> : null}
            </div>
            {i < n - 1 ? (
              <div role="group" aria-label={`Verbindung ${SECTION_LETTERS[i]}–${SECTION_LETTERS[i + 1]}`} className="flex flex-wrap items-center gap-1.5 pl-[6rem] max-[600px]:pl-4" data-testid="hl-joint">
                <Select label="Verbindungsteil" value={plan.joints[i]!.part} options={PARTS} onChange={(v) => onPlan((p) => setJoint(p, i, { part: v as Joint["part"] }))} />
                <Chips label="Richtung" value={plan.joints[i]!.turn} options={TURNS} onChange={(v: Joint["turn"]) => onPlan((p) => setJoint(p, i, { turn: v }))} />
              </div>
            ) : null}
          </Fragment>
        );
      })}
      {n < LIMITS.sections.max ? <div><button type="button" className={TEXT_BTN} onClick={() => onPlan((p) => addSection(p, area))}><Plus aria-hidden />Abschnitt</button></div> : null}
    </div>
  );
}
