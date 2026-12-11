// U-174: the rules of our own date and month fields (shared/ui/date-rules.ts) and of the number field
// (shared/ui/number-rules.ts) — typing, tolerant reading, two-digit years, impossible dates, the stored formats.
import { describe, expect, it } from "vitest";
import {
  DATE_TEXT, addMonths, completeDate, leaveDate, monthGrid, monthHint, monthOfStored, readDate, readYear, showStoredDate, storedMonth, typeDate,
} from "../src/shared/ui/date-rules.js";
import { cleanNumber, shownNumber, storedNumber } from "../src/shared/ui/number-rules.js";
import { typingHints } from "../src/shared/ui/input-hints.js";

const NOW = new Date(2026, 11, 11, 12); // 11.12.2026

/** types the characters one after another at the end, as the keypad does */
const typeAll = (chars: string) => [...chars].reduce((t, c) => typeDate(t, t + c, t.length + 1).text, "");

describe("typing a date", () => {
  it("sets the dots while digits are typed", () => {
    expect(typeAll("0")).toBe("0");
    expect(typeAll("010")).toBe("01.0");
    expect(typeAll("0103")).toBe("01.03");
    expect(typeAll("01031945")).toBe("01.03.1945");
    expect(typeAll("010319451")).toBe("01.03.1945"); // never more than eight digits
  });
  it("puts the caret behind the digit just typed (also over a dot)", () => {
    expect(typeDate("01", "010", 3)).toEqual({ text: "01.0", caret: 4 });
    expect(typeDate("01.03", "01.031", 6)).toEqual({ text: "01.03.1", caret: 7 });
  });
  it("keeps a dot typed after the day or the month", () => {
    expect(typeDate("01", "01.", 3)).toEqual({ text: "01.", caret: 3 });
    expect(typeDate("01.03", "01.03.", 6)).toEqual({ text: "01.03.", caret: 6 });
  });
  it("deleting: a dot inside takes the digit before it, a dot at the end just goes", () => {
    expect(typeDate("01.03", "0103", 2)).toEqual({ text: "00.3", caret: 1 });
    expect(typeDate("01.", "01", 2)).toEqual({ text: "01", caret: 2 });
    expect(typeDate("01.03.1945", "01.03.194", 9)).toEqual({ text: "01.03.194", caret: 9 });
    // the first digit deleted: no longer our form, kept as it is and read when the field is left
    expect(typeDate("01.03.1945", "1.03.1945", 0)).toEqual({ text: "1.03.1945", caret: 0 });
  });
  it("leaves text with separators typed by hand as it is", () => {
    expect(typeAll("1.3.45")).toBe("1.3.45");
    expect(typeAll("1/3/45")).toBe("1/3/45");
    expect(typeAll("1-3-1945")).toBe("1-3-1945");
  });
});

describe("reading a date when the field is left", () => {
  it.each(["1.3.45", "01.03.1945", "010345", "01031945", "1/3/45", "1-3-1945", " 01.03.1945 "])("birth date %s → 01.03.1945, stored 1945-03-01", (typed) => {
    expect(leaveDate(typed, "birth", NOW)).toEqual({ text: "01.03.1945", stored: "1945-03-01", error: null });
  });
  it("two-digit year of a birth date: in the past (19xx; 20xx only for an age over 120, the rule of @oc/domain)", () => {
    expect(readDate("05.03.24", "birth", NOW)).toEqual({ y: 1924, m: 3, d: 5 });
    expect(readDate("12.12.00", "birth", NOW)).toEqual({ y: 2000, m: 12, d: 12 });
    expect(readDate("01.01.30", "birth", NOW)).toEqual({ y: 1930, m: 1, d: 1 }); // 2030 would be in the future
  });
  it("two-digit year of the offer date: the current century", () => {
    expect(leaveDate("1.3.27", "offer", NOW)).toEqual({ text: "01.03.2027", stored: "2027-03-01", error: null });
    expect(leaveDate("111226", "offer", NOW).stored).toBe("2026-12-11");
    expect(leaveDate("1.3.45", "offer", NOW).stored).toBe("2045-03-01");
  });
  it("impossible dates are refused with a short German hint; the stored value becomes empty", () => {
    expect(leaveDate("31.02.2026", "offer", NOW)).toEqual({ text: "31.02.2026", stored: "", error: DATE_TEXT.invalid });
    expect(leaveDate("01.13.1945", "birth", NOW)).toEqual({ text: "01.13.1945", stored: "", error: "Bitte ein gültiges Geburtsdatum eingeben (TT.MM.JJJJ)." });
    expect(leaveDate("29.02.2023", "offer", NOW).error).toBe("Bitte ein gültiges Datum eingeben (TT.MM.JJJJ).");
    expect(leaveDate("29.02.2024", "offer", NOW).stored).toBe("2024-02-29");
    expect(leaveDate("abc", "offer", NOW).error).toBe(DATE_TEXT.invalid);
  });
  it("empty stays empty", () => {
    expect(leaveDate("", "offer", NOW)).toEqual({ text: "", stored: "", error: null });
    expect(leaveDate("   ", "birth", NOW)).toEqual({ text: "", stored: "", error: null });
  });
  it("while typing, a date counts once its year has four digits", () => {
    expect(completeDate("01.03.1945", "birth", NOW)).toEqual({ y: 1945, m: 3, d: 1 });
    expect(completeDate("01.03.19", "birth", NOW)).toBeNull();
    expect(completeDate("01.03.45", "birth", NOW)).toBeNull(); // 1945 or a typo: decided when the field is left
    expect(completeDate("31.02.2026", "offer", NOW)).toBeNull();
  });
});

