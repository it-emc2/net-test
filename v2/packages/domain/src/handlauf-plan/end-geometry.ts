// Handlauf-Planer · how an end piece (plan.start / plan.end) is drawn at the end of the rail. Pure.
// One function draws BOTH ends: it gets the rail's end point, the direction pointing OUT of the
// rail and the side the wall is on, so Anfang and Ende are mirror images of each other.
//  - Wandabschlussbogen (inside FF_W, outside FF_W07): the rail bends to the wall and is fixed there
//  - Wandanschluss gerade (FF_A06) / schräg (FF_S0001): the rail runs on to a wall plate, fixed there
//    (schräg: the plate is set at an angle)
//  - Sonderabschluss (inside FF_S, outside FF_S07): the rail ends straight and free; only the small
//    cap has an angled face
//  - Abschlusskappe (FF_KFS12): a flat cap; Endkugel (FF_KE04B): a ball; „ohne“: the bare end
// Everything an end draws is listed in `extent`, which the viewBox takes in (nothing is cut off).
import type { Pt, Seg } from "./geometry.js";

export type EndKind = "wall-bend" | "wall-straight" | "wall-angled" | "special" | "cap" | "ball" | "none";

const KIND_BY_VALUE: Record<string, EndKind> = {
  FF_W: "wall-bend", FF_W07: "wall-bend", FF_A06: "wall-straight", FF_S0001: "wall-angled",
  FF_S: "special", FF_S07: "special", FF_KFS12: "cap", FF_KE04B: "ball",
};
/** the kind of drawing for a stored end value ("" or unknown → the bare end) */
export const endKind = (value: string): EndKind => KIND_BY_VALUE[value] ?? "none";
export const isWallEnd = (k: EndKind) => k === "wall-bend" || k === "wall-straight" || k === "wall-angled";

export interface EndShape {
  kind: EndKind;
  /** the rail drawn on beyond its end (a bend or a straight piece), as an SVG path; "" = none */
  rail: string;
  /** a wall plate or the stretch of wall the bend is fixed to */
  plate: Seg | null;
  /** the fixing point (a screw rosette) */
  fix: Pt | null;
  /** the cap: polygon points ("x,y x,y …"), "" = none */
  cap: string;
  /** the ball of an Endkugel */
  ball: { c: Pt; r: number } | null;
  /** every point drawn, for the viewBox */
  extent: Pt[];
}

const at = (p: Pt, d: Pt, a: number, n: Pt, b: number): Pt => [p[0] + d[0] * a + n[0] * b, p[1] + d[1] * a + n[1] * b];
const seg = (a: Pt, b: Pt): Seg => ({ x1: a[0], y1: a[1], x2: b[0], y2: b[1] });
const poly = (pts: Pt[]) => pts.map((q) => `${q[0]},${q[1]}`).join(" ");

/** sizes in SVG units: `half` = half the rail's width, `wall` = distance from the rail to the wall
 *  (top view); `bend` = false draws a wall end as a straight piece (the side view, where the wall is
 *  behind the rail) */
export interface EndSize { half: number; wall: number; bend: boolean }

/**
 * @param e   the rail's end point
 * @param d   unit direction pointing out of the rail (at the start: against the run)
 * @param n   unit normal towards the wall
 */
export function endShape(value: string, e: Pt, d: Pt, n: Pt, size: EndSize): EndShape {
  const kind = endKind(value), h = size.half;
  const out: EndShape = { kind, rail: "", plate: null, fix: null, cap: "", ball: null, extent: [e] };
  const take = (...pts: Pt[]) => out.extent.push(...pts);
  if (kind === "wall-bend" && size.bend) {
    // a quarter bend: on along d, then round to the wall
    const r = size.wall, tip = at(e, d, r, n, r), ctrl = at(e, d, r, n, 0);
    out.rail = `M${e[0]} ${e[1]} Q${ctrl[0]} ${ctrl[1]} ${tip[0]} ${tip[1]}`;
    out.plate = seg(at(tip, d, -8, n, 0), at(tip, d, 8, n, 0));
    out.fix = tip;
    take(ctrl, tip, [out.plate.x1, out.plate.y1], [out.plate.x2, out.plate.y2], at(tip, d, 6, n, 6), at(tip, d, -6, n, -6));
  } else if (isWallEnd(kind)) {
    // straight on to a plate across the rail (schräg: the plate turned by 30°). A bend seen from the
    // side (the wall behind the rail) is the straight piece and its rosette, without a plate.
    const tip = at(e, d, 9, n, 0);
    const across: Pt = kind === "wall-angled" ? [n[0] * 0.87 + d[0] * 0.5, n[1] * 0.87 + d[1] * 0.5] : n;
    out.rail = `M${e[0]} ${e[1]} L${tip[0]} ${tip[1]}`;
    out.plate = kind === "wall-bend" ? null : seg(at(tip, across, -h - 5, d, 0), at(tip, across, h + 5, d, 0));
    out.fix = tip;
    take(tip, at(tip, d, 6, n, 6), at(tip, d, -6, n, -6), at(tip, d, 6, n, -6), at(tip, d, -6, n, 6));
    if (out.plate) take([out.plate.x1, out.plate.y1], [out.plate.x2, out.plate.y2]);
  } else if (kind === "special") {
    // a short cap on the straight rail; its face is cut at an angle (longer on the wall side)
    const c = [at(e, d, 0, n, h), at(e, d, 7, n, h), at(e, d, 2, n, -h), at(e, d, 0, n, -h)];
    out.cap = poly(c);
    take(...c);
  } else if (kind === "cap") {
    const c = [at(e, d, 0, n, h + 0.5), at(e, d, 3, n, h + 0.5), at(e, d, 3, n, -h - 0.5), at(e, d, 0, n, -h - 0.5)];
    out.cap = poly(c);
    take(...c);
  } else if (kind === "ball") {
    const r = h + 2.5, c = at(e, d, r - 1, n, 0);
    out.ball = { c, r };
    take(at(c, d, r, n, r), at(c, d, -r, n, -r), at(c, d, r, n, -r), at(c, d, -r, n, r));
  }
  return out;
}

/** a unit vector from a to b (the direction of a rail piece) */
export function dir(a: Pt, b: Pt): Pt {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
}
