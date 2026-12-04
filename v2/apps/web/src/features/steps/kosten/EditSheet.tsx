// The in-page dialog for one position: description (material only), net price, reason.
// Rules: edit-rules.ts (check, lowWarning). Nothing is stored before "Übernehmen".
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, Input, Label } from "../../../shared/ui/index.js";
import { REASON_MAX, check, draftOf, lowWarning, type Draft, type LineEdit, type Target } from "./edit-rules.js";
import { eur } from "./rules.js";

const AREA = "min-h-12 w-full rounded-lg border-2 border-input bg-card px-3.5 py-2.5 text-foreground aria-[invalid=true]:border-destructive";
const HINT = "text-[0.9rem] text-muted-foreground";

export function EditSheet({ target, edit, onSave, onClose }: { target: Target; edit: LineEdit | undefined; onSave: (edit: LineEdit | null) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(target, edit));
  const [error, setError] = useState<{ field: keyof Draft; text: string } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  const isMat = target.block === "material", warn = lowWarning(target, draft.price);
  const set = (field: keyof Draft, value: string) => { setDraft((d) => ({ ...d, [field]: value })); setError(null); };
  const apply = () => {
    const r = check(target, draft);
    if (!r.ok) { setError({ field: r.field, text: r.error }); document.getElementById(`ke-${r.field}`)?.focus(); return; }
    onSave(r.edit);
  };
  const bad = (f: keyof Draft) => (error?.field === f ? true : undefined);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" data-testid="kosten-edit">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} aria-hidden />
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="ke-title" onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}
        className="relative grid max-h-[90dvh] w-full max-w-lg gap-4 overflow-y-auto rounded-xl border border-border bg-card p-5 text-card-foreground shadow-xl outline-none">
        <div className="flex items-start justify-between gap-3">
          <h3 id="ke-title" className="m-0">Position bearbeiten</h3>
          <button type="button" aria-label="Schließen" onClick={onClose} className="grid size-11 shrink-0 place-items-center rounded-lg border border-border"><X aria-hidden className="size-5" /></button>
        </div>
        <p className="m-0 text-muted-foreground" data-part="position">{target.prefix}{target.description}</p>
        {isMat ? (
          <div className="grid gap-1.5">
            <Label htmlFor="ke-desc">Beschreibung im Angebot</Label>
            <textarea id="ke-desc" rows={2} className={AREA} value={draft.desc} aria-invalid={bad("desc")} onChange={(e) => set("desc", e.target.value)} />
            <span className={HINT}>Die Menge davor ({target.prefix.trim() || "–"}) bleibt wie konfiguriert.</span>
          </div>
        ) : null}
        <div className="grid gap-1.5">
          <Label htmlFor="ke-price">{target.hasUnit ? "Einzelpreis netto (€)" : "Betrag netto (€)"}</Label>
          <Input id="ke-price" type="text" inputMode="decimal" value={draft.price} aria-invalid={bad("price")} aria-describedby="ke-price-hint" onChange={(e) => set("price", e.target.value)} />
          <span id="ke-price-hint" className={HINT}>Katalog: {eur(target.unit)}{target.hasUnit ? ` · Menge ${String(target.qty).replace(".", ",")}` : ""}</span>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="ke-reason">Grund für die Preisänderung</Label>
          <Input id="ke-reason" type="text" maxLength={REASON_MAX} value={draft.reason} placeholder="z. B. Sonderpreis laut Absprache" aria-invalid={bad("reason")} onChange={(e) => set("reason", e.target.value)} />
        </div>
        {warn ? <p className="m-0 rounded-lg border border-[#f0d58a] bg-[#fff4d6] p-3 text-[0.95rem] text-[#7a5200]" data-part="warning">{warn}</p> : null}
        {error ? <p className="m-0 font-semibold text-destructive" role="alert" data-part="error">{error.text}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button onClick={apply}>Übernehmen</Button>
          <Button variant="outline" onClick={onClose}>Abbrechen</Button>
          {edit ? <Button variant="outline" onClick={() => onSave(null)}>Zurücksetzen</Button> : null}
        </div>
      </div>
    </div>
  );
}
