// Guard (U-174, owner work order 2026-12-11): the field screens and the signing page use our own
// controls, not the ones Safari on the iPad draws itself — no date / month / time wheel, no native
// <select>, no browser dialog (window.confirm / alert / prompt). The admin pages (used at a desk)
// may keep the browser's controls. Comments are not code: they are taken out before the scan.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");
const ALLOWED_DIRS = [path.join(SRC, "features", "admin")];

const FORBIDDEN: [string, RegExp][] = [
  ['type="date"', /type\s*=\s*\{?\s*["'`]date["'`]/],
  ['type="month"', /type\s*=\s*\{?\s*["'`]month["'`]/],
  ['type="time"', /type\s*=\s*\{?\s*["'`]time["'`]/],
  ['type="datetime-local"', /type\s*=\s*\{?\s*["'`]datetime-local["'`]/],
  ["<select", /<select[\s>]/],
];
/** the browser's dialogs: `window.x(` always; a bare `x(` unless the file defines its own `x` */
const DIALOGS = ["confirm", "alert", "prompt"] as const;

function* files(dir: string): Generator<string> {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { if (!ALLOWED_DIRS.includes(full)) yield* files(full); }
    else if (/\.(ts|tsx)$/.test(e.name)) yield full;
  }
}

/** the code without comments (block comments, JSX comments and line comments; "//" inside a string such as a URL stays) */
export function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

/** the forbidden uses in one file's source: "line: what" */
export function findForbidden(src: string): string[] {
  const out: string[] = [];
  const code = stripComments(src);
  const own = new Set(DIALOGS.filter((d) => new RegExp(`\\b(const|let|var|function)\\s+${d}\\b`).test(code)));
  code.split("\n").forEach((line, i) => {
    for (const [what, re] of FORBIDDEN) if (re.test(line)) out.push(`${i + 1}: ${what}`);
    for (const d of DIALOGS) {
      const browser = new RegExp(`\\b(window|globalThis|self)\\s*\\.\\s*${d}\\s*\\(`).test(line);
      const bare = !own.has(d) && new RegExp(`(^|[^\\w.$])${d}\\s*\\(`).test(line);
      if (browser || bare) out.push(`${i + 1}: ${d === "confirm" ? "window.confirm" : `${d}(`}`);
    }
  });
  return out;
}

describe("no system controls in the field screens (U-174)", () => {
  it("finds each forbidden control, but not in comments", () => {
    expect(findForbidden('<input type="date" />')).toEqual(['1: type="date"']);
    expect(findForbidden("<Input type='month' />")).toEqual(['1: type="month"']);
    expect(findForbidden('<select value={v}>')).toEqual(["1: <select"]);
    expect(findForbidden("if (!window.confirm(text)) return;")).toEqual(["1: window.confirm"]);
    expect(findForbidden("alert('x'); prompt('y');")).toEqual(["1: alert(", "1: prompt("]);
    expect(findForbidden("// a native <select> was here, window.confirm too\n/* type=\"date\" */")).toEqual([]);
    expect(findForbidden('const url = "https://example.test/alert"; showAlert(x); toast.prompt(y);')).toEqual([]);
    // a function of its own with the same name is not the browser's dialog
    expect(findForbidden("const confirm = async () => {};\nvoid confirm();")).toEqual([]);
    expect(findForbidden("const confirm = 1;\nwindow.confirm(x);")).toEqual(["2: window.confirm"]);
  });

  it("src (without features/admin) uses none of them", () => {
    const found: string[] = [];
    for (const f of files(SRC)) {
      for (const hit of findForbidden(fs.readFileSync(f, "utf8"))) found.push(`${path.relative(SRC, f)}:${hit}`);
    }
    expect(found).toEqual([]);
  });
});
