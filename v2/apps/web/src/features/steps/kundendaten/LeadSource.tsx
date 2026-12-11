// „Quelle“ (U-176): where the customer came from, from Bitrix (the deal's source, else its contact's;
// the server maps the id to its Bitrix name). Read only: not in the offer payload, never printed.
// It comes with the deal's customer answer the step asks anyway (CustomerSources), so it costs no
// request of its own. Sits beside „Anrede“ in the same row: the same label (font, size, the 6 px
// down to the box as the legend's margin) and a box of the same 48 px height as the Anrede chips, so
// both line up with the field columns below; one line, long text cut with „…“, the whole text as
// tooltip — an empty or long value never changes the row's height.
import { cn } from "../../../shared/ui/index.js";
import { useOfferStore } from "../../offer/index.js";
import { useDealCustomer } from "./CustomerSources.js";
import { dealNumber } from "./uploads.js";

/** what the box shows: the label, „—“ when there is none (no deal, no source, not loaded, failed) */
export const leadSourceText = (label: string | null | undefined) => (label ?? "").trim() || "—";

export function LeadSourceField({ className }: { className?: string }) {
  const dealId = useOfferStore((s) => dealNumber(s.offer as Record<string, unknown> | null, s.dealId));
  const q = useDealCustomer(dealId);
  const text = leadSourceText(q.data?.leadSource?.label);
  return (
    <div data-testid="kd-lead-source" className={cn("grid min-w-0 content-start gap-1.5", className)}>
      <span id="kd-lead-source-label" className="font-semibold">Quelle</span>
      <div role="group" aria-labelledby="kd-lead-source-label" title={text === "—" ? undefined : text}
        className="flex min-h-12 min-w-0 items-center rounded-lg border-2 border-input bg-muted px-3.5 text-foreground">
        <span data-testid="kd-lead-source-value" className="min-w-0 truncate">{text}</span>
      </div>
    </div>
  );
}
