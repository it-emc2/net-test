// The UI kit: shadcn/ui components (button, input, card, alert, toaster) themed with today's
// colours, plus the few compositions the screens use everywhere.
import type { InputHTMLAttributes, ReactNode } from "react";
import { Link, type LinkProps } from "react-router";
import { cn } from "../lib/cn.js";
import { Alert } from "./alert.js";
import { Button, buttonVariants } from "./button.js";
import { Card, CardTitle } from "./card.js";
import { Input, Label } from "./input.js";
import { DropZone } from "./drop-zone.js";
import { Lightbox } from "./lightbox.js";
import { Collapsible, TabsList, TabsPanel } from "./tabs.js";
import { ChipGroup } from "./controls.js";
import { ListSelect } from "./list-select.js";

export { CHIP, CHIP_OFF, CHIP_ON, ChipGroup, Stepper, TickRow } from "./controls.js";
export { ConfirmDialog } from "./confirm-dialog.js";
export { Calendar, DateField, MonthField } from "./date-field.js";
export { ListSelect, type ListOption } from "./list-select.js";
export { NumberField, NumberInput } from "./number-input.js";
export { Alert, Button, Card, CardTitle, Collapsible, DropZone, Input, Label, Lightbox, TabsList, TabsPanel, buttonVariants };
// toasts live in ./toaster.js and are imported from there directly: the toast library is loaded
// with the first screen that needs it, not with the start script
export { cn };

/** The picture standard (UX-CHANGES U-011 A6): one size per role, everywhere — large enough to
 *  read on the tablet without zooming. Use with cn(IMG.<role>, "rounded object-cover" | "object-contain").
 *   mini    a picture beside a caption inside a button
 *   row     a picture in a list row (a chosen product, an accessory)
 *   swatch  a decor, colour or surface to choose from
 *   tile    a product in a tile to choose from
 *   product a product photo that stands for itself (height; the width follows)
 *   hero    the one big picture of the chosen product ("Ihre Auswahl"; height, the width follows)
 *  At the app's text size (18 px): 45 / 72 / 90 / 108 px, a product photo 144 px tall, the hero 234 px.
 *  Every role but `swatch` (a decor fills its box) sits on the photo plate (styles.css `.photo-plate`):
 *  white on the light theme, an inset light plate in dark mode — product photos have white backgrounds (U-059). */
export const IMG = { mini: "size-10 photo-plate", row: "size-16 photo-plate", swatch: "size-20", tile: "size-24 photo-plate", product: "h-32 photo-plate", hero: "h-52 photo-plate" } as const;

export function Page({ title, lead, children }: { title: string; lead?: string; children?: ReactNode }) {
  return (
    <main className="mx-auto grid max-w-3xl gap-4 px-4 pb-16 pt-8">
      <h1>{title}</h1>
      {lead ? <p className="text-lg text-muted-foreground">{lead}</p> : null}
      {children}
    </main>
  );
}

/** A link that looks like a secondary button. */
export function ButtonLink({ className, ...props }: LinkProps) {
  return <Link {...props} className={cn(buttonVariants({ variant: "secondary" }), className)} />;
}

/** Label + input + optional hint, wired for screen readers. */
export function Field({ label, id, hint, className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string; id: string; hint?: string | undefined }) {
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} aria-describedby={hint ? `${id}-hint` : undefined} {...rest} />
      {hint ? <p className="text-[0.95rem] text-muted-foreground" id={`${id}-hint`}>{hint}</p> : null}
    </div>
  );
}

/** @deprecated name kept for the first screens — same as Alert */
export const Notice = Alert;

/** A large tile on the Hauptmenü; `icon` (decorative) above the title. */
export function Tile({ to, title, text, icon }: { to: string; title: string; text?: string; icon?: ReactNode }) {
  return (
    <Link to={to} className="group grid min-h-24 content-center gap-1 rounded-lg border-2 border-border bg-card px-5 py-4 text-card-foreground no-underline transition-colors hover:border-accent hover:bg-accent-weak">
      {icon ? <span aria-hidden className="mb-1 grid size-12 place-items-center rounded-full bg-accent-weak text-[var(--primary-text)] group-hover:bg-card">{icon}</span> : null}
      <span className="text-xl font-bold">{title}</span>
      {text ? <span className="text-muted-foreground">{text}</span> : null}
    </Link>
  );
}

