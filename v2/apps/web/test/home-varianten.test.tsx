// U-173 (replaces the overview of U-073 / U-086 in the Hauptmenü): a deal with an offer in the React
// app, opened from an appointment (offer picker) or by its number, opens DIRECTLY — no dialog
// „Varianten und Angebote“. Another type: on a deal where nothing was sent a new variant of this
// deal starts at once („Angebotsart wechseln“); where something was sent, ONE confirmation, then
// „Weiteres Angebot — als neuer Deal“ unchanged. A deal without a draft is unchanged; the variant
// list failing or slow → as before (U-063). Made-up deals and customers only.
process.env.TZ = "Europe/Berlin";
import { CREATION_ID_RE, homeSearchRow, type DealVariant, type HomeSearchRow } from "@oc/api-contract";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEAL_DOCS_WAIT_MS } from "../src/features/home/search-rules.js";
import { TEXT } from "../src/features/offer/model/second-offer.js";
import { SWITCH_TEXT } from "../src/features/offer/model/type-switch.js";
import { toast } from "../src/shared/ui/toaster.js";
import lean from "./fixtures/home-planung-v2.json" with { type: "json" };
import { BASE, NO_DRAFT, fakeServer, renderApp, type Reply } from "./helpers.js";

beforeEach(() => {
  localStorage.clear();
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.removeAttribute("open"); this.dispatchEvent(new Event("close")); };
  for (const k of ["error", "success", "info", "warning"] as const) vi.spyOn(toast, k);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

type Obj = Record<string, any>;
const DEAL = "70001"; // the deal of appointment a1 in home-planung-v2.json
const NEW = "5001", NEWV = "v-0000000000c3";
const DRAFT_ID = "65a000000000000000000001";
const draftRow = (): HomeSearchRow => homeSearchRow({ _type: "draft", _id: DRAFT_ID, name: "Entwurf Bad oben", firstName: "Test", lastName: "Kunde", offerType: "bu", updatedAt: "2026-11-02T09:00:00Z", payload: { auftragId: DEAL } }, "deal");
const draftOf = (offerType: string, variantId = "v1", variantName = ""): Reply => ({ body: { dealId: DEAL, offerType, payload: { activeOffer: offerType, Kundendaten: { firstName: "Test", lastName: "Kunde" } }, revision: 3, updatedAt: "2026-11-23T09:15:00.000Z", variantId, variantName } });
const variant = (over: Partial<DealVariant> = {}): DealVariant => ({
  variantId: "v1", name: "Variante 1", offerType: "bu", offerNumber: "", status: "draft", sentAt: null, sentChannel: null, signedAt: null, total: null,
  revision: 3, updatedAt: "2026-11-23T09:15:00.000Z", notChosenAt: null, isDefault: true, numbers: [], ...over,
});
const SENT = variant({ variantId: "v1", name: "Mit Wanne", offerNumber: "ANG2026-1120-100000", status: "sent", sentAt: "2026-11-20T10:00:00.000Z", numbers: ["ANG2026-1120-100000"], isDefault: false });
const SIGNED = variant({ variantId: "v-0000000000a1", name: "Ohne Wanne", offerNumber: "ANG2026-1121-110000", status: "signed", numbers: ["ANG2026-1121-110000"], isDefault: true, updatedAt: "2026-11-21T11:00:00.000Z" });
const listOf = (...variants: DealVariant[]): Reply => ({ body: { dealId: DEAL, defaultVariantId: variants.find((v) => v.isDefault)?.variantId ?? null, variants } });
const FAIL: Reply = { status: 500, body: { error: { code: "X", message: "x", requestId: "t" } } };
const BY_DEAL = `GET /api/offers/v2/by-deal/${DEAL}`;
const VARIANTS = `GET /api/deals/${DEAL}/variants`;
const DRAFT = `GET /api/deals/${DEAL}/draft`;
const SWITCH = `POST /api/deals/${DEAL}/type-switch`;
const SECOND = `POST /api/deals/${DEAL}/second-offer`;
const PLAN = {
  "GET /api/planning/v2/today": { body: lean.today }, "GET /api/planning/v2/today?date=*": { body: lean.today }, "GET /api/planning/v2/week?from=*": { body: lean.week },
  "POST /api/bitrix/log-action": { body: { ok: true } }, "GET /api/offers/by-deal/*": { body: [] },
  "GET /api/deals/*/related": { body: { dealId: DEAL, related: [] } }, "GET /api/deals/*/customer": FAIL, "GET /api/bitrix/contact/*": FAIL,
};
const HOME = { "GET /api/planning/v2/today": { body: { ok: true, plan: null } }, "GET /api/offers/v2/search*": { body: { rows: [] } } };
const switched = (b: unknown, more: Obj = {}): Reply => ({ body: { ok: true, creationId: (b as Obj).creationId, dealId: DEAL, sourceVariantId: "v1", variantId: NEWV, variantName: "Alltagshilfe", offerType: (b as Obj).offerType, revision: 1, repeated: false, ...more } });

const card = (id: string) => document.querySelector(`[data-testid="appointment"][data-id="${id}"]`) as HTMLElement;
async function pick(title: string) {
  await waitFor(() => expect(card("a1")).toBeTruthy());
  await userEvent.click(within(card("a1")).getByRole("button", { name: "In Konfigurator öffnen" }));
  await userEvent.click(await screen.findByRole("button", { name: title }));
}
const openByNumber = async () => { await userEvent.type(await screen.findByLabelText("Öffnen"), `${DEAL}{Enter}`); };
const keys = (s: { calls: { key: string }[] }, key: string) => s.calls.filter((c) => c.key === key);
/** the variant list never answers (slow server) */
function slowVariants() {
  const impl = vi.mocked(fetch).getMockImplementation()!;
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => (url.endsWith("/variants") && (init?.method ?? "GET") === "GET" ? new Promise<Response>(() => {}) : impl(url, init))));
}

