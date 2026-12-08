// Handlauf-Planer · the bar under the drawings: the tapped point, what it is (Wandhalter / Stütze —
// Stütze only outside — or „löschen“) and the article it becomes, with its price (internal).
// „löschen“ stores the point as empty ("x"): it stays in the section (the count does not change and
// it is drawn as a dashed circle), but no part is placed for it.
import { Trash2 } from "lucide-react";
import { Internal } from "../../../../shared/ui/internal.js";
import { money, productVariant, type Catalog, type Entry } from "../catalog.js";
import type { Config } from "../rules.js";
import { Chip, LAB } from "../ui.js";
import { KIND_NAME, pointName, type PointKind } from "./model.js";
import { roles } from "./parts.js";

/** the choice for each kind of point; the empty point reads as the action that makes it */
export const KIND_CHOICE: Record<PointKind, string> = { w: KIND_NAME.w, s: KIND_NAME.s, x: "löschen" };

function article(c: Config, cat: Catalog, i: number, kind: PointKind): { name: string; price: number } | string {
  if (kind === "x") return "Kein Halter an diesem Punkt.";
  if (c.area === "inside" && !c.finish) return "Oberfläche wählen, dann wird der Wandhalter berechnet.";
  const r = roles(c, cat), slope = c.plan!.sections[i]!.slope;
  const parts = (kind === "w" ? [r.bracket] : [r.post, slope === "eben" ? r.rest : r.restStair, r.rosette]).filter((e): e is Entry => !!e);
  if (!parts.length) return "Artikel nicht im Katalog.";
  return { name: parts.map((e) => productVariant(e.product)).join(" + "), price: parts.reduce((a, e) => a + (Number(e.product.price) || 0), 0) };
}

export function PointBar({ c, cat, sel, onKind }: { c: Config; cat: Catalog; sel: [number, number] | null; onKind: (kind: PointKind) => void }) {
  const kind = sel ? c.plan?.sections[sel[0]]?.points[sel[1]] : undefined;
  if (!sel || !kind) return <p className={LAB + " m-0 min-h-10 py-2"} data-testid="hl-point-bar">Punkt in einer der Zeichnungen antippen, um Wandhalter{c.area === "outside" ? " oder Stütze" : ""} zu wählen oder den Halter zu löschen.</p>;
  const kinds: PointKind[] = c.area === "outside" ? ["w", "s", "x"] : ["w", "x"];
  const a = article(c, cat, sel[0], kind);
  return (
    <div className="flex min-h-10 flex-wrap items-center gap-x-5 gap-y-2" data-testid="hl-point-bar">
      <strong data-part="point">Punkt {pointName(sel[0], sel[1])}</strong>
      <span role="group" aria-label="Art des Punkts" className="inline-flex flex-wrap gap-1.5">
        {kinds.map((k) => <Chip key={k} on={kind === k} icon={k === "x" ? <Trash2 aria-hidden /> : undefined} onClick={() => onKind(k)}>{KIND_CHOICE[k]}</Chip>)}
      </span>
      {typeof a === "string" ? <span className={LAB}>{a}</span>
        : <span className={LAB} data-part="article">{a.name}<Internal> · {money(a.price)}</Internal></span>}
    </div>
  );
}
