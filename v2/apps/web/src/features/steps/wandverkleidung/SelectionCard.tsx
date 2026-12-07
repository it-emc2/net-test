// Wandverkleidung „Ihre Auswahl“ (today's #wvProductCard): picture, article number, price and stock of
// what is chosen — the values are selection-rules.ts. VIGOUR reads the catalogue (name, net price, stock)
// for the chosen articles in one call and our own stock from the business settings.
import { useQuery } from "@tanstack/react-query";
import { call } from "../../../shared/api/index.js";
import { cn, IMG } from "../../../shared/ui/index.js";
import { Internal } from "../../../shared/ui/internal.js";
import { useWallSettings } from "../fussboden/settings.js";
import { articlesOfCard, selectionOf, type Full } from "./selection-rules.js";

type Fields = Record<string, unknown>;

export function SelectionCard({ wv }: { wv: Fields }) {
  const ids = articlesOfCard(wv);
  const full = useQuery({
    queryKey: ["wv-selection", ...ids], enabled: ids.length > 0, staleTime: 10 * 60_000, retry: false,
    queryFn: ({ signal }) => call("vigorPrices", { query: `ids=${encodeURIComponent(ids.join(","))}&full=1`, signal }) as Promise<Record<string, Full>>,
  });
  const { own } = useWallSettings();
  const rows = selectionOf(wv, full.data ?? {}, own);
  if (!rows.length) return null;
  return (
    <section className="grid gap-2 rounded-lg border-2 border-border p-3" data-testid="wv-selection" aria-label="Ihre Auswahl">
      <strong>Ihre Auswahl</strong>
      {rows.map((r, i) => (
        <div key={`${r.meta}-${i}`} data-testid="wv-selected" className="flex items-center gap-3 border-t border-border pt-2">
          {r.img ? <img src={r.img} alt="" className={cn(IMG.row, "shrink-0 rounded object-cover")} loading="lazy" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} /> : null}
          <span className="grid min-w-0 flex-1">
            <strong data-part="name">{r.name}</strong>
            <small data-part="meta" className="text-muted-foreground">{r.meta}</small>
            {r.price ? <span data-part="price"><Internal instead={r.plain}>{r.price}</Internal></span> : null}
            {r.stock ? (
              <span data-part="badges" className="flex flex-wrap gap-2 text-[0.85rem] font-semibold">
                <span title={r.stock.text} className={cn("rounded-full px-2 py-0.5", r.stock.inStock ? "bg-success/15 text-success" : "bg-destructive/10 text-destructive")}>{r.stock.qty} {r.stock.inStock ? "Auf Lager" : "Auf Bestellung"}</span>
                <Internal>{r.own ? <span data-part="own" className="rounded-full bg-muted px-2 py-0.5">{r.own} Im eigenen Lager</span> : null}</Internal>
              </span>
            ) : null}
          </span>
        </div>
      ))}
    </section>
  );
}
