// Handlauf, step "Handläufe": the Bereich as two cards (Innen / Außen, each with what it means in
// material) and, with a drawing, the hand side of the rail. The end pieces sit above the drawings
// (plan/Ends.tsx).
import { House, Sun } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "../../../shared/ui/index.js";
import type { Catalog } from "./catalog.js";
import { pickAreaPlanned } from "./plan/edit.js";
import type { Plan } from "./plan/model.js";
import type { Config } from "./rules.js";
import { onActive } from "./state.js";
import { CONTROL_ROW, Chips, Labelled } from "./ui.js";

const SIDES = [["l", "links"], ["r", "rechts"]] as const;

/** what the catalog offers per area (catalog.ts: TUBE_GROUPS, FITTING_FAMILIES, OUTSIDE_FINISH) */
export const AREA_TEXT = {
  inside: "Stahlrohr mit Dekor, Alu oder Holz · Beschläge in 9 Oberflächen",
  outside: "Alu- oder Edelstahlrohr · Beschläge Edelstahl",
} as const;

function AreaCard({ id, on, title, text, icon, onClick }: { id: string; on: boolean; title: string; text: string; icon: ReactNode; onClick: () => void }) {
  return (
    <button type="button" aria-pressed={on} aria-labelledby={`${id}-t`} aria-describedby={`${id}-d`} onClick={onClick} data-part="area-card"
      className={cn("flex min-h-14 min-w-0 cursor-pointer items-center gap-3 rounded-lg border-2 px-3 py-2 text-left text-foreground transition-colors",
        on ? "border-primary bg-accent-weak" : "border-control bg-card")}>
      <span aria-hidden className={cn("grid size-9 shrink-0 place-items-center rounded-full [&_svg]:size-5", on ? "bg-card text-[var(--primary-text)]" : "bg-muted text-muted-foreground")}>{icon}</span>
      <span className="grid min-w-0">
        <span id={`${id}-t`} className="font-semibold">{title}</span>
        <span id={`${id}-d`} className="text-[0.85rem] leading-snug text-muted-foreground">{text}</span>
      </span>
    </button>
  );
}

export function Head({ c, cat }: { c: Config; cat: Catalog }) {
  const plan = c.plan;
  const onPlan = (fn: (p: Plan) => Plan) => onActive(cat, (x) => (x.plan ? { ...x, plan: fn(x.plan) } : x));
  const area = (a: "inside" | "outside") => onActive(cat, (x) => pickAreaPlanned(x, a), true);
  return (
    <div className={CONTROL_ROW} data-testid="hl-head">
      <Labelled label="Bereich" className="flex-1 basis-[28rem]">
        <div role="group" aria-label="Bereich" className="grid grid-cols-2 gap-1.5">
          <AreaCard id={`hl-area-in-${c.id}`} on={c.area === "inside"} title="Innen" text={AREA_TEXT.inside} icon={<House />} onClick={() => area("inside")} />
          <AreaCard id={`hl-area-out-${c.id}`} on={c.area === "outside"} title="Außen" text={AREA_TEXT.outside} icon={<Sun />} onClick={() => area("outside")} />
        </div>
      </Labelled>
      {plan ? <Labelled label="Handlauf"><Chips label="Handlauf" value={plan.side} options={SIDES} onChange={(v) => onPlan((p) => ({ ...p, side: v }))} /></Labelled> : null}
    </div>
  );
}
