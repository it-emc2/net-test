// The Bitrix „Quelle“ (U-176, owner work order 2026-12-11 point 2, Q5): where the customer came from.
// Rules:
//  - the deal's SOURCE_ID; when empty, the SOURCE_ID of the deal's contact (an appointment without
//    deal: the contact's own). Read only: nothing is ever written to Bitrix.
//  - shown with its Bitrix name from the source list (crm.status.list, ENTITY_ID "SOURCE"); a name
//    that cannot be found → the raw id. No source → null (the screens show nothing / „—“).
//  - the source list is kept SOURCE_NAMES_TTL_MS for the whole server (one copy for Kundendaten and
//    the Hauptmenü). It is never asked on its own: while no copy is kept, the list rides along in the
//    batch that is sent anyway (Kundendaten: the deal-customer batch; Heutige Termine: the batch
//    below), so it costs no extra request and no extra wait (the client keeps ≥ 1 s between calls).
//  - GET /api/bitrix/lead-sources?deals=…&contacts=…: the day's deals and contacts in ONE batch
//    (crm.deal.list + crm.contact.list, ≤ 50 ids each); one more crm.contact.list only for deals
//    without own source whose contact was not in the first ask. A failure of that second ask only
//    means those deals show nothing.
import type { FastifyInstance } from "fastify";
import { ERROR_CODES, type LeadSource, type LeadSourcesResponse } from "@oc/api-contract";
import { BitrixError, type BitrixClient } from "../../integrations/bitrix.js";

export const SOURCE_NAMES_TTL_MS = 60 * 60_000;
/** the batch command that reads Bitrix's source list */
export const SOURCE_LIST_CMD = "crm.status.list?filter[ENTITY_ID]=SOURCE";
/** the most ids of one kind per ask (one list page of Bitrix) */
export const LEAD_SOURCE_MAX_IDS = 50;

/** id → name from a crm.status.list answer; null when it is not a list */
export function sourceNamesOf(list: unknown): Map<string, string> | null {
  if (!Array.isArray(list)) return null;
  const names = new Map<string, string>();
  for (const s of list) {
    const id = String(s?.STATUS_ID ?? "").trim(), name = String(s?.NAME ?? "").trim();
    if (id && name && String(s?.ENTITY_ID ?? "SOURCE") === "SOURCE") names.set(id, name);
  }
  return names;
}

/** the server's copy of the source list */
export function sourceNameCache(opts: { ttlMs?: number; now?: () => number } = {}) {
  const ttl = opts.ttlMs ?? SOURCE_NAMES_TTL_MS, now = opts.now ?? Date.now;
  let kept: { at: number; names: Map<string, string> } | null = null;
  return {
    /** the kept names, null when there is no fresh copy (then the caller adds SOURCE_LIST_CMD to its batch) */
    get: (): Map<string, string> | null => (kept && now() - kept.at < ttl ? kept.names : null),
    /** keeps the answer of SOURCE_LIST_CMD; anything that is not a list is not kept */
    put(list: unknown): Map<string, string> | null {
      const names = sourceNamesOf(list);
      if (names) kept = { at: now(), names };
      return names;
    },
    clear: () => { kept = null; },
  };
}
export type SourceNameCache = ReturnType<typeof sourceNameCache>;

const idOf = (v: unknown) => (v == null || v === false ? "" : String(v).trim());
/** the „Quelle“ of a deal (falling back to its contact) — or of a contact alone (deal null) */
export function leadSourceOf(deal: Record<string, any> | null, contact: Record<string, any> | null, names: Map<string, string> | null): LeadSource | null {
  const own = idOf(deal?.SOURCE_ID), theirs = idOf(contact?.SOURCE_ID);
  const id = own || theirs;
  if (!id) return null;
  return { id, label: names?.get(id) || id, from: own ? "deal" : "contact" };
}

/** the names: kept, else from the batch answer (kept from then on); null when neither */
export function namesFrom(cache: SourceNameCache, batchResult: Record<string, unknown> | undefined, key = "sources") {
  return cache.get() ?? (batchResult && key in batchResult ? cache.put(batchResult[key]) : null);
}

