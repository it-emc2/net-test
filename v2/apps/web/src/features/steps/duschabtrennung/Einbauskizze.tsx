// Einbauskizze (owner 2026-11-30): the card „So wird die Dusche eingebaut“ under a complete VIGOUR
// enclosure — the sentence in words above the top view, the picture tiles (mirror variants; one,
// preselected, where the configuration fixes the side), the tray's lie where more than one fits,
// and the one confirmation; once there is a sentence, „Einbauskizze als PDF“ (the sheet for the
// Handwerker, drawn by the server from the saved offer — U-112). The rules: einbauskizze-rules.ts;
// the shapes: @oc/domain einbauskizze.ts (shared with the sheet).
import { useState } from "react";
import { Check, FileDown } from "lucide-react";
import { einbauDrawing as drawingOf, type SkizzeDrawing as Drawing, type SkizzeRole as Role } from "@oc/domain";
import { Alert, Button, cn } from "../../../shared/ui/index.js";
import { ChoiceTiles } from "../../../shared/ui/choice-tiles.js";
import { recordOf, type Choice, type LongOn, type Side, type Stored, type View } from "./einbauskizze-rules.js";

/** theme tokens: works in light and dark mode */
const COLOR: Record<Role, string> = { wall: "var(--foreground)", glass: "var(--primary-text)", accent: "var(--destructive)", muted: "var(--muted-foreground)" };
const r1 = (n: number) => Math.round(n * 10) / 10;

export function SkizzeSvg({ drawing, label }: { drawing: Drawing; label?: string }) {
  return (
    <svg viewBox={drawing.box.join(" ")} {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })} className="block h-auto max-h-full w-full">
      {drawing.shapes.map((sh, i) => {
        switch (sh.t) {
          case "rect": return <rect key={i} x={r1(sh.x)} y={r1(sh.y)} width={r1(sh.w)} height={r1(sh.h)} style={{ fill: "var(--muted)", stroke: "var(--foreground)", strokeWidth: 1.5 }} />;
          case "line": return <line key={i} x1={r1(sh.a[0])} y1={r1(sh.a[1])} x2={r1(sh.b[0])} y2={r1(sh.b[1])} style={{ stroke: COLOR[sh.role], strokeWidth: sh.width, strokeLinecap: "round", ...(sh.dash ? { strokeDasharray: sh.dash } : {}) }} />;
          case "arc": return <path key={i} d={`M${r1(sh.from[0])} ${r1(sh.from[1])} A${r1(sh.r)} ${r1(sh.r)} 0 0 ${sh.sweep} ${r1(sh.to[0])} ${r1(sh.to[1])}`} style={{ fill: "none", stroke: COLOR[sh.role], strokeWidth: 1.5, strokeDasharray: "3 4" }} />;
          case "dot": return <circle key={i} cx={r1(sh.c[0])} cy={r1(sh.c[1])} r={sh.r} style={{ fill: COLOR[sh.role] }} />;
          case "text": return <text key={i} x={r1(sh.at[0])} y={r1(sh.at[1])} textAnchor="middle" fontSize={sh.size ?? 14} fontWeight={700} style={{ fill: COLOR[sh.role] }} {...(sh.rot ? { transform: `rotate(${sh.rot} ${r1(sh.at[0])} ${r1(sh.at[1])})` } : {})}>{sh.s}</text>;
        }
      })}
    </svg>
  );
}

/** the question of the side tiles and the text on a tile */
function sideWords(view: View): { legend: string; tile: (s: Side) => string } {
  const { kind, door, corner } = view.input.type;
  if (kind === "eckeinstieg") return { legend: "An welcher Seite ist die Wand?", tile: (s) => `Wand ${s}` };
  if (kind === "walkin" && door === "fest") return { legend: "An welcher Wand ist das Glas befestigt?", tile: (s) => `Glas an der Wand ${s}` };
  if (door === "gleit" || corner) return { legend: "Auf welcher Seite steigt man ein?", tile: (s) => `Einstieg ${s}` };
  return { legend: "Auf welcher Seite sitzt das Scharnier?", tile: (s) => `Anschlag ${s}` };
}
const LONG_TILE: Record<LongOn, string> = { rueckwand: "Lange Seite an der Rückwand", seite: "Lange Seite an der Seite" };
const cmText = (n: number) => String(n).replace(".", ",");

