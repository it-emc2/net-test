// The status icon in front of a step (U-011 D2): done / warning / check / not chosen / open.
import { Circle, CircleAlert, CircleCheck, Minus, TriangleAlert } from "lucide-react";
import { cn } from "../../../shared/ui/index.js";
import type { StepStatus } from "../steps.js";

const SIZE = "size-5 shrink-0";

export function StatusIcon({ status }: { status: StepStatus }) {
  switch (status.kind) {
    case "done": return <CircleCheck aria-hidden className={cn(SIZE, "text-step-done")} />;
    case "warn": return <TriangleAlert aria-hidden className={cn(SIZE, "text-amber-500")} />;
    case "check": return <CircleAlert aria-hidden className={cn(SIZE, "text-destructive")} />;
    case "off": return <Minus aria-hidden className={cn(SIZE, "text-muted-foreground")} />;
    case "open": return <Circle aria-hidden className={cn(SIZE, "text-muted-foreground")} />;
    default: return <span aria-hidden className="mx-1.5 size-2 shrink-0 rounded-full bg-step-idle" />;
  }
}
