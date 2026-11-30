// Kassenantrag vor Ort (KASSENANTRAG-PLAN §15/§16): the card „Antrag an die Pflegekasse vorbereiten“
// in Kundendaten, the Kasse suggestions and the admin chip list. A NEW feature — no recording of
// today's UI; the stored shape is the contract's (@oc/domain WizardPayloadSchema `kassenantrag`).
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { checkKundendaten } from "../src/features/steps/kundendaten/required.js";
import { setCustomerMode } from "../src/shared/lib/customer-mode.js";
import { BASE, fakeServer, renderApp, type Reply } from "./helpers.js";

// jsdom draws no pictures: the reducer hands the chosen file on as it is
vi.mock("../src/features/steps/kundendaten/photo-reduce.js", () => ({
  reducePhoto: async (file: File) => (file.type === "image/jpeg" || file.type === "image/png" ? { blob: file, mime: file.type, name: file.name } : null),
}));

const KEY = "t-0123456789abcdef01234567";
const ON = { "GET /admin/api/config/public": { body: { LABOR_RATE_KK: 69.5, KASSENANTRAG: true } } };
const offer = () => useOfferStore.getState().offer as Record<string, any>;
const ka = () => offer().kassenantrag;
afterEach(() => { vi.unstubAllGlobals(); setCustomerMode(false); });

async function open(type: string, handlers: Record<string, Reply | ((b: unknown) => Reply)> = {}) {
  const server = fakeServer({
    ...BASE, ...ON,
    "GET /api/kassenantrag/chips": { body: { chips: ["In die Wanne einsteigen", "Toilette zu niedrig"] } },
    "POST /api/kassenantrag/chips/propose": { body: { ok: true, added: true } },
    "POST /api/kassenantrag/files": { status: 201, body: { id: "a".repeat(24), name: "bad.jpg", mime: "image/jpeg", size: 1 } },
    "DELETE /api/kassenantrag/files/*": { body: { ok: true } },
    ...handlers,
  });
  renderApp(`/deal/${KEY}/${type}/Kundendaten`);
  await screen.findByRole("heading", { name: "Kontaktdaten des Kunden" });
  return server;
}
const radio = async (group: string, value: string) => userEvent.click(within(screen.getByRole("group", { name: group })).getByRole("radio", { name: value }));
const kassenkunde = () => radio("Ist der Kunde Selbstzahler oder Kassenkunde?", "Kassenkunde");
const theSwitch = () => screen.findByRole("switch", { name: "Antrag an die Pflegekasse vorbereiten" });
async function switchOn() {
  await userEvent.click(await theSwitch());
  return screen.findByRole("group", { name: "Was fällt Ihnen im Bad heute schwer?" });
}

describe("Kassenantrag card: when it is shown", () => {
  it("absent while the switch is not in the public config", async () => {
    await open("bu", { "GET /admin/api/config/public": { body: { LABOR_RATE_KK: 69.5 } } });
    await kassenkunde();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("kassenantrag")).toBeNull();
    expect(ka()).toBeUndefined();
  });

  it("absent for a Selbstzahler and for another offer type; changing the payer deletes nothing", async () => {
    await open("bu");
    await radio("Ist der Kunde Selbstzahler oder Kassenkunde?", "Selbstzahler");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("kassenantrag")).toBeNull();
    await kassenkunde();
    await switchOn();
    await radio("Ist der Kunde Selbstzahler oder Kassenkunde?", "Selbstzahler");
    expect(screen.queryByTestId("kassenantrag")).toBeNull();
    expect(ka().on).toBe(true); // kept
  });

  it("absent for a Badewannentür of a Kassenkunde", async () => {
    await open("bwt");
    await kassenkunde();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("kassenantrag")).toBeNull();
  });
});

