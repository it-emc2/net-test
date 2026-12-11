// The rules of our own date and month fields (U-174, owner work order 2026-12-11): the field workers
// type a date with the numeric keypad instead of Safari's date wheel. Pure functions, no React.
//  - shown as `TT.MM.JJJJ`; the dots are set while typing (only when the digits are typed without
//    separators — a separator typed by hand is kept as typed and read when the field is left)
//  - read tolerantly when the field is left: `1.3.45`, `01.03.1945`, `010345`, `01031945`, `1/3/45`,
//    `1-3-1945` → 01.03.1945. The reading itself is the one of @oc/domain (parseDateParts — the same
//    as the signing form and the documents), only the century of a two-digit year depends on the field:
//      birth date  the rule of @oc/domain parseBirthDate (19xx; 20xx only for an age over 120)
//      offer date  the current century (20xx)
//  - an impossible date (31.02., month 13) is refused with a short German hint; empty stays empty
//  - STORED exactly as the browser's fields stored it: a date `JJJJ-MM-TT`, a month `JJJJ-MM` —
//    documents, signing and Bitrix see no change. An older value in another form is shown readably.
import { INSURED_TEXT, isCalendarDay, parseBirthDate, parseDateParts } from "@oc/domain";

export type DateKind = "birth" | "offer";

export const DATE_TEXT = {
  invalid: "Bitte ein gültiges Datum eingeben (TT.MM.JJJJ).",
  birthInvalid: INSURED_TEXT.birthDateInvalid,
  placeholder: "TT.MM.JJJJ",
  today: "Heute",
  openCalendar: "Kalender öffnen",
  closeCalendar: "Kalender schließen",
  prevMonth: "Vorheriger Monat",
  nextMonth: "Nächster Monat",
  year: "Jahr",
  yearPlaceholder: "JJJJ",
  monthIncomplete: "Bitte Monat und Jahr angeben.",
  yearInvalid: "Bitte das Jahr vierstellig eingeben (JJJJ).",
} as const;

export const MONTHS_SHORT = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"] as const;
export const MONTHS_LONG = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"] as const;
export const WEEKDAYS_SHORT = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"] as const;

const pad = (n: number) => String(n).padStart(2, "0");
export interface Ymd { y: number; m: number; d: number }
export const toIso = ({ y, m, d }: Ymd) => `${y}-${pad(m)}-${pad(d)}`;
export const toDotted = ({ y, m, d }: Ymd) => `${pad(d)}.${pad(m)}.${y}`;
/** today on this device (the date the browser's date field offered) */
export const todayYmd = (now: Date = new Date()): Ymd => ({ y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() });

// ---------- typing ----------

const digitsOf = (s: string) => s.replace(/\D/g, "");
/** `0103` → `01.03`, `01031945` → `01.03.1945` (at most 8 digits) */
function dotted(digits: string): string {
  const d = digits.slice(0, 8);
  return d.slice(0, 2) + (d.length > 2 ? "." + d.slice(2, 4) : "") + (d.length > 4 ? "." + d.slice(4) : "");
}
/** typed in our own form (digits, our dots at their places)? — else the user typed separators by hand */
function ownForm(text: string): boolean {
  if (/[^\d.]/.test(text)) return false;
  const parts = text.split(".");
  if (parts.length > 3) return false;
  // a part shorter than two digits before a dot: the user typed the dot (`1.3.45`); a longer one comes
  // from a digit typed into our form, which is formatted again
  return parts.slice(0, -1).every((p) => p.length >= 2);
}
const digitIndexToPos = (text: string, n: number) => {
  if (n <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < text.length; i++) if (/\d/.test(text[i]!) && ++seen === n) return i + 1;
  return text.length;
};

/**
 * One change of the field while typing: the text to show and where the caret goes. `prev` is the
 * text before the change, `raw` / `caret` what the browser has now. Digits get their dots; deleting
 * a dot deletes the digit before it; text with separators typed by hand is left as it is.
 */
export function typeDate(prev: string, raw: string, caret: number): { text: string; caret: number } {
  if (!ownForm(raw)) return { text: raw, caret };
  let digits = digitsOf(raw);
  let before = digitsOf(raw.slice(0, caret)).length;
  // backspace over one of our dots inside the date: the digits did not change → take the digit
  // before the caret away (a dot at the end is simply gone)
  if (raw.length < prev.length && digits === digitsOf(prev) && ownForm(prev) && before > 0 && before < digits.length) {
    digits = digits.slice(0, before - 1) + digits.slice(before);
    before -= 1;
  }
  digits = digits.slice(0, 8);
  before = Math.min(before, digits.length);
  let text = dotted(digits);
  // a dot typed right after the day or the month is kept (`01.` stays `01.`)
  if (raw.endsWith(".") && (digits.length === 2 || digits.length === 4) && before === digits.length) text += ".";
  let pos = digitIndexToPos(text, before);
  // caret right before one of our dots after typing forward: jump over it
  if (raw.length > prev.length && text[pos] === "." && before === digits.length) pos += 1;
  return { text, caret: pos };
}

