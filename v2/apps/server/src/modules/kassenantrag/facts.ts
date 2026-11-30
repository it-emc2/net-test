// Kassenantrag — the pure core (KASSENANTRAG-PLAN §15). Everything the Antragsmappe and the office
// task say is derived here from the stored offer, without I/O: facts + gaps, the reason text, the
// letter text, the mail draft, the task texts and the task's deadline. Works for an offer WITHOUT a
// `kassenantrag` object (the rep never opened the card): then every answer of the card is a gap.
import {
  KASSENANTRAG_EXISTING, KASSENANTRAG_HELPERS, findKasse, kasseLetterAddress, looseNumber, type Pflegekasse,
} from "@oc/domain";

type Fields = Record<string, any>;
const str = (v: unknown) => (v == null ? "" : String(v)).trim();

export interface FactsInput {
  payload: Fields;
  offerNumber: string;
  /** the offer's primary service lines as the offer document prints them (getOfferRenderData → PrimaryServiceLines) */
  workLines?: string[];
  /** the offer's material lines as printed (MaterialsLines) — only to see what is added (grab bar, seat …) */
  materialLines?: string[];
}

export interface KassenantragFacts {
  offerNumber: string;
  customer: { salutation: string; firstName: string; lastName: string; birthDate: string; insuranceNumber: string; street: string; postalCode: string; city: string };
  kasse: { typedName: string; typedAddress: string; entry: Pflegekasse | null; name: string; letterAddress: string[] };
  pflegegrad: string;
  secondPerson: boolean;
  partnerName: string;
  wohnsituation: string;
  landlord: string;
  workLines: string[];
  /** from the work items: the bathtub goes (→ shower), an old shower is replaced, or not known */
  conversion: "bathtub" | "shower" | null;
  trayChosen: boolean;
  entryBeforeCm: number | null;
  entryAfterCm: number | null;
  /** what is added, read from the offer's lines (Haltegriff, Duschsitz, rutschhemmender Boden) */
  added: string[];
  /** the card */
  cardOn: boolean;
  hard: string[];
  helper: "" | "niemand" | "angehoerige" | "pflegedienst";
  existing: ("ebenerdige-dusche" | "haltegriffe" | "wannenlift")[];
  consent: boolean;
  files: { id: string; name: string }[];
  /** German, for the office */
  gaps: string[];
}

/** "2026-01-31" / "31.01.2026" → "31.01.2026"; anything else as typed */
export function germanDate(v: unknown): string {
  const s = str(v);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return iso ? `${iso[3]}.${iso[2]}.${iso[1]}` : s;
}

const stripBullet = (s: unknown) => str(s).replace(/^\s*(?:-+|•|–)\s*/, "").trim();

/** the entry height after the work, from the chosen tray: Slate 3 cm, Badolux 2,6 cm, else the height in „W x L x H cm“ */
export function trayHeightCm(dw: Fields): number | null {
  const id = str(dw?.chosenTrayProductId);
  if (/^SLA/i.test(id)) return 3;
  if (/^DW/i.test(id)) return 2.6;
  const m = /x\s*([\d.,]+)\s*cm\s*$/i.exec(str(dw?.traySize));
  if (m && /x.*x/i.test(str(dw?.traySize))) {
    const n = Number(m[1]!.replace(",", "."));
    if (Number.isFinite(n) && n > 0 && n < 100) return n;
  }
  return null;
}

const ADDED: [string, RegExp][] = [
  ["Haltegriff", /haltegriff|stützgriff|wandgriff/i],
  ["Duschsitz", /duschsitz|klappsitz|duschklappsitz|duschhocker|duschstuhl/i],
  ["rutschhemmender Boden", /rutschhemm|rutschfest|antirutsch/i],
];

