// Kassenantrag vor Ort — the pure rules of the step „Antrag Pflegekasse“ (src/features/steps/kundendaten/
// kassenantrag-rules.ts), the photo reducer's sizes and the admin chip lists. KASSENANTRAG-PLAN §15/§16.
import { DEFAULT_KASSENANTRAG_CHIPS, KASSENANTRAG_CHIP_MAX, PFLEGEKASSEN, findKasse } from "@oc/domain";
import { describe, expect, it } from "vitest";
import { addChip, confirmChip, discardChip, removeChip } from "../src/features/admin/kassenantrag-chips.js";
import {
  addOwnPoint, answersOf, asksStrain, chipsOf, entryAfterCm, kasseSuggestions, likeForLike, missingLine, ownPoints, photoKey, pickHelper, pickKasse,
  pickYesNo, showStep, showerExists, statusLine, statusOf, toggleExisting, toggleHard,
  asksFrequency, landlordText, ownershipFromKundendaten, ownershipShown, pickFrequency, pickOwnership,
  INSURED_FIELDS, asksSecondPerson, personLabel, withAnswers,
} from "../src/features/steps/kundendaten/kassenantrag-rules.js";
import { asIs, fitSize, jpegName } from "../src/features/steps/kundendaten/photo-reduce.js";
import { flagOn } from "../src/shared/lib/feature-flags.js";

const kasse = (id: string) => PFLEGEKASSEN.find((k) => k.id === id)!;

describe("Kassenantrag: when the step exists", () => {
  it("only with the switch on, for a Badumbau of a Kassenkunde without an application who lets EmC2 apply (owner 2026-12-02)", () => {
    const kd = { payer: "Kassenkunde", pflegekasseAntrag: "Nein", pflegekasseEmc2Antrag: "Ja" };
    expect(showStep(true, "bu", kd)).toBe(true);
    expect(showStep(false, "bu", kd)).toBe(false);
    expect(showStep(true, "bu", { ...kd, payer: "Selbstzahler" })).toBe(false);
    expect(showStep(true, "bwt", kd)).toBe(false);
    expect(showStep(true, "bu", { ...kd, pflegekasseAntrag: "Ja" })).toBe(false);
    expect(showStep(true, "bu", { ...kd, pflegekasseEmc2Antrag: "Nein" })).toBe(false);
    expect(showStep(true, "bu", { ...kd, pflegekasseEmc2Antrag: "" })).toBe(false);
    expect([showStep(true, "bu", undefined), showStep(true, null, kd)]).toEqual([false, false]);
  });
  it("the switch is on only for exactly `true` in the public config", () => {
    expect(flagOn({ KASSENANTRAG: true }, "KASSENANTRAG")).toBe(true);
    expect(flagOn({ KASSENANTRAG: "on" }, "KASSENANTRAG")).toBe(false);
    expect(flagOn({}, "KASSENANTRAG")).toBe(false);
    expect(flagOn(undefined, "KASSENANTRAG")).toBe(false);
  });
});

