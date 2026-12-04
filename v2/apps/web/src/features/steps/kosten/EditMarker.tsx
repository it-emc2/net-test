// Under the label of a position that can be changed: "geändert" and the reason when it is, and the
// buttons to change it or set it back (not on a sent offer). Touch targets 40 px, no hover-only.
import { Pencil, RotateCcw } from "lucide-react";

const BTN = "inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg border-2 border-input bg-card px-3 text-[0.9rem] font-semibold text-foreground [&_svg]:size-4";

export function EditMarker({ name, changed, reason, locked, onEdit, onReset }: { name: string; changed: boolean; reason: string; locked: boolean; onEdit: () => void; onReset: () => void }) {
  if (!changed && locked) return null;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-2" data-part="edit">
      {changed ? <span data-part="edited" className="rounded-full border border-[#f0d58a] bg-[#fff4d6] px-2 py-0.5 text-[0.8rem] font-bold text-[#7a5200]">geändert</span> : null}
      {reason ? <span data-part="reason" className="text-[0.9rem] text-muted-foreground">{reason}</span> : null}
      {locked ? null : (
        <>
          <button type="button" className={BTN} aria-label={`${changed ? "Änderung bearbeiten" : "Position bearbeiten"}: ${name}`} onClick={onEdit}><Pencil aria-hidden />{changed ? "Ändern" : "Bearbeiten"}</button>
          {changed ? <button type="button" className={BTN} aria-label={`Zurücksetzen: ${name}`} onClick={onReset}><RotateCcw aria-hidden />Zurücksetzen</button> : null}
        </>
      )}
    </span>
  );
}
