// Kassenantrag: the Pflegekassen list and its rules (KASSENANTRAG-PLAN §15, build prompt §4/§6/§9).
import { describe, expect, it } from "vitest";
import {
  DEFAULT_KASSENANTRAG_CHIPS, KASSENANTRAG_EXISTING, KASSENANTRAG_HELP_FREQUENCY, KASSENANTRAG_HELPERS, KASSENANTRAG_OWNERSHIP, KASSENANTRAG_SHOWER_WHY, KASSENANTRAG_YES_NO, PFLEGEKASSEN,
  SHOWER_WHY_ENTRY, applicationModeOf, effectiveOwnership, hasExistingShower, replacesTubByShower, someoneHelps,
  KASSENANTRAG_CARE_KEYS, answersForPerson, hasSecondPerson, insuredPersons, personName, splitKassenantrag,
  findKasse, kasseAddressPrefill, kasseLetterAddress, mayPrefillKasseAddress, normalizeKasse,
} from "../src/index.js";

const byId = (id: string) => PFLEGEKASSEN.find((k) => k.id === id)!;

describe("Pflegekassen list", () => {
  it("29 entries, unique ids, every address has 2+ lines, channel valid", () => {
    expect(PFLEGEKASSEN).toHaveLength(29);
    expect(new Set(PFLEGEKASSEN.map((k) => k.id)).size).toBe(29);
    for (const k of PFLEGEKASSEN) {
      expect(k.address.length, k.id).toBeGreaterThanOrEqual(2);
      expect(["mail", "post", "both", "portal", ""]).toContain(k.channel);
    }
  });
  it("hasForm: the confirmed AOK PLUS entry (own form, by e-mail to service@plus.aok.de); otherwise it follows the form link", () => {
    expect(byId("aok-plus")).toMatchObject({ hasForm: true, channel: "mail", email: "service@plus.aok.de" });
    for (const k of PFLEGEKASSEN) expect(k.hasForm, k.id).toBe(/^https?:/.test(k.form));
    expect(byId("tk").hasForm).toBe(false); // formlos
  });
  it("the letter mode: own form → „form“; no form or unknown Kasse → „informal“", () => {
    expect(applicationModeOf(findKasse("AOK PLUS"))).toBe("form");
    expect(applicationModeOf(findKasse("Techniker"))).toBe("informal");
    expect(applicationModeOf(findKasse("Kleine Unbekannte BKK"))).toBe("informal");
    expect(applicationModeOf(null)).toBe("informal");
  });
});

describe("findKasse", () => {
  it("normalizes: lower case, only a–z 0–9 äöüß", () => expect(normalizeKasse(" AOK-Plus. ß Ä!")).toBe("aokplusßä"));
  it("exact name, any spelling", () => expect(findKasse("aok plus")?.id).toBe("aok-plus"));
  it("exact alias", () => {
    expect(findKasse("Techniker")?.id).toBe("tk");
    expect(findKasse("DAK-Gesundheit")?.id).toBe("dak");
  });
  it("the LONGEST contained name wins: „IKK gesund plus Magdeburg“ → IKK gesund plus, not IKK", () => {
    expect(findKasse("IKK gesund plus Magdeburg")?.id).toBe("ikk-gesund-plus");
    expect(findKasse("Die IKK classic in Hof")?.id).toBe("ikk-classic");
  });
  it("unknown / empty → null; names of 2 characters are never matched as part", () => {
    expect(findKasse("Gänseblümchen Kasse")).toBeNull();
    expect(findKasse("")).toBeNull();
    expect(findKasse("Kasse TKX")).toBeNull(); // "tk" has only 2 characters
  });
});