export function kassenantragFacts(input: FactsInput): KassenantragFacts {
  const p = input.payload ?? {};
  const kd: Fields = p.Kundendaten ?? {};
  const dw: Fields = p.duschwanne ?? {};
  const ka: Fields | null = p.kassenantrag && typeof p.kassenantrag === "object" ? p.kassenantrag : null;
  const workLines = (input.workLines ?? []).map(stripBullet).filter(Boolean);
  const materialLines = (input.materialLines ?? []).map(stripBullet).filter(Boolean);

  const typedName = str(kd.kassenkundeName), typedAddress = str(kd.kk_krankenkasseAdresse);
  const entry = findKasse(typedName);
  const kasseName = entry?.name || typedName;

  const tasks: string[] = Array.isArray(dw.workTasks) ? dw.workTasks.map(String) : [];
  const conversion: KassenantragFacts["conversion"] =
    tasks.includes("remove_tub") || workLines.some((l) => /badewanne/i.test(l) && /entfern/i.test(l)) ? "bathtub"
    : tasks.includes("remove_showertub") || workLines.some((l) => /duschwanne/i.test(l) && /entfern/i.test(l)) ? "shower"
    : null;
  const trayChosen = !!str(dw.chosenTrayProductId) && dw.trayEnabled !== false;
  const entryAfterCm = trayChosen ? trayHeightCm(dw) : null;
  const before = ka ? looseNumber(ka.entryBeforeCm) : 0;
  const entryBeforeCm = before > 0 && before < 200 ? before : null;
  const lines = [...workLines, ...materialLines];
  const added = ADDED.filter(([, re]) => lines.some((l) => re.test(l))).map(([label]) => label);

  const hard = ka && Array.isArray(ka.hard) ? [...new Set(ka.hard.map(str).filter(Boolean))] : [];
  const helperValues: string[] = KASSENANTRAG_HELPERS.map((h) => h.value);
  const helper = (ka && helperValues.includes(str(ka.helper)) ? str(ka.helper) : "") as KassenantragFacts["helper"];
  const existingValues: string[] = KASSENANTRAG_EXISTING.map((e) => e.value).filter((v) => v !== "nichts");
  const rawExisting: string[] = ka && Array.isArray(ka.existing) ? ka.existing.map(str) : [];
  const existing = existingValues.filter((v) => rawExisting.includes(v)) as KassenantragFacts["existing"];
  const existingAnswered = rawExisting.some((v) => v === "nichts" || existingValues.includes(v));
  const files = ka && Array.isArray(ka.files) ? ka.files.filter((f: any) => f && str(f.id)).map((f: any) => ({ id: str(f.id), name: str(f.name) })) : [];
  const consent = ka?.consent === true;

  const customer = {
    salutation: str(kd.salutation), firstName: str(kd.firstName), lastName: str(kd.lastName),
    birthDate: germanDate(kd.kk_geburtsdatum), insuranceNumber: str(kd.kk_versichertennr),
    street: str(kd.street), postalCode: str(kd.postalCode ?? kd.zip), city: str(kd.city),
  };
  const wohnsituation = str(kd.wohnsituation), landlord = str(kd.vermieterGenehmigung);
  const secondPerson = !!kd.twoPersons && kd.twoPersons !== "false";

  const gaps: string[] = [];
  if (!customer.insuranceNumber) gaps.push("Versichertennummer");
  if (!customer.birthDate) gaps.push("Geburtsdatum");
  if (!typedName) gaps.push("Pflegekasse");
  else if (!entry) gaps.push("Pflegekasse nicht in der Liste");
  if (!entry && !typedAddress) gaps.push("Anschrift der Pflegekasse");
  if (!str(kd.pflegegrad)) gaps.push("Pflegegrad");
  if (!wohnsituation) gaps.push("Wohnsituation");
  else if (wohnsituation === "Miete" && landlord !== "Ja") gaps.push("Zustimmung des Vermieters");
  if (!workLines.length) gaps.push("Leistungen des Angebots (bitte aus dem Angebot übernehmen)");
  if (!trayChosen) gaps.push("Duschwanne nicht gewählt");
  else if (entryAfterCm === null) gaps.push("Einstiegshöhe danach (Duschwanne ohne Höhenangabe)");
  if (entryBeforeCm === null) gaps.push("Einstiegshöhe heute");
  if (!hard.length) gaps.push("Angaben, was schwerfällt");
  if (!helper) gaps.push("Angabe, wer heute hilft");
  if (!existingAnswered) gaps.push("Angabe, was schon vorhanden ist");
  if (existing.includes("ebenerdige-dusche")) gaps.push("Begründung, warum die vorhandene Dusche nicht ausreicht");
  if (!files.length) gaps.push("Foto vom Bad");
  if (!consent) gaps.push("Einverständnis des Kunden");

  return {
    offerNumber: input.offerNumber,
    customer,
    kasse: { typedName, typedAddress, entry, name: kasseName, letterAddress: kasseLetterAddress(entry, typedName, typedAddress) },
    pflegegrad: str(kd.pflegegrad),
    secondPerson,
    partnerName: secondPerson ? [str(kd.partnerFirstName), str(kd.partnerLastName)].filter(Boolean).join(" ") : "",
    wohnsituation, landlord, workLines, conversion, trayChosen, entryBeforeCm, entryAfterCm, added,
    cardOn: ka?.on === true, hard, helper, existing, consent, files, gaps,
  };
}

