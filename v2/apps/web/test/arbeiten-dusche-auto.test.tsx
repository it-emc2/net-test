// Arbeiten: the enclosure and the curtain tick their installation task, as today's UI does
// (src/public/arbeitenAuto.js with the WORK_RULES of angebotscheck.js).
import { readFileSync } from "node:fs";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { showerChanges, syncTasks, toggleTask } from "../src/features/steps/arbeiten/rules.js";
import vorhang from "./fixtures/duschvorhang.json" with { type: "json" };
import { BASE, fakeServer, renderApp } from "./helpers.js";

const KEY = "t-0123456789abcdef01234567";
const offer = () => useOfferStore.getState().offer as Record<string, any>;
const LINE = { articleNumber: "X1", net: 10, qty: 1 };
const DA = { configurator: { lines: [LINE] } }, DV = { configurator: { lines: [LINE] } };
const DW = { umbauart: "wanne_dusche" };
// read as a file, not imported: the compiler need not work out the type of the catalogue (a path in
// a variable: a literal in `new URL(…, import.meta.url)` is taken for an asset by the bundler)
const json = (path: string): unknown => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const vigour = json("./fixtures/da-model-vigour.json");

describe("Arbeiten — the tasks of Duschabtrennung and Duschvorhang", () => {
  it("a configured enclosure ticks its installation, a configured curtain its own (with the Umbauart's tasks, in page order)", () => {
    expect(syncTasks(DW, undefined, { duschabtrennung: DA }).workTasks).toEqual(["remove_tub", "install_tray", "install_enclosure"]);
    expect(syncTasks(DW, undefined, { duschvorhang: DV }).workTasks).toEqual(["remove_tub", "install_tray", "install_shower_curtain"]);
    expect(syncTasks(DW, undefined, { duschabtrennung: DA, duschvorhang: DV }).workTasks).toEqual(["remove_tub", "install_tray", "install_shower_curtain", "install_enclosure"]);
  });

  it("a pick of the older Hassmann page counts as an enclosure; the curtain's lines in quickAdd do not", () => {
    expect(syncTasks(DW, undefined, { duschabtrennung: { quickAdd: [{ kind: "PANDELTUER", qty: 1, price: 900 }] } }).workTasks).toContain("install_enclosure");
    expect(syncTasks(DW, undefined, { duschabtrennung: { quickAdd: [{ kind: "config", group: "Duschvorhang", qty: 1, price: 32 }] } }).workTasks).not.toContain("install_enclosure");
  });

  it("nothing configured any more unticks them; the switches do not count (the configuration stays when off)", () => {
    const ticked = { ...DW, workTasks: ["remove_tub", "install_tray", "install_shower_curtain", "install_enclosure"] };
    expect(syncTasks(ticked, undefined, {}).workTasks).toEqual(["remove_tub", "install_tray"]);
    expect(syncTasks(ticked, undefined, { duschabtrennung: { ...DA, configEnabled: false }, duschvorhang: DV }).workTasks).toEqual(ticked.workTasks);
  });

  it("a task changed by hand stays as it is; „Abstandsprofil“ ticked by hand covers the enclosure", () => {
    const off = { ...DW, ...toggleTask(DW, "install_enclosure", false) };
    expect(syncTasks(off, undefined, { duschabtrennung: DA }).workTasks).toEqual(["remove_tub", "install_tray"]);
    const profile = { ...DW, ...toggleTask(DW, "install_distance_profile", true) };
    expect(syncTasks(profile, undefined, { duschabtrennung: DA }).workTasks).toEqual(["remove_tub", "install_tray", "install_distance_profile"]);
  });

  it("without an Umbauart (older offers) nothing is ticked; without the sections their tasks are not touched", () => {
    expect(syncTasks({}, undefined, { duschabtrennung: DA })).toEqual({});
    expect(syncTasks({ ...DW, workTasks: ["install_enclosure"] }).workTasks).toEqual(["remove_tub", "install_tray", "install_enclosure"]);
  });

  it("showerChanges: the section alone while the tasks stay; with a new task also the tasks and the work-time suggestion", () => {
    const base = { duschwanne: { ...DW, workTasks: ["remove_tub", "install_tray"] }, Arbeitszeit: {} };
    expect(showerChanges(base, { duschvorhang: { configurator: undefined } })).toEqual({ duschvorhang: { configurator: undefined } });
    const out = showerChanges(base, { duschabtrennung: DA });
    expect(out.duschabtrennung).toEqual(DA);
    expect(out.duschwanne!.workTasks).toEqual(["remove_tub", "install_tray", "install_enclosure"]);
    expect((out.Arbeitszeit!.autoSuggestedTasks as { key: string }[]).map((r) => r.key)).toContain("install_enclosure");
  });
});

describe("Arbeiten — a choice on the steps ticks the task", () => {
  it("Duschvorhang switched on: „Einbau eines Duschvorhangs“ is ticked", async () => {
    fakeServer({ ...BASE, "GET /api/vorhang/products": { body: vorhang.catalog } });
    renderApp(`/deal/${KEY}/bu/Duschvorhang`);
    await screen.findByRole("heading", { name: "Duschvorhang" });
    useOfferStore.getState().patch("duschwanne" as never, DW as never);
    await userEvent.setup().click(screen.getByRole("switch", { name: "Duschvorhang" }));
    await waitFor(() => expect(offer().duschwanne.workTasks).toEqual(["remove_tub", "install_tray", "install_shower_curtain"]));
    expect(offer().duschwanne.manualTasks ?? []).toEqual([]); // ticked by the rule, not by hand
  });

  it("Duschabtrennung with a complete enclosure: „Einbau der Duschabtrennung“ is ticked", async () => {
    fakeServer({ ...BASE, "GET /api/da-config/model/vigour": { body: vigour }, "POST /api/bitrix/log-action": { body: { ok: true } } });
    renderApp(`/deal/${KEY}/bu/DuschabtrennungNeu`);
    await screen.findByRole("heading", { name: "Duschabtrennung" });
    useOfferStore.getState().patch("duschwanne" as never, DW as never);
    const user = userEvent.setup();
    await user.click(screen.getByRole("switch", { name: "Duschabtrennung" }));
    const card = () => screen.getAllByTestId("da-card")[0]!;
    await waitFor(() => expect(within(card()).getByTestId("da-step")).toBeTruthy());
    const title = (o: Element) => (o.querySelector('[data-part="title"]')?.textContent ?? "").trim();
    for (const pick of ["Nischenlösung", "Pendeltür 1-teilig", "Serie 1.0 VIGOUR", "Linke Ausführung"])
      await user.click(Array.from(within(card()).getByTestId("da-options").querySelectorAll("button")).find((o) => title(o) === pick)!);
    const row = within(card()).getAllByTestId("da-part")[0]!.querySelectorAll('[data-part="row"]')[0] as HTMLElement;
    await user.click(within(row).getByRole("button", { name: /^\s*800\s*$/ }));
    await waitFor(() => expect(offer().duschwanne.workTasks).toEqual(["remove_tub", "install_tray", "install_enclosure"]));
  });
});
