// Kassenantrag — the pure core (KASSENANTRAG-PLAN §15): facts + gaps, reason text, standard
// sentence, letter, mail subject, deadline, HTML. Invented data only.
import { describe, expect, it } from "vitest";
import {
  LEVEL_ENTRY_MAX_CM, LEVEL_SHOWER_MARKER, MODERNISATION_SENTENCE, attachmentList, kassenantragFacts, letterParts, mailDraft, measureLines, nextBusinessDeadline,
  personOf, reasonText, seatInOffer, showerAdjective, standardFixture, taskDescription, taskTitle, timelineComment, trayHeightCm, letterText, type KassenantragFacts,
} from "../src/modules/kassenantrag/facts.js";
import { beforeAfterSvg, differenceText, evidenceHtml, mappeHtml } from "../src/modules/kassenantrag/letter.js";

const WORK = ["- Entfernen und Entsorgen der Badewanne inkl. Befliesung", "- Einbau der Duschwanne", "• Montage Haltegriff"];
const offer = (over: Record<string, any> = {}, ka: Record<string, any> | null = {
  on: true, hard: ["In die Wanne einsteigen", "Sturz oder Beinahe-Sturz im Bad"], entryBeforeCm: "55", consent: true,
  files: [{ id: "a".repeat(24), name: "bad.jpg" }], helper: "angehoerige", existing: ["nichts"],
}) => ({
  activeOffer: "bu",
  Kundendaten: {
    salutation: "Frau", firstName: "Erika", lastName: "Muster", street: "Musterweg 1", postalCode: "95028", city: "Hof",
    payer: "Kassenkunde", kassenkundeName: "AOK Bayern", kk_krankenkasseAdresse: "", kk_geburtsdatum: "1940-02-03", kk_versichertennr: "A123456789",
    pflegegrad: "3", wohnsituation: "Eigentum", emc2_contact: "SW", ...over.Kundendaten,
  },
  duschwanne: { chosenTrayProductId: "SLA1690", traySize: "90 x 160 x 3 cm", trayEnabled: true, workTasks: ["remove_tub", "install_tray"], ...over.duschwanne },
  ...(ka ? { kassenantrag: ka } : {}),
});
const facts = (o: Record<string, any> = offer(), workLines = WORK, signed?: Record<string, string>) => kassenantragFacts({ payload: o, offerNumber: "ANG2026-1130-100000", workLines, materialLines: [], signed });
const F = (patch: Partial<KassenantragFacts>) => ({ ...facts(), ...patch }) as KassenantragFacts;

