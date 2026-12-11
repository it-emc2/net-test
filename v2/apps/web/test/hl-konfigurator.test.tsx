// Handlauf, step "Handläufe" (hlk) with the Handlauf-Planer.
//  1. What is STORED stays today's format: every recorded scenario of today's UI
//     (fixtures/hl-konfigurator.json, v2/scripts/capture-handlauf-konfigurator.cjs) is replayed through
//     the rules with hand-equivalent input on configurations without a drawing, and must store exactly
//     what today's UI stored (quickAdd, hlConfigurator, hl_area, area, hlNote).
//  2. The planner UI: the drawing derives the parts; what it writes has the same shape.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { toast } from "../src/shared/ui/toaster.js";
import { useOfferStore } from "../src/features/offer/index.js";
import { catalogOf, type Product } from "../src/features/steps/hl/catalog.js";
import {
  addSonder, configFields, fittingChoices, mkConfig, normTab, pickArea, pickFinish, pickFitting, pickTube, removeLine, removeSonder, setQty, setSonder, tubeEntries, type Config, type Fields, type SonderField, type Work,
} from "../src/features/steps/hl/rules.js";
import { keyOf } from "../src/features/steps/hl/catalog.js";
import reference from "./fixtures/hl-konfigurator.json" with { type: "json" };
import { BASE, fakeServer, renderApp } from "./helpers.js";

const KEY = "t-0123456789abcdef01234567";
const cat = catalogOf(reference.products as Product[]);
const offer = () => useOfferStore.getState().offer as Record<string, any>;
const SERVER = { ...BASE, "GET /api/products?source=flexofit&limit=500": { body: reference.products } };
async function open() {
  fakeServer(SERVER);
  renderApp(`/deal/${KEY}/hl/hlk`);
  await screen.findByRole("heading", { name: "Handläufe", level: 2 });
  await waitFor(() => expect(screen.queryByText("Produkte werden geladen …")).toBeNull());
  return structuredClone(offer());
}
const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])])) : v);
const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const changed = (base: Record<string, unknown> = {}, now: Record<string, unknown> = {}) => Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(now)])]
  .filter((k) => !same(base[k], now[k])).map((k) => [k, now[k] !== undefined ? JSON.parse(JSON.stringify(now[k])) : "<removed>"]));

/** today's taps, as the rules the step calls (configurations without drawing) */
function replay(steps: unknown[][]): Fields {
  const hl: Fields = structuredClone(reference.base);
  let w: Work = { configs: [mkConfig(1)], activeId: "hlc1", counter: 1 };
  const write = (fields: Fields) => { for (const [k, v] of Object.entries(fields)) { if (v === undefined) delete hl[k]; else hl[k] = v; } };
  const change = (fn: (w: Work) => Work, syncArea = false) => {
    w = fn(w); w = { ...w, configs: w.configs.map((c) => (c.id === w.activeId ? normTab(c, cat) : c)) };
    write(configFields(hl, w.configs, cat, syncArea));
  };
  const act = (fn: (c: Config) => Config, syncArea = false) => change((x) => ({ ...x, configs: x.configs.map((c) => (c.id === x.activeId ? fn(c) : c)) }), syncArea);
  const lineKey = (c: Config, id: string) => Object.keys({ ...c.tubes, ...c.fittings }).find((k) => k.includes(`::${id}::`))!;
  const kindOf = (c: Config, id: string) => (id.startsWith("sonder:") ? "sonder" : c.tubes[lineKey(c, id)] != null ? "tube" : "fit");
  const keyArg = (c: Config, id: string) => (id.startsWith("sonder:") ? id.slice(7) : lineKey(c, id));
  for (const [kind, a, b, c] of steps as [string, any, any, any][]) {
    if (kind === "area") act((x) => pickArea(x, a), true);
    else if (kind === "tab") act((x) => ({ ...x, tubeTab: a }));
    else if (kind === "tube") act((x) => pickTube(x, keyOf(tubeEntries(cat, x.area, x.tubeTab).find((e) => e.product.productId === a)!)));
    else if (kind === "finish") act((x) => pickFinish(x, a));
    else if (kind === "fit") act((x) => pickFitting(x, keyOf(fittingChoices(x, cat).find((f) => f.entry.product.productId === a)!.entry)));
    else if (kind === "qty") act((x) => setQty(x, kindOf(x, a), keyArg(x, a), b));
    else if (kind === "del") act((x) => removeLine(x, kindOf(x, a), keyArg(x, a)));
    else if (kind === "sonderAdd") act(addSonder);
    else if (kind === "sonder") act((x) => setSonder(x, a, b as SonderField, c));
    else if (kind === "sonderDel") act((x) => removeSonder(x, a));
    else if (kind === "add") change((x) => { const n = x.counter + 1, k = mkConfig(n); return { configs: [...x.configs, k], activeId: k.id, counter: n }; });
    else if (kind === "select") change((x) => ({ ...x, activeId: x.configs[a - 1]!.id }));
    else if (kind === "remove") change((x) => { const gone = x.configs[a - 1]!.id, configs = x.configs.filter((k) => k.id !== gone); return { ...x, configs, activeId: x.activeId === gone ? configs[0]!.id : x.activeId }; });
    else if (kind === "keep" || kind === "toggle") act((x) => x);
    else if (kind === "rename") act((x) => ({ ...x, name: String(a).trim() || x.name }));
    else if (kind === "note") hl.hlNote = a;
    else throw new Error(`step not handled: ${kind}`);
  }
  return hl;
}

