// Handlauf, step "Handläufe": the small compact controls the step's parts share.
import { useState, type InputHTMLAttributes, type ReactNode } from "react";
import { CHIP_OFF, CHIP_ON, IMG, cn } from "../../../shared/ui/index.js";

export const BOX = "rounded-lg border-2 border-border bg-card";
export const HINT = "m-0 text-[0.9rem] text-muted-foreground";
export const LAB = "text-[0.9rem] text-muted-foreground";
export const INPUT = "min-h-10 min-w-0 rounded-lg border-2 border-control bg-card px-2 text-foreground placeholder:text-muted-foreground";
export const SELECT = "min-h-10 cursor-pointer rounded-lg border-2 border-control bg-card px-2 text-foreground";
export const ICON_BTN = "grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg border-0 bg-transparent text-foreground hover:bg-muted disabled:cursor-default disabled:opacity-40 [&_svg]:size-5";
export const TEXT_BTN = "inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border-2 border-control bg-card px-3 text-[0.95rem] font-semibold text-foreground disabled:opacity-40 [&_svg]:size-4";

/** a compact chip (a toggle button) */
export function Chip({ on, children, onClick, label, disabled }: { on: boolean; children: ReactNode; onClick: () => void; label?: string; disabled?: boolean }) {
  return (
    <button type="button" aria-pressed={on} aria-label={label} data-part="chip" disabled={disabled} onClick={onClick}
      className={cn("inline-flex min-h-10 cursor-pointer select-none items-center rounded-full border-2 px-3 text-[0.95rem] font-medium transition-colors disabled:opacity-40", on ? CHIP_ON : CHIP_OFF)}>{children}</button>
  );
}

/** a row of chips for one value; an option may carry a longer name for screen readers */
export function Chips<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string, string?])[]; onChange: (v: T) => void }) {
  return <span role="group" aria-label={label} className="inline-flex flex-wrap gap-1">{options.map(([v, t, aria]) => <Chip key={v} on={value === v} label={aria} onClick={() => onChange(v)}>{t}</Chip>)}</span>;
}

/** a labelled select */
export function Select({ label, value, options, onChange, className }: { label: string; value: string; options: readonly (readonly [string, string])[]; onChange: (v: string) => void; className?: string }) {
  return <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={cn(SELECT, className)}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>;
}

/** a text that is taken over when the field is left or Enter is pressed (today: the "change" event) */
export function Commit({ value, onCommit, className, ...rest }: { value: string; onCommit: (v: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  // after leaving the field it shows what is stored (a refused or unchanged entry comes back, as today's redraw)
  const [n, setN] = useState(0);
  return <input key={`${value}:${n}`} defaultValue={value} className={className} onBlur={(e) => { if (e.target.value !== value) { onCommit(e.target.value); setN((x) => x + 1); } }} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} {...rest} />;
}

/** a product to pick: picture, name, id · price */
export function Pick({ selected, img, name, meta, onClick, testid }: { selected: boolean; img: string; name: string; meta: string; onClick: () => void; testid: string }) {
  return (
    <button type="button" aria-pressed={selected} data-testid={testid} onClick={onClick} className={cn("flex min-h-14 min-w-0 cursor-pointer items-center gap-3 rounded-lg border-2 border-control bg-card p-1.5 text-left", selected && "border-primary bg-accent-weak")}>
      <img src={img} alt="" loading="lazy" className={cn(IMG.mini, "shrink-0 object-contain")} onError={(e) => e.currentTarget.remove()} />
      <span className="flex min-w-0 flex-col [overflow-wrap:anywhere]"><span className="font-semibold" data-part="name">{name}</span><span className="text-[0.85rem] text-muted-foreground" data-part="meta">{meta}</span></span>
    </button>
  );
}
