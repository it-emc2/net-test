// Arbeitszeit (ADR 026, phase 4). Rebuilt: the way to the customer (distance, route suggestion,
// nights away; Alltagshilfe: travel zone), time on site, travel time with the second worker's
// rate, and the extra work of a Badewannentür. The stored fields are exactly today's
// (test/arbeitszeit.test.tsx compares with what today's UI stores for the same inputs).
// The route is asked for by itself as soon as the address is known (auto-route.ts, U-011 B4).
// The automatic suggestion (built from the work items of the other steps, suggestion-rules.ts)
// and the cost overview (cost-rules.ts) are shown at the end, as today.
import { useMemo } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button, Card, CardTitle, Field, Input, Label, SelectField } from "../../../shared/ui/index.js";
import { useOfferField, useOfferStore, useOfferType } from "../../offer/index.js";
import { askRoute, useAutoRoute, writeArbeitszeit, type RouteHint } from "./auto-route.js";
import { CostOverview } from "./CostOverview.js";
import { SuggestionTable } from "./SuggestionTable.js";
import { applySuggestion, liveSuggestion } from "./suggestion-rules.js";
import {
  EMPTY_EXTRA, TOO_LONG, ZONE_BUTTONS, addMinutes, extraRows, fromSeconds, hoursText, leaveDuration,
  roundTripText, storedExtra, totalText, travelDaysText, travelTooLong, typeDuration, zoneText, type ExtraRow,
} from "./rules.js";

const AZ = "Arbeitszeit";
type Fields = Record<string, unknown>;
const write = writeArbeitszeit;
/** typing a duration: digits become H:MM; deleting is left alone so the field can be emptied */
const typed = (before: string, raw: string) => (raw.length < before.length && before.startsWith(raw) ? raw : typeDuration(raw));

