// Handlauf, step "Handläufe": the position list of the active configuration, one compact card per
// position: picture, name, id · finish or family (· unit price, internal), the quantity as a
// stepper that can also be typed, the line total. A typed or stepped quantity of a line the
// drawing places is kept as override and shows „aus Zeichnung: n“ to go back (a line removed that
// way stays with 0 until it is reset).
import { RotateCcw, X } from "lucide-react";
import { Stepper, cn } from "../../../shared/ui/index.js";
import { Internal } from "../../../shared/ui/internal.js";
import { imageFor, money, productVariant, type Catalog } from "./catalog.js";
import { formatDecimal } from "./decimal.js";
import { removeLinePlanned, resetQty, setQtyPlanned } from "./plan/edit.js";
import { derive } from "./plan/parts.js";
import { ledgerTotal, rowsOf, type Config, type Row } from "./rules.js";
import { onActive } from "./state.js";
import { DecimalField, ICON_BTN, ProductImage } from "./ui.js";

/** the picture of a position: 72 px square, the whole product visible; the placeholder icon scaled to match */
export const LINE_IMG = "photo-plate size-18 rounded-lg [&_svg]:size-8";

/** one step of the quantity stepper: a tenth of a metre for the tube, one piece otherwise */
export const qtyStep = (r: Pick<Row, "kind">) => (r.kind === "tube" ? 0.1 : 1);
/** the quantity after one step (never below one step; rounded to the step) */
export const steppedQty = (r: Pick<Row, "kind" | "qty">, dir: 1 | -1) => {
  const s = qtyStep(r), v = Math.round((r.qty + dir * s) / s) * s;
  return Math.max(s, Math.round(v * 10) / 10);
};

/** picture and second line of a position: catalog picture, id · finish (fittings) or family (tube) */
function look(r: Row, cat: Catalog): { img: string | undefined; meta: string } {
  if (r.kind === "sonder") return { img: undefined, meta: [r.sub, "Sonderprodukt"].filter(Boolean).join(" · ") };
  const e = cat.byKey.get(r.key);
  if (!e) return { img: undefined, meta: r.sub };
  const id = e.product.productId || "", more = r.kind === "tube" ? e.family : r.sub;
  return { img: imageFor(e), meta: [id, more].filter(Boolean).join(" · ") };
}

function Line({ r, cat, owned, typed, from }: { r: Row; cat: Catalog; owned: boolean; typed: boolean; from: number }) {
  const { img, meta } = look(r, cat);
  const set = (raw: string) => onActive(cat, (x) => setQtyPlanned(x, cat, r.kind, r.key, raw));
  return (
    <li data-testid="hl-line" data-kind={r.kind} data-key={r.key} data-plan={owned ? (typed ? "override" : "derived") : undefined}
      className={cn("grid grid-cols-[4.5rem_minmax(0,1fr)_auto_auto] items-center gap-x-3 gap-y-1 rounded-lg border-2 border-border bg-card px-2 py-1.5", r.qty === 0 && "text-muted-foreground")}>
      <ProductImage src={img} className={LINE_IMG} />
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <div className="font-semibold leading-snug" data-part="name">{r.name}</div>
        <div className="text-[0.85rem] text-muted-foreground" data-part="sub">{meta}<Internal> · <span data-part="price">{money(r.price)}/{r.unit}</span></Internal></div>
        {typed ? (
          <button type="button" className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[0.85rem] text-[var(--primary-text)] underline"
            aria-label={`${r.name}: zurück auf ${formatDecimal(from)} aus der Zeichnung`} onClick={() => onActive(cat, (x) => resetQty(x, r.key))}>
            <RotateCcw aria-hidden className="size-3.5" />aus Zeichnung: {formatDecimal(from)}
          </button>
        ) : null}
      </div>
      <div className="flex items-center gap-1.5">
        <Stepper size="compact" label={`Menge ${r.name}`} words={["weniger", "mehr"]} value={formatDecimal(r.qty)}
          canDown={r.qty > qtyStep(r)} canUp onStep={(d) => set(String(steppedQty(r, d)))}>
          <DecimalField label={`Menge ${r.name}`} value={formatDecimal(r.qty)} onCommit={set} className="w-14" />
        </Stepper>
        <span className="w-8 text-[0.9rem]" data-part="unit">{r.unit}</span>
      </div>
      <div className="flex items-center justify-end gap-1">
        <Internal><span className="min-w-[5.5rem] text-right font-semibold tabular-nums" data-part="total">{money(r.total)}</span></Internal>
        {r.qty > 0 ? <button type="button" className={ICON_BTN} aria-label={`${r.name} entfernen`} onClick={() => onActive(cat, (x) => removeLinePlanned(x, cat, r.kind, r.key))}><X aria-hidden /></button> : <span className="size-10" />}
      </div>
    </li>
  );
}

export function Ledger({ c, cat }: { c: Config; cat: Catalog }) {
  const rows = rowsOf(c, cat), d = derive(c, cat), ov = c.plan?.override ?? {};
  // lines the drawing places but the user set to 0: kept visible so they can be reset
  const zeroed: Row[] = Object.keys(ov).filter((k) => ov[k] === 0 && d.owned.has(k) && (d.qty[k] ?? 0) > 0 && cat.byKey.has(k)).map((k) => {
    const e = cat.byKey.get(k)!;
    return { kind: "fit", key: k, name: e.label || productVariant(e.product), sub: "", qty: 0, unit: "Stk.", price: Number(e.product.price) || 0, total: 0 };
  });
  const all = [...rows, ...zeroed];
  return (
    <section className="grid gap-1.5" data-testid="hl-ledger" aria-labelledby="hl-ledger-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="hl-ledger-title" className="m-0 text-[1.05rem] font-semibold">Positionen — {c.name}</h3>
        <span className="text-[0.9rem] text-muted-foreground" data-part="count">{rows.length} Position{rows.length === 1 ? "" : "en"}</span>
      </div>
      {all.length ? (
        <ul className="m-0 grid list-none gap-1.5 p-0">
          {all.map((r) => {
            const owned = r.kind !== "sonder" && d.owned.has(r.key);
            return <Line key={`${r.kind}:${r.key}`} r={r} cat={cat} owned={owned} typed={owned && ov[r.key] != null} from={d.qty[r.key] ?? 0} />;
          })}
        </ul>
      ) : <p className="m-0 py-2 text-muted-foreground">Noch keine Auswahl getroffen.</p>}
      <Internal>
        <div className="flex items-baseline justify-end gap-3 border-0 border-t-2 border-border pt-1.5 pr-[2.75rem]">
          <span className="font-semibold">Gesamt (netto, EK)</span>
          <span className="font-bold tabular-nums" data-testid="hl-ledger-total">{money(ledgerTotal(rows))}</span>
        </div>
      </Internal>
    </section>
  );
}
