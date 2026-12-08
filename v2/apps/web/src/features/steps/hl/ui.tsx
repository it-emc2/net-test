// Handlauf, step "Handläufe": the small compact controls the step's parts share. Rules for fields
// (shared/ui/README.md): no native look on the iPad — chips instead of a short <select>, a styled
// <select> for long lists, text fields for numbers, 16 px text. Compact controls are 40 px high.
import { ChevronDown, Package } from "lucide-react";
import { useState, type InputHTMLAttributes, type ReactNode } from "react";
import { CHIP_OFF, CHIP_ON, IMG, cn } from "../../../shared/ui/index.js";

export const BOX = "rounded-lg border-2 border-border bg-card";
export const HINT = "m-0 text-[0.9rem] text-muted-foreground";
export const LAB = "text-[0.9rem] text-muted-foreground";
export const INPUT = "min-h-10 min-w-0 rounded-lg border-2 border-control bg-card px-2 text-base text-foreground placeholder:text-muted-foreground";
export const ICON_BTN = "grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg border-0 bg-transparent p-0 text-foreground hover:bg-muted disabled:cursor-default disabled:opacity-40 [&_svg]:size-5";
export const TEXT_BTN = "inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border-2 border-control bg-card px-3 text-[0.95rem] font-semibold text-foreground disabled:opacity-40 [&_svg]:size-4";
/** a row of labelled controls: ~20 px between controls, 8 px between wrapped lines */
export const CONTROL_ROW = "flex flex-wrap items-end gap-x-5 gap-y-2";

/** a small muted label above its control (label-over-control) */
export function Labelled({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("grid min-w-0 content-start gap-1", className)}>
      <span className={LAB} aria-hidden>{label}</span>
      {children}
    </div>
  );
}

/** a compact chip (a toggle button), one border, an optional icon before the text */
export function Chip({ on, children, onClick, label, disabled, icon }: { on: boolean; children: ReactNode; onClick: () => void; label?: string; disabled?: boolean; icon?: ReactNode }) {
  return (
    <button type="button" aria-pressed={on} aria-label={label} data-part="chip" disabled={disabled} onClick={onClick}
      className={cn("inline-flex min-h-10 cursor-pointer select-none items-center gap-1.5 whitespace-nowrap rounded-full border-2 px-3 text-[0.95rem] font-medium transition-colors disabled:opacity-40 [&_svg]:size-4 [&_svg]:shrink-0", on ? CHIP_ON : CHIP_OFF)}>
      {icon}{children}
    </button>
  );
}

/** one option of a chip row: value, text, optional longer name for screen readers, optional icon */
export type ChipOption<T extends string> = readonly [T, string, string?, ReactNode?];

/** a row of separate chips for one value (6 px apart) */
export function Chips<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly ChipOption<T>[]; onChange: (v: T) => void }) {
  return (
    <span role="group" aria-label={label} className="inline-flex flex-wrap gap-1.5">
      {options.map(([v, t, aria, icon]) => <Chip key={v} on={value === v} label={aria} icon={icon} onClick={() => onChange(v)}>{t}</Chip>)}
    </span>
  );
}

/** a long list to choose from: a <select> with nothing left for Safari to draw (no native arrow,
 *  own chevron, explicit height, border, padding and 16 px text) */
export function SelectBox({ label, value, options, onChange, className }: { label: string; value: string; options: readonly (readonly [string, string])[]; onChange: (v: string) => void; className?: string }) {
  return (
    <span className={cn("relative inline-flex min-w-0", className)}>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full min-w-0 cursor-pointer appearance-none truncate rounded-lg border-2 border-control bg-card py-0 pl-3 pr-9 text-base text-foreground [-webkit-appearance:none]">
        {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
    </span>
  );
}

/** a text that is taken over when the field is left or Enter is pressed (today: the "change" event) */
export function Commit({ value, onCommit, className, ...rest }: { value: string; onCommit: (v: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  // after leaving the field it shows what is stored (a refused or unchanged entry comes back, as today's redraw)
  const [n, setN] = useState(0);
  return <input key={`${value}:${n}`} defaultValue={value} className={className} onBlur={(e) => { if (e.target.value !== value) { onCommit(e.target.value); setN((x) => x + 1); } }} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} {...rest} />;
}

/** a number typed as text (comma or point; parsed by decimal.ts) — never `type="number"` */
export function DecimalField({ label, value, onCommit, className }: { label: string; value: string; onCommit: (v: string) => void; className?: string }) {
  return <Commit aria-label={label} type="text" inputMode="decimal" autoComplete="off" value={value} onCommit={onCommit} className={cn(INPUT, "h-10 px-1 text-center tabular-nums", className)} />;
}

/** a product picture in a size of the picture standard; a missing file shows a calm package icon instead of an empty box */
export function ProductImage({ src, size = "mini", className }: { src: string | undefined; size?: "mini" | "row"; className?: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return <span aria-hidden data-part="no-image" className={cn(IMG[size], "grid shrink-0 place-items-center rounded bg-muted text-muted-foreground", size === "row" ? "[&_svg]:size-8" : "[&_svg]:size-5", className)}><Package /></span>;
  return <img src={src} alt="" loading="lazy" className={cn(size === "row" ? IMG.row : IMG.mini, "shrink-0 object-contain", className)} onError={() => setBroken(true)} />;
}

/** a product to pick: picture, name, id · price */
export function Pick({ selected, img, name, meta, onClick, testid }: { selected: boolean; img: string; name: string; meta: string; onClick: () => void; testid: string }) {
  return (
    <button type="button" aria-pressed={selected} data-testid={testid} onClick={onClick} className={cn("flex min-h-14 min-w-0 cursor-pointer items-center gap-3 rounded-lg border-2 border-control bg-card p-1.5 text-left", selected && "border-primary bg-accent-weak")}>
      <ProductImage src={img} />
      <span className="flex min-w-0 flex-col [overflow-wrap:anywhere]"><span className="font-semibold" data-part="name">{name}</span><span className="text-[0.85rem] text-muted-foreground" data-part="meta">{meta}</span></span>
    </button>
  );
}
