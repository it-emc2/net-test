// A number typed as text (U-174, shared/ui/README.md rule 4). `type="number"` on the iPad: with the
// German keyboard the decimal comma can make the field's value come back empty, and the PC shows
// spinner arrows. Our field is `type="text"` with the right keypad; these rules clean what is typed.
//  - only digits, one decimal separator (comma or point; only where decimals are allowed) and a
//    leading minus (only where negative values are allowed)
//  - STORED with a point, as `type="number"` stored it (`25.5`), so the rules and the payload see no
//    change; what the user typed stays on screen (comma included), a value set from outside is shown as stored

export interface NumberKind { decimals?: boolean | undefined; negative?: boolean | undefined }

/** what is left of a typed text: digits, the first separator (when decimals are allowed), a leading minus */
export function cleanNumber(raw: string, { decimals = false, negative = false }: NumberKind = {}): string {
  let s = raw.replace(/\s+/g, "");
  const minus = negative && s.startsWith("-");
  s = s.replace(/[^\d.,]/g, "");
  if (!decimals) s = s.replace(/[.,]/g, "");
  else {
    const i = s.search(/[.,]/);
    if (i >= 0) s = s.slice(0, i + 1) + s.slice(i + 1).replace(/[.,]/g, "");
  }
  return (minus ? "-" : "") + s;
}

/** the value to store: the decimal comma becomes a point (`25,5` → `25.5`) */
export const storedNumber = (shown: string): string => shown.replace(",", ".");

/** a stored value as the field shows it: as stored (as `type="number"` showed it; e.g. a suggested
 *  distance `12.3`) — only what the user types keeps its comma on screen */
export const shownNumber = (stored: unknown): string => (stored == null ? "" : String(stored));