// ---------------- the reason ----------------
interface Person { nom: string; dat: string; acc: string; he: string; him: string; it: string; Nom: string }
/** „die Versicherte / der Versicherte“ from the salutation; otherwise „die versicherte Person“ */
export function personOf(salutation: string): Person {
  if (/^herr/i.test(salutation)) return { nom: "der Versicherte", dat: "den Versicherten", acc: "den Versicherten", he: "er", him: "ihm", it: "ihn", Nom: "Der Versicherte" };
  if (/^frau/i.test(salutation)) return { nom: "die Versicherte", dat: "die Versicherte", acc: "die Versicherte", he: "sie", him: "ihr", it: "sie", Nom: "Die Versicherte" };
  return { nom: "die versicherte Person", dat: "die versicherte Person", acc: "die versicherte Person", he: "sie", him: "ihr", it: "sie", Nom: "Die versicherte Person" };
}
const cm = (n: number) => `ca. ${String(n).replace(".", ",")} cm`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const MODERNISATION_SENTENCE = "Es handelt sich nicht um eine Modernisierung, sondern um eine Anpassung des Wohnumfeldes an die pflegebedingten Einschränkungen.";
export const LEVEL_SHOWER_MARKER = "[BITTE ERGÄNZEN: warum]";

/** the fixture of the standard sentence: Badewanne if a work item mentions Badewanne/Wanne (not Duschwanne), else Duschwanne if one mentions Dusch, else Sanitäreinrichtungen */
export function standardFixture(workLines: string[]): "Badewanne" | "Duschwanne" | "Sanitäreinrichtungen" {
  if (workLines.some((l) => /wanne/i.test(l.replace(/duschwanne/gi, "")))) return "Badewanne";
  if (workLines.some((l) => /dusch/i.test(l))) return "Duschwanne";
  return "Sanitäreinrichtungen";
}
export const standardSentence = (workLines: string[]) =>
  `Aufgrund der bestehenden körperlichen Einschränkungen ist die sichere Nutzung der bisherigen ${standardFixture(workLines)} erheblich beeinträchtigt. ` +
  "Die beantragten Maßnahmen sind zur Reduzierung des Sturzrisikos, zur Erhaltung der Restselbstständigkeit sowie zur Verbesserung des individuellen Wohnumfeldes gemäß § 40 SGB XI erforderlich.";

/**
 * Deterministic German reason: fixed fragments per default chip, a generic one for any other text,
 * the care situation (helper), what exists already, both heights when known. No answers at all →
 * an empty individual part. `text` = individual + standard sentence + the modernisation sentence.
 */
