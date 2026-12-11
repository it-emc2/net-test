// Kassenantrag vor Ort (KASSENANTRAG-PLAN §15/§16): the step „Antrag Pflegekasse“ (until 2026-12-02 a
// card with a switch in Kundendaten), the Kasse suggestions and the admin chip list. A NEW feature — no
// recording of today's UI; the stored shape is the contract's (@oc/domain WizardPayloadSchema `kassenantrag`).
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkStep, useOfferStore } from "../src/features/offer/index.js";
import { checkKundendaten } from "../src/features/steps/kundendaten/required.js";
import { setCustomerMode } from "../src/shared/lib/customer-mode.js";
import { BASE, fakeServer, renderApp, showAllSteps, type Reply } from "./helpers.js";
import { fillOwnField, setMonth } from "./controls.js";

// jsdom draws no pictures: the reducer hands the chosen file on as it is
vi.mock("../src/shared/lib/photo-reduce.js", () => ({
  reducePhoto: async (file: File) => (file.type === "image/jpeg" || file.type === "image/png" ? { blob: file, mime: file.type, name: file.name } : null),
}));

const KEY = "t-0123456789abcdef01234567";
const ON = { "GET /admin/api/config/public": { body: { LABOR_RATE_KK: 69.5, KASSENANTRAG: true } } };
const OFF = { "GET /admin/api/config/public": { body: { LABOR_RATE_KK: 69.5 } } };
const offer = () => useOfferStore.getState().offer as Record<string, any>;
const ka = () => offer().kassenantrag;
afterEach(() => { vi.unstubAllGlobals(); setCustomerMode(false); });

const serverFor = (handlers: Record<string, Reply | ((b: unknown) => Reply)> = {}) => fakeServer({
  ...BASE, ...ON,
  "GET /api/kassenantrag/chips": { body: { chips: ["In die Wanne einsteigen", "Toilette zu niedrig"] } },
  "POST /api/kassenantrag/chips/propose": { body: { ok: true, added: true } },
  "POST /api/kassenantrag/files": { status: 201, body: { id: "a".repeat(24), name: "bad.jpg", mime: "image/jpeg", size: 1 } },
  "DELETE /api/kassenantrag/files/*": { body: { ok: true } },
  ...handlers,
});
async function open(type: string, handlers: Record<string, Reply | ((b: unknown) => Reply)> = {}) {
  const server = serverFor(handlers);
  const router = renderApp(`/deal/${KEY}/${type}/Kundendaten`);
  await screen.findByRole("heading", { name: "Kontaktdaten des Kunden" });
  return Object.assign(server, { router });
}
const radio = async (group: string, value: string) => userEvent.click(within(screen.getByRole("group", { name: group })).getByRole("radio", { name: value }));
const kassenkunde = () => radio("Ist der Kunde Selbstzahler oder Kassenkunde?", "Kassenkunde");
const APPLIED = "Antrag auf Zuschuss bei Pflegekasse gestellt?", MAY = "Darf EmC2 für Sie diesen Antrag stellen?";
/** Kundendaten: Kassenkunde, no application yet, EmC2 may apply — the step exists */
async function letEmc2Apply() {
  await kassenkunde();
  await radio(APPLIED, "Nein");
  await radio(MAY, "Ja");
}
const nav = () => screen.getByRole("navigation", { name: "Schritte" });
const stepLink = () => within(nav()).queryByRole("link", { name: /^Antrag Pflegekasse/ });
const stepNames = () => { showAllSteps(nav()); return within(nav()).getAllByRole("link").map((a) => (a.getAttribute("aria-label") ?? "").split(" – ")[0]); };
const settle = () => new Promise((r) => setTimeout(r, 50));
/** to the step through the step list; the questions are there at once */
async function toStep() {
  await waitFor(() => expect(stepLink()).toBeTruthy());
  await userEvent.click(stepLink()!);
  return screen.findByRole("group", { name: "Was fällt Ihnen im Bad heute schwer?" });
}

