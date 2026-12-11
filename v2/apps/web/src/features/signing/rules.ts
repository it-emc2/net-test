// The customer signing page (/sign/<token>) — rules of today's page src/public/signpage/app.js,
// without React and without the DOM. The page itself: SignPage.tsx; the inventory of every state:
// docs/rewrite/MODULARIZATION-PLAN.md ("Signing page").
//
// Today's rules, kept:
//   - the token is the path segment after /sign/ (trailing slashes dropped); none → "Ungültiger Link."
//   - GET /api/signing/<token> → the documents; a completed request, or every document signed →
//     the thank-you card; else the first document not signed yet opens; "Zurück" / "Weiter" move
//     between the first document and the furthest one reached (maxIndex), shown only for 2+ documents
//   - progress "Dokument i von n", plus " – <label>" for a second person's document (key …_p2) or a
//     label naming "Person 1"
//   - 410 with `expired` → the expired card ("Neuen Link anfordern", or the thanks when asked before)
//   - the submit: payment term (when the document offers one) → required fields (Vollmacht,
//     Abtretung) → the signature → the second signature (Zusatzblatt, once a Bevollmächtigte/r is
//     named) → POST {signatureImage, extraFields, editedFields}; the answer `completed` (or status
//     "completed") ends at the thank-you card, else the next document not signed yet opens
//   - every message text below is today's text
import { checkBirthDate, checkKvnr, checkPflegegradSeit, type Checked } from "@oc/domain";

export const TEXT = {
  title: "Online-Unterschrift",
  loading: "Dokument wird geladen …",
  invalidLink: "Ungültiger Link.",
  linkFallback: "Der Link ist ungültig oder abgelaufen.",
  docFailed: "Dokument konnte nicht geladen werden.",
  backToOc: "← Zurück zum Konfigurator",
  prev: "← Zurück",
  next: "Weiter →",
  /** owner 2026-12-09: staff only, Kassenkunde, on the Vollmacht/Abtretung pages */
  skipKasseHint: "Daten für Vollmacht / Abtretung fehlen?",
  skipKasse: "Ohne Vollmacht und Abtretung abschließen",
  /** U-174: our own question dialog (was window.confirm with the same text) */
  skipKasseConfirmTitle: "Ohne Vollmacht und Abtretung abschließen?",
  skipKasseConfirmText: "• Nur das unterschriebene Angebot geht an Kunde und Büro\n• Kein Antrag an die Kasse\n• Deal: „ANG angen. warten auf Unterlagen“\n• Vollmacht und Abtretung reicht der Kunde unterschrieben nach",
  skipKasseConfirmYes: "Ohne Vollmacht abschließen",
  cancel: "Abbrechen",
  skipKasseFailed: "Abschließen ohne Vollmacht und Abtretung fehlgeschlagen.",
  doneSkipped: ["Angebot unterschrieben.", "Vollmacht und Abtretung wurden übersprungen und müssen unterschrieben nachgereicht werden. Sie erhalten in Kürze eine Kopie des Angebots per E-Mail."],
  done: ["Vielen Dank!", "Alle Dokumente wurden unterschrieben und an uns übermittelt. Sie erhalten in Kürze eine Kopie per E-Mail."],
  expiredHeading: "Dieser Link ist abgelaufen",
  expiredIntro: "Kein Problem – fordern Sie mit einem Klick einen neuen Link an. Wir senden ihn Ihnen per E-Mail zu.",
  requestNewLink: "Neuen Link anfordern",
  requesting: "Wird gesendet …",
  requested: "Vielen Dank! Ihre Anfrage ist bei uns eingegangen. Wir senden Ihnen in Kürze einen neuen Link per E-Mail.",
  requestFailed: "Anfrage fehlgeschlagen. Bitte rufen Sie uns an.",
  submit: "Unterschreiben & weiter",
  submitting: "Wird übermittelt …",
  submitFailed: "Übermittlung fehlgeschlagen.",
  /** U-071: the server stored every signature, only the completion (PDFs, mail, filing) failed */
  signedNotFinished: "Ihre Unterschrift wurde gespeichert, die Unterlagen konnten aber noch nicht fertiggestellt werden. Wir melden uns bei Ihnen.",
  /** U-071: the server failed and did not say the signature is stored — nothing is claimed */
  submitServerFailed: "Die Übermittlung hat leider nicht geklappt. Bitte versuchen Sie es in einigen Minuten erneut oder rufen Sie uns an.",
  choosePayment: "Bitte wählen Sie eine Zahlungsbedingung aus.",
  fillAll: "Bitte füllen Sie alle Felder aus: ",
  signHere: "Bitte unterschreiben Sie im Feld.",
  secondSigner: "Bitte lassen Sie den/die Bevollmächtigte/n unterschreiben.",
  clear: "Löschen",
  copy: "Kopieren",
  copied: "Kopiert!",
  paste: "Einfügen",
  pasted: "Eingefügt!",
  typeInstead: "Namen tippen statt zeichnen",
  drawInstead: "Doch lieber zeichnen",
  upload: "Bild hochladen",
  copyFirst: "Bitte zuerst unterschreiben, bevor Sie kopieren.",
  nothingCopied: "Es wurde noch keine Unterschrift kopiert.",
  typeLabel: "Ihr vollständiger Name",
  typePlaceholder: "Vor- und Nachname",
  uploadLabel: "Bild Ihrer Unterschrift (JPG oder PNG)",
  previewAlt: "Vorschau der hochgeladenen Unterschrift",
  notAnImage: "Bitte wählen Sie eine Bilddatei (JPG oder PNG).",
  tooBig: "Die Datei ist zu groß (max. 10 MB).",
  unreadable: "Die Datei konnte nicht gelesen werden.",
  imageFailed: "Das Bild konnte nicht geladen werden.",
  editing: "✓ Fertig",
  edit: "✎ Bearbeiten",
  // new (U-068): what today's page shows as the browser's own error text
  offline: "Keine Verbindung zum Server. Bitte prüfen Sie Ihre Internetverbindung und versuchen Sie es erneut.",
  padLabel: "Unterschriftsfeld: mit dem Finger, dem Stift oder der Maus unterschreiben",
  padLabel2: "Unterschriftsfeld der/des Bevollmächtigten",
} as const;

