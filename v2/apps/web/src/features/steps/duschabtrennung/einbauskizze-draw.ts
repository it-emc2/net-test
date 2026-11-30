// Einbauskizze — the top view as a list of shapes (pure; Einbauskizze.tsx turns it into SVG with the
// theme's colours). Agreed mock: docs/rewrite/mocks/einbauskizze-mock.html. The back wall is on top,
// you stand in front (below). Room walls: thick dark bars outside the tray; glass: thick coloured
// lines on the tray's edge; Anschlag and the way in: red. Every wall and glass part has its label.
// Door symbols: Pendeltür (hinge dot „ANSCHLAG (Scharnier)“, open leaf, swing arc), Gleittür (fixed
// part + moving part offset inwards, „EINSTIEG“ arrow), Falt-Pendeltür (hinge dot, folded leaf),
// fixed glass (a plain line). 2-/3-teilig share the symbol of their family.
import { DOOR1, DOOR2, WALL1, WALL2, dims, frontHalf, other, type Choice, type Door, type Input, type Side } from "./einbauskizze-rules.js";

export type Pt = [number, number];
export type Role = "wall" | "glass" | "accent" | "muted";
export type Shape =
  | { t: "rect"; x: number; y: number; w: number; h: number }
  | { t: "line"; a: Pt; b: Pt; role: Role; width: number; dash?: string }
  | { t: "arc"; from: Pt; to: Pt; r: number; sweep: 0 | 1; role: Role }
  | { t: "dot"; c: Pt; r: number; role: Role }
  | { t: "text"; at: Pt; s: string; role: Role; rot?: number; size?: number };
export interface Drawing { box: [number, number, number, number]; shapes: Shape[] }

type EdgeName = "front" | "left" | "right";
interface Edge { a: Pt; b: Pt; n: Pt } // a → b along the edge, n points out of the tray
const add = (p: Pt, q: Pt, k = 1): Pt => [p[0] + q[0] * k, p[1] + q[1] * k];
const mix = (p: Pt, q: Pt, t: number): Pt => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
const unit = (p: Pt, q: Pt): Pt => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; };
const len = (p: Pt, q: Pt) => Math.hypot(q[0] - p[0], q[1] - p[1]);
const cmText = (n: number) => `${String(n).replace(".", ",")} cm`;
const BOX = 280; // px for the tray's longer side

