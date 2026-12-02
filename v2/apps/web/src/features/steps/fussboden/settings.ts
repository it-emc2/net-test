// The business settings the mode "Wandverkleidung als Fußboden" needs.
import { useQuery } from "@tanstack/react-query";
import { call } from "../../../shared/api/index.js";

/** our own stock per article (shown internally on the VIGOUR colours) */
export function useWallSettings(): { own: Record<string, number> } {
  const q = useQuery({ queryKey: ["public-config"], staleTime: 10 * 60_000, retry: false, queryFn: ({ signal }) => call("publicConfig", { signal }) });
  const d = (q.data ?? {}) as Record<string, unknown>;
  return { own: d.WV_OWN_LAGER && typeof d.WV_OWN_LAGER === "object" ? (d.WV_OWN_LAGER as Record<string, number>) : {} };
}
