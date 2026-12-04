// Kassenantrag vor Ort — routes (registered only while KASSENANTRAG = on; off → every path 404).
//   GET  /api/pflegekassen                              list (logged-in)
//   GET  /api/kassenantrag/chips                        confirmed chips (logged-in)
//   POST /api/kassenantrag/chips/propose                an own point waits for an admin (logged-in)
//   GET|PUT /api/kassenantrag/admin/chips               both lists (admin, same guard as the settings)
//   POST /api/kassenantrag/files, GET ?key=, GET|DELETE /api/kassenantrag/files/:id   photos (logged-in)
//   GET  /api/kassenantrag/deal/:dealId                 does a Mappe exist for the deal? (logged-in; the step's „Antrag neu erstellen“)
//   POST /api/kassenantrag/deal/:dealId/rebuild         „Antrag neu erstellen“ from the current answers (logged-in)
//   GET|POST /api/external/kassenantrag/deal/:dealId    the Bitrix automation rule on „[VI] Antrag an Kasse stellen“ (API key)
import mongoose from "mongoose";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import {
  ERROR_CODES, KassenantragChipListsSchema, KassenantragFileUploadRequestSchema, KassenantragProposeRequestSchema, KassenantragRebuildRequestSchema, isDraftKey,
} from "@oc/api-contract";
import {
  DEFAULT_KASSENANTRAG_CHIPS, KASSENANTRAG_CHIP_MAX, KASSENANTRAG_FILES_PER_KEY, KASSENANTRAG_FILE_MAX_BYTES, KASSENANTRAG_PROPOSED_MAX, PFLEGEKASSEN,
} from "@oc/domain";
import { AppConfig } from "../../platform/models.js";
import { externalKeyGuard } from "../../platform/external-key.js";
import { KASSE_STAGE_ID, KassenantragPdfError, KassenantragRebuildError, newestKasseBuOffer, type KassenantragService } from "./filing.js";
import { CHIPS_CONFIG_KEY, KassenantragFile } from "./store.js";

const fail = (req: FastifyRequest, reply: FastifyReply, status: number, code: string, message: string, extra: Record<string, unknown> = {}) =>
  reply.status(status).send({ error: { code, message, requestId: req.id, ...extra } });
const BIG = { bodyLimit: 25 * 1024 * 1024 };

interface ChipLists { confirmed: string[]; proposed: string[] }
const clean = (list: unknown[]): string[] => {
  const seen = new Set<string>(), out: string[] = [];
  for (const raw of list) {
    const t = String(raw ?? "").trim().slice(0, KASSENANTRAG_CHIP_MAX);
    if (t && !seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); out.push(t); }
  }
  return out;
};
async function readChips(): Promise<ChipLists> {
  const doc: any = await AppConfig.findOne({ key: CHIPS_CONFIG_KEY }).lean();
  const v = doc?.value;
  if (!v || typeof v !== "object") return { confirmed: [...DEFAULT_KASSENANTRAG_CHIPS], proposed: [] };
  return { confirmed: clean(Array.isArray(v.confirmed) ? v.confirmed : []), proposed: clean(Array.isArray(v.proposed) ? v.proposed : []) };
}
const writeChips = (v: ChipLists) => AppConfig.findOneAndUpdate({ key: CHIPS_CONFIG_KEY }, { $set: { value: v } }, { upsert: true });

