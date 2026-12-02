// Fußboden, mode "Wandverkleidung als Fußboden", must store and show what today's UI does for
// the same inputs. Reference: fixtures/fussboden-wand.json, recorded from today's UI by
// v2/scripts/capture-fussboden-wand.cjs (with the answers of the price list the page asked for).
// Owner 2026-12-02: the wall's leftovers are no longer credited to the floor and the wall no longer changes
// the floor — the recorded scenarios about the rest (`REST_GONE`) are not replayed (the recording stays as it
// was); „Umfang“ is asked once and carried over to the other mode (`KIND_CARRIED`).
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { arbeitenChanges, suggestion as workTime } from "../src/features/steps/arbeiten/rules.js";
import * as w from "../src/features/steps/fussboden/wand.js";
import { VG_COLORS } from "../src/features/steps/wandverkleidung/colors.js";
import { WW_DECORS } from "../src/features/steps/wandverkleidung/decors.js";
import { toast } from "../src/shared/ui/toaster.js";
import arbeiten from "./fixtures/arbeiten.json" with { type: "json" };
import reference from "./fixtures/fussboden-wand.json" with { type: "json" };
import { BASE, fakeServer, renderApp, type Reply, toRowEditor } from "./helpers.js";

const KEY = "t-0123456789abcdef01234567";
type Fields = Record<string, unknown>;
const offer = () => useOfferStore.getState().offer as Record<string, any>;
const flat = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const squeeze = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, "");
const part = (el: Element, name: string) => flat(el.querySelector(`[data-part="${name}"]`)?.textContent);
const WALL_NAMES: Record<string, string> = { links: "Linke Wand", back: "Rückwand", rechts: "Rechte Wand" };
/** Owner 2026-12-02: „Reste verwenden“ is gone — every recorded scenario about the wall's rest (offered, used, the
 *  wall's simple view adding or changing the floor, its questions and toasts) is no longer today's behaviour. */
const REST_GONE = (name: string) => name.startsWith("rest of ") || name.startsWith("strips: ");
/** Owner 2026-12-02: „Umfang“ is asked once, before the mode; switching the mode carries the answer into the new mode's field */
const KIND_CARRIED: Record<string, Fields> = { "filled, then mode Fußboden": { floorKind: "Fehlstellen" } };
const SERVER: Record<string, Reply> = {
  ...BASE, "GET /admin/api/config/public": { body: { ...arbeiten.config, WV_OWN_LAGER: { V3WVK09: 5, V3WV09: 5 } } },
  ...Object.fromEntries(Object.entries(reference.prices).map(([q, body]) => [`GET /api/vigor-prices?${q}`, { body }])),
  ...Object.fromEntries(Object.entries(reference.products).filter(([, p]) => "price" in (p as object)).map(([id, body]) => [`GET /api/products/${id}`, { body }])),
};
type Step = (string | number | Fields)[];
interface Scenario { name: string; steps: Step[]; duschwanne: Fields; arbeitszeit: Fields; wandverkleidung: Fields; snaps?: { duschwanne: Fields; wandverkleidung: Fields }[]; dialogs: { title: string; message: string; ok: string; cancel: string }[]; view: View; next?: { step: string } }
const SCENARIOS = (reference.scenarios as unknown as Scenario[]).filter((s) => !REST_GONE(s.name));
const storedDw = (s: Scenario): Fields => ({ ...s.duschwanne, ...(KIND_CARRIED[s.name] ?? {}) });

async function open() {
  const srv = fakeServer(SERVER);
  const router = renderApp(`/deal/${KEY}/bu/Fussboden`);
  await screen.findByRole("heading", { name: "Fußboden" });
  return { base: structuredClone(offer()), router, srv };
}
const sectionsWith = (o: Record<string, any>, section: string, fields: Fields) => ({ ...o, [section]: { ...(o[section] ?? {}), ...Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v === "<removed>" ? undefined : v])) } });
/** an offer saved earlier is opened: its fields are there with the work-time suggestion they were saved with; nothing is remembered from before */
const opened = (fields: Fields) => act(() => {
  useOfferStore.setState((s) => {
    const o = s.offer as Record<string, any>, saved = Object.entries(arbeitenChanges(o, fields)).reduce((acc, [section, f]) => sectionsWith(acc, section, f), o);
    return { offer: saved as never, scratch: {} };
  });
});
/** a change of the floor as the step makes it: with the work-time suggestion that follows it */
const SIMPLE = new Set(["wvplate", "wvcolor", "wvheight"]);
const PLATE: Record<string, string> = { 13: "100 × 205 cm", 15: "100 × 250 cm", 16: "125 × 250 cm", 17: "150 × 250 cm" };

