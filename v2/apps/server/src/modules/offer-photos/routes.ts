// Offer photos (Handlauf „Fotos“) — routes, logged-in users only (the app's session guard, as the
// Kassenantrag photos). Every answer with a photo: `Cache-Control: private, no-store`.
//   POST   /api/offer-photos                 upload (JSON base64; JPEG/PNG, type + signature checked, 8 MB, 12 per key and scope)
//   GET    /api/offer-photos?ids=a,b | ?key=&scope=   the photos with their filed state (oldest first)
//   GET    /api/offer-photos/:id             the photo (404 once it is in the Bitrix deal)
//   GET    /api/offer-photos/:id/thumb       the thumbnail (a photo without one: the photo)
//   DELETE /api/offer-photos/:id             not once it is in the deal (409)
//   POST   /api/offer-photos/file-to-deal    after the send (filing.ts); { filed, skipped? }, 502 on a failed comment
import mongoose from "mongoose";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { ERROR_CODES, OfferPhotoUploadRequestSchema, isDraftKey } from "@oc/api-contract";
import { OFFER_PHOTOS_PER_SCOPE, OFFER_PHOTO_MAX_BYTES, OFFER_PHOTO_SCOPES, OFFER_PHOTO_THUMB_MAX_BYTES } from "@oc/domain";
import { filePhotosToDeal, OfferPhotosFileError, type FilingDeps } from "./filing.js";
import { OfferPhoto } from "./store.js";

const fail = (req: FastifyRequest, reply: FastifyReply, status: number, code: string, message: string) =>
  reply.status(status).send({ error: { code, message, requestId: req.id } });
const BIG = { bodyLimit: 25 * 1024 * 1024 };
const PRIVATE = "private, no-store";