describe("facts and gaps", () => {
  it("a full offer: everything read, complete", () => {
    const f = facts();
    expect(f.customer).toEqual({ salutation: "Frau", firstName: "Erika", lastName: "Muster", birthDate: "03.02.1940", insuranceNumber: "A123456789", street: "Musterweg 1", postalCode: "95028", city: "Hof" });
    expect(f.kasse.entry?.id).toBe("aok-bayern");
    expect(f.kasse.letterAddress).toEqual(["AOK Bayern – Die Gesundheitskasse", "Pflegeabteilung"]);
    expect(f.workLines).toEqual(["Entfernen und Entsorgen der Badewanne inkl. Befliesung", "Einbau der Duschwanne", "Montage Haltegriff"]);
    expect(f).toMatchObject({ conversion: "bathtub", trayChosen: true, entryBeforeCm: 55, entryAfterCm: 3, added: ["Haltegriff"], pflegegrad: "3", secondPerson: false, helper: "angehoerige", existing: [] });
    expect(f.gaps).toEqual([]);
  });

  it("an offer WITHOUT the card: every answer of the card is a gap (and the missing customer data)", () => {
    const f = facts(offer({ Kundendaten: { kk_versichertennr: "", kk_geburtsdatum: "" } }, null));
    expect(f.cardOn).toBe(false);
    expect(f.gaps).toEqual([
      "Versichertennummer", "Geburtsdatum", "Einstiegshöhe heute", "Angaben, was schwerfällt", "Angabe, wer heute hilft",
      "Angabe, was schon vorhanden ist", "Foto vom Bad", "Einverständnis des Kunden",
    ]);
  });

  it("an empty card counts like no card", () => {
    const f = facts(offer({}, { on: true, hard: [], entryBeforeCm: "", consent: false, files: [], helper: "", existing: [] }));
    expect(f.gaps).toEqual(["Einstiegshöhe heute", "Angaben, was schwerfällt", "Angabe, wer heute hilft", "Angabe, was schon vorhanden ist", "Foto vom Bad", "Einverständnis des Kunden"]);
  });

  it("unknown Kasse, no tray, renting without consent, level shower existing", () => {
    const f = facts(offer({ Kundendaten: { kassenkundeName: "Kleine BKK", wohnsituation: "Miete", vermieterGenehmigung: "Noch ausstehend" }, duschwanne: { chosenTrayProductId: "" } },
      { on: true, hard: ["X"], entryBeforeCm: "50", consent: true, files: [{ id: "b".repeat(24) }], helper: "niemand", existing: ["ebenerdige-dusche", "nichts"] }));
    expect(f.gaps).toEqual(["Pflegekasse nicht in der Liste", "Anschrift der Pflegekasse", "Zustimmung des Vermieters", "Duschwanne nicht gewählt", "Begründung, warum die vorhandene Dusche nicht ausreicht"]);
    expect(f.existing).toEqual(["ebenerdige-dusche"]);
  });

  it("tray height: Slate 3, Badolux 2,6, else from „W x L x H cm“, else unknown", () => {
    expect(trayHeightCm({ chosenTrayProductId: "SLA1" })).toBe(3);
    expect(trayHeightCm({ chosenTrayProductId: "DW011", traySize: "80 x 170 x 2.6 cm" })).toBe(2.6);
    expect(trayHeightCm({ chosenTrayProductId: "X1", traySize: "80 x 170 x 4,5 cm" })).toBe(4.5);
    expect(trayHeightCm({ chosenTrayProductId: "X1", traySize: "80 x 170" })).toBeNull();
    const f = facts(offer({ duschwanne: { chosenTrayProductId: "FREI", traySize: "" } }));
    expect(f.entryAfterCm).toBeNull();
    expect(f.gaps).toEqual(["Einstiegshöhe danach (Duschwanne ohne Höhenangabe)"]);
  });
});

