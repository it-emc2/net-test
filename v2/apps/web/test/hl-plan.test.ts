// Handlauf-Planer: the pure rules — points, metres, parts per area, posts only outside, overrides,
// a configuration stored without a drawing stays untouched, the drawing survives store / reopen.
import { describe, expect, it } from "vitest";
import { catalogOf, keyOf, type Catalog, type Product } from "../src/features/steps/hl/catalog.js";
import { defaultPointCount, sectionMetres } from "../src/features/steps/hl/plan/assumptions.js";
import { pickAreaPlanned, removeLinePlanned, resetQty, setQtyPlanned, startPlan } from "../src/features/steps/hl/plan/edit.js";
import { sideGeo } from "../src/features/steps/hl/plan/geometry.js";
import { topGeo } from "../src/features/steps/hl/plan/top-geometry.js";
import { addSection, newPlan, planForArea, planOf, removeSection, setEnd, setJoint, setLen, setPoint, setSlope, stepLen, stepPoints, type Plan } from "../src/features/steps/hl/plan/model.js";
import { endKind, endShape } from "../src/features/steps/hl/plan/end-geometry.js";
import { formatDecimal, parseDecimal } from "../src/features/steps/hl/decimal.js";
import { steppedQty } from "../src/features/steps/hl/Ledger.js";
import { applyPlan, derive } from "../src/features/steps/hl/plan/parts.js";
import { configFields, copyActive, mkConfig, newConfig, tabSummary, pickFinish, pickFitting, pickTube, stateOf, workOf, type Config } from "../src/features/steps/hl/rules.js";
import reference from "./fixtures/hl-konfigurator.json" with { type: "json" };

const cat = catalogOf(reference.products as Product[]);
const key = (c: Catalog, id: string, family?: string) => keyOf(c.entries.find((e) => e.product.productId === id && (!family || e.family === family))!);
const qtyOf = (c: Config, id: string) => Object.entries({ ...c.tubes, ...c.fittings }).filter(([k]) => k.includes(`::${id}::`)).reduce((a, [, v]) => a + v, 0);
/** a configuration with area, tube and plan, derived */
function make(area: "inside" | "outside", tubeId: string, plan: Plan, finish = ""): Config {
  let c = pickAreaPlanned(newConfig(1), area);
  c = { ...c, plan: planForArea(plan, area) };
  c = pickTube(c, key(cat, tubeId));
  if (finish) c = pickFinish(c, finish);
  return applyPlan(c, cat);
}
const P = (sections: [number, Plan["sections"][number]["slope"], string][], joints: Plan["joints"] = []): Plan =>
  ({ ...newPlan(), sections: sections.map(([len, slope, pts]) => ({ len, slope, points: pts.split("") as ("w" | "s" | "x")[] })), joints });

