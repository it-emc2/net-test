// Handlauf-Planer · from the drawing to the parts: which catalog entries the plan places and how
// many, and how they are written into the configuration's `tubes` / `fittings` (the stored shape
// does not change). Numbers and mappings: assumptions.ts. Pure.
//  - "owned" keys: every entry key these rules can produce for the configuration. On each change
//    the owned keys are removed from `fittings` and set again from the plan (or plan.override);
//    fittings added by hand that are not owned stay as they are.
//  - inside without a finish: the fittings cannot be resolved → only tube and Zuschnitt
//  - a product missing from the catalog is skipped
import { finishOf, keyOf, type Catalog, type Entry } from "../catalog.js";
import type { Config } from "../rules.js";
import { CUT_ID, INSIDE, OUTSIDE, sectionMetres } from "./assumptions.js";
import type { Plan } from "./model.js";

export interface Derived {
  /** entry key → quantity from the drawing (the tube in metres) */
  qty: Record<string, number>;
  /** every key the plan owns for this configuration */
  owned: Set<string>;
  /** the picked tube's key, when there is one */
  tubeKey: string;
  /** inside and no finish picked: the fittings are not derived */
  needsFinish: boolean;
}

const byId = (cat: Catalog, id: string, area: "inside" | "outside", family?: string): Entry | undefined =>
  cat.entries.find((e) => e.product?.productId === id && e.areas.includes(area) && (!family || e.family === family));
const inFinish = (cat: Catalog, family: string, finish: string): Entry | undefined =>
  finish ? cat.entries.find((e) => e.family === family && finishOf(e.product) === finish) : undefined;

/** the entries a plan may place, by role (undefined = not in the catalog / not resolvable) */
export function roles(c: Config, cat: Catalog) {
  const p = c.plan!, inside = c.area === "inside";
  const tubeKey = Object.keys(c.tubes)[0] ?? "";
  const tube = cat.byKey.get(tubeKey);
  const cut = tube ? byId(cat, CUT_ID, inside ? "inside" : "outside", tube.family) : undefined;
  if (inside) {
    const f = c.finish, end = (v: string) => (INSIDE.ends[v] ? inFinish(cat, INSIDE.ends[v]!, f) : undefined);
    return { tubeKey, cut, bracket: inFinish(cat, INSIDE.bracket, f), post: undefined, rest: undefined, restStair: undefined, rosette: undefined,
      flex: inFinish(cat, INSIDE.flex, f), b90: inFinish(cat, INSIDE.b90, f), start: end(p.start), end: end(p.end),
      choices: [...Object.values(INSIDE.ends), INSIDE.bracket, INSIDE.flex, INSIDE.b90].map((fam) => inFinish(cat, fam, f)) };
  }
  const o = (id: string) => byId(cat, id, "outside");
  const postId = p.post || OUTSIDE.defaultPost;
  return { tubeKey, cut, bracket: o(p.bracket || OUTSIDE.defaultBracket), post: o(postId), rest: o(OUTSIDE.restLevel), restStair: o(OUTSIDE.restStair),
    rosette: (OUTSIDE.floorPosts as readonly string[]).includes(postId) ? o(OUTSIDE.rosette) : undefined,
    flex: o(OUTSIDE.flex), b90: o(OUTSIDE.b90), start: p.start ? o(p.start) : undefined, end: p.end ? o(p.end) : undefined,
    choices: [...OUTSIDE.brackets, ...OUTSIDE.posts, ...OUTSIDE.ends, OUTSIDE.rosette, OUTSIDE.restLevel, OUTSIDE.restStair, OUTSIDE.flex, OUTSIDE.b90].map(o) };
}

export function derive(c: Config, cat: Catalog): Derived {
  const p = c.plan, qty: Record<string, number> = {}, owned = new Set<string>();
  if (!p || !c.area) return { qty, owned, tubeKey: "", needsFinish: false };
  const r = roles(c, cat), needsFinish = c.area === "inside" && !c.finish;
  const add = (e: Entry | undefined, n: number) => { if (e && n > 0) { const k = keyOf(e); qty[k] = (qty[k] ?? 0) + n; } };
  for (const e of cat.entries) if (e.product?.productId === CUT_ID) owned.add(keyOf(e));
  for (const e of r.choices) if (e) owned.add(keyOf(e));
  if (r.tubeKey && cat.byKey.has(r.tubeKey)) {
    owned.add(r.tubeKey);
    qty[r.tubeKey] = Math.round(p.sections.reduce((a, s) => a + sectionMetres(s.len), 0) * 10) / 10;
    add(r.cut, p.sections.length);
  }
  if (!needsFinish) {
    for (const s of p.sections) for (const k of s.points) {
      if (k === "w") add(r.bracket, 1);
      if (k === "s" && c.area === "outside") { add(r.post, 1); add(s.slope === "eben" ? r.rest : r.restStair, 1); add(r.rosette, 1); }
    }
    for (const j of p.joints) add(j.part === "flex" ? r.flex : j.part === "b90" ? r.b90 : undefined, 1);
    add(r.start, 1);
    add(r.end, 1);
  }
  return { qty, owned, tubeKey: r.tubeKey, needsFinish };
}

/** the configuration with the plan's quantities written into tubes / fittings (no plan → unchanged) */
export function applyPlan(c: Config, cat: Catalog): Config {
  if (!c.plan) return c;
  const d = derive(c, cat), ov = c.plan.override;
  const pick = (k: string) => (ov[k] != null ? ov[k]! : d.qty[k] ?? 0);
  const fittings: Record<string, number> = {};
  for (const [k, v] of Object.entries(c.fittings)) if (!d.owned.has(k)) fittings[k] = v;
  for (const k of d.owned) { if (k === d.tubeKey) continue; const n = pick(k); if (n > 0) fittings[k] = n; }
  const tubes = { ...c.tubes };
  if (d.tubeKey && cat.byKey.has(d.tubeKey)) { const m = pick(d.tubeKey); if (m > 0) tubes[d.tubeKey] = m; else delete tubes[d.tubeKey]; }
  return { ...c, tubes, fittings };
}

/** a quantity typed for a line: plan-owned → plan.override, else the plain rule */
export const ownsKey = (c: Config, cat: Catalog, key: string): boolean => !!c.plan && derive(c, cat).owned.has(key);
