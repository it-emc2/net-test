// One step of the list: a single-line link with its status icon. The full status text is in the
// accessible name and the tooltip only (compact list, owner 2026-12-04).
import type { MouseEvent } from "react";
import { NavLink } from "react-router";
import { cn } from "../../../shared/ui/index.js";
import { StatusIcon } from "./StatusIcon.js";
import { rowNote, statusOf, stepName, type StatusMap } from "./step-list-rules.js";
import { stepLabel } from "../steps.js";

/** what every row needs from the frame */
export interface StepNav {
  current: string;
  statuses: StatusMap;
  hrefOf: (step: string) => string;
  /** the frame may hold the user back (a step's question before leaving) */
  onLeave: (e: MouseEvent, to: string) => void;
}

export function StepRow({ step, nav }: { step: string; nav: StepNav }) {
  const status = statusOf(nav.statuses, step);
  const to = nav.hrefOf(step);
  const active = step === nav.current;
  const name = stepName(step, status);
  const note = rowNote(status);
  return (
    <li>
      <NavLink
        to={to}
        onClick={(e) => { if (!active) nav.onLeave(e, to); }}
        data-state={status.kind}
        aria-label={name}
        title={name === stepLabel(step) ? undefined : name}
        className={cn(
          "flex min-h-10 items-center gap-2.5 rounded-lg border border-transparent px-3 py-1 text-foreground no-underline transition-colors hover:bg-accent-weak",
          active && "border-accent bg-accent-weak font-bold",
          status.kind === "off" && "text-muted-foreground",
        )}
      >
        <StatusIcon status={status} />
        <span className="min-w-0 flex-1 truncate">{stepLabel(step)}</span>
        {note ? <span className="shrink-0 text-[0.85rem] font-normal text-destructive">{note}</span> : null}
      </NavLink>
    </li>
  );
}