describe("Kassenantrag: the answers", () => {
  it("reads a missing or partly stored object as empty answers", () => {
    expect(answersOf(undefined)).toEqual({
      on: false, hard: [], entryBeforeCm: "", consent: false, files: [], helper: "", existing: [], showerWhy: [], showerEntryCm: "", carerStrained: "", upgradePending: "",
      helpFrequency: "", ownership: "",
    });
    expect(answersOf({ helpFrequency: "taeglich", ownership: "miete" })).toMatchObject({ helpFrequency: "taeglich", ownership: "miete" });
    expect(answersOf({ helpFrequency: "stündlich", ownership: "Eigentum" })).toMatchObject({ helpFrequency: "", ownership: "" });
    expect(answersOf({ existing: ["dusche"], showerWhy: ["Einstieg zu hoch", ""], showerEntryCm: 18, carerStrained: "ja", upgradePending: "vielleicht" }))
      .toMatchObject({ existing: ["dusche"], showerWhy: ["Einstieg zu hoch"], showerEntryCm: "18", carerStrained: "ja", upgradePending: "" });
    expect(answersOf({ on: true, helper: "jemand", existing: ["haltegriffe", "x"], files: [{ id: "a1", name: "f.jpg" }, { name: "ohne id" }] }))
      .toMatchObject({ on: true, helper: "", existing: ["haltegriffe"], files: [{ id: "a1", name: "f.jpg" }] });
  });

  it("chips: the defaults while the list loads or failed; the loaded list otherwise (also an empty one)", () => {
    expect(chipsOf(undefined)).toBe(DEFAULT_KASSENANTRAG_CHIPS);
    expect(chipsOf(["A"])).toEqual(["A"]);
    expect(chipsOf([])).toEqual([]);
  });

  it("a chip is ticked and unticked once, regardless of case", () => {
    let hard = toggleHard([], "Toilette zu niedrig", true);
    hard = toggleHard(hard, "toilette zu niedrig", true);
    expect(hard).toEqual(["Toilette zu niedrig"]);
    expect(toggleHard(hard, "TOILETTE ZU NIEDRIG", false)).toEqual([]);
  });

  it("an own point: trimmed and cut, selected at once and proposed; one that is a chip selects that chip and proposes nothing", () => {
    const chips = ["In die Wanne einsteigen"];
    expect(addOwnPoint([], chips, "  Treppe   zum Bad  ")).toEqual({ hard: ["Treppe zum Bad"], text: "Treppe zum Bad" });
    expect(addOwnPoint([], chips, "in die wanne einsteigen")).toEqual({ hard: ["In die Wanne einsteigen"], text: null });
    expect(addOwnPoint(["x"], chips, "   ")).toEqual({ hard: ["x"], text: null });
    expect(addOwnPoint([], chips, "a".repeat(80)).text).toHaveLength(KASSENANTRAG_CHIP_MAX);
    // own points not in the confirmed list stay as chips
    expect(ownPoints(["In die Wanne einsteigen", "Treppe zum Bad"], chips)).toEqual(["Treppe zum Bad"]);
  });

  it("„Wer hilft?“: tapped again → cleared", () => {
    expect(pickHelper("", "angehoerige")).toBe("angehoerige");
    expect(pickHelper("angehoerige", "pflegedienst")).toBe("pflegedienst");
    expect(pickHelper("pflegedienst", "pflegedienst")).toBe("");
  });

  it("„Nichts davon“ and the others exclude each other", () => {
    let e = toggleExisting([], "haltegriffe", true);
    e = toggleExisting(e, "wannenlift", true);
    expect(e).toEqual(["haltegriffe", "wannenlift"]);
    e = toggleExisting(e, "nichts", true);
    expect(e).toEqual(["nichts"]);
    e = toggleExisting(e, "ebenerdige-dusche", true);
    expect(e).toEqual(["ebenerdige-dusche"]);
    expect(toggleExisting(e, "ebenerdige-dusche", false)).toEqual([]);
  });
});

describe("Kassenantrag: the existing shower and the care situation (owner 2026-12-03)", () => {
  it("any shower (level or with a tray) asks why it is not sufficient", () => {
    expect(showerExists({ existing: ["ebenerdige-dusche"] })).toBe(true);
    expect(showerExists({ existing: ["dusche", "haltegriffe"] })).toBe(true);
    expect(showerExists({ existing: ["haltegriffe", "wannenlift"] })).toBe(false);
    expect(showerExists({ existing: ["nichts"] })).toBe(false);
    expect(toggleExisting(["nichts"], "dusche", true)).toEqual(["dusche"]);
  });
  it("the strain question only while Angehörige or the Pflegedienst help; Ja / Nein tapped again → cleared", () => {
    expect([asksStrain({ helper: "angehoerige" }), asksStrain({ helper: "pflegedienst" }), asksStrain({ helper: "niemand" }), asksStrain({ helper: "" })]).toEqual([true, true, false, false]);
    expect(pickYesNo("", "ja")).toBe("ja");
    expect(pickYesNo("ja", "nein")).toBe("nein");
    expect(pickYesNo("nein", "nein")).toBe("");
  });
  it("like-for-like from the work tasks: shower → shower, bathtub → bathtub; tub → shower never", () => {
    expect(likeForLike({ workTasks: ["remove_showertub", "install_tray"] })).toBe("shower");
    expect(likeForLike({ workTasks: ["remove_tub", "install_bathtub"] })).toBe("bathtub");
    expect(likeForLike({ workTasks: ["remove_tub", "install_tray"] })).toBeNull();
    expect(likeForLike({ workTasks: ["remove_tub", "remove_showertub", "install_tray"] })).toBeNull();
    expect(likeForLike({ workTasks: ["remove_showertub", "install_bathtub"] })).toBeNull(); // shower → bathtub: not the same kind
    expect(likeForLike({ workTasks: ["install_tray"] })).toBeNull(); // nothing removed: not known
    expect(likeForLike({ umbauart: "dusche_dusche" })).toBeNull(); // the tasks decide (a hand change overrides the Umbauart)
    expect(likeForLike(undefined)).toBeNull();
  });
});

