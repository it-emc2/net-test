// The insured person's typed data (owner 2026-12-03): birth date, „Pflegegrad seit“ and the
// Versichertennummer (KVNR) — one pure rule set for the web app's fields, the signing form (server
// side and the React page), the Vollmacht / Abtretung print and the Kassenantrag.
//  - every field stays optional where it is optional today: an empty value is never an error
//  - birth date: `12122000`, `121200`, `12.12.2000`, `1.2.1940`, `12/12/2000`, `12-12-2000`,
//    `2000-12-12` (also with a time) → `TT.MM.JJJJ`. A 2-digit year is read as 19xx unless that would
//    be older than the oldest allowed age, then 20xx (our customers are mostly elderly: `05.03.24`
//    → 1924, `12.12.00` → 2000). Impossible dates (31.02.), future dates and ages over 120 are invalid
//  - „Pflegegrad seit“: stored by the app's month field as `JJJJ-MM`, typed on the signing form
//    freely → printed `MM/JJJJ` (`2024-03`, `2024-03-15`, `03/2024`, `3.2024`, `03-2024`,
//    `15.03.2024`). A year alone (`2024`) is accepted and kept as typed (a customer may not know the
//    month). A month or year in the future or before 1995 (start of the Pflegeversicherung) is invalid
//  - KVNR: one letter + 9 digits; lower case, spaces, dashes and dots are accepted on input → `A123456789`
//  - print rule: a value that can be read is printed normalised; anything else is printed as stored
//    (the stored data is never changed by printing)

/** the oldest age accepted for a birth date */
export const MAX_AGE_YEARS = 120;
/** the Pflegeversicherung started 1995: an earlier „Pflegegrad seit“ is a typing error */
export const PFLEGEGRAD_SEIT_MIN_YEAR = 1995;

export const INSURED_TEXT = {
  birthDateInvalid: "Bitte ein gültiges Geburtsdatum eingeben (TT.MM.JJJJ).",
  birthDateFuture: "Das Geburtsdatum darf nicht in der Zukunft liegen.",
  birthDateTooOld: `Bitte das Geburtsdatum prüfen (älter als ${MAX_AGE_YEARS} Jahre).`,
  sinceInvalid: "Bitte bei „Pflegegrad seit“ Monat und Jahr angeben (MM/JJJJ).",
  sinceFuture: "„Pflegegrad seit“ darf nicht in der Zukunft liegen.",
  sinceTooEarly: `Bitte „Pflegegrad seit“ prüfen (frühestens ${PFLEGEGRAD_SEIT_MIN_YEAR}).`,
  kvnrInvalid: "Die Versichertennummer besteht aus einem Buchstaben und 9 Ziffern (z. B. A123456789).",
} as const;

/** a checked value: `value` the normalised form (when it could be read), `error` a German message or null */
export interface Checked { value: string; error: string | null }

const str = (v: unknown) => (v == null ? "" : String(v)).trim();
const pad = (n: number) => String(n).padStart(2, "0");
/** today in Berlin as y/m/d (the documents and the customers are in Germany) */
function todayYmd(now: Date): { y: number; m: number; d: number } {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(now).split("-").map(Number) as [number, number, number];
  return { y, m, d };
}
const validDay = (y: number, m: number, d: number) => {
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
};
const ageOn = (y: number, m: number, d: number, t: { y: number; m: number; d: number }) => t.y - y - (t.m < m || (t.m === m && t.d < d) ? 1 : 0);

/** the parts of a typed date before any century is chosen: `2000-12-12` (also with a time),
 *  `12.12.2000`, `1.2.40`, `12/12/2000`, `12-12-2000`, `12122000`, `121200`. `twoDigit` marks a
 *  two-digit year (`y` is then 0…99). Not checked against the calendar. Shared by every date rule
 *  (birth date here, the app's own date field in apps/web shared/ui/date-rules.ts). */
export function parseDateParts(v: unknown): { y: number; m: number; d: number; twoDigit: boolean } | null {
  const s = str(v);
  if (!s) return null;
  let r: RegExpExecArray | null;
  if ((r = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(s))) return { y: +r[1]!, m: +r[2]!, d: +r[3]!, twoDigit: false };
  if ((r = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})$/.exec(s.replace(/\s+/g, "")))) return { d: +r[1]!, m: +r[2]!, y: +r[3]!, twoDigit: r[3]!.length === 2 };
  if ((r = /^(\d{2})(\d{2})(\d{4}|\d{2})$/.exec(s))) return { d: +r[1]!, m: +r[2]!, y: +r[3]!, twoDigit: r[3]!.length === 2 };
  return null;
}

