// Sending the offer — the rules of today's UI (src/public/EmailManager.js send(), angebotscheck.js
// confirmHauptpunkte; reference: test/fixtures/versand-senden.json, v2/scripts/capture-versand-senden.cjs):
//  - before sending: Kundendaten and markup complete, a deal number, a recipient, and for Badumbau one confirmation per main item
//    whose section is switched ON but has no main product (owner 2026-12-02, departs from today's confirmHauptpunkte, which
//    asked for every item not in the offer, switched off or not); „Optional“ has no switch and is asked as today
//    (a winwall plate counts as a panel); plus one confirmation when a winwall row has no valid decor
//    number — those plates are missing in price and offer (main 81f73fc7, 68b454a9); the same for a
//    further Dekor of the winwall floor (wallCladdingWwMore, ADR 029). Never a block.
//  - the documents for Bitrix are made first (DOCX of the offer, Hassmann CSV, Kalkulation, the
//    carts and the note on online orders); a missing optional cart never stops the send, any
//    other missing document does — no partial set goes out
//  - one request carries mail, offer and files; the server makes the PDF, mails and files it
//  - afterwards: the dialog with the move of the deal to "ANG verschickt"
//  - the send guard of v2 (ADR 023): a `sendId`, no time limit, and if the connection drops the
//    send is followed on the server until it is finished
import { anyWvPanels, selectionOf, type Price } from "../angebotscheck/rules.js";
import { isOn as enclosureOn } from "../duschabtrennung/rules.js";
import { isOn as curtainOn } from "../duschvorhang/rules.js";
import { fromSaved } from "../duschvorhang/plan.js";
import { coveringOf, modeOf } from "../fussboden/rules.js";
import { badDekore, moreOf, qtyOf, supplierOf } from "../fussboden/wand.js";

type Fields = Record<string, unknown>;
const obj = (v: unknown): Fields => (v && typeof v === "object" && !Array.isArray(v) ? (v as Fields) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown) => String(v ?? "").trim();
const anyQty = (q: Record<string, unknown> | null | undefined) => Object.values(q ?? {}).some((n) => Number(n) > 0);

