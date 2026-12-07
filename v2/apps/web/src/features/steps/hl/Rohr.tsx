// Handlauf, step "Handläufe": the tube (family chips, the picks — folded once one is picked), inside
// the finish of all fittings, outside with a drawing the Wandhalter and Stützen types.
import { useState } from "react";
import { imageFor, keyOf, money, productVariant, type Catalog } from "./catalog.js";
import { OUTSIDE } from "./plan/assumptions.js";
import { pickTubePlanned } from "./plan/edit.js";
import { availableFinishes, pickFinish, SONDER_TAB, tubeEntries, tubeTabs, type Config } from "./rules.js";
import { onActive } from "./state.js";
import { Chip, HINT, LAB, Pick, Select, TEXT_BTN } from "./ui.js";

function TypeSelect({ c, cat, which }: { c: Config; cat: Catalog; which: "bracket" | "post" }) {
  const ids = which === "bracket" ? OUTSIDE.brackets : OUTSIDE.posts;
  const opts = ids.flatMap((id) => { const e = cat.entries.find((x) => x.product?.productId === id); return e ? [[id, `${productVariant(e.product)}`] as [string, string]] : []; });
  const value = c.plan![which] || (which === "bracket" ? OUTSIDE.defaultBracket : OUTSIDE.defaultPost);
  const label = which === "bracket" ? "Wandhalter" : "Stützen";
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <span className={LAB}>{label}</span>
      <Select label={`${label}-Typ`} value={value} options={opts} className="min-w-0 max-w-[18rem]" onChange={(v) => onActive(cat, (x) => (x.plan ? { ...x, plan: { ...x.plan, [which]: v } } : x))} />
    </span>
  );
}

export function Rohr({ c, cat }: { c: Config; cat: Catalog }) {
  const [unfold, setUnfold] = useState(false);
  if (!c.area) return <p className={HINT} data-testid="hl-rohr">Bitte zuerst den Bereich wählen.</p>;
  const groups = tubeTabs(cat, c.area);
  const tab = groups.includes(c.tubeTab) ? c.tubeTab : groups[0] ?? SONDER_TAB;
  const tubeKey = Object.keys(c.tubes)[0];
  const picked = tubeKey ? cat.byKey.get(tubeKey) : undefined;
  const folded = !!picked && !unfold;
  const pick = (k: string) => { onActive(cat, (x) => pickTubePlanned(x, k)); setUnfold(false); };
  return (
    <section className="grid gap-2" data-testid="hl-rohr" aria-label="Rohr">
      {folded ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className={LAB}>Rohr</span>
          <Pick testid="hl-tube" selected img={imageFor(picked)} name={picked.label || productVariant(picked.product)} meta={`${picked.product.productId || ""} · ${money(picked.product.price)}/Meter`} onClick={() => setUnfold(true)} />
          <button type="button" className={TEXT_BTN} onClick={() => setUnfold(true)}>ändern</button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Material">
            <span className={LAB + " mr-1"}>Rohr</span>
            {groups.map((fam) => <Chip key={fam} on={fam === tab} onClick={() => onActive(cat, (x) => ({ ...x, tubeTab: fam }))}>{fam}</Chip>)}
          </div>
          {tab !== SONDER_TAB ? (
            <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {tubeEntries(cat, c.area, tab).map((e) => { const k = keyOf(e); return <Pick key={k} testid="hl-tube" selected={c.tubes[k] != null} img={imageFor(e)} name={e.label || productVariant(e.product)} meta={`${e.product.productId || ""} · ${money(e.product.price)}/Meter`} onClick={() => pick(k)} />; })}
            </div>
          ) : <p className={HINT}>Keine Rohre für diesen Bereich verfügbar.</p>}
        </>
      )}
      {c.area === "inside" ? (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Oberfläche">
          <span className={LAB + " mr-1"}>Oberfläche</span>
          {availableFinishes(cat).map((f) => <Chip key={f} on={c.finish === f} onClick={() => onActive(cat, (x) => pickFinish(x, f))}>{f}</Chip>)}
        </div>
      ) : c.plan ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><TypeSelect c={c} cat={cat} which="bracket" /><TypeSelect c={c} cat={cat} which="post" /></div>
      ) : null}
    </section>
  );
}