describe("Kassenantrag: the entry height after the work", () => {
  it("Slate 3 cm, Badolux 2,6 cm, else the height of the size label; none chosen or switched off → null", () => {
    expect(entryAfterCm({ chosenTrayProductId: "SLA1209", traySize: "120 x 90 x 3 cm" })).toBe(3);
    expect(entryAfterCm({ chosenTrayProductId: "DW12090", traySize: "120 x 90 x 2,6 cm" })).toBe(2.6);
    expect(entryAfterCm({ chosenTrayProductId: "XYZ1", traySize: "100 x 80 x 4,5 cm" })).toBe(4.5);
    expect(entryAfterCm({ chosenTrayProductId: "XYZ1", traySize: "100 x 80 cm" })).toBeNull();
    expect(entryAfterCm({ chosenTrayProductId: null, traySize: "" })).toBeNull();
    expect(entryAfterCm({ chosenTrayProductId: "SLA1209", trayEnabled: false })).toBeNull();
    expect(entryAfterCm(undefined)).toBeNull();
  });
});

describe("Kassenantrag: the status „X von 8“", () => {
  const KD_FULL = { kk_versichertennr: "A1", kk_geburtsdatum: "1940-01-02", wohnsituation: "Eigentum" };
  it("counts the eight answers and names what is missing (no consent, owner 2026-12-03)", () => {
    const empty = statusOf(answersOf({ on: true }), {});
    expect(statusLine(empty)).toBe("Antrag: 0 von 8 Angaben");
    expect(missingLine(empty)).toBe("fehlt: schwerfällt, wer hilft, vorhanden, Einstieg heute, Foto, Versichertennummer, Geburtsdatum, Eigentum oder Miete – kein Hindernis, das Büro wird informiert.");
    expect(empty).not.toHaveProperty("consent");
    const some = statusOf(answersOf({ on: true, hard: ["x"], helper: "niemand", existing: ["nichts"], entryBeforeCm: "55", consent: true }), { kk_versichertennr: "A1" });
    expect(statusLine(some)).toBe("Antrag: 5 von 8 Angaben");
    expect(some.missing).toEqual(["Foto", "Geburtsdatum", "Eigentum oder Miete"]);
    const all = statusOf(answersOf({ hard: ["x"], helper: "niemand", existing: ["nichts"], entryBeforeCm: "52,5", files: [{ id: "f1" }], consent: true }), KD_FULL);
    expect(statusLine(all)).toBe("Antrag: 8 von 8 Angaben");
    expect(missingLine(all)).toBe("");
  });
  it("Eigentum oder Miete counts from Kundendaten or from the step", () => {
    const base = { hard: ["x"], helper: "niemand", existing: ["nichts"], entryBeforeCm: "50", files: [{ id: "f1" }] };
    const kd = { kk_versichertennr: "A1", kk_geburtsdatum: "1940-01-02" };
    expect(statusOf(answersOf(base), kd).missing).toEqual(["Eigentum oder Miete"]);
    expect(statusOf(answersOf({ ...base, ownership: "miete" }), kd).missing).toEqual([]);
  });
  it("while a shower is ticked as existing, its reason counts; while someone helps, „wie oft“ counts; strain and upgrade never", () => {
    const base = { hard: ["x"], helper: "angehoerige", helpFrequency: "taeglich", entryBeforeCm: "18", files: [{ id: "f1" }] };
    const open = statusOf(answersOf({ ...base, existing: ["dusche"], carerStrained: "ja", upgradePending: "nein" }), KD_FULL);
    expect(statusLine(open)).toBe("Antrag: 9 von 10 Angaben");
    expect(open.missing).toEqual(["warum Dusche nicht reicht"]);
    expect(statusLine(statusOf(answersOf({ ...base, existing: ["dusche"], showerWhy: ["Einstieg zu hoch"] }), KD_FULL))).toBe("Antrag: 10 von 10 Angaben");
    expect(statusLine(statusOf(answersOf({ ...base, existing: ["haltegriffe"], showerWhy: ["Einstieg zu hoch"] }), KD_FULL))).toBe("Antrag: 9 von 9 Angaben");
    const noFrequency = statusOf(answersOf({ ...base, helpFrequency: "", existing: ["haltegriffe"] }), KD_FULL);
    expect(noFrequency.missing).toEqual(["wie oft geholfen wird"]);
    expect(statusOf(answersOf({ ...base, helper: "niemand", existing: ["haltegriffe"] }), KD_FULL).total).toBe(8);
  });
});

