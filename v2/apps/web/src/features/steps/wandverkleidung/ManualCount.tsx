// „Anzahl Paneele manuell“ of the Keramico calculator (line Badolux) — rules in manual-count.ts.
import { Button, Input, cn } from "../../../shared/ui/index.js";
import { LABEL, RESET, cleanInput, manualView } from "./manual-count.js";

export function ManualCount({ wv, calculated, onChange }: { wv: Record<string, unknown>; calculated: number; onChange: (wvKQty: string) => void }) {
  const v = manualView(wv, calculated);
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border pt-3" data-testid="kc-manual">
      <label htmlFor="kc-qty" className="font-semibold">{LABEL}</label>
      <span className="w-36"><Input id="kc-qty" type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" maxLength={3} value={v.value} placeholder={v.placeholder} onChange={(e) => onChange(cleanInput(e.target.value))} className="min-h-10" /></span>
      {v.reset ? <Button variant="secondary" size={null} className="min-h-10 px-3" onClick={() => onChange("")}>{RESET}</Button> : null}
      {v.note ? <small data-testid="kc-qty-note" data-low={v.low || undefined} className={cn("basis-full text-base", v.low ? "font-semibold text-amber-700" : "text-muted-foreground")}>{v.note}</small> : null}
    </div>
  );
}
