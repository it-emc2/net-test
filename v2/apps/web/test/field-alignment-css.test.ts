// Two rules in styles.css keep text fields lined up; both were found on the owner's screen and must
// not disappear in a later clean-up. jsdom has no layout, so the rules themselves are guarded here;
// the effect was measured in a browser (focused and neighbouring field: same top, same height).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { passwordManagerMarks } from "../src/shared/ui/input.js";

const css = readFileSync(resolve(import.meta.dirname, "../src/styles.css"), "utf8");

it("the focus ring of a text field is drawn on its own border, not outside (2026-11-26)", () => {
  expect(css).toMatch(/textarea, select\):focus-visible \{ outline-offset: -3px; \}/);
});

it("a label + field cell packs its rows at the top, so a neighbour cell that grows cannot stretch the field (2026-12-04)", () => {
  expect(css).toContain(":where(*):has(> label):has(> :is(input, textarea, select)) { align-content: start; }");
});

it("password managers are kept out of every field except sign-in fields (LastPass icon, 2026-12-04)", () => {
  expect(passwordManagerMarks("text", "off")).toEqual({ "data-lpignore": "true", "data-1p-ignore": "true", "data-bwignore": "true", "data-form-type": "other" });
  expect(passwordManagerMarks(undefined, undefined)).toHaveProperty("data-lpignore", "true");
  expect(passwordManagerMarks("password", undefined)).toEqual({});
  expect(passwordManagerMarks("email", "username")).toEqual({});
  expect(passwordManagerMarks("password", "new-password")).toEqual({});
});

it("LastPass's icon holder costs no row gap in a field cell (2026-12-04)", () => {
  expect(css).toContain(".grid.gap-1\\.5:has(> [data-lastpass-icon-root]) { row-gap: 0 !important; }");
  expect(css).toContain("> * + *:not([data-lastpass-icon-root]) { margin-top: 0.375rem; }");
});

it("the LastPass icon is hidden everywhere except on the login page (2026-12-04)", () => {
  expect(css).toContain("body:not(:has(#login-password)) [data-lastpass-icon-root] { visibility: hidden !important; opacity: 0 !important; pointer-events: none !important; }");
  // the id the rule relies on is the login form's password field
  expect(readFileSync(resolve(import.meta.dirname, "../src/features/auth/LoginPage.tsx"), "utf8")).toContain('id="login-password"');
});
