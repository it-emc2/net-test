// Handlauf-Planer · the drawing of one configuration: the rail as sections (length, slope, points
// along it), the joints between them, the end pieces and the bracket / post types. Stored as
// `plan` in the configuration's state entry (rules.ts stateOf / workOf). Pure.
import { parseDecimal } from "./decimal.js";
import { ADDED_SECTION, FIRST_SECTION, INSIDE, LIMITS, OUTSIDE, defaultPointCount, endPointKind } from "./assumptions.js";
import { endKind, isWallEnd } from "./end-geometry.js";

export type Slope = "auf" | "ab" | "eben";
/** Wandhalter, Stütze, frei */
export type PointKind = "w" | "s" | "x";
export interface Section { len: number; slope: Slope; points: PointKind[] }
export interface Joint { part: "flex" | "b90" | "durch"; turn: "l" | "g" | "r" }
export interface Plan {
  side: "l" | "r";
  sections: Section[];
  /** joints[i] connects sections[i] and sections[i+1] */
  joints: Joint[];
  /** end piece at the start / end: outside a product id, inside a family code of INSIDE.ends; "" = none */
  start: string;
  end: string;
  /** outside: product id of the Wandhalter type, "" = default */
  bracket: string;
  /** outside: product id of the Stütze type, "" = default */
  post: string;
  /** entry key → quantity typed by the user for a line the plan owns */
  override: Record<string, number>;
  /** the staircase this rail belongs to: rails of one staircase (e.g. left and right) share the id */
  stair?: string;
}
type Area = "" | "inside" | "outside";

export const SECTION_LETTERS = "ABCDE";
export const KIND_NAME: Record<PointKind, string> = { w: "Wandhalter", s: "Stütze", x: "frei" };
export const KIND_SHORT: Record<PointKind, string> = { w: "WH", s: "St", x: "" };
export const pointName = (i: number, q: number) => `${SECTION_LETTERS[i] ?? "?"}${q + 1}`;
export const defaultEnd = (area: Area) => (area === "outside" ? OUTSIDE.defaultEnd : INSIDE.defaultEnd);
const out = (area: Area) => area === "outside";

/** the rail's outer ends: is the end piece at the start / at the end attached to the wall? */
export const wallEnds = (p: Pick<Plan, "start" | "end">) => ({ first: isWallEnd(endKind(p.start)), last: isWallEnd(endKind(p.end)) });
type Edges = { first?: boolean; last?: boolean };

/** n points from the old ones: the first and the last point stay first and last, the ones between keep
 *  their place; a NEW point gets the default kind — „frei“ at an outer end next to a wall-attached end piece */
function resize(old: readonly PointKind[], n: number, slope: Slope, area: Area, edges: Edges = {}): PointKind[] {
  return Array.from({ length: n }, (_, k) => {
    const last = k === n - 1;
    const kept = !old.length ? undefined : k === 0 ? old[0] : last ? old[old.length - 1] : k < old.length - 1 ? old[k] : undefined;
    return kept ?? endPointKind(out(area), slope, (k === 0 && !!edges.first) || (last && !!edges.last));
  });
}
function section(len: number, slope: Slope, area: Area, old: PointKind[] = [], edges: Edges = {}): Section {
  return { len, slope, points: resize(old, defaultPointCount(len), slope, area, edges) };
}

/** a fresh staircase id */
export const stairId = (): string => `st${Math.random().toString(36).slice(2, 10)}`;

export function newPlan(area: Area = ""): Plan {
  const e = defaultEnd(area), w = wallEnds({ start: e, end: e });
  return { side: "l", sections: [section(FIRST_SECTION.len, FIRST_SECTION.slope, area, [], w)], joints: [], start: e, end: e, bracket: "", post: "", override: {}, stair: stairId() };
}

/** total length of the rail in metres (as drawn, not rounded) */
export const planLength = (p: Plan): number => p.sections.reduce((a, s) => a + s.len, 0);

/** a copy of the drawing: „Duplizieren“ → a new staircase; „Gegenseite“ → the other side of the SAME staircase
 *  (same sections and turns, side flipped, same stair id). The source gets a stair id if it had none. */
export function copyPlan(p: Plan, opposite: boolean): { source: Plan; copy: Plan } {
  const source = p.stair ? p : { ...p, stair: stairId() };
  const copy: Plan = { ...source, sections: source.sections.map((s) => ({ ...s, points: [...s.points] })), joints: source.joints.map((j) => ({ ...j })), override: { ...source.override } };
  return opposite ? { source, copy: { ...copy, side: source.side === "l" ? "r" : "l" } } : { source: p, copy: { ...copy, stair: stairId() } };
}

/** a different area: no posts inside, end pieces of the other area reset to the default */
export function planForArea(p: Plan, area: Area): Plan {
  const ok = (v: string) => v === "" || (out(area) ? (OUTSIDE.ends as readonly string[]).includes(v) : v in INSIDE.ends);
  return {
    ...p, override: {},
    sections: p.sections.map((s) => ({ ...s, points: out(area) ? s.points : s.points.map((k) => (k === "s" ? "w" : k)) })),
    start: ok(p.start) ? p.start : defaultEnd(area), end: ok(p.end) ? p.end : defaultEnd(area),
  };
}

const round1 = (v: number) => Math.round(v * 10) / 10;
const editSection = (p: Plan, i: number, fn: (s: Section) => Section): Plan => ({ ...p, sections: p.sections.map((s, k) => (k === i ? fn(s) : s)) });

/** a typed length (comma or point); not a number or outside the limits → unchanged. A new length gives the
 *  default number of points; the section's first and last point stay (so an end next to a wall-attached end piece stays „frei“) */
