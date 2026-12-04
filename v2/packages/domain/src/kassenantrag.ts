// Kassenantrag vor Ort (docs/rewrite/KASSENANTRAG-PLAN.md §15) — the shared, pure part: the
// Pflegekassen list, matching a typed Kasse to it, the address rules, the chip defaults and the
// fixed answer lists of the card. ONE source for the web app (Kundendaten card, Kasse picker) and
// the server (Antragsmappe, office task).
//
// The list is the office's list of 14.11.2026, taken verbatim from the earlier build prompt §9
// (hkk: address to confirm with the office; Bahn-BKK: the personal e-mail address is correct;
// Generali: e-mail corrected, goes by post anyway; AOK Bayern: one e-mail for all branches;
// BKK Pfalz merges with mkk on 01.01.2027; invoices use the address on the Kasse's approval letter).

export type KasseChannel = "mail" | "post" | "both";
export interface Pflegekasse {
  id: string;
  name: string;
  aliases: string[];
  /** the lines of the letter's address window („Anschrift fürs Anschreiben“) */
  address: string[];
  /** "" when the Kasse takes no e-mail */
  email: string;
  /** mail | post | both (both: by e-mail AND post, to be safe) */
  channel: KasseChannel;
  /** link to the Kasse's own form, "formlos", or "" (none) */
  form: string;
}