describe("offer picker from an appointment", () => {
  it("an offer of the picked type: opens directly, no dialog „Varianten und Angebote“", async () => {
    fakeServer({ ...BASE, ...PLAN, [DRAFT]: draftOf("bu"), [VARIANTS]: listOf(variant()), [BY_DEAL]: { body: { rows: [draftRow()] } } });
    const router = renderApp("/");
    await pick("Badumbau");
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/deal\/70001\/bu/));
    expect(router.state.location.search).toBe("?variante=v1");
    expect(screen.queryByRole("dialog", { name: "Varianten und Angebote" })).toBeNull();
    expect(screen.queryByTestId("deal-start")).toBeNull(); // the old app's documents do not stop it either
  });

  it("several variants of the type, the one opened last signed: opens that one directly (locked as any signed offer), nothing created", async () => {
    const srv = fakeServer({ ...BASE, ...PLAN, [DRAFT]: draftOf("bu"), [VARIANTS]: listOf(SENT, SIGNED), [BY_DEAL]: { body: { rows: [] } },
      [`${DRAFT}?variant=${SIGNED.variantId}`]: draftOf("bu", SIGNED.variantId, SIGNED.name) });
    const router = renderApp("/");
    await pick("Badumbau");
    await waitFor(() => expect(router.state.location.search).toBe("?variante=v-0000000000a1"));
    expect(router.state.location.pathname).toMatch(/^\/deal\/70001\/bu/);
    expect(srv.calls.some((c) => /type-switch|second-offer|\/variants$/.test(c.key) && c.key.startsWith("POST "))).toBe(false);
  });

  it("another type, nothing sent: a new variant of that type on this deal starts at once (ONE request, no question)", async () => {
    const srv = fakeServer({ ...BASE, ...PLAN, [DRAFT]: draftOf("bu"), [VARIANTS]: listOf(variant()), [BY_DEAL]: { body: { rows: [] } },
      [SWITCH]: (b) => switched(b), [`${DRAFT}?variant=${NEWV}`]: draftOf("ah", NEWV, "Alltagshilfe") });
    const router = renderApp("/");
    await pick("Alltagshilfe");
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/deal\/70001\/ah/));
    expect(router.state.location.search).toBe(`?variante=${NEWV}`);
    expect(keys(srv, SWITCH).map((c) => (c as unknown as { body: unknown }).body)).toEqual([{ offerType: "ah", creationId: expect.stringMatching(CREATION_ID_RE), variantId: "v1" }]);
    expect(keys(srv, SECOND)).toHaveLength(0);
    expect(screen.queryByTestId("picker-choice")).toBeNull();
    expect(screen.queryByTestId("second-offer-dialog")).toBeNull();
    expect(toast.success).toHaveBeenCalledWith(SWITCH_TEXT.switched("Alltagshilfe"));
  });

  it("another type, nothing sent, the server refuses: its message in the picker, nothing opens", async () => {
    const msg = "Das Angebot hat noch keine Deal-Nummer. Bitte speichern Sie es zuerst unter einem Bitrix-Auftrag.";
    fakeServer({ ...BASE, ...PLAN, [DRAFT]: draftOf("bu"), [VARIANTS]: listOf(variant()), [BY_DEAL]: { body: { rows: [] } },
      [SWITCH]: { status: 409, body: { error: { code: "TYPE_SWITCH_TEMP_DEAL", message: msg, requestId: "t" } } } });
    const router = renderApp("/");
    await pick("Alltagshilfe");
    expect(await screen.findByTestId("picker-note")).toHaveTextContent(msg);
    expect(router.state.location.pathname).toBe("/");
  });

  it("another type, nothing sent, no answer: kept on the device, the dialog offers „Erneut versuchen“ with the SAME id", async () => {
    let n = 0;
    const srv = fakeServer({ ...BASE, ...PLAN, [DRAFT]: draftOf("bu"), [VARIANTS]: listOf(variant()), [BY_DEAL]: { body: { rows: [] } },
      [SWITCH]: (b) => (++n === 1 ? { status: 502, body: { error: { code: "HTTP_ERROR", message: "Bad Gateway", requestId: "t" } } } : switched(b)),
      [`${DRAFT}?variant=${NEWV}`]: draftOf("ah", NEWV, "Alltagshilfe") });
    const router = renderApp("/");
    await pick("Alltagshilfe");
    const d = await screen.findByTestId("type-switch-result");
    expect(d).toHaveAttribute("data-kind", "no-answer");
    await userEvent.click(within(d).getByRole("button", { name: SWITCH_TEXT.retry }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/deal\/70001\/ah/));
    const ids = keys(srv, SWITCH).map((c) => ((c as unknown as { body: unknown }).body as Obj).creationId);
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0]);
  });

  it("another type, the deal's offer was sent: ONE confirmation that a new Auftrag is created, then today's creation unchanged", async () => {
    const srv = fakeServer({ ...BASE, ...PLAN, [DRAFT]: draftOf("bu"), [VARIANTS]: listOf({ ...SENT, isDefault: true }), [BY_DEAL]: { body: { rows: [] } },
      [SECOND]: (b) => ({ body: { ok: true, creationId: (b as Obj).creationId, sourceDealId: DEAL, sourceVariantId: "v1", dealId: NEW, offerType: (b as Obj).offerType, variantId: "v1", revision: 1, comments: "ok", repeated: false } }),
      [`GET /api/deals/${NEW}/draft`]: { body: { ...(draftOf("ah").body as Obj), dealId: NEW } } });
    const router = renderApp("/");
    await pick("Alltagshilfe");
    const dlg = await screen.findByTestId("second-offer-dialog");
    expect(dlg).toHaveAttribute("data-step", "confirm");
    expect(within(dlg).getByTestId("second-offer-lead")).toHaveTextContent("Zu Auftrag 70001 wurde bereits ein Angebot versendet. Für das Angebot Alltagshilfe wird deshalb ein neuer Auftrag angelegt.");
    expect(within(dlg).getByTestId("second-offer-summary")).toHaveTextContent("Angebotsart: Alltagshilfe");
    expect(dlg.querySelector("[data-way]")).toBeNull(); // no choice of the way
    expect(keys(srv, SECOND)).toHaveLength(0); // nothing before the confirmation
    expect(keys(srv, SWITCH)).toHaveLength(0);
    await userEvent.click(within(dlg).getByRole("button", { name: TEXT.yes }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/deal/${NEW}/ah/Kundendaten`));
    expect(keys(srv, SECOND).map((c) => (c as unknown as { body: unknown }).body)).toEqual([{ offerType: "ah", creationId: expect.stringMatching(CREATION_ID_RE), variantId: "v1" }]);
  });

  it("another type, the deal's offer was signed: the same confirmation; „Abbrechen“ creates nothing", async () => {
    const srv = fakeServer({ ...BASE, ...PLAN, [DRAFT]: draftOf("bu"), [VARIANTS]: listOf(SENT, SIGNED), [BY_DEAL]: { body: { rows: [] } } });
    const router = renderApp("/");
    await pick("Handlauf");
    const dlg = await screen.findByTestId("second-offer-dialog");
    expect(dlg).toHaveAttribute("data-step", "confirm");
    expect(within(dlg).getByTestId("second-offer-lead")).toHaveTextContent("Für das Angebot Handlauf wird deshalb ein neuer Auftrag angelegt.");
    await userEvent.click(within(dlg).getByRole("button", { name: TEXT.cancel }));
    await waitFor(() => expect(screen.queryByTestId("second-offer-dialog")).toBeNull());
    expect(keys(srv, SECOND)).toHaveLength(0);
    expect(router.state.location.pathname).toBe("/");
  });

  it("another type that exists under another Auftrag of this customer: that one is offered first (owner 2026-12-08), nothing created", async () => {
    const srv = fakeServer({ ...BASE, ...PLAN, [DRAFT]: draftOf("bu"), [VARIANTS]: listOf(variant()), [BY_DEAL]: { body: { rows: [] } },
      [`GET /api/deals/${DEAL}/related`]: { body: { dealId: DEAL, related: [{ dealId: NEW, offerType: "ah", role: "created", createdAt: "2026-11-20T09:00:00.000Z", creationId: "c".repeat(32), status: "draft" }] } } });
    renderApp("/");
    await pick("Alltagshilfe");
    expect(await screen.findByTestId("picker-same")).toHaveTextContent(`Auftrag ${NEW}`);
    expect(keys(srv, SWITCH)).toHaveLength(0);
  });

  it("Winterdienst on a Badumbau deal (cannot be a further offer): the choice as before", async () => {
    fakeServer({ ...BASE, ...PLAN, [DRAFT]: draftOf("bu"), [VARIANTS]: listOf(variant()), [BY_DEAL]: { body: { rows: [] } } });
    renderApp("/");
    await pick("Winterdienst");
    const c = await screen.findByTestId("picker-choice");
    expect(within(c).getByRole("button", { name: "Bestehendes Angebot (Badumbau) öffnen" })).toBeInTheDocument();
  });

  it("no draft and no stored documents: the offer starts at once, as before", async () => {
    fakeServer({ ...BASE, ...PLAN, [VARIANTS]: listOf(), [BY_DEAL]: { body: { rows: [] } } });
    const router = renderApp("/");
    await pick("Badumbau");
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/deal\/70001\/bu/));
  });

  it("variant list fails: as before (no stored documents → straight into the draft)", async () => {
    fakeServer({ ...BASE, ...PLAN, [DRAFT]: draftOf("bu"), [VARIANTS]: FAIL, [BY_DEAL]: { body: { rows: [] } } });
    const router = renderApp("/");
    await pick("Badumbau");
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/deal\/70001\/bu/));
  });
});

describe("„Öffnen“ with a deal number", () => {
  it("variants AND stored documents: the variant opened last opens directly", async () => {
    fakeServer({ ...BASE, ...HOME, [DRAFT]: draftOf("bu"), [VARIANTS]: listOf(SENT, SIGNED),
      [`${DRAFT}?variant=${SIGNED.variantId}`]: draftOf("bu", SIGNED.variantId, SIGNED.name),
      [BY_DEAL]: { body: { rows: [draftRow()] } } });
    const router = renderApp("/");
    await openByNumber();
    await waitFor(() => expect(router.state.location.search).toBe("?variante=v-0000000000a1"));
    expect(router.state.location.pathname).toMatch(/^\/deal\/70001\/bu/);
    expect(screen.queryByTestId("deal-start")).toBeNull();
  });

  it("no draft: the message, the tiles and the list, as before", async () => {
    fakeServer({ ...BASE, ...HOME, [DRAFT]: NO_DRAFT, [VARIANTS]: listOf(), [BY_DEAL]: { body: { rows: [draftRow()] } } });
    renderApp("/");
    await openByNumber();
    await screen.findByText(/Für Auftrag 70001 gibt es noch kein Angebot/);
    expect(await screen.findByTestId("deal-documents")).toHaveTextContent("Test Kunde");
  });

  it("variant list never answers: after the wait as before (U-063 list with the autosaved state)", async () => {
    fakeServer({ ...BASE, ...HOME, [DRAFT]: draftOf("bwt"), [BY_DEAL]: { body: { rows: [draftRow()] } } });
    slowVariants();
    const router = renderApp("/");
    await openByNumber();
    const ds = await screen.findByTestId("deal-start", {}, { timeout: DEAL_DOCS_WAIT_MS + 2000 });
    await userEvent.click(within(ds).getByRole("button", { name: "Automatisch gespeicherten Stand öffnen (23.11.2026, 10:15, Version 3)" }));
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/deal\/70001\/bwt/));
  });

  it("variant list and documents never answer: straight into the draft after the wait, as before", async () => {
    fakeServer({ ...BASE, ...HOME, [DRAFT]: draftOf("bwt") });
    const impl = vi.mocked(fetch).getMockImplementation()!;
    vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => (url.endsWith("/variants") || url.startsWith("/api/offers/v2/by-deal/") ? new Promise<Response>(() => {}) : impl(url, init))));
    const router = renderApp("/");
    await openByNumber();
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/deal\/70001\/bwt/), { timeout: DEAL_DOCS_WAIT_MS + 2000 });
  });
});
