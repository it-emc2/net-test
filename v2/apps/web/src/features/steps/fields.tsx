// Inputs bound to ONE field of the offer. Each reads only its own value (narrow selector), so
// typing in one field re-renders that field and nothing else (ADR 026).
import type { InputHTMLAttributes } from "react";
import { useOfferField, useOfferStore } from "../offer/index.js";
import { Choices, DateField, Field, MonthField } from "../../shared/ui/index.js";

type Section = Parameters<ReturnType<typeof useOfferStore.getState>["patch"]>[0];
const patch = (section: string, fields: Record<string, unknown>) => useOfferStore.getState().patch(section as Section, fields as never);

export function OfferText({ section, name, label, onValue, onCommit, ...rest }: {
  section: string; name: string; label: string;
  /** replaces the plain "store the value" — for a field that changes more than itself */
  onValue?: (value: string) => void;
  /** called when the field is left (today's UI reacts to some fields only then) */
  onCommit?: (value: string) => void;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "name" | "value" | "onChange" | "onBlur" | "id">) {
  const value = useOfferField<string>(section, name) ?? "";
  return (
    <Field
      label={label} id={`${section}-${name}`} name={name} value={value}
      onChange={(e) => (onValue ? onValue(e.target.value) : patch(section, { [name]: e.target.value }))}
      {...(onCommit ? { onBlur: (e: React.FocusEvent<HTMLInputElement>) => onCommit(e.target.value) } : {})}
      {...rest}
    />
  );
}

/** a date of the offer, typed (U-174; stored `JJJJ-MM-TT` as before). `calendar`: „Heute“ and the month grid. */
export function OfferDate({ section, name, label, kind = "offer", calendar, required, error, onFocus, onCommit }: {
  section: string; name: string; label: string; kind?: "birth" | "offer"; calendar?: boolean; required?: boolean;
  error?: string | null | undefined; onFocus?: () => void; onCommit?: (value: string) => void;
}) {
  const value = useOfferField<string>(section, name) ?? "";
  return (
    <DateField
      id={`${section}-${name}`} label={label} value={String(value)} kind={kind} calendar={calendar} required={required} error={error}
      onChange={(v) => patch(section, { [name]: v })} {...(onFocus ? { onFocus } : {})} {...(onCommit ? { onBlur: onCommit } : {})}
    />
  );
}

/** a month of the offer: month tiles + the year typed (U-174; stored `JJJJ-MM` as before) */
export function OfferMonth({ section, name, label, error, onFocus, onCommit }: {
  section: string; name: string; label: string; error?: string | null | undefined; onFocus?: () => void; onCommit?: (value: string) => void;
}) {
  const value = useOfferField<string>(section, name) ?? "";
  return (
    <MonthField
      id={`${section}-${name}`} label={label} value={String(value)} error={error}
      onChange={(v) => patch(section, { [name]: v })} {...(onFocus ? { onFocus } : {})} {...(onCommit ? { onBlur: onCommit } : {})}
    />
  );
}

type Option = string | { value: string; label: string };
const opt = (o: Option) => (typeof o === "string" ? { value: o, label: o } : o);

export function OfferChoice({ section, name, label, options, required, onChoose }: {
  section: string; name: string; label: string; options: readonly Option[]; required?: boolean;
  /** replaces the plain "store the value" — for a choice that changes more than its own field */
  onChoose?: (value: string) => void;
}) {
  const value = useOfferField<string>(section, name);
  return (
    <Choices
      legend={label} name={`${section}-${name}`} options={options.map(opt)} value={value} required={required}
      onChange={(v) => (onChoose ? onChoose(v) : patch(section, { [name]: v }))}
    />
  );
}