async function play(s: Scenario, router: Awaited<ReturnType<typeof open>>["router"]) {
  const user = userEvent.setup();
  const steps = s.steps;
  for (let i = 0; i < steps.length; i++) {
    const [kind, a, b, c] = steps[i]!;
    if (kind === "snap") continue;
    if (kind === "on" || kind === "off") await user.click(screen.getByRole("switch", { name: "Fußboden" }));
    else if (kind === "tab") await user.click(screen.getByRole("tab", { name: a === "wall" ? "Wandverkleidung als Fußboden" : "Fußboden" }));
    else if (kind === "sup") await user.click(within(screen.getByRole("group", { name: "Produktlinie wählen" })).getByRole("button", { name: a === "ww" ? /^winwall/ : /^VIGOUR/ }));
    else if (kind === "kind") await user.click(screen.getByRole("radio", { name: a === "Fehlstellen" ? "Nur Fehlstellen" : "Gesamter Badboden" }));
    else if (kind === "area") fireEvent.change(screen.getByLabelText("Fläche (m²)"), { target: { value: a } });
    else if (kind === "plate") await user.click(screen.getByRole("button", { name: `${b === "-" ? "Weniger" : "Mehr"} ${plateSize(String(a))}` }));
    else if (kind === "resync") await user.click(screen.getByRole("button", { name: "↻ Vorschlag aus Fläche" }));
    else if (kind === "decor") await user.click(screen.getByTestId("wc-decors").querySelector(`[data-code="${a}"]`)!);
    else if (kind === "custom") fireEvent.change(screen.getByLabelText("Anderes Dekor"), { target: { value: a } });
    else if (kind === "confirm") await user.click(within(screen.queryByTestId("wv-ask") ?? screen.getByTestId("wc-ask")).getByRole("button", { name: a === "ok" ? s.dialogs.at(-1)!.ok : s.dialogs.at(-1)!.cancel }));
    else if (kind === "color") await user.click(screen.getByTestId("wc-colors").querySelector(`label[data-value="${a}"]`)!);
    else if (kind === "card") await user.click(screen.getAllByTestId("wc-card").find((x) => x.dataset.size === a)!);
    else if (kind === "qty") fireEvent.change(screen.getByLabelText("Anzahl Paneele (Stück)"), { target: { value: a } });
    else if (kind === "calc") await user.click(screen.getByRole("button", { name: /^Flächenrechner/ }));
    else if (kind === "row") { fireEvent.change(screen.getByLabelText(`Länge ${a} in m`), { target: { value: b } }); fireEvent.change(screen.getByLabelText(`Breite ${a} in m`), { target: { value: c } }); }
    else if (kind === "apply") await user.click(screen.getByRole("button", { name: "In Fläche übernehmen" }));
    else if (kind === "next") await user.click(screen.getByRole("link", { name: /^Weiter zu/ }));
    else if (kind === "open") opened(a as Fields);
    else if (kind === "goto") { await router.navigate(`/deal/${KEY}/bu/${a}`); await screen.findByRole("heading", { name: a === "Fussboden" ? "Fußboden" : String(a) }, { timeout: STEP_LOADS }); }
    else if (kind === "wvon") await user.click(screen.getByRole("switch", { name: "Wandverkleidung" }));
    else if (kind === "wvclassic") await user.click(screen.getByRole("button", { name: "Alter Konfigurator (Wandplan, Zeilen)" }));
    else if (kind === "wvplate") await user.click(within(screen.getByTestId("wvs")).getByRole("button", { name: `Mehr ${PLATE[String(a)]}` }));
    else if (kind === "wvcolor") await user.click(within(screen.getByTestId("wvs-colors")).getByRole("radiogroup").querySelector(`[data-code="${a}"]`)!);
    else if (kind === "wvheight") { const el = screen.getByLabelText(/^Höhe der Verkleidung/); await user.click(el); await user.clear(el); await user.type(el, String(a)); await user.tab(); }
    else if (kind === "wvline") { await user.click(within(screen.getByRole("group", { name: "Produktlinie wählen" })).getByRole("button", { name: /^VIGOUR/ })); await toRowEditor(user); } // the recording is the row editor
    else if (kind === "wvwidth") fireEvent.change(screen.getByLabelText(`Breite ${WALL_NAMES[a as string]} in cm`), { target: { value: b } });
    else if (kind === "wvwall") await user.click(screen.getByRole("button", { name: `Dekor für ${WALL_NAMES[a as string]} wählen` }));
    else if (kind === "wvdecor") { const wall = screen.getAllByTestId("kc-wall").find((x) => x.dataset.wall === a)!; await user.click(wall.querySelectorAll<HTMLElement>('[data-testid="kc-tiles"] button')[Number(b) - 1]!); }
    else throw new Error(`step not handled: ${kind}`);
  }
}
// A step page is a lazily loaded chunk (router.tsx → the whole steps bundle, the wall's Wandverkleidung page is the heaviest):
// on a busy machine the 3 s default of the setup is not enough to show its heading after `router.navigate` — the cause of the
// rare "Unable to find role="heading" and name "Wandverkleidung"". Wait for the same condition, longer (the test's own limit is 20 s).
const STEP_LOADS = 15000;
const plateSize = (code: string) => ({ 13: "100 × 205 cm", 15: "100 × 250 cm", 16: "125 × 250 cm", 17: "150 × 250 cm" } as Record<string, string>)[code]!;
const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])])) : v);
const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const changed = (base: Fields, now: Fields, drop = false) => Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(now)])]
  .filter((k) => !same(base[k], now[k]) && !(drop && k === "computed")).map((k) => [k, now[k] !== undefined ? JSON.parse(JSON.stringify(now[k])) : "<removed>"]));
