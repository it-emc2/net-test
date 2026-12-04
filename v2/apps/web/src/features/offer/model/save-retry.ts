// Sending a failed save again (owner 2026-12-04, "save safety net"). The rules — what is sent
// again and after how long — are in shared/offline/retry-policy.ts; this file holds the one timer
// and what the saving remembers between tries. draft.ts decides when to call it.
//
//  - one timer for the open offer; a success, a refused save, another offer → it stops
//  - the app shell calls `retryNow` (draft.ts) when the browser is back online or the page is
//    visible again (features register no window listeners, ADR 026)
//  - a save whose answer never came (no connection, timeout, 5xx) may still have landed. Sent
//    again on the same base revision the server then answers 409 although nobody else changed
//    it. Such sends are remembered here (the payload as stable JSON): if the server's draft
//    equals one of them, it was this device's own save, not a conflict.
import { retryDelay } from "../../../shared/offline/retry-policy.js";

let attempt = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

/** Run `retry` after the next delay of the policy (5 s, 10 s, then every 20 s). */
export function scheduleRetry(retry: () => void): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { timer = null; retry(); }, retryDelay(attempt++));
}
/** The timer is not needed now (a try starts at once); the delays go on growing. */
export function pauseRetry(): void { if (timer) { clearTimeout(timer); timer = null; } }
/** Saved, refused or another offer: no more tries, the next failure starts with the short delay. */
export function stopRetry(): void { pauseRetry(); attempt = 0; }
export const retryPending = (): boolean => timer !== null;

/** JSON with sorted keys: two payloads are equal when this is equal (key order may differ after the server stored it). */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v));
}

interface Unanswered { key: string; sends: { version: number; json: string }[] }
let unanswered: Unanswered | null = null;
const MAX_KEPT = 5;
/** `key`: offer, variant, opening and base revision — only sends on the same base can explain a 409 */
export const sendKey = (dealId: string, variantId: string | null, opening: number, baseRevision: number) => `${dealId}|${variantId ?? ""}|${opening}|${baseRevision}`;

/** A send got no answer: remember what was sent. */
export function rememberUnanswered(key: string, version: number, payload: unknown): void {
  if (unanswered?.key !== key) unanswered = { key, sends: [] };
  unanswered.sends = [...unanswered.sends.filter((s) => s.version !== version), { version, json: stableJson(payload) }].slice(-MAX_KEPT);
}
export const hasUnanswered = (key: string): boolean => unanswered?.key === key;
/** The `version` of a send without answer whose payload the server holds now, else null. */
export function ownSaveVersion(key: string, serverPayload: unknown): number | null {
  if (unanswered?.key !== key) return null;
  const json = stableJson(serverPayload);
  return unanswered.sends.find((s) => s.json === json)?.version ?? null;
}
export function forgetUnanswered(): void { unanswered = null; }
