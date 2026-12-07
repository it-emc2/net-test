// Handlauf-Planer · the changes of a configuration that involve its drawing (the plain ones are in
// rules.ts). Each returns the new configuration; state.ts `change` then derives the plan-owned
// quantities again (parts.ts applyPlan). Pure.
import type { Catalog } from "../catalog.js";
import { pickArea, pickTube, removeLine, setQty, type Area, type Config } from "../rules.js";
import { clearOverride, newPlan, planForArea, setOverride, type Plan } from "./model.js";
import { ownsKey } from "./parts.js";

const withPlan = (c: Config, fn: (p: Plan) => Plan): Config => (c.plan ? { ...c, plan: fn(c.plan) } : c);

/** an area pick (clears tube, finish and fittings as today) adapts the drawing: no posts inside */
export const pickAreaPlanned = (c: Config, area: Area): Config => withPlan(pickArea(c, area), (p) => planForArea(p, area));

/** a tube pick: the override typed for the old tube does not carry over */
export function pickTubePlanned(c: Config, key: string): Config {
  const old = Object.keys(c.tubes)[0];
  return withPlan(pickTube(c, key), (p) => (old ? clearOverride(p, old) : p));
}

/** „Mit Zeichnung planen“ on a configuration stored before the planner */
export const startPlan = (c: Config): Config => (c.plan ? c : { ...c, plan: newPlan(c.area) });

/** a quantity typed in the position list: a plan-owned line keeps it as override */
export function setQtyPlanned(c: Config, cat: Catalog, kind: "tube" | "fit" | "sonder", key: string, raw: string): Config {
  if (kind === "sonder" || !ownsKey(c, cat, key)) return setQty(c, kind, key, raw);
  const v = Math.max(0, Number(String(raw).replace(",", ".")) || 0);
  // a tube set to 0 is unpicked, as without a drawing
  if (kind === "tube" && v <= 0) return withPlan(setQty(c, kind, key, raw), (p) => clearOverride(p, key));
  return withPlan(c, (p) => setOverride(p, key, v));
}

/** a line removed in the position list: a plan-owned fitting is kept at 0 (it can be reset) */
export function removeLinePlanned(c: Config, cat: Catalog, kind: "tube" | "fit" | "sonder", key: string): Config {
  if (kind === "sonder" || !ownsKey(c, cat, key)) return removeLine(c, kind, key);
  if (kind === "tube") return withPlan(removeLine(c, kind, key), (p) => clearOverride(p, key));
  return withPlan(c, (p) => setOverride(p, key, 0));
}

/** back to the quantity from the drawing */
export const resetQty = (c: Config, key: string): Config => withPlan(c, (p) => clearOverride(p, key));
