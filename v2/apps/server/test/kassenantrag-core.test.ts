// Kassenantrag — the pure core (KASSENANTRAG-PLAN §15): facts + gaps, reason text, standard
// sentence, letter, mail subject, deadline, HTML. Invented data only.
import { describe, expect, it } from "vitest";
import { kassenantragFacts, measureLines, namesSeat, trayHeightCm, type KassenantragFacts } from "../src/modules/kassenantrag/facts.js";
import { beforeAfterSvg, differenceText, evidenceHtml, mappeHtml } from "../src/modules/kassenantrag/letter.js";
import { letterParts, letterText as letterTextOf, mailDraft, type LetterContext } from "../src/modules/kassenantrag/letter-text.js";
import { mappeFileName, signedByPerson, signedPersonFields } from "../src/modules/kassenantrag/filing.js";
import { combinedGaps, nextBusinessDeadline, taskDescription, taskTitle, timelineComment } from "../src/modules/kassenantrag/office.js";
import { personOf } from "../src/modules/kassenantrag/person.js";
import { AIM_TEXT, LEVEL_ENTRY_MAX_CM, aimText, purposeSentence, reasonText, showerAdjective } from "../src/modules/kassenantrag/reason.js";
import { ECONOMY_SENTENCE, MODERNISATION_SENTENCE, SINGLE_MEASURE_SENTENCE, attachmentList, coUserSentences, ownershipSentences } from "../src/modules/kassenantrag/sentences.js";

/** „§ 40 Abs. 4 SGB XI“ with non-breaking spaces, as the letter prints it */
const LAW = "§\u00a040\u00a0Abs.\u00a04\u00a0SGB\u00a0XI";
const CTX: LetterContext = { companyName: "EmC2", photos: 1, plan: false };
const letterText = (f: KassenantragFacts, ctx: Partial<LetterContext> = {}) => letterTextOf(f, { ...CTX, ...ctx });
/** tub → shower: the reason ends with the one-measure and economy sentences, then the modernisation sentence */
const TUB_END = `${SINGLE_MEASURE_SENTENCE} ${ECONOMY_SENTENCE} ${MODERNISATION_SENTENCE}`;

const WORK = ["- Entfernen und Entsorgen der Badewanne inkl. Befliesung", "- Einbau der Duschwanne", "• Montage Haltegriff"];
const offer = (over: Record<string, any> = {}, ka: Record<string, any> | null = {
  on: true, hard: ["In die Wanne einsteigen", "Sturz oder Beinahe-Sturz im Bad"], entryBeforeCm: "55", consent: true,
  files: [{ id: "a".repeat(24), name: "bad.jpg" }], helper: "angehoerige", helpFrequency: "taeglich", existing: ["nichts"],
}) => ({
  activeOffer: "bu",
  Kundendaten: {
    salutation: "Frau", firstName: "Erika", lastName: "Muster", street: "Musterweg 1", postalCode: "95028", city: "Hof",
    payer: "Kassenkunde", kassenkundeName: "Techniker Krankenkasse", kk_krankenkasseAdresse: "", kk_geburtsdatum: "1940-02-03", kk_versichertennr: "A123456789",
    pflegegrad: "3", wohnsituation: "Eigentum", emc2_contact: "SW", ...over.Kundendaten,
  },
  duschwanne: { chosenTrayProductId: "SLA1690", traySize: "90 x 160 x 3 cm", trayEnabled: true, workTasks: ["remove_tub", "install_tray"], ...over.duschwanne },
  ...(ka ? { kassenantrag: ka } : {}),
});
const facts = (o: Record<string, any> = offer(), workLines = WORK, signed?: Record<string, string>, signerName = "SW") =>
  kassenantragFacts({ payload: o, offerNumber: "ANG2026-1130-100000", workLines, materialLines: [], signed, signerName });
const F = (patch: Partial<KassenantragFacts>) => ({ ...facts(), ...patch }) as KassenantragFacts;

