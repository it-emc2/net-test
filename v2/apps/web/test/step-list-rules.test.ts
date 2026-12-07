// Rules of the compact step list (features/offer/step-list/step-list-rules.ts).
import { describe, expect, it } from "vitest";
import { STEP_GROUPS, visibleSteps, type StepStatus } from "../src/features/offer/steps.js";
import {
  countsIn, groupCount, groupOpen, groupRows, groupTitle, offToggleLabel, rowNote, statusWords, stepBlocks, stepName,
 offShown } from "../src/features/offer/step-list/step-list-rules.js";

const done: StepStatus = { kind: "done" };
const open: StepStatus = { kind: "open" };
const off: StepStatus = { kind: "off" };
const none: StepStatus = { kind: "none" };

describe("counting", () => {
  it("done of the counted steps; off and none do not count", () => {
    const statuses = { A: done, B: open, C: off, D: none, E: { kind: "warn", reason: "x" } as StepStatus };
    expect(countsIn(statuses)).toEqual({ done: 1, total: 3 });
    expect(countsIn(statuses, ["A", "C"])).toEqual({ done: 1, total: 1 });
    expect(countsIn(statuses, ["Unknown"])).toEqual({ done: 0, total: 0 });
  });
  it("group header count, empty when nothing counts", () => {
    expect(groupCount({ A: done, B: open, C: off }, ["A", "B", "C"])).toBe("1 von 2");
    expect(groupCount({ A: none }, ["A"])).toBe("");
  });
});

describe("words", () => {
  it("the full status text stays for screen readers and tooltips", () => {
    expect(stepName("Fussboden", { kind: "warn", reason: "Bitte füllen Sie … aus: Fläche" })).toBe("Fußboden – Bitte füllen Sie … aus: Fläche");
    expect(stepName("Duschwanne", off)).toBe("Duschwanne – nicht gewählt");
    expect(stepName("Kosten", none)).toBe("Kosten");
    expect(statusWords(done)).toBe("erledigt");
    expect(statusWords(open)).toBe("offen");
  });
  it("only the Angebotscheck has a short note on the row", () => {
    expect(rowNote({ kind: "check", open: 3 })).toBe("3 offen");
    expect(rowNote({ kind: "warn", reason: "Vorname fehlt" })).toBe("");
  });
});

describe("blocks", () => {
  it("Badumbau: groups sit at their first step, steps outside a group stay plain", () => {
    const blocks = stepBlocks(visibleSteps("bu"), STEP_GROUPS.bu!);
    const shape = blocks.map((b) => (b.kind === "step" ? b.step : `[${groupTitle(b.group)}: ${b.steps.join(",")}]`));
    expect(shape).toEqual([
      "Kundendaten",
      "[I · Auszuführende Arbeiten: Arbeiten]",
      "[II · Material für Badumbau: Duschwanne,Fussboden,Wandverkleidung,DuschabtrennungNeu,Duschvorhang]",
      "Optional", "Arbeitszeit", "Rabatt", "Kosten", "Kassenantrag",
      "[Zusammenfassung: Angebotscheck,Zusammenfassung,Checkliste]",
      "referenzVorher", "referenzNachher",
    ]);
  });
  it("a type without groups is a flat list", () => {
    expect(stepBlocks(visibleSteps("bl"), []).every((b) => b.kind === "step")).toBe(true);
  });
  it("a fresh Badumbau with every group closed has 11 rows (10 without the Kassenantrag)", () => {
    expect(stepBlocks(visibleSteps("bu"), STEP_GROUPS.bu!)).toHaveLength(11);
  });
});

describe("open / closed", () => {
  const steps = ["Duschwanne", "Fussboden"];
  it("the group of the current step is always open", () => {
    expect(groupOpen(steps, "Fussboden", false)).toBe(true);
    expect(groupOpen(steps, "Fussboden", undefined)).toBe(true);
  });
  it("any other group is open until the user closes it", () => {
    expect(groupOpen(steps, "Kundendaten", undefined)).toBe(true);
    expect(groupOpen(steps, "Kundendaten", true)).toBe(true);
    expect(groupOpen(steps, "Kundendaten", false)).toBe(false);
  });
});

describe("not chosen steps", () => {
  const steps = ["Duschwanne", "Fussboden", "Wandverkleidung"];
  const statuses = { Duschwanne: done, Fussboden: off, Wandverkleidung: off };
  it("hidden behind one row, shown again on request", () => {
    expect(groupRows(steps, statuses, "Duschwanne", false)).toEqual({ rows: ["Duschwanne"], offCount: 2 });
    expect(groupRows(steps, statuses, "Duschwanne", true)).toEqual({ rows: steps, offCount: 2 });
    expect(offToggleLabel(2, false)).toBe("2 nicht gewählt anzeigen");
    expect(offToggleLabel(2, true)).toBe("2 nicht gewählt ausblenden");
    // nothing collapsed by default (owner 2026-12-07): shown until the user hides them
    expect(offShown(undefined)).toBe(true);
    expect(offShown(true)).toBe(true);
    expect(offShown(false)).toBe(false);
  });
  it("the current step stays visible even when it is not chosen", () => {
    expect(groupRows(steps, statuses, "Fussboden", false)).toEqual({ rows: ["Duschwanne", "Fussboden"], offCount: 1 });
  });
});
