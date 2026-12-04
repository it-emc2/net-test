// Birth date, Versichertennummer and „Pflegegrad seit“ in the app and on the React signing page
// (owner 2026-12-03; the rules themselves: packages/domain/test/insured-data.test.ts).
import { describe, expect, it } from "vitest";
import { insuredError, invalidInsuredFields, kassenantragInputProblem, onLeave } from "../src/features/steps/kundendaten/insured.js";
import { checkInsuredFields } from "../src/features/signing/rules.js";

const KVNR = "Die Versichertennummer besteht aus einem Buchstaben und 9 Ziffern (z. B. A123456789).";
const future = `${new Date().getFullYear() + 2}-01`;

describe("Kundendaten / Antrag Pflegekasse fields", () => {
  it("empty is never an error; invalid ones have their message", () => {
    for (const n of ["kk_geburtsdatum", "kk_versichertennr", "kk_pflegegradSeit", "partnerGeburtsdatum", "partnerKvnr", "partnerPflegegradSeit"]) expect(insuredError(n, "")).toBeNull();
    expect(insuredError("kk_versichertennr", "12345")).toBe(KVNR);
    expect(insuredError("partnerKvnr", "a123456789")).toBeNull();
    expect(insuredError("kk_pflegegradSeit", future)).toBe("„Pflegegrad seit“ darf nicht in der Zukunft liegen.");
    expect(insuredError("kk_geburtsdatum", "1890-01-01")).toBe("Bitte das Geburtsdatum prüfen (älter als 120 Jahre).");
    expect(insuredError("kk_geburtsdatum", "1940-02-03")).toBeNull();
    expect(insuredError("firstName", "x")).toBeNull();
  });
  it("leaving the field: a valid KVNR is stored normalised; the date fields keep the picker's format", () => {
    expect(onLeave("kk_versichertennr", "a 123-456 789")).toBe("A123456789");
    expect(onLeave("kk_versichertennr", "123")).toBe("123");
    expect(onLeave("kk_geburtsdatum", "1940-02-03")).toBe("1940-02-03");
  });
  it("Kundendaten's check: only the shown fields of a Kassenkunde, in page order", () => {
    const kd = { payer: "Kassenkunde", kk_geburtsdatum: "2999-01-01", kk_versichertennr: "x", kk_pflegegradSeit: future, partnerKvnr: "1" };
    expect(invalidInsuredFields("bwt", kd)).toEqual([["Geburtsdatum", "#Kundendaten-kk_geburtsdatum"], ["Versicherungsnummer", "#Kundendaten-kk_versichertennr"], ["Pflegegrad seit", "#Kundendaten-kk_pflegegradSeit"]]);
    // Badumbau: birth date and number are on the step „Antrag Pflegekasse“, not in Kundendaten
    expect(invalidInsuredFields("bu", kd).map(([l]) => l)).toEqual(["Pflegegrad seit"]);
    expect(invalidInsuredFields("bu", { ...kd, twoPersons: "Zwei Personen mit Pflegegrad" }).map(([l]) => l)).toEqual(["Pflegegrad seit", "KVNR Partner"]);
    expect(invalidInsuredFields("bwt", { ...kd, payer: "Selbstzahler" })).toEqual([]);
  });
  it("the step „Antrag Pflegekasse“: only a filled invalid number / birth date stops „Weiter“", () => {
    expect(kassenantragInputProblem({})).toBeNull();
    expect(kassenantragInputProblem({ kk_versichertennr: "A123456789", kk_geburtsdatum: "1940-02-03" })).toBeNull();
    expect(kassenantragInputProblem({ kk_versichertennr: "A12", kk_geburtsdatum: "2999-01-01" })).toEqual({
      message: "Bitte in „Antrag Pflegekasse“ prüfen: Versichertennummer, Geburtsdatum", focus: "#Kundendaten-kk_versichertennr",
    });
  });
});

describe("React signing page", () => {
  it("only the fields the document shows; invalid → messages; valid → sent normalised", () => {
    const typed = { geburtsdatum: "12122000", kk_versichertennr: "a123456789", kk_pflegegradSeit: "2024-06", phone: "0170" };
    expect(checkInsuredFields("abtretung", typed)).toEqual({ problems: [], edited: { geburtsdatum: "12.12.2000", kk_versichertennr: "A123456789", kk_pflegegradSeit: "06/2024", phone: "0170" } });
    // the Vollmacht shows no „Pflegegrad seit“: left as typed, never judged
    expect(checkInsuredFields("vollmacht", { ...typed, kk_pflegegradSeit: "2099-01" }).problems).toEqual([]);
    expect(checkInsuredFields("abtretung_p2", { ...typed, kk_versichertennr: "K1", kk_pflegegradSeit: "2099-01" }).problems).toEqual([KVNR, "„Pflegegrad seit“ darf nicht in der Zukunft liegen."]);
    expect(checkInsuredFields("angebot", { kk_versichertennr: "K1" })).toEqual({ problems: [], edited: { kk_versichertennr: "K1" } });
  });
});
