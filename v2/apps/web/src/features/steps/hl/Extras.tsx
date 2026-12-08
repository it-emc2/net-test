// Handlauf, step "Handläufe": folded „Weitere Beschläge“ (fittings picked by hand — with a drawing
// only those the drawing does not place, e.g. T-Bogen, Platten, Endkugel) and „Sonderprodukte“.
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "../../../shared/ui/index.js";
import { imageFor, keyOf, money, OUTSIDE_FINISH, type Catalog } from "./catalog.js";
import { derive } from "./plan/parts.js";
import { addSonder, fittingChoices, pickFitting, removeSonder, setSonder, validSonder, type Config, type SonderField } from "./rules.js";
import { onActive } from "./state.js";
import { str } from "./store.js";
import { BOX, Commit, HINT, ICON_BTN, INPUT, Pick, TEXT_BTN } from "./ui.js";

function Fold({ id, title, count, children }: { id: string; title: string; count: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section className={BOX} data-testid={id}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full cursor-pointer items-center gap-2 border-0 bg-transparent px-3 text-left font-semibold text-foreground">
        <span className="flex-1">{title}{count ? <span className="font-normal text-muted-foreground"> ({count})</span> : null}</span>
        <ChevronDown aria-hidden className={cn("size-5 transition-transform", open && "rotate-180")} />
      </button>
      {open ? <div className="grid gap-2 border-t-2 border-border p-3" data-part="body">{children}</div> : null}
    </section>
  );
}

function Fittings({ c, cat }: { c: Config; cat: Catalog }) {
  if (!c.area) return <p className={HINT}>Bitte zuerst den Bereich wählen.</p>;
  if (c.area === "inside" && !c.finish) return <p className={HINT}>Bitte zuerst oben eine Oberfläche auswählen.</p>;
  const owned = derive(c, cat).owned;
  const choices = fittingChoices(c, cat).filter(({ entry }) => !owned.has(keyOf(entry)));
  return (
    <>
      <p className={HINT}>{c.area === "outside" ? `Außen nur in ${OUTSIDE_FINISH}. ` : ""}{c.plan ? "Teile, die die Zeichnung nicht setzt. " : ""}Menge in der Positionsliste angeben.</p>
      {choices.length ? <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">{choices.map(({ label, entry }) => { const k = keyOf(entry); return <Pick key={k} testid="hl-fitting" selected={c.fittings[k] != null} img={imageFor(entry)} name={label} meta={`${entry.product.productId || ""} · ${money(entry.product.price)}`} onClick={() => onActive(cat, (x) => pickFitting(x, k))} />; })}</div>
        : <p className={HINT}>Keine weiteren Beschläge verfügbar.</p>}
    </>
  );
}

function Sonder({ c, cat }: { c: Config; cat: Catalog }) {
  const f = (i: number, field: SonderField) => (v: string) => onActive(cat, (x) => setSonder(x, i, field, v));
  return (
    <div className="grid gap-1.5" data-testid="hl-sonder">
      <p className={HINT}>Bezeichnung, Netto-Preis (EK) und Artikel-ID eingeben — Menge in der Positionsliste anpassen.</p>
      {c.sonderprodukte.map((s, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_4.5rem_auto] items-center gap-1.5 max-[600px]:grid-cols-2">
          <Commit aria-label="Bezeichnung" placeholder="Bezeichnung" value={str(s.name)} onCommit={f(i, "name")} className={INPUT} />
          <Commit aria-label="Preis netto" placeholder="Preis netto" inputMode="decimal" value={str(s.price)} onCommit={f(i, "price")} className={INPUT} />
          <Commit aria-label="Artikel-ID" placeholder="Artikel-ID" value={str(s.articleId)} onCommit={f(i, "articleId")} className={INPUT} />
          <Commit aria-label="Menge" type="text" inputMode="numeric" autoComplete="off" placeholder="1" value={String(Number(s.qty) > 0 ? s.qty : 1)} onCommit={f(i, "qty")} className={INPUT} />
          <button type="button" className={ICON_BTN} aria-label="Sonderprodukt entfernen" onClick={() => onActive(cat, (x) => removeSonder(x, i))}><Trash2 aria-hidden /></button>
        </div>
      ))}
      <div><button type="button" className={TEXT_BTN} onClick={() => onActive(cat, addSonder)}><Plus aria-hidden />Sonderprodukt hinzufügen</button></div>
    </div>
  );
}

export function Extras({ c, cat }: { c: Config; cat: Catalog }) {
  const owned = derive(c, cat).owned;
  const nFit = Object.keys(c.fittings).filter((k) => !owned.has(k)).length;
  return (
    <div className="grid gap-2">
      <Fold id="hl-extra-fittings" title="Weitere Beschläge" count={nFit}><Fittings c={c} cat={cat} /></Fold>
      <Fold id="hl-extra-sonder" title="Sonderprodukte" count={c.sonderprodukte.filter(validSonder).length}><Sonder c={c} cat={cat} /></Fold>
    </div>
  );
}