describe("Kassenantrag: „Wie oft?“ and „Eigentum oder Miete?“ (owner 2026-12-04)", () => {
  it("„Wie oft?“ is asked while Angehörige or the Pflegedienst help; tapped again → cleared", () => {
    expect(asksFrequency({ helper: "angehoerige" })).toBe(true);
    expect(asksFrequency({ helper: "pflegedienst" })).toBe(true);
    expect(asksFrequency({ helper: "niemand" })).toBe(false);
    expect(asksFrequency({ helper: "" })).toBe(false);
    expect(pickFrequency("", "taeglich")).toBe("taeglich");
    expect(pickFrequency("taeglich", "taeglich")).toBe("");
    expect(pickFrequency("taeglich", "gelegentlich")).toBe("gelegentlich");
  });
  it("Kundendaten's answer is shown as the default; the step's own answer wins; the landlord's consent is read, never asked", () => {
    expect(ownershipShown({ ownership: "" }, { wohnsituation: "Miete" })).toBe("miete");
    expect(ownershipFromKundendaten({ ownership: "" }, { wohnsituation: "Miete" })).toBe(true);
    expect(ownershipShown({ ownership: "eigentum" }, { wohnsituation: "Miete" })).toBe("eigentum");
    expect(ownershipFromKundendaten({ ownership: "eigentum" }, { wohnsituation: "Miete" })).toBe(false);
    expect(ownershipShown({ ownership: "" }, {})).toBe("");
    expect(pickOwnership("", "miete")).toBe("miete");
    expect(pickOwnership("miete", "miete")).toBe("");
    expect(landlordText({ vermieterGenehmigung: "Noch ausstehend" })).toBe("Noch ausstehend");
    expect(landlordText({})).toBe("nicht angegeben – bitte in Kundendaten ergänzen");
  });
});

describe("Kassenantrag: the Kasse", () => {
  it("suggests by name and alias from 2 characters on; a full name asks nothing more", () => {
    expect(kasseSuggestions("a", PFLEGEKASSEN)).toEqual([]);
    expect(kasseSuggestions("Techniker", PFLEGEKASSEN).map((k) => k.id)).toEqual(["tk"]);
    expect(kasseSuggestions("ikk", PFLEGEKASSEN).map((k) => k.id)).toEqual(["ikk-classic", "ikk-gesund-plus"]);
    expect(kasseSuggestions("Knappschaft-Bahn", PFLEGEKASSEN).map((k) => k.id)).toEqual(["knappschaft"]);
    expect(kasseSuggestions("BARMER", PFLEGEKASSEN)).toEqual([]);
    expect(kasseSuggestions("Unbekannte Kasse", PFLEGEKASSEN)).toEqual([]);
    expect(findKasse("tk")?.id).toBe("tk");
  });
  it("a picked Kasse fills the address only into an empty field and only with a full list address", () => {
    expect(pickKasse(kasse("barmer"), "")).toEqual({ kassenkundeName: "BARMER", kk_krankenkasseAdresse: "73524 Schwäbisch Gmünd" });
    expect(pickKasse(kasse("knappschaft"), "  ")).toEqual({ kassenkundeName: "KNAPPSCHAFT", kk_krankenkasseAdresse: "Fachzentrum für Hilfsmittel, 45095 Essen" });
    expect(pickKasse(kasse("barmer"), "Postfach 1, 12345 Ort")).toEqual({ kassenkundeName: "BARMER" });
    // „Pflegeabteilung“ only: never prefilled
    expect(pickKasse(kasse("dak"), "")).toEqual({ kassenkundeName: "DAK" });
  });
});

describe("Kassenantrag: photos", () => {
  it("the key: the deal number, else the key the offer was opened under; none → \"\"", () => {
    expect(photoKey({ auftragId: "4711" }, "t-0123456789abcdef01234567")).toBe("4711");
    expect(photoKey({}, "t-0123456789abcdef01234567")).toBe("t-0123456789abcdef01234567");
    expect(photoKey({}, "4712")).toBe("4712");
    expect(photoKey({}, null)).toBe("");
  });
  it("reduces to at most 1600 px on the longest side, never enlarges; names it .jpg", () => {
    expect(fitSize(4032, 3024)).toEqual({ w: 1600, h: 1200 });
    expect(fitSize(3024, 4032)).toEqual({ w: 1200, h: 1600 });
    expect(fitSize(800, 600)).toEqual({ w: 800, h: 600 });
    expect(jpegName("IMG_0001.HEIC")).toBe("IMG_0001.jpg");
    expect(jpegName("")).toBe("bad-heute.jpg");
  });
  it("the original goes up only as JPEG / PNG within 8 MB", () => {
    expect(asIs(new File(["x"], "a.jpg", { type: "image/jpeg" }))?.mime).toBe("image/jpeg");
    expect(asIs(new File(["x"], "a.heic", { type: "image/heic" }))).toBeNull();
    expect(asIs(new File([new Uint8Array(8 * 1024 * 1024 + 1)], "a.png", { type: "image/png" }))).toBeNull();
  });
});

