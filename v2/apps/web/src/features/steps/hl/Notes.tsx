// Handlauf, step "Handläufe": the entries of the retired Handlauf page (owner decision U-011 C1,
// UX-CHANGES U-054; read-only, only for an offer that holds them) and the notes & sketch. Unchanged.
import { ChevronDown } from "lucide-react";
import { TextAreaField, cn } from "../../../shared/ui/index.js";
import { SketchPad, type Sketch } from "../../../shared/ui/sketch-pad.js";
import { useOfferStore } from "../../offer/index.js";
import { hasLegacyData, legacyFields, legacyRows } from "./rules.js";
import { str, useHl, writeHl } from "./store.js";
import { BOX } from "./ui.js";

const HINT = "m-0 text-muted-foreground";

/** C1: what the retired Handlauf page holds for this offer — shown, not changed (U-054) */
export function LegacyData() {
  const hl = useHl();
  if (!hasLegacyData(hl)) return null;
  const rows = legacyRows(hl), fields = legacyFields(hl);
  return (
    <section className={cn(BOX, "grid gap-2 p-3")} data-testid="hl-legacy" aria-labelledby="hl-legacy-title">
      <h3 id="hl-legacy-title" className="m-0 text-[1.1rem] font-semibold">Positionen aus der bisherigen Handlauf-Seite</h3>
      <p className={HINT} data-part="hint">Dieses Angebot enthält Einträge der früheren Handlauf-Seite. Sie werden unverändert berechnet und gespeichert und können hier nicht geändert werden.</p>
      {rows.length ? (
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[520px] border-collapse">
            <thead><tr className="text-left text-[0.9rem] text-muted-foreground"><th className="py-1 font-semibold">Bezeichnung</th><th className="py-1 font-semibold">Artikel-ID</th><th className="py-1 text-right font-semibold">Menge</th><th className="py-1 text-right font-semibold">Preis (netto)</th></tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-border" data-testid="hl-legacy-row"><td className="py-1"><div>{r.label}</div>{r.group ? <div className="text-[0.9rem] text-muted-foreground">{r.group}</div> : null}</td><td className="py-1">{r.productId}</td><td className="py-1 text-right">{r.qty}</td><td className="py-1 text-right tabular-nums">{r.price}</td></tr>)}</tbody>
          </table>
        </div>
      ) : null}
      {fields.length ? <dl className="m-0 grid gap-1 text-[0.9rem]" data-testid="hl-legacy-fields">{fields.map(([k, v]) => <div key={k} className="flex flex-wrap gap-2"><dt className="font-semibold">{k}</dt><dd className="m-0 break-all text-muted-foreground">{v}</dd></div>)}</dl> : null}
    </section>
  );
}

export function Notes() {
  const hl = useHl();
  const open = useOfferStore((s) => s.scratch.hlNotesOpen === true); // collapsed by default, as today
  const sketch = (hl.sketch && typeof hl.sketch === "object" ? hl.sketch : { json: "", dataUrl: "" }) as Partial<Sketch>;
  return (
    <details className={cn(BOX, "p-3")} data-testid="hl-notes" open={open} onToggle={(e) => { const to = e.currentTarget.open; if (to !== open) useOfferStore.getState().remember("hlNotesOpen", to); }}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 font-semibold [&::-webkit-details-marker]:hidden">Notizen &amp; Projekt-Skizze anzeigen<ChevronDown aria-hidden className="size-5" /></summary>
      {open ? (
        <div className="grid gap-3 pt-3">
          <TextAreaField id="hl-note" label="Notizen / Anmerkungen (werden im Entwurf + Angebot gespeichert)" placeholder="z. B. Besonderheiten, Kundenwünsche, Hinweise zur Montage …" rows={20} value={str(hl.hlNote)} onChange={(v) => writeHl({ hlNote: v })} />
          <SketchPad value={sketch} onChange={(next) => writeHl({ sketch: { json: next.json, dataUrl: next.dataUrl } })} />
        </div>
      ) : null}
    </details>
  );
}
