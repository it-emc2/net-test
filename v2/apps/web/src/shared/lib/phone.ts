// A phone number as typed → what a tel: link dials. Today's rule (script.js normalizePhoneHref):
// trimmed, everything but "+" and digits dropped ("+49 9281 / 000-001" → "+499281000001").

/** the number as dialled: "+" and digits only ("" for nothing) */
export const phoneDigits = (value: unknown): string => String(value ?? "").trim().replace(/[^+\d]/g, "");

/** "tel:<digits>", or "" when no digit is left — then there is nothing to call */
export function telHref(value: unknown): string {
  const d = phoneDigits(value);
  return /\d/.test(d) ? `tel:${d}` : "";
}
