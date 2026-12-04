// When a failed save is sent again, and after how long (owner 2026-12-04: a "save safety net",
// not full offline). Pure rules — no timers, no React, no DOM; the offer's saving uses them.
//
//  - sent again: no connection (status 0, also a timeout), 408, 429 and every 5xx — the server
//    may have it a moment later. Everything else is an answer about the content: 409 (changed
//    elsewhere) is never sent again by itself, the other 4xx show their message.
//  - delays 5 s, 10 s, then every 20 s (today's UI replays its queue every 20 s,
//    src/public/OfflineSaveQueue.js): a short dropout is bridged at once, a long one costs at
//    most 3 small requests a minute. No limit — it is sent until the server has it. Coming back
//    online or to the app sends at once (the app shell reports both).

export const RETRY_DELAYS_MS = [5_000, 10_000, 20_000] as const;

/** Does a failed save with this HTTP status (0: no answer) get sent again by itself? */
export const isRetryable = (status: number): boolean => status === 0 || status === 408 || status === 429 || status >= 500;

/** The wait before retry number `attempt` (0 = the first retry after the failure). */
export const retryDelay = (attempt: number): number => RETRY_DELAYS_MS[Math.min(Math.max(0, attempt), RETRY_DELAYS_MS.length - 1)]!;
