// „Kostenübersicht“: what the entered times cost, per worker (closed by default, as today).
// Internal — hidden in the Kundenmodus.
import { useQuery } from "@tanstack/react-query";
import { call } from "../../../shared/api/index.js";
import { Card, CardTitle, TickRow } from "../../../shared/ui/index.js";
import { Internal } from "../../../shared/ui/internal.js";
import { useOfferStore, useOfferType } from "../../offer/index.js";
import { NO_DATA, bwtRatesOf, costOverview, type CostSection } from "./cost-rules.js";
import { isLegacyLimits, limitsPatch, limitsTaken, liveLimits } from "./freigrenzen-rules.js";

type Fields = Record<string, unknown>;
const useSection = (key: string) => useOfferStore((s) => ((s.offer ?? {}) as Record<string, unknown>)[key] as Fields | undefined);

/** Badewannentür only: the per-day rates and the free limits are business settings */
function useBwtConfig(on: boolean): unknown {
  const q = useQuery({ queryKey: ["public-config"], staleTime: 10 * 60_000, retry: false, enabled: on, queryFn: ({ signal }) => call("publicConfig", { signal }) });
  return q.data;
}

const TAKEN = "bwtLimitsTaken"; // scratch: ticked while open — the row stays after the snapshot is written

/** „Aktuelle Freigrenzen übernehmen“ — only an opened Badewannentür offer without the snapshot (freigrenzen-rules) */
function FreeLimitsRow({ pricingRules, config }: { pricingRules: Fields | undefined; config: unknown }) {
  // `dwLineDefaulted` marks an offer that was opened, not started (store.load)
  const shown = useOfferStore((s) => s.scratch.dwLineDefaulted === true && (s.scratch[TAKEN] === true || isLegacyLimits(pricingRules)));
  if (!shown) return null;
  const live = liveLimits(config);
  const change = (on: boolean) => {
    const store = useOfferStore.getState();
    store.remember(TAKEN, true);
    store.patchAll({ pricingRules: limitsPatch(on, live) });
  };
  return (
    <TickRow id="az-bwt-limits" data-testid="az-bwt-limits" checked={limitsTaken(pricingRules, live)} onChange={change} className="rounded-lg border-2 border-dashed border-border px-2">
      Aktuelle Freigrenzen übernehmen. Dieses Angebot wurde vor der Freigrenzen-Speicherung erstellt – es rechnet mit den historischen 200 km / 2 h, unabhängig von der aktuellen Admin-Einstellung.
    </TickRow>
  );
}

function Section({ s }: { s: CostSection }) {
  return (
    <div className="grid gap-1">
      <h3 className="m-0 text-[1rem] font-semibold">{s.title}</h3>
      <dl className="m-0 grid gap-1">
        {s.rows.map(([label, value]) => (
          <div key={label} className="flex flex-wrap justify-between gap-x-3"><dt className="text-muted-foreground">{label}</dt><dd className="m-0 font-semibold tabular-nums">{value}</dd></div>
        ))}
        {s.subtotal ? <div className="flex flex-wrap justify-between gap-x-3 border-t border-border pt-1"><dt>Zwischensumme</dt><dd className="m-0 font-semibold tabular-nums">{s.subtotal}</dd></div> : null}
      </dl>
    </div>
  );
}

function Body() {
  const type = useOfferType();
  const az = useSection("Arbeitszeit") ?? {};
  const payer = useSection("Kundendaten")?.payer;
  const pricingRules = useSection("pricingRules");
  const config = useBwtConfig(type === "bwt");
  const view = costOverview(type, az, payer, pricingRules, bwtRatesOf(config));
  if (view.kind === "empty") return <p className="m-0 text-muted-foreground">{NO_DATA}</p>;
  if (view.kind === "noPayer") return <p className="m-0">Bitte zuerst <strong>Kassenkunde</strong> oder <strong>Selbstzahler</strong> auswählen, damit der volle Stundensatz für den Fahrer berechnet werden kann.</p>;
  return (
    <div className="grid gap-4">
      {view.sections.map((s) => <Section key={s.title} s={s} />)}
      <div className="flex flex-wrap justify-between gap-x-3 border-t-2 border-border pt-2 text-[1.1rem]"><span className="font-semibold">Gesamtkosten aus Zeiten</span><strong className="tabular-nums" data-testid="az-costs-total">{view.total}</strong></div>
      <p className="m-0 text-[0.95rem] text-muted-foreground">{view.note}</p>
      {type === "bwt" ? <FreeLimitsRow pricingRules={pricingRules} config={config} /> : null}
    </div>
  );
}

export function CostOverview() {
  const type = useOfferType();
  return (
    <Internal notice testId="az-costs-hidden">
      <Card aria-labelledby="az-costs">
        <CardTitle id="az-costs">Kostenübersicht</CardTitle>
        <details data-testid="az-costs">
          <summary className="min-h-12 cursor-pointer py-2.5 text-muted-foreground">Reisezeit Kosten anzeigen ({String(type || "bu").toUpperCase()})</summary>
          <div className="mt-2"><Body /></div>
        </details>
      </Card>
    </Internal>
  );
}