describe("Handlauf-Planer rules", () => {
  it("points: about one per metre, at least two; a new length resets the count, the stepper keeps 2–8", () => {
    expect([0.3, 1, 1.2, 2.4, 3, 6].map(defaultPointCount)).toEqual([2, 2, 3, 4, 4, 7]);
    let p = newPlan();
    expect(p.sections[0]!.points).toEqual(["x", "w", "w", "x"]); // the default Wandabschlussbogen at both ends carries the rail there
    p = setLen(p, 0, "1,2", "inside");
    expect(p.sections[0]!.points).toEqual(["x", "w", "x"]); // first and last point stay first and last
    expect(setLen(p, 0, "7", "inside")).toBe(p); // outside the limits: unchanged
    p = stepPoints(stepPoints(p, 0, -1, "inside"), 0, -1, "inside");
    expect(p.sections[0]!.points).toHaveLength(2);
    p = addSection(p, "outside");
    expect(p.sections[1]).toEqual({ len: 1, slope: "eben", points: ["s", "x"] }); // its outer end meets the wall end piece
    expect(p.joints).toEqual([{ part: "flex", turn: "g" }]);
  });

  it("tube metres: each section rounded up to 0,1 m, summed; Zuschnitt once per section (not for Massivholz)", () => {
    expect([1.21, 2.4, 0.3].map(sectionMetres)).toEqual([1.3, 2.4, 0.3]);
    const c = make("inside", "FF_51", P([[1.21, "auf", "ww"], [2.4, "eben", "ww"]], [{ part: "durch", turn: "g" }]), "Chrom matt");
    expect(c.tubes).toEqual({ [key(cat, "FF_51")]: 3.7 });
    expect(c.fittings[key(cat, "FF_SL01", "Aluminiumrohr 35mm")]).toBe(2);
    const wood = make("inside", "FF_31", P([[2, "auf", "ww"]]), "Chrom matt");
    expect(qtyOf(wood, "FF_SL01")).toBe(0);
    expect(qtyOf(make("inside", "FF_01", P([[2, "auf", "ww"]]), "Chrom matt"), "FF_SL01")).toBe(1); // Stahl
  });

  it("inside: brackets, joints and ends in the finish; without a finish only tube and Zuschnitt", () => {
    const plan = P([[2, "auf", "wwx"], [1, "eben", "ww"], [1, "eben", "ww"]], [{ part: "flex", turn: "g" }, { part: "b90", turn: "l" }]);
    const c = make("inside", "FF_51", plan, "Chrom matt");
    expect(["FF_H04", "FF_F04", "FF_B04", "FF_W04", "FF_SL01"].map((id) => qtyOf(c, id))).toEqual([6, 1, 1, 2, 3]);
    const bare = make("inside", "FF_51", plan);
    expect(derive(bare, cat).needsFinish).toBe(true);
    expect(Object.keys(bare.fittings)).toEqual([key(cat, "FF_SL01", "Aluminiumrohr 35mm")]);
    const sonder = applyPlan({ ...c, plan: { ...c.plan!, start: "FF_S", end: "" } }, cat);
    expect([qtyOf(sonder, "FF_W04"), qtyOf(sonder, "FF_S04")]).toEqual([0, 1]);
  });

  it("outside: posts with Auflage by slope and Rosette for floor posts; bracket / post types; ends", () => {
    const plan = P([[1.2, "eben", "sss"], [2.4, "auf", "wwss"]], [{ part: "flex", turn: "g" }]);
    const c = make("outside", "FF_69", plan);
    expect(["FF_E05", "FF_E22c", "FF_E22d", "FF_E08", "FF_H07", "FF_F07", "FF_W07", "FF_SL01"].map((id) => qtyOf(c, id))).toEqual([5, 3, 2, 5, 2, 1, 2, 2]);
    const side = applyPlan({ ...c, plan: { ...c.plan!, post: "FF_E11", bracket: "FF_E28", start: "FF_KE04B", end: "" } }, cat);
    expect(["FF_E05", "FF_E11", "FF_E08", "FF_H07", "FF_E28", "FF_W07", "FF_KE04B"].map((id) => qtyOf(side, id))).toEqual([0, 5, 0, 0, 2, 0, 1]);
  });

  it("posts only outside: inside a point cannot become a Stütze, and switching to inside turns posts into brackets", () => {
    const p = P([[2, "eben", "sss"]]);
    expect(setPoint(p, 0, 0, "s", "inside")).toBe(p);
    expect(planForArea(p, "inside").sections[0]!.points).toEqual(["w", "w", "w"]);
    const c = pickAreaPlanned({ ...newConfig(1), area: "outside", plan: p }, "inside");
    expect(c.plan!.sections[0]!.points).toEqual(["w", "w", "w"]);
    expect([c.plan!.start, c.plan!.end]).toEqual(["FF_W", "FF_W"]);
  });

  it("overrides: a typed quantity of a plan line stays across plan changes until reset; hand-added fittings stay", () => {
    let c = make("inside", "FF_51", P([[2, "auf", "www"]]), "Chrom matt");
    const h04 = key(cat, "FF_H04"), t04 = key(cat, "FF_T04"), tube = key(cat, "FF_51");
    c = applyPlan(pickFitting(c, t04), cat);
    c = applyPlan(setQtyPlanned(c, cat, "fit", h04, "7"), cat);
    expect(c.fittings[h04]).toBe(7);
    c = applyPlan({ ...c, plan: setPoint(c.plan!, 0, 0, "x", "inside") }, cat);
    expect([c.fittings[h04], c.fittings[t04]]).toEqual([7, 1]);
    c = applyPlan(resetQty(c, h04), cat);
    expect(c.fittings[h04]).toBe(2);
    c = applyPlan(setQtyPlanned(c, cat, "tube", tube, "5"), cat);
    expect(c.tubes[tube]).toBe(5);
    c = applyPlan(removeLinePlanned(c, cat, "fit", h04), cat);
    expect(c.fittings[h04]).toBeUndefined();
    expect(c.plan!.override[h04]).toBe(0);
    c = applyPlan(setQtyPlanned(c, cat, "fit", t04, "3"), cat); // not plan-owned: plain quantity
    expect([c.fittings[t04], c.plan!.override[t04]]).toEqual([3, undefined]);
  });

  it("a product missing from the catalog is skipped", () => {
    const small = catalogOf((reference.products as Product[]).filter((p) => p.productId !== "FF_E08" && p.productId !== "FF_SL01"));
    let c = pickTube(pickAreaPlanned(newConfig(1), "outside"), key(small, "FF_69"));
    c = applyPlan({ ...c, plan: P([[1, "eben", "ss"]]) }, small);
    expect([qtyOf(c, "FF_E05"), qtyOf(c, "FF_E08"), qtyOf(c, "FF_SL01")]).toEqual([2, 0, 0]);
  });

  it("wall-attached end pieces: no Wandhalter at that end for NEW points; stored plans and set points stay (owner 2026-12-08)", () => {
    // the owner's example: innen, A 3,30 m auf + B 1,80 m eben, 90°-Bogen, Wandabschlussbogen at both ends
    let p = newPlan("inside");
    p = setLen(p, 0, "3,3", "inside");
    p = addSection(p, "inside");
    p = setLen(p, 1, "1,8", "inside");
    p = setJoint(p, 0, { part: "b90", turn: "l" });
    expect(p.sections.map((s) => s.points.join(""))).toEqual(["xwwww", "wwx"]); // A's last point is at the joint now: a bracket
    const c = make("inside", "FF_51", p, "Chrom matt");
    expect(["FF_51", "FF_SL01", "FF_H04", "FF_B04", "FF_W04"].map((id) => qtyOf(c, id))).toEqual([5.1, 2, 6, 1, 2]);
    // the same in the other order (sections first, then the lengths)
    let r = addSection(newPlan("inside"), "inside");
    r = setLen(setLen(r, 0, "3,3", "inside"), 1, "1,8", "inside");
    expect(r.sections.map((s) => s.points.join(""))).toEqual(["xwwww", "wwx"]);
    // append: a joint point the user set by hand stays; remove: the point now at the end becomes „frei“
    expect(addSection(setPoint(newPlan("inside"), 0, 3, "w", "inside"), "inside").sections.map((s) => s.points.join(""))).toEqual(["xwww", "wx"]);
    expect(removeSection(p, 1, "inside").sections.map((s) => s.points.join(""))).toEqual(["xwwwx"]);
    expect(removeSection(p, 0, "inside").sections.map((s) => s.points.join(""))).toEqual(["xwx"]);
    const handSet = setPoint(p, 1, 0, "x", "inside"); // B1 set „frei“ by hand… then A removed: B1 is the end, stays „frei“
    expect(removeSection(handSet, 0, "inside").sections[0]!.points.join("")).toBe("xwx");
    const handW = setPoint(p, 0, 4, "x", "inside"); // A5 (joint) set „frei“ by hand, B removed: A5 is the end → stays „frei“
    expect(removeSection(handW, 1, "inside").sections[0]!.points.join("")).toBe("xwwwx");
    // a section removed in the middle changes no end
    const three = addSection(p, "inside");
    expect(removeSection(three, 1, "inside").sections.map((s) => s.points.join(""))).toEqual(["xwwww", "wx"]);
    // outside: the joint point takes the outside default of its section (level → Stütze)
    const o2 = addSection(setSlope(newPlan("outside"), 0, "eben"), "outside");
    expect(o2.sections.map((s) => s.points.join(""))).toEqual(["xwws", "sx"]);
    // a stored plan is read as it is — its brackets at the ends stay
    const stored = { ...p, sections: [{ len: 3.3, slope: "auf", points: ["w", "w", "w", "w", "w"] }, { len: 1.8, slope: "eben", points: ["w", "w", "w"] }] };
    expect(planOf(JSON.parse(JSON.stringify(stored)))!.sections.map((s) => s.points.join(""))).toEqual(["wwwww", "www"]);
    // Wandanschluss gerade / schräg are wall ends too (outside)
    const o = setEnd(setEnd(newPlan("outside"), "start", "FF_A06", "outside"), "end", "FF_S0001", "outside");
    expect(o.sections[0]!.points).toEqual(["x", "w", "w", "x"]);
    // switching the end piece: the outer point follows only while it has the old end piece's default…
    let q = setEnd(newPlan("inside"), "end", "FF_S", "inside");
    expect(q.sections[0]!.points).toEqual(["x", "w", "w", "w"]); // Sonderabschluss: free end → a Wandhalter
    q = setEnd(q, "end", "FF_W", "inside");
    expect(q.sections[0]!.points).toEqual(["x", "w", "w", "x"]);
    q = setEnd(q, "start", "", "inside"); // „ohne“: the bare end needs its bracket
    expect(q.sections[0]!.points).toEqual(["w", "w", "w", "x"]);
    // …a point the user set otherwise is kept
    const set = setPoint(newPlan("inside"), 0, 3, "w", "inside");
    expect(setEnd(set, "end", "FF_S", "inside").sections[0]!.points).toEqual(["x", "w", "w", "w"]);
    expect(setEnd(setEnd(set, "end", "FF_S", "inside"), "end", "FF_W", "inside").sections[0]!.points).toEqual(["x", "w", "w", "x"]); // (then it is the default again)
    const kept = setPoint(setEnd(newPlan("inside"), "end", "FF_S", "inside"), 0, 3, "x", "inside");
    expect(setEnd(kept, "end", "", "inside").sections[0]!.points).toEqual(["x", "w", "w", "x"]); // set „frei“ by hand at a free end: stays
    // more or fewer points: added and taken away before the last one
    expect(stepPoints(newPlan("inside"), 0, 1, "inside").sections[0]!.points).toEqual(["x", "w", "w", "w", "x"]);
    expect(stepPoints(newPlan("inside"), 0, -1, "inside").sections[0]!.points).toEqual(["x", "w", "x"]);
  });

  it("a configuration stored without a drawing opens and stays as stored", () => {
    const hl = { hlConfigurator: { state: [{ name: "Alt", area: "inside", tubeTab: "Stahlrohr 35mm", finish: "Chrom matt", tubes: { [key(cat, "FF_06")]: 3.85 }, fittings: { [key(cat, "FF_H04")]: 2 }, sonderprodukte: [] }] } };
    const w = workOf(hl);
    expect(w.configs[0]!.plan).toBeUndefined();
    expect(applyPlan(w.configs[0]!, cat)).toBe(w.configs[0]);
    expect(stateOf(w.configs)).toEqual(hl.hlConfigurator.state);
    const planned = applyPlan(startPlan(w.configs[0]!), cat);
    expect(planned.plan).toBeDefined();
    expect(planned.fittings[key(cat, "FF_H04")]).toBe(2); // from then on derived (4 points, both outer ones beside a Wandabschlussbogen)
  });

  it("new configurations start with a drawing; stateOf / workOf keep it", () => {
    expect(workOf({}).configs[0]!.plan).toEqual({ ...newPlan(), stair: expect.stringMatching(/^st/) });
    expect(mkConfig(2).plan).toBeUndefined();
    const c = make("outside", "FF_69", P([[1.2, "eben", "sxs"], [2, "ab", "ww"]], [{ part: "b90", turn: "r" }]));
    const stored = configFields({}, [c], cat, true);
    const back = workOf(stored).configs[0]!;
    expect(back.plan).toEqual(c.plan);
    expect([back.tubes, back.fittings]).toEqual([c.tubes, c.fittings]);
    expect(Object.keys((stored.hlConfigurator as { state: object[] }).state[0]!).sort()).toEqual(["area", "finish", "fittings", "name", "plan", "sonderprodukte", "tubeTab", "tubes"]);
  });

  it("drawings: the viewBox holds every label and point, also for long turning runs", () => {
    let p = P([[6, "auf", "wwwwwww"], [6, "auf", "wwwwwww"], [0.3, "eben", "ss"], [6, "ab", "ww"], [6, "eben", "ww"]], [{ part: "flex", turn: "l" }, { part: "b90", turn: "l" }, { part: "flex", turn: "l" }, { part: "durch", turn: "r" }]);
    p = setJoint(p, 0, { turn: "r" });
    const side = sideGeo(p), top = topGeo(p, [{ name: "Handläufe 2", plan: { ...p, side: "r" } }]);
    for (const g of [side, top] as { viewBox: string; sections: { label: { x: number; y: number }; points: { px: number; py: number }[] }[] }[]) {
      const [x, y, w, h] = g.viewBox.split(" ").map(Number) as [number, number, number, number];
      for (const q of g.sections.flatMap((s) => s.points)) { expect(q.px).toBeGreaterThanOrEqual(x); expect(q.px).toBeLessThanOrEqual(x + w); expect(q.py).toBeGreaterThanOrEqual(y); expect(q.py).toBeLessThanOrEqual(y + h); }
      for (const s of g.sections) { expect(s.label.y - 12).toBeGreaterThanOrEqual(y); expect(s.label.x).toBeLessThanOrEqual(x + w); }
    }
  });

  it("side view: a narrow section shows only its letter; joint labels never touch section labels or each other", () => {
    const g = sideGeo(P([[6, "auf", "ww"], [0.3, "eben", "ww"], [0.3, "eben", "ww"], [6, "eben", "ww"]], [{ part: "flex", turn: "g" }, { part: "b90", turn: "g" }, { part: "flex", turn: "g" }]));
    expect(g.sections.map((s) => s.label.text)).toEqual(["A · 6,00 m", "B", "C", "D · 6,00 m"]);
    const box = (l: { x: number; y: number; text: string }, per: number) => [l.x - (l.text.length * per) / 2, l.x + (l.text.length * per) / 2, l.y - 10, l.y + 2];
    const boxes = [...g.sections.map((s) => box(s.label, 6.6)), ...g.joints.flatMap((j) => (j.label ? [box(j.label, 6)] : []))];
    for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) {
      const [A, B] = [boxes[a]!, boxes[b]!];
      expect(A[0]! < B[1]! && B[0]! < A[1]! && A[2]! < B[3]! && B[2]! < A[3]!).toBe(false);
    }
    expect(g.joints.every((j) => j.title)).toBe(true);
  });

  it("top view: point labels are hidden where another leg is close (U-turn), and the other rail of the stairs is a ghost", () => {
    // U-turn with the rail on the inner side: the two rails run 0,1 m apart, their wall sides face each other
    const u = P([[3, "auf", "wwww"], [1, "eben", "ww"], [3, "auf", "wwww"]], [{ part: "b90", turn: "l" }, { part: "b90", turn: "l" }]);
    const g = topGeo(u);
    expect(g.sections[0]!.points.some((q) => q.label)).toBe(false);
    expect(g.sections[2]!.points.some((q) => q.label)).toBe(false);
    const wide = topGeo(P([[3, "auf", "wwww"]]));
    expect(wide.sections[0]!.points.every((q) => q.label)).toBe(true);
    const ghosted = topGeo(P([[3, "auf", "www"]]), [{ name: "Rechts", plan: { ...P([[3, "auf", "www"]]), side: "r" } }]);
    expect(ghosted.ghosts.map((x) => [x.name, x.rails.length])).toEqual([["Rechts", 1]]);
    expect(ghosted.ghosts[0]!.rails[0]!.y1).not.toBe(ghosted.sections[0]!.rail.y1); // the other side of the same stairs
  });

  it("several rails: „Duplizieren“ makes a new staircase, „Gegenseite“ the other side of the same one; tabs say which is which", () => {
    let w = { configs: [make("inside", "FF_51", P([[2.5, "auf", "www"], [2.6, "eben", "ww"]], [{ part: "flex", turn: "l" }]), "Chrom matt")], activeId: "hlc1", counter: 1 };
    w = copyActive(w, true);
    const [a, b] = w.configs as [Config, Config];
    expect([w.activeId, b.name, b.plan!.side, b.plan!.stair, b.plan!.joints[0]!.turn]).toEqual(["hlc2", "Handläufe 2", "r", a.plan!.stair, "l"]);
    expect(a.plan!.stair).toBeTruthy();
    expect([b.tubes, b.fittings]).toEqual([a.tubes, a.fittings]);
    w = copyActive(w, false);
    const c = w.configs[2]!;
    expect([w.activeId, c.name, c.plan!.side]).toEqual(["hlc3", "Handläufe 3", "r"]);
    expect(c.plan!.stair).not.toBe(b.plan!.stair);
    expect(w.configs.map(tabSummary)).toEqual(["Innen · links · 5,10 m", "Innen · rechts · 5,10 m", "Innen · rechts · 5,10 m"]);
    expect(newConfig(4).plan!.stair).not.toBe(newConfig(5).plan!.stair);
    expect(tabSummary(mkConfig(1, { area: "outside" }))).toBe("Außen");
  });
});

