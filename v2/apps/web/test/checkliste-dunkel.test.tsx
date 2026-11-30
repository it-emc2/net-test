// Checkliste in dark mode (owner 2026-11-30): the rows and the summary take their green and red from
// the theme (success / destructive), not fixed light pastels — so they read in light AND dark mode.
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import reference from "./fixtures/checkliste.json" with { type: "json" };
import { BASE, fakeServer, renderApp } from "./helpers.js";

const KEY = "t-0123456789abcdef01234567";
type Obj = Record<string, unknown>;
const scenarios = reference.scenarios as unknown as { name: string; offer: Obj; price: Obj; view: { heading: string; complete: boolean } }[];
const offerOf = (s: (typeof scenarios)[number]): Obj => { const o: Obj = structuredClone(reference.base as Obj); for (const [k, v] of Object.entries(s.offer)) { if (v === "<removed>") delete o[k]; else o[k] = structuredClone(v); } return o; };
/** a colour written into a class (`bg-[#e8f5ee]`, `text-[rgb(…)]`) instead of a theme token */
const FIXED = /\[(#|rgb|hsl)/;

describe("Checkliste: theme colours only", () => {
  it.each([scenarios.find((s) => !s.view.complete)!, scenarios.find((s) => s.view.complete)].filter(Boolean).map((s) => [s!.name, s!] as const))("%s", async (_n, s) => {
    fakeServer({ ...BASE, [`GET /api/deals/${KEY}/draft`]: { body: { dealId: KEY, offerType: "bu", payload: offerOf(s), revision: 3, updatedAt: "2026-11-12T10:00:00Z" } }, "POST /api/price": { body: s.price } });
    renderApp(`/deal/${KEY}/bu/Checkliste`);
    await screen.findByRole("heading", { name: s.view.heading });
    const card = screen.getByTestId("chk-summary").parentElement!; // the step's card
    const classes = [card, ...card.querySelectorAll("*")].map((el) => el.getAttribute("class") ?? "");
    expect(classes.filter((c) => FIXED.test(c))).toEqual([]);
    for (const row of screen.getAllByTestId("chk-item")) {
      const c = row.className;
      if (row.dataset.missing === "true") expect(c).toMatch(/\bbg-destructive\/10\b.*\bdark:bg-destructive\/15\b/);
      else expect(c).toMatch(/\bbg-success\/10\b.*\bdark:bg-success\/15\b/);
      expect(c).toContain("text-foreground");
    }
    const sum = screen.getByTestId("chk-summary");
    expect(sum.className).toContain(sum.dataset.complete === "true" ? "text-success-strong" : "text-destructive");
  });
});
