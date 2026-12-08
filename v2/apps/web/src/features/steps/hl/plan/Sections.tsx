// Handlauf-Planer · the sections editor: one card per section (letter, Länge, Verlauf, Punkte,
// remove); between two cards the joint on its own indented line (part and turn); „+ Abschnitt“.
// Tapping a card selects the section — the drawings then show its rail at full strength and dim
// the others. The selection is page state only, never stored.
import { ArrowUp, CornerUpLeft, CornerUpRight, MoveHorizontal, Plus, Trash2 } from "lucide-react";
import { Fragment } from "react";
import { Stepper, cn } from "../../../../shared/ui/index.js";
import { formatDecimal } from "../decimal.js";
import { StairsDown, StairsUp } from "../icons.js";
import type { Area } from "../rules.js";
import { CONTROL_ROW, Chips, DecimalField, ICON_BTN, Labelled, TEXT_BTN, type ChipOption } from "../ui.js";
import { LIMITS } from "./assumptions.js";
import { SECTION_LETTERS, addSection, removeSection, setJoint, setLen, setSlope, stepLen, stepPoints, type Joint, type Plan, type Slope } from "./model.js";

const SLOPES: readonly ChipOption<Slope>[] = [["auf", "auf", "Treppe auf", <StairsUp key="u" />], ["ab", "ab", "Treppe ab", <StairsDown key="d" />], ["eben", "eben", "eben", <MoveHorizontal key="e" />]];
const PARTS: readonly ChipOption<Joint["part"]>[] = [["flex", "Flexo-Gelenk"], ["b90", "90°-Bogen"], ["durch", "durchgehend"]];
const TURNS: readonly ChipOption<Joint["turn"]>[] = [["l", "links", undefined, <CornerUpLeft key="l" />], ["g", "gerade", undefined, <ArrowUp key="g" />], ["r", "rechts", undefined, <CornerUpRight key="r" />]];

/** what a point is: inside always a Wandhalter (or emptied), outside a Wandhalter or a Stütze */
export const pointsLabel = (area: Area) => (area === "outside" ? "Halter / Stützen" : "Wandhalter");

interface Props { plan: Plan; area: Area; selected: number | null; onSelect: (i: number) => void; onPlan: (fn: (p: Plan) => Plan) => void }

function SectionCard({ plan, area, i, selected, onSelect, onPlan }: Omit<Props, "selected"> & { i: number; selected: boolean }) {
  const s = plan.sections[i]!, letter = SECTION_LETTERS[i]!, name = `Abschnitt ${letter}`;
  return (
    <div role="group" aria-label={name} data-testid="hl-section" data-selected={selected ? "true" : "false"} onClick={() => onSelect(i)}
      className={cn("flex items-center gap-3 rounded-lg border-2 bg-card px-3 py-2", selected ? "border-primary" : "border-border")}>
      <button type="button" aria-pressed={selected} aria-label={`${name} auswählen`} onClick={() => onSelect(i)}
        className={cn("grid size-9 shrink-0 cursor-pointer place-items-center self-center rounded-full border-0 p-0 font-bold", selected ? "bg-primary text-primary-foreground" : "bg-muted text-foreground")}>{letter}</button>
      <div className={cn(CONTROL_ROW, "min-w-0 flex-1")}>
        <Labelled label="Länge (m)">
          <Stepper size="compact" label={`Länge ${name}`} value={formatDecimal(s.len)} canDown={s.len > LIMITS.len.min} canUp={s.len < LIMITS.len.max} onStep={(d) => onPlan((p) => stepLen(p, i, d, area))}>
            <DecimalField label={`Länge ${name} in Metern`} value={formatDecimal(s.len)} onCommit={(v) => onPlan((p) => setLen(p, i, v, area))} className="w-16" />
          </Stepper>
        </Labelled>
        <Labelled label="Verlauf"><Chips label={`Verlauf ${name}`} value={s.slope} options={SLOPES} onChange={(v) => onPlan((p) => setSlope(p, i, v))} /></Labelled>
        <Labelled label={pointsLabel(area)}>
          <Stepper size="compact" label={`${name}: Punkte`} words={["weniger", "mehr"]} value={<span data-part="points">{s.points.length}</span>}
            canDown={s.points.length > LIMITS.points.min} canUp={s.points.length < LIMITS.points.max} onStep={(d) => onPlan((p) => stepPoints(p, i, d, area))} />
        </Labelled>
      </div>
      {plan.sections.length > 1 ? <button type="button" className={cn(ICON_BTN, "self-center")} aria-label={`${name} entfernen`} onClick={(e) => { e.stopPropagation(); onPlan((p) => removeSection(p, i, area)); }}><Trash2 aria-hidden /></button> : null}
    </div>
  );
}

function JointLine({ plan, i, onPlan }: { plan: Plan; i: number; onPlan: Props["onPlan"] }) {
  const a = SECTION_LETTERS[i], b = SECTION_LETTERS[i + 1], j = plan.joints[i]!;
  return (
    <div role="group" aria-label={`Verbindung ${a}–${b}`} data-testid="hl-joint" className={cn(CONTROL_ROW, "ml-4 border-0 border-l-2 border-dashed border-control py-1 pl-3")}>
      <Labelled label={`Verbindung ${a} zu ${b}`}><Chips label="Verbindungsteil" value={j.part} options={PARTS} onChange={(v) => onPlan((p) => setJoint(p, i, { part: v }))} /></Labelled>
      <Labelled label="Richtung"><Chips label="Richtung" value={j.turn} options={TURNS} onChange={(v) => onPlan((p) => setJoint(p, i, { turn: v }))} /></Labelled>
    </div>
  );
}

export function Sections({ plan, area, selected, onSelect, onPlan }: Props) {
  const n = plan.sections.length;
  return (
    <div className="grid gap-1.5" data-testid="hl-sections">
      {plan.sections.map((_, i) => (
        <Fragment key={i}>
          <SectionCard plan={plan} area={area} i={i} selected={selected === i} onSelect={onSelect} onPlan={onPlan} />
          {i < n - 1 ? <JointLine plan={plan} i={i} onPlan={onPlan} /> : null}
        </Fragment>
      ))}
      {n < LIMITS.sections.max ? <div><button type="button" className={cn(TEXT_BTN, "rounded-full")} onClick={() => onPlan((p) => addSection(p, area))}><Plus aria-hidden />Abschnitt</button></div> : null}
    </div>
  );
}
