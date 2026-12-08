// Handlauf, step "Handläufe": one compact line — Bereich (Innen / Außen), Handlauf (links / rechts)
// and the end pieces at Anfang / Ende (the last three only with a drawing).
import type { Catalog } from "./catalog.js";
import { productVariant } from "./catalog.js";
import { INSIDE, OUTSIDE } from "./plan/assumptions.js";
import { pickAreaPlanned } from "./plan/edit.js";
import type { Plan } from "./plan/model.js";
import type { Area, Config } from "./rules.js";
import { onActive } from "./state.js";
import { Chip, Chips, LAB, Select } from "./ui.js";

const SIDES = [["l", "links"], ["r", "rechts"]] as const;

/** the end pieces to choose from: inside by family (in the finish), outside by product */
export function endOptions(area: Area, cat: Catalog): [string, string][] {
  const none: [string, string] = ["", "ohne"];
  if (area === "inside") return [...Object.entries(INSIDE.ends).map(([v, fam]) => [v, fam.replace(/\s+innen$/, "")] as [string, string]), none];
  return [...OUTSIDE.ends.map((id) => { const e = cat.entries.find((x) => x.product?.productId === id); return [id, e ? productVariant(e.product) : id] as [string, string]; }), none];
}

export function Head({ c, cat }: { c: Config; cat: Catalog }) {
  const plan = c.plan;
  const onPlan = (fn: (p: Plan) => Plan) => onActive(cat, (x) => (x.plan ? { ...x, plan: fn(x.plan) } : x));
  const area = (a: "inside" | "outside") => onActive(cat, (x) => pickAreaPlanned(x, a), true);
  const ends = endOptions(c.area, cat);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2" data-testid="hl-head">
      <span className="inline-flex items-center gap-2">
        <span className={LAB}>Bereich</span>
        <span role="group" aria-label="Bereich" className="inline-flex gap-1.5">
          <Chip on={c.area === "inside"} onClick={() => area("inside")}>Innen</Chip>
          <Chip on={c.area === "outside"} onClick={() => area("outside")}>Außen</Chip>
        </span>
      </span>
      {plan ? (
        <>
          <span className="inline-flex items-center gap-2"><span className={LAB}>Handlauf</span><Chips label="Handlauf" value={plan.side} options={SIDES} onChange={(v) => onPlan((p) => ({ ...p, side: v }))} /></span>
          {c.area ? (
            <span className="inline-flex flex-wrap items-center gap-2">
              <span className={LAB}>Anfang</span><Select label="Anfang" value={plan.start} options={ends} onChange={(v) => onPlan((p) => ({ ...p, start: v }))} className="max-w-[13rem]" />
              <span className={LAB}>Ende</span><Select label="Ende" value={plan.end} options={ends} onChange={(v) => onPlan((p) => ({ ...p, end: v }))} className="max-w-[13rem]" />
            </span>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