// `computed` belongs to the mode Fußboden and is valued with the price list there (fussboden.test.tsx)
const mine = ({ computed: _c, ...rest }: Fields) => rest;
interface Tile { value: string; caption: string; checked: boolean; disabled: boolean }
interface View {
  on: boolean; tab: string; shown: boolean; supplier: string; kind: string; rest: { shown: boolean; hint: string; checked: boolean; note: string }; area: string; calcOpen: boolean; calcToggle: string;
  resync: { hint: string; button: string } | null; platesShown: boolean; plates: { size: string; best: string; qty: string; has: boolean; img: string }[]; total: { text: string; small: string; short: boolean } | null;
  decorShown: boolean; palette: w.PaletteTile[]; customShown: boolean; custom: string; customHint: string; customKind: string; colorsShown: boolean; colors: Tile[];
  cardsShown: boolean; cards: { size: string; qty: string; title: string; best: boolean; selected: boolean; count: string; coverage: string; price: string; unit: string; label: string }[];
  qtyShown: boolean; qty: string; selection: { name: string; meta: string; price: string; badges: string; img: string }[]; toasts: string[]; step: string; wall: { rest: string; button: string };
}
const tiles = (testId: string): Tile[] => Array.from(screen.getByTestId(testId).querySelectorAll("label[data-value]")).map((l) => { const i = l.querySelector("input")!; return { value: (l as HTMLElement).dataset.value!, caption: part(l, "caption"), checked: i.checked, disabled: i.disabled }; });

afterEach(() => { vi.restoreAllMocks(); });

