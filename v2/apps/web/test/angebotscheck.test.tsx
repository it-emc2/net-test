// Angebotscheck must show what today's UI does for the same offer and price, and store the same.
// Reference: fixtures/angebotscheck.json, recorded from today's UI by
// v2/scripts/capture-angebotscheck.cjs — every scenario with the offer and the price its rows
// were drawn from, then the answers given on the page with what they stored.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { KA_CHECK_TEXT, acknowledged, check, wvPanels } from "../src/features/steps/angebotscheck/rules.js";
import { statuses } from "../src/features/steps/status.js";
import reference from "./fixtures/angebotscheck.json" with { type: "json" };
import { BASE, fakeServer, renderApp } from "./helpers.js";

const KEY = "t-0123456789abcdef01234567";
type Obj = Record<string, unknown>;
interface RowView { status: string; title: string; details: string[]; target: string; ack?: { id: string; on: boolean }; question?: { task: string; answer: string } }
interface View { heading: string; text: string; status: string; head: string; groups: { title: string; status: string; counts: string[]; rows: RowView[] }[]; empty: string }
interface Scenario { name: string; offer: Obj; price: Obj; view: View; answers: { answer: string[]; stored: Obj; view: View }[] }

const flat = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const sortKeys = (v: unknown): unknown => (Array.isArray(v) ? v.map(sortKeys) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v as Obj).sort().map((k) => [k, sortKeys((v as Obj)[k])])) : v);
const same = (a: unknown, b: unknown) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
const changed = (base: Obj, now: Obj) => Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(now)])].filter((k) => !same(base[k], now[k])).map((k) => [k, k in now ? now[k] : "<removed>"]));
/** the offer of a scenario: today's new offer with the scenario's sections */
const offerOf = (s: Scenario): Obj => { const o: Obj = { ...structuredClone(reference.base as Obj) }; for (const [k, v] of Object.entries(s.offer)) { if (v === "<removed>") delete o[k]; else o[k] = structuredClone(v); } return o; };
const offer = () => useOfferStore.getState().offer as unknown as Obj;

async function open(s: Scenario) {
  const server = fakeServer({ ...BASE, [`GET /api/deals/${KEY}/draft`]: { body: { dealId: KEY, offerType: "bu", payload: offerOf(s), revision: 3, updatedAt: "2026-11-12T10:00:00Z" } }, "POST /api/price": { body: s.price } });
  renderApp(`/deal/${KEY}/bu/Angebotscheck`);
  await screen.findByRole("heading", { name: s.view.heading });
  return server;
}
const part = (el: Element, name: string) => flat(el.querySelector(`[data-part="${name}"]`)?.textContent);
function shown(): Pick<View, "status" | "head" | "groups"> {
  const head = screen.getByTestId("check-head");
  return {
    status: head.dataset.status!, head: flat(head.textContent).replace(/ · Preis wird berechnet …$/, ""),
    groups: screen.queryAllByTestId("check-group").map((g) => ({
      title: part(g, "title"), status: g.dataset.status!,
      counts: Array.from(g.querySelectorAll<HTMLElement>('[data-part="count"]')).map((c) => `${c.dataset.status} ${flat(c.textContent).replace(/\D/g, "")}`),
      rows: within(g).getAllByTestId("check-row").map((r) => {
        const box = r.querySelector<HTMLInputElement>('input[type="checkbox"]'), buttons = Array.from(r.querySelectorAll<HTMLElement>("button"));
        const link = r.querySelector<HTMLElement>("a")!;
        return {
          status: r.dataset.status!, title: part(r, "title"), details: Array.from(r.querySelectorAll('[data-part="detail"]')).map((d) => flat(d.textContent)), target: link.dataset.target!,
          ...(box ? { ack: { id: r.dataset.row!, on: box.checked } } : {}),
          ...(buttons.length ? { question: { task: r.dataset.row!.replace(/^rueckbau-/, ""), answer: buttons.find((b) => b.getAttribute("aria-pressed") === "true")?.textContent?.toLowerCase() ?? "" } } : {}),
        };
      }),
    })),
  };
}
const expected = (v: View) => ({ status: v.status, head: v.head, groups: v.groups });

