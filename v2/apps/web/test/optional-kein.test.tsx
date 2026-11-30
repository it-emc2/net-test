// „Kein Duschsystem“ / „Kein Thermostat“ (owner 2026-11-30): an explicit answer in Optionale
// Produkte, mutually exclusive with the products of its category; v2-only fields
// `optional.optShowerNone` / `optional.optThermoNone` (src/features/steps/optional/none.ts).
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { check } from "../src/features/steps/angebotscheck/rules.js";
import { optChanges } from "../src/features/steps/arbeiten/rules.js";
import { NONE_FIELD, noneBlocked } from "../src/features/steps/optional/none.js";
import {
  NO_UI, cardOn, changedFields, chips, chooseNone, closeCard, isOn, openCard, optionalProblem, removeChip, setMount, toggleProduct, type State,
} from "../src/features/steps/optional/rules.js";
import { statuses } from "../src/features/steps/status.js";
import arbeiten from "./fixtures/arbeiten.json" with { type: "json" };
import { BASE, fakeServer, renderApp } from "./helpers.js";

const empty = (): State => ({ opt: {}, ui: NO_UI });
const thermoField = NONE_FIELD.THERMO, showerField = NONE_FIELD.SHOWER;

describe("rules: „Kein …“ and the products exclude each other", () => {
  it("„Kein Thermostat“ unticks the thermostat; a thermostat takes „Kein“ back", () => {
    let s = toggleProduct(empty(), "DEPTB");
    expect(isOn(s.opt, "DEPTB")).toBe(true);
    s = chooseNone(s, "THERMO");
    expect(s.opt["optThermo[]"]).toBeUndefined();
    expect(s.opt.qty_DEPTB).toBe("0");
    expect(s.opt[thermoField]).toBe(true);
    s = toggleProduct(s, "CLTB");
    expect(isOn(s.opt, "CLTB")).toBe(true);
    expect(thermoField in s.opt).toBe(false);
  });

  it("choosing it again takes it back (nothing chosen)", () => {
    const s = chooseNone(chooseNone(empty(), "THERMO"), "THERMO");
    expect(thermoField in s.opt).toBe(false);
  });

  it("„Kein Duschsystem“ unticks the systems and the hose and clears where the tap sits", () => {
    let s = setMount(empty(), "direkt");
    s = toggleProduct(s, "STRAYT");
    s = chooseNone(s, "SHOWER");
    expect(s.opt["optShower[]"]).toBeUndefined();
    expect(s.opt.showerMount).toBeUndefined();
    expect(s.opt[showerField]).toBe(true);
    // answering where the tap sits again means a shower system comes: „Kein“ goes
    s = setMount(s, "direkt");
    expect(showerField in s.opt).toBe(false);
  });

  it("„versetzt“: „Kein Thermostat“ is blocked with a reason; „Kein Duschsystem“ also removes the thermostat that came with it", () => {
    let s = setMount(empty(), "versetzt");
    expect(isOn(s.opt, "DESIBS160")).toBe(true);
    expect(isOn(s.opt, "CLTB")).toBe(true); // auto-picked
    expect(noneBlocked(s.opt, "THERMO")).toMatch(/versetzt/);
    expect(chooseNone(s, "THERMO")).toBe(s);
    s = chooseNone(s, "SHOWER");
    expect(isOn(s.opt, "DESIBS160")).toBe(false);
    expect(isOn(s.opt, "CLTB")).toBe(false);
    expect(s.ui.autoThermo).toBeNull();
    expect(noneBlocked(s.opt, "THERMO")).toBeNull();
  });

  it("„Kein Thermostat“ first, then „versetzt“: the required thermostat comes and „Kein“ goes", () => {
    let s = chooseNone(empty(), "THERMO");
    s = setMount(s, "versetzt");
    expect(isOn(s.opt, "CLTB")).toBe(true);
    expect(thermoField in s.opt).toBe(false);
  });

  it("the card stays on with the answer; the bar shows it and removes it; no mount question for „Kein Duschsystem“", () => {
    let s = openCard(empty(), "SHOWER");
    s = chooseNone(s, "SHOWER");
    s = closeCard(s, "SHOWER");
    expect(cardOn(s, "SHOWER")).toBe(true);
    expect(optionalProblem(s)).toBeNull();
    const chip = chips(s).find((c) => c.cat === "SHOWER")!;
    expect(chip.text).toBe("Kein Duschsystem");
    s = removeChip(s, chip);
    expect(showerField in s.opt).toBe(false);
    expect(cardOn(s, "SHOWER")).toBe(false);
  });

  it("the tasks the products had added go through the existing path; a task ticked by hand stays", () => {
    const offer = (opt: Record<string, unknown>, manual: string[] = []) => ({ activeOffer: "bu", duschwanne: { umbauart: "ohne_rueckbau", workTasks: [], manualTasks: manual }, optional: opt });
    let s = setMount(empty(), "direkt");
    s = toggleProduct(toggleProduct(s, "STRAYT"), "DEPTB");
    const withProducts = optChanges(offer({}), changedFields({}, s.opt)).duschwanne!.workTasks as string[];
    expect(withProducts).toEqual(expect.arrayContaining(["replace_thermostat", "replace_shower_with_thermo"]));
    const before = s.opt;
    s = chooseNone(chooseNone(s, "SHOWER"), "THERMO");
    const o = { ...offer(before), duschwanne: { umbauart: "ohne_rueckbau", workTasks: withProducts } };
    const dw = optChanges(o, changedFields(before, s.opt)).duschwanne!;
    expect(["workTasks" in dw, dw.workTasks]).toEqual([true, undefined]); // both tasks gone: no task left (not stored when none)
    // ticked by hand on Arbeiten: left alone
    const manual = { ...o, duschwanne: { ...o.duschwanne, manualTasks: ["replace_thermostat"] } };
    expect(optChanges(manual, changedFields(before, s.opt)).duschwanne!.workTasks).toEqual(["replace_thermostat"]);
  });
});

