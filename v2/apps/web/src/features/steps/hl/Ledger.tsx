// Handlauf, step "Handläufe": the position list of the active configuration. Quantities are
// editable; a typed quantity of a line the drawing places is kept as override and shows
// „aus Zeichnung: n“ to go back (a line removed that way stays with 0 until it is reset).
import { RotateCcw, X } from "lucide-react";
import { cn } from "../../../shared/ui/index.js";
import { Internal } from "../../../shared/ui/internal.js";
import { money, productVariant, type Catalog } from "./catalog.js";
import { removeLinePlanned, resetQty, setQtyPlanned } from "./plan/edit.js";
import { derive } from "./plan/parts.js";
import { ledgerTotal, rowsOf, type Config, type Row } from "./rules.js";
import { onActive } from "./state.js";
import { Commit, ICON_BTN, INPUT } from "./ui.js";

const fmt = (n: number) => String(n).replace(".", ",");

export function Ledger({ c, cat }: { c: Config; cat: Catalog }) {
  const rows = rowsOf(c, cat), d = derive(c, cat), ov = c.plan?.override ?? {};
  // lines the drawing places but the user set to 0: kept visible so they can be reset
  const zeroed: Row[] = Object.keys(ov).filter((k) => ov[k] === 0 && d.owned.has(k) && (d.qty[k] ?? 0) > 0 && cat.byKey.has(k)).map((k) => {
    const e = cat.byKey.get(k)!;
    return { kind: "fit", key: k, name: e.label || productVariant(e.product), sub: "", qty: 0, unit: "Stk.", price: Number(e.product.price) || 0, total: 0 };
  });
  const all = [...rows, ...zeroed];
  return (
    <section className="grid gap-1" data-testid="hl-ledger">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="m-0 text-[1.05rem] font-semibold">Positionen — {c.name}</h3>
        <span className="text-[0.9rem] text-muted-foreground" data-part="count">{rows.length} Position{rows.length === 1 ? "" : "en"}</span>
      </div>
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[520px] border-collapse text-[0.95rem]">
          <thead><tr className="text-left text-[0.85rem] text-muted-foreground"><th className="py-1 font-semibold">Position</th><th className="py-1 text-right font-semibold">Menge</th><Internal><th className="py-1 text-right font-semibold">Einzelpreis</th><th className="py-1 text-right font-semibold">Summe</th></Internal><th><span className="sr-only">Entfernen</span></th></tr></thead>
          <tbody>
            {all.length ? all.map((r) => {
              const owned = r.kind !== "sonder" && d.owned.has(r.key), typed = owned && ov[r.key] != null, from = d.qty[r.key] ?? 0;
              return (
                <tr key={`${r.kind}:${r.key}`} className={cn("border-t border-border", r.qty === 0 && "text-muted-foreground")} data-testid="hl-line" data-kind={r.kind} data-key={r.key} data-plan={owned ? (typed ? "override" : "derived") : undefined}>
                  <td className="py-0.5"><div className="font-semibold" data-part="name">{r.name}</div>{r.sub ? <div className="text-[0.85rem] text-muted-foreground" data-part="sub">{r.sub}</div> : null}</td>
                  <td className="py-0.5 text-right">
                    <span className="inline-flex items-center gap-1">
                      {typed ? <button type="button" className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-lg border-0 bg-transparent px-1 text-[0.85rem] text-[var(--primary-text)] underline" aria-label={`${r.name}: zurück auf ${fmt(from)} aus der Zeichnung`} onClick={() => onActive(cat, (x) => resetQty(x, r.key))}><RotateCcw aria-hidden className="size-3.5" />aus Zeichnung: {fmt(from)}</button> : null}
                      <Commit aria-label={`Menge ${r.name}`} type="number" min={0} step={r.kind === "tube" ? 0.1 : 1} value={String(r.qty)} onCommit={(v) => onActive(cat, (x) => setQtyPlanned(x, cat, r.kind, r.key, v))} className={cn(INPUT, "w-20 text-right")} />
                      <span data-part="unit">{r.unit}</span>
                    </span>
                  </td>
                  <Internal><td className="py-0.5 text-right tabular-nums" data-part="price">{money(r.price)}</td><td className="py-0.5 text-right tabular-nums" data-part="total">{money(r.total)}</td></Internal>
                  <td className="py-0.5">{r.qty > 0 ? <button type="button" className={ICON_BTN} aria-label={`${r.name} entfernen`} onClick={() => onActive(cat, (x) => removeLinePlanned(x, cat, r.kind, r.key))}><X aria-hidden /></button> : null}</td>
                </tr>
              );
            }) : <tr><td colSpan={5} className="py-2 text-muted-foreground">Noch keine Auswahl getroffen.</td></tr>}
          </tbody>
          <Internal><tfoot><tr className="border-t-2 border-border"><td colSpan={3} className="py-1.5 text-right font-semibold">Gesamt (netto, EK)</td><td className="py-1.5 text-right font-bold tabular-nums" data-testid="hl-ledger-total">{money(ledgerTotal(rows))}</td><td /></tr></tfoot></Internal>
        </table>
      </div>
    </section>
  );
}
