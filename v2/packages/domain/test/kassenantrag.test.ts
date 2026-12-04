// Kassenantrag: the Pflegekassen list and its rules (KASSENANTRAG-PLAN §15, build prompt §4/§6/§9).
import { describe, expect, it } from "vitest";
import {
  DEFAULT_KASSENANTRAG_CHIPS, KASSENANTRAG_EXISTING, KASSENANTRAG_HELPERS, KASSENANTRAG_SHOWER_WHY, KASSENANTRAG_YES_NO, PFLEGEKASSEN, SHOWER_WHY_ENTRY, hasExistingShower,
  findKasse, kasseAddressPrefill, kasseLetterAddress, mayPrefillKasseAddress, normalizeKasse,
} from "../src/index.js";

const byId = (id: string) => PFLEGEKASSEN.find((k) => k.id === id)!;

describe("Pflegekassen list", () => {
  it("29 entries, unique ids, every address has 2+ lines, channel valid", () => {
    expect(PFLEGEKASSEN).toHaveLength(29);
    expect(new Set(PFLEGEKASSEN.map((k) => k.id)).size).toBe(29);
    for (const k of PFLEGEKASSEN) {
      expect(k.address.length, k.id).toBeGreaterThanOrEqual(2);
      expect(["mail", "post", "both"]).toContain(k.channel);
    }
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