export function setLen(p: Plan, i: number, raw: string, area: Area): Plan {
  const typed = parseDecimal(raw);
  if (typed == null) return p;
  const v = round1(typed);
  if (!(v >= LIMITS.len.min && v <= LIMITS.len.max)) return p;
  return editSection(p, i, (s) => (s.len === v ? s : section(v, s.slope, area, s.points)));
}
/** the length stepper: one step (LIMITS.len.step) shorter or longer, kept inside the limits */
export function stepLen(p: Plan, i: number, dir: 1 | -1, area: Area): Plan {
  const s = p.sections[i];
  if (!s) return p;
  const v = Math.min(LIMITS.len.max, Math.max(LIMITS.len.min, round1(s.len + dir * LIMITS.len.step)));
  return v === s.len ? p : setLen(p, i, String(v), area);
}
export const setSlope = (p: Plan, i: number, slope: Slope): Plan => editSection(p, i, (s) => ({ ...s, slope }));
export function stepPoints(p: Plan, i: number, dir: 1 | -1, area: Area): Plan {
  return editSection(p, i, (s) => {
    const n = s.points.length + dir;
    if (n < LIMITS.points.min || n > LIMITS.points.max) return s;
    return { ...s, points: resize(s.points, n, s.slope, area) }; // added / taken away before the last point
  });
}
export function setPoint(p: Plan, i: number, q: number, kind: PointKind, area: Area): Plan {
  if (kind === "s" && !out(area)) return p;
  return editSection(p, i, (s) => ({ ...s, points: s.points.map((k, n) => (n === q ? kind : k)) }));
}
export function addSection(p: Plan, area: Area): Plan {
  if (p.sections.length >= LIMITS.sections.max) return p;
  const w = wallEnds(p), i = p.sections.length - 1;
  // the old last point is now at the joint: from the end's default to a normal point (one set by hand stays)
  const joined = retarget(p, i, "last", area, w.last, false);
  return { ...joined, sections: [...joined.sections, section(ADDED_SECTION.len, ADDED_SECTION.slope, area, [], { last: w.last })], joints: [...p.joints, { part: "flex", turn: "g" }] };
}
/** the first / last point of section i moves to or from an outer end of the rail: it changes only while it
 *  still holds the default of where it was (beside a wall end „frei“, elsewhere defaultPointKind) */
function retarget(p: Plan, i: number, which: "first" | "last", area: Area, wallBefore: boolean, wallAfter: boolean): Plan {
  const s = p.sections[i];
  if (!s) return p;
  const q = which === "first" ? 0 : s.points.length - 1;
  const was = endPointKind(out(area), s.slope, wallBefore), now = endPointKind(out(area), s.slope, wallAfter);
  return s.points[q] === was && was !== now ? editSection(p, i, (x) => ({ ...x, points: x.points.map((k, n) => (n === q ? now : k)) })) : p;
}
/** a new end piece at the start or the end. The outermost point follows it only while it still has the
 *  kind the old end piece gives a new point there; a point set otherwise is kept (see endPointKind) */
export function setEnd(p: Plan, which: "start" | "end", value: string, area: Area): Plan {
  if (p[which] === value) return p;
  const i = which === "start" ? 0 : p.sections.length - 1;
  return retarget({ ...p, [which]: value }, i, which === "start" ? "first" : "last", area, isWallEnd(endKind(p[which])), isWallEnd(endKind(value)));
}
export function removeSection(p: Plan, i: number, area: Area): Plan {
  if (p.sections.length <= LIMITS.sections.min) return p;
  const w = wallEnds(p), last = p.sections.length - 1;
  const next: Plan = { ...p, sections: p.sections.filter((_, k) => k !== i), joints: p.joints.filter((_, k) => k !== Math.max(0, i - 1)) };
  // the point that is now at the rail's end takes the end's default (only while it holds a normal default)
  if (i === 0) return retarget(next, 0, "first", area, false, w.first);
  if (i === last) return retarget(next, next.sections.length - 1, "last", area, false, w.last);
  return next;
}
export const setJoint = (p: Plan, i: number, j: Partial<Joint>): Plan => ({ ...p, joints: p.joints.map((x, k) => (k === i ? { ...x, ...j } : x)) });
export const setOverride = (p: Plan, key: string, qty: number): Plan => ({ ...p, override: { ...p.override, [key]: qty } });
export function clearOverride(p: Plan, key: string): Plan {
  const override = { ...p.override };
  delete override[key];
  return { ...p, override };
}

/** a plan read from the stored state (anything malformed → undefined, the config then opens without plan) */
export function planOf(v: unknown): Plan | undefined {
  const p = v as Plan | undefined;
  if (!p || typeof p !== "object" || !Array.isArray(p.sections) || !p.sections.length) return undefined;
  const sections = p.sections.map((s) => ({ len: Number(s?.len) || 1, slope: (["auf", "ab", "eben"].includes(s?.slope) ? s.slope : "eben") as Slope, points: Array.isArray(s?.points) && s.points.length >= 2 ? s.points.map((k) => (k === "s" || k === "x" ? k : "w")) as PointKind[] : ["w", "w"] as PointKind[] }));
  const joints = sections.slice(1).map((_, k) => ({ part: p.joints?.[k]?.part ?? "flex", turn: p.joints?.[k]?.turn ?? "g" }) as Joint);
  return { side: p.side === "r" ? "r" : "l", sections, joints, start: String(p.start ?? ""), end: String(p.end ?? ""), bracket: String(p.bracket ?? ""), post: String(p.post ?? ""), override: { ...(p.override ?? {}) }, ...(p.stair ? { stair: String(p.stair) } : {}) };
}
