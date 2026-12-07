// SIGNING_COMPLETION=background: the customer gets "signed" as soon as the last signature is stored;
// the completion (signed PDFs, mail, Bitrix filing, deal move, Kassenantrag) runs after the answer.
//
//   in the request   claim the completion (durable: a crash right after the answer leaves a claimed,
//                    unfinished record the sweep finds), then answer
//   after it         the "✍️ Dokument …" note, then the completion — detached, every error caught
//   each step        its status is written as it ends; a failed step is retried by the sweep
//                    (completion-retry.ts: 2, 5, 15, 30 min, then hourly, give up after 24 h;
//                    the deal move only within the first hour — later the office may have moved it)
//   the office       one e-mail when a completion first ends with failed steps, one on give-up —
//                    not via Bitrix, which is usually what failed; every failure in error_events
//
// A step that succeeded never runs again (no second customer mail, timeline entry or deal move).
import { ERROR_AREAS, ERROR_CODES, type ErrorCode } from "@oc/api-contract";
import { SigningRequest } from "../../platform/models.js";
import { reportError } from "../../platform/error-events.js";
import {
  claimSigningCompletion, dueSigningRetries, leaseSigningRetry, setSigningCompletion, signingCompletion, staleSigningCompletions,
} from "../sends/index.js";
import { planAfterRun, stepRetryAllowed, stepsToRun, type StepKey, type StepRun, type StepState } from "./completion-retry.js";
import { officeNotice } from "./completion-notice.js";
import type { SigningDeps } from "./routes.js";

const msg = (e: unknown) => (e as Error)?.message || String(e);
/** onClose waits at most this long for running completions */
const SHUTDOWN_WAIT_MS = 5000;

// ---------- running work, so shutdown and tests can wait for it ----------
const inflight = new Set<Promise<unknown>>();
function track<T>(p: Promise<T>): Promise<T> {
  inflight.add(p);
  p.finally(() => inflight.delete(p)).catch(() => {});
  return p;
}
/** Resolves when no background completion or sweep is running (true), or after `capMs` (false). */
export async function whenIdle(capMs = Infinity): Promise<boolean> {
  const deadline = Date.now() + capMs;
  while (inflight.size) {
    const left = deadline - Date.now();
    if (left <= 0) return false;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      Promise.allSettled([...inflight]),
      ...(Number.isFinite(left) ? [new Promise((r) => { timer = setTimeout(r, left); })] : []),
    ]);
    clearTimeout(timer);
  }
  return true;
}

type Svc = {
  postTimeline(sr: any, comment: string): Promise<unknown>;
  runSteps(sr: any, run: StepRun): Promise<{ result: Record<string, unknown> }>;
};
type Deps = Pick<SigningDeps, "log" | "mailer" | "officeEmail">;