describe("letter address", () => {
  it("a list address with 2+ lines wins over a typed one", () => {
    expect(kasseLetterAddress(byId("barmer"), "Barmer", "Nordhausen")).toEqual(["BARMER Pflegekasse", "73524 Schwäbisch Gmünd"]);
  });
  it("unknown Kasse → typed name + typed address lines", () => {
    expect(kasseLetterAddress(null, "Kleine BKK", "Musterweg 1, 95028 Hof")).toEqual(["Kleine BKK", "Musterweg 1", "95028 Hof"]);
    expect(kasseLetterAddress(null, "Kleine BKK", "")).toEqual(["Kleine BKK"]);
  });
  it("a known Kasse with a short list address: typed fills the gap; nothing typed → the list line", () => {
    const short = { ...byId("tk"), address: ["TK"] };
    expect(kasseLetterAddress(short, "TK", "Postfach 1\n20902 Hamburg")).toEqual(["TK", "Postfach 1", "20902 Hamburg"]);
    expect(kasseLetterAddress(short, "TK", "")).toEqual(["TK"]);
  });
});

describe("prefill of „Adresse der Krankenkasse“", () => {
  it("only when the last list line is „PLZ Ort“", () => {
    expect(mayPrefillKasseAddress(byId("barmer"))).toBe(true);
    expect(kasseAddressPrefill(byId("kkh"))).toBe("Pflegezentrum, 30125 Hannover");
    expect(mayPrefillKasseAddress(byId("aok-bayern"))).toBe(false); // „Pflegeabteilung“ only
    expect(kasseAddressPrefill(byId("aok-bayern"))).toBeNull();
    expect(mayPrefillKasseAddress(null)).toBe(false);
  });
});

describe("card answers", () => {
  it("nine default chips; helper and existing value lists with German labels", () => {
    expect(DEFAULT_KASSENANTRAG_CHIPS).toHaveLength(9);
    expect(KASSENANTRAG_HELPERS.map((h) => `${h.value}=${h.label}`)).toEqual(["niemand=Niemand", "angehoerige=Angehörige", "pflegedienst=Pflegedienst"]);
    expect(KASSENANTRAG_EXISTING.map((h) => h.value)).toEqual(["ebenerdige-dusche", "dusche", "haltegriffe", "wannenlift", "nichts"]);
    expect(KASSENANTRAG_EXISTING.map((h) => h.label)).toEqual(["Ebenerdige Dusche", "Dusche mit Einstieg (Duschwanne)", "Haltegriffe", "Wannenlift", "Nichts davon"]);
  });
});

describe("existing shower and care questions (owner 2026-12-03)", () => {
  it("five fixed reasons, the cm asked with „Einstieg zu hoch“; Ja / Nein", () => {
    expect(KASSENANTRAG_SHOWER_WHY).toEqual(["Einstieg zu hoch", "Zu eng für Hilfe oder Sitz", "Kein sicheres Sitzen möglich", "Rutschig / kein fester Halt", "Tür oder Vorhang hindert beim Einsteigen"]);
    expect(KASSENANTRAG_SHOWER_WHY).toContain(SHOWER_WHY_ENTRY);
    expect(KASSENANTRAG_YES_NO.map((o) => `${o.value}=${o.label}`)).toEqual(["ja=Ja", "nein=Nein"]);
  });
  it("hasExistingShower: either shower; nothing else", () => {
    expect(hasExistingShower(["dusche"])).toBe(true);
    expect(hasExistingShower(["haltegriffe", "ebenerdige-dusche"])).toBe(true);
    expect(hasExistingShower(["nichts"])).toBe(false);
    expect(hasExistingShower(undefined)).toBe(false);
  });
});