describe("reason text", () => {
  it("several chips, both heights, Frau → „die Versicherte“, helper Angehörige, then § 40 + modernisation", () => {
    const r = reasonText(facts());
    expect(r.individual).toBe(
      "Der Einstieg in die vorhandene Badewanne ist für die Versicherte nicht mehr sicher möglich; im Bad kam es bereits zu einem Sturz bzw. Beinahe-Sturz. " +
      "Beim Waschen ist die Versicherte heute auf die Hilfe von Angehörigen angewiesen. " +
      "Durch den Umbau der Badewanne zu einer flachen Dusche mit Haltegriff kann sie das Bad wieder selbstständig und sicher nutzen. " +
      "Die Einstiegshöhe sinkt dabei von ca. 55 cm auf ca. 3 cm.");
    expect(r.text).toBe(`${r.individual} ${r.standard} ${MODERNISATION_SENTENCE}`);
    expect(r.standard).toMatch(/^Aufgrund der bestehenden körperlichen Einschränkungen ist die sichere Nutzung der bisherigen Badewanne erheblich beeinträchtigt\. /);
  });

  it("Herr → „der Versicherte“ / er / ihm; in + out merged; an unknown chip gets the generic fragment", () => {
    const f = F({ customer: { ...facts().customer, salutation: "Herr" }, hard: ["In die Wanne einsteigen", "Aus der Wanne aussteigen", "Hinsetzen / Aufstehen", "Kniet schlecht"], helper: "pflegedienst" });
    expect(reasonText(f).individual).toBe(
      "Der Ein- und Ausstieg in die bzw. aus der vorhandenen Badewanne ist für den Versicherten nicht mehr sicher möglich; das Hinsetzen und Aufstehen im Bad fällt ihm schwer; zudem bereitet ihm Folgendes Schwierigkeiten: „Kniet schlecht“. " +
      "Beim Waschen ist der Versicherte heute auf die Hilfe eines Pflegedienstes angewiesen. " +
      "Durch den Umbau der Badewanne zu einer flachen Dusche mit Haltegriff kann er das Bad wieder selbstständig und sicher nutzen. " +
      "Die Einstiegshöhe sinkt dabei von ca. 55 cm auf ca. 3 cm.");
  });

  it("helper niemand, adapted to der/die", () => {
    expect(reasonText(F({ helper: "niemand" })).individual).toContain("Die Versicherte wäscht sich bislang ohne fremde Hilfe; das ist nur noch unter Sturzgefahr möglich.");
    expect(reasonText(F({ helper: "niemand", customer: { ...facts().customer, salutation: "Herr" } })).individual).toContain("Der Versicherte wäscht sich bislang ohne fremde Hilfe;");
  });

  it("level shower existing: the generic sentence with the marker; aids: not enough", () => {
    const r = reasonText(F({ existing: ["ebenerdige-dusche", "haltegriffe", "wannenlift"] }));
    expect(r.individual).toContain(`Die vorhandene Dusche kann in ihrem jetzigen Zustand nicht sicher genutzt werden; ${LEVEL_SHOWER_MARKER}`);
    expect(r.individual).toContain("Die vorhandenen Hilfen (Haltegriffe / Wannenlift) reichen nicht mehr aus.");
  });

  it("heights unknown: no height sentence; only the after height known: „beträgt danach“", () => {
    expect(reasonText(F({ entryBeforeCm: null, entryAfterCm: null })).individual).not.toMatch(/Einstiegshöhe/);
    expect(reasonText(F({ entryBeforeCm: null })).individual).toMatch(/Die Einstiegshöhe beträgt danach nur noch ca\. 3 cm\.$/);
  });

  it("no answers at all: empty individual part, standard + modernisation only; unknown salutation → „die versicherte Person“", () => {
    const r = reasonText(F({ hard: [], entryBeforeCm: null, helper: "", existing: [] }));
    expect(r.individual).toBe("");
    expect(r.text).toBe(`${r.standard} ${MODERNISATION_SENTENCE}`);
    expect(reasonText(F({ hard: ["Toilette zu niedrig"], customer: { ...facts().customer, salutation: "" } })).individual).toMatch(/^Die Toilette ist für sie zu niedrig\. Beim Waschen ist die versicherte Person heute/);
  });

  it("standard sentence fixture: Badewanne / Wanne (not Duschwanne) → Badewanne; Dusch → Duschwanne; else Sanitäreinrichtungen", () => {
    expect(standardFixture(["Einbau der Duschwanne", "Wannenaufsatz entfernen"])).toBe("Badewanne");
    expect(standardFixture(["Einbau der Duschwanne", "Entfernen der Duschabtrennung"])).toBe("Duschwanne");
    expect(standardFixture(["Montage Haltegriff"])).toBe("Sanitäreinrichtungen");
    expect(standardFixture([])).toBe("Sanitäreinrichtungen");
  });
});

