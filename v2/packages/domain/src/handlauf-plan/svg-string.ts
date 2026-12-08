// Handlauf-Planer · both drawings as an SVG string, for paper (the server's „Handlauf-Zeichnung“
// PDF). It draws the SAME geometry as the page (sideGeo / topGeo — no second set of maths) and the
// same marks as web plan/TopView.tsx and SideView.tsx, in the page's light theme with fixed colours:
// no CSS variables, no classes, no ids from React. What the page has for touch only (hit areas,
// the dashed ring of a tapped point, dimmed sections) is left out. Every point and end piece is a
// group with `data-point` / `data-end` and a <title> („A1 · Wandhalter“). Pure.
import { GRADIENT, METAL, PAPER_TEXT } from "./colors.js";
import type { EndShape } from "./end-geometry.js";
import { sideGeo, type Seg, type SidePoint, type TopPoint } from "./geometry.js";
import { KIND_NAME, KIND_SHORT, pointName, type Plan } from "./model.js";
import { topGeo, type Ghost } from "./top-geometry.js";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
/** a number with at most two decimals (keeps the string short) */
const n = (v: number) => String(Math.round(v * 100) / 100);
const ln = (s: Seg, attrs: string) => `<line x1="${n(s.x1)}" y1="${n(s.y1)}" x2="${n(s.x2)}" y2="${n(s.y2)}" ${attrs}/>`;
const txt = (x: number, y: number, t: string, strong: boolean) =>
  `<text x="${n(x)}" y="${n(y)}" text-anchor="middle" font-size="${strong ? 12 : 11}" fill="${strong ? PAPER_TEXT.strong : PAPER_TEXT.muted}">${esc(t)}</text>`;

/** ids of one drawing's gradients — unique per drawing, as several sit in one HTML page */
const idsOf = (id: string) => ({ post: `${id}post`, ros: `${id}ros`, step: `${id}step`, sh: `${id}sh` });
type Ids = ReturnType<typeof idsOf>;
const stops = (list: readonly (readonly [string, string])[]) => list.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join("");
const defs = (ids: Ids) => `<defs><linearGradient id="${ids.post}" x1="0" x2="1">${stops(GRADIENT.post)}</linearGradient>`
  + `<radialGradient id="${ids.ros}" cx=".35" cy=".35" r=".8">${stops(GRADIENT.ros)}</radialGradient>`
  + `<linearGradient id="${ids.step}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8f99a4" stop-opacity=".6"/><stop offset="1" stop-color="#8f99a4" stop-opacity=".1"/></linearGradient>`
  + `<filter id="${ids.sh}" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="3" stdDeviation="3" flood-opacity=".28"/></filter></defs>`;

/** the rail: dark edge, metal body, a light highlight above (web svg.tsx Rail) */
const rail = (s: Seg, w: number) => `<g stroke-linecap="round">${ln(s, `stroke="${METAL.dark}" stroke-width="${w + 2}"`)}${ln(s, `stroke="${METAL.rail}" stroke-width="${w}"`)}`
  + `${ln({ ...s, y1: s.y1 - 1.5, y2: s.y2 - 1.5 }, `stroke="#ffffff" stroke-opacity=".85" stroke-width="1.6"`)}</g>`;

/** an end piece (web svg.tsx EndPiece) */
function endPiece(e: EndShape, w: number, ids: Ids, which: "start" | "end"): string {
  const parts = [`<title>${which === "start" ? "Anfang" : "Ende"}</title>`];
  if (e.plate) parts.push(ln(e.plate, `stroke="${METAL.wall}" stroke-opacity=".8" stroke-width="4" stroke-linecap="round"`));
  if (e.rail) parts.push(`<g fill="none" stroke-linecap="round"><path d="${e.rail}" stroke="${METAL.dark}" stroke-width="${w + 2}"/><path d="${e.rail}" stroke="${METAL.rail}" stroke-width="${w}"/></g>`);
  if (e.fix) parts.push(`<circle cx="${n(e.fix[0])}" cy="${n(e.fix[1])}" r="4" fill="url(#${ids.ros})" stroke="${METAL.end}" stroke-width="1.5"/>`);
  if (e.cap) parts.push(`<polygon points="${e.cap}" fill="${METAL.end}"/>`);
  if (e.ball) parts.push(`<circle cx="${n(e.ball.c[0])}" cy="${n(e.ball.c[1])}" r="${n(e.ball.r)}" fill="url(#${ids.ros})" stroke="${METAL.end}" stroke-width="1.5"/>`);
  return `<g data-end="${which}" data-kind="${e.kind}">${parts.join("")}</g>`;
}

