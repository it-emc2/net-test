// Two rules in styles.css keep text fields lined up; both were found on the owner's screen and must
// not disappear in a later clean-up. jsdom has no layout, so the rules themselves are guarded here;
// the effect was measured in a browser (focused and neighbouring field: same top, same height).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const css = readFileSync(resolve(import.meta.dirname, "../src/styles.css"), "utf8");

it("the focus ring of a text field is drawn on its own border, not outside (2026-11-26)", () => {
  expect(css).toMatch(/textarea, select\):focus-visible \{ outline-offset: -3px; \}/);
});

it("a label + field cell packs its rows at the top, so a neighbour cell that grows cannot stretch the field (2026-12-04)", () => {
  expect(css).toContain(":where(*):has(> label):has(> :is(input, textarea, select)) { align-content: start; }");
});
