// Handlauf-Planer · the top view geometry („Draufsicht“, ported from the approved mock's topView):
// the run turns left / right at the joints, the rail on the hand side, the wall where there are
// brackets, treads and an arrow up the stairs, the end pieces (end-geometry.ts). Pure. Rules for
// labels and ghosts: geometry.ts header.
import { SECTION_LETTERS, type Plan } from "./model.js";
import { dir, endShape, type EndShape } from "./end-geometry.js";
import { add, boxOf, de, distSeg, hits, hugBox, mul, span, VIEW_W, type Box, type Label, type Pt, type Seg, type TopPoint } from "./geometry.js";

export interface Ghost { name: string; plan: Plan }
export interface TopGeo {
  viewBox: string; body: string;
  sections: { treads: Seg[]; arrow: { line: Seg; dot: Pt; head: string } | null; label: Label; wall: Seg | null; rail: Seg; points: TopPoint[]; joint: Pt | null }[];
  /** the end pieces at Anfang and Ende */
  ends: [EndShape, EndShape];
  ghosts: { name: string; rails: Seg[]; label: Label }[];
}

const W = 0.9;
/** distance from the rail to the wall line, half the drawn rail (top view units) */
const WALL = 13, HALF = 3.5;
/** the run of one plan in metres: corners, headings, rail points */
function run(p: Plan) {
  const n = p.sections.length, sg = p.side === "l" ? 1 : -1, Pm: Pt[] = [[0, 0]], hs: Pt[] = [];
  let h: Pt = [1, 0];
  p.sections.forEach((s, i) => {
    hs.push(h); Pm.push(add(Pm[i]!, mul(h, s.len)));
    const t = p.joints[i]?.turn;
    if (t === "l") h = [h[1], -h[0]]; else if (t === "r") h = [-h[1], h[0]];
  });
  const nr = (i: number): Pt => [hs[i]![1], -hs[i]![0]];
  const off = (i: number) => mul(nr(i), (sg * W) / 2);
  const turned = (k: number) => k > 0 && k < n && (hs[k - 1]![0] !== hs[k]![0] || hs[k - 1]![1] !== hs[k]![1]);
  const R: Pt[] = [add(Pm[0]!, off(0))];
  for (let k = 1; k < n; k++) R.push(turned(k) ? add(Pm[k]!, add(off(k - 1), off(k))) : add(Pm[k]!, off(k)));
  R.push(add(Pm[n]!, off(n - 1)));
  return { n, sg, Pm, hs, nr, turned, R };
}