export const PFLEGEKASSEN: readonly Pflegekasse[] = [
  {"id": "aok-plus", "name": "AOK Plus", "aliases": ["AOK PLUS", "AOK Sachsen", "AOK Thüringen"], "address": ["Pflegekasse bei der AOK PLUS – Die Gesundheitskasse", "für Sachsen und Thüringen", "Pflegeabteilung"], "email": "service@plus.aok.de", "channel": "mail", "form": "https://emczwei.bitrix24.de/doc/Srd4YtUs9vMJKHMlat5l"},
  {"id": "aok-bayern", "name": "AOK Bayern", "aliases": ["AOK Bayern Hof", "AOK Bayern Amberg", "AOK Bayern Coburg"], "address": ["AOK Bayern – Die Gesundheitskasse", "Pflegeabteilung"], "email": "pflegeservice.ho@service.by.aok.de", "channel": "mail", "form": "https://emczwei.bitrix24.de/doc/7fuVTI39v7XU0iVfFru5"},
  {"id": "barmer", "name": "BARMER", "aliases": ["Barmer Pflegekasse", "Barmer Ersatzkasse"], "address": ["BARMER Pflegekasse", "73524 Schwäbisch Gmünd"], "email": "service@barmer.de", "channel": "mail", "form": "https://emczwei.bitrix24.de/doc/Sd44nEyb9c0CvgzlT9Ie"},
  {"id": "tk", "name": "Techniker Krankenkasse (TK)", "aliases": ["TK", "Techniker", "Techniker Krankenkasse"], "address": ["Techniker Krankenkasse – Pflegeabteilung", "20902 Hamburg"], "email": "pflege@tk.de", "channel": "mail", "form": "formlos"},
  {"id": "ikk-classic", "name": "IKK classic", "aliases": ["IKK"], "address": ["IKK classic – Pflegeabteilung", "04063 Leipzig"], "email": "info@ikk-classic.de", "channel": "mail", "form": "https://emczwei.bitrix24.de/doc/7Ztbdq8v7pSc5MXsA0kS"},
  {"id": "aok-sachsen-anhalt", "name": "AOK Sachsen-Anhalt", "aliases": [], "address": ["Pflegekasse bei der AOK Sachsen-Anhalt", "35.19 Kompetenzcenter Pflege", "39084 Magdeburg"], "email": "service@san.aok.de", "channel": "post", "form": "https://emczwei.bitrix24.de/doc/RqyPmby0BLzYA36Ka2un"},
  {"id": "bahn-bkk", "name": "Bahn-BKK", "aliases": ["Bahn BKK", "BahnBKK"], "address": ["BAHN-BKK – Pflegeabteilung", "PostCenter", "48123 Münster"], "email": "jan.kopitschke@bahn-bkk.de", "channel": "mail", "form": "https://emczwei.bitrix24.de/doc/8OFWoXt3CJQQx9QfABNP"},
  {"id": "kkh", "name": "KKH Kaufmännische Krankenkasse", "aliases": ["KKH", "Kaufmännische Krankenkasse"], "address": ["KKH Kaufmännische Krankenkasse", "Pflegezentrum", "30125 Hannover"], "email": "serviceteam5@kkh.de", "channel": "mail", "form": "https://emczwei.bitrix24.de/doc/8QFKoLhMp01t7zD3MPt3"},
  {"id": "mobil", "name": "Mobil Krankenkasse", "aliases": ["Mobil Pflegekasse", "BKK Mobil Oil", "Mobil"], "address": ["Mobil Pflegekasse", "Pflegeabteilung"], "email": "info@bkk-mobil-oil.de", "channel": "mail", "form": "formlos"},
  {"id": "dkv", "name": "DKV Deutsche Krankenversicherung AG", "aliases": ["DKV"], "address": ["DKV Pflegekasse", "Pflegeabteilung"], "email": "service@dkv.com", "channel": "mail", "form": "formlos"},
  {"id": "sbk", "name": "SBK-Pflegekasse", "aliases": ["SBK", "Siemens-Betriebskrankenkasse"], "address": ["SBK-Pflegekasse", "80227 München"], "email": "", "channel": "post", "form": "https://emczwei.bitrix24.de/doc/odYNKeA5a8TLBW1OXE7n"},
  {"id": "viactiv", "name": "VIACTIV", "aliases": ["VIACTIV Krankenkasse"], "address": ["VIACTIV Krankenkasse", "Zentraler Posteingang", "44775 Bochum"], "email": "", "channel": "post", "form": "https://emczwei.bitrix24.de/doc/T7vmVcnKJafMGFIMDouF"},
  {"id": "dak", "name": "DAK", "aliases": ["DAK-Gesundheit", "DAK Gesundheit"], "address": ["DAK-Gesundheit Pflegekasse", "Pflegeabteilung"], "email": "service@dak.de", "channel": "mail", "form": "https://emczwei.bitrix24.de/doc/wu7pAlfmszvGQPdpnhkb"},
  {"id": "barmenia", "name": "Barmenia", "aliases": ["Barmenia Krankenversicherung"], "address": ["Barmenia Krankenversicherung", "Pflegeabteilung"], "email": "info@barmenia.de", "channel": "mail", "form": "formlos"},
  {"id": "audi-bkk", "name": "Audi BKK", "aliases": ["Audi Betriebskrankenkasse"], "address": ["Audi BKK", "Pflegeabteilung"], "email": "info@audibkk.de", "channel": "mail", "form": "formlos"},
  {"id": "pbeakk", "name": "PBeaKK", "aliases": ["Postbeamtenkrankenkasse"], "address": ["Postbeamtenkrankenkasse", "70467 Stuttgart"], "email": "", "channel": "post", "form": "https://emczwei.bitrix24.de/doc/4ffhtlLdO3Em8PSs3gu6"},
  {"id": "gothaer", "name": "Gothaer Krankenversicherung AG", "aliases": ["Gothaer"], "address": ["Gothaer Krankenversicherung AG", "Kundenservice Leistung", "50598 Köln"], "email": "kv_leistung@gothaer.de", "channel": "both", "form": "formlos"},
  {"id": "hkk", "name": "hkk Pflegekasse", "aliases": ["hkk", "hkk Krankenkasse"], "address": ["hkk Pflegekasse", "Pflegeabteilung"], "email": "info@hkk.de", "channel": "mail", "form": "formlos"},
  {"id": "bkk-pfalz", "name": "BKK Pfalz", "aliases": [], "address": ["Pflegekasse der BKK Pfalz", "Lichtenbergerstraße 16", "67059 Ludwigshafen"], "email": "pflege@bkkpfalz.de", "channel": "mail", "form": "https://emczwei.bitrix24.de/doc/m760CQ4VChYmpHDGbTjY"},
  {"id": "heimat-bkk", "name": "Heimat BKK", "aliases": ["Heimat Krankenkasse"], "address": ["Heimat Krankenkasse – Pflegeabteilung", "Herforder Straße 23", "33602 Bielefeld"], "email": "info@heimat-krankenkasse.de", "channel": "mail", "form": "https://emczwei.bitrix24.de/doc/jrbZOXayy6s1J0HZH3pH"},
  {"id": "mkk", "name": "Pflegekasse der mkk", "aliases": ["mkk", "meine krankenkasse"], "address": ["Pflegekasse der mkk – meine krankenkasse", "10857 Berlin"], "email": "info@meine-krankenkasse.de", "channel": "post", "form": "https://emczwei.bitrix24.de/doc/spMJbRP1GMXdMxvtX8O0"},
  {"id": "generali", "name": "Generali Deutschland Krankenversicherung AG", "aliases": ["Generali"], "address": ["Generali Deutschland Krankenversicherung AG", "Hansaring 40-50", "50670 Köln"], "email": "pflegeversicherung@generali.de", "channel": "post", "form": ""},
  {"id": "allianz", "name": "Allianz Private Pflegepflichtversicherung", "aliases": ["Allianz", "Allianz Private Krankenversicherung"], "address": ["Allianz Private Krankenversicherungs-AG", "10870 Berlin"], "email": "krankenversicherung@allianz.de", "channel": "post", "form": "formlos"},
  {"id": "ikk-gesund-plus", "name": "IKK gesund plus", "aliases": [], "address": ["IKK gesund plus", "39092 Magdeburg"], "email": "", "channel": "post", "form": "https://emczwei.bitrix24.de/doc/NybDll4a3rfx3xkztxpR"},
  {"id": "bkk-bosch", "name": "BKK-Bosch", "aliases": ["Bosch BKK", "BKK Bosch"], "address": ["BKK Bosch", "Pflegeabteilung"], "email": "info@bosch-bkk.de", "channel": "mail", "form": "formlos"},
  {"id": "mhplus", "name": "MH Plus", "aliases": ["mhplus", "mhplus Betriebskrankenkasse"], "address": ["mhplus Betriebskrankenkasse", "71632 Ludwigsburg"], "email": "pflegeversicherung4@mhplus.de", "channel": "both", "form": "formlos"},
  {"id": "bkk-24", "name": "BKK 24", "aliases": ["BKK24"], "address": ["BKK 24", "Pflegeabteilung"], "email": "info@bkk24.de", "channel": "mail", "form": "formlos"},
  {"id": "bkk-gildemeister", "name": "BKK GILDEMEISTER SEIDENSTICKER", "aliases": ["BKK Gildemeister", "Gildemeister Seidensticker"], "address": ["BKK GILDEMEISTER SEIDENSTICKER", "Pflegeversicherung", "Postfach 14 01 60", "33621 Bielefeld"], "email": "", "channel": "post", "form": "https://emczwei.bitrix24.de/doc/dSGtXx16i27oLkQpOYAp"},
  {"id": "knappschaft", "name": "KNAPPSCHAFT", "aliases": ["Knappschaft-Bahn-See", "Knappschaft"], "address": ["KNAPPSCHAFT", "Fachzentrum für Hilfsmittel", "45095 Essen"], "email": "", "channel": "post", "form": "https://emczwei.bitrix24.de/doc/dAYbl9DkO71RSZvS5FhC"}
];

