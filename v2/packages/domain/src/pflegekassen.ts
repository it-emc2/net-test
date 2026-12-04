// The Pflegekassen list — ONE typed list for the web app (Kasse picker) and the server (letter
// address, letter mode, office task). Adding or correcting a Kasse is a DATA-ONLY change: add or
// edit one entry of PFLEGEKASSEN below; nothing else needs to change.
//
// Source: the office's list of 14.11.2026, taken verbatim from the earlier build prompt §9 (hkk:
// address to confirm with the office; Bahn-BKK: the personal e-mail address is correct; Generali:
// e-mail corrected, goes by post anyway; AOK Bayern: one e-mail for all branches; BKK Pfalz merges
// with mkk on 01.01.2027; invoices use the address on the Kasse's approval letter). The real data
// comes later from the office's file „Startliste_Pflegekassen“ (owner 2026-12-04).
// Confirmed by the office (2026-12-04): AOK PLUS has its own form and takes it by e-mail
// (service@plus.aok.de). `hasForm` of the other entries follows the form link the list already
// held (a link → true; „formlos“ or none → false) — to be checked against the Startliste.
//
// Fields of an entry:
//   id        stable key (lower case, dashes)
//   name      the Kasse's name as the picker shows it
//   aliases   other spellings the reps type (matched normalized, see normalizeKasse)
//   address   the lines of the letter's address window (postal address)
//   email     "" when the Kasse takes no e-mail
//   channel   how the office sends: "mail" | "post" | "both" (e-mail AND post) | "portal" | "" (unknown)
//   form      link to the Kasse's own form, "formlos", or "" (none known)
//   hasForm   the Kasse has its own application form → the Mappe is a „Situationsbeschreibung“
//             attached to that form; false → the Mappe is the informal application letter

export type KasseChannel = "mail" | "post" | "both" | "portal" | "";
export interface Pflegekasse {
  id: string;
  name: string;
  aliases: string[];
  address: string[];
  email: string;
  channel: KasseChannel;
  form: string;
  hasForm: boolean;
}

