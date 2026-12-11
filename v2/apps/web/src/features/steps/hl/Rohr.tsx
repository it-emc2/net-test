// Handlauf, step "Handläufe": the tube (family chips, the picks — folded once one is picked), inside
// the finish of all fittings, outside with a drawing the Wandhalter and Stützen types (as chips).
import { useState } from "react";
import { imageFor, keyOf, money, productVariant, tubeNote, type Catalog, type Entry } from "./catalog.js";
import { OUTSIDE } from "./plan/assumptions.js";
import { pickTubePlanned } from "./plan/edit.js";
import { availableFinishes, pickFinish, SONDER_TAB, tubeEntries, tubeTabs, type Config } from "./rules.js";
import { onActive } from "./state.js";
import { CONTROL_ROW, Chip, Chips, HINT, Labelled, Pick, TEXT_BTN, type ChipOption } from "./ui.js";

/** the short chip text of the outside bracket and post types (the full name is in the position list) */
const SHORT: Record<string, string> = {
  FF_H07: "6 cm (Standard)", FF_E27: "7,5 cm", FF_E28: "10 cm", FF_E29: "12,5 cm", FF_E30: "15 cm",
  FF_E05: "Boden", FF_E01: "Beton 120 cm", FF_E02: "Beton 150 cm", FF_E11: "seitlich 20 mm", FF_E12: "seitlich 40 mm",
};

/** the internal advice of tube decors (e.g. Aluminiumoptik, U-177): shown here only, never stored or printed */
function TubeNotes({ entries }: { entries: readonly Entry[] }) {
  const notes = entries.filter((e) => tubeNote(e.product));
  if (!notes.length) return null;
  return <>{notes.map((e) => <p key={keyOf(e)} className={HINT} data-testid="hl-tube-note"><strong>{e.label || productVariant(e.product)}:</strong> {tubeNote(e.product)}</p>)}</>;
}

function TypeChips({ c, cat, which }: { c: Config; cat: Catalog; which: "bracket" | "post" }) {
  const ids = which === "bracket" ? OUTSIDE.brackets : OUTSIDE.posts;
  const opts = ids.flatMap((id): ChipOption<string>[] => { const e = cat.entries.find((x) => x.product?.productId === id); return e ? [[id, SHORT[id] ?? productVariant(e.product)]] : []; });
  const value = c.plan![which] || (which === "bracket" ? OUTSIDE.defaultBracket : OUTSIDE.defaultPost);
  const label = which === "bracket" ? "Wandhalter · Abstand bis Handlaufmitte" : "Stützen";
  return (
    <Labelled label={label}>
      <Chips label={`${which === "bracket" ? "Wandhalter" : "Stützen"}-Typ`} value={value} options={opts} onChange={(v) => onActive(cat, (x) => (x.plan ? { ...x, plan: { ...x.plan, [which]: v } } : x))} />
    </Labelled>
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
    <section className="grid gap-3" data-testid="hl-rohr" aria-label="Rohr">
      {folded ? (
        <Labelled label="Rohr">
          <div className="flex flex-wrap items-center gap-2">
            <Pick testid="hl-tube" selected img={imageFor(picked)} name={picked.label || productVariant(picked.product)} meta={`${picked.product.productId || ""} · ${money(picked.product.price)}/Meter`} onClick={() => setUnfold(true)} />
            <button type="button" className={TEXT_BTN} onClick={() => setUnfold(true)}>ändern</button>
          </div>
          <TubeNotes entries={[picked]} />
        </Labelled>
      ) : (
        <>
          <Labelled label="Rohr">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Material">
              {groups.map((fam) => <Chip key={fam} on={fam === tab} onClick={() => onActive(cat, (x) => ({ ...x, tubeTab: fam }))}>{fam}</Chip>)}
            </div>
          </Labelled>
          {tab !== SONDER_TAB ? (
            <>
              <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                {tubeEntries(cat, c.area, tab).map((e) => { const k = keyOf(e); return <Pick key={k} testid="hl-tube" selected={c.tubes[k] != null} img={imageFor(e)} name={e.label || productVariant(e.product)} meta={`${e.product.productId || ""} · ${money(e.product.price)}/Meter`} onClick={() => pick(k)} />; })}
              </div>
              <TubeNotes entries={tubeEntries(cat, c.area, tab)} />
            </>
          ) : <p className={HINT}>Keine Rohre für diesen Bereich verfügbar.</p>}
        </>
      )}
      {c.area === "inside" ? (
        <Labelled label="Oberfläche der Beschläge">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Oberfläche">
            {availableFinishes(cat).map((f) => <Chip key={f} on={c.finish === f} onClick={() => onActive(cat, (x) => pickFinish(x, f))}>{f}</Chip>)}
          </div>
        </Labelled>
      ) : c.plan ? (
        <div className={CONTROL_ROW}><TypeChips c={c} cat={cat} which="bracket" /><TypeChips c={c} cat={cat} which="post" /></div>
      ) : null}
    </section>
  );
}
