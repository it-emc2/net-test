// Einbauskizze — the sheet for the Handwerker as HTML (pure): one A4 page, black on white. The
// drawing is the card's (@oc/domain einbauDrawing, the same shapes), as inline SVG; above it the
// sentence in words, below it the facts. Mock: docs/rewrite/mocks/einbauskizze-mock.html, section 2.
// Everything printed comes from the stored record (einbauSheetOf checks it) and is escaped here.
import { EINBAU_VIEWPOINT, einbauDrawing, einbauTrayText, type EinbauSheet, type SkizzeDrawing, type SkizzeRole } from "@oc/domain";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const r1 = (n: number) => Math.round(n * 10) / 10;
const num = (n: number) => String(n).replace(".", ",");

/** the PDF margins the page is laid out for */
export const SHEET_MARGINS = { top: "12mm", bottom: "12mm", left: "15mm", right: "15mm" };
export const SHEET_TITLE = "Einbauskizze Dusche";
export const SHEET_FOOTER = "Maßgeblich ist diese Zeichnung. Bei Abweichung vor Ort: nicht einbauen, Büro anrufen.";
export const STATUS_CONFIRMED = "Vom Außendienst bestätigt";
export const STATUS_OPEN = "Nicht bestätigt – bitte vor dem Einbau prüfen";

/** paper: black on white (prints the same on a black-and-white printer) */
const INK: Record<SkizzeRole, string> = { wall: "#000", glass: "#000", accent: "#000", muted: "#444" };

/** the shapes as SVG markup (the web card renders the same shapes with React, Einbauskizze.tsx SkizzeSvg) */
export function drawingSvg(d: SkizzeDrawing, label: string): string {
  const body = d.shapes.map((sh) => {
    switch (sh.t) {
      case "rect": return `<rect x="${r1(sh.x)}" y="${r1(sh.y)}" width="${r1(sh.w)}" height="${r1(sh.h)}" fill="#efefef" stroke="#000" stroke-width="1.5"/>`;
      case "line": return `<line x1="${r1(sh.a[0])}" y1="${r1(sh.a[1])}" x2="${r1(sh.b[0])}" y2="${r1(sh.b[1])}" stroke="${INK[sh.role]}" stroke-width="${sh.width}" stroke-linecap="round"${sh.dash ? ` stroke-dasharray="${esc(sh.dash)}"` : ""}/>`;
      case "arc": return `<path d="M${r1(sh.from[0])} ${r1(sh.from[1])} A${r1(sh.r)} ${r1(sh.r)} 0 0 ${sh.sweep} ${r1(sh.to[0])} ${r1(sh.to[1])}" fill="none" stroke="${INK[sh.role]}" stroke-width="1.5" stroke-dasharray="3 4"/>`;
      case "dot": return `<circle cx="${r1(sh.c[0])}" cy="${r1(sh.c[1])}" r="${sh.r}" fill="${INK[sh.role]}"/>`;
      case "text": return `<text x="${r1(sh.at[0])}" y="${r1(sh.at[1])}" text-anchor="middle" font-size="${sh.size ?? 14}" font-weight="700" fill="${INK[sh.role]}"${sh.rot ? ` transform="rotate(${sh.rot} ${r1(sh.at[0])} ${r1(sh.at[1])})"` : ""}>${esc(sh.s)}</text>`;
    }
  }).join("\n    ");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${d.box.join(" ")}" role="img" aria-label="${esc(label)}" font-family="Arial, Helvetica, sans-serif">
    ${body}
  </svg>`;
}

/** „Teil · Maß“ rows of the facts table, in words */
export function factsOf(s: EinbauSheet): [string, string][] {
  const { tray, label, parts } = s.input;
  const back = einbauTrayText(tray, s.choice.longOn);
  const rows: [string, string][] = [
    ["Duschwanne", `${num(tray.a)} × ${num(tray.b)} cm`],
    ["An der Rückwand", back ? back.replace(/ an der Rückwand$/, "") : tray.a === tray.b ? "quadratisch – jede Seite gleich lang" : "–"],
  ];
  if (label) rows.push(["Duschabtrennung", label]);
  for (const p of parts) rows.push([p.name ? p.name[0]!.toUpperCase() + p.name.slice(1) : p.key, p.size || "–"]);
  return rows;
}

export interface SheetHead { dealId: string; offerNumber: string; today: Date }

export function sheetHtml(s: EinbauSheet, h: SheetHead): string {
  const date = new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" }).format(h.today);
  const meta = [h.dealId ? `Auftrag ${h.dealId}` : "", h.offerNumber ? `Angebot ${h.offerNumber}` : "", `Stand ${date}`].filter(Boolean).join(" · ");
  const svg = drawingSvg(einbauDrawing(s.input, s.choice), s.text);
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${esc(SHEET_TITLE)}${h.dealId ? ` ${esc(h.dealId)}` : ""}</title><style>
@page { size: A4; margin: ${SHEET_MARGINS.top} ${SHEET_MARGINS.right} ${SHEET_MARGINS.bottom} ${SHEET_MARGINS.left}; }
* { box-sizing: border-box; }
html, body { margin: 0; background: #fff; color: #000; }
body { font-family: Arial, Helvetica, sans-serif; font-size: 11pt; line-height: 1.35; }
.sheet { display: flex; flex-direction: column; gap: 3.5mm; height: 268mm; overflow: hidden; }
h1 { font-size: 18pt; margin: 0; }
.meta, .view { margin: 0; font-size: 10.5pt; }
.view { font-weight: 700; }
.answer { margin: 0; font-size: 16pt; font-weight: 800; border-left: 2.2mm solid #000; padding: 1mm 0 1mm 4mm; }
.fig { flex: 1 1 auto; min-height: 0; display: flex; justify-content: center; align-items: center; border: 0.4mm solid #000; padding: 2mm; }
.fig svg { width: 100%; height: 100%; max-height: 135mm; }
table { border-collapse: collapse; width: 100%; font-size: 11pt; }
th, td { border: 0.3mm solid #000; padding: 1.4mm 2.5mm; text-align: left; vertical-align: top; }
th { width: 45mm; font-weight: 700; }
.status { margin: 0; font-size: 12pt; font-weight: 800; border: 0.5mm solid #000; padding: 2mm 3mm; }
.status.open { border-style: dashed; }
.foot { margin: 0; font-size: 11pt; font-weight: 700; border-top: 0.4mm solid #000; padding-top: 2mm; }
</style></head><body>
<main class="sheet">
  <header>
    <h1>${esc(SHEET_TITLE)}</h1>
    <p class="meta">${esc(meta)}</p>
  </header>
  <p class="view">${esc(EINBAU_VIEWPOINT)}</p>
  <p class="answer">${esc(s.text)}</p>
  <div class="fig">${svg}</div>
  <table class="facts">
    ${factsOf(s).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("\n    ")}
  </table>
  <p class="status${s.confirmed ? "" : " open"}">${esc(s.confirmed ? STATUS_CONFIRMED : STATUS_OPEN)}</p>
  <p class="foot">${esc(SHEET_FOOTER)}</p>
</main>
</body></html>`;
}
