// Kundendaten: the care level Bitrix knows answers „Kunde hat Pflegegrad?“ of a NEW offer of a deal
// (UX-CHANGES U-113, proposed — a DELIBERATE DIFFERENCE: today's UI never reads it, so it is not in the
// recording fixtures/kundendaten-bitrix.json; that replay stays as recorded, with answers without `pflege`).
// The server sends `pflege` (deal field first, else the contact's — apps/server deal-customer.test.ts).
import { customerOfContact, type DealCustomerResponse, type DealPflege } from "@oc/api-contract";
import { emptyOffer } from "@oc/domain";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { careChanges, dealFill } from "../src/features/steps/kundendaten/fill.js";
import { BASE, fakeServer, renderApp } from "./helpers.js";

const offer = () => useOfferStore.getState().offer as Record<string, any>;
const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const CONTACT = { ID: "7001", HONORIFIC: "HNR_DE_1", NAME: "Erika", LAST_NAME: "Testkundin", ADDRESS: "Probeweg 3", ADDRESS_CITY: "Teststadt", ADDRESS_POSTAL_CODE: "95000" };
const NOTHING: DealPflege = { grad: null, none: false, source: null };
const answer = (pflege?: DealPflege): DealCustomerResponse => ({
  dealId: "4711", dealTitle: "Test", customer: customerOfContact(CONTACT), vermieter: { erforderlich: null, liegtVor: null },
  ...(pflege ? { pflege } : {}), source: "batch", loadedAt: "2026-12-01T10:00:00.000Z",
});
const level = (grad: DealPflege["grad"], source: DealPflege["source"] = "deal"): DealPflege => ({ grad, none: false, source });
const group = (name: string) => screen.getByRole("group", { name });
const checked = (name: string) => (within(group(name)).queryAllByRole("radio") as HTMLInputElement[]).find((r) => r.checked)?.value ?? "";
const reset = () => { cleanup(); useOfferStore.getState().close(); localStorage.clear(); };

async function openDeal(type: string, pflege?: DealPflege) {
  const srv = fakeServer({ ...BASE, "GET /api/deals/4711/customer": { body: answer(pflege) } });
  renderApp(`/deal/4711/${type}/Kundendaten`);
  await screen.findByRole("heading", { name: "Kontaktdaten des Kunden" });
  await waitFor(() => expect(offer().auftragId).toBe("4711"));
  await waitFor(() => expect(offer().Kundendaten.bitrixContactId).toBe("7001"));
  return srv;
}

describe("the rule (careChanges)", () => {
  it("a level → „Ja“ and the level, as tapping them stores it; the payer is not touched", () => {
    expect(careChanges("bu", level("3"), { payer: "Kassenkunde" }, "7001")).toEqual({ hasPflegegrad: "Ja", pflegegrad: "3" });
    expect(careChanges("bu", level("5", "contact"), {}, null)).toEqual({ hasPflegegrad: "Ja", pflegegrad: "5" });
  });
  it("Alltagshilfe: its stored Wohnumfeld default goes, as when the question is tapped", () => {
    const c = careChanges("ah", level("2"), { payer: "Kassenkunde", wohnumfeldDone: "Nein" }, "7001");
    expect(c).toEqual({ hasPflegegrad: "Ja", pflegegrad: "2", wohnumfeldDone: undefined });
    expect("wohnumfeldDone" in c).toBe(true);
  });
  it("Bitrix says none, nothing, or no answer at all → the question stays unanswered (never „Nein“)", () => {
    expect(careChanges("bu", { grad: null, none: true, source: "deal" }, {}, "7001")).toEqual({});
    expect(careChanges("bu", NOTHING, {}, "7001")).toEqual({});
    expect(careChanges("bu", undefined, {}, "7001")).toEqual({});
  });
  it("the offer belongs to another contact → nothing", () => {
    expect(careChanges("bu", level("3"), { bitrixContactId: "9999" }, "7001")).toEqual({});
    expect(careChanges("bu", level("3"), { bitrixContactId: "7001" }, "7001")).toEqual({ hasPflegegrad: "Ja", pflegegrad: "3" });
  });
  it("an answer that is there is never changed; a Selbstzahler is not asked", () => {
    expect(careChanges("bu", level("3"), { hasPflegegrad: "Nein" }, "7001")).toEqual({});
    expect(careChanges("bu", level("3"), { hasPflegegrad: "Ja", pflegegrad: "1" }, "7001")).toEqual({});
    expect(careChanges("bu", level("3"), { payer: "Selbstzahler" }, "7001")).toEqual({});
  });
  it("dealFill of a new offer: contact, then the level; nothing for a deal without a level", () => {
    const bu = () => emptyOffer("bu", { date: "" }) as Record<string, any>;
    const kd = dealFill(bu(), answer(level("4")), "bu").sections.Kundendaten!;
    expect(kd).toMatchObject({ firstName: "Erika", hasPflegegrad: "Ja", pflegegrad: "4" });
    expect(kd).not.toHaveProperty("payer");
    for (const p of [undefined, NOTHING, { grad: null, none: true, source: "contact" } as DealPflege]) {
      const k = dealFill(bu(), answer(p), "bu").sections.Kundendaten!;
      expect(k).not.toHaveProperty("hasPflegegrad");
      expect(k).not.toHaveProperty("pflegegrad");
    }
  });
});

