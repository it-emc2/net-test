// The step list of an offer (PC column and tablet drawer): progress on top, then one compact row
// per step, grouped as in STEP_GROUPS. Rules: step-list-rules.ts.
import type { NewOfferType } from "@oc/domain";
import type { MouseEvent } from "react";
import { STEP_GROUPS } from "../steps.js";
import { StepGroupBlock } from "./StepGroupBlock.js";
import { StepRow, type StepNav } from "./StepRow.js";
import { countsIn, stepBlocks, type StatusMap } from "./step-list-rules.js";
import type { StepListUi } from "./useStepListState.js";

export interface StepListProps {
  type: NewOfferType;
  steps: readonly string[];
  current: string;
  statuses: StatusMap;
  hrefOf: (step: string) => string;
  onLeave: (e: MouseEvent, to: string) => void;
  ui: StepListUi;
}

export function StepList({ type, steps, current, statuses, hrefOf, onLeave, ui }: StepListProps) {
  const nav: StepNav = { current, statuses, hrefOf, onLeave };
  const blocks = stepBlocks(steps, STEP_GROUPS[type] ?? []);
  return (
    <div className="grid gap-1.5">
      <Progress statuses={statuses} />
      <ol className="m-0 grid list-none gap-0.5 p-0">
        {blocks.map((block) => block.kind === "step"
          ? <StepRow key={block.step} step={block.step} nav={nav} />
          : <StepGroupBlock key={block.group.title} group={block.group} steps={block.steps} nav={nav} ui={ui} />)}
      </ol>
    </div>
  );
}

/** „n von m Schritten erledigt“ and the bar; nothing while no step counts */
function Progress({ statuses }: { statuses: StatusMap }) {
  const { done, total } = countsIn(statuses);
  if (!total) return null;
  return (
    <div>
      <p className="m-0 text-[0.9rem] text-muted-foreground" data-testid="step-progress">{done} von {total} Schritten erledigt</p>
      <div role="progressbar" aria-label="Fortschritt" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-step-done transition-[width]" style={{ width: `${(done / total) * 100}%` }} />
      </div>
    </div>
  );
}
