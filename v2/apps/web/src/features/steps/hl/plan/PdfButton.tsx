// „Zeichnung als PDF“ — the sheet „Handlauf-Zeichnung“ of every drawn configuration of the offer
// (server: modules/handlauf-plan). The offer goes in the body as it is on screen, so nothing is
// saved first; the same sheet goes with the send (versand/handlauf-send.ts).
import { FileDown } from "lucide-react";
import { useState } from "react";
import { ApiFailure, postForFile } from "../../../../shared/api/index.js";
import { handFile } from "../../../../shared/lib/hand-file.js";
import { toast } from "../../../../shared/ui/toaster.js";
import { useOfferStore } from "../../../offer/index.js";
import { TEXT_BTN } from "../ui.js";

export const PDF_PATH = "/api/handlauf-plan/pdf";

export function PdfButton() {
  const [busy, setBusy] = useState(false);
  const make = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const offer = (useOfferStore.getState().offer ?? {}) as Record<string, unknown>;
      const type = String(offer.activeOffer || "bu").toLowerCase();
      const file = await postForFile(PDF_PATH, { ...offer, activeOffer: type, offerNumber: String(offer.offerNumber || "") });
      if (file.status === 204) toast.info("Keine Zeichnung vorhanden", { description: "Zeichnen Sie zuerst einen Handlauf." });
      else handFile(file.blob, file.filename || "Handlauf-Zeichnung.pdf");
    } catch (err) {
      toast.error("Zeichnung konnte nicht erstellt werden", { description: err instanceof ApiFailure ? err.message : "Bitte versuchen Sie es erneut." });
    } finally { setBusy(false); }
  };
  return (
    <button type="button" className={TEXT_BTN} disabled={busy} aria-busy={busy || undefined} onClick={() => void make()} data-testid="hl-plan-pdf">
      <FileDown aria-hidden />Zeichnung als PDF
    </button>
  );
}