export function backgroundCompletion(svc: Svc, d: Deps) {
  const dealOf = (sr: any) => (sr.bitrixEntityType === "deal" && sr.bitrixEntityId ? String(sr.bitrixEntityId) : "");
  const report = (code: ErrorCode, message: string, sr: any) =>
    reportError({ log: d.log as any }, { area: ERROR_AREAS.signingCompletion, code, severity: "error", message: message.slice(0, 300), ...(dealOf(sr) ? { dealId: dealOf(sr) } : {}) });
  const quietly = (what: string) => (err: unknown) => { d.log.error({ err: msg(err) }, `signing (background): ${what} failed`); };

  /** Runs after the answer: never awaited by the request, never rejects. */
  function detach(what: string, fn: () => Promise<unknown>) {
    void track(fn().catch(quietly(what)));
  }

  /** In the request, before the answer: true = this request owns the completion. */
  async function claim(sr: any, now = new Date()): Promise<boolean> {
    let won = false;
    try { won = await claimSigningCompletion(sr.token, now); }
    catch (err) { quietly("claim")(err); return false; } // nothing claimed: the customer's repeated submit claims it (the sweep never does)
    if (won) {
      // the same facts on the signing request, as the inline completion writes them (legacy readers)
      await SigningRequest.updateOne({ _id: sr._id }, { $set: { completionClaimedAt: now, completionResult: null } }).catch(quietly("completionClaimedAt write"));
    }
    return won;
  }

  /** The signature is stored and answered: the note of this document, then (if claimed) the completion. */
  function afterAnswer(sr: any, signedNote: string | null, claimed: boolean) {
    detach("after-answer work", async () => {
      if (signedNote) await svc.postTimeline(sr, signedNote); // never rejects; before the "✅ Alle Dokumente" entry
      if (claimed) await run(sr);
    });
  }

  /** A repeated submit of a fully signed request: starts the completion only if nobody ever claimed it. */
  async function startIfUnclaimed(sr: any): Promise<boolean> {
    try {
      if (await signingCompletion(sr.token)) return false; // running, done, or the sweep retries it
      if (!(await claim(sr))) return false;
      afterAnswer(sr, null, true);
      return true;
    } catch (err) { quietly("start of an unclaimed completion")(err); return false; }
  }

  /** One run: only the steps that never ran or failed (and may still be retried at `dueAt`);
   *  afterwards the schedule, the log and the office. */
  async function run(sr: any, now = new Date(), dueAt = now) {
    const startedAt = new Date();
    const rec: any = (await signingCompletion(sr.token)) ?? {};
    const steps: StepState = { ...(rec.steps ?? {}) };
    const skip = rec.firstFailedAt ? stepsToRun(steps).filter((k) => !stepRetryAllowed(k, new Date(rec.firstFailedAt), dueAt)) : [];
    const save = (set: Record<string, unknown>, push?: Record<string, unknown>) => setSigningCompletion(sr.token, set, push).catch(quietly("step write"));
    const plan: StepRun = {
      skip,
      prior: { steps, result: rec.result, decision: rec.decision ?? null },
      onStep: (k, status) => { steps[k] = status; return save({ [`steps.${k}`]: status }); },
      onDecision: (decision) => save({ decision }),
      partner: {
        done: rec.partnerDone ?? [],
        onContact: (id) => SigningRequest.updateOne({ _id: sr._id }, { $set: { partnerContactId: id } }).catch(quietly("partnerContactId write")),
        onDone: (part) => save({}, { partnerDone: part }),
      },
    };
    let result: Record<string, unknown>;
    let error: string | null = null;
    try {
      result = (await svc.runSteps(sr, plan)).result;
    } catch (err) {
      // only the signed PDFs themselves can throw (PDF engine): every step after them is still open
      error = msg(err);
      const { finishedAt: _f, ...before } = rec.result ?? {};
      result = { ...before, ok: false, error };
      report(ERROR_CODES.SIGNING_COMPLETION_FAILED, `completion failed: ${error}`, sr);
    }

    const failed = stepsToRun(steps);
    const attempts = (Number(rec.attempts) || 0) + 1;
    const firstFailedAt: Date | null = rec.firstFailedAt ?? (failed.length ? now : null);
    const { next, giveUp: gaveUp } = planAfterRun(failed, firstFailedAt ?? now, now);
    await save({
      result: { ...result, finishedAt: new Date() }, steps, attempts, firstFailedAt, nextRetryAt: next,
      ...(gaveUp ? { gaveUpAt: now } : {}),
    });
    await SigningRequest.updateOne({ _id: sr._id }, { $set: { completionResult: requestResult(result, startedAt) } }).catch(quietly("completionResult write"));

    if (!failed.length) return;
    report(ERROR_CODES.SIGNING_STEPS_FAILED, `attempt ${attempts}: ${failed.join(", ")} failed; ` + (next ? `retry at ${next.toISOString()}` : "giving up"), sr);
    if (gaveUp) {
      report(ERROR_CODES.SIGNING_RETRY_GAVE_UP, `gave up after ${attempts} attempts: ${failed.join(", ")}`, sr);
      await notifyOffice(sr, failed, !!error, true);
    } else if (!rec.officeNotifiedAt) {
      if (await notifyOffice(sr, failed, !!error, false)) await save({ officeNotifiedAt: now });
    }
  }

  /** the office mail (signing mailer → SIGNING_OFFICE_EMAIL); never throws; true when it went out */
  async function notifyOffice(sr: any, failed: StepKey[], renderFailed: boolean, gaveUp: boolean): Promise<boolean> {
    if (!d.mailer.configured || !d.officeEmail) return false;
    try {
      const { subject, text } = officeNotice({ offerNumber: String(sr.offerNumber || ""), dealId: dealOf(sr), failed, renderFailed, gaveUp });
      await d.mailer.send({ from: d.mailer.from, to: d.officeEmail, subject, text });
      return true;
    } catch (err) {
      d.log.error({ err: msg(err) }, "signing (background): office notice mail failed");
      return false;
    }
  }

  /**
   * One sweep: (a) completions claimed but never finished (crash, restart), (c) failed steps whose
   * retry is due. It acts ONLY on `signing_completions` records — never on a signing request without
   * one: the test app shares the live database with the old app, whose requests have no such record.
   * (A request signed but never claimed — crash between status write and claim — is claimed by the
   * customer's repeated submit.) Every record is taken by an atomic claim, so two sweeps (or a sweep
   * and a request) never run the same completion.
   */
  async function sweep(now = new Date()) {
    const out = { stale: 0, retried: 0 };
    const load = (token: string) => SigningRequest.findOne({ token });
    for (const c of await staleSigningCompletions(now)) {
      if (!(await claimSigningCompletion(c.token, now))) continue;
      const sr: any = await load(c.token);
      if (!sr) { await setSigningCompletion(c.token, { result: { ok: false, error: "signing request not found", finishedAt: new Date() } }); continue; }
      await run(sr, now); out.stale++;
    }
    for (const c of await dueSigningRetries(now)) {
      if (!(await leaseSigningRetry(c, now))) continue;
      const sr: any = await load(c.token);
      if (!sr) continue; // the lease runs out and it comes back; a deleted request is rare enough
      await run(sr, now, new Date(c.nextRetryAt)); out.retried++;
    }
    return out;
  }
  const runSigningSweep = (now = new Date()) => track(sweep(now));

  /** the sweep every `everyMs` (unref'd; the next run is planned only after the last one ended) */
  function startSweep(everyMs: number): () => void {
    let timer: NodeJS.Timeout | undefined;
    let stopped = false;
    const plan = () => { if (!stopped) { timer = setTimeout(tick, everyMs); timer.unref(); } };
    const tick = () => { runSigningSweep().catch(quietly("sweep")).finally(plan); };
    plan();
    return () => { stopped = true; clearTimeout(timer); };
  }

  return { claim, afterAnswer, startIfUnclaimed, run, runSigningSweep, startSweep, whenIdle: () => whenIdle(SHUTDOWN_WAIT_MS) };
}
export type BackgroundCompletion = ReturnType<typeof backgroundCompletion>;

/** completionResult on the signing request, in the shape the inline completion writes (legacy readers) */
function requestResult(r: Record<string, unknown>, startedAt: Date) {
  if (r.ok === false) return { ok: false, startedAt, email: "skipped", bitrixTimeline: "skipped", partnerFiling: "skipped", dealMove: "skipped", error: r.error, finishedAt: new Date() };
  return {
    ok: true, startedAt, email: r.email, bitrixTimeline: r.bitrix, partnerFiling: r.partnerFiling, dealMove: r.dealMove,
    ...(r.emailError ? { emailError: r.emailError } : {}),
    finishedAt: new Date(),
  };
}
