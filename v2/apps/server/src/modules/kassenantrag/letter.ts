// Kassenantrag — the Antragsmappe as HTML (pure): the letter draft (DIN 5008, address in the
// window) and the evidence sheet (before/after drawing, reason, what is hard, photos, the plan).
// Both go into ONE HTML → ONE PDF (Gotenberg, margins 20 mm top/bottom, 0 left/right).
// The date is a line of its own in the normal flow (right-aligned, after the address window, before
// the subject) — never positioned absolutely, so a long subject or a wrapping Versicherte line can
// never run under it (test run 2026-12-02: the date was printed over the wrapped line).
import { KASSENANTRAG_EXISTING, KASSENANTRAG_HELPERS, SHOWER_WHY_ENTRY } from "@oc/domain";
import { letterParts, nameLastFirst, reasonText, type KassenantragFacts } from "./facts.js";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const nl = (s: string) => esc(s).replace(/\n/g, "<br>");
const cmText = (n: number) => `ca. ${String(n).replace(".", ",")} cm`;

/** the PDF margins the HTML is laid out for */
export const MAPPE_MARGINS = { top: "20mm", bottom: "20mm", left: "0mm", right: "0mm" };
/** sender line above the address and the place of the date (company address, not a person) */
export const SENDER_ADDRESS = "Waldstraße 5 • 95032 Hof";
export const SENDER_PLACE = "Hof";

const STYLE = `
@page { size: A4; margin: 20mm 0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Arial, Helvetica, sans-serif; font-size: 10.5pt; line-height: 1.4; color: #000; }
.page { position: relative; padding: 0 20mm 0 25mm; }
.page + .page { page-break-before: always; }
/* DIN 5008 form B: the window starts 45 mm from the top edge = 25 mm below the 20 mm page margin */
.window { margin-top: 25mm; width: 85mm; min-height: 23mm; }
.sender { font-size: 7pt; border-bottom: 0.2mm solid #000; padding-bottom: 0.5mm; margin-bottom: 1.5mm; white-space: nowrap; }
.date { margin-top: 8mm; text-align: right; white-space: nowrap; }
.head { margin-top: 4mm; }
.subject { font-weight: bold; }
p { margin: 0 0 3.5mm; }
h1 { font-size: 13pt; margin: 0 0 4mm; }
h2 { font-size: 11pt; margin: 5mm 0 2mm; }
ul { margin: 0 0 3mm; padding-left: 5mm; }
.photos img { max-width: 78mm; max-height: 60mm; margin: 0 3mm 3mm 0; border: 0.2mm solid #999; }
.missing { color: #a00; }
.small { font-size: 9pt; }
`;

export function letterHtml(f: KassenantragFacts, signerName: string, companyName: string, today: Date): string {
  const p = letterParts(f, signerName, companyName);
  const date = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" }).format(today);
  return `<section class="page letter">
  <div class="window">
    <div class="sender">${esc(companyName)} • ${esc(SENDER_ADDRESS)}</div>
    ${f.kasse.letterAddress.map((l) => `<div>${esc(l)}</div>`).join("") || '<div class="missing">[Anschrift der Pflegekasse fehlt]</div>'}
  </div>
  <div class="date">${esc(SENDER_PLACE)}, ${esc(date)}</div>
  <div class="head">
    <p class="subject">${esc(p.subject)}</p>
    <p>${esc(p.insuredLine)}${p.addressLine ? `<br>${esc(p.addressLine)}` : ""}</p>
  </div>
  ${p.paragraphs.map((t) => `<p>${nl(t)}</p>`).join("\n  ")}
</section>`;
}

