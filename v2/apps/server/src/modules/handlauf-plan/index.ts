// „Handlauf-Zeichnung“ (ADR 045): the drawings of an offer's Handläufe as one PDF. Other code imports from here only (ADR 026).
import type { FastifyInstance } from "fastify";
import { registerHandlaufPlanRoutes, type HandlaufPlanDeps } from "./routes.js";

export { drawnOf, sheetHtml } from "./sheet.js";

export async function registerHandlaufPlan(app: FastifyInstance, deps: HandlaufPlanDeps): Promise<void> {
  await registerHandlaufPlanRoutes(app, deps);
}
