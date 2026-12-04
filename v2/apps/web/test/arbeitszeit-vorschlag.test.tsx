// Arbeitszeit: the automatic suggestion (table + „Vorschlag übernehmen“) and the cost overview,
// as today's page shows them (src/public/script.js renderArbeitszeitSuggestion,
// applyArbeitszeitSuggestion, renderTravelCostDebug).
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { suggestion } from "../src/features/steps/arbeiten/rules.js";
import { BWT_RATES_DEFAULT, bwtRatesOf, costOverview } from "../src/features/steps/arbeitszeit/cost-rules.js";
import { derived } from "../src/features/steps/arbeitszeit/rules.js";
import { NO_SUGGESTION, applySuggestion, liveSuggestion, suggestionTable } from "../src/features/steps/arbeitszeit/suggestion-rules.js";
import { BASE, fakeServer, renderApp } from "./helpers.js";

let n = 0;
const nextKey = () => `t-0123456789abcdef0123456${n++}`; // a fresh offer per test
const offer = () => useOfferStore.getState().offer as Record<string, any>;
const DW = { workTasks: ["remove_tub", "install_tray"], addFlooring: true, floorArea: "12,5" };
const OPT = { "optGrab[]": ["opt_CLPESG30"], qty_CLPESG30: 2 };
const sample = () => liveSuggestion({ duschwanne: DW, optional: OPT, pricingRules: {}, Arbeitszeit: {} });

describe("suggestion — rules", () => {
  it("one row per work item: Arbeit, Menge, Dauer (minutes × quantity)", () => {
    expect(suggestionTable(sample())).toEqual({
      rows: [
        { key: "remove_tub", label: "Badewanne entfernen", qty: "1", duration: "00:45", missing: false },
        { key: "install_tray", label: "Duschwanne installieren", qty: "1", duration: "01:15", missing: false },
        { key: "flooring", label: "Fußboden individuell", qty: "12,5", duration: "01:40", missing: false },
        { key: "opt_CLPESG30", label: "Haltegriff CLPESG30", qty: "2", duration: "01:00", missing: false },
      ],
      total: "04:40",
    });
  });

  it("the rows add up to the total of the Arbeiten step's calculation", () => {
    for (const dw of [DW, { workTasks: ["remove_sink", "install_toilet"] }, { addFlooring: true, floorArea: "7,37" }, { addFlooring: true }]) {
      const fields = suggestion(dw, { flooring_m2: 9 }, [], {}, OPT);
      expect(suggestionTable(fields).total).toBe(fields.autoSuggestedHoursHHMM);
    }
  });

  it("rounding: a fraction shows one decimal, the duration is rounded to whole minutes", () => {
    const t = suggestionTable(liveSuggestion({ duschwanne: { addFlooring: true, floorArea: "12.34" } }));
    expect(t.rows[0]).toMatchObject({ qty: "12,3", duration: "01:38" }); // 12,3 m² × 8 min = 98,4 min
    expect(t.total).toBe("01:38");
  });

  it("a task without a time says so and counts 0", () => {
    const fields = liveSuggestion({ duschwanne: { workTasks: ["remove_tub", "install_tray"] }, pricingRules: { azMinutes: { remove_tub: 0 } } });
    const t = suggestionTable(fields);
    expect(t.rows[0]).toMatchObject({ label: "Badewanne entfernen", duration: "Zeit fehlt", missing: true });
    expect(t.total).toBe("01:15");
  });

  it("no rows: nothing to show, nothing to take over", () => {
    const fields = liveSuggestion({});
    expect(suggestionTable(fields).rows).toEqual([]);
    expect(applySuggestion(fields)).toBeNull();
  });

  it("„Vorschlag übernehmen“ writes the sum as the ±-buttons write a time, marked automatic — over a typed value, as today", () => {
    const fields = sample();
    expect(applySuggestion({ ...fields, laborHoursHHMM: "9:00", laborHoursSource: "manual" })).toMatchObject({ laborHoursHHMM: "4:40", laborHoursSource: "auto", autoSuggestedHoursHHMM: "04:40", autoSuggestedTasks: fields.autoSuggestedTasks });
  });
});

