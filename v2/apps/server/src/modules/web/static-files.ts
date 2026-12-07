// Shared helpers for serving files from a folder: path-traversal-safe lookup and the legacy Content-Type rules.
import fs from "node:fs";
import path from "node:path";
import type { FastifyReply, FastifyRequest } from "fastify";
import mime from "mime-types";

/** absolute path of a regular file `rel` under `rootIn`, or null (missing, a folder, or outside the root) */
export const existingFile = (rootIn: string, rel: string): string | null => {
  const root = path.resolve(rootIn);
  const full = path.resolve(root, rel);
  if (full !== root && !full.startsWith(root + path.sep)) return null; // no path traversal
  try { return fs.statSync(full).isFile() ? full : null; } catch { return null; }
};

// Content-Type exactly like legacy: Express static (send@1 → mime-types 3 contentType), plus the
// explicit types of the legacy pdf.js and Font Awesome mounts
const FA: Record<string, string> = { ".css": "text/css; charset=utf-8", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf" };
export const staticType = (p: string) => {
  const ext = path.extname(p).toLowerCase();
  if (p.startsWith("/pdfjs/") && (ext === ".js" || ext === ".mjs")) return "application/javascript; charset=utf-8";
  if (p.startsWith("/vendor/fontawesome/") && FA[ext]) return FA[ext];
  return mime.contentType(ext) || "application/octet-stream";
};

/** remember the Content-Type a 200 answer must carry; `legacyType` (an onSend hook) applies it after sendFile set its own */
export const setLegacyType = (req: FastifyRequest, type: string) => { (req as any).ocType = type; };
export const legacyType = async (req: FastifyRequest, reply: FastifyReply, payload: unknown) => {
  const t = (req as any).ocType as string | undefined;
  if (t && reply.statusCode === 200) reply.header("content-type", t);
  return payload;
};