describe("Angebotscheck shows what today's UI does", () => {
  it.each((reference.scenarios as unknown as Scenario[]).map((s) => [s.name, s] as const))("%s", async (_name, s) => {
    await open(s);
    expect(screen.getByText(s.view.text)).toBeTruthy();
    await waitFor(() => expect(shown()).toEqual(expected(s.view)));
    expect(useOfferStore.getState().version).toBe(0); // looking at the check changes nothing in the offer
    const user = userEvent.setup(), before = structuredClone(offer());
    for (const a of s.answers) {
      const [kind, what, value] = a.answer;
      if (kind === "ack") await user.click(within(screen.getAllByTestId("check-row").find((r) => part(r, "title") === what)!).getByRole("checkbox"));
      else await user.click(within(screen.getAllByTestId("check-row").find((r) => r.dataset.row === `rueckbau-${what}`)!).getByRole("button", { name: value === "ja" ? "Ja" : "Nein" }));
      await waitFor(() => expect(shown()).toEqual(expected(a.view)));
      expect(changed(before, offer()), `stored after ${a.answer.join(" ")}`).toEqual(a.stored);
    }
  });
});

describe("Angebotscheck — rules and what goes beyond the recordings", () => {
  const first = (reference.scenarios as unknown as Scenario[])[0]!;
  it("a row leads to the step that fixes it", async () => {
    const router = await (async () => { fakeServer({ ...BASE, "POST /api/price": { body: first.price } }); return renderApp(`/deal/${KEY}/bu/Angebotscheck`); })();
    const row = (await screen.findAllByTestId("check-row")).find((r) => part(r, "title") === "Anfahrt erfasst")!;
    await userEvent.setup().click(within(row).getByRole("link"));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/deal/${KEY}/bu/Arbeitszeit`));
  });

  it("without a price there is nothing to judge the material by — and nothing breaks", () => {
    const r = check(null, null);
    expect(r.status).toBe("rot");
    expect(r.groups.map((g) => g.rows.length > 0)).toEqual([true, true, true, false]); // „Antrag Pflegekasse“ only while its step is shown
  });

  it("\"Nicht nötig\" is stored per row and taken back without a trace", () => {
    const o = { zusammenfassung: { checkAck: { umbauart: true } } };
    expect(acknowledged(o, "wc-zubehoer", true)).toEqual({ checkAck: { umbauart: true, "wc-zubehoer": true } });
    expect(acknowledged(o, "umbauart", false)).toEqual({ checkAck: {} });
  });

  it("Sonderdruck asks for the Konfigurations-Nr. until it is entered", () => {
    const materials = { lines: [{ productId: "V3WVK999", category: "Wandverkleidung", qty: 2, lineTotal: 10 }] };
    const row = (nr: string) => check({ wandverkleidung: { wvSonderConfigNr: nr } }, { materials }).groups[1]!.rows.find((x) => x.id === "wandverkleidung-konfigurationsnr")!;
    expect(wvPanels(materials)).toBe(2);
    expect(row("").status).toBe("gelb");
    expect(row("K-123").status).toBe("gruen");
  });

  it("a material line without article number or without price is named", () => {
    const rows = check({}, { materials: { lines: [{ label: "Freier Posten", qty: 1, lineTotal: 0 }] } }).groups[1]!.rows;
    expect(rows.find((x) => x.id === "material-ohne-artikelid")!.details).toEqual(["Ohne Artikel-ID: Freier Posten"]);
    expect(rows.find((x) => x.id === "material-ohne-preis")!.details).toEqual(["Preis 0,00 €: Freier Posten"]);
  });
});

describe("Angebotscheck — „Antrag Pflegekasse“ (owner 2026-12-03, v2 only)", () => {
  const KK = { payer: "Kassenkunde", pflegekasseAntrag: "Nein", pflegekasseEmc2Antrag: "Ja" };
  const kaRows = (o: Obj, shown = true) => check(o, null, { kassenantrag: shown }).groups.find((g) => g.key === "kassenantrag")!;
  const row = (o: Obj, id: string) => kaRows(o).rows.find((r) => r.id === id);

  it("nothing answered: two yellow rows leading to the step; never red", () => {
    const g = kaRows({ Kundendaten: KK });
    expect(g.title).toBe("Antrag Pflegekasse");
    expect(g.rows.map((r) => [r.title, r.status, r.target, r.details])).toEqual([
      ["Antrag Pflegekasse: vorhandene Ausstattung", "gelb", "Kassenantrag", [KA_CHECK_TEXT.existing]],
      ["Antrag Pflegekasse: Pflegesituation", "gelb", "Kassenantrag", ["Nicht beantwortet: Wer hilft heute beim Waschen?"]],
    ]);
    expect(KA_CHECK_TEXT.existing).toBe("Nicht beantwortet: Was ist schon vorhanden? Kassen lehnen ab, wenn schon eine Dusche vorhanden ist und der Antrag dazu nichts sagt.");
    expect(g.status).toBe("gelb");
  });

  it("an existing shower without a reason; with a reason, the rows are green", () => {
    expect(row({ kassenantrag: { existing: ["dusche"], helper: "niemand" } }, "kassenantrag-vorhanden")).toMatchObject({ status: "gelb", details: ["Eine Dusche ist schon vorhanden – bitte angeben, warum sie nicht ausreicht."] });
    expect(row({ kassenantrag: { existing: ["ebenerdige-dusche"], showerWhy: ["Einstieg zu hoch"], helper: "niemand" } }, "kassenantrag-vorhanden")!.status).toBe("gruen");
    expect(row({ kassenantrag: { existing: ["nichts"], helper: "angehoerige", helpFrequency: "taeglich" } }, "kassenantrag-pflegesituation")!.status).toBe("gruen");
  });

  it("two insured persons: person 2's care situation is checked too, marked", () => {
    const kd = { ...KK, twoPersons: "8360", partnerPflegegrad: "2" };
    expect(row({ Kundendaten: kd, kassenantrag: { existing: ["nichts"], helper: "niemand", p2: { helper: "angehoerige" } } }, "kassenantrag-pflegesituation"))
      .toMatchObject({ status: "gelb", details: ["Person 2: Nicht beantwortet: Wie oft wird geholfen?"] });
    expect(row({ Kundendaten: kd, kassenantrag: { existing: ["nichts"], helper: "niemand", p2: { helper: "niemand" } } }, "kassenantrag-pflegesituation")!.status).toBe("gruen");
    // without a Pflegegrad of person 2 its answers are not checked
    expect(row({ Kundendaten: { ...kd, partnerPflegegrad: "" }, kassenantrag: { existing: ["nichts"], helper: "niemand" } }, "kassenantrag-pflegesituation")!.status).toBe("gruen");
  });

  it("„Wie oft wird geholfen?“ unanswered while someone helps: a yellow hint (owner 2026-12-04, never blocking)", () => {
    expect(row({ kassenantrag: { existing: ["nichts"], helper: "pflegedienst" } }, "kassenantrag-pflegesituation"))
      .toMatchObject({ status: "gelb", details: ["Nicht beantwortet: Wie oft wird geholfen?"] });
    expect(row({ kassenantrag: { existing: ["nichts"], helper: "niemand" } }, "kassenantrag-pflegesituation")!.status).toBe("gruen");
  });

  it("like-for-like: shower → shower and bathtub → bathtub warn; tub → shower never; a reason for the existing shower answers shower → shower", () => {
    const ka = { existing: ["nichts"], helper: "niemand" };
    const like = (tasks: string[], k: Obj = ka) => row({ duschwanne: { workTasks: tasks }, kassenantrag: k }, "kassenantrag-gleiche-art");
    expect(like(["remove_showertub", "install_tray"])).toMatchObject({ status: "gelb", title: "Antrag Pflegekasse: Ersatz gleicher Art", target: "Kassenantrag",
      details: ["Ersatz gleicher Art (z. B. Dusche gegen Dusche) – Kassen lehnen das häufig als Modernisierung ab. Bitte im Antrag begründen, warum der Tausch pflegebedingt nötig ist."] });
    expect(like(["remove_tub", "install_bathtub"])!.status).toBe("gelb");
    expect(like(["remove_tub", "install_tray"])).toBeUndefined();
    expect(like(["install_tray"])).toBeUndefined();
    expect(like(["remove_showertub", "install_tray"], { existing: ["dusche"], showerWhy: ["Zu eng für Hilfe oder Sitz"], helper: "niemand" })!.status).toBe("gruen");
  });

  it("absent when the step is not shown (Selbstzahler, other types, switch off — the caller decides with the step list's rule)", () => {
    const o = { Kundendaten: { ...KK }, duschwanne: { workTasks: ["remove_showertub", "install_tray"] } };
    expect(kaRows(o, false).rows).toEqual([]);
    expect(check(o, null).groups.find((g) => g.key === "kassenantrag")!.rows).toEqual([]);
    // the step list status counts the rows only with the switch on and the step shown
    const open = (flag: boolean, kd: Obj) => statuses("bu", { ...o, Kundendaten: kd }, {}, (k) => flag && k === "KASSENANTRAG").Angebotscheck;
    const base = open(false, KK) as { open?: number };
    expect((open(true, KK) as { open: number }).open).toBe((base.open ?? 0) + 3);
    expect(open(true, { ...KK, payer: "Selbstzahler" })).toEqual(base);
  });

  it("on the page: the group appears for a Kassenkunde with the step shown and the switch on; not for a Selbstzahler", async () => {
    const CONFIG = { "GET /admin/api/config/public": { body: { LABOR_RATE_KK: 69.5, KASSENANTRAG: true } } };
    const draft = (kd: Obj) => ({ body: { dealId: KEY, offerType: "bu", payload: { ...structuredClone(reference.base as Obj), Kundendaten: { ...(reference.base as Obj).Kundendaten as Obj, ...kd } }, revision: 3, updatedAt: "2026-11-12T10:00:00Z" } });
    fakeServer({ ...BASE, ...CONFIG, [`GET /api/deals/${KEY}/draft`]: draft(KK), "POST /api/price": { body: (reference.scenarios as unknown as Scenario[])[0]!.price } });
    renderApp(`/deal/${KEY}/bu/Angebotscheck`);
    const group = await screen.findByRole("region", { name: "Antrag Pflegekasse" });
    const rows = within(group).getAllByTestId("check-row");
    expect(rows.map((r) => [part(r, "title"), r.dataset.status, r.querySelector("a")!.dataset.target])).toEqual([
      ["Antrag Pflegekasse: vorhandene Ausstattung", "gelb", "Kassenantrag"],
      ["Antrag Pflegekasse: Pflegesituation", "gelb", "Kassenantrag"],
    ]);
  });

  it("… and not for a Selbstzahler", async () => {
    const CONFIG = { "GET /admin/api/config/public": { body: { LABOR_RATE_KK: 69.5, KASSENANTRAG: true } } };
    const payload = { ...structuredClone(reference.base as Obj), Kundendaten: { ...(reference.base as Obj).Kundendaten as Obj, ...KK, payer: "Selbstzahler" } };
    fakeServer({ ...BASE, ...CONFIG, [`GET /api/deals/${KEY}/draft`]: { body: { dealId: KEY, offerType: "bu", payload, revision: 3, updatedAt: "2026-11-12T10:00:00Z" } }, "POST /api/price": { body: (reference.scenarios as unknown as Scenario[])[0]!.price } });
    renderApp(`/deal/${KEY}/bu/Angebotscheck`);
    await screen.findAllByTestId("check-row");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole("region", { name: "Antrag Pflegekasse" })).toBeNull();
  });
});
