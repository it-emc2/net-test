// Handlauf, step "Handläufe": the configurations as a row of tabs (name, complete dot, „Innen · links ·
// 5,10 m“), „+“ to add one; for the active one the name field, „Duplizieren“, „Gegenseite“ (the rail on
// the other side of the same stairs) and „Entfernen“ (asked first). One rail = one configuration.
import { Copy, FlipHorizontal2, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button, cn } from "../../../shared/ui/index.js";
import type { Catalog } from "./catalog.js";
import { copyActive, isComplete, newConfig, tabSummary, type Work } from "./rules.js";
import { change, onActive } from "./state.js";
import { Commit, ICON_BTN, INPUT, TEXT_BTN } from "./ui.js";

export function ConfigTabs({ w, cat }: { w: Work; cat: Catalog }) {
  const [ask, setAsk] = useState(false);
  const active = w.configs.find((c) => c.id === w.activeId) ?? w.configs[0]!;
  const complete = isComplete(active);
  const remove = () => { setAsk(false); change(cat, (x) => { const configs = x.configs.filter((c) => c.id !== active.id); return { ...x, configs, activeId: configs[0]!.id }; }); };
  return (
    <div className="grid gap-2" data-testid="hl-configs">
      <div role="tablist" aria-label="Konfigurationen" className="flex flex-wrap items-center gap-1.5">
        {w.configs.map((c) => (
          <button key={c.id} type="button" role="tab" aria-selected={c.id === active.id} data-testid="hl-config-tab"
            onClick={() => { setAsk(false); change(cat, (x) => ({ ...x, activeId: c.id })); }}
            className={cn("inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border-2 px-3 text-[0.95rem] font-semibold", c.id === active.id ? "border-primary bg-accent-weak" : "border-control bg-card")}>
            <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full", isComplete(c) ? "bg-success" : "border-2 border-warning-strong")} />
            <span data-part="name">{c.name}</span>
            {tabSummary(c) ? <span className="font-normal text-muted-foreground" data-part="summary">{tabSummary(c)}</span> : null}
          </button>
        ))}
        <button type="button" className={ICON_BTN} aria-label="Weitere Konfiguration"
          onClick={() => change(cat, (x) => { const n = x.counter + 1, c = newConfig(n); return { configs: [...x.configs, c], activeId: c.id, counter: n }; })}><Plus aria-hidden /></button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Commit aria-label="Name der Konfiguration" placeholder="Name der Konfiguration" value={active.name} onCommit={(v) => onActive(cat, (x) => ({ ...x, name: v.trim() || x.name }))} className={cn(INPUT, "max-w-xs flex-1 font-semibold")} />
        <span data-testid="hl-status" className={cn("rounded-full px-2.5 py-0.5 text-[0.85rem] font-semibold", complete ? "bg-success-weak text-success-strong" : "bg-warning-weak text-warning-strong")}>{complete ? "Vollständig" : "Unvollständig"}</span>
        <button type="button" className={TEXT_BTN} onClick={() => { setAsk(false); change(cat, (x) => copyActive(x, false)); }}><Copy aria-hidden />Duplizieren</button>
        {active.plan ? <button type="button" className={TEXT_BTN} title="Handlauf auf der anderen Seite derselben Treppe" onClick={() => { setAsk(false); change(cat, (x) => copyActive(x, true)); }}><FlipHorizontal2 aria-hidden />Gegenseite</button> : null}
        <button type="button" className={ICON_BTN} aria-label={`„${active.name}“ entfernen`} disabled={w.configs.length <= 1} onClick={() => setAsk(true)}><Trash2 aria-hidden /></button>
      </div>
      {ask ? (
        <div role="alertdialog" aria-labelledby="hl-ask-title" className="grid gap-2 rounded-lg border-2 border-destructive p-3">
          <strong id="hl-ask-title">Konfiguration entfernen?</strong>
          <p className="m-0">„{active.name}“ und alle Auswahlen darin werden entfernt.</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={remove}>Ja, entfernen</Button>
            <Button variant="outline" onClick={() => setAsk(false)}>Nein, behalten</Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
