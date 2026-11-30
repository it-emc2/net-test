// The server's v2-only feature switches, read from the public config (GET /admin/api/config/public,
// the same cache entry the steps use for the business settings). A switch is on only while its key
// is exactly `true`; loading, a failure or an absent key all mean off — a screen behind a switch
// renders, fetches and stores nothing until the answer says so.
import { useQuery } from "@tanstack/react-query";
import { call } from "../api/index.js";

/** is `key` of the public config exactly `true`? (pure — the tests use it) */
export const flagOn = (config: unknown, key: string): boolean =>
  !!config && typeof config === "object" && (config as Record<string, unknown>)[key] === true;

/** the switch `key` of the public config (false while loading or after a failure) */
export function useFeatureFlag(key: string): boolean {
  const q = useQuery({ queryKey: ["public-config"], staleTime: 10 * 60_000, retry: false, queryFn: ({ signal }) => call("publicConfig", { signal }) });
  return flagOn(q.data, key);
}

/** Kassenantrag vor Ort (KASSENANTRAG-PLAN §13): the Kundendaten card and the admin chip list */
export const useKassenantragOn = (): boolean => useFeatureFlag("KASSENANTRAG");
