// Einbauskizze: a change of the tray's size on ANY step (Duschwanne comes before Duschabtrennung)
// makes the stored sentence and its confirmation wrong — they go at once, so the offer document never
// prints a lie for the old tray. Returning to Duschabtrennung makes the new sentence. One store
// subscription, like ah/settle.ts; opening an offer writes nothing.
import { useOfferStore, type OfferState } from "../../offer/index.js";
import { trayKey, trayOf, type Stored } from "./einbauskizze-rules.js";

let last: { at: string; tray: string } | null = null;

function onChange(s: OfferState, prev: OfferState): void {
  const o = s.offer as Record<string, any> | null;
  if (!o) { last = null; return; }
  const at = `${s.dealId}|${s.variantId}`, tray = trayKey(trayOf(o.duschwanne));
  if (!last || last.at !== at || s.version === 0 || s.version < prev.version || prev.offer === null) { last = { at, tray }; return; }
  if (tray === last.tray) return;
  last = { at, tray };
  const e = o.duschabtrennung?.einbauskizze as Stored | undefined;
  if (!e || (!e.text && !e.confirmed) || String(e.fp ?? "").endsWith(`|${tray}`)) return;
  const { text: _text, ...rest } = e;
  useOfferStore.getState().patch("duschabtrennung" as never, { einbauskizze: { ...rest, confirmed: false } } as never);
}

let off: (() => void) | null = null;
/** idempotent: the subscription exists once */
export function installEinbauskizzeGuard(): void {
  if (!off) off = useOfferStore.subscribe(onChange);
}
