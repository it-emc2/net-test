// Above the list when positions are changed: how many, what it does to the offer, and
// "Alle zurücksetzen" (asked once more in the page; not on a sent offer).
import { useState } from "react";
import { Button } from "../../../shared/ui/index.js";

export function EditBar({ text, locked, onResetAll }: { text: string; locked: boolean; onResetAll: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!text) return null;
  return (
    <div className="grid gap-2 rounded-lg border border-[#f0d58a] bg-[#fff4d6] p-3 text-[#7a5200]" data-testid="kosten-edit-bar">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-semibold" data-part="text">{text}</span>
        {locked || asking ? null : <Button variant="outline" className="ml-auto" onClick={() => setAsking(true)}>Alle zurücksetzen</Button>}
      </div>
      {asking ? (
        <div className="grid gap-2" role="group" aria-label="Alle Änderungen zurücksetzen?">
          <p className="m-0"><b>Alle Änderungen zurücksetzen?</b> Beschreibungen und Preise aller Positionen gelten wieder wie im Katalog.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="destructive" onClick={() => { setAsking(false); onResetAll(); }}>Zurücksetzen</Button>
            <Button variant="outline" onClick={() => setAsking(false)}>Abbrechen</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