/** before (bathtub / old shower with the typed height) → after (the flat tray); an unknown height: no number, „Maß fehlt“ */
export function beforeAfterSvg(f: KassenantragFacts): string {
  const scale = 2.2; // px per cm
  const floor = 190;
  const bH = f.entryBeforeCm !== null ? Math.min(f.entryBeforeCm, 70) * scale : 0;
  const aH = f.entryAfterCm !== null ? Math.max(f.entryAfterCm * scale, 3) : 0;
  const left = f.conversion === "shower" ? "Duschwanne heute" : "Badewanne heute";
  const bLabel = f.entryBeforeCm !== null ? `Einstieg ${cmText(f.entryBeforeCm)}` : "Maß fehlt";
  const aLabel = f.entryAfterCm !== null ? `Einstieg ${cmText(f.entryAfterCm)}` : "Maß fehlt";
  const tubTop = floor - (bH || 60);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="160mm" height="62mm" viewBox="0 0 520 220" font-family="Arial" font-size="13">
  <line x1="10" y1="${floor}" x2="510" y2="${floor}" stroke="#000" stroke-width="2"/>
  <text x="20" y="20" font-weight="bold">Vorher: ${esc(left)}</text>
  <rect x="30" y="${tubTop}" width="190" height="${floor - tubTop}" fill="#e8eef5" stroke="#000" stroke-width="2" ${f.entryBeforeCm === null ? 'stroke-dasharray="6 4"' : ""}/>
  ${f.entryBeforeCm !== null ? `<line x1="235" y1="${tubTop}" x2="235" y2="${floor}" stroke="#a00" stroke-width="2"/><line x1="228" y1="${tubTop}" x2="242" y2="${tubTop}" stroke="#a00" stroke-width="2"/>` : ""}
  <text x="30" y="${floor + 20}">${esc(bLabel)}</text>
  <text x="280" y="20" font-weight="bold">Nachher: flache Duschwanne</text>
  ${aH ? `<rect x="290" y="${floor - aH}" width="200" height="${aH}" fill="#e8eef5" stroke="#000" stroke-width="2"/>` : `<rect x="290" y="${floor - 6}" width="200" height="6" fill="none" stroke="#000" stroke-width="2" stroke-dasharray="6 4"/>`}
  <text x="290" y="${floor + 20}">${esc(aLabel)}</text>
</svg>`;
}

export function differenceText(f: KassenantragFacts): string {
  if (f.entryBeforeCm === null || f.entryAfterCm === null) return "Unterschied der Einstiegshöhe: nicht berechenbar (Maß fehlt).";
  const d = Math.round((f.entryBeforeCm - f.entryAfterCm) * 10) / 10;
  return `Der Einstieg wird um ${cmText(d)} niedriger (von ${cmText(f.entryBeforeCm)} auf ${cmText(f.entryAfterCm)}).`;
}

export interface EvidencePhoto { name: string; mime: string; base64: string }

export function evidenceHtml(f: KassenantragFacts, photos: EvidencePhoto[], a: { magicplanLink: string; signerName: string }): string {
  const r = reasonText(f);
  const helper = KASSENANTRAG_HELPERS.find((h) => h.value === f.helper)?.label;
  const existing = f.existing.map((v) => KASSENANTRAG_EXISTING.find((e) => e.value === v)?.label ?? v);
  // The sheet goes to the Kasse as it is (the office cannot edit a PDF): what was not answered is
  // left out here — the office reads what is missing in the task, not on the sheet.
  const care = [
    ...(helper ? [`Hilfe beim Waschen heute: ${esc(helper)}`] : []),
    ...(f.carerStrained === true ? ["Pflege im Bad für die helfende Person körperlich belastend: Ja"] : []),
    ...(f.upgradePending === true ? ["Höherstufung des Pflegegrads beantragt: Ja"] : []),
    ...(f.existing.length ? [`Schon vorhanden: ${esc(existing.join(", "))}`] : f.gaps.includes("Angabe, was schon vorhanden ist") ? [] : ["Schon vorhanden: nichts davon"]),
    ...(f.showerWhy.length ? [`Warum die vorhandene Dusche nicht ausreicht: ${esc(f.showerWhy.map((w) => (w === SHOWER_WHY_ENTRY && f.showerEntryCm !== null ? `${w} (${cmText(f.showerEntryCm)})` : w)).join(", "))}`] : []),
  ];
  return `<section class="page evidence">
  <h1>Nachweisblatt zum Antrag (§ 40 Abs. 4 SGB XI)</h1>
  <p>${esc(nameLastFirst(f))} · Angebot ${esc(f.offerNumber)} · ${esc(f.kasse.name || "Pflegekasse")}</p>
  <h2>Einstieg vorher / nachher</h2>
  ${beforeAfterSvg(f)}
  <p>${esc(differenceText(f))}</p>
  <h2>Begründung</h2>
  <p>${nl(r.text)}</p>
  ${f.hard.length ? `<h2>Was heute schwerfällt</h2><ul>${f.hard.map((h) => `<li>${esc(h)}</li>`).join("")}</ul>` : ""}
  ${care.length ? `<p class="small">${care.join("<br>")}</p>` : ""}
  ${photos.length ? `<h2>Fotos vom Bad (heute)</h2><div class="photos">${photos.map((p) => `<img src="data:${esc(p.mime)};base64,${p.base64}" alt="${esc(p.name)}">`).join("")}</div>` : ""}
  ${a.magicplanLink ? `<h2>Bestandsplan</h2><p>Bestandsplan (magicplan): ${esc(a.magicplanLink)}<br><span class="small">Der Plan zeigt das Bad, wie es heute ist.</span></p>` : ""}
  <p>i. A. ${esc(a.signerName || "[Name fehlt]")}</p>
</section>`;
}

/** the whole Antragsmappe: letter + evidence sheet, one document */
export function mappeHtml(f: KassenantragFacts, photos: EvidencePhoto[], a: { magicplanLink: string; signerName: string; companyName: string; today: Date }): string {
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Antragsmappe ${esc(f.offerNumber)}</title><style>${STYLE}</style></head><body>
${letterHtml(f, a.signerName, a.companyName, a.today)}
${evidenceHtml(f, photos, a)}
</body></html>`;
}
