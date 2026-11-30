// Duschabtrennung: the size buttons of the door and the side wall show the Verstellbereich /
// Einbaumaß before a size is picked — the same label "Ihre Auswahl" shows for the article
// (owner 2026-11-30). The rules: wizard.ts `rangesOf`, `rangeText`.
import { readFileSync } from "node:fs";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import * as w from "../src/features/steps/duschabtrennung/engine.js";
import type { Model, State } from "../src/features/steps/duschabtrennung/engine.js";
import * as z from "../src/features/steps/duschabtrennung/wizard.js";
import { BASE, fakeServer, renderApp } from "./helpers.js";

const KEY = "t-0123456789abcdef01234567";
const json = (path: string): unknown => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const vigour = json("./fixtures/da-model-vigour.json"), badolux = json("../../../../src/public/configurator/badolux-model.json");
const VIGOUR = vigour as Model, BADOLUX = badolux as Model;

/** a VIGOUR corner enclosure with a side wall, structure and finish answered (the recording "two parts, complete") */
function corner(): State {
  let s = z.start(VIGOUR);
  const pick = (label: string) => {
    const step = w.currentStep(VIGOUR, s);
    if (step.phase !== "structure" && step.phase !== "finish") throw new Error(`no question for ${label}`);
    const v = w.availableOptions(VIGOUR, s, step.paramId!).find((o) => o.label.trim() === label);
    if (!v) throw new Error(`no answer ${label}`);
    s = z.answer(VIGOUR, s, step.paramId!, v.value);
  };
  for (const l of ["Ecklösung", "Eck mit Seitenwand", "Pendeltür 1-teilig", "Serie 1.0 VIGOUR", "Linke Ausführung"]) pick(l);
  return s;
}

describe("Verstellbereich — rules", () => {
  it("the size's own number is left out, the rest is the label of Ihre Auswahl", () => {
    expect(z.rangeText("1400 (Verstellbereich: 1396 - 1411)", "1400")).toBe("Verstellbereich: 1396 - 1411");
    expect(z.rangeText("900 (Einbaumaß Duschwanne 877 - 926)", "900")).toBe("Einbaumaß Duschwanne 877 - 926");
    expect(z.rangeText("800 (Einbaumaß Duschwanne 780 - 808) Radius 500", "800")).toBe("Einbaumaß Duschwanne 780 - 808 · Radius 500");
    expect(z.rangeText("Sondermaß 1 (Einbaumaß Duschwanne 712 - 1200)", "Sondermaß 1")).toBe("Einbaumaß Duschwanne 712 - 1200");
  });

  it("door and side wall: each size has the range of the article it leads to; a size without one has none", () => {
    const s = corner(), leaf = w.resolvedLeaf(VIGOUR, s)!;
    expect(leaf.components.map((c) => c.label)).toEqual(["Auswahl Tür", "Auswahl Seitenwand"]);
    for (const c of leaf.components) for (const n of c.breite) {
      const labels = [...new Set(c.articles.filter((a) => a.width === n).flatMap((a) => (a.einbaumass ?? []).map((e) => e.label!)))];
      expect(z.rangesOf(VIGOUR, s, c, { width: n })).toEqual(labels.map((l) => z.rangeText(l, String(n))));
    }
    const door = leaf.components[0]!;
    expect(z.rangesOf(VIGOUR, s, door, { width: 800 })).toEqual(["Einbaumaß Duschwanne 777 - 826"]);
    expect(z.rangesOf(VIGOUR, s, door, { width: 12345 })).toEqual([]);
  });

  it("Badolux has no ranges in its catalogue: nothing is shown", () => {
    for (const l of BADOLUX.leaves) for (const c of l.components) for (const n of c.breite) expect(z.rangesOf(BADOLUX, { selections: l.selections, sizes: {} }, c, { width: n })).toEqual([]);
  });
});

describe("Verstellbereich — on the size buttons", () => {
  it("shown under each size of door and side wall before it is picked, equal to Ihre Auswahl after", async () => {
    fakeServer({ ...BASE, "GET /api/da-config/model/vigour": { body: vigour }, "GET /api/da-config/model/badolux": { body: badolux }, "POST /api/bitrix/log-action": { body: { ok: true } } });
    renderApp(`/deal/${KEY}/bu/DuschabtrennungNeu`);
    await screen.findByRole("heading", { name: "Duschabtrennung" });
    const user = userEvent.setup();
    await user.click(screen.getByRole("switch", { name: "Duschabtrennung" }));
    const card = () => screen.getAllByTestId("da-card")[0]!;
    for (const label of ["Ecklösung", "Eck mit Seitenwand", "Pendeltür 1-teilig", "Serie 1.0 VIGOUR", "Linke Ausführung"]) {
      const btn = await waitFor(() => Array.from(within(card()).getByTestId("da-options").querySelectorAll("button")).find((b) => b.querySelector('[data-part="title"]')?.textContent?.trim() === label)!);
      await user.click(btn);
    }
    const parts = await waitFor(() => { const p = within(card()).getAllByTestId("da-part"); expect(p).toHaveLength(2); return p; });
    const door = within(parts[0]!).getByRole("button", { name: "800" });
    // the range describes the button; the button's name stays the size
    expect(door.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.getElementById(door.getAttribute("aria-describedby")!)!.textContent).toBe("Einbaumaß Duschwanne 777 - 826");
    const wall = within(parts[1]!).getByRole("button", { name: "900" });
    const wallRange = document.getElementById(wall.getAttribute("aria-describedby")!)!.textContent!;
    expect(wallRange).toMatch(/^Einbaumaß Duschwanne \d+ - \d+$/);
    // a size of a part whose articles have no range shows nothing: no wrapper, no description
    for (const b of within(parts[0]!).getAllByRole("button")) if (!b.getAttribute("aria-describedby")) expect(b.parentElement!.querySelector('[data-part="range"]')).toBeNull();

    await user.click(door);
    await user.click(within(screen.getAllByTestId("da-part")[1]!).getByRole("button", { name: "900" }));
    const lines = await waitFor(() => { const l = within(card()).getAllByTestId("da-line"); expect(l.length).toBeGreaterThanOrEqual(2); return l; });
    expect(lines[0]!.querySelector('[data-part="sub"]')!.textContent).toContain("800 (Einbaumaß Duschwanne 777 - 826)");
    expect(lines[1]!.querySelector('[data-part="sub"]')!.textContent).toContain(`900 (${wallRange})`);
  });
});