/** lower case, only a–z 0–9 ä ö ü ß (spaces, dashes, dots dropped) */
export const normalizeKasse = (s: unknown): string => String(s ?? "").toLowerCase().replace(/[^a-z0-9äöüß]/g, "");

/**
 * The list entry for a typed Kasse name: an exact match on name or alias (normalized), else the
 * LONGEST name/alias (more than 2 characters) contained in the typed text — „IKK gesund plus
 * Magdeburg“ is IKK gesund plus, not IKK. Unknown → null.
 */
export function findKasse(typed: unknown, list: readonly Pflegekasse[] = PFLEGEKASSEN): Pflegekasse | null {
  const t = normalizeKasse(typed);
  if (!t) return null;
  for (const k of list) if ([k.name, ...k.aliases].some((n) => normalizeKasse(n) === t)) return k;
  let best: Pflegekasse | null = null, bestLen = 0;
  for (const k of list) {
    for (const n of [k.name, ...k.aliases]) {
      const nn = normalizeKasse(n);
      if (nn.length > 2 && t.includes(nn) && nn.length > bestLen) { best = k; bestLen = nn.length; }
    }
  }
  return best;
}

/** a typed address („Musterweg 1, 95028 Hof“ or several lines) as lines */
export const addressLines = (typed: unknown): string[] =>
  String(typed ?? "").split(/\r?\n|,\s*/).map((l) => l.trim()).filter(Boolean);

/**
 * The address window of the letter: a list address with 2 or more lines always wins (a typed
 * „Nordhausen“ was seen live); otherwise the typed name and the typed address; an unknown Kasse
 * → typed. A known Kasse with a short list address and nothing typed keeps its list lines.
 */
export function kasseLetterAddress(kasse: Pflegekasse | null, typedName: unknown, typedAddress: unknown): string[] {
  if (kasse && kasse.address.length >= 2) return [...kasse.address];
  const typed = addressLines(typedAddress);
  const name = String(typedName ?? "").trim() || kasse?.name || "";
  if (!typed.length && kasse) return [...kasse.address];
  return [name, ...typed].filter(Boolean);
}

