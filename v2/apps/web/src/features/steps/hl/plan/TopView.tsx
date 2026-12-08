// Handlauf-Planer · „Draufsicht“: the run from above, turning at the joints, the rail on the hand
// side, the wall where brackets hold it, treads and an arrow pointing up the stairs; the other rails of
// the same staircase faint, not tappable. Geometry: top-geometry.ts.
import { useMemo } from "react";
import { KIND_SHORT, type Plan } from "./model.js";
import type { TopPoint } from "./geometry.js";
import { topGeo, type Ghost } from "./top-geometry.js";
import { Defs, EndPiece, METAL, PointTarget, Rail, TXT, TXT_B, railOpacity, useIds, type Ids } from "./svg.js";

function Mark({ p, ids }: { p: TopPoint; ids: Ids }) {
  const [ox, oy] = p.on;
  const label = p.kind === "x" || !p.label ? null : <text className={TXT} x={p.px + ox * 26} y={p.py + oy * 26 + 4} textAnchor="middle">{KIND_SHORT[p.kind]}</text>;
  if (p.kind === "w") return (
    <g>
      <line x1={p.px} y1={p.py} x2={p.px + ox * 10} y2={p.py + oy * 10} stroke={METAL.stem} strokeWidth="3" />
      <circle cx={p.px + ox * 10} cy={p.py + oy * 10} r="4.5" fill={`url(#${ids.ros})`} stroke={METAL.bracket} strokeWidth="2" />{label}
    </g>
  );
  if (p.kind === "s") return <g><circle cx={p.px} cy={p.py} r="6" fill={`url(#${ids.ros})`} stroke={METAL.post} strokeWidth="2.5" />{label}</g>;
  return <circle cx={p.px} cy={p.py} r="5" fill="none" stroke={METAL.free} strokeWidth="1.5" strokeDasharray="3 2" />;
}

/** `section`: the selected section (its rail full strength, the others dimmed), null = none */
export function TopView({ plan, ghosts, sel, section, onSelect }: { plan: Plan; ghosts: readonly Ghost[]; sel: [number, number] | null; section: number | null; onSelect: (i: number, q: number) => void }) {
  const g = useMemo(() => topGeo(plan, ghosts), [plan, ghosts]);
  const ids = useIds();
  return (
    <svg viewBox={g.viewBox} width="100%" role="group" aria-label="Draufsicht der Treppe mit Handlauf" data-testid="hl-top-view" className="block h-auto w-full text-foreground">
      <Defs ids={ids} />
      <path d={g.body} fill={METAL.body} fillOpacity=".55" filter={`url(#${ids.sh})`} />
      {g.ghosts.map((gh, k) => (
        <g key={`ghost-${k}`} opacity=".4" data-testid="hl-ghost" aria-label={`Weiterer Handlauf derselben Treppe: ${gh.name}`}>
          {gh.rails.map((r, n) => <line key={n} {...r} stroke={METAL.dark} strokeWidth="5" strokeLinecap="round" />)}
          <text className={TXT} x={gh.label.x} y={gh.label.y} textAnchor="middle">{gh.label.text}</text>
        </g>
      ))}
      {g.sections.map((s, i) => (
        <g key={i}>
          {s.treads.map((t, k) => <line key={k} {...t} stroke={METAL.tread} strokeOpacity=".75" strokeWidth="1" />)}
          {s.arrow ? <g><line {...s.arrow.line} stroke="currentColor" strokeWidth="2" /><circle cx={s.arrow.dot[0]} cy={s.arrow.dot[1]} r="3" fill="currentColor" /><polygon points={s.arrow.head} fill="currentColor" /></g> : null}
          <text className={TXT_B} x={s.label.x} y={s.label.y} textAnchor="middle">{s.label.text}</text>
          {s.wall ? <line {...s.wall} stroke={METAL.wall} strokeOpacity=".55" strokeWidth="6" /> : null}
          <g opacity={railOpacity(i, section)} data-rail={i}><Rail s={s.rail} w={5} /></g>
        </g>
      ))}
      {g.sections.map((s, i) => (
        <g key={i}>
          {s.points.map((p) => <Mark key={p.q} p={p} ids={ids} />)}
          {s.joint ? <circle cx={s.joint[0]} cy={s.joint[1]} r="6" fill={`url(#${ids.ros})`} stroke={METAL.joint} strokeWidth="2.5" /> : null}
        </g>
      ))}
      {g.ends.map((e, k) => <g key={k} opacity={railOpacity(k === 0 ? 0 : plan.sections.length - 1, section)}><EndPiece e={e} w={5} ids={ids} which={k === 0 ? "start" : "end"} /></g>)}
      {g.sections.flatMap((s) => s.points).map((p) => (
        <PointTarget key={`${p.i}-${p.q}`} i={p.i} q={p.q} kind={p.kind} selected={!!sel && sel[0] === p.i && sel[1] === p.q} onSelect={onSelect} ring={[p.px, p.py]}>
          <circle cx={p.px} cy={p.py} r="14" fill="transparent" />
        </PointTarget>
      ))}
    </svg>
  );
}