const az = (labor: string, travel: string, extra: Record<string, unknown> = {}) => derived({ laborHoursHHMM: labor, travelTimeHHMM: travel, ...extra }, { type: "bu", payer: "Kassenkunde", postalCode: "" });

describe("cost overview — rules", () => {
  it("no times yet; no payer", () => {
    expect(costOverview("bu", {}, "Kassenkunde", {})).toEqual({ kind: "empty" });
    expect(costOverview("bu", az("7:00", "1:00"), "", {})).toEqual({ kind: "noPayer" });
    expect(costOverview("bwt", az("7:00", "1:00"), "", {}).kind).toBe("costs"); // Badewannentür has its own rate
  });

  it("Badumbau: driver + 2nd worker (7 h work, 1 h one way → 2 h travel)", () => {
    const v = costOverview("bu", az("7:00", "1:00", { travelSecondWorkerRate: 35 }), "Selbstzahler", {});
    expect(v).toEqual({
      kind: "costs",
      sections: [
        { title: "Zeiten", rows: [["Arbeitszeit", "7,00 h"], ["Reisezeit gesamt", "2,00 h"]] },
        { title: "Stundensätze", rows: [["Voller Satz / Fahrer", "69,50 €/h"], ["2. Mitarbeiter Reisezeit", "35,00 €/h"]] },
        { title: "Mitarbeiter 1 (Fahrer)", rows: [["Arbeitszeit", "486,50 €"], ["Reisezeit", "139,00 €"]], subtotal: "625,50 €" },
        { title: "Mitarbeiter 2", rows: [["Arbeitszeit", "486,50 €"], ["Reisezeit", "70,00 €"]], subtotal: "556,50 €" },
      ],
      total: "1182,00 €", // as today: no thousands separator
      note: "BU aktiv: Reisezeit wird hier separat mit Fahrer + 2. Mitarbeiter visualisiert.",
    });
  });

  it("an offer without a stored rate for the 2nd worker: 25 €/h; other types name themselves", () => {
    const v = costOverview("bl", { ArbeitHoursNumeric: 7, ReiseHoursNumeric: 2, totalHoursNumeric: 9 }, "Kassenkunde", {});
    expect(v.kind === "costs" && v.sections[3]!.rows[1]).toEqual(["Reisezeit", "50,00 €"]);
    expect(v.kind === "costs" && v.note).toBe("Aktives Angebot: BL. Standard für Alt-Angebote ohne gespeicherten Wert bleibt 25 €/h.");
  });

  it("Handläufe: one worker", () => {
    const v = costOverview("hl", az("7:00", "1:00"), "Kassenkunde", {});
    expect(v.kind === "costs" && [v.sections.map((s) => s.title), v.total, v.note]).toEqual([["Zeiten", "Stundensatz", "Mitarbeiter 1 (Fahrer)"], "625,50 €", "HL aktiv: 1 Facharbeiter, 69,50 €/h für Arbeitszeit und Reisezeit."]);
  });

  it("Badewannentür: free travel hours from the offer's snapshot (none → 2 h), per-day items from the settings", () => {
    const v = costOverview("bwt", az("7:00", "1:00"), "", { bwtTravelTimeFreeHours: 1 }, bwtRatesOf({ FAHRZEUGBEREITSTELLUNG: 90 }));
    expect(v.kind === "costs" && v.sections).toEqual([
      { title: "Zeiten", rows: [["Arbeitszeit", "7,00 h"], ["Reisezeit gesamt", "2,00 h"], ["davon abrechenbar (abzgl. 1,00 h frei)", "1,00 h"]] },
      { title: "Stundensatz", rows: [["1 Facharbeiter", "79,50 €/h"]] },
      { title: "Kosten", rows: [["Arbeitskosten", "556,50 €"], ["Reisezeit Fahrer (abrechenbar)", "79,50 €"], ["Fahrzeugbereitstellung (1,00 Stk)", "90,00 €"], ["Werkzeug (1,00 Stk)", "7,50 €"], ["Beräumung der Baustelle (1,00 Stk)", "4,50 €"]] },
    ]);
    expect(v.kind === "costs" && v.total).toBe("738,00 €");
    const old = costOverview("bwt", az("7:00", "1:00"), "", {}, BWT_RATES_DEFAULT);
    expect(old.kind === "costs" && old.sections[0]!.rows[2]).toEqual(["davon abrechenbar (abzgl. 2,00 h frei)", "0,00 h"]);
    expect(bwtRatesOf(undefined)).toEqual(BWT_RATES_DEFAULT);
  });
});

