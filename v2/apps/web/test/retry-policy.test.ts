// Save safety net (owner 2026-12-04): which failed saves are sent again, and after how long.
import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetUnanswered, hasUnanswered, ownSaveVersion, rememberUnanswered, retryPending, scheduleRetry, sendKey, stableJson, stopRetry } from "../src/features/offer/model/save-retry.js";
import { isRetryable, retryDelay, RETRY_DELAYS_MS } from "../src/shared/offline/retry-policy.js";

afterEach(() => { stopRetry(); forgetUnanswered(); });

describe("retry policy", () => {
  it.each([[0, true], [408, true], [429, true], [500, true], [502, true], [503, true], [504, true], [400, false], [401, false], [403, false], [404, false], [409, false], [413, false], [422, false]])("status %i → sent again: %s", (status, yes) => {
    expect(isRetryable(status)).toBe(yes);
  });

  it("5 s, 10 s, then every 20 s — never gives up", () => {
    expect([0, 1, 2, 3, 10, 1000].map(retryDelay)).toEqual([5_000, 10_000, 20_000, 20_000, 20_000, 20_000]);
    expect(retryDelay(-1)).toBe(5_000);
    expect(RETRY_DELAYS_MS.at(-1)).toBe(20_000); // today's UI replays every 20 s
  });
});

describe("retry timer", () => {
  it("runs after the growing delays; a stop starts over with the short one", () => {
    vi.useFakeTimers();
    const run = vi.fn();
    scheduleRetry(run);
    vi.advanceTimersByTime(4_999); expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1); expect(run).toHaveBeenCalledTimes(1);
    scheduleRetry(run);
    vi.advanceTimersByTime(9_999); expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1); expect(run).toHaveBeenCalledTimes(2);
    scheduleRetry(run); vi.advanceTimersByTime(20_000); expect(run).toHaveBeenCalledTimes(3);
    scheduleRetry(run); vi.advanceTimersByTime(20_000); expect(run).toHaveBeenCalledTimes(4);
    scheduleRetry(run); expect(retryPending()).toBe(true);
    stopRetry(); expect(retryPending()).toBe(false);
    vi.advanceTimersByTime(60_000); expect(run).toHaveBeenCalledTimes(4);
    scheduleRetry(run); vi.advanceTimersByTime(5_000); expect(run).toHaveBeenCalledTimes(5);
  });

  it("one timer at a time: scheduling again replaces the waiting one", () => {
    vi.useFakeTimers();
    const run = vi.fn();
    scheduleRetry(run); scheduleRetry(run);
    vi.advanceTimersByTime(60_000);
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe("sends without an answer (a 409 after them may be this device's own save)", () => {
  const key = sendKey("4711", "v1", 3, 7);
  it("matches the server's payload whatever its key order; only on the same base revision", () => {
    rememberUnanswered(key, 4, { a: 1, b: { c: [1, 2], d: "x" } });
    rememberUnanswered(key, 6, { a: 2 });
    expect(hasUnanswered(key)).toBe(true);
    expect(ownSaveVersion(key, { b: { d: "x", c: [1, 2] }, a: 1 })).toBe(4);
    expect(ownSaveVersion(key, { a: 2 })).toBe(6);
    expect(ownSaveVersion(key, { a: 3 })).toBeNull();
    expect(ownSaveVersion(sendKey("4711", "v1", 3, 8), { a: 2 })).toBeNull();
    rememberUnanswered(sendKey("4711", "v1", 3, 8), 9, { a: 9 }); // another base: the older sends no longer explain a 409
    expect(hasUnanswered(key)).toBe(false);
  });
  it("stable JSON sorts keys, keeps arrays in order", () => {
    expect(stableJson({ b: 1, a: [3, { z: 1, y: 2 }] })).toBe('{"a":[3,{"y":2,"z":1}],"b":1}');
  });
});
