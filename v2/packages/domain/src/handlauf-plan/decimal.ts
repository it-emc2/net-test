// Handlauf: a number typed on the iPad or the PC. The field is `type="text"` with
// `inputMode="decimal"` (shared/ui/README.md), so the keyboard may give a comma or a point —
// both are taken. Pure.

/** "3,5" / "3.5" / " 3 " → the number; anything else (empty, letters, two separators) → null */
export function parseDecimal(raw: string): number | null {
  const s = String(raw).trim().replace(",", ".");
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

/** a number the German way, without trailing zeros: 3.5 → "3,5", 4 → "4" */
export const formatDecimal = (v: number): string => String(Math.round(v * 100) / 100).replace(".", ",");