describe("stored format round trip (as type=\"date\" / type=\"month\" stored it)", () => {
  it("a stored ISO date is shown dotted and stored back unchanged", () => {
    for (const iso of ["1945-03-01", "2026-12-11", "2000-02-29"]) {
      const shown = showStoredDate(iso);
      expect(shown).toMatch(/^\d{2}\.\d{2}\.\d{4}$/);
      expect(leaveDate(shown, "birth", NOW).stored).toBe(iso);
      expect(leaveDate(shown, "offer", NOW).stored).toBe(iso);
    }
  });
  it("an older value in another form is shown readably; unreadable text as stored", () => {
    expect(showStoredDate("01.03.1945", "birth")).toBe("01.03.1945");
    expect(showStoredDate("2026-12-11T10:00:00Z")).toBe("11.12.2026");
    expect(showStoredDate("irgendwas")).toBe("irgendwas");
    expect(showStoredDate(undefined)).toBe("");
  });
  it("month: stored JJJJ-MM ↔ month and year", () => {
    expect(monthOfStored("2024-03")).toEqual({ m: 3, y: "2024" });
    expect(monthOfStored("03/2024")).toEqual({ m: 3, y: "2024" });
    expect(monthOfStored("")).toEqual({ m: null, y: "" });
    expect(storedMonth(3, "2024", NOW)).toBe("2024-03");
    expect(storedMonth(11, "24", NOW)).toBe("2024-11");
    expect(storedMonth(3, "", NOW)).toBe("");
    expect(storedMonth(null, "2024", NOW)).toBe("");
    const { m, y } = monthOfStored("2019-07");
    expect(storedMonth(m, y, NOW)).toBe("2019-07");
  });
  it("month: a two-digit year is the latest one not in the future; hints for an unfinished field", () => {
    expect(readYear("26", NOW)).toBe(2026);
    expect(readYear("27", NOW)).toBe(1927);
    expect(readYear("98", NOW)).toBe(1998);
    expect(readYear("202", NOW)).toBeNull();
    expect(monthHint(null, "", NOW)).toBeNull();
    expect(monthHint(3, "", NOW)).toBe("Bitte Monat und Jahr angeben.");
    expect(monthHint(null, "2024", NOW)).toBe("Bitte Monat und Jahr angeben.");
    expect(monthHint(3, "202", NOW)).toBe("Bitte das Jahr vierstellig eingeben (JJJJ).");
    expect(monthHint(3, "2024", NOW)).toBeNull();
  });
});

describe("calendar", () => {
  it("weeks start on Monday", () => {
    const dec = monthGrid(2026, 12); // 1 December 2026 is a Tuesday
    expect(dec[0]).toEqual([null, 1, 2, 3, 4, 5, 6]);
    expect(dec.at(-1)).toEqual([28, 29, 30, 31, null, null, null]);
    expect(monthGrid(2026, 2)[0]).toEqual([null, null, null, null, null, null, 1]); // a Sunday
  });
  it("previous / next month across the year", () => {
    expect(addMonths(2026, 12, 1)).toEqual({ y: 2027, m: 1 });
    expect(addMonths(2026, 1, -1)).toEqual({ y: 2025, m: 12 });
  });
});

describe("number typed as text", () => {
  it("keeps digits, one separator where decimals are allowed, a leading minus where allowed", () => {
    expect(cleanNumber("25,5", { decimals: true })).toBe("25,5");
    expect(cleanNumber("25,5,1", { decimals: true })).toBe("25,51");
    expect(cleanNumber("25,5")).toBe("255");
    expect(cleanNumber("-12,5 €", { decimals: true, negative: true })).toBe("-12,5");
    expect(cleanNumber("-12", { decimals: true })).toBe("12");
    expect(cleanNumber("12a3")).toBe("123");
  });
  it("stores with a point (as type=number did); a stored value is shown as stored", () => {
    expect(storedNumber("25,5")).toBe("25.5");
    expect(storedNumber("25")).toBe("25");
    expect(shownNumber("25.5")).toBe("25.5");
    expect(shownNumber(3.2)).toBe("3.2");
    expect(shownNumber(undefined)).toBe("");
  });
});

describe("keyboard helpers per field kind", () => {
  it("numbers, e-mail and IDs: nothing capitalised or corrected; names: words; other text: sentences", () => {
    const off = { autoCapitalize: "off", autoCorrect: "off", spellCheck: false, autoComplete: "off" };
    expect(typingHints({ type: "email", name: "email" })).toEqual(off);
    expect(typingHints({ inputMode: "decimal", id: "az-distance" })).toEqual(off);
    expect(typingHints({ name: "kk_versichertennr" })).toEqual(off);
    expect(typingHints({ name: "postalCode" })).toEqual(off);
    expect(typingHints({ name: "firstName" })).toEqual({ ...off, autoCapitalize: "words" });
    expect(typingHints({ name: "street" })).toEqual({ ...off, autoCapitalize: "words" });
    expect(typingHints({ name: "parkDetails" })).toEqual({ ...off, autoCapitalize: "sentences" });
    expect(typingHints({ type: "checkbox" })).toEqual({});
  });
});
