// Offer photos (Handlauf „Fotos“, owner 2026-12-08). Other code imports from here only (ADR 026).
import type { FastifyInstance } from "fastify";
import type { FilingDeps } from "./filing.js";
import { registerOfferPhotoRoutes } from "./routes.js";

export { filePhotosToDeal, PHOTOS_COMMENT } from "./filing.js";
export { OfferPhoto } from "./store.js";

export async function registerOfferPhotos(app: FastifyInstance, deps: FilingDeps): Promise<void> {
  await registerOfferPhotoRoutes(app, deps);
}
