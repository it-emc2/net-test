// Cents rule of the accounting API (ADR 047): every amount is an integer number of cents,
// `Math.round(x * 100)` of a value the pricing engine already rounded to 2 decimals (round2).
// The engine's values are cent values up to float noise (1e-12), so this rounding only removes
// that noise — it never decides a half cent. A value that is missing or not a finite number
// gives null: the caller then says why, it never substitutes 0.

/** euros (engine value) → whole cents; null when the value is absent or not a finite number */
export function toCents(euros: unknown): number | null {
  if (euros === null || euros === undefined || euros === "") return null;
  const n = typeof euros === "number" ? euros : Number(euros);
  if (!Number.isFinite(n)) return null;
  const c = Math.round(n * 100);
  return Object.is(c, -0) ? 0 : c;
}

/** a finite number, else null (hours, quantities, rates — never parsed out of label text) */
export function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** a value that is null for a stated reason (machine-readable) */
export interface NullReason { reason: string; detail?: string }
