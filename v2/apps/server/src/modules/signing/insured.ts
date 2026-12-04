// The insured person's typed data on the signing forms (owner 2026-12-03; rules: @oc/domain insured-data).
// The customer types birth date, Versichertennummer and „Pflegegrad seit“ into the Vollmacht /
// Abtretung. Today's signing page (legacy HTML/JS, served unchanged — ADR 021) has no checks of its
// own, so the server checks them where it receives them (POST /api/signing/:token/documents/:key):
//  - a filled value that is invalid → 400 with the German message (the page shows it under the
//    document, like a missing field); the customer corrects the field and signs again
//  - a valid value is stored normalised (`TT.MM.JJJJ`, `A123456789`, `MM/JJJJ`)
// And for print (Vollmacht / Abtretung PDF and screen view) every stored value that can be read is
// shown normalised; the stored data stays as it is. The ported templates themselves stay verbatim
// copies of legacy (documents/ported/signing-docs.ts): the values are formatted before they get there.
import { checkBirthDate, checkKvnr, checkPflegegradSeit, formatBirthDate, formatKvnr, formatPflegegradSeit, type Checked } from "@oc/domain";

type Fields = Record<string, any>;
const CHECKS: [string, (v: unknown) => Checked][] = [
  ["geburtsdatum", (v) => checkBirthDate(v)],
  ["kk_versichertennr", (v) => checkKvnr(v)],
  ["kk_pflegegradSeit", (v) => checkPflegegradSeit(v)],
];

/** the messages of the invalid filled fields of a form (resolved values: prefill + edits), in field
 *  order; only the fields the form shows (`shown`: its required-field keys); [] = fine */
export function insuredFieldProblems(fields: Fields, shown: readonly string[]): string[] {
  return CHECKS.filter(([k]) => shown.includes(k)).map(([k, check]) => check(fields[k]).error).filter((e): e is string => !!e);
}

/** the customer's edits with every valid insured value normalised (a copy; other fields untouched) */
export function normalisedEdits(edited: Fields): Fields {
  const out = { ...edited };
  for (const [k, check] of CHECKS) {
    if (typeof out[k] !== "string" || !out[k].trim()) continue;
    const c = check(out[k]);
    if (!c.error) out[k] = c.value;
  }
  return out;
}

const fmt = (o: Fields | undefined, keys: Record<string, (v: unknown) => string>): Fields | undefined => {
  if (!o || typeof o !== "object") return o;
  const out = { ...o };
  for (const [k, f] of Object.entries(keys)) if (typeof out[k] === "string" && out[k]) out[k] = f(out[k]);
  return out;
};

const plain = (v: any) => (v && typeof v.toObject === "function" ? v.toObject() : v); // a mongoose document spreads into its internals

/**
 * The request and the document as the templates should print them: birth dates `TT.MM.JJJJ`,
 * „Pflegegrad seit“ `MM/JJJJ`, KVNR `A123456789` — where the stored value can be read; anything
 * else as stored. Copies only; nothing stored changes.
 */
export function printable<S extends Fields, D extends Fields | null | undefined>(srIn: S, docIn: D): { sr: S; doc: D } {
  const sr = plain(srIn), doc = plain(docIn);
  const k = sr?.payloadSnapshot?.Kundendaten;
  const outSr = {
    ...sr,
    prefill: fmt(sr?.prefill, { geburtsdatum: (v) => formatBirthDate(v) }),
    ...(k ? {
      payloadSnapshot: {
        ...sr.payloadSnapshot,
        Kundendaten: fmt(k, {
          kk_geburtsdatum: (v) => formatBirthDate(v), partnerGeburtsdatum: (v) => formatBirthDate(v), ah_geburtsdatum: (v) => formatBirthDate(v),
          kk_pflegegradSeit: formatPflegegradSeit, partnerPflegegradSeit: formatPflegegradSeit,
          kk_versichertennr: formatKvnr, partnerKvnr: formatKvnr,
        }),
      },
    } : {}),
  } as S;
  const outDoc = (doc && typeof doc === "object"
    ? { ...doc, editedFields: fmt(doc.editedFields, { geburtsdatum: (v) => formatBirthDate(v), kk_pflegegradSeit: formatPflegegradSeit, kk_versichertennr: formatKvnr }) }
    : doc) as D;
  return { sr: outSr, doc: outDoc };
}