export function reasonText(f: KassenantragFacts): { individual: string; standard: string; text: string } {
  const P = personOf(f.customer.salutation);
  const tub = f.conversion === "shower" ? "Duschwanne" : f.conversion === "bathtub" ? "Badewanne" : "Wanne";
  const h = new Set(f.hard);
  const problems: string[] = [];
  const inn = h.has("In die Wanne einsteigen"), out = h.has("Aus der Wanne aussteigen");
  if (inn && out) problems.push(`der Ein- und Ausstieg in die bzw. aus der vorhandenen ${tub} ist für ${P.dat} nicht mehr sicher möglich`);
  else if (inn) problems.push(`der Einstieg in die vorhandene ${tub} ist für ${P.dat} nicht mehr sicher möglich`);
  else if (out) problems.push(`das Aussteigen aus der ${tub} ist für ${P.dat} nur noch mit großer Mühe und Sturzgefahr möglich`);
  const FIXED: Record<string, string> = {
    "Sicher stehen beim Duschen": `beim Duschen kann ${P.he} nicht mehr sicher stehen`,
    "Hinsetzen / Aufstehen": `das Hinsetzen und Aufstehen im Bad fällt ${P.him} schwer`,
    "Sturz oder Beinahe-Sturz im Bad": "im Bad kam es bereits zu einem Sturz bzw. Beinahe-Sturz",
    "Angst vor dem Ausrutschen": `aus Angst vor dem Ausrutschen nutzt ${P.he} das Bad nur noch eingeschränkt`,
    "Pflegeperson muss beim Waschen helfen": `beim Waschen ist ${P.he} auf die Hilfe einer Pflegeperson angewiesen`,
    "Rollator / Rollstuhl passt nicht": "mit Rollator bzw. Rollstuhl ist der Duschbereich nicht erreichbar",
    "Toilette zu niedrig": `die Toilette ist für ${P.it} zu niedrig`,
  };
  const own: string[] = [];
  for (const t of f.hard) {
    if (t === "In die Wanne einsteigen" || t === "Aus der Wanne aussteigen") continue;
    if (FIXED[t]) problems.push(FIXED[t]!);
    else own.push(`„${t}“`);
  }
  if (own.length) problems.push(`zudem bereitet ${P.him} Folgendes Schwierigkeiten: ${own.join(", ")}`);

  const answered = f.hard.length > 0 || f.entryBeforeCm !== null || !!f.helper || f.existing.length > 0;
  const parts: string[] = [];
  if (problems.length) parts.push(cap(problems.join("; ")) + ".");
  if (f.helper === "angehoerige") parts.push(`Beim Waschen ist ${P.nom} heute auf die Hilfe von Angehörigen angewiesen.`);
  if (f.helper === "pflegedienst") parts.push(`Beim Waschen ist ${P.nom} heute auf die Hilfe eines Pflegedienstes angewiesen.`);
  if (f.helper === "niemand") parts.push(`${P.Nom} wäscht sich bislang ohne fremde Hilfe; das ist nur noch unter Sturzgefahr möglich.`);
  if (f.existing.includes("ebenerdige-dusche")) parts.push(`Die vorhandene Dusche kann in ihrem jetzigen Zustand nicht sicher genutzt werden; ${LEVEL_SHOWER_MARKER}`);
  const aids = [f.existing.includes("haltegriffe") ? "Haltegriffe" : "", f.existing.includes("wannenlift") ? "Wannenlift" : ""].filter(Boolean);
  if (aids.length) parts.push(`Die vorhandenen Hilfen (${aids.join(" / ")}) reichen nicht mehr aus.`);
  if (answered) {
    const conv = f.conversion === "bathtub" ? "der Badewanne zu einer bodengleichen Dusche"
      : f.conversion === "shower" ? "der vorhandenen Dusche zu einer bodengleichen Dusche" : "des Bades";
    const withItems = f.added.length ? ` mit ${f.added.length > 1 ? `${f.added.slice(0, -1).join(", ")} und ${f.added[f.added.length - 1]}` : f.added[0]}` : "";
    parts.push(`Durch den Umbau ${conv}${withItems} kann ${P.he} das Bad wieder selbstständig und sicher nutzen.`);
    if (f.entryBeforeCm !== null && f.entryAfterCm !== null) parts.push(`Die Einstiegshöhe sinkt dabei von ${cm(f.entryBeforeCm)} auf ${cm(f.entryAfterCm)}.`);
    else if (f.entryAfterCm !== null) parts.push(`Die Einstiegshöhe beträgt danach nur noch ${cm(f.entryAfterCm)}.`);
    else if (f.entryBeforeCm !== null) parts.push(`Die Einstiegshöhe beträgt heute ${cm(f.entryBeforeCm)}.`);
  }
  const individual = parts.join(" ");
  const standard = standardSentence(f.workLines);
  return { individual, standard, text: [individual, standard, MODERNISATION_SENTENCE].filter(Boolean).join(" ") };
}

// ---------------- the letter text (also the mail body) ----------------
const wohnText = (f: KassenantragFacts) =>
  f.wohnsituation === "Eigentum" ? "Eigentum"
  : f.wohnsituation === "Miete" ? (f.landlord === "Ja" ? "Mietwohnung – Zustimmung des Vermieters liegt vor" : "Mietwohnung – Zustimmung des Vermieters wird nachgereicht")
  : f.wohnsituation || "[keine Angabe]";
