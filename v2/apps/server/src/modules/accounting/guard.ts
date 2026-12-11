// Access to the accounting API: its OWN key (ACCOUNTING_API_KEY), nothing else.
//   - only in a header: `Authorization: Bearer <key>` or `X-API-Key: <key>` (both redacted in the
//     app's logs, app.ts REDACT); a key-like query parameter is refused even with a valid header,
//     so that a key never lands in URLs, proxies or access logs
//   - constant-time compare (SHA-256 of both sides, so the length does not leak either)
//   - key not configured → closed (503 not_configured)
// The key opens these routes only: no other guard knows it, and EXTERNAL_API_KEY is never
// compared here (a different secret fails the compare like any wrong key).
import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyRequest } from "fastify";

/** the key's name — what the read log records as "who", never the key itself */
export const KEY_NAME = "ACCOUNTING_API_KEY";
const QUERY_KEY =/^(api[-_]?key|key|token|access[-_]?token|auth|authorization)$/i;
const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();

/** the key the request presents in a header; "" when none; null when two different keys are given */
export function presentedKey(headers: FastifyRequest["headers"]): string | null {
  const auth = String(headers.authorization || "");
  const bearer = /^Bearer\s+(.+)$/i.exec(auth)?.[1]?.trim() ?? "";
  const x = String(headers["x-api-key"] || "").trim();
  if (bearer && x && bearer !== x) return null;
  return bearer || x;
}

/** null when the request may pass; else the refusal (not sent yet — the caller answers it) */
export function accountingKeyCheck(apiKey: string | undefined) {
  const want = apiKey ? digest(apiKey) : null;
  return (req: FastifyRequest): { code: "not_configured" | "access_denied"; message: string } | null => {
    if (!want) return { code: "not_configured", message: "ACCOUNTING_API_KEY is not configured" };
    const query = (req.query ?? {}) as Record<string, unknown>;
    if (Object.keys(query).some((k) => QUERY_KEY.test(k))) return { code: "access_denied", message: "send the key in a header (Authorization: Bearer … or X-API-Key), never in the URL" };
    const given = presentedKey(req.headers);
    if (!given || !timingSafeEqual(digest(given), want)) return { code: "access_denied", message: "missing or invalid API key" };
    return null;
  };
}
