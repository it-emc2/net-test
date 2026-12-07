// The pure rules of a background completion's retries (signing/completion-retry.ts) and the
// office notice text (completion-notice.ts).
import { describe, expect, it } from "vitest";
import { DEAL_MOVE_RETRY_WINDOW_MS, GIVE_UP_AFTER_MS, isRetryDue, nextRetryAt, planAfterRun, stepNeedsRun, stepRetryAllowed, stepsToRun } from "../src/modules/signing/completion-retry.js";
import { officeNotice } from "../src/modules/signing/completion-notice.js";

const MIN = 60 * 1000;
const T0 = new Date("2026-12-07T10:00:00Z");
const at = (min: number) => new Date(T0.getTime() + min * MIN);
const offsetOf = (d: Date | null) => (d ? (d.getTime() - T0.getTime()) / MIN : null);

describe("which steps run", () => {
  it("never ran or failed: runs; ok, skipped and kept-first never run twice", () => {
    expect([undefined, "failed"].map(stepNeedsRun)).toEqual([true, true]);
    expect(["ok", "skipped", "kept-first"].map(stepNeedsRun)).toEqual([false, false, false]);
    expect(stepsToRun({ stored: "ok", email: "ok", bitrix: "failed", partnerFiling: "skipped", dealMove: "kept-first", afterCompletion: "ok" })).toEqual(["bitrix"]);
    expect(stepsToRun(null)).toEqual(["stored", "email", "bitrix", "partnerFiling", "dealMove", "afterCompletion"]);
    expect(stepsToRun({})).toHaveLength(6);
  });
});

describe("the retry schedule", () => {
  it("2, 5, 15, 30 minutes after the first failure, then hourly", () => {
    expect(offsetOf(nextRetryAt(T0, T0))).toBe(2);
    expect(offsetOf(nextRetryAt(T0, at(2)))).toBe(5);
    expect(offsetOf(nextRetryAt(T0, at(5)))).toBe(15);
    expect(offsetOf(nextRetryAt(T0, at(15)))).toBe(30);
    expect(offsetOf(nextRetryAt(T0, at(30)))).toBe(60);
    expect(offsetOf(nextRetryAt(T0, at(60)))).toBe(120);
    expect(offsetOf(nextRetryAt(T0, at(23 * 60)))).toBe(24 * 60);
  });
  it("a late run skips the slots it missed", () => {
    expect(offsetOf(nextRetryAt(T0, at(3)))).toBe(5);
    expect(offsetOf(nextRetryAt(T0, at(200)))).toBe(240);
  });
  it("gives up after the run at (or after) the 24-hour mark", () => {
    expect(nextRetryAt(T0, at(24 * 60))).toBeNull();
    expect(nextRetryAt(T0, new Date(T0.getTime() + GIVE_UP_AFTER_MS + MIN))).toBeNull();
  });
  it("due: a retry time that has come, not given up", () => {
    expect(isRetryDue({ nextRetryAt: at(2) }, at(2))).toBe(true);
    expect(isRetryDue({ nextRetryAt: at(2) }, at(1))).toBe(false);
    expect(isRetryDue({ nextRetryAt: at(2), gaveUpAt: at(3) }, at(5))).toBe(false);
    expect(isRetryDue({ nextRetryAt: null }, at(5))).toBe(false);
    expect(isRetryDue(null, at(5))).toBe(false);
  });
});

describe("the deal move: retried only within the first hour", () => {
  it("allowed up to and including the first hourly retry; other steps always", () => {
    expect(DEAL_MOVE_RETRY_WINDOW_MS).toBe(60 * MIN);
    expect([2, 5, 15, 30, 60].map((m) => stepRetryAllowed("dealMove", T0, at(m)))).toEqual([true, true, true, true, true]);
    expect(stepRetryAllowed("dealMove", T0, at(61))).toBe(false);
    expect(stepRetryAllowed("bitrix", T0, at(23 * 60))).toBe(true);
  });
  it("planAfterRun: the deal move alone after its last retry = give up now", () => {
    expect(planAfterRun(["dealMove"], T0, at(30))).toEqual({ next: at(60), retrying: ["dealMove"], giveUp: false });
    expect(planAfterRun(["dealMove"], T0, at(60))).toEqual({ next: null, retrying: [], giveUp: true });
    expect(planAfterRun(["dealMove", "bitrix"], T0, at(60))).toEqual({ next: at(120), retrying: ["bitrix"], giveUp: false });
    expect(planAfterRun(["bitrix"], T0, at(24 * 60))).toEqual({ next: null, retrying: [], giveUp: true });
    expect(planAfterRun([], T0, at(5))).toEqual({ next: null, retrying: [], giveUp: false });
  });
});

describe("the office notice", () => {
  it("names offer, deal and the failed steps in plain words; says whether the server keeps trying", () => {
    const n = officeNotice({ offerNumber: "ANG-1", dealId: "123", failed: ["bitrix", "email", "dealMove", "stored"], renderFailed: false, gaveUp: false });
    expect(n.subject).toBe("Online-Unterschrift ANG-1: Nacharbeit läuft");
    expect(n.text).toContain("Angebot: ANG-1\nDeal: 123\n");
    for (const s of ["- Ablage in Bitrix", "- Bestätigungs-E-Mail an den Kunden", "- Verschieben des Deals", "- Speichern der unterschriebenen PDFs"]) expect(n.text).toContain(s);
    expect(n.text).toContain("versucht es automatisch erneut");
    expect(n.text).toContain("- Verschieben des Deals – der Server versucht es eine Stunde lang; klappt es nicht, bitte den Deal von Hand verschieben");
    const g = officeNotice({ offerNumber: "ANG-1", dealId: "", failed: ["bitrix"], renderFailed: false, gaveUp: true });
    expect(g.subject).toContain("eingestellt");
    expect(g.text).not.toContain("Deal:");
    expect(g.text).toContain("gibt auf");
    expect(officeNotice({ offerNumber: "ANG-1", dealId: "1", failed: ["dealMove"], renderFailed: false, gaveUp: true }).text).toContain("- Verschieben des Deals\n");
  });
});