export const nameLastFirst = (f: KassenantragFacts) => [f.customer.lastName, f.customer.firstName].filter(Boolean).join(", ") || "[Name fehlt]";
const or = (v: string, missing: string) => v || `[${missing} fehlt]`;

export interface LetterParts { subject: string; insuredLine: string; addressLine: string; paragraphs: string[] }
export const LETTER_SUBJECT = "Antrag auf Zuschuss für wohnumfeldverbessernde Maßnahmen gemäß § 40 Abs. 4 SGB XI";
export const AIM_TEXT = "die häusliche Pflege wird erheblich erleichtert";

export function letterParts(f: KassenantragFacts, signerName: string, companyName: string): LetterParts {
  const c = f.customer;
  const kundin = /^frau/i.test(c.salutation) ? "unserer Kundin" : /^herr/i.test(c.salutation) ? "unseres Kunden" : "unseres Kunden / unserer Kundin";
  const r = reasonText(f);
  const paragraphs = [
    "Sehr geehrte Damen und Herren,",
    `wir wenden uns im Auftrag ${kundin} ${nameLastFirst(f)}, geb. ${or(c.birthDate, "Geburtsdatum")}, versichert bei Ihnen unter der Versichertennummer ${or(c.insuranceNumber, "Versichertennummer")}, an Sie.\n` +
      "Uns liegt eine Vollmacht vor, die uns berechtigt, diesen Antrag stellvertretend einzureichen und die gesamte Korrespondenz mit Ihnen zu führen.",
    "Hiermit beantragen wir den Zuschuss für wohnumfeldverbessernde Maßnahmen gemäß § 40 Abs. 4 SGB XI. Die geplante Maßnahme dient der Anpassung des häuslichen Wohnumfeldes, um die selbstständige Lebensführung zu erleichtern und die häusliche Pflege nachhaltig zu unterstützen.",
    `Geplante Maßnahmen (Angebot ${f.offerNumber}):\n` + (f.workLines.length ? f.workLines.map((l) => `- ${l}`).join("\n") : "- [bitte aus dem Angebot übernehmen]"),
    `Begründung:\n${r.text}`,
    "Angaben zur Wohnsituation:\n" +
      `- Wohnsituation: ${wohnText(f)}\n` +
      `- Weitere pflegebedürftige Personen, die das Bad nutzen: ${f.secondPerson ? "1" : "keine"}\n` +
      `- Ziel der Maßnahme: ${AIM_TEXT}`,
    "Im Anhang übersenden wir Ihnen:\n- die Vollmacht des/der Versicherten\n- das Angebot zu den geplanten wohnumfeldverbessernden Maßnahmen\n- die Abtretungserklärung",
    "Wir bitten um Prüfung und Bewilligung des Zuschusses sowie um eine schriftliche Rückmeldung über das weitere Vorgehen. Für Rückfragen oder ergänzende Unterlagen stehen wir Ihnen jederzeit gerne zur Verfügung.",
    `Mit freundlichen Grüßen\n${companyName}\nService & Vertrieb\ni. A. ${signerName || "[Name fehlt]"}`,
  ];
  return {
    subject: LETTER_SUBJECT,
    insuredLine: `Versicherte/r: ${nameLastFirst(f)} · geb. ${or(c.birthDate, "Geburtsdatum")} · Vers.-Nr. ${or(c.insuranceNumber, "Versichertennummer")} · Pflegegrad ${or(f.pflegegrad, "Pflegegrad")}`,
    addressLine: [c.street, [c.postalCode, c.city].filter(Boolean).join(" ")].filter(Boolean).join(", "),
    paragraphs,
  };
}
export const letterText = (f: KassenantragFacts, signerName: string, companyName: string) => letterParts(f, signerName, companyName).paragraphs.join("\n\n");

/** subject short on purpose (a Kasse's mailbox sorts by it); body = the letter text */
export function mailDraft(f: KassenantragFacts, opts: { signerName?: string; companyName?: string } = {}): { subject: string; body: string } {
  const name = [f.customer.lastName, f.customer.firstName].filter(Boolean).join(" ");
  return {
    subject: `Wohnumfeldverbesserung – ${name} – KVNR: ${f.customer.insuranceNumber || "(fehlt)"}`,
    body: letterText(f, opts.signerName ?? "", opts.companyName ?? "EmC2"),
  };
}

