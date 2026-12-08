// Handlauf-Planer · the geometry of the two drawings (top view: top-geometry.ts) (ported from the approved mock
// handlauf-mock4.html, sideView / topView). Pure: numbers in SVG units, no React, no DOM.
//  - side view ("Seitenansicht, abgewickelt"): the sections one after another, stairs as steps,
//    rail 58 units above the nosing line, points spread along each section
//  - top view ("Draufsicht"): the run turns left / right at the joints, the rail on the hand side,
//    the wall beside it where there are wall brackets, an arrow pointing up the stairs
//  - the viewBox is grown to everything drawn (labels included), so nothing is ever cut off
//  - labels never overlap: a section label too wide for its section shows only the letter; a joint
//    label that would touch a section label or another joint label is left out (the joint keeps its
//    <title> and colour); in the top view the short point labels sit on the wall side only and are
//    hidden where another leg's rail is closer than ~40 units
//  - top view "ghosts": the other rails of the same staircase (plan.stair), drawn faint from their OWN
//    sections and side — lengths are not synced between them (kept simple on purpose)
import type { Plan, PointKind } from "./model.js";
import { SECTION_LETTERS } from "./model.js";
import { dir, endShape, type EndShape } from "./end-geometry.js";

export type Pt = [number, number];
export interface Seg { x1: number; y1: number; x2: number; y2: number }
export interface Label { x: number; y: number; text: string }
export interface SidePoint { i: number; q: number; kind: PointKind; px: number; py: number; gy: number; label: Label | null }
export interface TopPoint { i: number; q: number; kind: PointKind; px: number; py: number; on: Pt; label: boolean }
export interface Marker { x: number; y: number; kind: "flex" | "b90" }
export type Box = [number, number, number, number];
export const boxOf = (l: Label, per = 6.6, h = 12): Box => [...span(l, per), l.y - h + 2, l.y + 2] as Box;
export const hits = (a: Box, b: Box) => a[0] < b[1] + 2 && b[0] < a[1] + 2 && a[2] < b[3] + 2 && b[2] < a[3] + 2;
export function distSeg(q: Pt, s: Seg): number {
  const vx = s.x2 - s.x1, vy = s.y2 - s.y1, l2 = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((q[0] - s.x1) * vx + (q[1] - s.y1) * vy) / l2));
  return Math.hypot(q[0] - (s.x1 + t * vx), q[1] - (s.y1 + t * vy));
}

export const VIEW_W = 660;
export const de = (v: number, d: number) => v.toFixed(d).replace(".", ",");
export const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
export const mul = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k];

/** viewBox around everything drawn: at least 660 wide, starting at 0 / 0 unless something lies left / above */
export function viewBox(xs: number[], ys: number[], minH: number): string {
  const x0 = Math.min(0, ...xs), y0 = Math.min(0, ...ys), x1 = Math.max(VIEW_W, ...xs), y1 = Math.max(minH, ...ys);
  return `${Math.floor(x0)} ${Math.floor(y0)} ${Math.ceil(x1 - x0)} ${Math.ceil(y1 - y0)}`;
}
/** viewBox hugging the content with `pad` around it vertically; horizontally at least 0…660 */
export function hugBox(xs: number[], ys: number[], pad = 12): string {
  const x0 = Math.min(0, Math.min(...xs) - pad), x1 = Math.max(VIEW_W, Math.max(...xs) + pad), y0 = Math.min(...ys) - pad, y1 = Math.max(...ys) + pad;
  return `${Math.floor(x0)} ${Math.floor(y0)} ${Math.ceil(x1 - x0)} ${Math.ceil(y1 - y0)}`;
}
/** horizontal extent of a centred label (≈ 6.6 units per character at 12 px) */
export const span = (l: Label, per = 6.6): [number, number] => [l.x - (l.text.length * per) / 2, l.x + (l.text.length * per) / 2];

const PT = 6; // units per character of an 11 px point label
const NAME: Record<PointKind, string> = { w: "Wandhalter", s: "Stütze", x: "" }, SHORT: Record<PointKind, string> = { w: "WH", s: "St", x: "" };
/** point labels of the side view: full names only if no two of them would overlap anywhere in the drawing
 *  (also across joints), else all short; a short label that still overlaps an earlier one is left out */
function pointLabels(pts: SidePoint[]): void {
  const at = (q: SidePoint, text: string): Label => ({ x: q.px, y: q.kind === "s" ? q.gy + 14 : q.py + 36, text });
  const shown = pts.filter((q) => q.kind !== "x");
  const full = shown.map((q) => boxOf(at(q, NAME[q.kind]), PT, 10));
  const useFull = !full.some((a, k) => full.some((b, n) => n > k && hits(a, b)));
  const taken: Box[] = [];
  for (const q of shown) {
    const l = at(q, (useFull ? NAME : SHORT)[q.kind]), b = boxOf(l, PT, 10);
    if (useFull || !taken.some((t) => hits(t, b))) { q.label = l; taken.push(b); }
  }
}

