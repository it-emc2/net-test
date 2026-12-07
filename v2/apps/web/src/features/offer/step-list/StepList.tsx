// The step list of an offer (PC column and tablet drawer): one compact row per step, grouped as in
// STEP_GROUPS — nothing else (owner 2026-12-07: no title, no progress line, every step visible, so
// the list fits without scrolling). Rules: step-list-rules.ts.
import type { NewOfferType } from "@oc/domain";
import type { MouseEvent } from "react";
import { STEP_GROUPS } from "../steps.js";
import { StepGroupBlock } from "./StepGroupBlock.js";
import { StepRow, type StepNav } from "./StepRow.js";
import { stepBlocks, type StatusMap } from "./step-list-rules.js";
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
    <ol className="m-0 grid list-none p-0">
      {blocks.map((block) => block.kind === "step"
        ? <StepRow key={block.step} step={block.step} nav={nav} />
        : <StepGroupBlock key={block.group.title} group={block.group} steps={block.steps} nav={nav} ui={ui} />)}
    </ol>
  );
}