describe("a NEW offer of a deal: the page", () => {
  it.each(["bu", "ah"])("%s: the stored offer is exactly what tapping „Ja“ and the level stores", async (type) => {
    await openDeal(type, level("3"));
    await waitFor(() => expect(offer().Kundendaten.pflegegrad).toBe("3"));
    await new Promise((r) => setTimeout(r, 50));
    const filled = copy(offer());
    reset();
    await openDeal(type); // no level from Bitrix: the rep taps
    expect(offer().Kundendaten.hasPflegegrad ?? "").toBe("");
    await userEvent.click(within(group("Kunde hat Pflegegrad?")).getByRole("radio", { name: "Ja" }));
    await userEvent.click(within(group("Welchen Pflegegrad?")).getByRole("radio", { name: "3" }));
    await new Promise((r) => setTimeout(r, 50));
    const tapped = copy(offer());
    delete filled.pricingRules; delete tapped.pricingRules;
    expect(filled).toEqual(tapped);
  });

  it("Bitrix says none: the question shows unanswered", async () => {
    await openDeal("bu", { grad: null, none: true, source: "deal" });
    await new Promise((r) => setTimeout(r, 50));
    expect(checked("Kunde hat Pflegegrad?")).toBe("");
    expect(offer().Kundendaten).not.toHaveProperty("hasPflegegrad");
  });

  it("an existing draft is never changed", async () => {
    const draft = { ...emptyOffer("bu", { date: "" }), auftragId: "4711" } as Record<string, any>;
    draft.Kundendaten = { ...draft.Kundendaten, firstName: "Schon", lastName: "Da", bitrixContactId: "7001" };
    fakeServer({ ...BASE, "GET /api/deals/*/draft": { body: { dealId: "4711", revision: 3, offerType: "bu", payload: draft, updatedAt: "2026-11-18T10:00:00.000Z", updatedBy: "ap@example.test" } }, "GET /api/deals/4711/customer": { body: answer(level("3")) } });
    renderApp("/deal/4711/bu/Kundendaten");
    await screen.findByRole("heading", { name: "Kontaktdaten des Kunden" });
    await new Promise((r) => setTimeout(r, 100));
    expect(offer().Kundendaten).not.toHaveProperty("hasPflegegrad");
    expect(offer().Kundendaten.firstName).toBe("Schon");
  });

  it("after loading the deal, choosing „Kassenkunde“ (also via Selbstzahler and back) keeps „Ja“ and the level", async () => {
    await openDeal("bu", level("3"));
    await waitFor(() => expect(checked("Kunde hat Pflegegrad?")).toBe("Ja"));
    expect(checked("Welchen Pflegegrad?")).toBe("3");
    expect(checked("Ist der Kunde Selbstzahler oder Kassenkunde?")).toBe("Kassenkunde"); // a new offer starts as Kassenkunde
    const payer = (v: string) => userEvent.click(within(group("Ist der Kunde Selbstzahler oder Kassenkunde?")).getByRole("radio", { name: v }));
    await payer("Kassenkunde");
    expect(checked("Kunde hat Pflegegrad?")).toBe("Ja");
    expect(checked("Welchen Pflegegrad?")).toBe("3");
    await payer("Selbstzahler");
    expect(screen.queryByRole("group", { name: "Kunde hat Pflegegrad?" })).toBeNull();
    await payer("Kassenkunde");
    expect(checked("Kunde hat Pflegegrad?")).toBe("Ja");
    expect(checked("Welchen Pflegegrad?")).toBe("3");
    expect(offer().Kundendaten).toMatchObject({ payer: "Kassenkunde", hasPflegegrad: "Ja", pflegegrad: "3" });
  });
});

describe("„Kontakt aus Bitrix laden“", () => {
  it("the deal's own contact (through the deal): an unanswered question takes the level", async () => {
    const srv = fakeServer({ ...BASE, "GET /api/deals/4711/customer": { body: answer(NOTHING) }, "GET /api/deals/4711/customer?fresh=1": { body: answer(level("2", "contact")) } });
    renderApp("/deal/4711/bu/Kundendaten");
    await waitFor(() => expect(offer().Kundendaten.bitrixContactId).toBe("7001"));
    expect(offer().Kundendaten).not.toHaveProperty("hasPflegegrad");
    await userEvent.click(screen.getByRole("button", { name: "Kontakt aus Bitrix laden" }));
    await waitFor(() => expect(offer().Kundendaten).toMatchObject({ hasPflegegrad: "Ja", pflegegrad: "2" }));
    expect(srv.count("GET /api/deals/4711/customer?fresh=1")).toBe(1);
  });

  it("an answered question is not changed", async () => {
    const srv = fakeServer({ ...BASE, "GET /api/deals/4711/customer": { body: answer(NOTHING) }, "GET /api/deals/4711/customer?fresh=1": { body: answer(level("2")) } });
    renderApp("/deal/4711/bu/Kundendaten");
    await waitFor(() => expect(offer().Kundendaten.bitrixContactId).toBe("7001"));
    await userEvent.click(within(group("Kunde hat Pflegegrad?")).getByRole("radio", { name: "Nein" }));
    await userEvent.click(screen.getByRole("button", { name: "Kontakt aus Bitrix laden" }));
    await waitFor(() => expect(srv.count("GET /api/deals/4711/customer?fresh=1")).toBe(1));
    await new Promise((r) => setTimeout(r, 50));
    expect(offer().Kundendaten.hasPflegegrad).toBe("Nein");
    expect(offer().Kundendaten).not.toHaveProperty("pflegegrad");
  });
});
