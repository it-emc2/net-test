// Dedicated mounts for the folders the React app needs from the server (pictures, configurator data),
// so they do not depend on today's UI catch-all. Public like legacy (isPublicAsset: /assets*, /configurator/*);
// a missing file is a plain 404 — never today's index.html.
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { existingFile, legacyType, setLegacyType, staticType } from "./static-files.js";

export interface StaticMountDirs {
  /** served under /assets/* */
  assetsDir: string;
  /** served under /configurator/* */
  configuratorDir: string;
}

/** Needs @fastify/static registered (serve: false); sendFile gets the root explicitly. */
export function registerStaticMounts(app: FastifyInstance, d: StaticMountDirs) {
  const mount = (prefix: string, root: string) => async (req: FastifyRequest, reply: FastifyReply) => {
    let p: string;
    try { p = decodeURIComponent(new URL(req.url, "http://x").pathname); }
    catch { return reply.status(400).send({ error: { code: "BAD_REQUEST", message: "Ungültige Adresse", requestId: req.id } }); }
    const rel = p.slice(prefix.length);
    if (!rel || !existingFile(root, rel)) return reply.status(404).type("text/plain; charset=utf-8").send("Not Found");
    setLegacyType(req, staticType(p));
    return reply.sendFile(rel, root);
  };
  app.get("/assets/*", { config: { public: true }, onSend: legacyType }, mount("/assets/", d.assetsDir));
  app.get("/configurator/*", { config: { public: true }, onSend: legacyType }, mount("/configurator/", d.configuratorDir));
}