const pointGroup = (p: { i: number; q: number; kind: keyof typeof KIND_NAME }, body: string) =>
  `<g data-point="${p.i}-${p.q}"><title>${esc(`${pointName(p.i, p.q)} · ${KIND_NAME[p.kind]}`)}</title>${body}</g>`;

function topMark(p: TopPoint, ids: Ids): string {
  const [ox, oy] = p.on;
  const label = p.kind === "x" || !p.label ? "" : txt(p.px + ox * 26, p.py + oy * 26 + 4, KIND_SHORT[p.kind], false);
  if (p.kind === "w") return pointGroup(p, `<line x1="${n(p.px)}" y1="${n(p.py)}" x2="${n(p.px + ox * 10)}" y2="${n(p.py + oy * 10)}" stroke="${METAL.stem}" stroke-width="3"/>`
    + `<circle cx="${n(p.px + ox * 10)}" cy="${n(p.py + oy * 10)}" r="4.5" fill="url(#${ids.ros})" stroke="${METAL.bracket}" stroke-width="2"/>${label}`);
  if (p.kind === "s") return pointGroup(p, `<circle cx="${n(p.px)}" cy="${n(p.py)}" r="6" fill="url(#${ids.ros})" stroke="${METAL.post}" stroke-width="2.5"/>${label}`);
  return pointGroup(p, `<circle cx="${n(p.px)}" cy="${n(p.py)}" r="5" fill="none" stroke="${METAL.free}" stroke-width="1.5" stroke-dasharray="3 2"/>`);
}

function sideMark(p: SidePoint, ids: Ids): string {
  const t = p.label ? txt(p.label.x, p.label.y, p.label.text, false) : "";
  if (p.kind === "s") return pointGroup(p, `<ellipse cx="${n(p.px + 7)}" cy="${n(p.gy + 1.5)}" rx="13" ry="2.6" fill="#000" fill-opacity=".2"/>`
    + `<rect x="${n(p.px - 3.5)}" y="${n(p.py)}" width="7" height="${n(p.gy - p.py)}" fill="url(#${ids.post})"/>`
    + `<rect x="${n(p.px - 9)}" y="${n(p.gy - 3.5)}" width="18" height="3.5" rx="1" fill="${METAL.post}"/>${t}`);
  if (p.kind === "w") return pointGroup(p, `<line x1="${n(p.px)}" y1="${n(p.py + 3)}" x2="${n(p.px)}" y2="${n(p.py + 14)}" stroke="${METAL.stem}" stroke-width="3"/>`
    + `<circle cx="${n(p.px)}" cy="${n(p.py + 16)}" r="6" fill="url(#${ids.ros})" stroke="${METAL.bracket}" stroke-width="2"/>${t}`);
  return pointGroup(p, `<circle cx="${n(p.px)}" cy="${n(p.py + 16)}" r="6" fill="none" stroke="${METAL.free}" stroke-width="1.5" stroke-dasharray="3 2"/>`);
}