/** a real calendar day (no 31.02., no month 13) */
export const isCalendarDay = validDay;

/** the calendar date a typed birth date stands for, or null when it cannot be read (impossible dates included) */
export function parseBirthDate(v: unknown, now: Date = new Date()): { y: number; m: number; d: number } | null {
  const p = parseDateParts(v);
  if (!p) return null;
  let { y } = p;
  const { m, d } = p;
  if (p.twoDigit) {
    const t = todayYmd(now);
    y = 1900 + y;
    if (ageOn(y, m, d, t) > MAX_AGE_YEARS) y += 100;
  }
  return validDay(y, m, d) ? { y, m, d } : null;
}

/** a typed birth date checked: normalised `TT.MM.JJJJ`; empty → fine */
export function checkBirthDate(v: unknown, now: Date = new Date()): Checked {
  const s = str(v);
  if (!s) return { value: "", error: null };
  const p = parseBirthDate(s, now);
  if (!p) return { value: s, error: INSURED_TEXT.birthDateInvalid };
  const value = `${pad(p.d)}.${pad(p.m)}.${p.y}`;
  const t = todayYmd(now);
  if (p.y > t.y || (p.y === t.y && (p.m > t.m || (p.m === t.m && p.d > t.d)))) return { value, error: INSURED_TEXT.birthDateFuture };
  if (ageOn(p.y, p.m, p.d, t) > MAX_AGE_YEARS) return { value, error: INSURED_TEXT.birthDateTooOld };
  return { value, error: null };
}

/** for print: `TT.MM.JJJJ` when it can be read, else as stored */
export function formatBirthDate(v: unknown, now: Date = new Date()): string {
  const s = str(v);
  const p = parseBirthDate(s, now);
  return p ? `${pad(p.d)}.${pad(p.m)}.${p.y}` : s;
}

/** the month a typed „Pflegegrad seit“ stands for, or null */
export function parsePflegegradSeit(v: unknown): { y: number; m: number } | null {
  const s = str(v).replace(/\s+/g, "");
  let r: RegExpExecArray | null, y: number, m: number;
  if ((r = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?(?:T.*)?$/.exec(s))) { y = +r[1]!; m = +r[2]!; if (r[3] && !validDay(y, m, +r[3])) return null; }
  else if ((r = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s))) { y = +r[3]!; m = +r[2]!; if (!validDay(y, m, +r[1]!)) return null; }
  else if ((r = /^(\d{1,2})[./-](\d{4})$/.exec(s))) { m = +r[1]!; y = +r[2]!; }
  else return null;
  return m >= 1 && m <= 12 ? { y, m } : null;
}

/** a typed „Pflegegrad seit“ checked: normalised `MM/JJJJ`; empty → fine */
export function checkPflegegradSeit(v: unknown, now: Date = new Date()): Checked {
  const s = str(v);
  if (!s) return { value: "", error: null };
  const t = todayYmd(now);
  // a year alone (the customer on the signing form may not know the month): kept as typed
  if (/^\d{4}$/.test(s)) {
    const y = +s;
    return { value: s, error: y > t.y ? INSURED_TEXT.sinceFuture : y < PFLEGEGRAD_SEIT_MIN_YEAR ? INSURED_TEXT.sinceTooEarly : null };
  }
  const p = parsePflegegradSeit(s);
  if (!p) return { value: s, error: INSURED_TEXT.sinceInvalid };
  const value = `${pad(p.m)}/${p.y}`;
  if (p.y > t.y || (p.y === t.y && p.m > t.m)) return { value, error: INSURED_TEXT.sinceFuture };
  if (p.y < PFLEGEGRAD_SEIT_MIN_YEAR) return { value, error: INSURED_TEXT.sinceTooEarly };
  return { value, error: null };
}

/** for print: `MM/JJJJ` when it can be read, else as stored */
export function formatPflegegradSeit(v: unknown): string {
  const s = str(v);
  const p = parsePflegegradSeit(s);
  return p ? `${pad(p.m)}/${p.y}` : s;
}

/** a typed Versichertennummer checked: `A123456789`; empty → fine */
export function checkKvnr(v: unknown): Checked {
  const s = str(v);
  if (!s) return { value: "", error: null };
  const compact = s.replace(/[\s.\-–]+/g, "").toUpperCase();
  return /^[A-Z]\d{9}$/.test(compact) ? { value: compact, error: null } : { value: s, error: INSURED_TEXT.kvnrInvalid };
}

/** for print: `A123456789` when valid, else as stored */
export const formatKvnr = (v: unknown): string => { const c = checkKvnr(v); return c.error ? str(v) : c.value; };
