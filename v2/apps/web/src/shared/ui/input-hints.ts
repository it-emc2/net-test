// The iPad keyboard's helpers per kind of text field (U-174). Safari on the iPad corrects, capitalises
// and suggests in every text field unless told otherwise — a customer's name "corrected" into a word,
// a Versichertennummer starting with a capital it did not want, autofill offering the rep's own address.
//  - numbers, e-mail, phone, web addresses, IDs (Versichertennummer, KVNR, IBAN, PLZ, …): no capitals,
//    no correction, no spelling marks
//  - names and addresses: Capital Per Word, no correction, no spelling marks
//  - other text: capital at the start of a sentence, no correction, no spelling marks
//  - autofill (`autoComplete`) off: the fields hold the customer's data, not the user's (sign-in fields
//    set their own value and keep it)
// A value the screen passes itself always wins (the hints are spread before the screen's props).
import type { InputHTMLAttributes } from "react";

type Hints = Pick<InputHTMLAttributes<HTMLInputElement>, "autoCapitalize" | "autoCorrect" | "spellCheck" | "autoComplete">;

const PLAIN_TYPES = new Set(["email", "tel", "url", "number", "password", "date", "month", "time", "datetime-local", "search"]);
const PLAIN_MODES = new Set(["numeric", "decimal", "tel", "email", "url"]);
const ID_NAMES = /versichert|kvnr|iban|bic|postal|zip|plz|nummer|number|(^|[_-])nr$|code$|email|mail|phone|telefon|tel$|url|login|user/i;
const WORD_NAMES = /name|street|strasse|straße|city|stadt|ort$|state|land|adresse|address|deployment|einsatzort|salutation|anrede/i;

export function typingHints(p: Pick<InputHTMLAttributes<HTMLInputElement>, "type" | "inputMode" | "name" | "id">): Hints {
  const type = p.type ?? "text";
  if (type === "checkbox" || type === "radio" || type === "file" || type === "range" || type === "color" || type === "hidden" || type === "button" || type === "submit") return {};
  const key = `${p.name ?? ""} ${p.id ?? ""}`;
  const base = { autoCorrect: "off", spellCheck: false, autoComplete: "off" } as const;
  if (PLAIN_TYPES.has(type) || (p.inputMode && PLAIN_MODES.has(p.inputMode)) || ID_NAMES.test(key)) return { ...base, autoCapitalize: "off" };
  if (WORD_NAMES.test(key)) return { ...base, autoCapitalize: "words" };
  return { ...base, autoCapitalize: "sentences" };
}
