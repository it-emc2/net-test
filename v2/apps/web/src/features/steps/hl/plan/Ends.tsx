// Handlauf-Planer · the end pieces at „Anfang“ and „Ende“, right above the drawings that show them.
// Inside: three choices (Wandabschlussbogen, Sonderabschluss, ohne) as chips; outside: seven
// products, as the styled list (shared/ui/README.md: more than about five values).
import { productVariant, type Catalog } from "../catalog.js";
import type { Area } from "../rules.js";
import { CONTROL_ROW, Chips, Labelled, SelectBox } from "../ui.js";
import { INSIDE, OUTSIDE } from "./assumptions.js";
import { setEnd, type Plan } from "./model.js";

/** the end pieces to choose from: inside by family (in the finish), outside by product */
export function endOptions(area: Area, cat: Catalog): [string, string][] {
  const none: [string, string] = ["", "ohne"];
  if (area === "inside") return [...Object.entries(INSIDE.ends).map(([v, fam]) => [v, fam.replace(/\s+innen$/, "")] as [string, string]), none];
  return [...OUTSIDE.ends.map((id) => { const e = cat.entries.find((x) => x.product?.productId === id); return [id, e ? productVariant(e.product) : id] as [string, string]; }), none];
}

export function Ends({ plan, area, cat, onPlan }: { plan: Plan; area: Area; cat: Catalog; onPlan: (fn: (p: Plan) => Plan) => void }) {
  if (!area) return null;
  const options = endOptions(area, cat);
  const field = (which: "start" | "end", label: string) => (
    <Labelled label={label} className={area === "outside" ? "min-w-0 flex-1 basis-60" : undefined}>
      {area === "inside"
        ? <Chips label={label} value={plan[which]} options={options} onChange={(v) => onPlan((p) => setEnd(p, which, v, area))} />
        : <SelectBox label={label} value={plan[which]} options={options} onChange={(v) => onPlan((p) => setEnd(p, which, v, area))} />}
    </Labelled>
  );
  return <div className={CONTROL_ROW} data-testid="hl-ends">{field("start", "Anfang")}{field("end", "Ende")}</div>;
}