export const PFLEGEKASSEN: readonly Pflegekasse[] = [
  {"id": "aok-plus", "name": "AOK Plus", "aliases": ["AOK PLUS", "AOK Sachsen", "AOK Thüringen"], "address": ["Pflegekasse bei der AOK PLUS – Die Gesundheitskasse", "für Sachsen und Thüringen", "Pflegeabteilung"], "email": "service@plus.aok.de", "channel": "mail", "form": "https://emczwei.bitrix24.de/doc/Srd4YtUs9vMJKHMlat5l", "hasForm": true},
  {"id": "aok-bayern", "name": "AOK Bayern", "aliases": ["AOK Bayern Hof", "AOK Bayern Amberg", "AOK Bayern Coburg"], "address": ["AOK Bayern – Die Gesundheitskasse", "Pflegeabteilung"], "email": "pflegeservice.ho@service.by.aok.de", "channel": "mail", "form": "https://emczwei.bitrix24.de/doc/7fuVTI39v7XU0iVfFru5", "hasForm": true},
  {"id": "barmer", "name": "BARMER", "aliases": ["Barmer Pflegekasse", "Barmer Ersatzkasse"], "address": ["BARMER Pflegekasse", "73524 Schwäbisch Gmünd"], "email": "service@barmer.de", "channel": "mail", "form": "https://emczwei.bitrix24.de/doc/Sd44nEyb9c0CvgzlT9Ie", "hasForm": true},
  {"id": "tk", "name": "Techniker Krankenkasse (TK)", "aliases": ["TK", "Techniker", "Techniker Krankenkasse"], "address": ["Techniker Krankenkasse – Pflegeabteilung", "20902 Hamburg"], "email": "pflege@tk.de", "channel": "mail", "form": "formlos", "hasForm": false},
  {"id": "ikk-classic", "name": "IKK classic", "aliases": ["IKK"], "address": ["IKK classic – Pflegeabteilung", "04063 Leipzig"], "email": "info@ikk-classic.de", "channel": "mail", "form": "https://emczwei.bitrix24.de/doc/7Ztbdq8v7pSc5MXsA0kS", "hasForm": true},
  {"id": "aok-sachsen-anhalt", "name": "AOK Sachsen-Anhalt", "aliases": [], "address": ["Pflegekasse bei der AOK Sachsen-Anhalt", "35.19 Kompetenzcenter Pflege", "39084 Magdeburg"], "email": "service@san.aok.de", "channel": "post", "form": "https://emczwei.bitrix24.de/doc/RqyPmby0BLzYA36Ka2un", "hasForm": true},
  {"id": "bahn-bkk", "name": "Bahn-BKK", "aliases": ["Bahn BKK", "BahnBKK"], "address": ["BAHN-BKK – Pflegeabteilung", "PostCenter", "48123 Münster"], "email": "jan.kopitschke@bahn-bkk.de", "channel": "mail", "form": "https://emczwei.bitrix24.de/doc/8OFWoXt3CJQQx9QfABNP", "hasForm": true},
  {"id": "kkh", "name": "KKH Kaufmännische Krankenkasse", "aliases": ["KKH", "Kaufmännische Krankenkasse"], "address": ["KKH Kaufmännische Krankenkasse", "Pflegezentrum", "30125 Hannover"], "email": "serviceteam5@kkh.de", "channel": "mail", "form": "https://emczwei.bitrix24.de/doc/8QFKoLhMp01t7zD3MPt3", "hasForm": true},
  {"id": "mobil", "name": "Mobil Krankenkasse", "aliases": ["Mobil Pflegekasse", "BKK Mobil Oil", "Mobil"], "address": ["Mobil Pflegekasse", "Pflegeabteilung"], "email": "info@bkk-mobil-oil.de", "channel": "mail", "form": "formlos", "hasForm": false},
  {"id": "dkv", "name": "DKV Deutsche Krankenversicherung AG", "aliases": ["DKV"], "address": ["DKV Pflegekasse", "Pflegeabteilung"], "email": "service@dkv.com", "channel": "mail", "form": "formlos", "hasForm": false},
  {"id": "sbk", "name": "SBK-Pflegekasse", "aliases": ["SBK", "Siemens-Betriebskrankenkasse"], "address": ["SBK-Pflegekasse", "80227 München"], "email": "", "channel": "post", "form": "https://emczwei.bitrix24.de/doc/odYNKeA5a8TLBW1OXE7n", "hasForm": true},
  {"id": "viactiv", "name": "VIACTIV", "aliases": ["VIACTIV Krankenkasse"], "address": ["VIACTIV Krankenkasse", "Zentraler Posteingang", "44775 Bochum"], "email": "", "channel": "post", "form": "https://emczwei.bitrix24.de/doc/T7vmVcnKJafMGFIMDouF", "hasForm": true},
  {"id": "dak", "name": "DAK", "aliases": ["DAK-Gesundheit", "DAK Gesundheit"], "address": ["DAK-Gesundheit Pflegekasse", "Pflegeabteilung"], "email": "service@dak.de", "channel": "mail", "form": "https://emczwei.bitrix24.de/doc/wu7pAlfmszvGQPdpnhkb", "hasForm": true},
  {"id": "barmenia", "name": "Barmenia", "aliases": ["Barmenia Krankenversicherung"], "address": ["Barmenia Krankenversicherung", "Pflegeabteilung"], "email": "info@barmenia.de", "channel": "mail", "form": "formlos", "hasForm": false},
  {"id": "audi-bkk", "name": "Audi BKK", "aliases": ["Audi Betriebskrankenkasse"], "address": ["Audi BKK", "Pflegeabteilung"], "email": "info@audibkk.de", "channel": "mail", "form": "formlos", "hasForm": false},
  {"id": "pbeakk", "name": "PBeaKK", "aliases": ["Postbeamtenkrankenkasse"], "address": ["Postbeamtenkrankenkasse", "70467 Stuttgart"], "email": "", "channel": "post", "form": "https://emczwei.bitrix24.de/doc/4ffhtlLdO3Em8PSs3gu6", "hasForm": true},
  {"id": "gothaer", "name": "Gothaer Krankenversicherung AG", "aliases": ["Gothaer"], "address": ["Gothaer Krankenversicherung AG", "Kundenservice Leistung", "50598 Köln"], "email": "kv_leistung@gothaer.de", "channel": "both", "form": "formlos", "hasForm": false},
  {"id": "hkk", "name": "hkk Pflegekasse", "aliases": ["hkk", "hkk Krankenkasse"], "address": ["hkk Pflegekasse", "Pflegeabteilung"], "email": "info@hkk.de", "channel": "mail", "form": "formlos", "hasForm": false},
  {"id": "bkk-pfalz", "name": "BKK Pfalz", "aliases": [], "address": ["Pflegekasse der BKK Pfalz", "Lichtenbergerstraße 16", "67059 Ludwigshafen"], "email": "pflege@bkkpfalz.de", "channel": "mail", "form": "https://emczwei.bitrix24.de/doc/m760CQ4VChYmpHDGbTjY", "hasForm": true},
  {"id": "heimat-bkk", "name": "Heimat BKK", "aliases": ["Heimat Krankenkasse"], "address": ["Heimat Krankenkasse – Pflegeabteilung", "Herforder Straße 23", "33602 Bielefeld"], "email": "info@heimat-krankenkasse.de", "channel": "mail", "form": "https://emczwei.bitrix24.de/doc/jrbZOXayy6s1J0HZH3pH", "hasForm": true},
  {"id": "mkk", "name": "Pflegekasse der mkk", "aliases": ["mkk", "meine krankenkasse"], "address": ["Pflegekasse der mkk – meine krankenkasse", "10857 Berlin"], "email": "info@meine-krankenkasse.de", "channel": "post", "form": "https://emczwei.bitrix24.de/doc/spMJbRP1GMXdMxvtX8O0", "hasForm": true},
  {"id": "generali", "name": "Generali Deutschland Krankenversicherung AG", "aliases": ["Generali"], "address": ["Generali Deutschland Krankenversicherung AG", "Hansaring 40-50", "50670 Köln"], "email": "pflegeversicherung@generali.de", "channel": "post", "form": "", "hasForm": false},
  {"id": "allianz", "name": "Allianz Private Pflegepflichtversicherung", "aliases": ["Allianz", "Allianz Private Krankenversicherung"], "address": ["Allianz Private Krankenversicherungs-AG", "10870 Berlin"], "email": "krankenversicherung@allianz.de", "channel": "post", "form": "formlos", "hasForm": false},
  {"id": "ikk-gesund-plus", "name": "IKK gesund plus", "aliases": [], "address": ["IKK gesund plus", "39092 Magdeburg"], "email": "", "channel": "post", "form": "https://emczwei.bitrix24.de/doc/NybDll4a3rfx3xkztxpR", "hasForm": true},
  {"id": "bkk-bosch", "name": "BKK-Bosch", "aliases": ["Bosch BKK", "BKK Bosch"], "address": ["BKK Bosch", "Pflegeabteilung"], "email": "info@bosch-bkk.de", "channel": "mail", "form": "formlos", "hasForm": false},
  {"id": "mhplus", "name": "MH Plus", "aliases": ["mhplus", "mhplus Betriebskrankenkasse"], "address": ["mhplus Betriebskrankenkasse", "71632 Ludwigsburg"], "email": "pflegeversicherung4@mhplus.de", "channel": "both", "form": "formlos", "hasForm": false},
  {"id": "bkk-24", "name": "BKK 24", "aliases": ["BKK24"], "address": ["BKK 24", "Pflegeabteilung"], "email": "info@bkk24.de", "channel": "mail", "form": "formlos", "hasForm": false},
  {"id": "bkk-gildemeister", "name": "BKK GILDEMEISTER SEIDENSTICKER", "aliases": ["BKK Gildemeister", "Gildemeister Seidensticker"], "address": ["BKK GILDEMEISTER SEIDENSTICKER", "Pflegeversicherung", "Postfach 14 01 60", "33621 Bielefeld"], "email": "", "channel": "post", "form": "https://emczwei.bitrix24.de/doc/dSGtXx16i27oLkQpOYAp", "hasForm": true},
  {"id": "knappschaft", "name": "KNAPPSCHAFT", "aliases": ["Knappschaft-Bahn-See", "Knappschaft"], "address": ["KNAPPSCHAFT", "Fachzentrum für Hilfsmittel", "45095 Essen"], "email": "", "channel": "post", "form": "https://emczwei.bitrix24.de/doc/dAYbl9DkO71RSZvS5FhC", "hasForm": true}
];