// ---- main items (Badumbau): a section that is switched on without its main product is confirmed by hand before sending ----
export interface MainItem { key: string; page: string; question: string }
interface Env { daLines: number; daOldPicks: number; optionalLines: number; wvPanels: number }
interface Main { key: string; page: string; question: (o: Fields) => string; on: (o: Fields) => boolean; has: (o: Fields, env: Env) => boolean }
/** the tray itself: a catalogue tray or the Freier Posten (a tray not in the catalogue) — accessories alone are no tray */
const hasTray = (dw: Fields) => !!str(dw.chosenTrayProductId) || (list(dw.quickAdd) as Fields[]).some((q) => str(q?.label) && Number(String(q?.price ?? "").replace(",", ".")) > 0);
/** the floor itself: the covering (mode Fußboden), the plates / panels (mode Wandverkleidung als Fußboden) — adhesive or sealing alone are no floor */
function hasFloor(dw: Fields): boolean {
  if (modeOf(dw) === "floor") return !!coveringOf(dw);
  if (supplierOf(dw) === "ww") return anyQty(qtyOf(dw)) || moreOf(dw).some((d) => anyQty(d.qty));
  return (Number(dw.wallCladdingQty) || 0) > 0;
}
/** the curtain itself: a curtain or a rod in the stored configuration — the rosette (mandatory) and fittings alone are no curtain */
function hasCurtain(dv: Fields): boolean {
  const conf = obj(dv.configurator);
  if (!list(conf.lines).length) return false;
  const s = fromSaved(conf.state);
  return anyQty(s.curtainQty) || anyQty(s.rodQty);
}
const MAIN: readonly Main[] = [
  { key: "duschwanne", page: "Duschwanne", question: () => "Die Duschwanne ist eingeschaltet, aber es ist keine Duschwanne ausgewählt.",
    on: (o) => obj(o.duschwanne).trayEnabled === true, has: (o) => hasTray(obj(o.duschwanne)) },
  { key: "fussboden", page: "Fussboden",
    question: (o) => (modeOf(obj(o.duschwanne)) === "floor" ? "Der Fußboden ist eingeschaltet, aber es ist kein Belag ausgewählt." : "Der Fußboden ist eingeschaltet, aber es sind keine Platten ausgewählt."),
    on: (o) => !!(obj(o.duschwanne).addFlooring || obj(o.duschwanne).addWallCladding), has: (o) => hasFloor(obj(o.duschwanne)) },
  { key: "wandverkleidung", page: "Wandverkleidung", question: () => "Die Wandverkleidung ist eingeschaltet, aber es ist keine Wandverkleidungsplatte ausgewählt.",
    on: (o) => obj(o.wandverkleidung).wvEnabled === true, has: (_o, e) => e.wvPanels > 0 },
  { key: "duschabtrennung", page: "DuschabtrennungNeu", question: () => "Die Duschabtrennung ist eingeschaltet, aber es ist keine Duschabtrennung ausgewählt.",
    on: (o) => enclosureOn(obj(o.duschabtrennung)), has: (_o, e) => e.daLines > 0 || e.daOldPicks > 0 },
  { key: "duschvorhang", page: "Duschvorhang", question: () => "Der Duschvorhang ist eingeschaltet, aber es ist weder Vorhang noch Stange ausgewählt.",
    on: (o) => curtainOn(obj(o.duschabtrennung), obj(o.duschvorhang)), has: (o) => hasCurtain(obj(o.duschvorhang)) },
  // no switch: asked as today whenever nothing optional is in the offer
  { key: "optional", page: "Optional", question: () => "Es wurden keine optionalen Produkte ausgewählt (z. B. Haltegriffe, Waschtisch, WC, Badewanne).",
    on: () => true, has: (o, e) => e.optionalLines > 0 || !!(obj(o.duschwanne).chosenBathtubProductId || obj(o.duschwanne).chosenScreenProductId) },
];
const lines = (group: unknown) => list(obj(group).lines);
/** what the offer alone does not tell: the enclosure configurator and the priced lines */
function envOf(offer: Fields, price: Price | null | undefined): Env {
  const da = obj(offer.duschabtrennung), dv = obj(offer.duschvorhang);
  const daLines = selectionOf(offer, price).daLines(), curtain = curtainOn(da, dv) ? list(obj(dv.configurator).lines) as Fields[] : [];
  const daIds = new Set(daLines.map((l) => str(l?.articleNumber))), curtainIds = new Set(curtain.map((l) => str(l?.articleNumber)));
  // picks of the older Duschabtrennung page share quickAdd with the configurator and curtain lines
  const daOldPicks = (list(da.quickAdd) as Fields[]).filter((q) => !daIds.has(str(q?.productId)) && !curtainIds.has(str(q?.productId))).length;
  return { daLines: daLines.length, daOldPicks, optionalLines: lines(price?.optionalDisplayUI).length, wvPanels: anyWvPanels(obj(price?.materialsDisplayUI ?? price?.materials)) };
}
/** winwall rows with a typed decor that is no decor number ("23013"): priced as nothing, left out of PDF and offer */
export function invalidDecorRows(offer: Fields): MainItem[] {
  const wv = obj(offer.wandverkleidung);
  if (!wv.wvEnabled) return [];
  try {
    const bad = (list(JSON.parse(String(wv.wvWwRows || "[]"))) as Fields[]).some((r) => !r?.code && Number(r?.qty) > 0);
    return bad ? [{ key: "wvDekorUngueltig", page: "Wandverkleidung", question: "In der Wandverkleidung gibt es Platten-Zeilen mit ungültiger Dekor-Nummer – diese Platten fehlen im Preis und im Angebot." }] : [];
  } catch { return []; }
}
/** further Dekors of the winwall floor with plates but no valid decor number: priced as nothing (ADR 029) */
export function invalidFloorDecors(offer: Fields): MainItem[] {
  const dw = obj(offer.duschwanne);
  return dw.addWallCladding && badDekore(dw) ? [{ key: "fbDekorUngueltig", page: "Fussboden", question: "Im Fußboden gibt es Dekore mit ungültiger Dekor-Nummer – diese Platten fehlen im Preis und im Angebot." }] : [];
}
/** the main items switched on without their main product (Badumbau only), then the winwall rows / floor Dekors without a valid decor (any offer, as today) */
export function missingMain(offer: Fields, price: Price | null | undefined): MainItem[] {
  const main = str(offer.activeOffer).toLowerCase() !== "bu" ? [] : (() => {
    const env = envOf(offer, price);
    return MAIN.flatMap((m) => { try { return m.on(offer) && !m.has(offer, env) ? [{ key: m.key, page: m.page, question: m.question(offer) }] : []; } catch { return []; } });
  })();
  return [...main, ...invalidDecorRows(offer), ...invalidFloorDecors(offer)];
}

