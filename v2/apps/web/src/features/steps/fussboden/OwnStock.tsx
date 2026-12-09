// Our own stock on a VIGOUR colour tile („Lager: 997: 3 / 1497: 1“, wand.ts ownStockText) — internal,
// hidden in the Kundenmodus. Shared by Fußboden and the Wandverkleidung tiles.
import { Internal } from "../../../shared/ui/internal.js";
import { useWallSettings } from "./settings.js";
import { ownStockText } from "./wand.js";

export function OwnStock({ text }: { text: string }) {
  if (!text) return null;
  return <Internal><span data-part="own" className="text-[0.8rem] font-normal text-muted-foreground">{text}</span></Internal>;
}

/** the same for one colour, reading our stock from the business settings itself (one cached request) */
export function OwnStockOf({ color }: { color: string }) {
  const { own } = useWallSettings();
  return <OwnStock text={ownStockText(own, color)} />;
}