const svgOpen = (viewBox: string, label: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" role="img" aria-label="${esc(label)}" font-family="Arial, Helvetica, sans-serif">`;

/** „Draufsicht“: the run from above (web TopView.tsx); `ghosts` = the other rails of the same staircase, faint */
/** `free: false` leaves out the empty points („frei“, the dashed circles) — for paper (owner 2026-12-08) */
interface Opts { id?: string; free?: boolean }
const shown = (p: { kind: string }, o: Opts) => o.free !== false || p.kind !== "x";

export function topViewSvg(plan: Plan, opts: Opts & { ghosts?: readonly Ghost[] } = {}): string {
  const g = topGeo(plan, opts.ghosts ?? []), ids = idsOf(opts.id ?? "top");
  const out = [svgOpen(g.viewBox, "Draufsicht der Treppe mit Handlauf"), defs(ids), `<path d="${g.body}" fill="${METAL.body}" fill-opacity=".55" filter="url(#${ids.sh})"/>`];
  for (const gh of g.ghosts) out.push(`<g opacity=".4" data-ghost="${esc(gh.name)}">${gh.rails.map((r) => ln(r, `stroke="${METAL.dark}" stroke-width="5" stroke-linecap="round"`)).join("")}${txt(gh.label.x, gh.label.y, gh.label.text, false)}</g>`);
  g.sections.forEach((s, i) => {
    out.push(`<g data-section="${i}">`);
    for (const t of s.treads) out.push(ln(t, `stroke="${METAL.tread}" stroke-opacity=".75" stroke-width="1"`));
    if (s.arrow) out.push(`<g>${ln(s.arrow.line, `stroke="${PAPER_TEXT.strong}" stroke-width="2"`)}<circle cx="${n(s.arrow.dot[0])}" cy="${n(s.arrow.dot[1])}" r="3" fill="${PAPER_TEXT.strong}"/><polygon points="${s.arrow.head}" fill="${PAPER_TEXT.strong}"/></g>`);
    out.push(txt(s.label.x, s.label.y, s.label.text, true));
    if (s.wall) out.push(ln(s.wall, `stroke="${METAL.wall}" stroke-opacity=".55" stroke-width="6"`));
    out.push(rail(s.rail, 5), "</g>");
  });
  for (const s of g.sections) {
    for (const p of s.points) if (shown(p, opts)) out.push(topMark(p, ids));
    if (s.joint) out.push(`<circle cx="${n(s.joint[0])}" cy="${n(s.joint[1])}" r="6" fill="url(#${ids.ros})" stroke="${METAL.joint}" stroke-width="2.5"/>`);
  }
  g.ends.forEach((e, k) => out.push(endPiece(e, 5, ids, k === 0 ? "start" : "end")));
  out.push("</svg>");
  return out.join("");
}

/** „Seitenansicht (abgewickelt)“: the sections one after another (web SideView.tsx) */
export function sideViewSvg(plan: Plan, opts: Opts = {}): string {
  const g = sideGeo(plan), ids = idsOf(opts.id ?? "side");
  const out = [svgOpen(g.viewBox, "Seitenansicht des Handlaufs"), defs(ids)];
  g.sections.forEach((s, i) => {
    out.push(`<g data-section="${i}"><path d="${s.fill}" fill="url(#${ids.step})"/><path d="${s.edge}" fill="none" stroke="${METAL.edge}" stroke-width="1.6"/>`);
    for (const p of s.points) if (shown(p, opts)) out.push(sideMark(p, ids));
    out.push(rail(s.rail, 6), txt(s.label.x, s.label.y, s.label.text, true), "</g>");
  });
  for (const j of g.joints) {
    const mark = j.kind === "flex"
      ? `<circle cx="${n(j.x)}" cy="${n(j.y)}" r="7" fill="url(#${ids.ros})" stroke="${METAL.joint}" stroke-width="2.5"/>`
      : `<rect x="${n(j.x - 7)}" y="${n(j.y - 7)}" width="14" height="14" rx="3" fill="url(#${ids.ros})" stroke="${METAL.joint}" stroke-width="2.5"/>`;
    out.push(`<g><title>${esc(j.title)}</title>${mark}${j.label ? txt(j.label.x, j.label.y, j.label.text, false) : ""}</g>`);
  }
  g.ends.forEach((e, k) => out.push(endPiece(e, 6, ids, k === 0 ? "start" : "end")));
  out.push("</svg>");
  return out.join("");
}