describe("Handlauf-Planer drawings (iPad polish)", () => {
  const vb = (v: string) => { const [x, y, w, h] = v.split(" ").map(Number) as [number, number, number, number]; return { x0: x, y0: y, x1: x + w, y1: y + h, h }; };
  const ov = (a: number[], b: number[]) => a[0]! < b[1]! && b[0]! < a[1]! && a[2]! < b[3]! && b[2]! < a[3]!;
  const box = (l: { x: number; y: number; text: string }) => [l.x - l.text.length * 3, l.x + l.text.length * 3, l.y - 9, l.y + 2];

  it("side view: A 3,3 m auf + 90°-Bogen + B 1,8 m eben — point labels short, none overlap, none clipped", () => {
    const g = sideGeo(P([[3.3, "auf", "www"], [1.8, "eben", "ww"]], [{ part: "b90", turn: "l" }]));
    const labels = g.sections.flatMap((s) => s.points).flatMap((q) => (q.label ? [q.label] : []));
    expect(labels.map((l) => l.text)).toEqual(["WH", "WH", "WH", "WH", "WH"].slice(0, labels.length));
    for (let a = 0; a < labels.length; a++) for (let b = a + 1; b < labels.length; b++) expect(ov(box(labels[a]!), box(labels[b]!))).toBe(false);
    const v = vb(g.viewBox);
    for (const l of labels) { expect(box(l)[0]).toBeGreaterThanOrEqual(v.x0); expect(box(l)[1]).toBeLessThanOrEqual(v.x1); expect(l.y + 3).toBeLessThanOrEqual(v.y1); }
  });

  it("side view: with room everywhere all point labels are full names, and fit the viewBox", () => {
    const g = sideGeo(P([[4, "eben", "ws"]]));
    const labels = g.sections[0]!.points.map((q) => q.label!);
    expect(labels.map((l) => l.text)).toEqual(["Wandhalter", "Stütze"]);
    const v = vb(g.viewBox);
    for (const l of labels) { expect(box(l)[0]).toBeGreaterThanOrEqual(v.x0); expect(box(l)[1]).toBeLessThanOrEqual(v.x1); }
  });

  it("side view: two short labels that still overlap — the later one is left out", () => {
    const g = sideGeo(P([[0.3, "eben", "wwwwwwww"]]));
    const labels = g.sections[0]!.points.flatMap((q) => (q.label ? [q.label] : []));
    expect(labels.length).toBeGreaterThan(0);
    expect(labels.length).toBeLessThan(8);
    expect(g.sections[0]!.points[0]!.label).not.toBeNull();
  });

  it("top view: points stay ≥ 22 units from a turned joint, a straight joint keeps the normal inset", () => {
    const g = topGeo(P([[3.3, "auf", "www"], [1.8, "eben", "ww"]], [{ part: "b90", turn: "l" }]));
    const corner = [g.sections[0]!.rail.x2, g.sections[0]!.rail.y2];
    const d = (q: { px: number; py: number }) => Math.hypot(q.px - corner[0]!, q.py - corner[1]!);
    expect(d(g.sections[0]!.points.at(-1)!)).toBeGreaterThanOrEqual(22 - 1e-6);
    expect(d(g.sections[1]!.points[0]!)).toBeGreaterThanOrEqual(22 - 1e-6);
    const straight = topGeo(P([[3, "auf", "ww"], [3, "eben", "ww"]], [{ part: "flex", turn: "g" }]));
    const c2 = straight.sections[0]!.rail;
    expect(Math.hypot(straight.sections[0]!.points[1]!.px - c2.x2, straight.sections[0]!.points[1]!.py - c2.y2)).toBeCloseTo(16, 5);
  });

  it("top view: the viewBox hugs the content (12 units around), no empty band above or below", () => {
    const g = topGeo(P([[3, "eben", "www"]]));
    const v = vb(g.viewBox);
    const tops = [g.sections[0]!.label.y - 12, ...g.sections[0]!.points.flatMap((q) => [q.py - 15, ...(q.label ? [q.py + q.on[1] * 26 - 7] : [])])];
    const bottoms = [g.sections[0]!.label.y + 4, ...g.sections[0]!.points.map((q) => q.py + 15)];
    expect(v.y0).toBeGreaterThanOrEqual(Math.min(...tops) - 12 - 1);
    expect(v.y1).toBeGreaterThanOrEqual(Math.max(...bottoms));
    expect(v.y1).toBeLessThanOrEqual(Math.max(...bottoms) + 12 + 1);
    expect(v.h).toBeLessThan(190); // before: ~212 (a fixed 0,55 m margin above and below)
  });
});