describe("Kassenantrag card: the answers", () => {
  it("off: only the switch row; on: the card, stored as `on: true`; off again keeps the answers", async () => {
    await open("bu");
    await kassenkunde();
    await theSwitch();
    expect(screen.getByText("Geht ans Büro, nicht an die Kasse. Jede Angabe ist freiwillig – was fehlt, klärt das Büro.")).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Was fällt Ihnen im Bad heute schwer?" })).toBeNull();
    await switchOn();
    expect(ka()).toEqual({ on: true, hard: [], entryBeforeCm: "", consent: false, files: [], helper: "", existing: [] });
    await userEvent.click(screen.getByText("Toilette zu niedrig"));
    await userEvent.click(await theSwitch());
    expect(screen.queryByRole("group", { name: "Was fällt Ihnen im Bad heute schwer?" })).toBeNull();
    expect(ka()).toMatchObject({ on: false, hard: ["Toilette zu niedrig"] });
  });

  it("chips, helper, existing, entry height and quick pick, consent store what the contract says", async () => {
    await open("bu");
    await kassenkunde();
    const hard = await switchOn();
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
    await userEvent.click(within(helper).getByRole("button", { name: "Pflegedienst" }));
    expect(ka().helper).toBe("pflegedienst");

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

    await userEvent.click(screen.getByRole("checkbox", { name: /Ich bin einverstanden/ }));
    expect(ka().consent).toBe(true);
  });

  it("„danach“ follows the chosen tray", async () => {
    await open("bu");
    await kassenkunde();
    await switchOn();
    useOfferStore.getState().patch("duschwanne" as never, { trayEnabled: true, chosenTrayProductId: "SLA12090", traySize: "120 x 90 x 3 cm" } as never);
    await waitFor(() => expect(within(screen.getByTestId("ka-after")).getByText("3 cm")).toBeTruthy());
  });

  it("an own point is selected at once, stored as text and proposed to the shared list", async () => {
    const server = await open("bu");
    await kassenkunde();
    const hard = await switchOn();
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
    await kassenkunde();
    await switchOn();
    await userEvent.type(screen.getByLabelText("Versichertennummer (falls zur Hand)"), "A123456789");
    expect(offer().Kundendaten.kk_versichertennr).toBe("A123456789");
    expect(screen.getByLabelText("Geburtsdatum (falls zur Hand)").getAttribute("type")).toBe("date");
  });

  it("the status line counts and is internal (hidden in the Kundenmodus, the questions stay)", async () => {
    await open("bu");
    await kassenkunde();
    await switchOn();
    expect(screen.getByTestId("ka-status").textContent).toContain("Antrag: 0 von 7 Angaben");
    expect(screen.getByTestId("ka-status").textContent).toContain("Einverständnis fehlt");
    await userEvent.click(screen.getByRole("button", { name: "50 cm" }));
    expect(screen.getByTestId("ka-status").textContent).toContain("Antrag: 1 von 7 Angaben");
    setCustomerMode(true);
    await waitFor(() => expect(screen.queryByTestId("ka-status")).toBeNull());
    expect(screen.getByRole("group", { name: "Was fällt Ihnen im Bad heute schwer?" })).toBeTruthy();
  });

  it("„Weiter“ is not blocked by an empty card", async () => {
    await open("bu");
    await kassenkunde();
    await switchOn();
    useOfferStore.getState().patch("Kundendaten" as never, { salutation: "Frau", firstName: "Erika", lastName: "Muster", vermieterGenehmigungErforderlich: "Nein", markupPercent: 50 } as never);
    const problem = checkKundendaten();
    expect(problem?.message ?? "").not.toMatch(/Kassenantrag|schwer|Einstieg|Foto|Versicherten|Geburt|Einverst/);
  });
});

describe("Kassenantrag card: the photos", () => {
  it("an upload stores {id, name}; removing deletes it on the server and in the offer", async () => {
    const server = await open("bu");
    await kassenkunde();
    await switchOn();
    await userEvent.upload(screen.getByTestId("ka-photo-file"), new File(["\xff\xd8\xff"], "bad.jpg", { type: "image/jpeg" }));
    await waitFor(() => expect(ka().files).toEqual([{ id: "a".repeat(24), name: "bad.jpg" }]));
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
    await kassenkunde();
    await switchOn();
    await userEvent.upload(screen.getByTestId("ka-photo-file"), new File(["x"], "bad.jpg", { type: "image/jpeg" }));
    expect(await screen.findByText("Höchstens 4 Fotos je Angebot")).toBeTruthy();
    expect(ka().files).toEqual([]);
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