function Duration({ id, label, field, manual }: { id: string; label: string; field: "laborHoursHHMM" | "travelTimeHHMM"; manual?: boolean }) {
  const value = useOfferField<string>(AZ, field) ?? "";
  const set = (text: string) => write(manual ? { [field]: text, laborHoursSource: "manual" } : { [field]: text });
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex flex-wrap items-center gap-2">
        {/* the width is on a wrapper: the input's own w-full must not be overridden (see cn) */}
        <div className="w-28 shrink-0"><Input id={id} inputMode="numeric" autoComplete="off" placeholder="HH:MM" value={value} onChange={(e) => set(typed(value, e.target.value))} onBlur={(e) => { const v = leaveDuration(e.target.value); if (v !== value) set(v); }} /></div>
        {/* four equal buttons that shrink with the screen (375 px: the row no longer pushes the page sideways) */}
        <div className="grid min-w-0 grid-cols-4 gap-2 max-[479px]:w-full" role="group" aria-label={`${label}: Schnellwahl`}>
          {[-15, -5, 5, 15].map((d) => (
            <Button key={d} variant="outline" className="min-w-12 !px-1 min-[480px]:!px-3" aria-label={`${label} ${d > 0 ? "plus" : "minus"} ${Math.abs(d)} Minuten`} onClick={() => set(addMinutes(value, d))}>{d > 0 ? `+${d}m` : `−${-d}m`}</Button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Way() {
  const type = useOfferType();
  const distance = useOfferField<string>(AZ, "distanceKm") ?? "";
  const nights = useOfferField<number>(AZ, "uebernachten") ?? 0;
  const travelDays = useOfferField<number>(AZ, "travelDays") ?? 0;
  const workDays = useOfferField<number>(AZ, "workDays") ?? 0;
  const travelTime = useOfferField<string>(AZ, "travelTimeHHMM") ?? "";
  const zone = useOfferField<number>(AZ, "ahTravelZone") ?? 0;
  const pressed = useOfferStore((s) => s.scratch.zonePressed as number | undefined);
  const hint = (useOfferStore((s) => s.scratch.routeHint) as RouteHint | undefined) ?? { text: "" };
  const ah = type === "ah";
  useAutoRoute(); // the way follows the address by itself; the button asks again
  const view = { distanceKm: distance, travelDays, workDays, uebernachten: nights };
  return (
    <Card aria-labelledby="az-way">
      <CardTitle id="az-way">Anfahrt</CardTitle>
      <div><Button variant="secondary" className="!whitespace-normal" onClick={() => { void askRoute(true); }}>Strecke aus Adresse vorschlagen</Button></div>
      {hint.text ? <p className="m-0 text-muted-foreground" role="status" data-testid="az-routing">{hint.text}{hint.basis ? <><br /><span className="text-[0.9rem]">{hint.basis}</span></> : null}</p> : null}
      {ah ? (
        <div className="grid gap-2">
          <p className="m-0 text-[0.95rem] text-muted-foreground">Funktioniert nicht? Reisezone manuell wählen (setzt die Reisezeit, Hinfahrt):</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Reisezone manuell wählen">
            {ZONE_BUTTONS.map((min, i) => (
              <Button key={min} id={`az-zone-${min}`} variant="outline" aria-pressed={pressed === min && travelTime === fromSeconds(min * 60)} className="aria-pressed:border-primary aria-pressed:bg-accent-weak"
                onClick={() => { useOfferStore.getState().remember("zonePressed", min); write({ travelTimeHHMM: fromSeconds(min * 60) }); }}>{`Zone ${i + 1} · ${min} Min`}</Button>
            ))}
          </div>
        </div>
      ) : null}
      <Field
        label="Wie viele Kilometer ist der Kunde von uns entfernt?" id="az-distance" type="number" min={0} step={0.1} inputMode="decimal" placeholder="z. B. 25 oder 25,5" required
        value={distance} onChange={(e) => write({ distanceKm: e.target.value.trim() })}
        hint="Kilometerpauschale, Hin- und Rückfahrt wird automatisch kalkuliert. Bitte nur die einfache Strecke (Hin-Fahrt) eintragen."
      />
      <p className="m-0" aria-live="polite"><strong data-testid="az-roundtrip">{roundTripText(view)}</strong><br /><span className="text-muted-foreground" data-testid="az-traveldays">{travelDaysText(view)}</span></p>
      {ah ? (
        <div className="rounded-lg border-2 border-border p-3">
          <p className="m-0">Reisezone (AH): <strong data-testid="az-zone">{zoneText(zone)}</strong></p>
          <p className="m-0 text-[0.9rem] text-muted-foreground">Wird aus der Reisezeit (Hinfahrt) berechnet und fließt in die AH-Kosten ein. Rückfahrt wird nicht berechnet.</p>
        </div>
      ) : (
        <Field label="Übernachten (Tage ohne Rückfahrt)" id="az-nights" type="number" min={0} step={1} inputMode="numeric" className="max-w-xs" value={String(nights)} onChange={(e) => write({ uebernachten: Number(e.target.value) || 0 })} />
      )}
    </Card>
  );
}

function OnSite({ suggested }: { suggested: number }) {
  const total = useOfferField<number>(AZ, "totalHoursNumeric") ?? 0;
  const workDays = useOfferField<number>(AZ, "workDays") ?? 0;
  const labor = useOfferField<string>(AZ, "laborHoursHHMM") ?? "";
  const travel = useOfferField<string>(AZ, "travelTimeHHMM") ?? "";
  return (
    <Card aria-labelledby="az-onsite">
      <CardTitle id="az-onsite">Arbeitszeit</CardTitle>
      <Duration id="az-labor" label="Dauer vor Ort (HH:MM)" field="laborHoursHHMM" manual />
      {suggested > 0 ? <p className="m-0 text-muted-foreground">Automatischer Vorschlag: {hoursText(suggested)}</p> : null}
      <p className="m-0" aria-live="polite" data-testid="az-total">
        {totalText({ totalHoursNumeric: total, workDays })}
        {travelTooLong({ laborHoursHHMM: labor, travelTimeHHMM: travel }) ? <span className="font-semibold text-destructive"> {TOO_LONG}</span> : null}
      </p>
    </Card>
  );
}

function Travel() {
  const rate = useOfferField<number>(AZ, "travelSecondWorkerRate") ?? 25; // an old offer without the value is priced at 25 €/h
  return (
    <Card aria-labelledby="az-travel-title">
      <CardTitle id="az-travel-title">Reisezeit</CardTitle>
      <div className="grid gap-3">
        <Duration id="az-travel" label="Reisezeit, nur Hin-Fahrt (HH:MM)" field="travelTimeHHMM" />
        <div className="max-w-sm"><SelectField label="2. Mitarbeiter bei Reisezeit" id="az-second" value={String(rate === 35 ? 35 : 25)} onChange={(v) => write({ travelSecondWorkerRate: Number(v) })} options={[{ value: "25", label: "25 €/h (alt)" }, { value: "35", label: "35 €/h (neu / Standard)" }]} /></div>
      </div>
      <details>
        <summary className="min-h-12 cursor-pointer py-2.5 text-muted-foreground">Hinweis anzeigen</summary>
        <p className="mb-0 mt-2 text-[0.95rem]"><strong>Hinweis für BU:</strong> Reisezeit wird separat gerechnet: Fahrer = voller Stundensatz, 2. Mitarbeiter = auswählbar 25 €/h oder 35 €/h. Für neue Angebote ist 35 €/h der Standard. Für alte Angebote bleibt ohne gespeicherten Wert automatisch 25 €/h erhalten.</p>
      </details>
    </Card>
  );
}

/** Badewannentür: rows of extra work (duration and task). */
function ExtraWork() {
  const stored = useOfferField(AZ, "extraTasks");
  const remembered = useOfferStore((s) => s.scratch.extraWorkRows);
  const rows = extraRows({ extraTasks: stored }, remembered);
  const set = (next: ExtraRow[]) => { useOfferStore.getState().remember("extraWorkRows", next); write(storedExtra(next)); };
  const edit = (i: number, change: Partial<ExtraRow>) => set(rows.map((r, j) => (j === i ? { ...r, ...change } : r)));
  return (
    <Card aria-labelledby="az-extra">
      <CardTitle id="az-extra">Extra Arbeitszeit</CardTitle>
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)_auto] items-end gap-2">
          <div className="grid gap-1.5">
            <Label htmlFor={`az-extra-d-${i}`}>Dauer (HH:MM)</Label>
            <Input id={`az-extra-d-${i}`} aria-label={`Dauer ${i + 1}`} inputMode="numeric" autoComplete="off" placeholder="z. B. 01:30" value={r.duration} onChange={(e) => edit(i, { duration: typed(r.duration, e.target.value) })} onBlur={(e) => { const v = leaveDuration(e.target.value); if (v !== r.duration) edit(i, { duration: v }); }} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`az-extra-t-${i}`}>Aufgabe / Tätigkeit</Label>
            <Input id={`az-extra-t-${i}`} aria-label={`Aufgabe ${i + 1}`} autoComplete="off" placeholder="z. B. Zusätzliche Anpassungsarbeiten" value={r.task} onChange={(e) => edit(i, { task: e.target.value })} />
          </div>
          <Button variant="ghost" size="icon" aria-label={`Extra-Arbeitszeit ${i + 1} entfernen`} onClick={() => set(rows.filter((_, j) => j !== i))}><Trash2 aria-hidden /></Button>
        </div>
      ))}
      <div><Button variant="outline" className="!whitespace-normal" onClick={() => set([...rows, EMPTY_EXTRA])}><Plus aria-hidden />Extra-Arbeitszeit hinzufügen</Button></div>
    </Card>
  );
}

/** the suggestion as today's page works it out when shown: from the offer as it is now */
const useSection = (key: string) => useOfferStore((s) => ((s.offer ?? {}) as Fields)[key]);
function useSuggestion(): Fields {
  const dw = useSection("duschwanne"), rules = useSection("pricingRules"), az = useSection(AZ), wv = useSection("wandverkleidung"), opt = useSection("optional");
  return useMemo(() => liveSuggestion({ duschwanne: dw, pricingRules: rules, Arbeitszeit: az, wandverkleidung: wv, optional: opt }), [dw, rules, az, wv, opt]);
}

export function Arbeitszeit() {
  const type = useOfferType();
  const suggestion = useSuggestion();
  const apply = () => { const fields = applySuggestion(suggestion); if (fields) write(fields); };
  if (type === "ah") return <Way />;
  return (
    <>
      <Way />
      <OnSite suggested={Number(suggestion.autoSuggestedHoursNumeric) || 0} />
      <Travel />
      {type === "bwt" ? <ExtraWork /> : null}
      <SuggestionTable suggestion={suggestion} onApply={apply} />
      <CostOverview />
    </>
  );
}