describe("Handlauf-Planer fields and end pieces (iPad polish 2)", () => {
  it("decimal: comma and point are both taken, anything else is refused", () => {
    expect(["3,5", "3.5", " 2 ", "0,3", ",5", "6."].map(parseDecimal)).toEqual([3.5, 3.5, 2, 0.3, 0.5, 6]);
    expect(["", "abc", "1,2,3", "1.2.3", "-1", "3 m", "1e2"].map(parseDecimal)).toEqual([null, null, null, null, null, null, null]);
    expect([3.5, 4, 0.30000000000000004, 3.85].map(formatDecimal)).toEqual(["3,5", "4", "0,3", "3,85"]);
  });

  it("length: typed with a comma or a point, stepped by 0,1 m inside the limits", () => {
    let p = newPlan();
    expect(setLen(p, 0, "2.5", "inside").sections[0]!.len).toBe(2.5);
    expect(setLen(p, 0, "2,5", "inside").sections[0]!.len).toBe(2.5);
    expect(setLen(p, 0, "zwei", "inside")).toBe(p);
    p = stepLen(p, 0, 1, "inside");
    expect(p.sections[0]!.len).toBe(3.1);
    p = setLen(p, 0, "6", "inside");
    expect(stepLen(p, 0, 1, "inside")).toBe(p);
    p = setLen(p, 0, "0,3", "inside");
    expect(stepLen(p, 0, -1, "inside")).toBe(p);
  });

  it("position list stepper: 0,1 m for the tube, 1 for a fitting, never below one step", () => {
    expect([steppedQty({ kind: "tube", qty: 3.3 }, 1), steppedQty({ kind: "tube", qty: 3.3 }, -1), steppedQty({ kind: "tube", qty: 0.1 }, -1)]).toEqual([3.4, 3.2, 0.1]);
    expect([steppedQty({ kind: "fit", qty: 4 }, 1), steppedQty({ kind: "fit", qty: 1 }, -1), steppedQty({ kind: "fit", qty: 0 }, 1)]).toEqual([5, 1, 1]);
  });

  it("end pieces: each stored value has its drawing", () => {
    expect(["FF_W", "FF_W07", "FF_A06", "FF_S0001", "FF_S", "FF_S07", "FF_KFS12", "FF_KE04B", "", "FF_X"].map(endKind))
      .toEqual(["wall-bend", "wall-bend", "wall-straight", "wall-angled", "special", "special", "cap", "ball", "none", "none"]);
  });

  const vb = (v: string) => { const [x, y, w, h] = v.split(" ").map(Number) as [number, number, number, number]; return { x0: x, y0: y, x1: x + w, y1: y + h }; };
  const inside = (v: ReturnType<typeof vb>, pts: [number, number][]) => pts.every(([x, y]) => x >= v.x0 && x <= v.x1 && y >= v.y0 && y <= v.y1);
  const ENDS = ["FF_W", "FF_W07", "FF_A06", "FF_S0001", "FF_S07", "FF_KFS12", "FF_KE04B", ""];

  it.each(ENDS)("end piece %s: Anfang and Ende are mirror images and lie inside both drawings", (end) => {
    for (const plan of [P([[3, "eben", "www"]]), P([[3.3, "auf", "www"], [1.8, "eben", "ww"]], [{ part: "b90", turn: "l" }]), P([[2, "ab", "ww"], [2, "eben", "ww"]], [{ part: "flex", turn: "r" }])]) {
      const p = { ...plan, start: end, end };
      for (const g of [topGeo(p), sideGeo(p)]) {
        const v = vb(g.viewBox);
        for (const e of g.ends) expect(inside(v, e.extent)).toBe(true);
      }
    }
    // a straight level run: the end is the start mirrored about the middle of the rail
    const top = topGeo({ ...P([[3, "eben", "www"]]), start: end, end }), r = top.sections[0]!.rail, mid = (r.x1 + r.x2) / 2;
    const [a, b] = top.ends;
    const mirror = (pts: [number, number][]) => pts.map(([x, y]) => [Math.round((2 * mid - x) * 1000) / 1000, Math.round(y * 1000) / 1000]).sort().join(" ");
    const plain = (pts: [number, number][]) => pts.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]).sort().join(" ");
    expect(plain(b.extent)).toBe(mirror(a.extent));
    expect([a.kind, !!a.fix, !!a.cap, !!a.ball]).toEqual([b.kind, !!b.fix, !!b.cap, !!b.ball]);
  });

  it("wall ends are fixed at the wall; the Sonderabschluss ends straight and free with only an angled cap", () => {
    const wall = endShape("FF_W", [100, 50], [1, 0], [0, -1], { half: 3.5, wall: 13, bend: true });
    expect(wall.fix).toEqual([113, 37]); // on the wall line, 13 beyond the end
    expect(wall.rail).toMatch(/^M100 50 Q/);
    for (const v of ["FF_A06", "FF_S0001"]) { const e = endShape(v, [100, 50], [1, 0], [0, -1], { half: 3.5, wall: 13, bend: true }); expect([e.fix, !!e.plate]).toEqual([[109, 50], true]); }
    const sonder = endShape("FF_S07", [100, 50], [1, 0], [0, -1], { half: 3.5, wall: 13, bend: true });
    expect([sonder.rail, sonder.fix, sonder.plate]).toEqual(["", null, null]); // the rail is neither bent nor extended
    const xs = sonder.cap.split(" ").map((q) => Number(q.split(",")[0]));
    expect(Math.max(...xs) - 100).toBeLessThanOrEqual(7); // a small cap
    expect(new Set(xs.slice(1, 3)).size).toBe(2); // its face is cut at an angle
    const none = endShape("", [100, 50], [1, 0], [0, -1], { half: 3.5, wall: 13, bend: true });
    expect([none.rail, none.cap, none.ball, none.fix]).toEqual(["", "", null, null]);
    expect(endShape("FF_KE04B", [100, 50], [1, 0], [0, -1], { half: 3.5, wall: 13, bend: true }).ball).toBeTruthy();
  });
});

