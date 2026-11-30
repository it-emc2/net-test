// The offer's total — one component for every place that shows it (step bar, sidebar, drawer and,
// on a PC, the header). Display only: the server's price (usePrice) or, for Alltagshilfe, the
// browser's monthly price (useAhPrice, ADR 028); nothing is computed here.
import { euro } from "../../shared/lib/format.js";
import { Alert, cn } from "../../shared/ui/index.js";
import { useAhPrice } from "./model/ah-price.js";
import { useOfferStore } from "./model/store.js";
import { usePrice } from "./model/usePrice.js";

/** where the total stands: one line in the bar / sidebar, or label over amount in the header */
export type TotalPlace = "bar" | "header";

const GREEN = "text-green-800 dark:text-green-300";

export function Total({ place = "bar" }: { place?: TotalPlace }) {
  const ah = useOfferStore((s) => s.offer?.activeOffer === "ah");
  return ah ? <AhTotal place={place} /> : <ServerTotal place={place} />;
}

/** Alltagshilfe: monthly total (and Eigenanteil) computed in the browser — no price request (U-048);
 *  THE AH total (ADR 028): Selbstzahler gross incl. 7 % MwSt, Kassenkunde net and Eigenanteil */
function AhTotal({ place }: { place: TotalPlace }) {
  const p = useAhPrice();
  const header = place === "header";
  const part = cn("grid content-center", header && "px-4");
  const amount = cn("tabular-nums", header && "text-[1.05rem]");
  return (
    <div className={cn("flex shrink-0 items-stretch leading-tight", header ? "h-12 rounded-lg border border-input bg-card" : "gap-4")} aria-live="polite" data-testid="ah-total">
      <span className={part}><span className="text-[0.75rem] text-muted-foreground">Gesamt / Monat</span><strong className={amount} data-part="gesamt">{euro(p?.gross)}</strong></span>
      {p && p.payer === "Kassenkunde" ? (
        <span className={cn(part, header ? "border-l border-success/50 bg-success/15" : "max-[479px]:hidden")}>
          <span className={cn("text-[0.75rem]", header ? GREEN : "text-muted-foreground")}>Eigenanteil</span>
          <strong className={cn(amount, header && GREEN)} data-part="eigenanteil">{euro(p.eigenanteil)}</strong>
        </span>
      ) : null}
    </div>
  );
}

function ServerTotal({ place }: { place: TotalPlace }) {
  const { total, pending, error } = usePrice();
  if (place === "header") return (
    <p className="m-0 grid h-12 content-center rounded-lg border border-input bg-card px-4 leading-tight" aria-live="polite" aria-busy={pending} data-testid="server-total">
      <span className="text-[0.75rem] text-muted-foreground">Gesamt</span>
      {error ? <strong className="text-[0.95rem] text-destructive">nicht verfügbar</strong> : <strong className={cn("text-[1.05rem] tabular-nums", pending && "text-muted-foreground")}>{euro(total)}</strong>}
    </p>
  );
  if (error) return <Alert kind="error">Der Preis kann gerade nicht berechnet werden.</Alert>;
  return (
    <p className={"m-0 whitespace-nowrap text-lg"} aria-live="polite">
      <span>Gesamt</span> <strong>{euro(total)}</strong>
      {pending ? <span className="hidden text-[0.95rem] text-muted-foreground lg:inline"> wird berechnet …</span> : null}
    </p>
  );
}