describe("letter, mail, office texts", () => {
  it("letter text: customer, reason, answers, i. A.", () => {
    const t = letterText(facts(), "SW", "EmC2");
    expect(t).toContain("im Auftrag unserer Kundin Muster, Erika, geb. 03.02.1940, versichert bei Ihnen unter der Versichertennummer A123456789");
    expect(t).toContain("Geplante Maßnahmen (Angebot ANG2026-1130-100000):\n- Entfernen und Entsorgen der Badewanne inkl. Befliesung\n- Einbau der Duschwanne\n- Montage Haltegriff");
    expect(t).toContain(reasonText(facts()).text);
    expect(t).toContain("- Wohnsituation: Eigentum\n- Weitere pflegebedürftige Personen, die das Bad nutzen: keine\n- Ziel der Maßnahme: die häusliche Pflege wird erheblich erleichtert");
    expect(t.endsWith("Mit freundlichen Grüßen\nEmC2\nService & Vertrieb\ni. A. SW")).toBe(true);
  });
  it("mail subject: Nachname Vorname, KVNR or „(fehlt)“", () => {
    expect(mailDraft(facts()).subject).toBe("Wohnumfeldverbesserung – Muster Erika – KVNR: A123456789");
    expect(mailDraft(facts(offer({ Kundendaten: { kk_versichertennr: "" } }))).subject).toBe("Wohnumfeldverbesserung – Muster Erika – KVNR: (fehlt)");
  });
  it("comment, title, task description (stage sentence, Kasse's way, magicplan placeholder)", () => {
    const f = facts(offer({ Kundendaten: { kk_versichertennr: "" } }));
    expect(timelineComment(f)).toBe("Konfigurator: Unterlagen für den Antrag an die AOK Bayern liegen bereit (ANG2026-1130-100000). Es fehlt: Versichertennummer. Der Antrag wurde NICHT an die Kasse gesendet – das Büro prüft und versendet.");
    expect(timelineComment(facts())).toContain("liegen bereit (ANG2026-1130-100000). Vollständig. Der Antrag");
    expect(taskTitle(f)).toBe("Antrag Pflegekasse: Muster Erika (AOK Bayern) – ANG2026-1130-100000");
    const d = taskDescription(f, { trigger: "stage", magicplanLink: "", signerName: "SW", companyName: "EmC2" });
    expect(d).toContain("Unterschrift kam nicht über den Konfigurator. Verwendet wurde das neueste Badumbau-Angebot ANG2026-1130-100000 – bitte prüfen, ob es das unterschriebene ist.");
    expect(d).toContain("Versand: per E-Mail");
    expect(d).toContain("Formular der Kasse: https://");
    expect(d).toContain("Bestandsplan (magicplan): folgt nach der Synchronisierung (Feld „MagicPlan Link“ im Auftrag)");
    expect(d).toContain("Betreff zum Kopieren: Wohnumfeldverbesserung – Muster Erika – KVNR: (fehlt)");
    expect(taskDescription(f, { trigger: "signing", magicplanLink: "https://plan.example/x", signerName: "SW", companyName: "EmC2" })).not.toContain("Unterschrift kam nicht");
    const unknown = facts(offer({ Kundendaten: { kassenkundeName: "Kleine BKK" } }));
    expect(taskDescription(unknown, { trigger: "signing", magicplanLink: "", signerName: "", companyName: "EmC2" })).toContain("nicht in der Liste, bitte Anschrift prüfen");
  });
});