// ---------- reading ----------

/** the date a text stands for (tolerant), or null. A two-digit year gets the field's century. */
export function readDate(text: string, kind: DateKind, now: Date = new Date()): Ymd | null {
  const s = text.trim();
  if (!s) return null;
  if (kind === "birth") return parseBirthDate(s, now);
  const p = parseDateParts(s);
  if (!p) return null;
  const y = p.twoDigit ? Math.floor(now.getFullYear() / 100) * 100 + p.y : p.y;
  return isCalendarDay(y, p.m, p.d) ? { y, m: p.m, d: p.d } : null;
}

/** while typing: the date once it is complete with a four-digit year (a two-digit year waits for the field to be left) */
export function completeDate(text: string, kind: DateKind, now: Date = new Date()): Ymd | null {
  const p = parseDateParts(text.trim());
  if (!p || p.twoDigit) return null;
  return readDate(text, kind, now);
}

/** the field is left: the text to show, the value to store and the hint (null = fine). Empty stays empty. */
export function leaveDate(text: string, kind: DateKind, now: Date = new Date()): { text: string; stored: string; error: string | null } {
  if (!text.trim()) return { text: "", stored: "", error: null };
  const d = readDate(text, kind, now);
  if (!d) return { text, stored: "", error: kind === "birth" ? DATE_TEXT.birthInvalid : DATE_TEXT.invalid };
  return { text: toDotted(d), stored: toIso(d), error: null };
}

/** a stored value as the field shows it: `JJJJ-MM-TT` → `TT.MM.JJJJ`; an older readable value too; anything else as stored */
export function showStoredDate(stored: unknown, kind: DateKind = "offer"): string {
  const s = stored == null ? "" : String(stored).trim();
  if (!s) return "";
  const d = readDate(s, kind);
  return d ? toDotted(d) : s;
}

export const ymdOfIso = (iso: string): Ymd | null => {
  const r = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return r && isCalendarDay(+r[1]!, +r[2]!, +r[3]!) ? { y: +r[1]!, m: +r[2]!, d: +r[3]! } : null;
};

// ---------- calendar ----------

/** the weeks of a month, Monday first: day numbers, null for the cells before the 1st and after the last day */
export function monthGrid(y: number, m: number): (number | null)[][] {
  const first = (new Date(y, m - 1, 1).getDay() + 6) % 7; // 0 = Monday
  const days = new Date(y, m, 0).getDate();
  const cells: (number | null)[] = [...Array<null>(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const weeks: (number | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}
export const addMonths = (y: number, m: number, by: number): { y: number; m: number } => {
  const n = y * 12 + (m - 1) + by;
  return { y: Math.floor(n / 12), m: (n % 12) + 1 };
};

// ---------- month + year („Pflegegrad seit“) ----------

/** a stored month `JJJJ-MM` → its parts (null parts when empty or not readable) */
export function monthOfStored(stored: unknown): { m: number | null; y: string } {
  const s = stored == null ? "" : String(stored).trim();
  const r = /^(\d{4})-(\d{1,2})/.exec(s);
  if (r && +r[2]! >= 1 && +r[2]! <= 12) return { m: +r[2]!, y: r[1]! };
  const g = /^(\d{1,2})[./-](\d{4})$/.exec(s);
  if (g && +g[1]! >= 1 && +g[1]! <= 12) return { m: +g[1]!, y: g[2]! };
  return { m: null, y: "" };
}

/** a typed year: four digits as typed; two digits → the latest year not in the future (`24` → 2024, `98` → 1998) */
export function readYear(text: string, now: Date = new Date()): number | null {
  const s = text.trim();
  if (/^\d{4}$/.test(s)) return +s;
  if (/^\d{2}$/.test(s)) {
    const cent = Math.floor(now.getFullYear() / 100) * 100;
    return cent + +s > now.getFullYear() ? cent - 100 + +s : cent + +s;
  }
  return null;
}

/** the value to store for a month and a typed year: `JJJJ-MM`, or "" while one of both is missing */
export function storedMonth(m: number | null, yearText: string, now: Date = new Date()): string {
  const y = readYear(yearText, now);
  return m && y ? `${y}-${pad(m)}` : "";
}

/** the hint of an unfinished month field (null = fine or empty) */
export function monthHint(m: number | null, yearText: string, now: Date = new Date()): string | null {
  const y = yearText.trim();
  if (!m && !y) return null;
  if (y && readYear(y, now) === null) return DATE_TEXT.yearInvalid;
  if (!m || !y) return DATE_TEXT.monthIncomplete;
  return null;
}
