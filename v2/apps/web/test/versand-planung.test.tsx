// „An Planung übergeben“ (P7-5 A): when it is offered (versand/handover-rules.ts) and the button with its
// confirmation, success, retryable error and double-tap protection (versand/HandOver.tsx). Nothing reaches Bitrix: fetch is faked.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { Providers, newQueryClient } from "../src/app/providers.js";
import { useOfferStore } from "../src/features/offer/index.js";
import { HandOver, resetHandOvers } from "../src/features/steps/versand/HandOver.js";
import { TEXT, dealOf, handOverView, onTodaysPlan } from "../src/features/steps/versand/handover-rules.js";
import { fakeServer, type Reply } from "./helpers.js";

const DEAL = "4711";
const TODAY = { ok: true, plan: { date: "2026-12-04", termine: [{ id: "a", status: "fixed", dealId: 4711 }, { id: "b", status: "cancelled", dealId: "815" }, { id: "c", status: "planned" }] } };
const SENT = { zusammenfassung: { versand: { art: "mail", versendetAm: "2026-12-04T10:00:00Z" } } };

describe("handover rules", () => {
  it("the deal number comes from auftragId (else the mail's), digits only", () => {
    expect(dealOf({ auftragId: " 4711 " })).toBe("4711");
    expect(dealOf({ mail: { auftragId: "4711" } })).toBe("4711");
    expect(dealOf({ auftragId: "ANG-12" })).toBe("");
    expect(dealOf({})).toBe("");
  });

  it("on today's plan: the deal has an appointment that was not cancelled", () => {
    expect(onTodaysPlan(TODAY, "4711")).toBe(true);
    expect(onTodaysPlan(TODAY, "815")).toBe(false); // cancelled
    expect(onTodaysPlan(TODAY, "999")).toBe(false);
    expect(onTodaysPlan(TODAY, "")).toBe(false);
    expect(onTodaysPlan(undefined, "4711")).toBe(false); // plan not loaded / failed
    expect(onTodaysPlan({ plan: null }, "4711")).toBe(false);
  });

  it("offered only for a bound, unsent deal of today's plan; after the hand-over the success stays", () => {
    const base = { deal: DEAL, today: TODAY, sent: false, handedOver: false };
    expect(handOverView(base)).toBe("offer");
    expect(handOverView({ ...base, deal: "" })).toBe("hidden");
    expect(handOverView({ ...base, deal: "999" })).toBe("hidden");
    expect(handOverView({ ...base, sent: true })).toBe("hidden");
    expect(handOverView({ ...base, today: undefined })).toBe("hidden");
    expect(handOverView({ ...base, handedOver: true })).toBe("done");
    expect(handOverView({ ...base, handedOver: true, deal: "" })).toBe("hidden");
  });
});

describe("HandOver button", () => {
  afterEach(() => resetHandOvers());

  const show = (offer: Record<string, unknown>, move: Reply | (() => Reply)) => {
    const server = fakeServer({ "GET /api/planning/v2/today": { body: TODAY }, [`POST /api/bitrix/deal/${DEAL}/move-zuteilen`]: typeof move === "function" ? () => move() : move });
    act(() => useOfferStore.setState({ offer: offer as never, dealId: DEAL }));
    render(<Providers client={newQueryClient()}><HandOver /></Providers>);
    return server;
  };
  const MOVE = `POST /api/bitrix/deal/${DEAL}/move-zuteilen`;
  const OK: Reply = { body: { ok: true, dealId: 4711 } };
  const FAIL: Reply = { status: 500, body: { error: { code: "BITRIX_ERROR", message: "Bitrix nicht erreichbar", requestId: "t" } } };

  it("is not shown for a sent offer or a deal not on today's plan", async () => {
    const s = show({ auftragId: DEAL, ...SENT }, OK);
    await waitFor(() => expect(s.count("GET /api/planning/v2/today")).toBe(1));
    expect(screen.queryByTestId("zf-handover")).toBeNull();
  });

  it("asks first; cancel changes nothing; confirm moves the deal once and shows the success instead of the button", async () => {
    const user = userEvent.setup();
    const s = show({ auftragId: DEAL }, OK);
    const button = await screen.findByRole("button", { name: TEXT.action });
    await user.click(button);
    const dialog = screen.getByRole("dialog", { name: TEXT.title });
    expect(dialog).toHaveTextContent(TEXT.question(DEAL));
    await user.click(screen.getByRole("button", { name: TEXT.cancel }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(s.count(MOVE)).toBe(0);

    await user.click(screen.getByRole("button", { name: TEXT.action }));
    await user.click(screen.getByRole("button", { name: TEXT.confirm }));
    expect(await screen.findByText(TEXT.done(DEAL))).toBeInTheDocument();
    expect(s.calls.find((c) => c.key === MOVE)?.body).toEqual({});
    expect(s.count(MOVE)).toBe(1);
    expect(screen.queryByRole("button", { name: TEXT.action })).toBeNull();
  });

  it("an error is shown and can be retried; the retry succeeds", async () => {
    const user = userEvent.setup();
    let fail = true;
    const s = show({ auftragId: DEAL }, () => (fail ? FAIL : OK));
    await user.click(await screen.findByRole("button", { name: TEXT.action }));
    await user.click(screen.getByRole("button", { name: TEXT.confirm }));
    expect(await screen.findByRole("alert")).toHaveTextContent(TEXT.failed);
    fail = false;
    await user.click(screen.getByRole("button", { name: TEXT.retry }));
    expect(await screen.findByText(TEXT.done(DEAL))).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(s.count(MOVE)).toBe(2);
  });

  it("a double tap on „Übergeben“ sends one request", async () => {
    const s = show({ auftragId: DEAL }, OK);
    fireEvent.click(await screen.findByRole("button", { name: TEXT.action }));
    const confirm = screen.getByRole("button", { name: TEXT.confirm });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(await screen.findByText(TEXT.done(DEAL))).toBeInTheDocument();
    expect(s.count(MOVE)).toBe(1);
  });

  it("within the session the hand-over is remembered: opened again, the success shows, no button", async () => {
    show({ auftragId: DEAL }, OK);
    fireEvent.click(await screen.findByRole("button", { name: TEXT.action }));
    fireEvent.click(screen.getByRole("button", { name: TEXT.confirm }));
    await screen.findByText(TEXT.done(DEAL));
    const { cleanup } = await import("@testing-library/react");
    cleanup();
    show({ auftragId: DEAL }, OK);
    expect(await screen.findByText(TEXT.done(DEAL))).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: TEXT.action })).toBeNull();
  });
});