describe("Kassenantrag: when the step „Antrag Pflegekasse“ exists", () => {
  it("absent by default (Badumbau, Kassenkunde, nothing answered)", async () => {
    await open("bu");
    await kassenkunde();
    await settle();
    expect(stepLink()).toBeNull();
    expect(ka()).toBeUndefined();
  });

  it("absent with „Antrag gestellt?“ Ja and with „Darf EmC2 …?“ Nein", async () => {
    await open("bu");
    await kassenkunde();
    await radio(APPLIED, "Ja");
    await settle();
    expect(stepLink()).toBeNull();
    await radio(APPLIED, "Nein");
    await radio(MAY, "Nein");
    await settle();
    expect(stepLink()).toBeNull();
  });

  it("present with Nein + Ja, right before the Angebotscheck; gone again when an answer changes", async () => {
    await open("bu");
    await letEmc2Apply();
    await waitFor(() => expect(stepLink()).toBeTruthy());
    const names = stepNames();
    expect(names[names.indexOf("Kosten") + 1]).toBe("Antrag Pflegekasse");
    expect(names[names.indexOf("Antrag Pflegekasse") + 1]).toBe("Angebotscheck");
    await radio(MAY, "Nein");
    await waitFor(() => expect(stepLink()).toBeNull());
    await radio(MAY, "Ja");
    await waitFor(() => expect(stepLink()).toBeTruthy());
    await radio(APPLIED, "Ja");
    await waitFor(() => expect(stepLink()).toBeNull());
  });

  it("absent for a Selbstzahler", async () => {
    await open("bu");
    await letEmc2Apply();
    await waitFor(() => expect(stepLink()).toBeTruthy());
    await radio("Ist der Kunde Selbstzahler oder Kassenkunde?", "Selbstzahler");
    await waitFor(() => expect(stepLink()).toBeNull());
  });

  it("absent for another offer type (Badewannentür of a Kassenkunde with Nein + Ja)", async () => {
    await open("bwt");
    await letEmc2Apply();
    await settle();
    expect(stepLink()).toBeNull();
    expect(stepNames()).not.toContain("Antrag Pflegekasse");
  });

  it("absent while the switch is not in the public config", async () => {
    await open("bu", OFF);
    await letEmc2Apply();
    await settle();
    expect(stepLink()).toBeNull();
  });

  it("the card is no longer in Kundendaten (no switch there), also with Nein + Ja", async () => {
    await open("bu");
    await letEmc2Apply();
    await waitFor(() => expect(stepLink()).toBeTruthy());
    expect(screen.queryByTestId("kassenantrag")).toBeNull();
    expect(screen.queryByRole("switch", { name: "Antrag an die Pflegekasse vorbereiten" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Was fällt Ihnen im Bad heute schwer?" })).toBeNull();
  });

  it("the address of the hidden step falls back to the first step", async () => {
    const server = serverFor();
    const router = renderApp(`/deal/${KEY}/bu/Kassenantrag`);
    await waitFor(() => expect(router.state.location.pathname).toBe(`/deal/${KEY}/bu/Kundendaten`));
    await screen.findByRole("heading", { name: "Kontaktdaten des Kunden" });
    expect(server.count("GET /admin/api/config/public")).toBeGreaterThan(0);
  });

  it("an offer that has the step opens on it (reload); without the switch the same address falls back", async () => {
    const draft = { body: { dealId: KEY, revision: 3, offerType: "bu", payload: { activeOffer: "bu", Kundendaten: { payer: "Kassenkunde", pflegekasseAntrag: "Nein", pflegekasseEmc2Antrag: "Ja" } }, updatedAt: "2026-12-01T10:00:00.000Z", updatedBy: "ap@example.test" } };
    serverFor({ "GET /api/deals/*/draft": draft });
    const router = renderApp(`/deal/${KEY}/bu/Kassenantrag`);
    await screen.findByRole("group", { name: "Was fällt Ihnen im Bad heute schwer?" });
    expect(router.state.location.pathname).toBe(`/deal/${KEY}/bu/Kassenantrag`);
  });

  it("… and falls back when the switch is off", async () => {
    const draft = { body: { dealId: KEY, revision: 3, offerType: "bu", payload: { activeOffer: "bu", Kundendaten: { payer: "Kassenkunde", pflegekasseAntrag: "Nein", pflegekasseEmc2Antrag: "Ja" } }, updatedAt: "2026-12-01T10:00:00.000Z", updatedBy: "ap@example.test" } };
    serverFor({ ...OFF, "GET /api/deals/*/draft": draft });
    const router = renderApp(`/deal/${KEY}/bu/Kassenantrag`);
    await screen.findByRole("heading", { name: "Kontaktdaten des Kunden" });
    expect(router.state.location.pathname).toBe(`/deal/${KEY}/bu/Kundendaten`);
    expect(screen.queryByTestId("kassenantrag")).toBeNull();
  });
});

describe("Kassenantrag: Weiter / Zurück", () => {
  it("hidden: Kundendaten → Arbeiten and back, the step is skipped", async () => {
    await open("bu");
    await kassenkunde();
    await settle();
    expect(screen.getByRole("link", { name: "Weiter zu Arbeiten" })).toBeTruthy();
    await userEvent.click(within(nav()).getByRole("link", { name: /^Arbeiten/ }));
    expect(await screen.findByRole("link", { name: "Zurück zu Kundendaten" })).toBeTruthy();
  });
  it("shown: Kundendaten still leads to Arbeiten; the step sits between Kosten and Angebotscheck", async () => {
    await open("bu");
    await letEmc2Apply();
    await waitFor(() => expect(stepLink()).toBeTruthy());
    expect(screen.getByRole("link", { name: "Weiter zu Arbeiten" })).toBeTruthy();
    await toStep();
    expect(screen.getByRole("link", { name: "Zurück zu Kosten" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Weiter zu Angebotscheck" })).toBeTruthy(); // nothing on the step blocks it
  });
});

describe("Kassenantrag: the answers on the step", () => {
  it("the questions without a switch; the first answer stores the whole shape with `on: true`", async () => {
    await open("bu");
    await letEmc2Apply();
    const hard = await toStep();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.getByText("Antrag an die Pflegekasse vorbereiten")).toBeTruthy();
    expect(screen.getByText("Geht ans Büro, nicht an die Kasse. Jede Angabe ist freiwillig – was fehlt, klärt das Büro.")).toBeTruthy();
    expect(ka()).toBeUndefined(); // opening the step stores nothing
    await waitFor(() => expect(within(hard).getByText("Toilette zu niedrig")).toBeTruthy());
    await userEvent.click(within(hard).getByText("Toilette zu niedrig"));
    expect(ka()).toEqual({
      on: true, hard: ["Toilette zu niedrig"], entryBeforeCm: "", consent: false, files: [], helper: "", existing: [],
      showerWhy: [], showerEntryCm: "", carerStrained: "", upgradePending: "", helpFrequency: "", ownership: "",
    });
  });

  it("an older `on: false` becomes `on: true` with the next answer; other answers and keys are kept", async () => {
    await open("bu");
    await letEmc2Apply();
    useOfferStore.getState().setTop({ kassenantrag: { on: false, hard: ["Toilette zu niedrig"], helper: "niemand", extra: 1 } } as never);
    await toStep();
    await userEvent.click(screen.getByRole("button", { name: "55 cm" }));
    expect(ka()).toMatchObject({ on: true, hard: ["Toilette zu niedrig"], helper: "niemand", entryBeforeCm: "55", extra: 1 });
  });

  it("stored answers survive when the step is hidden (nothing deleted, nothing shown)", async () => {
    await open("bu");
    await letEmc2Apply();
    await toStep();
    await userEvent.click(screen.getByRole("button", { name: "50 cm" }));
    const before = structuredClone(ka());
    await userEvent.click(within(nav()).getByRole("link", { name: /^Kundendaten/ }));
    await screen.findByRole("heading", { name: "Kontaktdaten des Kunden" });
    await radio(MAY, "Nein");
    await waitFor(() => expect(stepLink()).toBeNull());
    expect(ka()).toEqual(before);
    await radio("Ist der Kunde Selbstzahler oder Kassenkunde?", "Selbstzahler");
    expect(ka()).toEqual(before);
    expect(screen.queryByTestId("kassenantrag")).toBeNull();
  });

  it("chips, helper, existing, entry height and quick pick, consent store what the contract says", async () => {
    await open("bu");
    await letEmc2Apply();
    const hard = await toStep();
    await waitFor(() => expect(within(hard).getByText("Toilette zu niedrig")).toBeTruthy()); // the loaded list
    await userEvent.click(within(hard).getByText("In die Wanne einsteigen"));
    await userEvent.click(within(hard).getByText("Toilette zu niedrig"));
    await userEvent.click(within(hard).getByText("In die Wanne einsteigen"));
    expect(ka().hard).toEqual(["Toilette zu niedrig"]);

    const helper = screen.getByTestId("ka-helper");
    await userEvent.click(within(helper).getByRole("button", { name: "Angehörige" }));
    expect(ka().helper).toBe("angehoerige");
    await userEvent.click(within(helper).getByRole("button", { name: "Angehörige" }));
    expect(ka().helper).toBe("");
    expect(screen.queryByTestId("ka-frequency")).toBeNull(); // nobody helps → „Wie oft?“ not asked
    await userEvent.click(within(helper).getByRole("button", { name: "Pflegedienst" }));
    expect(ka().helper).toBe("pflegedienst");
    // owner 2026-12-04: how often (one of three, tapped again → cleared)
    const often = screen.getByRole("group", { name: "Wie oft wird geholfen?" });
    await userEvent.click(within(often).getByRole("button", { name: "Mehrmals pro Woche" }));
    expect(ka().helpFrequency).toBe("mehrmals-woche");
    await userEvent.click(within(often).getByRole("button", { name: "Täglich" }));
    expect(ka().helpFrequency).toBe("taeglich");
    await userEvent.click(within(often).getByRole("button", { name: "Täglich" }));
    expect(ka().helpFrequency).toBe("");
    await userEvent.click(within(often).getByRole("button", { name: "Täglich" }));

    const existing = screen.getByTestId("ka-existing");
    await userEvent.click(within(existing).getByText("Haltegriffe"));
    await userEvent.click(within(existing).getByText("Wannenlift"));
    expect(ka().existing).toEqual(["haltegriffe", "wannenlift"]);
    await userEvent.click(within(existing).getByText("Nichts davon"));
    expect(ka().existing).toEqual(["nichts"]);

    await userEvent.click(screen.getByRole("button", { name: "55 cm" }));
    expect(ka().entryBeforeCm).toBe("55");
    const entry = screen.getByLabelText("Einstieg heute in cm");
    await userEvent.clear(entry);
    await userEvent.type(entry, "52,5");
    expect(ka().entryBeforeCm).toBe("52,5");
    expect(within(screen.getByTestId("ka-after")).getByText("folgt aus der Duschwanne")).toBeTruthy();

    // no consent tick (owner 2026-12-03): EmC2 applies under the signed Vollmacht
    expect(screen.queryByRole("checkbox", { name: /Ich bin einverstanden/ })).toBeNull();
    expect(ka().on).toBe(true);
  });

  it("„Eigentum oder Miete?“: Kundendaten's answer is the default; a tap stores the step's own; Miete shows Kundendaten's landlord answer, not a second question", async () => {
    await open("bu");
    await letEmc2Apply();
    useOfferStore.getState().patch("Kundendaten" as never, { wohnsituation: "Eigentum" } as never);
    await toStep();
    const own = screen.getByRole("group", { name: "Eigentum oder Miete?" });
    expect(within(own).getByRole("button", { name: "Eigentum" }).getAttribute("aria-pressed")).toBe("true");
    expect(within(own).getByText("Aus Kundendaten übernommen.")).toBeTruthy();
    expect(ka()).toBeUndefined();
    await userEvent.click(within(own).getByRole("button", { name: "Miete" }));
    expect(ka().ownership).toBe("miete");
    expect(offer().Kundendaten.wohnsituation).toBe("Eigentum"); // Kundendaten untouched
    expect(within(own).queryByText("Aus Kundendaten übernommen.")).toBeNull();
    expect(within(own).getByText("nicht angegeben – bitte in Kundendaten ergänzen")).toBeTruthy();
    expect(within(own).queryAllByRole("button").map((b) => b.textContent)).toEqual(["Eigentum", "Miete"]); // no landlord question here
    useOfferStore.getState().patch("Kundendaten" as never, { vermieterGenehmigung: "Ja" } as never);
    await waitFor(() => expect(within(own).getByText("Ja")).toBeTruthy());
    await userEvent.click(within(own).getByRole("button", { name: "Miete" })); // tapped again → the step's answer is cleared, Kundendaten's counts
    expect(ka().ownership).toBe("");
    expect(within(own).getByRole("button", { name: "Eigentum" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("two insured persons: a switch „Person 1 / Person 2“ for the care questions and the person's fields; the bathroom questions once", async () => {
    await open("bu");
    await letEmc2Apply();
    useOfferStore.getState().patch("Kundendaten" as never, { firstName: "Erika", lastName: "Muster", twoPersons: "8360", partnerFirstName: "Max", partnerLastName: "Muster", partnerPflegegrad: "2" } as never);
    await toStep();
    const sw = screen.getByRole("group", { name: "Fragen zur Pflege für" });
    expect(within(sw).getAllByRole("button").map((b) => b.textContent)).toEqual(["Person 1 (Erika Muster)", "Person 2 (Max Muster)"]);
    await userEvent.click(within(screen.getByTestId("ka-helper")).getByRole("button", { name: "Angehörige" }));
    await userEvent.click(within(sw).getByRole("button", { name: "Person 2 (Max Muster)" }));
    expect(within(screen.getByTestId("ka-helper")).getByRole("button", { name: "Angehörige" }).getAttribute("aria-pressed")).toBe("false");
    await userEvent.click(within(screen.getByTestId("ka-helper")).getByRole("button", { name: "Pflegedienst" }));
    await userEvent.click(within(screen.getByRole("group", { name: "Was fällt Ihnen im Bad heute schwer?" })).getByText("Toilette zu niedrig"));
    await userEvent.click(within(screen.getByTestId("ka-existing")).getByText("Haltegriffe")); // a bathroom answer: shared
    expect(ka()).toMatchObject({ helper: "angehoerige", hard: [], existing: ["haltegriffe"], p2: { helper: "pflegedienst", hard: ["Toilette zu niedrig"] } });
    // person 2's own fields
    await userEvent.type(screen.getByLabelText("Versichertennummer (falls zur Hand)"), "B987654321");
    expect(offer().Kundendaten.partnerKvnr).toBe("B987654321");
    expect(offer().Kundendaten.kk_versichertennr ?? "").toBe("");
    expect(screen.getAllByTestId("ka-existing")).toHaveLength(1);
    expect(screen.getByTestId("ka-status").textContent).toContain("(Person 2)");
    await userEvent.click(within(sw).getByRole("button", { name: "Person 1 (Erika Muster)" }));
    expect(within(screen.getByTestId("ka-helper")).getByRole("button", { name: "Angehörige" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("one person (or the second without a Pflegegrad): no switch", async () => {
    await open("bu");
    await letEmc2Apply();
    useOfferStore.getState().patch("Kundendaten" as never, { twoPersons: "8360", partnerFirstName: "Max", partnerPflegegrad: "" } as never);
    await toStep();
    expect(screen.queryByRole("group", { name: "Fragen zur Pflege für" })).toBeNull();
  });

  it("an existing shower asks why it is not sufficient (chips, own point, cm with „Einstieg zu hoch“); nothing proposed to the shared list", async () => {
    const server = await open("bu");
    await letEmc2Apply();
    await toStep();
    const existing = screen.getByTestId("ka-existing");
    expect(within(existing).getByText("Dusche mit Einstieg (Duschwanne)")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Warum reicht die vorhandene Dusche nicht aus?" })).toBeNull();
    await userEvent.click(within(existing).getByText("Dusche mit Einstieg (Duschwanne)"));
    expect(ka().existing).toEqual(["dusche"]);
    const why = screen.getByRole("group", { name: "Warum reicht die vorhandene Dusche nicht aus?" });
    expect(within(why).getAllByRole("checkbox").map((c) => c.closest("label")!.textContent)).toEqual([
      "Einstieg zu hoch", "Zu eng für Hilfe oder Sitz", "Kein sicheres Sitzen möglich", "Rutschig / kein fester Halt", "Tür oder Vorhang hindert beim Einsteigen",
    ]);
    expect(screen.queryByLabelText(/Einstieg der vorhandenen Dusche in cm/)).toBeNull();
    await userEvent.click(within(why).getByText("Einstieg zu hoch"));
    await userEvent.click(within(why).getByText("Rutschig / kein fester Halt"));
    expect(ka().showerWhy).toEqual(["Einstieg zu hoch", "Rutschig / kein fester Halt"]);
    await userEvent.type(screen.getByLabelText(/Einstieg der vorhandenen Dusche in cm/), "18x");
    expect(ka().showerEntryCm).toBe("18");
    await userEvent.click(within(why).getByRole("button", { name: "+ Eigener Punkt" }));
    await userEvent.type(screen.getByLabelText("Eigener Punkt"), "Abfluss staut{Enter}");
    expect(ka().showerWhy).toEqual(["Einstieg zu hoch", "Rutschig / kein fester Halt", "Abfluss staut"]);
    expect(within(why).getByText("Abfluss staut")).toBeTruthy();
    await settle();
    expect(server.count("POST /api/kassenantrag/chips/propose")).toBe(0);
    // the level shower asks too; unticking every shower hides the question and keeps what was stored
    await userEvent.click(within(existing).getByText("Dusche mit Einstieg (Duschwanne)"));
    expect(screen.queryByRole("group", { name: "Warum reicht die vorhandene Dusche nicht aus?" })).toBeNull();
    expect(ka().showerWhy).toHaveLength(3);
    await userEvent.click(within(existing).getByText("Ebenerdige Dusche"));
    expect(screen.getByRole("group", { name: "Warum reicht die vorhandene Dusche nicht aus?" })).toBeTruthy();
  });

  it("care situation: „belastend?“ only for Angehörige / Pflegedienst, „Höherstufung?“ always; Ja / Nein tapped again → cleared", async () => {
    await open("bu");
    await letEmc2Apply();
    await toStep();
    const STRAIN = "Ist die Pflege im Bad für die helfende Person körperlich belastend?", UP = "Wurde eine Höherstufung des Pflegegrads beantragt?";
    expect(screen.queryByRole("group", { name: STRAIN })).toBeNull();
    const helper = screen.getByTestId("ka-helper");
    await userEvent.click(within(helper).getByRole("button", { name: "Niemand" }));
    expect(screen.queryByRole("group", { name: STRAIN })).toBeNull();
    await userEvent.click(within(helper).getByRole("button", { name: "Angehörige" }));
    const strain = screen.getByRole("group", { name: STRAIN });
    await userEvent.click(within(strain).getByRole("button", { name: "Ja" }));
    expect(ka().carerStrained).toBe("ja");
    await userEvent.click(within(strain).getByRole("button", { name: "Ja" }));
    expect(ka().carerStrained).toBe("");
    await userEvent.click(within(strain).getByRole("button", { name: "Nein" }));
    expect(ka().carerStrained).toBe("nein");
    const up = screen.getByRole("group", { name: UP });
    await userEvent.click(within(up).getByRole("button", { name: "Ja" }));
    expect(ka().upgradePending).toBe("ja");
    expect(within(up).getByRole("button", { name: "Ja" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("„danach“ follows the chosen tray", async () => {
    await open("bu");
    await letEmc2Apply();
    await toStep();
    useOfferStore.getState().patch("duschwanne" as never, { trayEnabled: true, chosenTrayProductId: "SLA12090", traySize: "120 x 90 x 3 cm" } as never);
    await waitFor(() => expect(within(screen.getByTestId("ka-after")).getByText("3 cm")).toBeTruthy());
  });

  it("an own point is selected at once, stored as text and proposed to the shared list", async () => {
    const server = await open("bu");
    await letEmc2Apply();
    const hard = await toStep();
    await userEvent.click(within(hard).getByRole("button", { name: "+ Eigener Punkt" }));
    await userEvent.type(screen.getByLabelText("Eigener Punkt"), "Treppe zum Bad{Enter}");
    expect(ka().hard).toEqual(["Treppe zum Bad"]);
    await waitFor(() => expect(server.calls.filter((c) => c.key === "POST /api/kassenantrag/chips/propose").map((c) => c.body)).toEqual([{ text: "Treppe zum Bad" }]));
    // shown as a ticked chip, removable
    const own = within(hard).getByText("Treppe zum Bad");
    await userEvent.click(own);
    expect(ka().hard).toEqual([]);
  });

  it("Versichertennummer and Geburtsdatum go into the Kundendaten fields of the other offer types", async () => {
    await open("bu");
    await letEmc2Apply();
    await toStep();
    await userEvent.type(screen.getByLabelText("Versichertennummer (falls zur Hand)"), "A123456789");
    expect(offer().Kundendaten.kk_versichertennr).toBe("A123456789");
    // U-174: our own date field — typed with the numeric keypad, stored JJJJ-MM-TT as before
    const birth = screen.getByLabelText("Geburtsdatum (falls zur Hand)");
    expect([birth.getAttribute("type"), birth.getAttribute("inputmode")]).toEqual(["text", "numeric"]);
    await userEvent.type(birth, "03021940");
    expect(offer().Kundendaten.kk_geburtsdatum).toBe("1940-02-03");
  });

  it("the status line counts and is internal (hidden in the Kundenmodus, the questions stay)", async () => {
    await open("bu");
    await letEmc2Apply();
    await toStep();
    expect(screen.getByTestId("ka-status").textContent).toContain("Antrag: 0 von 8 Angaben");
    expect(screen.getByTestId("ka-status").textContent).not.toContain("Einverständnis");
    await userEvent.click(screen.getByRole("button", { name: "50 cm" }));
    expect(screen.getByTestId("ka-status").textContent).toContain("Antrag: 1 von 8 Angaben");
    // an existing shower adds its reason as an answer of its own
    await userEvent.click(within(screen.getByTestId("ka-existing")).getByText("Ebenerdige Dusche"));
    expect(screen.getByTestId("ka-status").textContent).toContain("Antrag: 2 von 9 Angaben");
    expect(screen.getByTestId("ka-status").textContent).toContain("warum Dusche nicht reicht");
    setCustomerMode(true);
    await waitFor(() => expect(screen.queryByTestId("ka-status")).toBeNull());
    expect(screen.getByRole("group", { name: "Was fällt Ihnen im Bad heute schwer?" })).toBeTruthy();
  });

  it("„Weiter“ of Kundendaten is not blocked by the empty step", async () => {
    await open("bu");
    await letEmc2Apply();
    useOfferStore.getState().patch("Kundendaten" as never, { salutation: "Frau", firstName: "Erika", lastName: "Muster", vermieterGenehmigungErforderlich: "Nein", markupPercent: 50 } as never);
    const problem = checkKundendaten();
    expect(problem?.message ?? "").not.toMatch(/Kassenantrag|schwer|Einstieg|Foto|Versicherten|Geburt|Einverst/);
  });
});

describe("Kassenantrag: Versichertennummer, Geburtsdatum, Pflegegrad seit are checked (owner 2026-12-03)", () => {
  const KVNR = "Die Versichertennummer besteht aus einem Buchstaben und 9 Ziffern (z. B. A123456789).";
  it("the Versichertennummer: stored normalised when left; an invalid one shows the message and stops „Weiter“; empty is fine", async () => {
    await open("bu");
    await letEmc2Apply();
    await toStep();
    const field = screen.getByLabelText("Versichertennummer (falls zur Hand)");
    await userEvent.type(field, "a 123 456 789");
    await userEvent.tab();
    expect(offer().Kundendaten.kk_versichertennr).toBe("A123456789");
    expect(screen.queryByTestId("Kundendaten-kk_versichertennr-error")).toBeNull();
    expect(checkStep("Kassenantrag")).toBeNull();
    await userEvent.clear(field);
    await userEvent.type(field, "12345");
    expect(screen.queryByTestId("Kundendaten-kk_versichertennr-error")).toBeNull(); // not while typing
    await userEvent.tab();
    expect(screen.getByTestId("Kundendaten-kk_versichertennr-error").textContent).toBe(KVNR);
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(offer().Kundendaten.kk_versichertennr).toBe("12345");
    expect(checkStep("Kassenantrag")).toEqual({ message: "Bitte in „Antrag Pflegekasse“ prüfen: Versichertennummer", focus: "#Kundendaten-kk_versichertennr" });
    await userEvent.clear(field);
    await userEvent.tab();
    expect(screen.queryByTestId("Kundendaten-kk_versichertennr-error")).toBeNull();
    expect(checkStep("Kassenantrag")).toBeNull();
  });

  it("the Geburtsdatum: a future one is refused with its message", async () => {
    await open("bu");
    await letEmc2Apply();
    await toStep();
    const field = screen.getByLabelText("Geburtsdatum (falls zur Hand)");
    fillOwnField(field, `${new Date().getFullYear() + 1}-01-01`);
    expect(screen.getByTestId("Kundendaten-kk_geburtsdatum-error").textContent).toBe("Das Geburtsdatum darf nicht in der Zukunft liegen.");
    expect(checkStep("Kassenantrag")?.message).toBe("Bitte in „Antrag Pflegekasse“ prüfen: Geburtsdatum");
    fillOwnField(field, "1940-02-03");
    expect(offer().Kundendaten.kk_geburtsdatum).toBe("1940-02-03");
    expect(screen.queryByTestId("Kundendaten-kk_geburtsdatum-error")).toBeNull();
    expect(checkStep("Kassenantrag")).toBeNull();
  });

  it("Kundendaten: „Pflegegrad seit“ in the future shows the message and „Weiter“ names the field", async () => {
    await open("bu");
    await kassenkunde();
    await radio("Kunde hat Pflegegrad?", "Ja");
    const field = await screen.findByLabelText("Pflegegrad seit");
    const box = field.closest<HTMLElement>("[data-kind=month]")!; // U-174: month tiles + year
    setMonth(box, `${new Date().getFullYear() + 2}-11`);
    expect(offer().Kundendaten.kk_pflegegradSeit).toBe(`${new Date().getFullYear() + 2}-11`);
    expect(screen.getByTestId("Kundendaten-kk_pflegegradSeit-error").textContent).toBe("„Pflegegrad seit“ darf nicht in der Zukunft liegen.");
    useOfferStore.getState().patch("Kundendaten" as never, { salutation: "Herr", firstName: "Max", lastName: "Muster", pflegegrad: "2", vermieterGenehmigungErforderlich: "Nein", markupPercent: 50 } as never);
    expect(checkKundendaten()).toEqual({ message: "Bitte in „Kundendaten“ prüfen: Pflegegrad seit", focus: "#Kundendaten-kk_pflegegradSeit" });
    setMonth(box, "2024-06");
    expect(offer().Kundendaten.kk_pflegegradSeit).toBe("2024-06");
    expect(checkKundendaten()).toBeNull();
  });
});

describe("Kassenantrag: the photos", () => {
  it("an upload stores {id, name}; removing deletes it on the server and in the offer", async () => {
    const server = await open("bu");
    await letEmc2Apply();
    await toStep();
    await userEvent.upload(screen.getByTestId("ka-photo-file"), new File(["\xff\xd8\xff"], "bad.jpg", { type: "image/jpeg" }));
    await waitFor(() => expect(ka().files).toEqual([{ id: "a".repeat(24), name: "bad.jpg" }]));
    expect(ka().on).toBe(true);
    const up = server.calls.find((c) => c.key === "POST /api/kassenantrag/files")!.body as Record<string, unknown>;
    expect(up).toMatchObject({ key: KEY, name: "bad.jpg", mime: "image/jpeg" });
    expect(typeof up.base64).toBe("string");
    expect(screen.getAllByTestId("ka-photo")).toHaveLength(1);
    // after the package is filed the server has deleted its copy: a note instead of a broken picture
    fireEvent.error(screen.getByTestId("ka-photo").querySelector("img")!);
    expect(screen.getByTestId("ka-photo").querySelector('[data-part="filed"]')?.textContent).toBe("Foto liegt in der Antragsmappe");
    expect(screen.getByTestId("ka-photo").querySelector("img")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Foto 1 entfernen" }));
    await waitFor(() => expect(ka().files).toEqual([]));
    expect(server.count(`DELETE /api/kassenantrag/files/${"a".repeat(24)}`)).toBe(1);
  });

  it("the server's refusal is shown in its words; nothing is stored", async () => {
    await open("bu", { "POST /api/kassenantrag/files": { status: 409, body: { error: { code: "KASSENANTRAG_FILE_LIMIT", message: "Höchstens 4 Fotos je Angebot", requestId: "t" } } } });
    await letEmc2Apply();
    await toStep();
    await userEvent.upload(screen.getByTestId("ka-photo-file"), new File(["x"], "bad.jpg", { type: "image/jpeg" }));
    expect(await screen.findByText("Höchstens 4 Fotos je Angebot")).toBeTruthy();
    expect(ka()).toBeUndefined();
  });
});

describe("Kassenantrag: the Kasse suggestions", () => {
  const toInsurance = async () => {
    await kassenkunde();
    await radio("Kunde hat Pflegegrad?", "Ja");
    return screen.findByRole("combobox", { name: "Name der Krankenkasse" });
  };
  it("a picked Kasse fills the empty address", async () => {
    await open("bu");
    const name = await toInsurance();
    await userEvent.type(name, "Barm");
    await userEvent.click(await screen.findByRole("button", { name: "BARMER" }));
    expect(offer().Kundendaten).toMatchObject({ kassenkundeName: "BARMER", kk_krankenkasseAdresse: "73524 Schwäbisch Gmünd" });
    expect(screen.queryByRole("listbox")).toBeNull();
  });
  it("a typed address stays; a free text stays free text", async () => {
    await open("bu");
    const name = await toInsurance();
    await userEvent.type(screen.getByLabelText("Adresse der Krankenkasse"), "Postfach 1, 12345 Ort");
    await userEvent.type(name, "Techn");
    await userEvent.click(await screen.findByRole("button", { name: "Techniker Krankenkasse (TK)" }));
    expect(offer().Kundendaten).toMatchObject({ kassenkundeName: "Techniker Krankenkasse (TK)", kk_krankenkasseAdresse: "Postfach 1, 12345 Ort" });
    await userEvent.clear(name);
    await userEvent.type(name, "Eigene Kasse Nord");
    expect(offer().Kundendaten.kassenkundeName).toBe("Eigene Kasse Nord");
  });
  it("the suggestions stay in Kundendaten with the step shown", async () => {
    await open("bu");
    await letEmc2Apply();
    await radio("Kunde hat Pflegegrad?", "Ja");
    await waitFor(() => expect(stepLink()).toBeTruthy());
    expect(screen.getByRole("combobox", { name: "Name der Krankenkasse" })).toBeTruthy();
  });
  it("no suggestions while the switch is off (the plain field)", async () => {
    await open("bu", { "GET /admin/api/config/public": { body: {} } });
    await kassenkunde();
    await radio("Kunde hat Pflegegrad?", "Ja");
    await screen.findByLabelText("Name der Krankenkasse");
    expect(screen.queryByRole("combobox", { name: "Name der Krankenkasse" })).toBeNull();
  });
});

describe("Kassenantrag admin: the chip list", () => {
  const ADMIN = { email: "admin@example.test", name: "AT", role: "admin" };
  it("„Übernehmen“ and „Verwerfen“ save both lists", async () => {
    let lists = { confirmed: ["A"], proposed: ["Neu", "Weg"] };
    const server = fakeServer({
      ...BASE, ...ON, "GET /api/auth/me": { body: { user: ADMIN } },
      "GET /api/kassenantrag/admin/chips": () => ({ body: lists }),
      "PUT /api/kassenantrag/admin/chips": (b) => { lists = b as typeof lists; return { body: lists }; },
    });
    renderApp("/admin/kassenantrag");
    await userEvent.click(await screen.findByRole("button", { name: "„Neu“ übernehmen" }));
    await waitFor(() => expect(within(screen.getByTestId("ka-confirmed-list")).getByText("Neu")).toBeTruthy());
    await userEvent.click(screen.getByRole("button", { name: "„Weg“ verwerfen" }));
    await waitFor(() => expect(screen.getByText("Keine Vorschläge.")).toBeTruthy());
    expect(server.calls.filter((c) => c.key === "PUT /api/kassenantrag/admin/chips").map((c) => c.body)).toEqual([
      { confirmed: ["A", "Neu"], proposed: ["Weg"] },
      { confirmed: ["A", "Neu"], proposed: [] },
    ]);
    expect(screen.getByRole("link", { name: "Kassenantrag-Auswahl" })).toBeTruthy();
  });
  it("switch off: a note, nothing loaded, no menu entry", async () => {
    const server = fakeServer({ ...BASE, "GET /api/auth/me": { body: { user: ADMIN } }, "GET /admin/api/config/public": { body: {} } });
    renderApp("/admin/kassenantrag");
    expect(await screen.findByText("Der Kassenantrag ist auf diesem Server ausgeschaltet.")).toBeTruthy();
    await waitFor(() => expect(server.count("GET /admin/api/config/public")).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByText("Der Kassenantrag ist auf diesem Server ausgeschaltet.")).toBeTruthy();
    expect(server.count("GET /api/kassenantrag/admin/chips")).toBe(0);
    expect(screen.queryByRole("link", { name: "Kassenantrag-Auswahl" })).toBeNull();
  });
});

// „Antrag neu erstellen“ (owner 2026-12-04): only when the deal has a Mappe; saves first; one run at a time
describe("Kassenantrag: „Antrag neu erstellen“", () => {
  const DEAL = "4711";
  const FILED = { filed: true, status: "filed", createdAt: "2026-12-01T09:00:00.000Z", version: 1, rebuiltAt: null, busy: false };
  const DONE = { ok: true, version: 2, previousAt: "2026-12-01T09:00:00.000Z", commentId: "777", gaps: [], taskComment: "added", photosMissing: 0, photosIn: null };
  const SAVED: Reply = { body: { dealId: DEAL, revision: 2, changed: true } };
  async function openDeal(handlers: Record<string, Reply | ((b: unknown) => Reply)>) {
    const server = serverFor({ [`PUT /api/deals/${DEAL}/draft`]: SAVED, ...handlers });
    renderApp(`/deal/${DEAL}/bu/Kundendaten`);
    await screen.findByRole("heading", { name: "Kontaktdaten des Kunden" });
    await letEmc2Apply();
    await toStep();
    return server;
  }
  const button = () => within(screen.getByTestId("ka-rebuild")).getByRole("button", { name: /Antrag neu erstellen|Wird neu erstellt/ });

  it("no Mappe yet: no button (the status is asked, nothing else)", async () => {
    const server = await openDeal({ [`GET /api/kassenantrag/deal/${DEAL}`]: { body: { filed: false } } });
    await waitFor(() => expect(server.count(`GET /api/kassenantrag/deal/${DEAL}`)).toBe(1));
    await settle();
    expect(screen.queryByTestId("ka-rebuild")).toBeNull();
    expect(server.count(`POST /api/kassenantrag/deal/${DEAL}/rebuild`)).toBe(0);
  });

  it("a draft without a deal number („t-…“): no status asked, no button", async () => {
    const server = await open("bu", { "GET /api/kassenantrag/deal/*": { body: FILED } });
    await letEmc2Apply();
    await toStep();
    await settle();
    expect(server.calls.some((c) => c.key.startsWith("GET /api/kassenantrag/deal/"))).toBe(false);
    expect(screen.queryByTestId("ka-rebuild")).toBeNull();
  });

  it("with a Mappe: the date and the explanation; tap → saved first, then rebuilt with the offer number; disabled while running; success said", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const order: string[] = [];
    const server = await openDeal({
      [`GET /api/kassenantrag/deal/${DEAL}`]: { body: FILED },
      [`PUT /api/deals/${DEAL}/draft`]: () => { order.push("save"); return SAVED; },
      [`POST /api/kassenantrag/deal/${DEAL}/rebuild`]: () => { order.push("rebuild"); return { body: DONE }; },
    });
    expect((await screen.findByTestId("ka-rebuild")).querySelector("[data-part=explain]")!.textContent).toBe(
      "Die Antragsmappe wurde am 01.12.2026 erstellt. Nach einer Korrektur können Sie sie hier neu erstellen; das Büro erhält die neue Fassung in der Aufgabe.");
    useOfferStore.getState().setTop({ offerNumber: "ANG2026-1201-090000" } as never);
    await userEvent.click(within(screen.getByTestId("ka-entry")).getByRole("button", { name: "50 cm" })); // a correction, not saved yet
    // the rebuild waits until the test lets it answer: the button is disabled meanwhile
    const fetchNow = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => { if (String(url).endsWith("/rebuild")) await gate; return fetchNow(url, init); });
    await userEvent.click(button());
    await waitFor(() => expect(button().textContent).toContain("Wird neu erstellt"));
    expect((button() as HTMLButtonElement).disabled).toBe(true);
    release();
    await waitFor(() => expect(screen.getByTestId("ka-rebuild").querySelector("[data-part=result]")?.getAttribute("data-kind")).toBe("success"));
    expect(screen.getByTestId("ka-rebuild").querySelector("[data-part=result]")!.textContent).toBe(
      "Die Antragsmappe wurde neu erstellt (Version 2) und liegt im Auftrag. Das Büro findet den Hinweis in der Aufgabe.");
    expect(order).toEqual(["save", "rebuild"]);
    expect(server.calls.find((c) => c.key === `POST /api/kassenantrag/deal/${DEAL}/rebuild`)!.body).toEqual({ offerNumber: "ANG2026-1201-090000" });
    expect(server.calls.find((c) => c.key === `PUT /api/deals/${DEAL}/draft`)!.body).toMatchObject({ payload: { kassenantrag: { entryBeforeCm: "50" } } });
    expect((button() as HTMLButtonElement).disabled).toBe(false);
  });

  it("no task on the record, photos in the first Mappe: a warning that says so", async () => {
    await openDeal({
      [`GET /api/kassenantrag/deal/${DEAL}`]: { body: { ...FILED, version: 2, rebuiltAt: "2026-12-03T10:00:00.000Z" } },
      [`POST /api/kassenantrag/deal/${DEAL}/rebuild`]: { body: { ...DONE, version: 3, taskComment: "no-task", photosMissing: 2, photosIn: { version: 1, at: "2026-12-01T09:00:00.000Z" } } },
    });
    expect((await screen.findByTestId("ka-rebuild")).textContent).toContain("Zuletzt neu erstellt am 03.12.2026 (Version 2).");
    await userEvent.click(button());
    await waitFor(() => expect(screen.getByTestId("ka-rebuild").querySelector("[data-part=result]")?.getAttribute("data-kind")).toBe("warning"));
    expect(screen.getByTestId("ka-rebuild").querySelector("[data-part=result]")!.textContent).toBe(
      "Die Antragsmappe wurde neu erstellt (Version 3) und liegt im Auftrag. Zu dieser Mappe gibt es keine Aufgabe – bitte geben Sie dem Büro Bescheid. Die Fotos vom Bad sind nicht enthalten; sie liegen der Mappe vom 01.12.2026 bei.");
  });

  it("the save fails: nothing is rebuilt, the error is said; a refused rebuild shows the server's text", async () => {
    const server = await openDeal({
      [`GET /api/kassenantrag/deal/${DEAL}`]: { body: FILED },
      [`PUT /api/deals/${DEAL}/draft`]: { status: 500, body: { error: { code: "X", message: "kaputt", requestId: "t" } } },
      [`POST /api/kassenantrag/deal/${DEAL}/rebuild`]: { status: 502, body: { error: { code: "KASSENANTRAG_PDF_FAILED", message: "Die Antragsmappe konnte nicht erstellt werden. Es hat sich nichts geändert – bitte versuchen Sie es später erneut.", requestId: "t" } } },
    });
    await screen.findByTestId("ka-rebuild");
    await userEvent.click(within(screen.getByTestId("ka-entry")).getByRole("button", { name: "50 cm" }));
    await userEvent.click(button());
    const result = () => screen.getByTestId("ka-rebuild").querySelector("[data-part=result]");
    await waitFor(() => expect(result()?.textContent).toContain("Das Angebot konnte nicht gespeichert werden – die Antragsmappe wurde nicht neu erstellt."));
    expect(result()!.getAttribute("data-kind")).toBe("error");
    expect(server.count(`POST /api/kassenantrag/deal/${DEAL}/rebuild`)).toBe(0);
    // saved now (nothing left to save): the server refuses → its message
    useOfferStore.getState().saved(useOfferStore.getState().version, 3);
    await userEvent.click(button());
    await waitFor(() => expect(result()?.textContent).toContain("Die Antragsmappe konnte nicht erstellt werden. Es hat sich nichts geändert"));
  });

  it("busy on the server: the button is disabled with a note; hidden in the Kundenmodus", async () => {
    await openDeal({ [`GET /api/kassenantrag/deal/${DEAL}`]: { body: { ...FILED, busy: true } } });
    await screen.findByTestId("ka-rebuild");
    expect((button() as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId("ka-rebuild").querySelector("[data-part=running]")!.textContent).toBe("Die Antragsmappe wird gerade erstellt. Bitte versuchen Sie es in einer Minute erneut.");
    setCustomerMode(true);
    await waitFor(() => expect(screen.queryByTestId("ka-rebuild")).toBeNull());
  });
});