describe("Wandverkleidung als Fußboden stores and shows what today's UI does", () => {
  it.each(SCENARIOS.map((s) => [s.name, s] as const))("%s", { timeout: 20000 }, async (_name, scenario) => {
    const { base, router } = await open();
    const toasts = vi.spyOn(toast, "info");
    await play(scenario, router);
    const v = scenario.view, next = scenario.next;
    await waitFor(() => expect(mine(changed(base.duschwanne, offer().duschwanne))).toEqual(mine(storedDw(scenario))));
    expect(changed(base.Arbeitszeit, offer().Arbeitszeit)).toEqual(scenario.arbeitszeit); // the floor in the work-time suggestion
    if (next) { await waitFor(() => expect(router.state.location.pathname.split("/").pop()).toBe(next.step)); return; } // today this mode asks for nothing
    expect(router.state.location.pathname.split("/").pop()).toBe(v.step);
    // every in-page question (the floor step's and the wall's) is answered by a step
    expect(scenario.dialogs.length).toBe(scenario.steps.filter((x) => x[0] === "confirm").length);
    // the wall as today's UI stored it (scenarios that visit it; a reopened offer gets today's empty sketch, not priced — known)
    if (scenario.steps.some((x) => String(x[0]).startsWith("wv"))) expect(changed(base.wandverkleidung, offer().wandverkleidung)).toEqual(scenario.wandverkleidung);
    if (scenario.steps.some((x) => SIMPLE.has(String(x[0])))) expect(toasts.mock.calls.map((x) => String(x[0]))).toEqual(v.toasts); // the wall's toasts about the floor

    expect((screen.getByRole("switch", { name: "Fußboden" }) as HTMLInputElement).checked).toBe(v.on);
    if (!v.on) return; // off: only the switch
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe(v.tab === "wall" ? "Wandverkleidung als Fußboden" : "Fußboden");
    expect(!!screen.queryByLabelText("Fläche (m²)") && v.tab === "wall").toBe(v.shown);
    if (!v.shown) return; // the other mode has its own test
    expect(within(screen.getByRole("group", { name: "Produktlinie wählen" })).getByRole("button", { pressed: true }).textContent).toMatch(v.supplier === "ww" ? /^winwall/ : /^VIGOUR/);
    expect((screen.queryByRole("radio", { checked: true, name: /^(Nur Fehlstellen|Gesamter Badboden)$/ }) as HTMLInputElement | null)?.value ?? "").toBe(v.kind);
    // owner 2026-12-02: nothing about the wall's rest on this step any more
    expect([screen.queryByTestId("wc-rest"), screen.queryByTestId("wc-rest-note"), screen.queryByText(/Reste/)]).toEqual([null, null, null]);
    expect([(screen.getByLabelText("Fläche (m²)") as HTMLInputElement).value, !!screen.queryByTestId("fb-calc")]).toEqual([v.area, v.calcOpen]);
    // winwall plates
    const plates = screen.queryByTestId("wc-plates");
    expect(!!plates).toBe(v.platesShown);
    if (plates) {
      expect(screen.getAllByTestId("wc-plate").map((p) => ({ size: part(p, "size"), best: part(p, "best"), qty: part(p, "qty"), has: part(p, "qty") !== "0", img: p.dataset.img }))).toEqual(v.plates);
      const t = screen.getByTestId("wc-total");
      expect({ text: part(t, "text"), small: part(t, "small"), short: t.dataset.short === "true" }).toEqual(v.total);
      const r = screen.queryByTestId("wc-resync");
      expect(r ? { hint: part(r, "hint"), button: flat(within(r).getByRole("button").textContent) } : null).toEqual(v.resync);
    }
    expect(!!screen.queryByTestId("wc-decors")).toBe(v.decorShown);
    if (v.decorShown) {
      expect(within(screen.getByTestId("wc-decors")).getAllByRole("radio").map((b) => ({ code: b.dataset.code, name: part(b, "name"), small: part(b, "small"), checked: b.getAttribute("aria-checked") === "true", swatch: !!(b.querySelector("i") as HTMLElement).style.backgroundImage, label: part(b, "label") }))).toEqual(v.palette);
      const custom = screen.getByTestId("wc-custom");
      expect([(within(custom).getByLabelText("Anderes Dekor") as HTMLInputElement).value, part(custom, "hint"), custom.querySelector<HTMLElement>('[data-part="hint"]')!.dataset.kind]).toEqual([v.custom, v.customHint, v.customKind]);
    }
    expect(!!screen.queryByTestId("wc-colors")).toBe(v.colorsShown);
    if (v.colorsShown) expect(tiles("wc-colors")).toEqual(v.colors);
    await waitFor(() => expect(screen.queryAllByTestId("wc-card").map((c) => ({ size: c.dataset.size, qty: c.dataset.qty, title: part(c, "title"), best: !!c.querySelector('[data-part="best"]'), selected: c.getAttribute("aria-pressed") === "true", count: part(c, "count"), coverage: part(c, "coverage"), price: part(c, "price"), unit: part(c, "unit"), label: part(c, "label") }))).toEqual(v.cards));
    const qty = screen.queryByLabelText("Anzahl Paneele (Stück)") as HTMLInputElement | null;
    expect(!!qty).toBe(v.qtyShown);
    if (qty) expect(qty.value).toBe(v.qty);
    await waitFor(() => expect(screen.queryAllByTestId("wc-selected").map((r) => ({ name: part(r, "name"), meta: part(r, "meta"), price: part(r, "price"), badges: squeeze(part(r, "badges")), img: r.querySelector("img")?.getAttribute("src") ?? "" })))
      .toEqual(v.selection.map((s) => ({ ...s, badges: squeeze(s.badges), img: s.img.replace(/^\./, "") }))));
  });

  it("the Wandverkleidung step no longer offers its rest for the floor (owner 2026-12-02)", { timeout: 20000 }, async () => {
    const { router } = await open();
    const scenario = (reference.scenarios as unknown as Scenario[]).find((s) => s.name === "rest of winwall: offered")!;
    await play({ ...scenario, steps: scenario.steps.slice(0, 6) }, router); // up to the wall with its decor: today it offers „Reste verwenden“
    expect(screen.getByRole("heading", { name: "Wandverkleidung" })).toBeTruthy();
    expect([screen.queryByTestId("wv-rest"), screen.queryByRole("button", { name: "Als Fußboden verwenden" }), screen.queryByText(/Reste/)]).toEqual([null, null, null]);
  });

  it("an offer saved by today's UI with plates per format: a change in React is stored like today and the price is asked for the new plates", { timeout: 20000 }, async () => {
    const s = SCENARIOS.find((x) => x.name === "offer with plates per format: a plate more")!;
    const { base, router, srv } = await open();
    await play(s, router);
    await waitFor(() => expect(mine(changed(base.duschwanne, offer().duschwanne))).toEqual(mine(storedDw(s))));
    // the stale-JSON hazard: the JSON the engine prices from FIRST moved with the change, and so did the price request
    expect(JSON.parse(String(offer().duschwanne.wallCladdingWwQty))).toEqual({ 13: 1, 15: 2, 16: 0, 17: 1 });
    await waitFor(() => expect(srv.calls.filter((c) => c.key === "POST /api/price").at(-1)?.body).toMatchObject({ duschwanne: { wallCladdingWwQty: s.duschwanne.wallCladdingWwQty, wallCladdingQty: "4" } }));
  });

  it("the palette is today's; the VIGOUR colours are today's", () => {
    const first = SCENARIOS.find((s) => s.view.decorShown)!.view;
    expect(w.paletteOf({ wallCladdingSupplier: "ww", wallCladdingWwDecor: "WS203" })).toEqual(first.palette);
    expect(WW_DECORS.map((d) => d.value)).toEqual(first.palette.map((d) => d.code).filter((c) => c !== "NW230"));
    const hm = SCENARIOS.find((s) => s.view.colorsShown)!.view;
    expect(w.COLORS.map((c) => c.value)).toEqual(hm.colors.map((c) => c.value));
    expect(w.COLORS.length).toBe(VG_COLORS.length - 1); // all but Sonderdekor
  });
});

