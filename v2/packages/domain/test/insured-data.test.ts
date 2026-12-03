// The insured person's typed data (owner 2026-12-03): birth date, „Pflegegrad seit“, KVNR.
import { describe, expect, it } from "vitest";
import {
  INSURED_TEXT, checkBirthDate, checkKvnr, checkPflegegradSeit, formatBirthDate, formatKvnr, formatPflegegradSeit, parseBirthDate,
} from "../src/index.js";

const NOW = new Date("2026-12-03T10:00:00Z");

describe("birth date", () => {
  it.each([
    ["12122000", "12.12.2000"], ["12.12.2000", "12.12.2000"], ["12/12/2000", "12.12.2000"], ["12-12-2000", "12.12.2000"],
    ["2000-12-12", "12.12.2000"], ["2000-12-12T00:00:00.000Z", "12.12.2000"], ["1.2.1940", "01.02.1940"], [" 01.02.1940 ", "01.02.1940"],
    ["12. 12. 2000", "12.12.2000"],
  ])("%s → %s", (typed, out) => expect(checkBirthDate(typed, NOW)).toEqual({ value: out, error: null }));

  it("2-digit years: 19xx unless that is older than 120 years", () => {
    expect(checkBirthDate("05.03.24", NOW).value).toBe("05.03.1924");
    expect(checkBirthDate("121200", NOW).value).toBe("12.12.2000");
    expect(checkBirthDate("12.12.00", NOW).value).toBe("12.12.2000");
    expect(checkBirthDate("01.01.07", NOW).value).toBe("01.01.1907");
  });
  it("empty is fine (optional)", () => expect(checkBirthDate("  ", NOW)).toEqual({ value: "", error: null }));
  it("impossible dates are invalid", () => {
    for (const s of ["31.02.2000", "00.01.2000", "12.13.2000", "29.02.2001", "abc", "1212200", "2000-12-32"]) expect(checkBirthDate(s, NOW).error, s).toBe(INSURED_TEXT.birthDateInvalid);
    expect(checkBirthDate("29.02.2000", NOW).error).toBeNull();
  });
  it("future dates and ages over 120 are invalid", () => {
    expect(checkBirthDate("04.12.2026", NOW).error).toBe(INSURED_TEXT.birthDateFuture);
    expect(checkBirthDate("03.12.2026", NOW).error).toBeNull();
    expect(checkBirthDate("03.12.1905", NOW).error).toBe(INSURED_TEXT.birthDateTooOld);
    expect(checkBirthDate("04.12.1905", NOW).error).toBeNull();
  });
  it("print: normalised when readable, else as stored", () => {
    expect(formatBirthDate("12122000", NOW)).toBe("12.12.2000");
    expect(formatBirthDate("irgendwann", NOW)).toBe("irgendwann");
    expect(formatBirthDate("", NOW)).toBe("");
    expect(parseBirthDate("31.04.2000", NOW)).toBeNull();
  });
});

describe("Pflegegrad seit", () => {
  it.each([
    ["2024-03", "03/2024"], ["2024-3", "03/2024"], ["2024-03-15", "03/2024"], ["03/2024", "03/2024"], ["3.2024", "03/2024"],
    ["03-2024", "03/2024"], ["15.03.2024", "03/2024"], ["2026-12", "12/2026"],
  ])("%s → %s", (typed, out) => expect(checkPflegegradSeit(typed, NOW)).toEqual({ value: out, error: null }));
  it("empty is fine", () => expect(checkPflegegradSeit("", NOW).error).toBeNull());
  it("a year alone is kept as typed; future / before 1995 invalid", () => {
    expect(checkPflegegradSeit("2024", NOW)).toEqual({ value: "2024", error: null });
    expect(checkPflegegradSeit("2027", NOW).error).toBe(INSURED_TEXT.sinceFuture);
    expect(checkPflegegradSeit("1990", NOW).error).toBe(INSURED_TEXT.sinceTooEarly);
    expect(formatPflegegradSeit("2024")).toBe("2024");
  });
  it("a future month is invalid (the test run's „2028-11“)", () => {
    expect(checkPflegegradSeit("2028-11", NOW)).toEqual({ value: "11/2028", error: INSURED_TEXT.sinceFuture });
    expect(checkPflegegradSeit("2027-01", NOW).error).toBe(INSURED_TEXT.sinceFuture);
  });
  it("unreadable, impossible or before 1995 is invalid", () => {
    expect(checkPflegegradSeit("seit Jahren", NOW).error).toBe(INSURED_TEXT.sinceInvalid);
    expect(checkPflegegradSeit("13/2020", NOW).error).toBe(INSURED_TEXT.sinceInvalid);
    expect(checkPflegegradSeit("1994-12", NOW).error).toBe(INSURED_TEXT.sinceTooEarly);
  });
  it("print: MM/JJJJ when readable (also a future one — printing never judges), else as stored", () => {
    expect(formatPflegegradSeit("2028-11")).toBe("11/2028");
    expect(formatPflegegradSeit("01.01.2024")).toBe("01/2024");
    expect(formatPflegegradSeit("seit 2020")).toBe("seit 2020");
  });
});

describe("Versichertennummer (KVNR)", () => {
  it.each([["A123456789", "A123456789"], ["a123456789", "A123456789"], ["A 123 456 789", "A123456789"], ["a-123-456-789", "A123456789"], [" A123456789 ", "A123456789"]])(
    "%s → %s", (typed, out) => expect(checkKvnr(typed)).toEqual({ value: out, error: null }));
  it("empty is fine", () => expect(checkKvnr("").error).toBeNull());
  it.each(["123456789", "AB12345678", "A12345678", "A1234567890", "Ä123456789", "A12345678X"])("%s is invalid", (typed) =>
    expect(checkKvnr(typed)).toEqual({ value: typed, error: "Die Versichertennummer besteht aus einem Buchstaben und 9 Ziffern (z. B. A123456789)." }));
  it("print", () => {
    expect(formatKvnr("a 123456789")).toBe("A123456789");
    expect(formatKvnr("12345")).toBe("12345");
  });
});