export interface SideGeo { viewBox: string; sections: { fill: string; edge: string; rail: Seg; label: Label; points: SidePoint[] }[]; joints: (Marker & { title: string; label: Label | null })[]; ends: EndShape[] }
export function sideGeo(p: Plan): SideGeo {
  const K = 0.55, H = 58;
  let tot = 0, y = 0, miny = 0, maxy = 0;
  for (const s of p.sections) { tot += s.len; y += s.slope === "auf" ? -s.len * K : s.slope === "ab" ? s.len * K : 0; miny = Math.min(miny, y); maxy = Math.max(maxy, y); }
  const sc = Math.min(130, 580 / tot, 150 / Math.max(maxy - miny, 0.01)), x0 = (VIEW_W - tot * sc) / 2, g0 = H + 34 - miny * sc, base = g0 + maxy * sc + 24;
  const out: SideGeo = { viewBox: "", sections: [], joints: [], ends: [] }, xs: number[] = [], ys: number[] = [base + 4];
  let cx = x0, cy = g0;
  p.sections.forEach((s, i) => {
    const w = s.len * sc, dy = (s.slope === "auf" ? -1 : s.slope === "ab" ? 1 : 0) * s.len * K * sc, ex = cx + w, ey = cy + dy;
    let d = `M${cx} ${cy}`;
    if (dy) {
      const n = Math.max(2, Math.round(s.len / 0.28));
      for (let k = 0; k < n; k++) {
        const xa = cx + (w * k) / n, xb = cx + (w * (k + 1)) / n, ya = cy + (dy * k) / n, yb = cy + (dy * (k + 1)) / n;
        d += dy < 0 ? ` L${xa} ${yb} L${xb} ${yb}` : ` L${xb} ${ya} L${xb} ${yb}`;
      }
    } else d += ` L${ex} ${ey}`;
    const m = s.points.length, ins = Math.min(18, w / 4), gap = (w - 2 * ins) / (m - 1);
    const points = s.points.map((kind, q) => { const t = (ins + gap * q) / w; return { i, q, kind, px: cx + w * t, py: cy + dy * t - H, gy: cy + dy * t, label: null }; });
    const long = `${SECTION_LETTERS[i]} · ${de(s.len, 2)} m`;
    const label = { x: cx + w / 2, y: Math.min(cy, ey) - H - 14, text: long.length * 6.6 <= w - 4 ? long : SECTION_LETTERS[i]! };
    out.sections.push({ fill: `${d} L${ex} ${base} L${cx} ${base} Z`, edge: d, rail: { x1: cx, y1: cy - H, x2: ex, y2: ey - H }, label, points });
    xs.push(...span(label)); ys.push(label.y - 12);
    const j = p.joints[i];
    if (i < p.sections.length - 1 && j && j.part !== "durch") {
      const title = j.part === "flex" ? "Gelenk" : "Bogen 90°";
      out.joints.push({ x: ex, y: ey - H, kind: j.part, title, label: { x: ex, y: ey - H - 13, text: title } });
    }
    cx = ex; cy = ey;
  });
  // the end pieces, drawn the same way at both ends (the wall is behind the rail: no bend)
  const first = out.sections[0]!.rail, last = out.sections.at(-1)!.rail;
  const down = (d: Pt): Pt => (d[0] >= 0 ? [-d[1], d[0]] : [d[1], -d[0]]); // the normal pointing down
  const dA = dir([first.x2, first.y2], [first.x1, first.y1]), dB = dir([last.x1, last.y1], [last.x2, last.y2]);
  out.ends = [
    endShape(p.start, [first.x1, first.y1], dA, down(dA), { half: 4, wall: 0, bend: false }),
    endShape(p.end, [last.x2, last.y2], dB, down(dB), { half: 4, wall: 0, bend: false }),
  ];
  for (const e of out.ends) { xs.push(...e.extent.map((q) => q[0])); ys.push(...e.extent.map((q) => q[1])); }
  pointLabels(out.sections.flatMap((s) => s.points));
  for (const q of out.sections.flatMap((s) => s.points)) if (q.label) { xs.push(...span(q.label, PT)); ys.push(q.label.y + 3); }
  // joint labels only where they touch no section label and no other joint label
  const taken = out.sections.map((s) => boxOf(s.label));
  for (const j of out.joints) {
    const b = boxOf(j.label!, 6);
    if (taken.some((t) => hits(t, b))) j.label = null; else { taken.push(b); ys.push(j.label!.y - 12); }
  }
  out.viewBox = viewBox(xs, ys, 0);
  return out;
}

