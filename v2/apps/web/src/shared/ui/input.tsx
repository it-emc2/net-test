import type { ComponentProps } from "react";
import { cn } from "../lib/cn.js";
import { typingHints } from "./input-hints.js";

// Password managers stay out of every field that is not a sign-in field (owner 2026-12-04). LastPass
// put its „···“ icon next to the focused field as an element of its own (`data-lastpass-icon-root`):
// in a label + field cell that is one more row, so the row grew and the field beside it was
// stretched and pushed down. These attributes are each manager's documented "not for you" mark
// (LastPass, 1Password, Bitwarden, Dashlane). Sign-in fields keep the managers.
const CREDENTIAL = /username|password|one-time-code/;
const NO_PASSWORD_MANAGER = { "data-lpignore": "true", "data-1p-ignore": "true", "data-bwignore": "true", "data-form-type": "other" } as const;
export const passwordManagerMarks = (type?: string, autoComplete?: string) => (type === "password" || CREDENTIAL.test(autoComplete ?? "") ? {} : NO_PASSWORD_MANAGER);

/** A text field. The iPad's keyboard helpers (autocorrect, capitals, spelling, autofill) are set per
 *  kind of field (input-hints.ts, U-174); a value passed by the screen wins. */
export function Input({ className, ...props }: ComponentProps<"input">) {
  return (
    <input
      {...passwordManagerMarks(props.type, props.autoComplete)}
      {...typingHints(props)}
      className={cn(
        "min-h-12 w-full rounded-lg border-2 border-input bg-card px-3.5 text-foreground placeholder:text-muted-foreground",
        "aria-[invalid=true]:border-destructive aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-destructive/40 disabled:opacity-60",
        className,
      )}
      {...props}
    />
  );
}

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("font-semibold", className)} {...props} />;
}