describe("Angebotscheck and step status: „Kein …“ counts as answered", () => {
  const price = { services: { lines: [{ id: "x", lineTotal: 1 }], sum: 1 }, materials: { lines: [] }, optionalDisplayUI: { lines: [] } };
  const row = (opt: Record<string, unknown>, task: string) => check({ duschwanne: { umbauart: "ohne_rueckbau", workTasks: [task] }, optional: opt }, price).groups.flatMap((g) => g.rows).find((r) => r.id === `arbeit-${task}`)!;
  it("a thermostat task without a product: missing — unless „Kein Thermostat“ was chosen", () => {
    expect(row({}, "replace_thermostat").status).toBe("rot");
    const r = row({ [thermoField]: true }, "replace_thermostat");
    expect([r.status, r.details]).toEqual(["gruen", ["„Kein Thermostat“ gewählt."]]);
  });
  it("both shower-system tasks read „Kein Duschsystem“", () => {
    expect(row({ [showerField]: true }, "replace_shower_no_thermo").status).toBe("gruen");
    expect(row({ [showerField]: true }, "replace_shower_with_thermo").status).toBe("gruen");
    expect(row({ [thermoField]: true }, "replace_shower_with_thermo").status).toBe("rot"); // the other answer does not count
  });
  it("Optionale Produkte is done with only a „Kein …“ answer", () => {
    expect(statuses("bu", { optional: {} }, null).Optional?.kind).toBe("open");
    expect(statuses("bu", { optional: { [thermoField]: true } }, null).Optional?.kind).toBe("done");
  });
});

describe("screen: the „Kein …“ tile", () => {
  const KEY = "t-0123456789abcdef01234567";
  const optional = () => (useOfferStore.getState().offer as Record<string, any>).optional ?? {};
  const card = (id: string) => screen.getAllByTestId("opt-card").find((c) => c.dataset.id === id)!;
  async function open() {
    fakeServer({ ...BASE, "GET /admin/api/config/public": { body: arbeiten.config } });
    renderApp(`/deal/${KEY}/bu/Optional`);
    await screen.findByRole("heading", { name: "Optionale Produkte" });
  }

  it("first tile of „Austausch eines Thermostates“: ticking it stores the answer and unticks the product", async () => {
    const user = userEvent.setup();
    await open();
    await user.click(card("THERMO"));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("checkbox", { name: /AP-Brause-Thermostat clivia/ }));
    const tiles = dialog.querySelectorAll('[data-testid="opt-none"], [data-testid="opt-tile"]');
    expect((tiles[0] as HTMLElement).dataset.testid).toBe("opt-none"); // the first option
    const none = within(dialog).getByRole("checkbox", { name: /Kein Thermostat/ });
    await user.click(none);
    await waitFor(() => expect(optional()[thermoField]).toBe(true));
    expect(none).toBeChecked();
    expect(optional()["optThermo[]"]).toBeUndefined();
    expect(within(dialog).getByRole("checkbox", { name: /AP-Brause-Thermostat clivia/ })).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: "Fertig" }));
    expect(card("THERMO")).toHaveAttribute("aria-pressed", "true");
    expect(card("THERMO").querySelector('[data-part="badge"]')).toHaveTextContent("Kein");
    expect(within(screen.getByTestId("opt-bar")).getByText("Kein Thermostat")).toBeInTheDocument();
  });

  it("„versetzt“: „Kein Thermostat“ is disabled and says why; „Kein Duschsystem“ is the first tile of its dialog", async () => {
    const user = userEvent.setup();
    await open();
    await user.click(card("SHOWER"));
    let dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("checkbox", { name: /Kein Duschsystem/ })).not.toBeChecked();
    await user.click(dialog.querySelector('input[type="radio"][value="versetzt"]')!);
    await user.click(screen.getByRole("button", { name: "Fertig" }));
    await user.click(card("THERMO"));
    dialog = screen.getByRole("dialog");
    const none = within(dialog).getByRole("checkbox", { name: /Kein Thermostat/ });
    expect(none).toBeDisabled();
    expect(none).toHaveAccessibleDescription(/Armatur sitzt versetzt/);
  });
});
