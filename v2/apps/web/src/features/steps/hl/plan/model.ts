// Handlauf-Planer · the drawing of one configuration: the rail as sections (length, slope, points
// along it), the joints between them, the end pieces and the bracket / post types. Stored as
// `plan` in the configuration's state entry (rules.ts stateOf / workOf). Pure.
import { parseDecimal } from "../decimal.js";
import { ADDED_SECTION, FIRST_SECTION, INSIDE, LIMITS, OUTSIDE, defaultPointCount, defaultPointKind } from "./assumptions.js";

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

function section(len: number, slope: Slope, area: Area, old: PointKind[] = []): Section {
  const n = defaultPointCount(len), def = defaultPointKind(out(area), slope);
  return { len, slope, points: Array.from({ length: n }, (_, k) => old[k] ?? def) };
}

/** a fresh staircase id */
export const stairId = (): string => `st${Math.random().toString(36).slice(2, 10)}`;

export function newPlan(area: Area = ""): Plan {
  const e = defaultEnd(area);
  return { side: "l", sections: [section(FIRST_SECTION.len, FIRST_SECTION.slope, area)], joints: [], start: e, end: e, bracket: "", post: "", override: {}, stair: stairId() };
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

/** a typed length (comma or point); not a number or outside the limits → unchanged. A new length gives the default number of points */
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
    return { ...s, points: dir > 0 ? [...s.points, defaultPointKind(out(area), s.slope)] : s.points.slice(0, n) };
  });
}
export function setPoint(p: Plan, i: number, q: number, kind: PointKind, area: Area): Plan {
  if (kind === "s" && !out(area)) return p;
  return editSection(p, i, (s) => ({ ...s, points: s.points.map((k, n) => (n === q ? kind : k)) }));
}
export function addSection(p: Plan, area: Area): Plan {
  if (p.sections.length >= LIMITS.sections.max) return p;
  return { ...p, sections: [...p.sections, section(ADDED_SECTION.len, ADDED_SECTION.slope, area)], joints: [...p.joints, { part: "flex", turn: "g" }] };
}
export function removeSection(p: Plan, i: number): Plan {
  if (p.sections.length <= LIMITS.sections.min) return p;
  return { ...p, sections: p.sections.filter((_, k) => k !== i), joints: p.joints.filter((_, k) => k !== Math.max(0, i - 1)) };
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