describe("Wandverkleidung als Fußboden — rules", () => {
  const WW = { wallCladdingSupplier: "ww", wallCladdingWwDecor: "WS203", wallCladdingArea: "4,5" };

  it("the proposal is the cheapest cover; single plates, no set", () => {
    expect([w.bestOf(4.5), w.bestOf(1), w.bestOf(0)]).toEqual([{ 13: 1, 15: 1, 16: 0, 17: 0 }, { 13: 1, 15: 0, 16: 0, 17: 0 }, w.zero()]);
    expect(w.qtyFields({ 13: 1, 15: 1, 16: 0, 17: 0 })).toEqual({ wallCladdingWwQty: '{"13":1,"15":1,"16":0,"17":0}', wallCladdingQty: "2", wallCladdingPanelSize: "15" });
    expect(w.qtyFields(w.zero())).toEqual({ wallCladdingWwQty: "", wallCladdingQty: "0", wallCladdingPanelSize: "" });
    expect(w.selection({ ...WW, ...w.qtyFields({ 13: 0, 15: 2, 16: 0, 17: 0 }) }, null, 0)[0]).toMatchObject({ meta: "Marmor weiß · WS 203 · Art.-Nr. WS20315", price: "2 × 100×250 cm" }); // never WS20325 (set)
  });

  it("an offer with only the old fields has its one format; the JSON wins when it is there", () => {
    expect(w.qtyOf({ wallCladdingSupplier: "ww", wallCladdingPanelSize: "16", wallCladdingQty: "3" })).toEqual({ 13: 0, 15: 0, 16: 3, 17: 0 });
    expect(w.qtyOf({ wallCladdingSupplier: "ww", wallCladdingPanelSize: "15", wallCladdingQty: "3", wallCladdingWwQty: '{"13":1,"15":2}' })).toEqual({ 13: 1, 15: 2, 16: 0, 17: 0 });
    expect(w.qtyOf({ wallCladdingPanelSize: "997", wallCladdingQty: "3" })).toEqual(w.zero()); // VIGOUR
  });

  it("the plates follow the proposal until − / + changed them", () => {
    const set = { ...WW, ...w.qtyFields(w.bestOf(4.5)) }, last = w.bestOf(4.5);
    expect(w.follow({ ...set, wallCladdingArea: "9" }, last)).toEqual(w.qtyFields(w.bestOf(9)));
    expect(w.follow({ ...set, ...w.stepPlate(set, "17", 1), wallCladdingArea: "9" }, last)).toEqual({});
    expect(w.follow({ ...set, wallCladdingArea: "9" }, null)).toEqual({}); // reopened: plates stay
    expect(w.follow({ ...WW, wallCladdingArea: "9" }, null)).toEqual(w.qtyFields(w.bestOf(9))); // empty: follow
  });

  it("an older offer that still credits the wall's leftovers: the first change clears both fields and prices the floor with plates again (owner 2026-12-02)", () => {
    const old = { ...WW, addWallCladding: "on", wallCladdingArea: "3", wallCladdingUseLeftover: "on", wallCladdingLeftoverM2: "0.53" };
    expect([w.creditsLeftover(old), w.creditsLeftover(WW), w.creditsLeftover({ wallCladdingLeftoverM2: "" })]).toEqual([true, false, false]);
    // only leftovers (no plates): the plates for the whole floor
    expect(w.settled({ ...old, ...w.qtyFields(w.zero()) }, { wallCladdingKind: "Fehlstellen" })).toEqual({ wallCladdingKind: "Fehlstellen", ...w.NO_LEFTOVER, ...w.qtyFields(w.bestOf(3)) });
    // the plates were the proposal for the area minus the credit: now the proposal for the whole area
    expect(w.sameQty(w.bestOf(2.47), w.bestOf(3))).toBe(false);
    expect(w.settled({ ...old, ...w.qtyFields(w.bestOf(2.47)) }, {})).toEqual({ ...w.NO_LEFTOVER, ...w.qtyFields(w.bestOf(3)) });
    // plates set by hand stay; a change of the plates itself is taken as it is
    const hand = w.qtyFields({ 13: 0, 15: 0, 16: 0, 17: 3 });
    expect(w.settled({ ...old, ...hand }, {})).toEqual(w.NO_LEFTOVER);
    expect(w.settled({ ...old, ...w.qtyFields(w.zero()) }, w.stepPlate(old, "15", 1))).toEqual({ ...w.stepPlate(old, "15", 1), ...w.NO_LEFTOVER });
    // VIGOUR: the picked format gets the panels for the whole area; none picked → the recommended card
    const vg = { addWallCladding: "on", wallCladdingSupplier: "hm", wallCladdingColor: "Weiß", wallCladdingArea: "6", wallCladdingUseLeftover: "on" };
    expect(w.settled({ ...vg, wallCladdingPanelSize: "997", wallCladdingQty: "1" }, {})).toEqual({ ...w.NO_LEFTOVER, wallCladdingQty: "3" });
    const s6 = w.suggestion(vg)!;
    expect(w.settled({ ...vg, wallCladdingPanelSize: "", wallCladdingQty: "0" }, {})).toEqual({ ...w.NO_LEFTOVER, ...w.pickCard(s6.options.find((o) => o.size === s6.best)!) });
    // a newer offer: nothing but the cleared fields (as every change stored `wallCladdingLeftoverM2: ""` before)
    expect(w.settled(WW, {})).toEqual(w.NO_LEFTOVER);
  });

  it("another line empties format, quantity and plates", () => {
    const picked = { ...WW, ...w.qtyFields(w.bestOf(4.5)) };
    expect([w.setSupplier(picked, "hm"), w.setSupplier(picked, "ww"), w.setQty(""), w.setQty("4")]).toEqual([{ wallCladdingSupplier: "hm", wallCladdingPanelSize: "", wallCladdingQty: "", wallCladdingWwQty: "" }, {}, { wallCladdingQty: "0" }, { wallCladdingQty: "4" }]);
  });

  it("the work-time suggestion counts the floor per m² while the mode is on", () => {
    const rows = (dw: Record<string, unknown>) => (workTime(dw, {}, []).autoSuggestedTasks as { key: string; minutes: number; qty: number }[]).map((r) => [r.key, r.minutes, r.qty]);
    expect([rows({ addWallCladding: "on", wallCladdingArea: "4,54" }), rows({ wallCladdingArea: "4,5" }), rows({ addWallCladding: "on" })]).toEqual([[["wallCladdingFloor", 8, 4.5]], [], []]);
  });
});