const MAGIC: Record<string, (b: Buffer) => boolean> = {
  "image/jpeg": (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/png": (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
};
/** base64 (with or without data-URL head) → bytes; null when longer than `max` */
function bytesOf(raw: string, max: number): Buffer | null {
  const b64 = raw.replace(/^data:[^,]*,/, "").trim();
  if (b64.length > Math.ceil(max / 3) * 4 + 4) return null;
  const buf = Buffer.from(b64, "base64");
  return buf.length > max ? null : buf;
}
const view = (f: any) => ({ id: String(f._id), name: f.name, mime: f.mime, size: f.size, filed: !!f.filedAt, filedAt: f.filedAt ?? null, createdAt: f.createdAt });
const validId = (v: unknown) => { const id = String(v ?? ""); return /^[0-9a-f]{24}$/i.test(id) && mongoose.isValidObjectId(id) ? id : null; };

export async function registerOfferPhotoRoutes(app: FastifyInstance, d: FilingDeps) {
  app.post("/api/offer-photos", BIG, async (req, reply) => {
    const raw = (req.body ?? {}) as Record<string, unknown>;
    if (typeof raw.mime === "string" && !Object.hasOwn(MAGIC, raw.mime)) return fail(req, reply, 400, ERROR_CODES.OFFER_PHOTO_INVALID, "Nur Fotos (JPEG oder PNG)");
    const b = OfferPhotoUploadRequestSchema.safeParse(raw);
    if (!b.success || !isDraftKey(b.data.key)) return fail(req, reply, 400, "BAD_REQUEST", "Foto, Name oder Angebot fehlt");
    const data = bytesOf(b.data.base64, OFFER_PHOTO_MAX_BYTES);
    if (!data) return fail(req, reply, 413, ERROR_CODES.OFFER_PHOTO_TOO_LARGE, "Das Foto ist größer als 8 MB");
    if (!MAGIC[b.data.mime]!(data)) return fail(req, reply, 400, ERROR_CODES.OFFER_PHOTO_INVALID, "Nur Fotos (JPEG oder PNG)");
    let thumb: Buffer | undefined;
    if (b.data.thumb) {
      const t = bytesOf(b.data.thumb, OFFER_PHOTO_THUMB_MAX_BYTES);
      if (!t) return fail(req, reply, 413, ERROR_CODES.OFFER_PHOTO_TOO_LARGE, "Das Vorschaubild ist zu groß");
      if (!MAGIC["image/jpeg"]!(t)) return fail(req, reply, 400, ERROR_CODES.OFFER_PHOTO_INVALID, "Das Vorschaubild ist kein JPEG");
      thumb = t;
    }
    const { key, scope } = b.data;
    if ((await OfferPhoto.countDocuments({ key, scope })) >= OFFER_PHOTOS_PER_SCOPE) {
      return fail(req, reply, 409, ERROR_CODES.OFFER_PHOTO_LIMIT, `Höchstens ${OFFER_PHOTOS_PER_SCOPE} Fotos je Angebot`);
    }
    const f = await OfferPhoto.create({ key, scope, name: b.data.name, mime: b.data.mime, size: data.length, data, ...(thumb ? { thumb } : {}), by: req.user?.email ?? "", createdAt: new Date() });
    return reply.status(201).header("Cache-Control", PRIVATE).send(view(f));
  });

  app.get("/api/offer-photos", async (req, reply) => {
    const q = (req.query ?? {}) as Record<string, unknown>;
    let filter: Record<string, unknown>;
    if (q.ids !== undefined) {
      const ids = String(q.ids).split(",").map(validId);
      if (!ids.length || ids.length > 50 || ids.some((x) => !x)) return fail(req, reply, 400, "BAD_REQUEST", "Ungültige Foto-Kennungen");
      filter = { _id: { $in: ids } };
    } else {
      const key = String(q.key ?? ""), scope = String(q.scope ?? "");
      if (!isDraftKey(key) || !(OFFER_PHOTO_SCOPES as readonly string[]).includes(scope)) return fail(req, reply, 400, "BAD_REQUEST", "Angebot fehlt");
      filter = { key, scope };
    }
    const photos: any[] = await OfferPhoto.find(filter, { data: 0, thumb: 0 }).sort({ createdAt: 1 }).lean();
    return reply.header("Cache-Control", PRIVATE).send({ photos: photos.map(view) });
  });

  const image = (field: "data" | "thumb") => async (req: FastifyRequest, reply: FastifyReply) => {
    const id = validId((req.params as { id?: string }).id);
    const f: any = id ? await OfferPhoto.findById(id, field === "data" ? { mime: 1, data: 1 } : { mime: 1, data: 1, thumb: 1 }).lean() : null;
    const thumb = field === "thumb" ? f?.thumb : undefined;
    const bytes = thumb ?? f?.data;
    if (!bytes) return fail(req, reply, 404, "NOT_FOUND", f ? "Das Foto liegt im Bitrix-Deal" : "Foto nicht gefunden");
    return reply.header("Content-Type", thumb ? "image/jpeg" : f.mime).header("Cache-Control", PRIVATE).header("Content-Disposition", "inline")
      .send(Buffer.from(bytes.buffer ?? bytes));
  };
  app.get("/api/offer-photos/:id", image("data"));
  app.get("/api/offer-photos/:id/thumb", image("thumb"));

  app.delete("/api/offer-photos/:id", async (req, reply) => {
    const id = validId((req.params as { id?: string }).id);
    const f: any = id ? await OfferPhoto.findById(id, { filedAt: 1 }).lean() : null;
    if (!f) return fail(req, reply, 404, "NOT_FOUND", "Foto nicht gefunden");
    if (f.filedAt) return fail(req, reply, 409, ERROR_CODES.OFFER_PHOTO_FILED, "Das Foto liegt schon im Bitrix-Deal und kann hier nicht mehr gelöscht werden.");
    await OfferPhoto.deleteOne({ _id: id, filedAt: null });
    return { ok: true as const };
  });

  app.post("/api/offer-photos/file-to-deal", BIG, async (req, reply) => {
    try {
      const r = await filePhotosToDeal((req.body ?? {}) as Record<string, unknown>, d);
      req.log.info({ filed: r.filed, skipped: r.skipped }, "offer photos: file to deal");
      return r.skipped ? { filed: r.filed, skipped: r.skipped } : { filed: r.filed };
    } catch (err) {
      if (!(err instanceof OfferPhotosFileError)) throw err;
      req.log.warn({ err: err.message }, "offer photos: timeline comment failed");
      return fail(req, reply, 502, ERROR_CODES.OFFER_PHOTOS_FILE_FAILED, "Die Fotos konnten nicht im Bitrix-Deal abgelegt werden. Sie bleiben gespeichert; der nächste Versand versucht es erneut.");
    }
  });
}