async function open(type: string) {
  fakeServer({ ...BASE, "POST /api/routing/suggest-distance": { body: { ok: false } } });
  renderApp(`/deal/${nextKey()}/${type}/Arbeitszeit`);
  await screen.findByRole("heading", { name: "Anfahrt" });
}

describe("Arbeitszeit page: suggestion and cost overview", () => {
  it("shows the rows, „Vorschlag übernehmen“ fills „Dauer vor Ort“, and nothing links to the old UI", async () => {
    await open("bu");
    expect(screen.getByText(NO_SUGGESTION)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Vorschlag übernehmen" })).toBeDisabled();

    useOfferStore.getState().patch("duschwanne" as never, DW as never);
    useOfferStore.getState().patch("optional" as never, OPT as never);
    useOfferStore.getState().patch("Kundendaten" as never, { payer: "Kassenkunde" } as never);
    const card = await screen.findByTestId("az-suggestion");
    const rows = within(card).getAllByTestId("az-suggestion-row").map((r) => [...r.querySelectorAll("td")].map((td) => td.textContent));
    expect(rows).toEqual([["Badewanne entfernen", "1", "00:45"], ["Duschwanne installieren", "1", "01:15"], ["Fußboden individuell", "12,5", "01:40"], ["Haltegriff CLPESG30", "2", "01:00"]]);
    expect(within(card).getByTestId("az-suggestion-total").textContent).toBe("04:40");

    const labor = screen.getByLabelText("Dauer vor Ort (HH:MM)", { exact: true }) as HTMLInputElement;
    await userEvent.type(labor, "900");
    const before = useOfferStore.getState().version;
    await userEvent.click(screen.getByRole("button", { name: "Vorschlag übernehmen" }));
    expect(useOfferStore.getState().version).toBe(before + 1); // one change of the offer
    expect(labor.value).toBe("4:40");
    expect(offer().Arbeitszeit).toMatchObject({ laborHoursHHMM: "4:40", laborHoursSource: "auto", ArbeitHoursNumeric: 4.67, autoSuggestedHoursHHMM: "04:40" });

    // the cost overview follows the times
    expect(screen.getByTestId("az-costs-total").textContent).toBe(`${(2 * 4.67 * 69.5).toFixed(2).replace(".", ",")} €`);

    // the step itself (the header's general menu entry „Zur bisherigen Ansicht“ is not part of it)
    const step = document.querySelector("main")!;
    expect(within(step).queryByText(/bisherigen Ansicht/)).toBeNull();
    expect([...step.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")).filter((h) => /^\/\?(entwurf|deal)=/.test(h ?? ""))).toEqual([]);
  });

  it("cost overview without times and without payer", async () => {
    await open("hms"); // a new offer starts with 7:00 on site
    const labor = screen.getByLabelText("Dauer vor Ort (HH:MM)", { exact: true });
    expect(screen.getByTestId("az-costs-total").textContent).toBe("973,00 €");
    await userEvent.clear(labor);
    expect(screen.getByTestId("az-costs").textContent).toContain("Noch keine Arbeitszeitdaten vorhanden.");
    useOfferStore.getState().patch("Kundendaten" as never, { payer: "" } as never);
    await userEvent.type(labor, "700");
    expect(screen.getByTestId("az-costs").textContent).toContain("Bitte zuerst Kassenkunde oder Selbstzahler auswählen");
  });

  it("Alltagshilfe has neither suggestion nor cost overview (as today)", async () => {
    await open("ah");
    expect(screen.queryByTestId("az-suggestion")).toBeNull();
    expect(screen.queryByTestId("az-costs")).toBeNull();
  });
});
