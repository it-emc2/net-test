// The internal calculation of a BU-like offer from its FROZEN pricing, split exactly as the
// Kalkulation page „Selbstzahler – Arbeitskostenanteil“ (documents/ported/kalkulation.ts, route
// /pdf-v2). That file is a verbatim port of the old app and stays untouched; the rule is mirrored
// here and a test compares both on the golden cases:
//   Lohn (labour)     = the Pos. 001 service lines classified "Lohn" by classifyCostType:
//                       key "facharbeiter" / "reisezeit", or a label containing
//                       „facharbeiter“, „reisezeit“ or „anfahrt“
//   Lohn Anfahrt      = Σ timeBreakdown.employees[].travelCost
//   Lohn vor Ort      = Lohn − Lohn Anfahrt
//   Nebenleistungen   = Σ all Pos. 001 service lines − Lohn (vehicle, machines, Beräumung, km …)
//   Material inkl. Aufschlag = materialsDisplayUI.sum (without optional products) + markup
//   Bonus / Gratis    = bonusGross;  Nettobetrag = netAfterRabatt_and_Bonus
// Labour amounts are BILLING rates of the offer (Verrechnungssätze), not wage cost.
// A snapshot without `timeBreakdown` (offers priced before 2026-08) gets `employees: null`
// (reason not_stored) — the Kalkulation backfills it with TODAY's rates, this API does not.
import { num, toCents, type NullReason } from "./cents.js";

const r2 = (n: number) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** kalkulation.ts classifyCostType (verbatim rule) */
export function isLohnLine(line: any): boolean {
  const label = String(line?.label || "").toLowerCase();
  const key = String(line?.key || "").toLowerCase();
  return key === "facharbeiter" || key === "reisezeit" || /facharbeiter|reisezeit|anfahrt/.test(label);
}

/** kalkulation.ts buildCostLinesFromServices: the amount a service line counts with (lines without a label are skipped) */
function costLineTotal(s: any, laborRate: number): number | null {
  const label = String(s?.label || s?.name || "").replace(/^\s*-\s*/g, "").replace(/^\s*[•·]\s*/g, "").trim();
  if (!label) return null;
  if (Number.isFinite(Number(s.amount)) && s.amount !== undefined) return Number(s.amount);
  const isFacharbeiter = String(s.key || "").toLowerCase() === "facharbeiter" || /facharbeiter/i.test(label);
  const ekUnit = isFacharbeiter ? Number(laborRate || 0) : Number(s.unitPrice ?? s.amount ?? 0);
  return r2((Number(s.qty ?? 1) || 0) * (Number(ekUnit) || 0));
}

const ANCILLARY: Record<string, string> = { fahrzeug: "vehicle", werkzeuge: "machines_tools", beraeumung: "site_clearance", kilometer: "km" };

export function calculationOf(pricing: any, payload: any) {
  const p = pricing ?? {};
  const services = p.services ?? {};
  const lines: any[] = Array.isArray(services.lines) ? services.lines : [];
  const laborRate = Number(services.laborRate || 0);
  let lohn = 0, pos001Rows = 0;
  for (const l of lines) {
    if (!l) continue;
    const t = costLineTotal(l, laborRate);
    if (t === null) continue;
    pos001Rows += t;
    if (isLohnLine(l)) lohn += t;
  }
  lohn = r2(lohn); pos001Rows = r2(pos001Rows);

  const tb = services.timeBreakdown;
  const employeesNull: NullReason | null = tb && Array.isArray(tb.employees) ? null : { reason: "not_stored", detail: "the frozen pricing has no timeBreakdown (priced before 2026-08); today's rates are not used" };
  const employees = employeesNull ? null : (tb.employees as any[]).map((e) => ({
    label: String(e.label || ""),
    hours_on_site: num(e.onSiteHours), hours_travel: num(e.travelHours), hours_total: num(e.totalHours),
    rate_on_site_net_cents: toCents(e.onSiteRate), rate_travel_net_cents: toCents(e.travelRate),
    on_site_net_cents: toCents(e.onSiteCost), travel_net_cents: toCents(e.travelCost), total_net_cents: toCents(e.totalCost),
  }));
  const travel = employeesNull ? null : r2((tb.employees as any[]).reduce((a, e) => a + (Number(e.travelCost) || 0), 0));

  // ancillary lines by the engine's key; null when the snapshot has no line with that key
  const ancillary: Record<string, number | null> = { vehicle: null, machines_tools: null, site_clearance: null, km: null };
  for (const l of lines) {
    const k = ANCILLARY[String(l?.key || "")];
    if (k) ancillary[k] = (ancillary[k] ?? 0) + (toCents(l.amount) ?? 0);
  }

  const matUi = p.materialsDisplayUI?.sum, markup = p.markup;
  const taxRate = Number(p.taxRate ?? 0.19);
  const isSZ = String(payload?.Kundendaten?.payer || "") === "Selbstzahler";
  return {
    basis_note: "Labour amounts are billing rates of the offer (Verrechnungssätze), not wage cost.",
    page_shown_for_selbstzahler: isSZ,
    hours: tb ? { on_site_total: num(tb.workHoursOverall), travel_total: num(tb.travelHoursOverall), total: num(tb.totalHoursOverall) } : null,
    employees,
    ...(employeesNull ? { employees_null_reason: employeesNull } : {}),
    labour: {
      total_net_cents: toCents(lohn),
      on_site_net_cents: travel === null ? null : toCents(r2(lohn - travel)),
      travel_net_cents: travel === null ? null : toCents(travel),
      total_gross_cents: toCents(r2(lohn * (1 + taxRate))),
      ...(travel === null ? { split_null_reason: { reason: "not_stored", detail: "on-site / travel split needs timeBreakdown" } } : {}),
    },
    ancillary: {
      vehicle_net_cents: ancillary.vehicle, machines_tools_net_cents: ancillary.machines_tools,
      site_clearance_net_cents: ancillary.site_clearance, km_net_cents: ancillary.km,
      // „Fahrzeug, Maschinen, Beräumung, Kilometer (Nebenleistungen)“ of the page: Pos. 001 lines − Lohn
      total_net_cents: toCents(r2(pos001Rows - lohn)),
    },
    position_001_net_cents: toCents(services.sum),
    position_001_lines_net_cents: toCents(pos001Rows),
    material: {
      net_cents: toCents(matUi),
      optional_products_net_cents: toCents(p.optionalDisplayUI?.sum),
      markup_rate: num(p.markupPct),
      markup_base_net_cents: toCents(p.markupBase),
      markup_net_cents: toCents(markup),
      incl_markup_net_cents: matUi == null || markup == null ? null : toCents(r2(Number(matUi) + Number(markup))),
    },
    rabatt_net_cents: toCents(p.rabattAmount),
    bonus_gratis_net_cents: toCents(p.bonusGross),
    net_cents: toCents(p.netAfterRabatt_and_Bonus),
  };
}
