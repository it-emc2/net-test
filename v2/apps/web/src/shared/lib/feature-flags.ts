// The server's v2-only feature switches, read from the public config (GET /admin/api/config/public,
// the same cache entry the steps use for the business settings). A switch is on only while its key
// is exactly `true`; loading, a failure or an absent key all mean off — a screen behind a switch
// renders, fetches and stores nothing until the answer says so.
import { useQuery } from "@tanstack/react-query";
import { call } from "../api/index.js";

/** is `key` of the public config exactly `true`? (pure — the tests use it) */
export const flagOn = (config: unknown, key: string): boolean =>
  !!config && typeof config === "object" && (config as Record<string, unknown>)[key] === true;

const usePublicConfig = () => useQuery({ queryKey: ["public-config"], staleTime: 10 * 60_000, retry: false, queryFn: ({ signal }) => call("publicConfig", { signal }) });

/** the switch `key` of the public config (false while loading or after a failure) */
export function useFeatureFlag(key: string): boolean {
  return flagOn(usePublicConfig().data, key);
}

/** all switches at once: `flag(key)` as useFeatureFlag; `known` false while the config still loads
 *  (a failure counts as known: every switch off) */
export function useFeatureFlags(): { flag: (key: string) => boolean; known: boolean } {
  const q = usePublicConfig();
  const data = q.data;
  return { flag: (key) => flagOn(data, key), known: !q.isPending };
}

/** Kassenantrag vor Ort (KASSENANTRAG-PLAN §13): the step „Antrag Pflegekasse“, the Kasse suggestions and the admin chip list */
export const useKassenantragOn = (): boolean => useFeatureFlag("KASSENANTRAG");