describe("Kassenantrag admin: the chip lists", () => {
  const l = { confirmed: ["A", "B"], proposed: ["Neu", "Alt"] };
  it("„Übernehmen“ moves a proposal to the confirmed list; „Verwerfen“ drops it", () => {
    expect(confirmChip(l, "Neu")).toEqual({ confirmed: ["A", "B", "Neu"], proposed: ["Alt"] });
    expect(discardChip(l, "Alt")).toEqual({ confirmed: ["A", "B"], proposed: ["Neu"] });
  });
  it("removing and adding a confirmed entry; a known or empty one is not added", () => {
    expect(removeChip(l, "a")).toEqual({ confirmed: ["B"], proposed: ["Neu", "Alt"] });
    expect(addChip(l, "  C ")).toEqual({ confirmed: ["A", "B", "C"], proposed: ["Neu", "Alt"] });
    expect(addChip(l, "neu")).toEqual({ confirmed: ["A", "B", "neu"], proposed: ["Alt"] });
    expect(addChip(l, "b")).toBeNull();
    expect(addChip(l, " ")).toBeNull();
  });
});

describe("Kassenantrag: two insured persons (owner 2026-12-04)", () => {
  const KD2 = { twoPersons: "8360", firstName: "Erika", lastName: "Muster", partnerFirstName: "Max", partnerLastName: "Muster", partnerPflegegrad: "2" };
  it("the switch is shown with „2 Personen“ and a Pflegegrad of the second person; labels carry the names", () => {
    expect(asksSecondPerson(KD2)).toBe(true);
    expect(asksSecondPerson({ ...KD2, partnerPflegegrad: "" })).toBe(false);
    expect(asksSecondPerson({ ...KD2, twoPersons: "" })).toBe(false);
    expect(personLabel(KD2, 1)).toBe("Person 1 (Erika Muster)");
    expect(personLabel({}, 2)).toBe("Person 2");
  });
  it("answers: person 1's care answers flat, person 2's in `p2`; the bathroom shared; other keys kept", () => {
    const stored = { on: true, hard: ["A"], helper: "niemand", existing: ["nichts"], extra: 1 };
    const after = withAnswers(stored, { hard: ["B"], helper: "pflegedienst", existing: ["haltegriffe"] }, 2);
    expect(after).toEqual({ on: true, hard: ["A"], helper: "niemand", existing: ["haltegriffe"], extra: 1, p2: { hard: ["B"], helper: "pflegedienst" } });
    expect(withAnswers(after, { helpFrequency: "taeglich" }, 2).p2).toEqual({ hard: ["B"], helper: "pflegedienst", helpFrequency: "taeglich" });
    expect(withAnswers(after, { hard: ["C"] }, 1)).toMatchObject({ hard: ["C"], p2: { hard: ["B"] } });
    expect(answersOf(after, 2)).toMatchObject({ hard: ["B"], helper: "pflegedienst", existing: ["haltegriffe"] });
    expect(answersOf(after, 1)).toMatchObject({ hard: ["A"], helper: "niemand", existing: ["haltegriffe"] });
    // an old offer (flat answers only): person 1; person 2 empty
    expect(answersOf(stored, 2)).toMatchObject({ hard: [], helper: "", existing: ["nichts"] });
  });
  it("the status counts person 2's care answers and fields, marked", () => {
    const kd = { ...KD2, kk_versichertennr: "A1", kk_geburtsdatum: "1940-01-02", wohnsituation: "Eigentum" };
    const one = answersOf({ hard: ["x"], helper: "niemand", existing: ["nichts"], entryBeforeCm: "50", files: [{ id: "f1" }], p2: { helper: "angehoerige" } });
    const s = statusOf(one, kd, answersOf({ p2: { helper: "angehoerige" } }, 2));
    expect(statusLine(s)).toBe("Antrag: 9 von 13 Angaben");
    expect(s.missing).toEqual(["schwerfällt (Person 2)", "wie oft geholfen wird (Person 2)", "Versichertennummer (Person 2)", "Geburtsdatum (Person 2)"]);
    expect(INSURED_FIELDS[2]).toEqual({ kvnr: "partnerKvnr", birth: "partnerGeburtsdatum" });
  });
});
