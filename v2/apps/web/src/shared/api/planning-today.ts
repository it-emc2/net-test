// Today's plan of the lean planning API (GET /api/planning/v2/today) as ONE TanStack query: the
// Hauptmenü's planning panel and „An Planung übergeben“ in the offer share the same answer.
import { call } from "./client.js";

export const TODAY_KEY = ["planning-today"];
export const todayQuery = {
  queryKey: TODAY_KEY,
  queryFn: () => call("planningToday"),
  staleTime: 60_000,
  retry: false,
} as const;