describe("Handlauf Handläufe: the stored format is today's", () => {
  it("a new offer starts with today's fields (opening writes nothing)", async () => {
    const base = await open();
    expect(sorted(base.hl)).toEqual(reference.base);
  });

  it.each(reference.scenarios.map((s) => [s.name, s] as const))("%s — stores what today's UI stored", (_name, scenario) => {
    expect(sorted(changed(reference.base, replay(scenario.steps as unknown[][])))).toEqual(scenario.hl);
  });
});

const rows = () => (offer().hl.quickAdd ?? []) as Record<string, unknown>[];
const qty = (id: string) => rows().filter((r) => r.productId === id).reduce((a, r) => a + Number(r.qty), 0);
const ROW_KEYS = ["category", "kind", "label", "price", "productId", "qty"];
async function inside(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(screen.getByTestId("hl-head")).getByRole("button", { name: "Innen" }));
  await user.click(screen.getAllByTestId("hl-tube").find((b) => b.textContent!.includes("FF_51 ·"))!);
  await user.click(within(screen.getByRole("group", { name: "Oberfläche" })).getByRole("button", { name: "Chrom matt" }));
}

describe("Handlauf-Planer in the step", () => {
  it("shows one column: tabs, sections, both drawings and the point hint — no second sidebar", async () => {
    await open();
    expect(screen.queryByTestId("hl-rail")).toBeNull();
    expect(screen.getAllByTestId("hl-config-tab")).toHaveLength(1);
    expect(screen.getAllByTestId("hl-section")).toHaveLength(1);
    expect(screen.getByTestId("hl-side-view")).toBeTruthy();
    expect(screen.getByTestId("hl-top-view")).toBeTruthy();
    expect(screen.getByTestId("hl-point-bar").textContent).toMatch(/^Punkt in einer der Zeichnungen antippen/);
    for (const v of ["hl-side-view", "hl-top-view"]) expect(within(screen.getByTestId(v)).getAllByRole("button", { name: /^Punkt A\d: Wandhalter$/ })).toHaveLength(2);
    // the outer points beside the default Wandabschlussbogen carry no Wandhalter (owner 2026-12-08)
    for (const v of ["hl-side-view", "hl-top-view"]) expect(within(screen.getByTestId(v)).getAllByRole("button", { name: /^Punkt A[14]: / }).map((b) => b.getAttribute("aria-label"))).toEqual(["Punkt A1: frei", "Punkt A4: frei"]);
  });

  it("innen: the drawing derives tube, Zuschnitt, brackets and ends — stored in today's row shape, the plan in the state", async () => {
    const user = userEvent.setup();
    await open();
    await inside(user);
    await waitFor(() => expect(qty("FF_H04")).toBe(2));
    expect(["FF_51", "FF_SL01", "FF_H04", "FF_W04"].map(qty)).toEqual([3, 1, 2, 2]);
    for (const r of rows()) expect(Object.keys(r).filter((k) => k !== "unit").sort()).toEqual(ROW_KEYS);
    expect(rows().every((r) => r.kind === "hl-config" && r.category === "Handläufe 1")).toBe(true);
    const hc = offer().hl.hlConfigurator;
    expect(hc.lines).toEqual(rows().map(({ kind: _k, ...l }) => l));
    expect(Object.keys(hc.state[0]).sort()).toEqual(["area", "finish", "fittings", "name", "plan", "sonderprodukte", "tubeTab", "tubes"]);
    expect([offer().hl.hl_area, offer().hl.area]).toEqual(["inside", ["inside"]]);
    expect(screen.getByTestId("hl-config-tab").textContent).toContain("Innen · links · 3,00 m");
  });

  it("außen: a tapped point becomes a Stütze with Auflage and Rosette; the bar shows the point", async () => {
    const user = userEvent.setup();
    await open();
    await user.click(within(screen.getByTestId("hl-head")).getByRole("button", { name: "Außen" }));
    await user.click(screen.getAllByTestId("hl-tube").find((b) => b.textContent!.includes("FF_69 ·"))!);
    await user.click(within(screen.getByTestId("hl-side-view")).getByRole("button", { name: "Punkt A2: Wandhalter" }));
    const bar = screen.getByTestId("hl-point-bar");
    expect(within(bar).getByText("Punkt A2")).toBeTruthy();
    await user.click(within(bar).getByRole("button", { name: "Stütze" }));
    await waitFor(() => expect(qty("FF_E05")).toBe(1));
    expect(["FF_H07", "FF_E05", "FF_E22d", "FF_E08", "FF_W07", "FF_SL01"].map(qty)).toEqual([1, 1, 1, 1, 2, 1]);
    // keyboard: Enter on a point in the top view selects it
    const pt = within(screen.getByTestId("hl-top-view")).getByRole("button", { name: "Punkt A3: Wandhalter" });
    pt.focus(); fireEvent.keyDown(pt, { key: "Enter" });
    expect(within(screen.getByTestId("hl-point-bar")).getByText("Punkt A3")).toBeTruthy();
  });

  it("a typed quantity overrides the drawing until „aus Zeichnung“ is tapped; sections add joints", async () => {
    const user = userEvent.setup();
    await open();
    await inside(user);
    await waitFor(() => expect(qty("FF_H04")).toBe(2));
    const line = () => screen.getByTestId("hl-ledger").querySelector('[data-testid="hl-line"][data-key*="::FF_H04::"]') as HTMLElement;
    const input = within(line()).getByRole("textbox", { name: /^Menge / });
    expect(input.getAttribute("type")).toBe("text");
    fireEvent.change(input, { target: { value: "6" } }); fireEvent.blur(input);
    await waitFor(() => expect(qty("FF_H04")).toBe(6));
    await user.click(within(screen.getByTestId("hl-sections")).getByRole("button", { name: "Abschnitt A: Punkte mehr" }));
    expect(qty("FF_H04")).toBe(6); // the override stays
    await user.click(within(line()).getByRole("button", { name: /zurück auf 3 aus der Zeichnung/ }));
    await waitFor(() => expect(qty("FF_H04")).toBe(3));
    await user.click(screen.getByRole("button", { name: "Abschnitt" }));
    await waitFor(() => expect(qty("FF_F04")).toBe(1));
    expect([qty("FF_51"), qty("FF_SL01")]).toEqual([4, 2]);
  });

  it("a fitting added by hand under „Weitere Beschläge“ stays when the drawing changes", async () => {
    const user = userEvent.setup();
    await open();
    await inside(user);
    await user.click(within(screen.getByTestId("hl-extra-fittings")).getByRole("button", { name: /^Weitere Beschläge/ }));
    const picks = within(screen.getByTestId("hl-extra-fittings")).getAllByTestId("hl-fitting");
    expect(picks.some((b) => b.textContent!.includes("FF_H04 ·"))).toBe(false); // the drawing places those
    await user.click(picks.find((b) => b.textContent!.includes("FF_T04 ·"))!);
    await waitFor(() => expect(qty("FF_T04")).toBe(1));
    await user.click(screen.getByRole("button", { name: "Abschnitt" }));
    await waitFor(() => expect(qty("FF_F04")).toBe(1));
    expect(qty("FF_T04")).toBe(1);
  });

  it("„Gegenseite“ adds the rail on the other side of the same stairs, drawn as a ghost; „Duplizieren“ a separate one", async () => {
    const user = userEvent.setup();
    await open();
    await inside(user);
    await user.click(screen.getByRole("button", { name: "Gegenseite" }));
    await waitFor(() => expect(screen.getAllByTestId("hl-config-tab")).toHaveLength(2));
    const tabs = screen.getAllByTestId("hl-config-tab");
    expect(tabs[1]!.getAttribute("aria-selected")).toBe("true");
    expect(tabs[1]!.textContent).toContain("Innen · rechts · 3,00 m");
    expect(within(screen.getByTestId("hl-top-view")).getAllByTestId("hl-ghost")).toHaveLength(1);
    expect(offer().hl.hlConfigurator.state.map((s: any) => s.plan.stair)).toEqual([expect.any(String), offer().hl.hlConfigurator.state[0].plan.stair]);
    expect(qty("FF_H04")).toBe(4);
    await user.click(screen.getByRole("button", { name: "Duplizieren" }));
    await waitFor(() => expect(screen.getAllByTestId("hl-config-tab")).toHaveLength(3));
    expect(within(screen.getByTestId("hl-top-view")).queryAllByTestId("hl-ghost")).toHaveLength(0);
  });

  it("Bereich as two cards; end pieces as chips inside and a styled list outside; no native number field or bare select in the step", async () => {
    const user = userEvent.setup();
    await open();
    const head = screen.getByTestId("hl-head");
    const innen = within(head).getByRole("button", { name: "Innen" });
    expect(innen.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.getElementById(innen.getAttribute("aria-describedby")!)!.textContent).toMatch(/Stahlrohr/);
    await inside(user);
    expect(innen.getAttribute("aria-pressed")).toBe("true");
    const ends = screen.getByTestId("hl-ends");
    expect(within(within(ends).getByRole("group", { name: "Anfang" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Wandabschlussbogen", "Sonderabschluss", "ohne"]);
    await user.click(within(within(ends).getByRole("group", { name: "Ende" })).getByRole("button", { name: "Sonderabschluss" }));
    await waitFor(() => expect(qty("FF_S04")).toBe(1));
    expect(screen.getByTestId("hl-top-view").querySelector('[data-end="end"]')!.getAttribute("data-kind")).toBe("special");
    expect(screen.getByTestId("hl-top-view").querySelector('[data-end="start"]')!.getAttribute("data-kind")).toBe("wall-bend");
    expect(screen.getByTestId("hl-konfigurator").querySelectorAll('input[type="number"]')).toHaveLength(0);
    await user.click(within(head).getByRole("button", { name: "Außen" }));
    // U-174: our own list (a button that opens the list in place), no native <select>
    const select = within(screen.getByTestId("hl-ends")).getByRole("combobox", { name: "Ende" });
    expect(select.tagName).toBe("BUTTON");
    expect(select.className).toMatch(/text-base/);
    expect(screen.getByTestId("hl-konfigurator").querySelectorAll("select")).toHaveLength(0);
  });

  it("a tapped section card is outlined and its rail is full strength in both drawings, the others dimmed (nothing stored)", async () => {
    const user = userEvent.setup();
    await open();
    await inside(user);
    await user.click(screen.getByRole("button", { name: "Abschnitt" }));
    await waitFor(() => expect(screen.getAllByTestId("hl-section")).toHaveLength(2));
    const stored = JSON.stringify(offer().hl);
    const rails = (v: string) => [...screen.getByTestId(v).querySelectorAll("[data-rail]")].map((g) => g.getAttribute("opacity"));
    expect(rails("hl-side-view")).toEqual(["1", "1"]);
    await user.click(screen.getByRole("button", { name: "Abschnitt B auswählen" }));
    expect(screen.getAllByTestId("hl-section").map((s) => s.getAttribute("data-selected"))).toEqual(["false", "true"]);
    for (const v of ["hl-side-view", "hl-top-view"]) expect(rails(v)).toEqual(["0.5", "1"]);
    expect(JSON.stringify(offer().hl)).toBe(stored);
    // the joint between the cards: part and turn as chips
    const joint = screen.getByTestId("hl-joint");
    expect(within(joint).getByText("Verbindung A zu B")).toBeTruthy();
    await user.click(within(joint).getByRole("button", { name: "links" }));
    await waitFor(() => expect(offer().hl.hlConfigurator.state[0].plan.joints[0].turn).toBe("l"));
  });

  it("the length is a stepper that can be typed with a comma", async () => {
    const user = userEvent.setup();
    await open();
    await inside(user);
    const card = screen.getAllByTestId("hl-section")[0]!;
    await user.click(within(card).getByRole("button", { name: "Länge Abschnitt A länger" }));
    await waitFor(() => expect(offer().hl.hlConfigurator.state[0].plan.sections[0].len).toBe(3.1));
    const field = within(screen.getAllByTestId("hl-section")[0]!).getByRole("textbox", { name: "Länge Abschnitt A in Metern" });
    expect([field.getAttribute("type"), field.getAttribute("inputmode")]).toEqual(["text", "decimal"]);
    fireEvent.change(field, { target: { value: "2,4" } }); fireEvent.blur(field);
    await waitFor(() => expect(offer().hl.hlConfigurator.state[0].plan.sections[0].len).toBe(2.4));
  });

  it("the point bar offers „löschen“ (stored as an empty point, as before)", async () => {
    const user = userEvent.setup();
    await open();
    await inside(user);
    await user.click(within(screen.getByTestId("hl-top-view")).getByRole("button", { name: "Punkt A2: Wandhalter" }));
    const bar = screen.getByTestId("hl-point-bar");
    expect(within(within(bar).getByRole("group", { name: "Art des Punkts" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["Wandhalter", "löschen"]);
    expect(within(bar).queryByRole("button", { name: "frei" })).toBeNull();
    await user.click(within(bar).getByRole("button", { name: "löschen" }));
    await waitFor(() => expect(qty("FF_H04")).toBe(1));
    expect(offer().hl.hlConfigurator.state[0].plan.sections[0].points).toEqual(["x", "x", "w", "x"]);
  });

  it("the position list: one card per line with picture (or a calm placeholder), stepper and total", async () => {
    const user = userEvent.setup();
    await open();
    await inside(user);
    await waitFor(() => expect(qty("FF_H04")).toBe(2));
    const line = () => screen.getByTestId("hl-ledger").querySelector('[data-testid="hl-line"][data-key*="::FF_H04::"]') as HTMLElement;
    expect(line().querySelector("img")!.getAttribute("src")).toBe("/assets/SonstigeInnen/Handlaufhalter.png");
    expect(line().querySelector("img")!.className).toMatch(/\bsize-16\b.*\bobject-contain\b|\bobject-contain\b.*\bsize-16\b/); // 72 px, the whole product (owner 2026-12-08)
    fireEvent.error(line().querySelector("img")!);
    expect(line().querySelector("img")).toBeNull();
    expect(line().querySelector('[data-part="no-image"]')!.className).toMatch(/\bsize-16\b/);
    expect(within(line()).getByText(/FF_H04 · Chrom matt/)).toBeTruthy();
    // the Zuschnitt has no finish of its own: only its id (owner 2026-12-08)
    const cut = screen.getByTestId("hl-ledger").querySelector('[data-testid="hl-line"][data-key*="::FF_SL01::"]') as HTMLElement;
    expect(cut.querySelector('[data-part="sub"]')!.firstChild!.textContent).toBe("FF_SL01");
    await user.click(within(line()).getByRole("button", { name: /^Menge .* mehr$/ }));
    await waitFor(() => expect(qty("FF_H04")).toBe(3));
    expect(line().getAttribute("data-plan")).toBe("override");
    expect(within(line()).getByRole("button", { name: /zurück auf 2 aus der Zeichnung/ })).toBeTruthy();
  });

  it("„Zeichnung als PDF“ sends the offer as it is on screen; none drawn → a note, a failure → the server's words", async () => {
    const user = userEvent.setup();
    const info = vi.spyOn(toast, "info"), error = vi.spyOn(toast, "error");
    const pdf = (r: { status: number; body: unknown }) => fakeServer({ ...SERVER, "POST /api/handlauf-plan/pdf": r });
    await open();
    await inside(user); // the drawing is stored with the first change
    await waitFor(() => expect(qty("FF_H04")).toBe(2));
    let server = pdf({ status: 204, body: undefined });
    await user.click(screen.getByTestId("hl-plan-pdf"));
    await waitFor(() => expect(info).toHaveBeenCalledWith("Keine Zeichnung vorhanden", expect.anything()));
    const sent = server.calls.find((c) => c.key === "POST /api/handlauf-plan/pdf")!.body as Record<string, any>;
    expect(sent.activeOffer).toBe("hl");
    expect(sent.hl.hlConfigurator.state[0].plan.sections).toHaveLength(1);
    server = pdf({ status: 502, body: { error: { code: "HANDLAUF_PLAN_PDF_FAILED", message: "Die Zeichnung konnte nicht erstellt werden.", requestId: "t" } } });
    await user.click(screen.getByTestId("hl-plan-pdf"));
    await waitFor(() => expect(error).toHaveBeenCalledWith("Zeichnung konnte nicht erstellt werden", { description: "Die Zeichnung konnte nicht erstellt werden." }));
    info.mockRestore(); error.mockRestore();
  });

  it("notes: the sketch comes before the note text", async () => {
    const user = userEvent.setup();
    await open();
    await user.click(screen.getByText("Notizen & Projekt-Skizze anzeigen"));
    const notes = screen.getByTestId("hl-notes"), text = within(notes).getByRole("textbox", { name: /^Notizen/ });
    const sketch = notes.querySelector("canvas")!;
    expect(sketch.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
