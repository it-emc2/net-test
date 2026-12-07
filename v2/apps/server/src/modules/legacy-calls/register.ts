// Evidence before deleting the routes only the old UI calls (LEGACY-RETIREMENT.md B2, step 2):
// a global response hook counts calls of the listed route patterns per Berlin day in
// `legacy_route_calls`; GET /admin/api/legacy-calls shows them, never-called routes included.
import type { LegacyCallRow, LegacyCallsResponse } from "@oc/api-contract";
import type { FastifyInstance } from "fastify";
import { LegacyRouteCall } from "../../platform/models.js";
import { CallCounter, berlinDay, type CallStore, type CounterLog } from "./counter.js";
import { ADDONS_BUCKET, ADDONS_PREFIX, ALL_ENTRIES, BY_KEY, OLD_UI_BUCKET } from "./routes-list.js";

export interface LegacyCallsOptions {
  /** count calls at all (default: on; compose turns it off under NODE_ENV=test) */
  enabled?: boolean;
  /** write the buffered counts every … ms (default 30 s); null = only on close and flush() */
  flushEveryMs?: number | null;
  /** test seams */
  store?: CallStore; log?: CounterLog;
}
export interface LegacyCalls {
  /** the web module's catch-all served today's index.html or one of its static files */
  oldUiServed: () => void;
  /** write the buffered counts now */
  flush: () => Promise<void>;
}

const isRedirectIntoApp = (status: number, location: unknown) => status >= 300 && status < 400 && String(location ?? "").startsWith("/app");

export function registerLegacyCalls(app: FastifyInstance, o: LegacyCallsOptions = {}): LegacyCalls {
  app.get("/admin/api/legacy-calls", { config: { admin: true } }, async (req) => {
    const days = Math.min(180, Math.max(1, Number((req.query as Record<string, string | undefined>).days) || 30));
    const since = berlinDay(new Date(Date.now() - (days - 1) * 864e5));
    const docs: any[] = await LegacyRouteCall.find({ day: { $gte: since } }, { _id: 0, route: 1, method: 1, day: 1, count: 1, lastAt: 1 }).lean();
    const rows = new Map<string, LegacyCallRow>(ALL_ENTRIES.map((e) => [`${e.method} ${e.route}`, { id: e.id, method: e.method, route: e.route, total: 0, lastAt: null, days: [] }]));
    for (const d of docs) {
      const row = rows.get(`${d.method} ${d.route}`);
      if (!row) continue; // a route taken off the list
      row.total += d.count ?? 0;
      const day = row.days.find((x) => x.day === d.day);
      if (day) day.count += d.count ?? 0; else row.days.push({ day: d.day, count: d.count ?? 0 });
      const last = d.lastAt ? new Date(d.lastAt).toISOString() : null;
      if (last && (!row.lastAt || last > row.lastAt)) row.lastAt = last;
    }
    const out = [...rows.values()];
    for (const row of out) row.days.sort((a, b) => a.day.localeCompare(b.day));
    out.sort((a, b) => b.total - a.total || a.id.localeCompare(b.id) || a.route.localeCompare(b.route));
    return { days, rows: out } satisfies LegacyCallsResponse;
  });

  if (o.enabled === false) return { oldUiServed: () => {}, flush: async () => {} };

  const counter = new CallCounter(o.store ?? (LegacyRouteCall as unknown as CallStore), o.log ?? app.log);
  app.addHook("onResponse", (req, reply, done) => {
    try {
      const url = req.routeOptions.url;
      const entry = !url ? undefined : url.startsWith(ADDONS_PREFIX) ? ADDONS_BUCKET : BY_KEY.get(`${req.method} ${url}`);
      if (entry && !isRedirectIntoApp(reply.statusCode, reply.getHeader("location"))) counter.count(entry);
    } catch { /* counting never affects a request */ }
    done();
  });
  const every = o.flushEveryMs === undefined ? 30_000 : o.flushEveryMs;
  const timer = every ? setInterval(() => { void counter.flush(); }, every) : null;
  timer?.unref();
  app.addHook("onClose", async () => { if (timer) clearInterval(timer); await counter.flush(); });
  return { oldUiServed: () => counter.count(OLD_UI_BUCKET), flush: () => counter.flush() };
}