export interface SignDoc { key: string; label?: string | undefined; status: string }
export interface SignRequest { offerNumber?: string | null; customerType?: string; completed?: boolean; status?: string; documents: SignDoc[] }

/** the token of the page's address (today: everything after "/sign/", trailing slashes dropped) */
export function tokenFromPath(pathname: string): string {
  const rest = pathname.split("/sign/")[1] ?? "";
  try { return decodeURIComponent(rest.replace(/\/+$/, "")); } catch { return ""; }
}

/** the first document from `from` on that is not signed (docs.length when there is none) */
/** the Vollmacht/Abtretung documents (also of person 2) a rep may leave out for a Kassenkunde */
export const isKasseDoc = (key: string) => /^(vollmacht|abtretung)(_p2)?$/.test(key);

export function nextOpen(docs: readonly SignDoc[], from: number): number {
  let i = from;
  while (i < docs.length && (docs[i]!.status === "signed" || docs[i]!.status === "skipped")) i++;
  return i;
}

export function progressText(docs: readonly SignDoc[], index: number): string {
  const doc = docs[index];
  if (!doc) return "";
  const named = /_p2$/.test(doc.key) || /Person 1/.test(doc.label || "");
  return `Dokument ${index + 1} von ${docs.length}` + (named ? ` – ${doc.label}` : "");
}

/** Vollmacht / Abtretung: every field shown is mandatory (the server checks the same, signing/fields.ts) */
export const REQUIRED_FIELDS: Record<string, readonly (readonly [string, string])[]> = {
  vollmacht: [
    ["lastName", "Nachname"], ["firstName", "Vorname"], ["street", "Straße"], ["postalCode", "PLZ"], ["city", "Ort"],
    ["phone", "Telefon"], ["geburtsdatum", "Geburtsdatum"], ["kassenkundeName", "Krankenkasse"], ["kk_versichertennr", "KVNR"],
  ],
  abtretung: [
    ["lastName", "Nachname"], ["firstName", "Vorname"], ["geburtsdatum", "Geburtstag"], ["kk_versichertennr", "Vers.-Nr."],
    ["street", "Straße"], ["postalCode", "PLZ"], ["city", "Ort"], ["phone", "Telefon"], ["pflegegrad", "Pflegegrad"],
    ["kk_pflegegradSeit", "Pflegegrad seit"], ["kassenkundeName", "Name der Pflegekasse"], ["kk_krankenkasseAdresse", "Adresse der Pflegekasse"],
  ],
};
REQUIRED_FIELDS.abtretung_ah = REQUIRED_FIELDS.abtretung!;