describe("test run 2026-12-02 (owner 2026-12-03)", () => {
  const herr = (kd: Record<string, any> = {}) => offer({ Kundendaten: { salutation: "Herr", firstName: "Max", lastName: "Test-Mustermann", ...kd } });

  it("birth date: the step's own field first, then the AH field, then what was typed on the signed Vollmacht / Abtretung — printed TT.MM.JJJJ", () => {
    const none = { kk_geburtsdatum: "", kk_versichertennr: "" };
    expect(facts(herr(none), WORK, { geburtsdatum: "12122000", kk_versichertennr: "a 123 456 789" }).customer).toMatchObject({ birthDate: "12.12.2000", insuranceNumber: "A123456789" });
    expect(facts(herr(none), WORK, { geburtsdatum: "12122000" }).gaps).not.toContain("Geburtsdatum");
    expect(facts(herr({ kk_geburtsdatum: "1940-02-03" }), WORK, { geburtsdatum: "12122000" }).customer.birthDate).toBe("03.02.1940");
    expect(facts(herr({ kk_geburtsdatum: "", ah_geburtsdatum: "5.6.1941" })).customer.birthDate).toBe("05.06.1941");
    expect(facts(herr({ kk_geburtsdatum: "irgendwann" })).customer.birthDate).toBe("irgendwann"); // unreadable: as stored
    expect(facts(herr(none)).gaps.slice(0, 2)).toEqual(["Versichertennummer", "Geburtsdatum"]);
  });
  it("Pflegegrad, Kasse and its address: also from the signed forms when the offer has none", () => {
    const f = facts(herr({ pflegegrad: "", kassenkundeName: "", kk_krankenkasseAdresse: "" }), WORK, { pflegegrad: "2", kassenkundeName: "AOK Bayern", kk_krankenkasseAdresse: "Postfach 1, 95028 Hof" });
    expect(f.pflegegrad).toBe("2");
    expect(f.kasse.entry?.id).toBe("aok-bayern");
    expect(f.gaps).not.toContain("Pflegegrad");
  });

  it("gender from the insured person's salutation: Herr / Frau / Familie or none → neutral", () => {
    const letter = (sal: string) => letterText(facts(herr({ salutation: sal })), "SW", "EmC2");
    expect(letter("Herr")).toContain("im Auftrag unseres Kunden Test-Mustermann, Max, geb. 03.02.1940");
    expect(letter("Herr")).toContain("- die Vollmacht des Versicherten");
    expect(letter("Frau")).toContain("im Auftrag unserer Kundin Test-Mustermann, Max");
    expect(letter("Frau")).toContain("- die Vollmacht der Versicherten");
    for (const sal of ["Familie", ""]) {
      expect(letter(sal)).toContain("im Auftrag der versicherten Person Test-Mustermann, Max");
      expect(letter(sal)).toContain("- die Vollmacht der versicherten Person");
      expect(letter(sal)).not.toMatch(/Kundin|Kunden |Kundschaft|\/r\b|des\/der/);
    }
    expect(personOf("Herr")).toMatchObject({ nom: "der Versicherte", he: "er", client: "unseres Kunden" });
    expect(personOf("Frau")).toMatchObject({ nom: "die Versicherte", he: "sie", client: "unserer Kundin" });
    expect(personOf("Familie")).toMatchObject({ nom: "die versicherte Person", he: "sie", client: "der versicherten Person" });
    const parts = (sal: string) => letterParts(facts(herr({ salutation: sal })), "SW", "EmC2").insuredLine;
    expect(parts("Herr")).toMatch(/^Versicherter: Test-Mustermann, Max · geb\. 03\.02\.1940/);
    expect(parts("Frau")).toMatch(/^Versicherte: /);
    expect(parts("Familie")).toMatch(/^Versicherte Person: /);
    expect(reasonText(facts(herr())).individual).toContain("ist für den Versicherten nicht mehr sicher möglich");
  });

  it("„bodengleich“ only up to 2 cm entry after the work, else „flach“; unknown → „flach“", () => {
    expect(LEVEL_ENTRY_MAX_CM).toBe(2);
    expect(showerAdjective(2)).toBe("bodengleichen");
    expect(showerAdjective(2.6)).toBe("flachen");
    expect(showerAdjective(null)).toBe("flachen");
    expect(reasonText(F({ entryAfterCm: 2.6 })).individual).toContain("zu einer flachen Dusche");
    expect(reasonText(F({ entryAfterCm: 1.5 })).individual).toContain("zu einer bodengleichen Dusche");
  });

  it("Duschsitz only when a seat is in the offer — never from a printed line alone", () => {
    const withLine = kassenantragFacts({ payload: offer(), offerNumber: "X", workLines: WORK, materialLines: ["Klappsitz derby plus 362x91x381mm DEPKS"] });
    expect(withLine.added).toEqual(["Haltegriff"]);
    expect(reasonText(withLine).individual).not.toContain("Duschsitz");
    expect(seatInOffer({ optional: { "optSeat[]": ["Klappsitz derby plus 362x91x381mm bis 110kg verchromt VIGOUR DEPKS"], qty_DEPKS: "1" } })).toBe(true);
    expect(seatInOffer({ optional: { qty_78090000: "2" } })).toBe(true);
    expect(seatInOffer({ optional: { qty_DEPKS: "0", qty_CLPESDH: "0" } })).toBe(false);
    expect(seatInOffer({ optional: { quickAdd: [{ label: "Duschhocker Sonder", qty: 1, price: 50 }] } })).toBe(true);
    expect(seatInOffer({ optional: { quickAdd: [{ label: "Duschhocker Sonder", qty: 0, price: 50 }] } })).toBe(false);
    expect(seatInOffer({})).toBe(false);
    const seat = facts({ ...offer(), optional: { "optSeat[]": ["Duschhocker"], qty_78090000: "1" } });
    expect(seat.added).toEqual(["Haltegriff", "Duschsitz"]);
    expect(reasonText(seat).individual).toContain("zu einer flachen Dusche mit Haltegriff und Duschsitz kann sie");
  });

  it("Geplante Maßnahmen: no Trockenbau gap rows, no exact repeats, the Optional thermostat line not next to the thermostat work item", () => {
    expect(measureLines([
      "Entfernen und Entsorgen der Badewanne inkl. Befliesung", "Aluprofil für Trockenbau (100 mm) statt Verbindungsprofil", "Aluprofil für Trockenbau statt Verbindungsprofil",
      "Austausch eines Thermostats", "Auswechseln eines Aufputz-Thermostats", "Einbau der Duschwanne", "einbau der duschwanne",
    ])).toEqual(["Entfernen und Entsorgen der Badewanne inkl. Befliesung", "Auswechseln eines Aufputz-Thermostats", "Einbau der Duschwanne"]);
    expect(measureLines(["Austausch eines Thermostats"])).toEqual(["Austausch eines Thermostats"]);
    expect(measureLines(["Austausch eines Thermostats", "Auswechseln des Duschsystems inkl. Aufputz-Thermostat"])).toEqual(["Auswechseln des Duschsystems inkl. Aufputz-Thermostat"]);
    const f = facts(offer(), ["- Einbau der Duschwanne", "- Aluprofil für Trockenbau (100 mm) statt Verbindungsprofil"]);
    expect(letterText(f, "SW", "EmC2")).not.toContain("Aluprofil");
  });

  it("„Im Anhang“ names the Nachweisblatt", () => {
    expect(attachmentList(facts())).toEqual([
      "die Vollmacht der Versicherten", "das Angebot zu den geplanten wohnumfeldverbessernden Maßnahmen", "die Abtretungserklärung",
      "das Nachweisblatt (Einstieg vorher / nachher, Begründung)",
    ]);
    expect(attachmentList(facts(), { evidenceSheet: false })).toHaveLength(3);
    expect(letterText(facts(), "SW", "EmC2")).toContain("Im Anhang übersenden wir Ihnen:\n- die Vollmacht der Versicherten\n- das Angebot zu den geplanten wohnumfeldverbessernden Maßnahmen\n- die Abtretungserklärung\n- das Nachweisblatt (Einstieg vorher / nachher, Begründung)");
  });
});

