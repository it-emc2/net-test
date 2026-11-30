// Admin „Kassenantrag – Auswahl ‚Was fällt schwer?‘“ (KASSENANTRAG-PLAN §15): the chips every rep is
// offered (confirmed) and the own points reps typed (proposed, waiting). „Übernehmen“ moves a
// proposed one to the confirmed list, „Verwerfen“ drops it, „Entfernen“ takes a confirmed one away,
// a typed entry is added to the confirmed list. Each change is saved at once (PUT replaces both
// lists; the server cleans and de-duplicates again). Only while the server's switch is on.
import { KASSENANTRAG_CHIP_MAX } from "@oc/domain";

export interface ChipLists { confirmed: string[]; proposed: string[] }

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const has = (list: readonly string[], t: string) => list.some((x) => same(x, t));
export const cleanChip = (typed: string): string => typed.trim().replace(/\s+/g, " ").slice(0, KASSENANTRAG_CHIP_MAX).trim();

export function confirmChip(l: ChipLists, text: string): ChipLists {
  return { confirmed: has(l.confirmed, text) ? [...l.confirmed] : [...l.confirmed, text], proposed: l.proposed.filter((p) => !same(p, text)) };
}
export const discardChip = (l: ChipLists, text: string): ChipLists => ({ confirmed: [...l.confirmed], proposed: l.proposed.filter((p) => !same(p, text)) });
export const removeChip = (l: ChipLists, text: string): ChipLists => ({ confirmed: l.confirmed.filter((c) => !same(c, text)), proposed: [...l.proposed] });
/** a typed entry: null when empty or already confirmed; a waiting proposal of the same text is taken over */
export function addChip(l: ChipLists, typed: string): ChipLists | null {
  const t = cleanChip(typed);
  if (!t || has(l.confirmed, t)) return null;
  return confirmChip(l, t);
}
