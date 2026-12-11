// Accounting API (ADR 047): read-only offers, calculations and financing for the accounting agent — REST (routes.ts) and MCP (mcp.ts) on the same read functions (queries.ts). Other code imports from here only (ADR 026).
import type { FastifyInstance } from "fastify";
import { registerAccountingMcp } from "./mcp.js";
import { registerAccountingRoutes, type AccountingDeps } from "./routes.js";

export type { AccountingDeps } from "./routes.js";

export async function registerAccounting(app: FastifyInstance, d: AccountingDeps) {
  await registerAccountingRoutes(app, d);
  await registerAccountingMcp(app, d);
}
