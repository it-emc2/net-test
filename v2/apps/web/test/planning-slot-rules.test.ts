// „Slot n“ of the Hauptmenü planning (features/home/planning-rules.ts → slotNumbers).
import { describe, expect, it } from "vitest";
import { searchEntries, slotLabel, slotNumbers, type PlanningEntry } from "../src/features/home/planning-rules.js";

const entry = (entryId: string, name: string, cancelled = false): PlanningEntry => ({ entryId, name, cancelled, dateLabel: "" });

describe("slot numbers", () => {
  const day = [entry("a", "Erika"), entry("b", "Anna", true), entry("c", "Hans"), entry("d", "Karl")];

  it("numbers the appointments in plan order, skipping cancelled ones", () => {
    const slots = slotNumbers(day);
    expect(slots.get("a")).toBe(1);
    expect(slots.get("b")).toBeUndefined();
    expect(slots.get("c")).toBe(2);
    expect(slots.get("d")).toBe(3);
  });

  it("the search result keeps the numbers of the whole day", () => {
    const slots = slotNumbers(day);
    const shown = searchEntries(day, "karl");
    expect(shown.map((e) => slots.get(e.entryId))).toEqual([3]);
  });

  it("an empty day has no slots; the label", () => {
    expect(slotNumbers([]).size).toBe(0);
    expect(slotLabel(2)).toBe("Slot 2");
  });
});