/** `onPdf`: saves the offer and hands over the sheet as PDF; absent → no button */
export function Einbauskizze({ view, onChange, onPdf }: { view: View; onChange: (next: Stored) => void; onPdf?: () => Promise<void> }) {
  const { input, choice } = view, words = sideWords(view);
  const [busy, setBusy] = useState(false);
  const pdf = async () => { if (busy || !onPdf) return; setBusy(true); try { await onPdf(); } finally { setBusy(false); } };
  const tile = (c: Choice) => <SkizzeSvg drawing={drawingOf(input, c, true)} />;
  const sides = view.sides.filter((s): s is Side => s != null);
  return (
    <section data-testid="da-einbauskizze" aria-labelledby="da-ebs-title" className="grid gap-3 rounded-lg border-2 border-border p-3">
      <div className="grid gap-1">
        <h4 id="da-ebs-title" className="m-0 text-[1.1rem] font-semibold">So wird die Dusche eingebaut</h4>
        <p className="m-0 text-muted-foreground" data-part="what">{`Aus Ihrer Auswahl: Duschwanne ${cmText(input.tray.a)} × ${cmText(input.tray.b)} cm · ${input.label}. Blick: Sie stehen im Bad vor der Dusche, die Rückwand ist oben.`}</p>
      </div>
      {view.problem ? <Alert kind="error" className="my-0">{view.problem}</Alert> : null}
      {sides.length ? (
        <ChoiceTiles legend={sides.length > 1 ? `${words.legend} Tippen Sie das Bild an, das zum Bad passt.` : `${words.legend} (aus der Konfiguration)`} name="da-ebs-side" perRow={3}
          options={sides.map((s) => ({ value: s, label: words.tile(s), picture: tile({ side: s, longOn: view.choices.find((c) => c.side === s)?.longOn ?? null }) }))}
          value={choice.side ?? undefined} onChange={(v) => onChange(recordOf(view, { side: v as Side }))} />
      ) : null}
      {view.longOns.length > 1 ? (
        <ChoiceTiles legend="Wie liegt die Duschwanne?" name="da-ebs-lie" perRow={3}
          options={view.longOns.map((l) => ({ value: String(l), label: LONG_TILE[l as LongOn], picture: tile({ side: choice.side, longOn: l }) }))}
          value={choice.longOn ?? undefined} onChange={(v) => onChange(recordOf(view, { longOn: v as LongOn }))} />
      ) : null}
      {view.text ? (
        <>
          <p data-part="answer" className="m-0 border-l-[6px] border-destructive py-1.5 pl-3 text-[1.15rem] font-extrabold">{view.text}</p>
          <div className="mx-auto w-full max-w-[480px] rounded-lg border-2 border-border p-1.5" data-part="drawing"><SkizzeSvg drawing={drawingOf(input, choice)} label={view.text} /></div>
          <div className="flex flex-wrap items-center gap-3">
            <Button variant={view.confirmed ? "default" : "outline"} aria-pressed={view.confirmed} onClick={() => onChange(recordOf(view, { confirmed: !view.confirmed }))}>
              {view.confirmed ? <Check aria-hidden /> : null}Stimmt so mit dem Bad überein
            </Button>
            <span data-part="state" className={cn("text-[0.95rem]", view.confirmed ? "font-semibold text-success" : "text-muted-foreground")}>
              {view.confirmed ? "Bestätigt" : "Noch nicht bestätigt. Das Angebot lässt sich trotzdem erstellen."}
            </span>
          </div>
          {onPdf ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="outline" data-action="einbauskizze-pdf" disabled={busy} onClick={() => void pdf()}>
                <FileDown aria-hidden />{busy ? "PDF wird erstellt …" : "Einbauskizze als PDF"}
              </Button>
              <span className="text-[0.95rem] text-muted-foreground">Blatt für den Handwerker: Zeichnung, Satz und Maße auf einer Seite.</span>
            </div>
          ) : null}
        </>
      ) : !view.problem ? <p className="m-0 text-muted-foreground" data-part="answer-missing">Bitte tippen Sie das Bild an, das zum Bad passt.</p> : null}
    </section>
  );
}
