// Handlauf-Planer · SVG pieces both drawings share: the metal gradients and shadow (fixed colours
// of the approved mock), the rail and a point as a focusable, tappable target.
import { useId, type KeyboardEvent, type ReactNode } from "react";
import { KIND_NAME, pointName, type PointKind } from "./model.js";
import type { Seg } from "./geometry.js";

export const METAL = { dark: "#59646e", rail: "#c3ccd4", stem: "#65727e", bracket: "#1D9E75", post: "#185FA5", joint: "#534AB7", free: "#8a929b", end: "#3c454d", edge: "#6d7680", wall: "#7d868f", tread: "#5f6973", body: "#aab3bc" } as const;

/** ids of one drawing's gradients (unique per drawing on the page) */
export function useIds() {
  const base = useId().replace(/[^a-zA-Z0-9]/g, "");
  return { post: `${base}post`, ros: `${base}ros`, step: `${base}step`, sh: `${base}sh` };
}
export type Ids = ReturnType<typeof useIds>;

export function Defs({ ids }: { ids: Ids }) {
  return (
    <defs>
      <linearGradient id={ids.post} x1="0" x2="1"><stop offset="0" stopColor="#55626e" /><stop offset=".42" stopColor="#e6ecf1" /><stop offset="1" stopColor="#65727e" /></linearGradient>
      <radialGradient id={ids.ros} cx=".35" cy=".35" r=".8"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#7b8791" /></radialGradient>
      <linearGradient id={ids.step} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8f99a4" stopOpacity=".6" /><stop offset="1" stopColor="#8f99a4" stopOpacity=".1" /></linearGradient>
      <filter id={ids.sh} x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="3" stdDeviation="3" floodOpacity=".28" /></filter>
    </defs>
  );
}

/** the rail: dark edge, metal body, a light highlight above */
export function Rail({ s, w }: { s: Seg; w: number }) {
  return (
    <g strokeLinecap="round">
      <line {...s} stroke={METAL.dark} strokeWidth={w + 2} />
      <line {...s} stroke={METAL.rail} strokeWidth={w} />
      <line x1={s.x1} y1={s.y1 - 1.5} x2={s.x2} y2={s.y2 - 1.5} stroke="#ffffff" strokeOpacity=".85" strokeWidth="1.6" />
    </g>
  );
}

export const TXT = "fill-muted-foreground text-[11px]";
export const TXT_B = "fill-foreground text-[12px]";

export interface PointProps { i: number; q: number; kind: PointKind; selected: boolean; onSelect: (i: number, q: number) => void }
/** a point as a button: label, title, Enter / Space, a hit area of at least 28 units; `ring` = centre of the marks */
export function PointTarget({ i, q, kind, selected, onSelect, ring, children }: PointProps & { ring: [number, number]; children: ReactNode }) {
  const name = pointName(i, q);
  const key = (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(i, q); } };
  return (
    <g role="button" tabIndex={0} aria-label={`Punkt ${name}: ${KIND_NAME[kind]}`} aria-pressed={selected} data-point={`${i}-${q}`}
      className="group cursor-pointer outline-none" onClick={() => onSelect(i, q)} onKeyDown={key}>
      <title>{`${name} · ${KIND_NAME[kind]}`}</title>
      <circle cx={ring[0]} cy={ring[1]} r="15" fill="none" stroke="var(--primary)" strokeWidth="2" className={selected ? "" : "opacity-0 group-focus-visible:opacity-100"} strokeDasharray={selected ? undefined : "4 3"} />
      {children}
    </g>
  );
}