describe("owner 2026-12-04: how often, Eigentum / Miete, tub → shower", () => {
  it("„Wie oft?“ three answers with the letter's word; asked while someone helps", () => {
    expect(KASSENANTRAG_HELP_FREQUENCY.map((o) => `${o.value}=${o.label}=${o.text}`)).toEqual(["taeglich=Täglich=täglich", "mehrmals-woche=Mehrmals pro Woche=mehrmals pro Woche", "gelegentlich=Gelegentlich=gelegentlich"]);
    expect(someoneHelps("angehoerige")).toBe(true);
    expect(someoneHelps("pflegedienst")).toBe(true);
    expect(someoneHelps("niemand")).toBe(false);
    expect(someoneHelps("")).toBe(false);
  });
  it("Eigentum / Miete: the step's answer wins, Kundendaten's „Eigentum“ / „Miete“ is the default, else unanswered", () => {
    expect(KASSENANTRAG_OWNERSHIP.map((o) => o.value)).toEqual(["eigentum", "miete"]);
    expect(effectiveOwnership("miete", "Eigentum")).toBe("miete");
    expect(effectiveOwnership("", "Eigentum")).toBe("eigentum");
    expect(effectiveOwnership(undefined, "Miete")).toBe("miete");
    expect(effectiveOwnership("", "")).toBe("");
    expect(effectiveOwnership("vielleicht", "Untermiete")).toBe("");
  });
  it("tub → shower: remove_tub AND install_tray, nothing else", () => {
    expect(replacesTubByShower(["remove_tub", "install_tray", "x"])).toBe(true);
    expect(replacesTubByShower(["remove_tub", "install_bathtub"])).toBe(false);
    expect(replacesTubByShower(["remove_showertub", "install_tray"])).toBe(false);
    expect(replacesTubByShower(undefined)).toBe(false);
  });
});

describe("two insured persons (owner 2026-12-04): care per person, bathroom shared", () => {
  const stored = { on: true, hard: ["A"], helper: "angehoerige", helpFrequency: "taeglich", existing: ["dusche"], entryBeforeCm: "50", ownership: "miete", files: [{ id: "f" }],
    p2: { hard: ["B"], helper: "pflegedienst", upgradePending: "ja", existing: ["nichts"] } };
  it("splits into shared and care per person; person 2's stray bathroom keys are ignored", () => {
    expect(splitKassenantrag(stored)).toEqual({
      shared: { on: true, existing: ["dusche"], entryBeforeCm: "50", ownership: "miete", files: [{ id: "f" }] },
      care: { 1: { hard: ["A"], helper: "angehoerige", helpFrequency: "taeglich" }, 2: { hard: ["B"], helper: "pflegedienst", upgradePending: "ja" } },
    });
  });
  it("an old payload (flat answers only) is person 1; person 2 is empty; nothing stored is never an error", () => {
    const old = { on: true, hard: ["A"], helper: "niemand", existing: ["nichts"] };
    expect(answersForPerson(old, 1)).toEqual(old);
    expect(answersForPerson(old, 2)).toEqual({ on: true, existing: ["nichts"] });
    expect(splitKassenantrag(undefined)).toEqual({ shared: {}, care: { 1: {}, 2: {} } });
    expect(splitKassenantrag({ p2: "kaputt" }).care[2]).toEqual({});
  });
  it("the flat answers of each person: shared + own care", () => {
    expect(answersForPerson(stored, 2)).toEqual({ on: true, existing: ["dusche"], entryBeforeCm: "50", ownership: "miete", files: [{ id: "f" }], hard: ["B"], helper: "pflegedienst", upgradePending: "ja" });
    expect(KASSENANTRAG_CARE_KEYS).toEqual(["hard", "helper", "helpFrequency", "carerStrained", "upgradePending"]);
  });
  it("who gets an Antrag: each person with a Pflegegrad; person 1 also when nobody has one", () => {
    expect(insuredPersons({ pflegegrad: "3" })).toEqual([1]);
    expect(insuredPersons({ pflegegrad: "3", twoPersons: "4180", partnerPflegegrad: "2" })).toEqual([1, 2]);
    expect(insuredPersons({ pflegegrad: "3", twoPersons: "4180", partnerPflegegrad: "" })).toEqual([1]);
    expect(insuredPersons({ pflegegrad: "", twoPersons: "4180", partnerPflegegrad: "2" })).toEqual([2]);
    expect(insuredPersons({ pflegegrad: "3", twoPersons: "", partnerPflegegrad: "2" })).toEqual([1]); // „2 Personen“ unticked: kept entries do not count
    expect(insuredPersons({})).toEqual([1]);
    expect(hasSecondPerson({ twoPersons: "false" })).toBe(false);
    expect(personName({ firstName: "Erika", lastName: "Muster", partnerFirstName: "Max", partnerLastName: "" }, 2)).toBe("Max");
  });
});