const DIGITS = /^\d{1,12}$/;
/** the ids of a query value „1,2,3“: digits only, no doubles, at most LEAD_SOURCE_MAX_IDS */
export function idList(v: unknown): string[] {
  const out = new Set<string>();
  for (const s of String(v ?? "").split(",")) { const t = s.trim(); if (DIGITS.test(t) && t !== "0") out.add(t); }
  return [...out].slice(0, LEAD_SOURCE_MAX_IDS);
}
const inFilter = (ids: readonly string[]) => ids.map((id, i) => `filter[@ID][${i}]=${id}`).join("&");
/** the batch of the day's sources (the ids are digits, checked before) */
export function leadSourcesBatch(deals: readonly string[], contacts: readonly string[], withNames: boolean): Record<string, string> {
  return {
    ...(deals.length ? { deals: `crm.deal.list?${inFilter(deals)}&select[0]=ID&select[1]=SOURCE_ID&select[2]=CONTACT_ID` } : {}),
    ...(contacts.length ? { contacts: `crm.contact.list?${inFilter(contacts)}&select[0]=ID&select[1]=SOURCE_ID` } : {}),
    ...(withNames ? { sources: SOURCE_LIST_CMD } : {}),
  };
}

const byId = (list: unknown) => new Map((Array.isArray(list) ? list : []).filter((r) => r && typeof r === "object").map((r: any) => [idOf(r.ID), r as Record<string, any>]));

export async function loadLeadSources(bx: BitrixClient, cache: SourceNameCache, dealIds: readonly string[], contactIds: readonly string[]): Promise<LeadSourcesResponse> {
  const out: LeadSourcesResponse = { deals: {}, contacts: {} };
  if (!dealIds.length && !contactIds.length) return out;
  const cmd = leadSourcesBatch(dealIds, contactIds, !cache.get());
  const res = await bx.batch(cmd);
  if (cmd.deals && res.result_error.deals) throw new BitrixError(`batch command "deals" failed: ${res.result_error.deals.error || "UNKNOWN"}`, { kind: "refused", bitrixCode: res.result_error.deals.error ?? null });
  const names = namesFrom(cache, res.result);
  const deals = byId(res.result.deals), contacts = byId(res.result.contacts);
  // deals without own source whose contact was not asked yet: one more list, failure = nothing
  const missing = [...new Set([...deals.values()].filter((d) => !idOf(d.SOURCE_ID) && DIGITS.test(idOf(d.CONTACT_ID)) && idOf(d.CONTACT_ID) !== "0" && !contacts.has(idOf(d.CONTACT_ID))).map((d) => idOf(d.CONTACT_ID)))].slice(0, LEAD_SOURCE_MAX_IDS);
  if (missing.length) {
    try {
      const more = await bx.call("crm.contact.list", { filter: { "@ID": missing }, select: ["ID", "SOURCE_ID"] });
      for (const [id, c] of byId(more?.result)) contacts.set(id, c);
    } catch { /* those deals show nothing */ }
  }
  for (const id of dealIds) {
    const d = deals.get(id);
    const s = d ? leadSourceOf(d, contacts.get(idOf(d.CONTACT_ID)) ?? null, names) : null;
    if (s) out.deals[id] = s;
  }
  for (const id of contactIds) {
    const s = leadSourceOf(null, contacts.get(id) ?? null, names);
    if (s) out.contacts[id] = s;
  }
  return out;
}

export async function registerLeadSources(app: FastifyInstance, bx: BitrixClient, cache: SourceNameCache) {
  app.get("/api/bitrix/lead-sources", async (req, reply) => {
    const q = (req.query ?? {}) as Record<string, unknown>;
    try {
      return await loadLeadSources(bx, cache, idList(q.deals), idList(q.contacts));
    } catch (err) {
      // the Hauptmenü shows nothing then; logged, not stored as an error event (it blocks nobody)
      req.log.warn({ err }, "lead sources failed");
      const b = err instanceof BitrixError ? err : null;
      const code = b?.kind === "rate-limit" ? ERROR_CODES.BITRIX_RATE_LIMITED : b?.kind === "timeout" ? ERROR_CODES.BITRIX_TIMEOUT : ERROR_CODES.BITRIX_UNAVAILABLE;
      return reply.status(502).send({ error: { code, message: "Die Quellen aus Bitrix sind gerade nicht verfügbar.", requestId: req.id } });
    }
  });
}
