// Gesamt in the header on a PC (owner 2026-11-30): with a mouse and room (MONEY_IN_HEADER_QUERY) the
// step bar's money moves up into the header — same components, same numbers; the bar and the
// sidebar hide theirs under the same condition (MONEY_IN_HEADER_HIDES). iPad: nothing changes.
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { MONEY_IN_HEADER_HIDES, MONEY_IN_HEADER_QUERY, useNav } from "../src/features/offer/model/nav.js";
import { setCustomerMode } from "../src/shared/lib/customer-mode.js";
import { BASE, fakeServer, renderApp } from "./helpers.js";

const KEY = "t-0123456789abcdef01234567";
const nb = (t: string | null | undefined) => (t ?? "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
const price = (o: Record<string, unknown> = {}) => ({ total: 4500, selfPayAmount: 320, subsidyAmount: 4180, subsidyAmount_max: 4180, subsidyKind: "4180 MAXIMAL", ...o });
const payer = (p: string) => act(() => { (useOfferStore.getState().patch as any)("Kundendaten", { payer: p }); });
/** a PC at 1280 px: a mouse, wide (sidebar) and room for the money in the header */
const pc = (header = true) => vi.stubGlobal("matchMedia", (q: string) => ({
  matches: q === "(min-width: 1024px)" || (header && q === MONEY_IN_HEADER_QUERY), media: q, onchange: null,
  addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
}));
async function open(p: Record<string, unknown> = {}, who = "Selbstzahler") {
  fakeServer({ ...BASE, "POST /api/price": { body: price(p) } });
  renderApp(`/deal/${KEY}/bu/Optional`);
  await screen.findByRole("heading", { name: "Optionale Produkte" });
  payer(who);
}
const head = () => screen.getByTestId("header-total");
beforeEach(() => {
  HTMLElement.prototype.showPopover ??= function () {}; HTMLElement.prototype.hidePopover ??= function () {};
  useNav.setState({ sidebar: true });
  setCustomerMode(false);
});

describe("Gesamt in the header (PC)", () => {
  it("Selbstzahler: „Gesamt“ and the amount, inside the header", async () => {
    pc();
    await open();
    await waitFor(() => expect(nb(head().textContent)).toBe("Gesamt4.500,00 €"));
    expect(head().closest("header")).not.toBeNull();
    expect(within(head()).queryByText(/Eigenanteil/)).toBeNull();
  });

  it("Kassenkunde: Gesamt | Eigenanteil in green; a click opens the breakdown of the header's own popover", async () => {
    pc();
    await open({}, "Kassenkunde");
    const button = await within(head()).findByRole("button", { name: /^Gesamt 4\.500,00.*Eigenanteil 320,00.*Aufschlüsselung/ });
    expect(within(head()).getByTestId("selfpay-amount").className).toContain("text-green-800");
    expect(button.getAttribute("popovertarget")).toBe("selfpay-breakdown-header");
    const pop = document.getElementById("selfpay-breakdown-header")!;
    expect(nb(pop.textContent)).toContain("Zuschuss Pflegekasse−4.180,00 €");
    expect(nb(pop.textContent)).toContain("Eigenanteil Kunde320,00 €");
    await userEvent.setup().click(button); // the browser opens the popover; nothing here may throw
  });

  it("payer chosen, no subsidy option yet: the same „Zuschuss wählen“ link to Kundendaten", async () => {
    pc();
    await open({ subsidyAmount: 0, subsidyAmount_max: 0, selfPayAmount: 4500, subsidyKind: "" }, "Kassenkunde");
    const link = await within(head()).findByRole("link", { name: "Zuschuss wählen" });
    expect(link.getAttribute("href")).toBe(`/deal/${KEY}/bu/Kundendaten`);
    expect(nb(head().textContent)).toContain("4.500,00 €");
  });

  it("Kundenmodus: the header shows what the bar shows the customer today — Gesamt and Eigenanteil stay", async () => {
    pc();
    await open({}, "Kassenkunde");
    act(() => setCustomerMode(true));
    expect(await within(head()).findByTestId("selfpay-amount")).toHaveTextContent("320,00");
    expect(nb(head().textContent)).toContain("4.500,00 €");
  });

  it("Alltagshilfe: its monthly total with the Eigenanteil in green", async () => {
    pc();
    fakeServer({
      ...BASE, "GET /admin/api/config/public": { body: { ENTLASTUNGSBETRAG_MONAT: 131 } },
      "GET /api/deals/*/draft": { body: { dealId: "4712", revision: 3, offerType: "ah", payload: { activeOffer: "ah", ah: {}, Kundendaten: { payer: "Kassenkunde" } }, updatedAt: "2026-11-23T10:00:00.000Z", updatedBy: "ap@example.test" } },
    });
    renderApp("/deal/4712/ah/Kosten");
    await screen.findByTestId("ah-kosten");
    const ah = await within(head()).findByTestId("ah-total");
    expect(nb(ah.textContent)).toMatch(/^Gesamt \/ Monat.*Eigenanteil/);
    expect(ah.querySelector('[data-part="eigenanteil"]')!.className).toContain("text-green-800");
  });

  it("the step bar and the sidebar carry the class that hides their money where the header shows it", async () => {
    pc();
    await open({}, "Kassenkunde");
    await within(head()).findByTestId("selfpay-amount");
    expect(screen.getByTestId("sidebar-money").className).toContain(MONEY_IN_HEADER_HIDES);
    act(() => useNav.setState({ sidebar: false })); // sidebar closed: the step bar is there
    expect(await screen.findByTestId("bar-money")).toHaveClass(MONEY_IN_HEADER_HIDES);
    const own = await within(screen.getByTestId("bar-money")).findByRole("button", { name: /Aufschlüsselung/ });
    expect(own.getAttribute("popovertarget")).toBe("selfpay-breakdown"); // its own breakdown: no id twice in the page
  });
});

describe("no Gesamt in the header", () => {
  it("iPad (touch) or a narrow window: the header stays as it is, the step bar keeps the money", async () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }));
    await open({}, "Kassenkunde");
    await screen.findByTestId("bar-money");
    expect(screen.queryByTestId("header-total")).toBeNull();
    expect(await screen.findByRole("button", { name: /^Gesamt 4\.500,00.*Aufschlüsselung/ })).toBeInTheDocument();
  });

  it("PC 1024 px (mouse, but no room): no header block", async () => {
    pc(false);
    await open();
    await screen.findByTestId("sidebar-money");
    expect(screen.queryByTestId("header-total")).toBeNull();
  });

  it("Hauptmenü: no offer, no total", async () => {
    pc();
    fakeServer({ ...BASE, "GET /api/planning/current": { body: { planning: null } } });
    renderApp("/");
    await screen.findByText("Angebotskonfigurator");
    expect(screen.queryByTestId("header-total")).toBeNull();
  });
});