export function topGeo(p: Plan, ghosts: readonly Ghost[] = []): TopGeo {
  const m0 = run(p), others = ghosts.map((g) => ({ name: g.name, r: run(g.plan) }));
  const { n, sg, Pm, hs, nr, turned, R } = m0;
  const all = [...Pm, ...others.flatMap((o) => o.r.Pm)], pad = W / 2 + 0.55;
  const minx = Math.min(...all.map((q) => q[0])) - pad, maxx = Math.max(...all.map((q) => q[0])) + pad;
  const miny = Math.min(...all.map((q) => q[1])) - pad, maxy = Math.max(...all.map((q) => q[1])) + pad;
  const sc = Math.min(105, 640 / (maxx - minx), 300 / (maxy - miny)), ox = (VIEW_W - (maxx - minx) * sc) / 2;
  const X = (q: Pt): Pt => [ox + (q[0] - minx) * sc, 6 + (q[1] - miny) * sc];
  const xs: number[] = [], ys: number[] = [];
  const quad = (A: Pt, B: Pt, nv: Pt) => {
    const a = X(add(A, mul(nv, W / 2))), b = X(add(B, mul(nv, W / 2))), c = X(add(B, mul(nv, -W / 2))), d = X(add(A, mul(nv, -W / 2)));
    for (const q of [a, b, c, d]) { xs.push(q[0]); ys.push(q[1] + 6); ys.push(q[1]); } // + the drop shadow below
    return `M${a} L${b} L${c} L${d} Z `;
  };
  const seg = (a: Pt, b: Pt): Seg => ({ x1: a[0], y1: a[1], x2: b[0], y2: b[1] });
  let body = "";
  p.sections.forEach((_, i) => { body += quad(Pm[i]!, Pm[i + 1]!, nr(i)); if (turned(i + 1)) body += quad(add(Pm[i + 1]!, mul(hs[i]!, -W / 2)), add(Pm[i + 1]!, mul(hs[i]!, W / 2)), nr(i)); });
  const rails = p.sections.map((_, i) => seg(X(R[i]!), X(R[i + 1]!)));
  const ghostOut = others.map(({ name, r }) => {
    const gr = r.R.map(X), segs = gr.slice(1).map((b, k) => seg(gr[k]!, b));
    const on = mul(r.nr(0), r.sg), at: Pt = [gr[0]![0] + (gr[1]![0] - gr[0]![0]) * 0.25, gr[0]![1] + (gr[1]![1] - gr[0]![1]) * 0.25];
    return { name, rails: segs, label: { x: at[0] + on[0] * 16, y: at[1] + on[1] * 16 + 4, text: name }, on };
  });
  const foreign = (i: number) => [...rails.filter((_, k) => k !== i), ...ghostOut.flatMap((g) => g.rails)];
  const taken: Box[] = [];
  // the end pieces first: point labels keep clear of them
  const onOf = (i: number) => mul(nr(i), sg), last = rails[n - 1]!;
  const ends: [EndShape, EndShape] = [
    endShape(p.start, [rails[0]!.x1, rails[0]!.y1], dir([rails[0]!.x2, rails[0]!.y2], [rails[0]!.x1, rails[0]!.y1]), onOf(0), { half: HALF, wall: WALL, bend: true }),
    endShape(p.end, [last.x2, last.y2], dir([last.x1, last.y1], [last.x2, last.y2]), onOf(n - 1), { half: HALF, wall: WALL, bend: true }),
  ];
  for (const e of ends) {
    xs.push(...e.extent.map((q) => q[0])); ys.push(...e.extent.map((q) => q[1]));
    taken.push([Math.min(...e.extent.map((q) => q[0])), Math.max(...e.extent.map((q) => q[0])), Math.min(...e.extent.map((q) => q[1])), Math.max(...e.extent.map((q) => q[1]))]);
  }
  const sections = p.sections.map((s, i) => {
    const hh = hs[i]!, nv = nr(i), t0 = turned(i) ? W / 2 : 0, t1 = s.len - (turned(i + 1) ? W / 2 : 0), mid = X(add(Pm[i]!, mul(hh, s.len / 2)));
    const treads: Seg[] = [];
    let arrow: TopGeo["sections"][number]["arrow"] = null;
    if (s.slope !== "eben" && t1 - t0 > 0.3) {
      for (let t = t0; t <= t1 + 1e-6; t += 0.28) { const c = add(Pm[i]!, mul(hh, t)); treads.push(seg(X(add(c, mul(nv, W / 2))), X(add(c, mul(nv, -W / 2))))); }
      const up = s.slope === "auf", A = X(add(Pm[i]!, mul(hh, up ? t0 + 0.12 : t1 - 0.12))), T = X(add(Pm[i]!, mul(hh, up ? t1 - 0.12 : t0 + 0.12))), dx = (up ? 1 : -1) * hh[0], dy = (up ? 1 : -1) * hh[1];
      arrow = { line: seg(A, [T[0] - dx * 8, T[1] - dy * 8]), dot: A, head: `${T[0]},${T[1]} ${T[0] - dx * 11 - dy * 5},${T[1] - dy * 11 + dx * 5} ${T[0] - dx * 11 + dy * 5},${T[1] - dy * 11 - dx * 5}` };
    }
    const on = mul(nv, sg);
    const label = { x: mid[0] - on[0] * ((W / 2) * sc + 14), y: mid[1] - on[1] * ((W / 2) * sc + 14) + 4, text: `${SECTION_LETTERS[i]} · ${de(s.len, 2)} m${s.slope === "eben" ? " · eben" : ""}` };
    xs.push(...span(label)); ys.push(label.y - 12, label.y + 4);
    const rail = rails[i]!, a0: Pt = [rail.x1, rail.y1], b0: Pt = [rail.x2, rail.y2];
    // points keep the normal inset from the ends, but ≥ 22 from a turned joint (else they bunch up at an inner corner)
    const len = Math.abs(b0[0] - a0[0]) + Math.abs(b0[1] - a0[1]), m = s.points.length, ins = Math.min(16, len / 4);
    const inA = Math.min(turned(i) ? Math.max(22, ins) : ins, len / 3), inB = Math.min(turned(i + 1) ? Math.max(22, ins) : ins, len / 3);
    const wall = s.points.includes("w") ? seg([a0[0] + on[0] * 13, a0[1] + on[1] * 13], [b0[0] + on[0] * 13, b0[1] + on[1] * 13]) : null;
    if (wall) { xs.push(wall.x1 - 3, wall.x2 + 3, wall.x1 + 3, wall.x2 - 3); ys.push(wall.y1 - 3, wall.y2 + 3, wall.y1 + 3, wall.y2 - 3); }
    // other legs (not the neighbours, which meet this one at a corner) closer than 40 → no point labels here
    const near = [...rails.filter((_, k) => Math.abs(k - i) > 1), ...ghostOut.flatMap((g) => g.rails)];
    const points = s.points.map((kind, q) => {
      const f = (inA + ((len - inA - inB) * q) / (m - 1)) / len, px = a0[0] + (b0[0] - a0[0]) * f, py = a0[1] + (b0[1] - a0[1]) * f;
      const at: Pt = [px + on[0] * 26, py + on[1] * 26], box = boxOf({ x: at[0], y: at[1] + 4, text: "WH" }, 6, 11);
      const label = kind !== "x" && !near.some((r) => distSeg([px, py], r) < 40) && !foreign(i).some((r) => distSeg(at, r) < 12) && !taken.some((t) => hits(t, box));
      if (label) taken.push(box);
      xs.push(px - 15, px + 15); ys.push(py - 15, py + 15);
      if (label) { xs.push(at[0] - 10, at[0] + 10); ys.push(at[1] - 7, at[1] + 6); }
      return { i, q, kind, px, py, on, label };
    });
    const j = p.joints[i];
    return { treads, arrow, label, wall, rail, points, joint: i < n - 1 && j && j.part !== "durch" ? b0 : null };
  });
  // a ghost's name moves further out while it touches a section label or another ghost's name
  for (const g of ghostOut) {
    for (let k = 0; k < 4 && [...sections.map((x) => boxOf(x.label)), ...taken].some((b) => hits(b, boxOf(g.label, 6, 11))); k++) g.label = { ...g.label, x: g.label.x + g.on[0] * 14, y: g.label.y + g.on[1] * 14 };
    taken.push(boxOf(g.label, 6, 11));
    xs.push(...span(g.label, 6)); ys.push(g.label.y - 11, g.label.y + 3);
    for (const r of g.rails) { xs.push(r.x1, r.x2); ys.push(r.y1, r.y2); }
  }
  return { viewBox: hugBox(xs, ys), body, sections, ends, ghosts: ghostOut.map(({ name, rails: r, label }) => ({ name, rails: r, label })) };
}
