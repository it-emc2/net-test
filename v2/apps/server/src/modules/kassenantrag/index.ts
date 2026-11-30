// Kassenantrag vor Ort (KASSENANTRAG-PLAN §15). Other code imports from here only (ADR 026).
import type { FastifyInstance } from "fastify";
import { kassenantragService, type KassenantragDeps, type KassenantragService } from "./filing.js";
import { registerKassenantragRoutes } from "./routes.js";

export type { KassenantragService } from "./filing.js";
export { signingQualifies } from "./filing.js";

/** Registers the routes and returns the service (the signing completion calls `onSigningCompleted`). Call only while KASSENANTRAG = on. */
export async function registerKassenantrag(app: FastifyInstance, deps: KassenantragDeps & { externalApiKey?: string | undefined }): Promise<KassenantragService> {
  const service = kassenantragService(deps);
  await registerKassenantragRoutes(app, { service, bx: deps.bx, externalApiKey: deps.externalApiKey });
  return service;
}
