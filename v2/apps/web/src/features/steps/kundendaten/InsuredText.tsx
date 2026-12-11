// A birth date / Versichertennummer / „Pflegegrad seit“ field of the offer with its check (insured.ts):
// the German message under the field once it is left (or when it opens with an invalid value), the
// field marked invalid; a valid Versichertennummer is stored normalised when the field is left.
// `kind` (U-174): "birth" — our own date field (typed TT.MM.JJJJ, stored JJJJ-MM-TT as before),
// "month" — month tiles and the year (stored JJJJ-MM as before). Without `kind`: a text field.
import { useState, type ComponentProps } from "react";
import { useOfferField, useOfferStore } from "../../offer/index.js";
import { OfferDate, OfferMonth, OfferText } from "../fields.js";
import { insuredError, onLeave } from "./insured.js";

export function InsuredText({ section, name, kind, ...rest }: ComponentProps<typeof OfferText> & { kind?: "birth" | "month" }) {
  const value = useOfferField<string>(section, name) ?? "";
  const [typing, setTyping] = useState(false);
  const error = typing ? null : insuredError(name, value);
  const id = `${section}-${name}`;
  const typed = { section, name, label: rest.label, error, onFocus: () => setTyping(true), onCommit: () => setTyping(false) };
  if (kind === "birth") return <OfferDate {...typed} kind="birth" />;
  if (kind === "month") return <OfferMonth {...typed} />;
  return (
    <div className="grid gap-1.5">
      <OfferText
        section={section} name={name} {...rest}
        onFocus={() => setTyping(true)}
        onCommit={(v) => {
          setTyping(false);
          const next = onLeave(name, v);
          if (next !== v) useOfferStore.getState().patch(section as never, { [name]: next } as never);
        }}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      {error ? <p id={`${id}-error`} role="alert" data-testid={`${id}-error`} className="m-0 font-semibold text-destructive">{error}</p> : null}
    </div>
  );
}
