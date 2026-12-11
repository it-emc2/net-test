// Our own list to choose from (U-174): replaces the native <select>, which Safari on the iPad draws as
// its own wheel. A button shows the chosen entry; a tap opens the list in place under it (scrolls
// inside, closes on a tap outside, Escape or a choice). Keyboard: ↓ / ↑ / Enter / Space open; in the
// list ↓ / ↑ / Home / End move, Enter / Space choose, Escape / Tab close. ARIA: combobox + listbox.
// `SelectField` (index.tsx) picks chips for a few short answers and this list for longer ones.
import { Check, ChevronDown } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { cn } from "../lib/cn.js";

export interface ListOption { value: string; label: string }

export function ListSelect({ id, value, options, onChange, label, labelledBy, placeholder = "Bitte wählen", size = "default", className, disabled }: {
  id?: string | undefined; value: string; options: readonly ListOption[]; onChange: (value: string) => void;
  /** the accessible name when no <label> points at the button */
  label?: string | undefined; labelledBy?: string | undefined;
  placeholder?: string; size?: "default" | "compact"; className?: string | undefined; disabled?: boolean | undefined;
}) {
  const auto = useId();
  const listId = `${id ?? auto}-list`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const chosen = options.findIndex((o) => o.value === value);
  const shown = chosen >= 0 ? options[chosen]!.label : placeholder;

  const show = () => { if (disabled || !options.length) return; setActive(Math.max(0, chosen)); setOpen(true); };
  const close = (focus = true) => { setOpen(false); if (focus) button.current?.focus(); };
  const pick = (i: number) => { const o = options[i]; close(); if (o && o.value !== value) onChange(o.value); };
  useEffect(() => {
    if (!open) return;
    list.current?.focus();
  }, [open]);
  useEffect(() => {
    if (open) list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [open, active]);

  const onListKey = (e: KeyboardEvent) => {
    const last = options.length - 1;
    const move: Record<string, number> = { ArrowDown: Math.min(last, active + 1), ArrowUp: Math.max(0, active - 1), Home: 0, End: last };
    if (e.key in move) { e.preventDefault(); setActive(move[e.key]!); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(active); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "Tab") close(false);
  };
  const compact = size === "compact";
  return (
    <span className={cn("relative inline-flex min-w-0", className)}>
      <button
        ref={button} id={id} type="button" role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={listId}
        aria-label={label} aria-labelledby={labelledBy} disabled={disabled} data-value={value}
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => { if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); show(); } }}
        className={cn(
          "flex w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-lg border-2 bg-card text-left text-base text-foreground disabled:cursor-default disabled:opacity-60",
          compact ? "h-10 border-control pl-3 pr-2" : "min-h-12 border-input px-3.5",
        )}
      >
        <span className={cn("min-w-0 truncate", chosen < 0 && "text-muted-foreground")} data-part="value">{shown}</span>
        <ChevronDown aria-hidden className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <>
          {/* a tap anywhere outside closes the list (no document listener: a transparent layer under it) */}
          <span aria-hidden className="fixed inset-0 z-30" data-testid="list-outside" onClick={() => close(false)} />
          <ul
            ref={list} id={listId} role="listbox" tabIndex={-1} aria-label={label} aria-labelledby={labelledBy}
            aria-activedescendant={`${listId}-${active}`} onKeyDown={onListKey}
            className="absolute left-0 top-full z-40 m-0 mt-1 max-h-72 min-w-full list-none overflow-y-auto overscroll-contain rounded-lg border-2 border-border bg-card p-1 shadow-xl outline-none"
          >
            {options.map((o, i) => {
              const on = o.value === value;
              return (
                <li
                  key={o.value} id={`${listId}-${i}`} role="option" aria-selected={on} data-index={i} data-value={o.value}
                  onClick={() => pick(i)} onPointerMove={() => setActive(i)}
                  className={cn("flex min-h-11 cursor-pointer select-none items-center gap-2 rounded-md px-3 text-base", i === active && "bg-muted", on && "font-semibold")}
                >
                  <Check aria-hidden className={cn("size-4 shrink-0", on ? "text-primary-text" : "invisible")} />
                  <span className="min-w-0">{o.label}</span>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </span>
  );
}
