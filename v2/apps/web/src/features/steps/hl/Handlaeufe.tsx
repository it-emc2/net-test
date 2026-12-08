// Handlauf, step "Handläufe" (hlk): the card „Fotos“ (photos of the stairs, Fotos.tsx), then the
// Flexofit configurator with the Handlauf-Planer. One column:
// configurations as tabs, Bereich cards and hand side, the tube (and finish or bracket / post
// types), the drawing (sections, Anfang / Ende, side and top view, the tapped point), the position cards, folded
// „Weitere Beschläge“ / „Sonderprodukte“, the retired page's entries and notes & sketch.
// Rules: rules.ts (what is stored — unchanged), plan/ (the drawing and the parts it derives),
// catalog: catalog.ts, state: state.ts.
import { Card, CardTitle } from "../../../shared/ui/index.js";
import { ConfigTabs } from "./ConfigTabs.js";
import { Extras } from "./Extras.js";
import { Fotos } from "./Fotos.js";
import { Head } from "./Head.js";
import { Ledger } from "./Ledger.js";
import { LegacyData, Notes } from "./Notes.js";
import { PlanEditor } from "./plan/PlanEditor.js";
import { Rohr } from "./Rohr.js";
import { normTab } from "./rules.js";
import { useCatalog, useWork } from "./state.js";
import { HINT } from "./ui.js";

export function Handlaeufe() {
  const { cat, loading } = useCatalog();
  const w = useWork();
  const active = w.configs.find((c) => c.id === w.activeId) ?? w.configs[0]!;
  const c = normTab(active, cat);
  return (
    <>
      <Fotos />
      <Card aria-labelledby="hl-title" data-testid="hl-konfigurator">
        <CardTitle id="hl-title">Handläufe</CardTitle>
        <p className={HINT} data-part="hint">Den Handlauf in Abschnitten beschreiben — die Positionen ergeben sich aus der Zeichnung und fließen in die Preisberechnung ein.</p>
        {loading ? <p className={HINT} role="status">Produkte werden geladen …</p> : null}
        <div className="grid gap-3" data-testid="hl-panel">
          <ConfigTabs w={w} cat={cat} />
          <Head c={c} cat={cat} />
          <Rohr key={c.id} c={c} cat={cat} />
          <PlanEditor key={`plan-${c.id}`} c={c} cat={cat} all={w.configs} />
        </div>
        <Ledger c={active} cat={cat} />
        <Extras key={`x-${c.id}`} c={c} cat={cat} />
        <LegacyData />
        <Notes />
      </Card>
    </>
  );
}