/** The drawing for one lie (`choice`); `small`: a picture tile — no texts. */
export function drawingOf(input: Input, choice: Choice, small = false): Drawing {
  const { type, tray } = input, s = choice.side, o = s ? other(s) : null;
  const { W, D } = dims(tray, choice.longOn), k = BOX / Math.max(W, D);
  const w = W * k, d = D * k, ox = 260 - w / 2, oy = 70, rx = ox + w, by = oy + d;
  const out: Shape[] = [{ t: "rect", x: ox, y: oy, w, h: d }];
  const L = (a: Pt, b: Pt, role: Role, width = 5, dash?: string) => out.push({ t: "line", a, b, role, width: small ? width * 1.6 : width, ...(dash ? { dash } : {}) });
  const T = (at: Pt, txt: string, role: Role = "wall", rot = 0, size = 14) => { if (!small) out.push({ t: "text", at, s: txt, role, ...(rot ? { rot } : {}), size }); };
  const E: Record<EdgeName, Edge> = { front: { a: [ox, by], b: [rx, by], n: [0, 1] }, left: { a: [ox, oy], b: [ox, by], n: [-1, 0] }, right: { a: [rx, oy], b: [rx, by], n: [1, 0] } };
  const sideEdge = (x: Side): EdgeName => (x === "links" ? "left" : "right");
  const endAt = (x: Side): "a" | "b" => (x === "links" ? "a" : "b"); // the end of the front edge on that side
  const part = (key: string) => input.parts.find((p) => p.key === key);
  const labelOf = (key: string, prefix = "") => { const p = part(key); return p ? `${prefix}${p.name} · ${p.size}` : prefix.trim(); };
  const sideLabel = (e: EdgeName, txt: string, role: Role, extra = 0) => {
    if (e === "front") return; // front labels go below everything (see the end)
    T([e === "left" ? ox - 28 - extra : rx + 28 + extra, oy + d / 2], txt, role, e === "left" ? -90 : 90);
  };
  const arrow = (from: Pt, to: Pt, role: Role = "accent") => {
    const u = unit(from, to), q: Pt = [-u[1], u[0]];
    L(from, to, role, 3.5); L(to, add(add(to, u, -12), q, 7), role, 3.5); L(to, add(add(to, u, -12), q, -7), role, 3.5);
  };

  // ---- room walls ----
  const walls = new Set<"left" | "right">();
  const wallOn = (x: Side | null) => { if (x) walls.add(x === "links" ? "left" : "right"); };
  L([ox - 10, oy - 5], [rx + 10, oy - 5], "wall", 10);
  T([260, oy - 22], `RÜCKWAND · ${cmText(W)}`);

  // ---- glass ----
  const frontLabels: string[] = [];
  /** one pane on an edge: fixed (or hinged) at `at`, opening at the other end; `share` of the edge from that end.
   *  `quiet`: the halves of a corner entry — the symbol only, the way in is the corner's arrow */
  function pane(e: EdgeName, door: Door, at: "a" | "b" | "both", label: string, share = 1, quiet = false) {
    const { n } = E[e];
    if (at === "both") { // two leaves, hinged at both ends, meeting in the middle
      const m = mix(E[e].a, E[e].b, 0.5);
      leaf(E[e].a, m, n, door, false); leaf(E[e].b, m, n, door, false);
      T(add(m, n, len(E[e].a, m) * Math.sin(0.7) + 24), "ANSCHLAG beidseitig (Scharniere)", "accent", 0, 12);
    } else {
      const f = at === "a" ? E[e].a : E[e].b, p0 = at === "a" ? E[e].b : E[e].a, p = mix(f, p0, share);
      if (door === "fest") L(f, p, "glass");
      else if (door === "gleit") slide(f, p, n, quiet);
      else leaf(f, p, n, door, !quiet);
      if (share < 1) { L(p, p0, "muted", 1.5, "5 4"); }
    }
    if (e === "front") frontLabels.push(label); else sideLabel(e, label, "glass", len(E[e].a, E[e].b) * (door === "pendel" ? 0.66 : door === "falt" ? 0.48 : 0));
  }
  function slide(f: Pt, p: Pt, n: Pt, quiet: boolean) {
    const i = (q: Pt): Pt => add(q, n, -9), u = unit(f, p);
    L(f, mix(f, p, 0.5), "glass"); L(i(mix(f, p, 0.44)), i(p), "glass");
    if (small || quiet) return;
    const gap = mix(f, p, 0.75), fixed = mix(f, p, 0.25);
    arrow(add(gap, n, 62), add(gap, n, 22)); T(add(gap, n, 80), "EINSTIEG", "accent");
    T(add(fixed, n, 22), "festes Glas", "glass", 0, 12);
    const at = add(gap, n, -30); arrow(add(at, u, 22), add(at, u, -22), "glass"); T(add(at, n, -14), "schiebt", "glass", 0, 12);
  }
  function leaf(f: Pt, p: Pt, n: Pt, door: Door, labels: boolean) {
    const u = unit(f, p), l = len(f, p), sweep: 0 | 1 = u[0] * n[1] - u[1] * n[0] > 0 ? 1 : 0;
    L(f, p, "glass", 1.5, "5 4");
    if (door === "falt") { // the folded leaf: two panels, swung out
      const k1 = add(add(f, u, 0.18 * l), n, 0.45 * l), k2 = add(f, u, 0.36 * l);
      L(f, k1, "glass"); L(k1, k2, "glass");
    } else {
      const q = add(add(f, u, Math.cos(0.7) * l), n, Math.sin(0.7) * l);
      L(f, q, "glass"); out.push({ t: "arc", from: p, to: q, r: l, sweep, role: "glass" });
    }
    out.push({ t: "dot", c: f, r: small ? 7 : 9, role: "accent" });
    if (labels) {
      T(add(add(f, u, -52), n, 30), "ANSCHLAG", "accent"); T(add(add(f, u, -52), n, 46), "(Scharnier)", "accent", 0, 12);
      T(add(add(p, u, 34), n, 30), "Griff", "glass");
    }
  }
  const open = (e: EdgeName) => { L(E[e].a, E[e].b, "muted", 1.5, "5 4"); sideLabel(e, "OFFEN · EINSTIEG", "accent", 50); const m = mix(E[e].a, E[e].b, 0.5); if (!small) arrow(add(m, E[e].n, 60), add(m, E[e].n, 18)); };
  const corner = (x: Side) => { // the way in over the free front corner
    const c: Pt = x === "links" ? [ox, by] : [rx, by], sg = x === "links" ? -1 : 1;
    if (small) return;
    arrow([c[0] + sg * 50, c[1] + 50], [c[0] + sg * 14, c[1] + 14]); T([c[0] + sg * 20, c[1] + 72], "EINSTIEG ÜBER ECK", "accent");
  };
  const hingeAt = (door: Door, x: Side | null): "a" | "b" | "both" => (!x ? "both" : door === "gleit" ? endAt(other(x)) : endAt(x));

  const halves = (entry: Side) => { // two halves, each fixed at its wall, meeting at the entry corner
    const frontKey = frontHalf(entry), sideKey = frontKey === DOOR1 ? DOOR2 : DOOR1;
    pane("front", type.door, endAt(other(entry)), labelOf(frontKey), 1, true);
    pane(sideEdge(entry), type.door, "a", labelOf(sideKey), 1, true);
    corner(entry);
  };

  switch (type.kind) {
    case "nische":
      walls.add("left"); walls.add("right");
      pane("front", type.door, hingeAt(type.door, s), labelOf(DOOR1));
      break;
    case "eck": case "eck-kurz":
      wallOn(s);
      if (o) pane(sideEdge(o), "fest", "b", labelOf(WALL1, type.kind === "eck-kurz" ? "verkürzte " : ""), type.kind === "eck-kurz" ? 0.45 : 1);
      pane("front", type.door, hingeAt(type.door, s), labelOf(DOOR1));
      break;
    case "eckeinstieg":
      wallOn(s);
      if (o) halves(o);
      break;
    case "u":
      if (type.corner && s && o) { pane(sideEdge(o), "fest", "a", labelOf(WALL1)); halves(s); }
      else { pane("left", "fest", "a", labelOf(WALL1)); pane("right", "fest", "a", labelOf(WALL2)); pane("front", type.door, hingeAt(type.door, s), labelOf(DOOR1)); }
      break;
    case "walkin": {
      if (!s || !o) break;
      const door = part(DOOR1)?.mm, doorShare = door ? Math.min(1, door / 10 / W) : 1; // Walk-In glass may be shorter than the tray
      if (type.door === "fest") {
        const g = part(WALL1)?.mm;
        wallOn(s); pane("front", "fest", endAt(s), labelOf(WALL1), g ? Math.min(1, g / 10 / W) : 0.6); open(sideEdge(o));
      } else if (type.door === "gleit") {
        if (type.sideWall) pane(sideEdge(o), "fest", "a", labelOf(WALL1)); else wallOn(o);
        pane("front", "gleit", endAt(o), labelOf(DOOR1), doorShare); open(sideEdge(s));
      } else { wallOn(s); pane("front", type.door, endAt(s), labelOf(DOOR1), doorShare); open(sideEdge(o)); }
      break;
    }
  }
  if (walls.has("left")) { L([ox - 5, oy - 10], [ox - 5, by + 22], "wall", 10); sideLabel("left", `WAND LINKS · ${cmText(D)}`, "wall"); }
  if (walls.has("right")) { L([rx + 5, oy - 10], [rx + 5, by + 22], "wall", 10); sideLabel("right", `WAND RECHTS · ${cmText(D)}`, "wall"); }
  T([260, oy + d / 2], `Duschwanne ${cmText(tray.a).replace(" cm", "")} × ${cmText(tray.b)}`, "muted", 0, 12);

  // the front labels below everything drawn so far; then the box around it all
  let maxY = by;
  for (const sh of out) for (const p of pointsOf(sh)) maxY = Math.max(maxY, p[1]);
  frontLabels.filter(Boolean).forEach((txt, i) => T([260, maxY + 28 + i * 20], txt, "glass"));
  return { box: boxOf(out), shapes: out };
}

function pointsOf(sh: Shape): Pt[] {
  switch (sh.t) {
    case "rect": return [[sh.x, sh.y], [sh.x + sh.w, sh.y + sh.h]];
    case "line": return [sh.a, sh.b];
    case "arc": return [sh.from, sh.to];
    case "dot": return [[sh.c[0] - sh.r, sh.c[1] - sh.r], [sh.c[0] + sh.r, sh.c[1] + sh.r]];
    case "text": { // roughly: 0.6 em per character, centred
      const half = (sh.s.length * (sh.size ?? 14) * 0.6) / 2, h = (sh.size ?? 14);
      return sh.rot ? [[sh.at[0] - h, sh.at[1] - half], [sh.at[0] + h / 2, sh.at[1] + half]] : [[sh.at[0] - half, sh.at[1] - h], [sh.at[0] + half, sh.at[1] + h / 3]];
    }
  }
}
function boxOf(shapes: Shape[]): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const sh of shapes) for (const [x, y] of pointsOf(sh)) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const pad = 12;
  return [Math.floor(x0 - pad), Math.floor(y0 - pad), Math.ceil(x1 - x0 + 2 * pad), Math.ceil(y1 - y0 + 2 * pad)];
}