// ---------------- the office: comment, task, deadline ----------------
export const gapsSentence = (gaps: string[]) => (gaps.length ? `Es fehlt: ${gaps.join(", ")}.` : "Vollständig.");
export const kasseLabel = (f: KassenantragFacts) => f.kasse.name || "Pflegekasse";

export function timelineComment(f: KassenantragFacts): string {
  return `Konfigurator: Unterlagen für den Antrag an die ${kasseLabel(f)} liegen bereit (${f.offerNumber}). ${gapsSentence(f.gaps)} ` +
    "Der Antrag wurde NICHT an die Kasse gesendet – das Büro prüft und versendet.";
}
export const taskTitle = (f: KassenantragFacts) =>
  `Antrag Pflegekasse: ${[f.customer.lastName, f.customer.firstName].filter(Boolean).join(" ") || "Kunde"} (${kasseLabel(f)}) – ${f.offerNumber}`;

export function taskDescription(f: KassenantragFacts, a: { trigger: "signing" | "stage"; magicplanLink: string; signerName: string; companyName: string }): string {
  const k = f.kasse.entry;
  const how = k
    ? [
        `Versand: ${k.channel === "mail" ? "per E-Mail" : k.channel === "post" ? "per Post" : "per E-Mail und per Post"}`,
        ...(k.email && k.channel !== "post" ? [`E-Mail: ${k.email}`] : []),
        `Anschrift: ${f.kasse.letterAddress.join(", ")}`,
        `Formular der Kasse: ${k.form === "formlos" ? "formlos (Anschreiben genügt)" : k.form || "keines bekannt"}`,
      ]
    : [`Kasse „${f.kasse.typedName || "(keine Angabe)"}“ ist nicht in der Liste, bitte Anschrift prüfen.`, ...(f.kasse.letterAddress.length ? [`Anschrift laut Angebot: ${f.kasse.letterAddress.join(", ")}`] : [])];
  const mail = mailDraft(f, { signerName: a.signerName, companyName: a.companyName });
  return [
    "Unterlagen für den Antrag auf Zuschuss (§ 40 Abs. 4 SGB XI). Die Antragsmappe (Anschreiben + Nachweisblatt) liegt als PDF in der Zeitleiste des Auftrags.",
    "Der Antrag wurde NICHT an die Kasse gesendet – bitte prüfen, ergänzen und versenden.",
    "",
    `Stand: ${gapsSentence(f.gaps)}`,
    ...(f.secondPerson ? [`Zweite Person mit Pflegegrad: ${f.partnerName || "(Name fehlt)"} – eigener Antrag nötig, nicht im Paket enthalten.`] : []),
    ...(a.trigger === "stage" ? ["", `Unterschrift kam nicht über den Konfigurator. Verwendet wurde das neueste Badumbau-Angebot ${f.offerNumber} – bitte prüfen, ob es das unterschriebene ist.`] : []),
    "",
    `So möchte die ${kasseLabel(f)} den Antrag:`,
    ...how,
    "",
    `Bestandsplan (magicplan): ${a.magicplanLink || "folgt nach der Synchronisierung (Feld „MagicPlan Link“ im Auftrag)"}`,
    `Unterschriebene Unterlagen: ${a.trigger === "signing" ? "in der Notiz „Alle Dokumente unterschrieben“ in der Zeitleiste des Auftrags" : "der Scan im Auftrag"}`,
    "",
    `Betreff zum Kopieren: ${mail.subject}`,
    "",
    "Text zum Kopieren:",
    mail.body,
  ].join("\n");
}

/** the next working day (Mon–Fri; holidays ignored) at 17:00 Europe/Berlin, ISO with the Berlin offset */
export function nextBusinessDeadline(now: Date): string {
  const ymd = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  const day = new Date(Date.UTC(y, m - 1, d, 12));
  do day.setUTCDate(day.getUTCDate() + 1); while ([0, 6].includes(day.getUTCDay()));
  // the Berlin offset on that day at 17:00 (15:00 UTC is 16:00 or 17:00 Berlin — same day, same offset)
  const probe = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), 15));
  const off = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", timeZoneName: "longOffset" }).formatToParts(probe).find((x) => x.type === "timeZoneName")?.value ?? "GMT+01:00";
  const offset = /GMT([+-]\d{2}:\d{2})/.exec(off)?.[1] ?? "+00:00";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}T17:00:00${offset}`;
}
