// Handlauf-Planer · every number and part mapping the planner uses to turn the drawing into parts.
// ALL OF THEM ARE ASSUMPTIONS, NOT YET CONFIRMED BY THE OWNER — change them here, nowhere else.
import type { PointKind, Slope } from "./model.js";

/** limits of the sections editor */
export const LIMITS = { sections: { min: 1, max: 5 }, len: { min: 0.3, max: 6, step: 0.1 }, points: { min: 2, max: 8 } } as const;

/** points of a new or resized section: about one per metre, at least two (start and end) */
export const defaultPointCount = (len: number): number => Math.min(LIMITS.points.max, Math.max(2, Math.ceil(len - 1e-9) + 1));

/** kind of a new point: outside on a level section a post (Stütze), otherwise a wall bracket (as the approved mock) */
export const defaultPointKind = (outside: boolean, slope: Slope): PointKind => (outside && slope === "eben" ? "s" : "w");

/** a wall-attached end piece (Wandabschlussbogen, Wandanschluss gerade / schräg) carries the rail at
 *  its end, so the point next to it needs no Wandhalter (owner 2026-12-08). Only the outermost point of
 *  the WHOLE rail: a new plan and an added last section start „frei“ there (kept in the drawing, so it can
 *  still be set to a Wandhalter). A point that stops / starts being the rail's end (a section added or
 *  removed) and the end point when the end piece is switched change to the new place's default only while
 *  they still hold the old place's default — a point the user set otherwise stays. Resizing keeps a
 *  section's first and last point. Stored plans are read as they are. */
export const endPointKind = (outside: boolean, slope: Slope, wallEnd: boolean): PointKind => (wallEnd ? "x" : defaultPointKind(outside, slope));

/** the section a new configuration starts with, and the one „+ Abschnitt“ adds */
export const FIRST_SECTION = { len: 3, slope: "auf" as Slope };
export const ADDED_SECTION = { len: 1, slope: "eben" as Slope };

/** metres of tube of one section: rounded UP to full 10 cm (Flexofit cuts to 10 cm) */
export const sectionMetres = (len: number): number => Math.ceil(len * 10 - 1e-9) / 10;

/** Zuschnitt: one per section, only for tube families that have a Zuschnitt entry (Stahl, Alu) */
export const CUT_ID = "FF_SL01";

/** inside: the fitting families resolved in the configuration's finish */
export const INSIDE = {
  bracket: "Handlaufhalter innen",
  flex: "Flexo-Gelenk innen",
  b90: "90-Grad-Bogen innen",
  /** end pieces: the value stored in plan.start / plan.end → family (resolved in the finish) */
  ends: { FF_W: "Wandabschlussbogen innen", FF_S: "Sonderabschluss innen" } as Record<string, string>,
  defaultEnd: "FF_W",
} as const;

/** outside: product ids (Edelstahl gebürstet) */
export const OUTSIDE = {
  brackets: ["FF_H07", "FF_E27", "FF_E28", "FF_E29", "FF_E30"],
  defaultBracket: "FF_H07",
  posts: ["FF_E05", "FF_E01", "FF_E02", "FF_E11", "FF_E12"],
  defaultPost: "FF_E05",
  /** posts standing on the floor get one Abdeckrosette each; the side-mounted ones (E11, E12) none */
  floorPosts: ["FF_E05", "FF_E01", "FF_E02"],
  rosette: "FF_E08",
  /** one Auflage per post: on a level section the long level one, on a stair section the flexible one */
  restLevel: "FF_E22c",
  restStair: "FF_E22d",
  flex: "FF_F07",
  b90: "FF_B07",
  ends: ["FF_W07", "FF_S07", "FF_KFS12", "FF_A06", "FF_S0001", "FF_KE04B"],
  defaultEnd: "FF_W07",
} as const;