/** the labels of the required fields left empty, in the document's order ([] = complete) */
export function missingFields(key: string, edited: Record<string, string>): string[] {
  const required = REQUIRED_FIELDS[key.replace(/_p2$/, "")];
  if (!required) return [];
  return required.filter(([f]) => !String(edited[f] || "").trim()).map(([, label]) => label);
}

/**
 * Birth date, Versichertennummer and „Pflegegrad seit“ of a filled form (owner 2026-12-03; the
 * server checks the same, signing/insured.ts): only the fields this document shows; `problems` the
 * German messages of the invalid ones ([] = fine), `edited` the edits with every valid one normalised.
 */
export function checkInsuredFields(key: string, edited: Record<string, string>): { problems: string[]; edited: Record<string, string> } {
  const shown = (REQUIRED_FIELDS[key.replace(/_p2$/, "")] ?? []).map(([f]) => f);
  const checks: [string, (v: string) => Checked][] = [["geburtsdatum", (v) => checkBirthDate(v)], ["kk_versichertennr", checkKvnr], ["kk_pflegegradSeit", (v) => checkPflegegradSeit(v)]];
  const out = { ...edited };
  const problems: string[] = [];
  for (const [f, check] of checks) {
    if (!shown.includes(f) || !String(out[f] ?? "").trim()) continue;
    const c = check(out[f]!);
    if (c.error) problems.push(c.error); else out[f] = c.value;
  }
  return { problems, edited: out };
}

/** German names of the document's fields, for screen readers (the forms label some fields only by their key) */
export const FIELD_NAMES: Record<string, string> = {
  lastName: "Nachname", firstName: "Vorname", street: "Straße", postalCode: "PLZ", city: "Ort", phone: "Telefon", email: "E-Mail",
  geburtsdatum: "Geburtsdatum", kassenkundeName: "Name der Kasse", kk_versichertennr: "Versichertennummer", kk_pflegegradSeit: "Pflegegrad seit",
  kk_krankenkasseAdresse: "Adresse der Pflegekasse", bevollmaechtigterName: "Name der/des Bevollmächtigten", bevollmaechtigterTelefon: "Telefon der/des Bevollmächtigten",
  rechnungEmailAdresse: "E-Mail-Adresse für die Rechnungskopie",
};

/** an answer of the signing routes as today's page reads it: v2's error object or a plain text */
/**
 * The text for a refused submit (U-071): a server failure (5xx) never shows the server's own text
 * (technical, e.g. „PDF-Erzeugung fehlgeschlagen“ — it is in the error log); when the server says
 * every signature is stored (`error.signatureStored`), the customer is told so. A 4xx (a missing
 * field, a payment term …) keeps the server's text, as today.
 */
export function submitErrorText(status: number, body: unknown): string | null {
  if (status < 500) return errorText(body);
  const e = (body as { error?: { signatureStored?: unknown } } | null)?.error;
  return e && typeof e === "object" && e.signatureStored === true ? TEXT.signedNotFinished : TEXT.submitServerFailed;
}

export function errorText(body: unknown): string | null {
  const e = (body as { error?: unknown } | null)?.error;
  if (typeof e === "string") return e || null;
  if (e && typeof e === "object" && typeof (e as { message?: unknown }).message === "string") return (e as { message: string }).message || null;
  return null;
}

/** an uploaded file before it is read: today's checks and texts (null = fine) */
export function fileProblem(file: { type: string; size: number } | null | undefined): string | null {
  if (!file || !/^image\//.test(file.type)) return TEXT.notAnImage;
  if (file.size > 10 * 1024 * 1024) return TEXT.tooBig;
  return null;
}