const MAGIC: Record<string, (b: Buffer) => boolean> = {
  "image/jpeg": (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  "image/png": (b) => b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
};
const fileView = (f: any) => ({ id: String(f._id), name: f.name, mime: f.mime, size: f.size, createdAt: f.createdAt });

export async function registerKassenantragRoutes(app: FastifyInstance, d: { service: KassenantragService; bx: { get(method: string, params?: Record<string, unknown>): Promise<any> }; externalApiKey?: string | undefined }) {
  app.get("/api/pflegekassen", async () => ({ kassen: PFLEGEKASSEN }));

  // ---- chips ----
  app.get("/api/kassenantrag/chips", async () => ({ chips: (await readChips()).confirmed }));
  app.post("/api/kassenantrag/chips/propose", async (req, reply) => {
    const b = KassenantragProposeRequestSchema.safeParse(req.body);
    if (!b.success) return fail(req, reply, 400, "BAD_REQUEST", "Eigener Punkt fehlt oder ist länger als 60 Zeichen");
    const text = b.data.text;
    const lists = await readChips();
    const known = [...lists.confirmed, ...lists.proposed].some((c) => c.toLowerCase() === text.toLowerCase());
    if (known || lists.proposed.length >= KASSENANTRAG_PROPOSED_MAX) return { ok: true as const, added: false };
    await writeChips({ ...lists, proposed: [...lists.proposed, text] });
    req.log.info({ by: req.user?.email }, "kassenantrag: own chip proposed");
    return { ok: true as const, added: true };
  });
  app.get("/api/kassenantrag/admin/chips", { config: { admin: true } }, async () => readChips());
  app.put("/api/kassenantrag/admin/chips", { config: { admin: true } }, async (req, reply) => {
    const b = KassenantragChipListsSchema.safeParse(req.body);
    if (!b.success) return fail(req, reply, 400, "BAD_REQUEST", "Listen ungültig (je Eintrag 1–60 Zeichen)");
    const confirmed = clean(b.data.confirmed);
    const inConfirmed = new Set(confirmed.map((c) => c.toLowerCase()));
    const v = { confirmed, proposed: clean(b.data.proposed).filter((p) => !inConfirmed.has(p.toLowerCase())) };
    await writeChips(v);
    req.log.info({ by: req.user?.email, confirmed: v.confirmed.length, proposed: v.proposed.length }, "kassenantrag: chip lists saved");
    return v;
  });

  // ---- photos ----
  app.post("/api/kassenantrag/files", BIG, async (req, reply) => {
    const raw = (req.body ?? {}) as Record<string, unknown>;
    if (typeof raw.mime === "string" && !Object.hasOwn(MAGIC, raw.mime)) return fail(req, reply, 400, ERROR_CODES.KASSENANTRAG_FILE_INVALID, "Nur Fotos (JPEG oder PNG)");
    const b = KassenantragFileUploadRequestSchema.safeParse(raw);
    if (!b.success || !isDraftKey(b.data.key)) return fail(req, reply, 400, "BAD_REQUEST", "Foto, Name oder Angebot fehlt");
    const base64 = b.data.base64.replace(/^data:[^,]*,/, "").trim();
    if (base64.length > Math.ceil(KASSENANTRAG_FILE_MAX_BYTES / 3) * 4 + 4) return fail(req, reply, 413, ERROR_CODES.KASSENANTRAG_FILE_TOO_LARGE, "Das Foto ist größer als 8 MB");
    const data = Buffer.from(base64, "base64");
    if (data.length > KASSENANTRAG_FILE_MAX_BYTES) return fail(req, reply, 413, ERROR_CODES.KASSENANTRAG_FILE_TOO_LARGE, "Das Foto ist größer als 8 MB");
    if (!MAGIC[b.data.mime]!(data)) return fail(req, reply, 400, ERROR_CODES.KASSENANTRAG_FILE_INVALID, "Nur Fotos (JPEG oder PNG)");
    if ((await KassenantragFile.countDocuments({ key: b.data.key })) >= KASSENANTRAG_FILES_PER_KEY) {
      return fail(req, reply, 409, ERROR_CODES.KASSENANTRAG_FILE_LIMIT, `Höchstens ${KASSENANTRAG_FILES_PER_KEY} Fotos je Angebot`);
    }
    const f = await KassenantragFile.create({ key: b.data.key, name: b.data.name, mime: b.data.mime, size: data.length, data, by: req.user?.email ?? "", createdAt: new Date() });
    return reply.status(201).send(fileView(f));
  });
  app.get("/api/kassenantrag/files", async (req, reply) => {
    const key = String((req.query as Record<string, unknown>).key ?? "");
    if (!isDraftKey(key)) return fail(req, reply, 400, "BAD_REQUEST", "Angebot fehlt");
    const files: any[] = await KassenantragFile.find({ key }, { data: 0 }).sort({ createdAt: 1 }).lean();
    return { files: files.map(fileView) };
  });
  const byId = (req: FastifyRequest) => {
    const id = String((req.params as { id: string }).id || "");
    return mongoose.isValidObjectId(id) && /^[0-9a-f]{24}$/i.test(id) ? id : null;
  };
  app.get("/api/kassenantrag/files/:id", async (req, reply) => {
    const id = byId(req);
    const f: any = id ? await KassenantragFile.findById(id).lean() : null;
    if (!f) return fail(req, reply, 404, "NOT_FOUND", "Foto nicht gefunden");
    return reply.header("Content-Type", f.mime).header("Cache-Control", "private, no-store").header("Content-Disposition", "inline")
      .send(Buffer.from(f.data.buffer ?? f.data));
  });
  app.delete("/api/kassenantrag/files/:id", async (req, reply) => {
    const id = byId(req);
    const r = id ? await KassenantragFile.deleteOne({ _id: id }) : { deletedCount: 0 };
    if (!r.deletedCount) return fail(req, reply, 404, "NOT_FOUND", "Foto nicht gefunden");
    return { ok: true as const };
  });

  // ---- the Mappe of a deal: status and „Antrag neu erstellen“ ----
  const dealOf = (req: FastifyRequest) => {
    const id = String((req.params as { dealId: string }).dealId || "").trim();
    return /^\d{1,12}$/.test(id) ? id : null;
  };
  app.get("/api/kassenantrag/deal/:dealId", async (req, reply) => {
    const dealId = dealOf(req);
    if (!dealId) return fail(req, reply, 400, ERROR_CODES.INVALID_DEAL_ID, "Ungültige Deal-Nummer");
    return d.service.status(dealId);
  });
  app.post("/api/kassenantrag/deal/:dealId/rebuild", async (req, reply) => {
    const dealId = dealOf(req);
    if (!dealId) return fail(req, reply, 400, ERROR_CODES.INVALID_DEAL_ID, "Ungültige Deal-Nummer");
    const b = KassenantragRebuildRequestSchema.safeParse(req.body ?? {});
    if (!b.success) return fail(req, reply, 400, "BAD_REQUEST", "Angebotsnummer ungültig");
    try {
      const r = await d.service.rebuildKassenantrag({ dealId, offerNumber: b.data.offerNumber, by: req.user?.email ?? "" });
      req.log.info({ dealId, version: r.version, by: req.user?.email, taskComment: r.taskComment }, "kassenantrag: Mappe rebuilt");
      return r;
    } catch (err) {
      if (err instanceof KassenantragRebuildError) return fail(req, reply, err.status, err.code, err.message);
      if (err instanceof KassenantragPdfError) return fail(req, reply, 502, ERROR_CODES.KASSENANTRAG_PDF_FAILED, "Die Antragsmappe konnte nicht erstellt werden. Es hat sich nichts geändert – bitte versuchen Sie es später erneut.");
      throw err;
    }
  });

  // ---- trigger (b): the deal reached „[VI] Antrag an Kasse stellen“ another way ----
  // A Bitrix automation rule can only call a URL: key as header X-API-Key or as query ?apiKey= (the
  // app's external-key guard); GET and POST both work; a form-encoded body (Bitrix webhook robot) is
  // accepted and ignored.
  await app.register(async (sub) => {
    sub.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_req, _body, done) => done(null, {}));
    sub.route({
      method: ["GET", "POST"], url: "/api/external/kassenantrag/deal/:dealId",
      config: { public: true }, onRequest: externalKeyGuard(d.externalApiKey),
      handler: async (req, reply) => {
        const dealId = String((req.params as { dealId: string }).dealId || "").trim();
        if (!/^\d{1,12}$/.test(dealId)) return fail(req, reply, 400, ERROR_CODES.INVALID_DEAL_ID, "Ungültige Deal-Nummer");
        let deal: any;
        try { deal = (await d.bx.get("crm.deal.get", { id: Number(dealId) }))?.result ?? null; }
        catch (err) {
          if (/not found/i.test(String((err as Error)?.message))) deal = null;
          else { req.log.error({ err, dealId }, "kassenantrag: deal read failed"); return fail(req, reply, 502, ERROR_CODES.BITRIX_UNAVAILABLE, "Bitrix nicht erreichbar"); }
        }
        if (!deal) return fail(req, reply, 404, ERROR_CODES.DEAL_NOT_FOUND, "Auftrag nicht gefunden");
        if (deal.STAGE_ID !== KASSE_STAGE_ID) return fail(req, reply, 409, ERROR_CODES.KASSENANTRAG_WRONG_STAGE, `Der Auftrag steht nicht in „[VI] Antrag an Kasse stellen“ (${deal.STAGE_ID ?? "?"})`, { stageId: deal.STAGE_ID ?? null });
        const offer = await newestKasseBuOffer(dealId);
        if (!offer) return fail(req, reply, 404, ERROR_CODES.KASSENANTRAG_NO_OFFER, "kein Badumbau-Angebot eines Kassenkunden zu diesem Auftrag");
        try {
          const r = await d.service.fileKassenantrag({ dealId, offerNumber: offer.offerNumber, payload: offer.payload, trigger: "stage", by: "bitrix-automation", deal });
          return r.already ? { ok: true as const, already: true } : { ok: true as const, gaps: r.gaps, taskId: r.taskId };
        } catch (err) {
          if (err instanceof KassenantragPdfError) return fail(req, reply, 502, ERROR_CODES.KASSENANTRAG_PDF_FAILED, "Die Antragsmappe konnte nicht erstellt werden – bitte später erneut");
          throw err;
        }
      },
    });
  });
}