/** One question with a few answers, as large tappable pills (native radio buttons). */
export function Choices({ legend, name, options, value, onChange, required, invalid }: {
  legend: string; name: string; value: string | undefined; required?: boolean | undefined; invalid?: boolean | undefined;
  options: readonly { value: string; label: string }[]; onChange: (value: string) => void;
}) {
  return (
    <fieldset className={cn("m-0 grid min-w-0 gap-1.5 border-0 p-0", invalid && "rounded-lg outline outline-2 outline-offset-4 outline-destructive")}>
      <legend className="mb-1.5 p-0 font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={o.value} className="inline-flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border-2 border-input bg-card px-4 has-[:checked]:border-primary has-[:checked]:bg-accent-weak has-[:checked]:font-bold">
            <input type="radio" className="size-5 accent-[var(--primary)]" name={name} value={o.value} checked={value === o.value} required={required} aria-invalid={invalid || undefined} onChange={() => onChange(o.value)} />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** An on/off switch (a native checkbox, so it works with keyboard and screen readers as it is).
 *  The track is drawn 1¾ rem high; the tap area (the transparent checkbox) is the full 3 × 3 rem. */
export function Switch({ id, checked, onChange, label }: { id: string; checked: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <span className="relative inline-block h-12 w-12 shrink-0">
      <input id={id} type="checkbox" role="switch" aria-label={label} checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0" />
      <span aria-hidden className="absolute inset-x-0 top-1/2 h-7 -translate-y-1/2 rounded-full bg-input transition-colors peer-checked:bg-primary peer-focus-visible:outline-3 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring" />
      <span aria-hidden className="absolute left-0.5 top-1/2 size-6 -translate-y-1/2 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
    </span>
  );
}

/** A tick box with a large tappable row. */
export function Check({ id, checked, onChange, disabled, children }: { id: string; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean | undefined; children: ReactNode }) {
  return (
    <label htmlFor={id} className={cn("flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border-2 border-input bg-card px-4 py-2 has-[:checked]:border-primary has-[:checked]:bg-accent-weak has-[:checked]:font-bold", disabled && "cursor-default opacity-60")}>
      <input id={id} type="checkbox" className="size-5 shrink-0 accent-[var(--primary)]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

const CONTROL = "w-full rounded-lg border-2 border-input bg-card px-3.5 text-foreground placeholder:text-muted-foreground";

/** Label + one answer of several, never the native <select> (U-174: Safari on the iPad draws it as
 *  its own wheel): up to six short answers as chips, longer lists as our own list that opens in place
 *  (list-select.tsx). An option with the value "" ("Bitte wählen") is the empty state, not a chip.
 *  The admin pages (used at a desk) keep their native lists in features/admin. */
export function SelectField({ label, id, value, onChange, options, display = "auto" }: {
  label: string; id: string; value: string; onChange: (value: string) => void; options: readonly { value: string; label: string }[];
  /** "auto": chips for up to six answers of at most 24 characters, else the list */
  display?: "auto" | "chips" | "list";
}) {
  const answers = options.filter((o) => o.value !== "");
  const chips = display === "chips" || (display === "auto" && answers.length <= 6 && answers.every((o) => o.label.length <= 24));
  if (chips) return <ChipGroup id={id} legend={label} name={id} options={answers} value={value} onChange={onChange} />;
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <ListSelect id={id} value={value} options={options} onChange={onChange} className="w-full" />
    </div>
  );
}

/** Label + multi-line text. */
export function TextAreaField({ label, id, value, onChange, placeholder, rows = 4 }: { label: string; id: string; value: string; onChange: (value: string) => void; placeholder?: string; rows?: number }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <textarea id={id} rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={cn(CONTROL, "py-2.5")} />
    </div>
  );
}
