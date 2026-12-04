// A new version on the server (shared/lib/update-check.ts): first answer = this page's version;
// a different one reloads an untouched page, otherwise the notice; the daily check at 19:30.
import { afterEach, describe, expect, it, vi } from "vitest";
import { decideUpdate, nextDailyCheck, startDailyCheck, untouched, type PageState } from "../src/shared/lib/update-check.js";

const QUIET: PageState = { typed: false, unsaved: false, saveState: "idle", dialogOpen: false };

describe("decideUpdate", () => {
  it("the first answer is the version this page runs", () => {
    expect(decideUpdate(null, "b1", QUIET)).toEqual({ action: "baseline", buildId: "b1" });
  });
  it("no answer (offline, error) or the same version: nothing", () => {
    expect(decideUpdate("b1", null, QUIET)).toEqual({ action: "none" });
    expect(decideUpdate(null, undefined, QUIET)).toEqual({ action: "none" });
    expect(decideUpdate("b1", "b1", { ...QUIET, typed: true })).toEqual({ action: "none" });
  });
  it("new version, untouched page (also right after a save): reload by itself", () => {
    expect(decideUpdate("b1", "b2", QUIET)).toEqual({ action: "reload" });
    expect(decideUpdate("b1", "b2", { ...QUIET, saveState: "saved" })).toEqual({ action: "reload" });
  });
  it.each<[string, Partial<PageState>]>([
    ["typed since the page was loaded", { typed: true }],
    ["unsaved changes in the open offer", { unsaved: true }],
    ["saving runs", { saveState: "saving" }],
    ["a save failed (unsent)", { saveState: "failed" }],
    ["the draft was changed elsewhere", { saveState: "conflict" }],
    ["a dialog is open", { dialogOpen: true }],
  ])("new version, %s: the notice, never a reload", (_, p) => {
    expect(untouched({ ...QUIET, ...p })).toBe(false);
    expect(decideUpdate("b1", "b2", { ...QUIET, ...p })).toEqual({ action: "notice" });
  });
  it("an unknown save state counts as busy (when in doubt: the notice)", () => {
    expect(decideUpdate("b1", "b2", { ...QUIET, saveState: "something-new" })).toEqual({ action: "notice" });
  });
});

describe("daily check at 19:30", () => {
  afterEach(() => vi.useRealTimers());
  it("next check: today 19:30 while ahead, else tomorrow", () => {
    expect(nextDailyCheck(new Date(2026, 11, 4, 8, 0))).toEqual(new Date(2026, 11, 4, 19, 30));
    expect(nextDailyCheck(new Date(2026, 11, 4, 19, 30))).toEqual(new Date(2026, 11, 5, 19, 30));
    expect(nextDailyCheck(new Date(2026, 11, 31, 22, 0))).toEqual(new Date(2027, 0, 1, 19, 30));
  });
  it("runs at 19:30 and again the next day; stop ends it", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 4, 19, 0));
    const check = vi.fn();
    const stop = startDailyCheck(check);
    vi.advanceTimersByTime(29 * 60_000);
    expect(check).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(check).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(24 * 3600_000);
    expect(check).toHaveBeenCalledTimes(2);
    stop();
    vi.advanceTimersByTime(48 * 3600_000);
    expect(check).toHaveBeenCalledTimes(2);
  });
});