/** lower case, only a–z 0–9 ä ö ü ß (spaces, dashes, dots dropped) */
export const normalizeKasse = (s: unknown): string => String(s ?? "").toLowerCase().replace(/[^a-z0-9äöüß]/g, "");

/** every name an entry is known by: its name and its aliases */
const namesOf = (k: Pflegekasse): string[] => [k.name, ...k.aliases];

/**
 * The list entry for a typed Kasse name: an exact match on name or alias (normalized), else the
 * LONGEST name/alias (more than 2 characters) contained in the typed text — „IKK gesund plus
 * Magdeburg“ is IKK gesund plus, not IKK. Unknown → null.
 */
export function findKasse(typed: unknown, list: readonly Pflegekasse[] = PFLEGEKASSEN): Pflegekasse | null {
  const t = normalizeKasse(typed);
  if (!t) return null;
  const exact = list.find((k) => namesOf(k).some((n) => normalizeKasse(n) === t));
  if (exact) return exact;
  let best: Pflegekasse | null = null, bestLen = 0;
  for (const k of list) {
    for (const n of namesOf(k).map(normalizeKasse)) {
      if (n.length > 2 && t.includes(n) && n.length > bestLen) { best = k; bestLen = n.length; }
    }
  }
  return best;
}

/** The two kinds of Antragsmappe: „form“ — the Kasse has its own application form, the letter is a
 *  „Situationsbeschreibung“ attached to it; „informal“ — the letter is the application itself.
 *  An unknown Kasse → informal. */
export type ApplicationMode = "form" | "informal";
export const applicationModeOf = (kasse: Pflegekasse | null | undefined): ApplicationMode => (kasse?.hasForm ? "form" : "informal");
