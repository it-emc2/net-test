// A group of the step list (e.g. „II · Material für Badumbau“): a header button that opens and
// closes it, and all its steps — chosen or not.
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "../../../shared/ui/index.js";
import type { StepGroup } from "../steps.js";
import { StepRow, type StepNav } from "./StepRow.js";
import { groupCount, groupOpen, groupTitle } from "./step-list-rules.js";
import type { StepListUi } from "./useStepListState.js";

const QUIET = "flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent px-3 text-left text-[0.85rem] text-muted-foreground hover:bg-accent-weak";

export function StepGroupBlock({ group, steps, nav, ui }: { group: StepGroup; steps: readonly string[]; nav: StepNav; ui: StepListUi }) {
  const title = groupTitle(group);
  const count = groupCount(nav.statuses, steps);
  // the group of the current step cannot be closed: the user always sees where they are
  const holdsCurrent = steps.includes(nav.current);
  const open = groupOpen(steps, nav.current, ui.groupChoice[group.title]);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-disabled={holdsCurrent || undefined}
        aria-label={count ? `${title}, ${count} erledigt` : title}
        title={holdsCurrent ? "Enthält den aktuellen Schritt" : undefined}
        onClick={() => { if (!holdsCurrent) ui.setGroupOpen(group.title, !open); }}
        className={cn(QUIET, "font-semibold", holdsCurrent && "cursor-default hover:bg-transparent")}
      >
        <Chevron aria-hidden className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {count ? <span className="shrink-0 font-normal tabular-nums">{count}</span> : null}
      </button>
      {open ? <ol className="m-0 grid list-none p-0">{steps.map((step) => <StepRow key={step} step={step} nav={nav} />)}</ol> : null}
    </li>
  );
}