// ---- the documents for Bitrix ----
/** `named`: the job's own name is filed, not the server's download name (the dated Hassmann cart) */
export interface Job { path: string; name: string; label: string; optional?: true; named?: true }
const SERVICES_ONLY = ["ah", "hms", "wd"];
export const safeNumber = (nr: string): string => (nr || "Angebot").replace(/[^A-Za-z0-9_-]+/g, "_");
/** the send's date and time in the Hassmann cart's file name: YYYY-MM-DD_HHMM, Europe/Berlin (owner 2026-12-01) */
export function sendStamp(at: Date): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(at).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}_${p.hour}${p.minute}`;
}
/** what is made for the deal's timeline before the send — the offer DOCX not when an edited one goes out.
 *  The Hassmann cart file carries the send's time (`at`, one per send), so two sends of one number stay apart. */
export function bitrixJobs(type: string, offerNumber: string, editedDocx: boolean, at: Date): Job[] {
  const n = safeNumber(offerNumber), services = SERVICES_ONLY.includes(type), t = `${n}_${sendStamp(at)}`;
  const all: (Job & { product?: true })[] = [
    { path: "/docx-template", name: `${n}.docx`, label: "Angebot-DOCX" },
    { path: "/material-overview/hassmann-cart", name: `Hassmann_Warenkorb_${t}.csv`, label: "Hassmann-Warenkorb (CSV)", product: true, named: true },
    { path: "/kalkulation/pdf-v2", name: `Kalkulation_${n}.pdf`, label: "Kalkulation-PDF" },
    { path: "/material-overview/badolux-cart?format=csv", name: `Badolux_Warenkorb_${n}.csv`, label: "Badolux-Warenkorb (CSV)", optional: true },
    { path: "/material-overview/badolux-cart?format=json", name: `Badolux_Warenkorb_${n}.json`, label: "Badolux-Warenkorb (JSON)", optional: true },
    { path: "/material-overview/winwall-cart?format=csv", name: `winwall_Warenkorb_${n}.csv`, label: "winwall-Warenkorb (CSV)", optional: true },
    { path: "/material-overview/winwall-cart?format=json", name: `winwall_Warenkorb_${n}.json`, label: "winwall-Warenkorb (JSON)", optional: true },
    { path: "/material-overview/online-orders", name: `Bestellhinweise_Online-Handel_${n}.txt`, label: "Bestellhinweise Online-Handel", product: true },
  ];
  return all.filter((j) => !(editedDocx && j.path === "/docx-template") && !(services && j.product)).map(({ product: _p, ...j }) => j);
}
/** the name a made document is filed under: the dated job name for the Hassmann cart, else the server's name */
export const filedName = (job: Job, serverName: string | null | undefined): string => (job.named ? job.name : serverName || job.name);

// ---- files ----
export const isDocx = (name: string): boolean => /\.docx$/i.test(name);
export function fileSize(bytes: number): string {
  const n = Number(bytes) || 0;
  if (!n) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
/** the same file chosen twice is kept once */
export function addFiles(have: readonly File[], added: readonly File[]): File[] {
  const seen = new Set<string>(), key = (f: File) => `${f.name}|${f.size}|${f.lastModified}`;
  return [...have, ...added].filter((f) => (seen.has(key(f)) ? false : (seen.add(key(f)), true)));
}

// ---- texts ----
export const TEXT = {
  noDeal: "Bitte tragen Sie die Lead ID / Auftrag ID ein, bevor Sie die E-Mail senden.",
  noRecipient: "Bitte tragen Sie die E-Mail-Adresse des Empfängers ein.",
  notDocx: "Die geänderte Datei muss eine .docx sein.",
  cancelled: "Versand abgebrochen.",
  notAgain: "Nicht erneut gesendet.",
  timeout: "Zeitüberschreitung — der Server antwortet nicht. Bitte nicht neu laden, kurz warten und Bitrix prüfen, ob die Mail trotzdem verschickt wurde, bevor erneut gesendet wird.",
  tooLong: "Der Versand dauert ungewöhnlich lange. Bitte prüfen Sie in Bitrix, ob die E-Mail verschickt wurde, bevor Sie erneut senden.",
  stillRunning: "Die Verbindung war kurz weg – der Versand läuft auf dem Server weiter. Bitte warten Sie.",
  offerChanged: "Dieses Angebot wurde bereits versendet und kann nicht mehr geändert werden. Bitte erstellen Sie eine neue Version („Neue Version erstellen“) und senden Sie diese.",
  handEdited: "Handbearbeitetes Angebot: Die E-Mail enthält keinen Link zur Online-Unterschrift.",
} as const;
export const started = "Sende-Vorgang gestartet …";
export const sending = (edited: boolean): string => (edited ? "Konvertiere geänderte DOCX zu PDF & sende E-Mail …" : "Erzeuge Angebots-PDF & sende E-Mail …");
export const done = (names: readonly string[]) => `E-Mail gesendet — Anhänge: ${names.join(", ") || "-"}`;
export function filingFailed(error: string): string {
  const why = error ? ` (${error})` : "";
  return `E-Mail wurde gesendet, die Ablage in Bitrix hat nicht geklappt${why}. Bitte legen Sie Angebot und Anhänge im Deal ab oder geben Sie dem Innendienst Bescheid – nicht erneut senden.`;
}
export const sentTitle = "E-Mail gesendet";
export const atLocal = (iso: unknown): string => { const d = new Date(String(iso ?? "")); return Number.isNaN(d.getTime()) ? "kürzlich" : d.toLocaleString("de-DE"); };

// ---- the answer of the server ----
/** v2 answers { error: { code, message }, detail? }; today's routes { error, code, detail } — both
 *  read; the detail first (it says what went wrong, e.g. the mail server's answer), as today */
export function errorOf(body: unknown): { code: string; message: string } {
  const b = obj(body), e = b.error;
  if (e && typeof e === "object") return { code: str(obj(e).code), message: str(b.detail) || str(obj(e).message) };
  return { code: str(b.code ?? b.errorCode), message: str(b.detail) || str(e) };
}

// ---- the move of the deal to "ANG verschickt" ----
export interface SentResult { attachmentNames?: string[]; bitrixComment?: { ok?: boolean; error?: string } | null; offerTotal?: number; selfPayAmount?: number; sendId?: string; signingLink?: string }
/** what the move of the deal carries: the offer's own total, never one typed by hand */
export function movePayload(offer: Fields, result: SentResult, offerNumber: string, materialCodes = ""): Fields {
  const kd = obj(offer.Kundendaten), type = str(offer.activeOffer).toLowerCase(), amount = Number(result.offerTotal) > 0 ? Number(result.offerTotal) : 0;
  const kasse = kd.payer === "Kassenkunde", out: Fields = { opportunity: amount, finalTotal: amount, workDays: Number(obj(offer.Arbeitszeit).workDays) || 0, offerType: type, offerNumber };
  if (kasse && Number(result.selfPayAmount) > 0) out.selfPayAmount = Number(result.selfPayAmount);
  if (kasse && kd.kk_rechnungskopie === "ja") out.invoiceCopy = kd.kk_rechnungskopie_art === "email" ? "email" : "post";
  if (type === "ah") out.payload = JSON.stringify(offer);
  if (materialCodes) out.materialCodes = materialCodes;
  return out;
}
/** the line after the move; an offer of the deal is signed → the server moved nothing (ADR 027 A, step 3, owner 2026-11-20) */
export const KEPT_SIGNED = "Der Deal bleibt in seiner Phase, weil bereits ein Angebot unterschrieben ist. Betrag bleibt beim unterschriebenen Angebot.";
export function movedText(answer: unknown): string {
  return obj(answer).stageKept === true ? KEPT_SIGNED : "Deal wurde auf „ANG verschickt\" verschoben.";
}
/** "WV-WW · DW-SL" — the supplier codes of the price */
export function materialCodes(price: unknown): string {
  const c = obj(obj(price).supplierCodes);
  return [...new Set([c.wv, c.fb, c.dw].map(str).filter(Boolean))].join(" · ");
}