/** May the list address fill the customer's empty „Adresse der Krankenkasse“? Only when its last
 *  line is „PLZ Ort“ (never a „Pflegeabteilung“-only address). */
export const mayPrefillKasseAddress = (kasse: Pflegekasse | null | undefined): boolean =>
  !!kasse && /^\d{5} /.test(kasse.address[kasse.address.length - 1] ?? "");

/** The text to prefill into „Adresse der Krankenkasse“: the list lines after the Kasse's name,
 *  joined with ", " — null when the rule above says no. */
export const kasseAddressPrefill = (kasse: Pflegekasse | null | undefined): string | null =>
  mayPrefillKasseAddress(kasse) ? kasse!.address.slice(1).join(", ") : null;

// ---------------- the card's answers ----------------
/** „Was fällt schwer?“ — the nine chips to start with (owner 2026-11-30); the shared list lives in the app's configuration */
export const DEFAULT_KASSENANTRAG_CHIPS: readonly string[] = [
  "In die Wanne einsteigen",
  "Aus der Wanne aussteigen",
  "Sicher stehen beim Duschen",
  "Hinsetzen / Aufstehen",
  "Sturz oder Beinahe-Sturz im Bad",
  "Angst vor dem Ausrutschen",
  "Pflegeperson muss beim Waschen helfen",
  "Rollator / Rollstuhl passt nicht",
  "Toilette zu niedrig",
];
/** an own point: trimmed, at most this long */
export const KASSENANTRAG_CHIP_MAX = 60;
/** at most this many own points wait for confirmation */
export const KASSENANTRAG_PROPOSED_MAX = 60;

/** „Wer hilft heute beim Waschen?“ */
export const KASSENANTRAG_HELPERS = [
  { value: "niemand", label: "Niemand" },
  { value: "angehoerige", label: "Angehörige" },
  { value: "pflegedienst", label: "Pflegedienst" },
] as const;
export type KassenantragHelper = (typeof KASSENANTRAG_HELPERS)[number]["value"];

/** „Was ist schon vorhanden?“ — „nichts“ excludes the others (the web enforces it; the server reads „nichts“ as none).
 *  „dusche“ (owner 2026-12-03): a shower WITH an entry step — the Kassen reject when any shower exists and the application says nothing about it */
export const KASSENANTRAG_EXISTING = [
  { value: "ebenerdige-dusche", label: "Ebenerdige Dusche" },
  { value: "dusche", label: "Dusche mit Einstieg (Duschwanne)" },
  { value: "haltegriffe", label: "Haltegriffe" },
  { value: "wannenlift", label: "Wannenlift" },
  { value: "nichts", label: "Nichts davon" },
] as const;
export type KassenantragExisting = (typeof KASSENANTRAG_EXISTING)[number]["value"];

/** the „existing“ values that are a shower — each asks „Warum reicht die vorhandene Dusche nicht aus?“ */
export const KASSENANTRAG_SHOWERS: readonly string[] = ["ebenerdige-dusche", "dusche"];
/** a shower is ticked as existing */
export const hasExistingShower = (existing: readonly unknown[] | null | undefined): boolean =>
  Array.isArray(existing) && existing.some((v) => KASSENANTRAG_SHOWERS.includes(String(v)));

/** „Warum reicht die vorhandene Dusche nicht aus?“ — the fixed chips (stored as these TEXTS, like „hard“;
 *  an own point is stored as its text too). The server turns each into a clause of the reason. */
export const KASSENANTRAG_SHOWER_WHY: readonly string[] = [
  "Einstieg zu hoch",
  "Zu eng für Hilfe oder Sitz",
  "Kein sicheres Sitzen möglich",
  "Rutschig / kein fester Halt",
  "Tür oder Vorhang hindert beim Einsteigen",
];
/** the chip that asks for the existing shower's entry height (cm) */
export const SHOWER_WHY_ENTRY = "Einstieg zu hoch";

/** Ja / Nein answers („carerStrained“, „upgradePending“); tapped again → "" (not answered) */
export const KASSENANTRAG_YES_NO = [
  { value: "ja", label: "Ja" },
  { value: "nein", label: "Nein" },
] as const;
export type KassenantragYesNo = "" | (typeof KASSENANTRAG_YES_NO)[number]["value"];

/** the photo upload: types and limits (server and web) */
export const KASSENANTRAG_FILE_MIMES = ["image/jpeg", "image/png"] as const;
export const KASSENANTRAG_FILE_MAX_BYTES = 8 * 1024 * 1024;
export const KASSENANTRAG_FILES_PER_KEY = 4;
