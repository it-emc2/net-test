// „Anrufen“ beside the customer's phone number on Kundendaten (today: #phoneCallBtn, main contact
// only): a tel: link with "+" and digits only; no callable number → no link.
import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { telHref, phoneDigits } from "../src/shared/lib/phone.js";
import { BASE, fakeServer, renderApp } from "./helpers.js";

afterEach(() => vi.unstubAllGlobals());

describe("rule (today's normalizePhoneHref)", () => {
  it("keeps + and digits", () => {
    expect(phoneDigits(" +49 (9281) 000-001 ")).toBe("+499281000001");
    expect(telHref("0170 / 000002")).toBe("tel:0170000002");
  });
  it("nothing callable → no link", () => {
    for (const v of ["", "   ", "+", "abc", null, undefined]) expect(telHref(v)).toBe("");
  });
});

describe("Kundendaten", () => {
  it("the link appears with a number, dials it, and goes again when the field is emptied; the contact person's number has none", async () => {
    fakeServer({ ...BASE });
    renderApp("/deal/65462/bu/Kundendaten");
    const phone = await screen.findByLabelText("Telefonnummer");
    expect(screen.queryByTestId("kd-call")).toBeNull();
    await userEvent.type(phone, "+49 9281 / 000-001");
    const link = screen.getByRole("link", { name: "Kunde anrufen: +49 9281 / 000-001" });
    expect(link).toHaveAttribute("href", "tel:+499281000001");
    expect(link).toHaveTextContent("Anrufen");
    act(() => useOfferStore.getState().patch("Kundendaten" as never, { cp_phone: "0170 000002" } as never));
    expect(screen.getAllByTestId("kd-call")).toHaveLength(1); // as today: only the main contact's number
    await userEvent.clear(phone);
    expect(screen.queryByTestId("kd-call")).toBeNull();
  });
});
