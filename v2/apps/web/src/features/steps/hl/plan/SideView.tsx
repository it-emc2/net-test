// Handlauf-Planer · „Seitenansicht (abgewickelt)“: the sections one after another, stairs as
// steps, posts standing on the nosing line, wall brackets hanging under the rail. Geometry: geometry.ts.
import { useMemo } from "react";
import type { Plan } from "./model.js";
import { sideGeo, type SidePoint } from "./geometry.js";
import { Defs, METAL, PointTarget, Rail, TXT, TXT_B, useIds, type Ids } from "./svg.js";

function Mark({ p, ids }: { p: SidePoint; ids: Ids }) {
  const t = p.label ? <text className={TXT} x={p.label.x} y={p.label.y} textAnchor="middle">{p.label.text}</text> : null;
  if (p.kind === "s") return (
    <g>
      <ellipse cx={p.px + 7} cy={p.gy + 1.5} rx="13" ry="2.6" fill="#000" fillOpacity=".2" />
      <rect x={p.px - 3.5} y={p.py} width="7" height={p.gy - p.py} fill={`url(#${ids.post})`} />
      <rect x={p.px - 9} y={p.gy - 3.5} width="18" height="3.5" rx="1" fill={METAL.post} />
      {t}
    </g>
  );
  if (p.kind === "w") return (
    <g>
      <line x1={p.px} y1={p.py + 3} x2={p.px} y2={p.py + 14} stroke={METAL.stem} strokeWidth="3" />
      <circle cx={p.px} cy={p.py + 16} r="6" fill={`url(#${ids.ros})`} stroke={METAL.bracket} strokeWidth="2" />
      {t}
    </g>
  );
  return <circle cx={p.px} cy={p.py + 16} r="6" fill="none" stroke={METAL.free} strokeWidth="1.5" strokeDasharray="3 2" />;
}

export function SideView({ plan, sel, onSelect }: { plan: Plan; sel: [number, number] | null; onSelect: (i: number, q: number) => void }) {
  const g = useMemo(() => sideGeo(plan), [plan]);
  const ids = useIds();
  return (
    <svg viewBox={g.viewBox} width="100%" role="group" aria-label="Seitenansicht des Handlaufs" data-testid="hl-side-view" className="block h-auto w-full">
      <Defs ids={ids} />
      {g.sections.map((s, i) => (
        <g key={i}>
          <path d={s.fill} fill={`url(#${ids.step})`} />
          <path d={s.edge} fill="none" stroke={METAL.edge} strokeWidth="1.6" />
          {s.points.map((p) => <Mark key={p.q} p={p} ids={ids} />)}
          <Rail s={s.rail} w={6} />
          <text className={TXT_B} x={s.label.x} y={s.label.y} textAnchor="middle">{s.label.text}</text>
        </g>
      ))}
      {g.joints.map((j, k) => (
        <g key={k}>
          {j.kind === "flex"
            ? <circle cx={j.x} cy={j.y} r="7" fill={`url(#${ids.ros})`} stroke={METAL.joint} strokeWidth="2.5" />
            : <rect x={j.x - 7} y={j.y - 7} width="14" height="14" rx="3" fill={`url(#${ids.ros})`} stroke={METAL.joint} strokeWidth="2.5" />}
          <title>{j.title}</title>
          {j.label ? <text className={TXT} x={j.label.x} y={j.label.y} textAnchor="middle">{j.label.text}</text> : null}
        </g>
      ))}
      {g.ends.map(([x, y], k) => <circle key={k} cx={x} cy={y} r="5" fill={METAL.end} />)}
      {g.sections.flatMap((s) => s.points).map((p) => (
        <PointTarget key={`${p.i}-${p.q}`} i={p.i} q={p.q} kind={p.kind} selected={!!sel && sel[0] === p.i && sel[1] === p.q} onSelect={onSelect} ring={[p.px, p.py + 16]}>
          <rect x={p.px - 14} y={p.py - 6} width="28" height={p.gy - p.py + 10} fill="transparent" />
        </PointTarget>
      ))}
    </svg>
  );
}