describe("next business day 17:00 Berlin", () => {
  it.each([
    ["Tue → Wed (winter, +01:00)", "2026-12-01T10:00:00Z", "2026-12-02T17:00:00+01:00"],
    ["Fri → Mon", "2026-12-04T15:00:00Z", "2026-12-07T17:00:00+01:00"],
    ["Sat → Mon", "2026-12-05T09:00:00Z", "2026-12-07T17:00:00+01:00"],
    ["Sun → Mon", "2026-12-06T09:00:00Z", "2026-12-07T17:00:00+01:00"],
    ["Fri 23:30 Berlin (UTC still Fri) → Mon", "2026-12-04T22:30:00Z", "2026-12-07T17:00:00+01:00"],
    ["Thu 00:30 Berlin (UTC still Wed) → Fri", "2026-12-02T23:30:00Z", "2026-12-04T17:00:00+01:00"],
    ["summer time (+02:00)", "2026-06-02T10:00:00Z", "2026-06-03T17:00:00+02:00"],
  ])("%s", (_n, now, due) => expect(nextBusinessDeadline(new Date(now))).toBe(due));
});

describe("HTML", () => {
  it("drawing: both heights; an unknown one shows „Maß fehlt“; the difference line", () => {
    expect(beforeAfterSvg(facts())).toContain("Einstieg ca. 55 cm");
    expect(beforeAfterSvg(facts())).toContain("Einstieg ca. 3 cm");
    expect(differenceText(facts())).toBe("Der Einstieg wird um ca. 52 cm niedriger (von ca. 55 cm auf ca. 3 cm).");
    const noBefore = F({ entryBeforeCm: null });
    expect(beforeAfterSvg(noBefore)).toContain("Maß fehlt");
    expect(differenceText(noBefore)).toBe("Unterschied der Einstiegshöhe: nicht berechenbar (Maß fehlt).");
  });
  it("evidence sheet: helper and existing lines, photos, plan link, i. A.; HTML escaped", () => {
    const h = evidenceHtml(F({ hard: ["<b>x</b>"] }), [{ name: "bad.jpg", mime: "image/jpeg", base64: "AAAA" }], { magicplanLink: "https://plan.example/1", signerName: "SW" });
    expect(h).toContain("Hilfe beim Waschen heute: Angehörige");
    expect(h).toContain("Schon vorhanden: nichts davon");
    expect(h).toContain('src="data:image/jpeg;base64,AAAA"');
    expect(h).toContain("Bestandsplan (magicplan): https://plan.example/1");
    expect(h).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(h).toContain("i. A. SW");
    const none = evidenceHtml(F({ helper: "", existing: [], gaps: ["Angabe, was schon vorhanden ist"] }), [], { magicplanLink: "", signerName: "" });
    // unanswered parts are left out: the sheet goes to the Kasse as it is
    for (const gone of ["Hilfe beim Waschen heute", "Schon vorhanden", "Fotos vom Bad", "Bestandsplan", "keine Angabe", "Kein Foto", "folgt nach"]) expect(none).not.toContain(gone);
  });
  it("the Mappe: letter (address in the window, date) then the evidence sheet", () => {
    const h = mappeHtml(facts(), [], { magicplanLink: "", signerName: "SW", companyName: "EmC2", today: new Date("2026-11-30T10:00:00Z") });
    expect(h.indexOf('class="window"')).toBeLessThan(h.indexOf("Nachweisblatt"));
    expect(h).toContain("<div>AOK Bayern – Die Gesundheitskasse</div><div>Pflegeabteilung</div>");
    expect(h).toContain("Hof, 30.11.2026");
  });
  it("the date is a line of its own in the flow — after the window, before the subject; never positioned absolutely", () => {
    const f = facts(offer({ Kundendaten: { salutation: "Herr", firstName: "Maximilian Alexander", lastName: "Test-Mustermann-Langenamen" } }));
    const h = mappeHtml(f, [], { magicplanLink: "", signerName: "SW", companyName: "EmC2", today: new Date("2026-12-02T10:00:00Z") });
    const css = /<style>([\s\S]*?)<\/style>/.exec(h)![1]!;
    const dateRule = /\.date\s*\{([^}]*)\}/.exec(css)![1]!;
    expect(dateRule).not.toMatch(/position\s*:\s*(absolute|fixed)/);
    expect(dateRule).toMatch(/text-align:\s*right/);
    expect(css).not.toMatch(/position\s*:\s*(absolute|fixed)/);
    const iWindow = h.indexOf('class="window"'), iDate = h.indexOf('<div class="date">Hof, 02.12.2026</div>'), iSubject = h.indexOf('class="subject"'), iInsured = h.indexOf("Versicherter: ");
    expect(iWindow).toBeGreaterThan(-1);
    expect(iDate).toBeGreaterThan(iWindow);
    expect(iSubject).toBeGreaterThan(iDate);
    expect(iInsured).toBeGreaterThan(iSubject);
  });
});