describe("facts and gaps", () => {
  it("a full offer: everything read, complete", () => {
    const f = facts();
    expect(f.customer).toEqual({ salutation: "Frau", firstName: "Erika", lastName: "Muster", birthDate: "03.02.1940", insuranceNumber: "A123456789", street: "Musterweg 1", postalCode: "95028", city: "Hof" });
    expect(f.kasse.entry?.id).toBe("tk");
    expect(f.kasse.letterAddress).toEqual(["Techniker Krankenkasse – Pflegeabteilung", "20902 Hamburg"]);
    expect(f.workLines).toEqual(["Entfernen und Entsorgen der Badewanne inkl. Befliesung", "Einbau der Duschwanne", "Montage Haltegriff"]);
    expect(f).toMatchObject({ conversion: "bathtub", tubToShower: true, trayChosen: true, entryBeforeCm: 55, entryAfterCm: 3, added: ["Haltegriff"], pflegegrad: "3", coUser: null, person: 1, helper: "angehoerige", helpFrequency: "taeglich", existing: [], ownership: "eigentum", signerName: "SW" });
    expect(f.kasse.mode).toBe("informal"); // TK takes the application „formlos“
    expect(f.gaps).toEqual([]);
  });

  it("an offer WITHOUT the card: every answer of the card is a gap (and the missing customer data)", () => {
    const f = facts(offer({ Kundendaten: { kk_versichertennr: "", kk_geburtsdatum: "" } }, null), WORK, undefined, "");
    expect(f.cardOn).toBe(false);
    expect(f.gaps).toEqual([
      "Versichertennummer", "Geburtsdatum", "Einstiegshöhe heute", "Angaben, was schwerfällt", "Angabe, wer heute hilft",
      "Angabe, was schon vorhanden ist", "Foto vom Bad", "Name für „i. A.“ (Ansprechpartner im Angebot)",
    ]);
  });

  it("an empty card counts like no card", () => {
    const f = facts(offer({}, { on: true, hard: [], entryBeforeCm: "", consent: false, files: [], helper: "", existing: [] }));
    expect(f.gaps).toEqual(["Einstiegshöhe heute", "Angaben, was schwerfällt", "Angabe, wer heute hilft", "Angabe, was schon vorhanden ist", "Foto vom Bad"]); // no consent gap (owner 2026-12-03)
  });

  it("unknown Kasse, no tray, renting without consent, level shower existing", () => {
    const f = facts(offer({ Kundendaten: { kassenkundeName: "Kleine BKK", wohnsituation: "Miete", vermieterGenehmigung: "Noch ausstehend" }, duschwanne: { chosenTrayProductId: "" } },
      { on: true, hard: ["X"], entryBeforeCm: "50", consent: true, files: [{ id: "b".repeat(24) }], helper: "niemand", existing: ["ebenerdige-dusche", "nichts"] }));
    expect(f.gaps).toEqual(["Pflegekasse nicht in der Liste", "Anschrift der Pflegekasse", "Zustimmung des Vermieters", "Duschwanne nicht gewählt", "Begründung, warum die vorhandene Dusche nicht ausreicht"]);
    expect(f.existing).toEqual(["ebenerdige-dusche"]);
  });

  it("the new answers: a stepped shower asks for a reason like a level one; old offers without the keys read as unanswered", () => {
    const base = { on: true, hard: ["X"], entryBeforeCm: "50", files: [{ id: "b".repeat(24) }], helper: "angehoerige", helpFrequency: "gelegentlich" };
    expect(facts(offer({}, { ...base, existing: ["dusche"] })).gaps).toEqual(["Begründung, warum die vorhandene Dusche nicht ausreicht"]);
    const answered = facts(offer({}, { ...base, existing: ["dusche"], showerWhy: ["Einstieg zu hoch", "Einstieg zu hoch", " "], showerEntryCm: "17,5", carerStrained: "ja", upgradePending: "nein" }));
    expect(answered).toMatchObject({ gaps: [], showerWhy: ["Einstieg zu hoch"], showerEntryCm: 17.5, carerStrained: true, upgradePending: false });
    expect(facts()).toMatchObject({ showerWhy: [], showerEntryCm: null, carerStrained: null, upgradePending: null });
    // a reason stored while a shower was ticked, then the shower unticked: not used
    expect(facts(offer({}, { ...base, existing: ["haltegriffe"], showerWhy: ["Einstieg zu hoch"] })).showerWhy).toEqual([]);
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

describe("reason text (owner 2026-12-03: built from the answers, no stock paragraph)", () => {
  const MOD = MODERNISATION_SENTENCE;
  const herrKd = { salutation: "Herr", firstName: "Max", lastName: "Muster" };

  it("snapshot: tub, nobody helps", () => {
    const f = facts(offer({ Kundendaten: herrKd }, { on: true, hard: ["In die Wanne einsteigen"], entryBeforeCm: "55", helper: "niemand", existing: ["nichts"] }));
    expect(reasonText(f).text).toBe(
      "Im Bad befindet sich heute eine Badewanne; die Einstiegshöhe beträgt ca. 55 cm. " +
      "Der Einstieg in die vorhandene Badewanne ist für den Versicherten nicht mehr sicher möglich. " +
      "Der Versicherte ist in Pflegegrad 3 eingestuft. " +
      "Der Versicherte wäscht sich bislang ohne fremde Hilfe. " +
      "Die Maßnahme verringert die Abhängigkeit von personeller Hilfe und stellt eine möglichst selbstständige Lebensführung wieder her. " +
      "Dazu wird die Badewanne durch eine flache Dusche mit Haltegriff ersetzt. " +
      `Die Einstiegshöhe sinkt dabei von ca. 55 cm auf ca. 3 cm. ${TUB_END}`);
  });

  it("snapshot: tub, a relative helps and is strained, upgrade pending (Badolux 2,6 cm stays)", () => {
    const f = facts(offer({ duschwanne: { chosenTrayProductId: "DW011", traySize: "80 x 170 x 2.6 cm" } },
      { on: true, hard: ["In die Wanne einsteigen", "Aus der Wanne aussteigen", "Sturz oder Beinahe-Sturz im Bad"], entryBeforeCm: "58", helper: "angehoerige", carerStrained: "ja", upgradePending: "ja", existing: ["haltegriffe"] }));
    expect(f.entryAfterCm).toBe(2.6);
    expect(reasonText(f).text).toBe(
      "Im Bad befindet sich heute eine Badewanne; die Einstiegshöhe beträgt ca. 58 cm. " +
      "Vorhanden sind bereits Haltegriffe; sie reichen nicht mehr aus. " +
      "Der Ein- und Ausstieg in die bzw. aus der vorhandenen Badewanne ist für die Versicherte nicht mehr sicher möglich; im Bad kam es bereits zu einem Sturz bzw. Beinahe-Sturz. " +
      "Die Versicherte ist in Pflegegrad 3 eingestuft. Eine Höherstufung des Pflegegrads ist beantragt. " +
      "Beim Waschen ist die Versicherte heute auf die Hilfe von Angehörigen angewiesen. " +
      "Die Hilfe im Bad ist für die Angehörigen körperlich belastend. " +
      "Die Maßnahme verhindert eine Überforderung der Pflegeperson und erleichtert die häusliche Pflege erheblich. " +
      "Dazu wird die Badewanne durch eine flache Dusche mit Haltegriff ersetzt. " +
      `Die Einstiegshöhe sinkt dabei von ca. 58 cm auf ca. 2,6 cm. ${TUB_END}`);
  });

  it("snapshot: an existing low shower with reasons (cm and an own point), shower → shower, Pflegedienst", () => {
    const f = facts(offer({ Kundendaten: herrKd, duschwanne: { workTasks: ["remove_showertub", "install_tray"] } },
      { on: true, hard: ["Sicher stehen beim Duschen"], entryBeforeCm: "18", helper: "pflegedienst", carerStrained: "nein", existing: ["dusche"],
        showerWhy: ["Einstieg zu hoch", "Zu eng für Hilfe oder Sitz", "Rutschig / kein fester Halt", "Abfluss staut"], showerEntryCm: "18" }),
      ["- Entfernen und Entsorgen der Duschwanne inkl. Befliesung", "- Einbau der Duschwanne"]);
    expect(f).toMatchObject({ conversion: "shower", showerEntryCm: 18, carerStrained: false });
    expect(f.gaps).not.toContain("Begründung, warum die vorhandene Dusche nicht ausreicht");
    expect(reasonText(f).text).toBe(
      "Im Bad befindet sich heute eine Dusche mit Duschwanne; die Einstiegshöhe beträgt ca. 18 cm. " +
      "Diese Dusche reicht nicht aus: Der Einstieg ist mit ca. 18 cm zu hoch, sie bietet zu wenig Platz für eine helfende Person und zum sicheren Sitzen und der Boden ist rutschig und bietet keinen festen Halt. " +
      "Als weiterer Grund wurde angegeben: „Abfluss staut“. " +
      "Beim Duschen kann er nicht mehr sicher stehen. " +
      "Der Versicherte ist in Pflegegrad 3 eingestuft. " +
      "Beim Waschen ist der Versicherte heute auf die Hilfe eines Pflegedienstes angewiesen. " +
      "Die Maßnahme erleichtert die häusliche Pflege erheblich. " +
      "Dazu wird die vorhandene Dusche durch eine flache Dusche ersetzt. " +
      `Die Einstiegshöhe sinkt dabei von ca. 18 cm auf ca. 3 cm. ${MOD}`); // shower → shower: no one-measure / economy sentence
  });

  it("„Wie oft?“ joins the care sentence; asked only while someone helps (else ignored and no gap)", () => {
    const often = (helper: string, helpFrequency: string) => facts(offer({}, { on: true, hard: ["X"], entryBeforeCm: "50", files: [{ id: "b".repeat(24) }], existing: ["nichts"], helper, helpFrequency }));
    expect(reasonText(often("angehoerige", "taeglich")).individual).toContain("Beim Waschen ist die Versicherte heute täglich auf die Hilfe von Angehörigen angewiesen.");
    expect(reasonText(often("pflegedienst", "mehrmals-woche")).individual).toContain("heute mehrmals pro Woche auf die Hilfe eines Pflegedienstes angewiesen.");
    expect(reasonText(often("angehoerige", "")).individual).toContain("Beim Waschen ist die Versicherte heute auf die Hilfe von Angehörigen angewiesen.");
    expect(often("angehoerige", "").gaps).toEqual(["Angabe, wie oft geholfen wird"]);
    expect(often("niemand", "taeglich")).toMatchObject({ helpFrequency: "", gaps: [] });
  });

  it("snapshot: an existing shower without a reason: no sentence, no marker — only the gap for the office; a tub goes", () => {
    const f = facts(offer({}, { on: true, hard: [], entryBeforeCm: "", helper: "", existing: ["ebenerdige-dusche"], showerEntryCm: "12" }));
    expect(f.showerWhy).toEqual([]);
    expect(f.showerEntryCm).toBeNull(); // the cm counts only with „Einstieg zu hoch“
    expect(f.gaps).toContain("Begründung, warum die vorhandene Dusche nicht ausreicht");
    expect(reasonText(f).text).toBe(
      "Im Bad befindet sich heute eine Badewanne. " +
      "Die Versicherte ist in Pflegegrad 3 eingestuft. " +
      "Ziel der Maßnahme ist, die häusliche Pflege erheblich zu erleichtern, die Abhängigkeit von personeller Hilfe zu verringern und eine möglichst selbstständige Lebensführung wiederherzustellen. " +
      "Dazu wird die Badewanne durch eine flache Dusche mit Haltegriff ersetzt. " +
      `Die Einstiegshöhe beträgt danach nur noch ca. 3 cm. ${TUB_END}`);
  });

  it("snapshot: nothing answered, no card, no Pflegegrad, no work items read — neutral aim, no invented fact", () => {
    const f = facts(offer({ Kundendaten: { salutation: "", pflegegrad: "" }, duschwanne: { workTasks: [], chosenTrayProductId: "" } }, null), []);
    expect(reasonText(f).text).toBe(
      "Ziel der Maßnahme ist, die häusliche Pflege erheblich zu erleichtern, die Abhängigkeit von personeller Hilfe zu verringern und eine möglichst selbstständige Lebensführung wiederherzustellen. " + MOD);
  });

  it("a level shower with reasons, no shower conversion: „Die vorhandene ebenerdige Dusche“; only own points", () => {
    expect(reasonText(F({ existing: ["ebenerdige-dusche"], showerWhy: ["Kein sicheres Sitzen möglich", "Tür oder Vorhang hindert beim Einsteigen"] })).individual)
      .toContain("Die vorhandene ebenerdige Dusche reicht nicht aus: Ein sicheres Sitzen ist darin nicht möglich und die Duschtür oder der Vorhang behindert das Einsteigen.");
    expect(reasonText(F({ existing: ["dusche"], showerWhy: ["A", "B"] })).individual).toContain("Die vorhandene Dusche mit Duschwanne reicht nicht aus. Als weitere Gründe wurden angegeben: „A“ und „B“.");
    expect(reasonText(F({ existing: ["dusche"], showerWhy: ["Einstieg zu hoch"], showerEntryCm: null })).individual).toContain("reicht nicht aus: Der Einstieg ist zu hoch.");
  });

  it("aids alone; Wannenlift alone; Pflegegrad „beantragt“ suppresses the upgrade sentence; strain counts only with a helper", () => {
    expect(reasonText(F({ existing: ["wannenlift"] })).individual).toContain("Vorhanden ist bereits ein Wannenlift; er reicht nicht mehr aus.");
    expect(reasonText(F({ existing: ["haltegriffe", "wannenlift"] })).individual).toContain("Vorhanden sind bereits Haltegriffe und ein Wannenlift; diese Hilfen reichen nicht mehr aus.");
    const pending = reasonText(F({ pflegegrad: "beantragt", upgradePending: true })).individual;
    expect(pending).toContain("Ein Pflegegrad ist beantragt.");
    expect(pending).not.toContain("Höherstufung");
    const f = facts(offer({}, { on: true, helper: "niemand", carerStrained: "ja", existing: ["nichts"] }));
    expect(f.carerStrained).toBeNull();
    expect(reasonText(f).individual).not.toContain("belastend");
  });

  it("Pflegedienst strained: „der Pflegekräfte“; Herr → er / ihm; an unknown chip gets the generic fragment", () => {
    const f = F({ customer: { ...facts().customer, salutation: "Herr" }, hard: ["Hinsetzen / Aufstehen", "Kniet schlecht"], helper: "pflegedienst", carerStrained: true });
    const t = reasonText(f).individual;
    expect(t).toContain("Das Hinsetzen und Aufstehen im Bad fällt ihm schwer; zudem bereitet ihm Folgendes Schwierigkeiten: „Kniet schlecht“.");
    expect(t).toContain("Die Hilfe im Bad ist für die Pflegekräfte körperlich belastend. Die Maßnahme verhindert eine Überforderung der Pflegekräfte und erleichtert die häusliche Pflege erheblich.");
  });

  it("no slash forms, no stock paragraph, never empty brackets", () => {
    for (const patch of [{}, { helper: "" as const, hard: [], existing: [] }, { existing: ["dusche" as const], showerWhy: ["Einstieg zu hoch"], showerEntryCm: 20 }]) {
      const t = reasonText(F(patch)).text;
      expect(t).not.toMatch(/ \/ |\w\/\w|Aufgrund der bestehenden körperlichen Einschränkungen|\(\)|  /);
    }
  });

  it("the aim line of the letter follows the purpose", () => {
    expect(aimText(F({ helper: "niemand" }))).toBe("die Abhängigkeit von personeller Hilfe wird verringert und eine möglichst selbstständige Lebensführung wiederhergestellt");
    expect(aimText(F({ helper: "angehoerige", carerStrained: true }))).toBe("eine Überforderung der Pflegeperson wird verhindert und die häusliche Pflege erheblich erleichtert");
    expect(aimText(F({ helper: "pflegedienst", carerStrained: false }))).toBe(AIM_TEXT);
    expect(aimText(F({ helper: "" }))).toBe(`${AIM_TEXT} und eine möglichst selbstständige Lebensführung wiederhergestellt`);
    expect(purposeSentence(F({ helper: "angehoerige", carerStrained: null }))).toBe("Die Maßnahme erleichtert die häusliche Pflege erheblich.");
  });
});

describe("letter, mail, office texts", () => {
  it("letter text (informal: TK takes it „formlos“): customer, reason, living situation, attachments, requests, i. A.", () => {
    const t = letterText(facts());
    expect(t).toContain("wir wenden uns im Auftrag unserer Kundin Muster, Erika, geb. 03.02.1940, versichert bei Ihnen unter der Versichertennummer A123456789, an Sie.");
    expect(t).toContain(`Hiermit beantragen wir den Zuschuss für wohnumfeldverbessernde Maßnahmen gemäß ${LAW}.`);
    expect(t).toContain("Geplante Maßnahmen (Angebot ANG2026-1130-100000):\n- Entfernen und Entsorgen der Badewanne inkl. Befliesung\n- Einbau der Duschwanne\n- Montage Haltegriff");
    expect(t).toContain(`Begründung:\n${reasonText(facts()).text}`);
    expect(t).toContain("Angaben zur Wohnsituation:\n- Die Versicherte ist Eigentümerin der Wohnung.\n- Weitere pflegebedürftige Personen nutzen das Bad nicht.\n- Ziel der Maßnahme: die häusliche Pflege wird erheblich erleichtert.");
    expect(t).toContain("Wir bitten um Prüfung und Bewilligung des Zuschusses. Wegen der Sturzgefahr bitten wir um eine zügige Bearbeitung. Sollte der Medizinische Dienst beteiligt werden, bitten wir um eine Begutachtung vor Ort. Wir bitten um eine Eingangsbestätigung");
    expect(t).not.toContain("Situationsbeschreibung");
    expect(t.endsWith("Mit freundlichen Grüßen\nEmC2\nService & Vertrieb\ni. A. SW")).toBe(true);
  });

  it("form mode (the Kasse has its own form, here AOK PLUS): Situationsbeschreibung, no second application, the form first in the attachments", () => {
    const f = facts(offer({ Kundendaten: { kassenkundeName: "AOK PLUS" } }));
    expect(f.kasse.mode).toBe("form");
    const p = letterParts(f, CTX);
    expect(p.subject).toBe("Situationsbeschreibung – Anlage zum Antrag auf wohnumfeldverbessernde Maßnahmen – Versichertennummer\u00a0A123456789");
    const t = p.paragraphs.join("\n\n");
    expect(t).toContain("übersenden wir Ihnen das ausgefüllte Antragsformular");
    expect(t).toContain("Diese Situationsbeschreibung ist eine Anlage zum Formular");
    expect(t).toContain("Situation und Begründung:\n");
    expect(t).not.toMatch(/Hiermit beantragen|Bewilligung des Zuschusses/);
    expect(t).toContain("Im Anhang übersenden wir Ihnen:\n- das ausgefüllte Antragsformular der Pflegekasse\n- die Vollmacht der Versicherten");
    // the same fixed requests in both modes
    expect(t).toContain("Sollte der Medizinische Dienst beteiligt werden, bitten wir um eine Begutachtung vor Ort.");
    const d = taskDescription([{ f, att: CTX }], { ...CTX, trigger: "signing", magicplanLink: "" });
    expect(d).toContain("Die Antragsmappe (Situationsbeschreibung + Nachweisblatt)");
    expect(d).toContain("bitte das Formular der Kasse ausfüllen und beilegen");
  });

  it("subject: ONE line with the Versichertennummer; the legal reference never breaks; no KVNR → left out", () => {
    const p = letterParts(facts(), CTX);
    expect(p.subject).toBe("Antrag auf Zuschuss für wohnumfeldverbessernde Maßnahmen gemäß §\u00a040\u00a0Abs.\u00a04\u00a0SGB\u00a0XI – Versichertennummer\u00a0A123456789");
    expect(p.subject).not.toContain("\n");
    expect(mailDraft(facts(), CTX).subject).toBe(p.subject);
    const none = letterParts(facts(offer({ Kundendaten: { kk_versichertennr: "" } })), CTX);
    expect(none.subject).toBe("Antrag auf Zuschuss für wohnumfeldverbessernde Maßnahmen gemäß §\u00a040\u00a0Abs.\u00a04\u00a0SGB\u00a0XI");
    expect(none.insuredLine).toBe("Versicherte: Muster, Erika · geb. 03.02.1940 · Pflegegrad 3");
  });

  it("comment, title, task description (stage sentence, Kasse's way, magicplan placeholder, attachments, gaps)", () => {
    const f = facts(offer({ Kundendaten: { kk_versichertennr: "" } }));
    const att = { photos: 0, plan: false };
    expect(timelineComment([{ f, att }])).toBe("Konfigurator: Unterlagen für den Antrag an die Techniker Krankenkasse (TK) liegen bereit (ANG2026-1130-100000). Es fehlt: Versichertennummer. " +
      "Anlagen für die Kasse: die Vollmacht der Versicherten, das Angebot ANG2026-1130-100000 zu den geplanten Maßnahmen, die Abtretungserklärung der Versicherten. Der Antrag wurde NICHT an die Kasse gesendet – das Büro prüft und versendet.");
    expect(timelineComment([{ f: facts(), att }])).toContain("liegen bereit (ANG2026-1130-100000). Vollständig. Anlagen");
    expect(taskTitle([f])).toBe("Antrag Pflegekasse: Muster Erika (Techniker Krankenkasse (TK)) – ANG2026-1130-100000");
    const d = taskDescription([{ f, att }], { ...CTX, trigger: "stage", magicplanLink: "" });
    expect(d).toContain("Unterschrift kam nicht über den Konfigurator. Verwendet wurde das neueste Badumbau-Angebot ANG2026-1130-100000 – bitte prüfen, ob es das unterschriebene ist.");
    expect(d).toContain("Versand: per E-Mail");
    expect(d).toContain("Formular der Kasse: formlos (Anschreiben genügt)");
    expect(d).toContain("Bestandsplan (magicplan): folgt nach der Synchronisierung (Feld „MagicPlan Link“ im Auftrag)");
    expect(d).toContain("Stand: Es fehlt: Versichertennummer.\n");
    expect(d).toContain("\nAnlagen für die Kasse: die Vollmacht der Versicherten,");
    expect(d).toContain("Betreff zum Kopieren: Antrag auf Zuschuss für wohnumfeldverbessernde Maßnahmen gemäß");
    expect(taskDescription([{ f, att }], { ...CTX, trigger: "signing", magicplanLink: "https://plan.example/x" })).not.toContain("Unterschrift kam nicht");
    const unknown = facts(offer({ Kundendaten: { kassenkundeName: "Kleine BKK" } }));
    expect(unknown.kasse.mode).toBe("informal");
    expect(taskDescription([{ f: unknown, att }], { ...CTX, trigger: "signing", magicplanLink: "" })).toContain("nicht in der Liste, bitte Anschrift prüfen");
  });
});

describe("no markers in the letter (owner 2026-12-04): a missing fact drops its sentence; the gaps go to the office", () => {
  const MARKER = /\[|\]|fehlt|keine Angabe|BITTE|ERGÄNZEN|Maß fehlt/;
  it("nothing known at all: no bracket, no „fehlt“ in the letter or the Mappe — every gap in the list", () => {
    const empty = offer({ Kundendaten: { salutation: "", firstName: "", lastName: "", kk_geburtsdatum: "", kk_versichertennr: "", pflegegrad: "", wohnsituation: "", kassenkundeName: "", street: "", postalCode: "", city: "" }, duschwanne: { chosenTrayProductId: "", workTasks: [] } },
      { on: true, existing: ["ebenerdige-dusche"] });
    const f = facts(empty, [], undefined, "");
    const html = mappeHtml(f, [], { magicplanLink: "", companyName: "EmC2", today: new Date("2026-12-04T10:00:00Z") });
    expect(letterText(f)).not.toMatch(MARKER);
    expect(html.replace(/<style>[\s\S]*?<\/style>/, "")).not.toMatch(MARKER);
    expect(letterText(f)).not.toContain("i. A.");
    expect(letterText(f)).not.toContain("Geplante Maßnahmen");
    expect(f.gaps).toEqual([
      "Versichertennummer", "Geburtsdatum", "Pflegekasse", "Anschrift der Pflegekasse", "Pflegegrad", "Angabe Eigentum oder Miete",
      "Leistungen des Angebots (bitte aus dem Angebot übernehmen)", "Duschwanne nicht gewählt", "Einstiegshöhe heute", "Angaben, was schwerfällt", "Angabe, wer heute hilft",
      "Begründung, warum die vorhandene Dusche nicht ausreicht", "Foto vom Bad", "Name für „i. A.“ (Ansprechpartner im Angebot)",
    ]);
  });
});

describe("Einstieg heute: only the typed value (owner 2026-12-04)", () => {
  it("never a plan, object or tray height; missing → the sentence with the number is left out", () => {
    const o = offer({ duschwanne: { entryHeight: 61, objectHeight: 62 } }, { on: true, hard: ["X"], helper: "niemand", existing: ["nichts"], files: [{ id: "c".repeat(24) }], entryBeforeCm: "" });
    const f = facts({ ...o, magicplan: { objects: [{ type: "bathtub", height: 60 }] }, Kundendaten: { ...o.Kundendaten, einstiegshoehe: "59" } });
    expect(f.entryBeforeCm).toBeNull();
    expect(reasonText(f).text).not.toMatch(/5\d cm|6\d cm|von ca\./);
    expect(reasonText(f).text).toContain("Im Bad befindet sich heute eine Badewanne.");
    expect(facts(offer({}, { ...o.kassenantrag, entryBeforeCm: "52,5" })).entryBeforeCm).toBe(52.5);
  });
});

describe("Eigentum oder Miete (owner 2026-12-04)", () => {
  const living = (kd: Record<string, any>, ownership?: string) => {
    const base = offer({ Kundendaten: kd });
    return facts({ ...base, kassenantrag: { ...base.kassenantrag, ...(ownership !== undefined ? { ownership } : {}) } });
  };
  it("owner → the gendered owner sentence; the step's answer wins over Kundendaten", () => {
    expect(letterText(living({ wohnsituation: "Eigentum" }))).toContain("- Die Versicherte ist Eigentümerin der Wohnung.");
    expect(letterText(living({ salutation: "Herr", wohnsituation: "Eigentum" }))).toContain("- Der Versicherte ist Eigentümer der Wohnung.");
    expect(letterText(living({ salutation: "Familie", wohnsituation: "Eigentum" }))).toContain("- Die Wohnung ist Eigentum der versicherten Person.");
    expect(living({ wohnsituation: "Miete" }, "eigentum").ownership).toBe("eigentum");
  });
  it("tenant → the landlord sentence (Kundendaten's consent, not asked twice); unanswered → no sentence, a gap", () => {
    const yes = living({ wohnsituation: "", vermieterGenehmigung: "Ja" }, "miete");
    expect(letterText(yes)).toContain("- Die Wohnung ist gemietet; die Zustimmung des Vermieters liegt vor.");
    expect(yes.gaps).toEqual([]);
    const pending = living({ wohnsituation: "Miete", vermieterGenehmigung: "Noch ausstehend" });
    expect(letterText(pending)).toContain("- Die Wohnung ist gemietet; die Zustimmung des Vermieters wird nachgereicht.");
    expect(pending.gaps).toEqual(["Zustimmung des Vermieters"]);
    const none = living({ wohnsituation: "" });
    expect(letterText(none)).not.toMatch(/Eigentümerin|gemietet|Eigentum der/);
    expect(none.gaps).toEqual(["Angabe Eigentum oder Miete"]);
  });
});

describe("fixed sentences (owner 2026-12-04)", () => {
  it("one measure + economy ONLY for tub → shower (remove_tub + install_tray)", () => {
    expect(reasonText(facts()).text).toContain(`${SINGLE_MEASURE_SENTENCE} ${ECONOMY_SENTENCE}`);
    for (const workTasks of [["remove_showertub", "install_tray"], ["remove_tub", "install_bathtub"], []]) {
      expect(reasonText(facts(offer({ duschwanne: { workTasks } }))).text).not.toMatch(/einheitliche Maßnahme|wirtschaftlichste/);
    }
  });
  it("urgency only with an answer that states a fall risk; MD and receipt always", () => {
    const calm = facts(offer({}, { on: true, hard: ["Toilette zu niedrig"], helper: "niemand", existing: ["nichts"] }));
    expect(letterText(calm)).not.toContain("Sturzgefahr");
    expect(letterText(calm)).toContain("Sollte der Medizinische Dienst beteiligt werden");
    expect(letterText(calm)).toContain("Wir bitten um eine Eingangsbestätigung und um eine Entscheidung innerhalb der Fristen des §\u00a040\u00a0Abs.\u00a07\u00a0SGB\u00a0XI.");
    const slippery = facts(offer({}, { on: true, hard: [], helper: "niemand", existing: ["dusche"], showerWhy: ["Rutschig / kein fester Halt"] }));
    expect(letterText(slippery)).toContain("Wegen der Sturzgefahr bitten wir um eine zügige Bearbeitung.");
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
    const letter = (sal: string) => letterText(facts(herr({ salutation: sal })));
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
    const parts = (sal: string) => letterParts(facts(herr({ salutation: sal })), CTX).insuredLine;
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
    expect(reasonText(F({ entryAfterCm: 2.6 })).individual).toContain("durch eine flache Dusche");
    expect(reasonText(F({ entryAfterCm: 1.5 })).individual).toContain("durch eine bodengleiche Dusche");
  });

  it("a seat (Duschhocker, Duschsitz, Klappsitz) is never named — not in the measures, the added items or own points; Haltegriff stays", () => {
    const withSeat = kassenantragFacts({
      payload: { ...offer(), optional: { "optSeat[]": ["Duschhocker"], qty_78090000: "1" }, kassenantrag: { ...offer().kassenantrag, hard: ["Hinsetzen / Aufstehen", "Braucht einen Duschhocker"], existing: ["dusche"], showerWhy: ["Kein Platz für Klappsitz", "Rutschig / kein fester Halt"] } },
      offerNumber: "X", workLines: [...WORK, "- Montage Klappsitz derby plus", "- Duschsitz montieren"], materialLines: ["Klappsitz derby plus 362x91x381mm DEPKS", "Duschhocker weiß"], signerName: "SW",
    });
    expect(withSeat.added).toEqual(["Haltegriff"]);
    expect(withSeat.workLines).toEqual(["Entfernen und Entsorgen der Badewanne inkl. Befliesung", "Einbau der Duschwanne", "Montage Haltegriff"]);
    expect(withSeat.hard).toEqual(["Hinsetzen / Aufstehen"]);
    expect(withSeat.showerWhy).toEqual(["Rutschig / kein fester Halt"]);
    const all = letterText(withSeat) + mappeHtml(withSeat, [], { magicplanLink: "", companyName: "EmC2", today: new Date() });
    expect(all).not.toMatch(/duschsitz|klappsitz|duschhocker|hocker/i);
    expect(all).toContain("Haltegriff");
    expect(reasonText(F({ existing: ["dusche"], showerWhy: ["Zu eng für Hilfe oder Sitz"] })).individual).toContain("reicht nicht aus: Sie bietet zu wenig Platz für eine helfende Person und zum sicheren Sitzen.");
    expect(namesSeat("Duschstuhl")).toBe(true);
    expect(namesSeat("Sitzbadewanne")).toBe(false);
  });

  it("no measurement outside the measure: no door width or other room measure in the letter", () => {
    expect(letterText(facts())).not.toMatch(/Türbreite|Breite der Tür|Türmaß/i);
  });

  it("Geplante Maßnahmen: no Trockenbau gap rows, no exact repeats, the Optional thermostat line not next to the thermostat work item", () => {
    expect(measureLines([
      "Entfernen und Entsorgen der Badewanne inkl. Befliesung", "Aluprofil für Trockenbau (100 mm) statt Verbindungsprofil", "Aluprofil für Trockenbau statt Verbindungsprofil",
      "Austausch eines Thermostats", "Auswechseln eines Aufputz-Thermostats", "Einbau der Duschwanne", "einbau der duschwanne",
    ])).toEqual(["Entfernen und Entsorgen der Badewanne inkl. Befliesung", "Auswechseln eines Aufputz-Thermostats", "Einbau der Duschwanne"]);
    expect(measureLines(["Austausch eines Thermostats"])).toEqual(["Austausch eines Thermostats"]);
    expect(measureLines(["Austausch eines Thermostats", "Auswechseln des Duschsystems inkl. Aufputz-Thermostat"])).toEqual(["Auswechseln des Duschsystems inkl. Aufputz-Thermostat"]);
    const f = facts(offer(), ["- Einbau der Duschwanne", "- Aluprofil für Trockenbau (100 mm) statt Verbindungsprofil"]);
    expect(letterText(f)).not.toContain("Aluprofil");
  });

  it("ONE attachment list: form (form mode only), Vollmacht, Angebot, Abtretung, Grundriss and Fotos only when they exist", () => {
    expect(attachmentList(facts(), { photos: 0, plan: false })).toEqual([
      "die Vollmacht der Versicherten", "das Angebot ANG2026-1130-100000 zu den geplanten Maßnahmen", "die Abtretungserklärung der Versicherten",
    ]);
    expect(attachmentList(facts(offer({ Kundendaten: { kassenkundeName: "AOK PLUS", salutation: "Herr" } })), { photos: 2, plan: true })).toEqual([
      "das ausgefüllte Antragsformular der Pflegekasse", "die Vollmacht des Versicherten", "das Angebot ANG2026-1130-100000 zu den geplanten Maßnahmen", "die Abtretungserklärung des Versicherten",
      "den Grundriss des Bades (Bestandsplan)", "Fotos des Bades",
    ]);
    // the letter, the timeline comment and the task use the same list
    const att = { photos: 1, plan: true };
    const list = attachmentList(facts(), att);
    expect(letterText(facts(), att)).toContain(`Im Anhang übersenden wir Ihnen:\n${list.map((x) => `- ${x}`).join("\n")}`);
    expect(timelineComment([{ f: facts(), att }])).toContain(`Anlagen für die Kasse: ${list.join(", ")}.`);
    expect(taskDescription([{ f: facts(), att }], { ...CTX, trigger: "signing", magicplanLink: "x" })).toContain(`Anlagen für die Kasse: ${list.join(", ")}.`);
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
  it("drawing only with both heights; one height → one line; none → no entry block; the difference line", () => {
    const html = (f: KassenantragFacts) => evidenceHtml(f, [], { magicplanLink: "" });
    expect(html(facts())).toContain("Einstieg ca. 55 cm");
    expect(html(facts())).toContain("Einstieg ca. 3 cm");
    expect(beforeAfterSvg({ ...facts(), entryBeforeCm: 55, entryAfterCm: 3 })).toContain("<svg");
    expect(differenceText(facts())).toBe("Der Einstieg wird um ca. 52 cm niedriger (von ca. 55 cm auf ca. 3 cm).");
    const noBefore = F({ entryBeforeCm: null });
    expect(differenceText(noBefore)).toBe("");
    expect(html(noBefore)).not.toContain("<svg");
    expect(html(noBefore)).toContain("Einstiegshöhe nach dem Umbau: ca. 3 cm.");
    expect(html(F({ entryAfterCm: null }))).toContain("Einstiegshöhe heute: ca. 55 cm.");
    expect(html(F({ entryBeforeCm: null, entryAfterCm: null }))).not.toMatch(/<h2>Einstieg|Einstiegshöhe (heute|nach)|Maß fehlt/);
  });
  it("evidence sheet: helper (how often) and existing lines, photos, plan link, i. A.; HTML escaped", () => {
    const h = evidenceHtml(F({ hard: ["<b>x</b>"] }), [{ name: "bad.jpg", mime: "image/jpeg", base64: "AAAA" }], { magicplanLink: "https://plan.example/1" });
    expect(h).toContain("Hilfe beim Waschen heute: Angehörige (täglich)");
    expect(h).toContain("Schon vorhanden: nichts davon");
    expect(h).toContain('src="data:image/jpeg;base64,AAAA"');
    expect(h).toContain("Bestandsplan (magicplan): https://plan.example/1");
    expect(h).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(h).toContain("i. A. SW");
    const none = evidenceHtml(F({ helper: "", existing: [], existingAnswered: false, signerName: "" }), [], { magicplanLink: "" });
    const more = evidenceHtml(F({ existing: ["dusche"], showerWhy: ["Einstieg zu hoch", "Eng"], showerEntryCm: 18, carerStrained: true, upgradePending: true }), [], { magicplanLink: "" });
    expect(more).toContain("Pflege im Bad für die helfende Person körperlich belastend: Ja");
    expect(more).toContain("Höherstufung des Pflegegrads beantragt: Ja");
    expect(more).toContain("Schon vorhanden: Dusche mit Einstieg (Duschwanne)");
    expect(more).toContain("Warum die vorhandene Dusche nicht ausreicht: Einstieg zu hoch (ca. 18 cm), Eng");
    expect(evidenceHtml(F({ carerStrained: false, upgradePending: false }), [], { magicplanLink: "" })).not.toMatch(/belastend|Höherstufung/);
    // unanswered parts are left out: the sheet goes to the Kasse as it is
    for (const gone of ["Hilfe beim Waschen heute", "Schon vorhanden", "Fotos vom Bad", "Bestandsplan", "keine Angabe", "Kein Foto", "folgt nach", "i. A."]) expect(none).not.toContain(gone);
  });
  it("the Mappe: letter (address in the window, date) then the evidence sheet", () => {
    const h = mappeHtml(facts(), [], { magicplanLink: "", companyName: "EmC2", today: new Date("2026-11-30T10:00:00Z") });
    expect(h.indexOf('class="window"')).toBeLessThan(h.indexOf("Nachweisblatt"));
    expect(h).toContain("<div>Techniker Krankenkasse – Pflegeabteilung</div><div>20902 Hamburg</div>");
    expect(h).toContain("Hof, 30.11.2026");
  });
  it("the date is a line of its own in the flow — after the window, before the subject; never positioned absolutely", () => {
    const f = facts(offer({ Kundendaten: { salutation: "Herr", firstName: "Maximilian Alexander", lastName: "Test-Mustermann-Langenamen" } }));
    const h = mappeHtml(f, [], { magicplanLink: "", companyName: "EmC2", today: new Date("2026-12-02T10:00:00Z") });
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

describe("two insured persons (owner 2026-12-04)", () => {
  const COUPLE_KD = {
    twoPersons: "8360", partnerSalutation: "Herr", partnerFirstName: "Max", partnerLastName: "Muster", partnerPflegegrad: "2",
    partnerKassenkundeName: "AOK PLUS", partnerKvnr: "b 987 654 321", partnerGeburtsdatum: "1938-05-06", partnerKrankenkasseAdresse: "",
  };
  const couple = (kd: Record<string, any> = {}, p2: Record<string, any> = { hard: ["Toilette zu niedrig"], helper: "pflegedienst", helpFrequency: "gelegentlich" }) =>
    ({ ...offer({ Kundendaten: { ...COUPLE_KD, ...kd } }), kassenantrag: { ...offer().kassenantrag, p2 } });
  const p = (person: 1 | 2, o = couple(), signed?: Record<string, string>) =>
    kassenantragFacts({ payload: o, offerNumber: "N1", workLines: WORK, person, signed, signerName: "SW" });

  it("person 2: its own name, birth date, KVNR, Kasse, Pflegegrad and care answers; the bathroom answers are shared", () => {
    const f = p(2);
    expect(f.customer).toMatchObject({ salutation: "Herr", firstName: "Max", lastName: "Muster", birthDate: "06.05.1938", insuranceNumber: "B987654321", street: "Musterweg 1" });
    expect(f).toMatchObject({ person: 2, pflegegrad: "2", hard: ["Toilette zu niedrig"], helper: "pflegedienst", helpFrequency: "gelegentlich", entryBeforeCm: 55, existing: [] });
    expect(f.kasse).toMatchObject({ name: "AOK Plus", mode: "form" });
    expect(p(1)).toMatchObject({ person: 1, pflegegrad: "3", helper: "angehoerige", kasse: { name: "Techniker Krankenkasse (TK)", mode: "informal" } });
    // what person 2 typed on its own signed forms fills its gaps
    expect(p(2, couple({ partnerKvnr: "", partnerGeburtsdatum: "" }), { kk_versichertennr: "C111222333", geburtsdatum: "01011930" }).customer).toMatchObject({ insuranceNumber: "C111222333", birthDate: "01.01.1930" });
  });

  it("each letter names the other application with that Kasse; one Pflegegrad only → the co-user without a second application", () => {
    expect(coUserSentences(p(1))).toEqual(["Das Bad nutzt außerdem eine weitere pflegebedürftige Person (Max Muster); für sie wird ein eigener Antrag bei der AOK Plus gestellt."]);
    expect(coUserSentences(p(2))).toEqual(["Das Bad nutzt außerdem eine weitere pflegebedürftige Person (Erika Muster); für sie wird ein eigener Antrag bei der Techniker Krankenkasse (TK) gestellt."]);
    expect(coUserSentences(p(1, couple({ partnerPflegegrad: "" })))).toEqual(["Das Bad wird außerdem von Max Muster genutzt."]);
    expect(coUserSentences(p(1, couple({ partnerKassenkundeName: "" })))[0]).toContain("ein eigener Antrag bei ihrer Pflegekasse gestellt.");
    expect(coUserSentences(facts())).toEqual(["Weitere pflegebedürftige Personen nutzen das Bad nicht."]);
  });

  it("Eigentum: person 1 is named as the owner; person 2's letter names no owner (the answer does not say whose it is)", () => {
    expect(ownershipSentences(p(1))).toEqual(["Die Versicherte ist Eigentümerin der Wohnung."]);
    expect(ownershipSentences(p(2))).toEqual(["Die Wohnung ist selbst genutztes Wohneigentum."]);
  });

  it("attachments name whose Vollmacht and Abtretung; the gaps: the bathroom once, each person's own marked", () => {
    expect(attachmentList(p(2), { photos: 0, plan: false })).toEqual([
      "das ausgefüllte Antragsformular der Pflegekasse", "die Vollmacht des Versicherten (Max Muster)", "das Angebot N1 zu den geplanten Maßnahmen", "die Abtretungserklärung des Versicherten (Max Muster)",
    ]);
    const o = couple({ partnerKvnr: "" }, { hard: [] });
    o.kassenantrag.entryBeforeCm = "";
    expect(combinedGaps([p(1, o), p(2, o)])).toEqual([
      "Einstiegshöhe heute",
      "Person 2 (Max Muster): Versichertennummer", "Person 2 (Max Muster): Angaben, was schwerfällt", "Person 2 (Max Muster): Angabe, wer heute hilft",
    ]);
    expect(combinedGaps([p(1, o)])).toEqual(p(1, o).gaps);
  });

  it("signed fields: person 1 from the prefill and its documents, person 2 from the `_p2` documents only", () => {
    const sr = { prefill: { geburtsdatum: "01.01.1940" }, documents: [
      { key: "vollmacht", status: "signed", editedFields: { kk_versichertennr: "A1" } },
      { key: "vollmacht_p2", status: "signed", editedFields: { kk_versichertennr: "B2", geburtsdatum: "02.02.1938" } },
      { key: "abtretung_p2", status: "pending", editedFields: { pflegegrad: "4" } },
    ] };
    expect(signedPersonFields(sr, 1)).toEqual({ geburtsdatum: "01.01.1940", kk_versichertennr: "A1" });
    expect(signedPersonFields(sr, 2)).toEqual({ kk_versichertennr: "B2", geburtsdatum: "02.02.1938" });
    expect(signedByPerson(sr)).toEqual({ 1: signedPersonFields(sr, 1), 2: signedPersonFields(sr, 2) });
  });

  it("file names: one letter as before; two → Person1 / Person2; a rebuild adds the version", () => {
    expect(mappeFileName("N1", 1, 1)).toBe("Antragsmappe_N1.pdf");
    expect(mappeFileName("N1", 2, 2)).toBe("Antragsmappe_N1_Person2.pdf");
    expect(mappeFileName("N1", 1, 2, 3)).toBe("Antragsmappe_N1_Person1_Version3.pdf");
    expect(mappeFileName("N1", 2, 1, 2)).toBe("Antragsmappe_N1_Version2.pdf");
  });
});
