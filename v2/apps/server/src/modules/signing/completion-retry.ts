// Pure rules of a background completion (SIGNING_COMPLETION=background): which steps of a stored
// completion still have to run, when the next retry is due, when the server gives up.
// No I/O here — completion-background.ts applies them, the tests check them directly.

/** the retryable steps of a completion, in the order complete() runs them */
export const STEP_KEYS = ["stored", "email", "bitrix", "partnerFiling", "dealMove", "afterCompletion"] as const;
export type StepKey = (typeof STEP_KEYS)[number];
/** per step: "ok" | "failed" | "skipped" | "kept-first" (dealMove of a second variant); absent = never ran */
export type StepState = Partial<Record<StepKey, string>>;

/** what a background run knows from the runs before, and how it reports each step as it ends
 *  (routes.ts runSteps; completion-background.ts fills it) */
export interface StepRun {
  prior?: { steps: StepState; result?: Record<string, unknown> | null; decision?: { kind: string; lines: string[] } | null };
  onStep?(k: StepKey, status: string): Promise<unknown>;
  onDecision?(dec: { kind: string; lines: string[] }): Promise<unknown>;
  partner?: PartnerProgress;
  /** steps whose retry window is over: not run even though they failed (dealMove after its hour) */
  skip?: StepKey[];
}
/** per-person filing: the comments posted before; the partner contact as soon as it is known */
export interface PartnerProgress { done: string[]; onContact(id: string): Promise<unknown>; onDone(part: "main" | "partner"): Promise<unknown> }

/** a step runs (again) when it never ran or failed; ok/skipped/kept-first never run twice */
export const stepNeedsRun = (status: string | undefined) => status === undefined || status === "failed";
export const stepsToRun = (steps: StepState | null | undefined): StepKey[] => STEP_KEYS.filter((k) => stepNeedsRun(steps?.[k]));

const MIN = 60 * 1000;
/** retries 2, 5, 15 and 30 minutes after the first failure, then every hour … */
export const RETRY_OFFSETS_MS: readonly number[] = [2 * MIN, 5 * MIN, 15 * MIN, 30 * MIN, ...Array.from({ length: 24 }, (_, i) => (i + 1) * 60 * MIN)];
/** … up to 24 hours after it: the last retry runs at that mark, then the server gives up */
export const GIVE_UP_AFTER_MS = 24 * 60 * MIN;

/** The next retry after a failed run at `now`; null = give up. Offsets count from the FIRST failure,
 *  so a late sweep (server down for an hour) skips the slots it missed instead of running them all. */
export function nextRetryAt(firstFailedAt: Date, now: Date): Date | null {
  const since = now.getTime() - firstFailedAt.getTime();
  const offset = RETRY_OFFSETS_MS.find((o) => o > since && o <= GIVE_UP_AFTER_MS);
  return offset === undefined ? null : new Date(firstFailedAt.getTime() + offset);
}

/** a stored completion the sweep retries now */
export function isRetryDue(rec: { nextRetryAt?: Date | null; gaveUpAt?: Date | null } | null | undefined, now: Date): boolean {
  return !!rec?.nextRetryAt && !rec.gaveUpAt && new Date(rec.nextRetryAt).getTime() <= now.getTime();
}

/** The deal move is retried only within this time after the first failure (2, 5, 15, 30 min and the
 *  first hourly retry): later the office may have moved the deal by hand, and a late retry would push
 *  it back. Every other step keeps the 24-hour schedule. */
export const DEAL_MOVE_RETRY_WINDOW_MS = 60 * MIN;
/** may step `k` (still) be retried in a run due at `at`? */
export function stepRetryAllowed(k: StepKey, firstFailedAt: Date, at: Date): boolean {
  return k !== "dealMove" || at.getTime() - firstFailedAt.getTime() <= DEAL_MOVE_RETRY_WINDOW_MS;
}

/** After a run with failed steps: the next retry and the steps it will retry; no step left to
 *  retry (24 h over, or only a deal move whose hour is over) = give up now. */
export function planAfterRun(failed: StepKey[], firstFailedAt: Date, now: Date): { next: Date | null; retrying: StepKey[]; giveUp: boolean } {
  const next = failed.length ? nextRetryAt(firstFailedAt, now) : null;
  const retrying = next ? failed.filter((k) => stepRetryAllowed(k, firstFailedAt, next)) : [];
  return retrying.length ? { next, retrying, giveUp: false } : { next: null, retrying, giveUp: failed.length > 0 };
}
