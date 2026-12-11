// A number field as text with the right keypad (U-174; rules: number-rules.ts) — instead of
// `type="number"`, which loses the decimal comma on the iPad and shows spinner arrows on the PC.
// `onValue` gets the cleaned value with a point (as `type="number"` gave it); a typed comma stays on screen.
import { useEffect, useRef, useState, type ComponentProps } from "react";
import { cn } from "../lib/cn.js";
import { Input, Label } from "./input.js";
import { cleanNumber, shownNumber, storedNumber } from "./number-rules.js";

export function NumberInput({ value, onValue, decimals = false, negative = false, ...rest }: Omit<ComponentProps<"input">, "type" | "value" | "onChange" | "inputMode"> & {
  value: string | number | undefined | null; onValue: (value: string) => void;
  /** a decimal separator is allowed (comma or point) */
  decimals?: boolean;
  /** a leading minus is allowed */
  negative?: boolean;
}) {
  const kind = { decimals, negative };
  const stored = value == null ? "" : String(value);
  const [text, setText] = useState(() => shownNumber(stored));
  const last = useRef(stored);
  useEffect(() => {
    if (stored === last.current) return;
    last.current = stored;
    setText(shownNumber(stored));
  }, [stored]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Input
      type="text" inputMode={decimals ? "decimal" : "numeric"} {...rest} value={text}
      onChange={(e) => {
        const t = cleanNumber(e.target.value, kind);
        setText(t);
        const v = storedNumber(t);
        last.current = v;
        onValue(v);
      }}
    />
  );
}

/** Label + number field + optional hint (as `Field`, for a number) */
export function NumberField({ label, id, hint, className, ...rest }: ComponentProps<typeof NumberInput> & { label: string; id: string; hint?: string | undefined }) {
  return (
    <div className={cn("grid gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      <NumberInput id={id} aria-describedby={hint ? `${id}-hint` : undefined} {...rest} />
      {hint ? <p className="text-[0.95rem] text-muted-foreground" id={`${id}-hint`}>{hint}</p> : null}
    </div>
  );
}
