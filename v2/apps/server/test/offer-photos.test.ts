// Offer photos (Handlauf „Fotos“, owner 2026-12-08) against an in-memory MongoDB; Bitrix's timeline
// comment is a recording fake (as the HTML→PDF engine in einbauskizze-sheet.test.ts). Invented data.
//  - upload / list / photo / thumbnail / delete; login required; private, no-store
//  - limits: JPEG/PNG with a matching signature, 8 MB, thumbnail JPEG, 12 per key and scope (409)
//  - filing (the send's job): one comment with every photo, then the photo is deleted and the
//    thumbnail kept; again → nothing; no deal → nothing; a failed comment changes nothing
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { loadConfig } from "@oc/config";
import { buildApp } from "../src/app.js";
import { createToken } from "../src/platform/auth.js";
import { connectDb, disconnectDb } from "../src/platform/db.js";
import { User } from "../src/platform/models.js";
import { registerOfferPhotos } from "../src/modules/offer-photos/index.js";

const SECRET = "offer-photos-test-secret-0123456789";
const USER = { authorization: `Bearer ${createToken("ap@example.test", SECRET)}` };
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 1)]);
const THUMB = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xdb]), Buffer.alloc(20, 2)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(10)]);
const comments: { entityType: string; entityId: unknown; comment: unknown; attachments?: unknown }[] = [];
const bitrix = { fails: false };
let mongod: MongoMemoryServer, app: FastifyInstance;

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  const cfg = loadConfig({ NODE_ENV: "test", LOG_LEVEL: "silent", MONGODB_URI: mongod.getUri(), MONGODB_DB: "t", AUTH_SECRET: SECRET });
  await connectDb(cfg, { info: () => {} });
  await User.create({ email: "ap@example.test", name: "Test Berater", role: "user", active: true, passwordHash: "x" });
  app = await buildApp(cfg, {
    register: (a) => registerOfferPhotos(a, {
      deals: { addTimelineComment: async (c) => { if (bitrix.fails) throw new Error("ACCESS_DENIED"); comments.push(c); return { result: 777 }; } },
    }),
  });
}, 120000);
afterAll(async () => { await app?.close(); await disconnectDb(); await mongod?.stop(); });
beforeEach(async () => { comments.length = 0; bitrix.fails = false; await mongoose.connection.db!.collection("offer_photos").deleteMany({}); });

const upload = (over: Record<string, unknown> = {}, headers: Record<string, string> = USER) =>
  app.inject({ method: "POST", url: "/api/offer-photos", headers, payload: { key: "4711", scope: "hl", name: "treppe.jpg", mime: "image/jpeg", base64: JPEG.toString("base64"), thumb: THUMB.toString("base64"), ...over } });
const fileToDeal = (offer: Record<string, unknown>) => app.inject({ method: "POST", url: "/api/offer-photos/file-to-deal", headers: USER, payload: offer });
const raw = (id: string) => mongoose.connection.db!.collection("offer_photos").findOne({ _id: new mongoose.Types.ObjectId(id) });

describe("offer photos — routes", () => {
  it("upload, list by key and by ids, photo, thumbnail, delete; never without a login", async () => {
    expect((await upload({}, {})).statusCode).toBe(401);
    const r = await upload({ base64: `data:image/jpeg;base64,${JPEG.toString("base64")}` });
    expect(r.statusCode).toBe(201);
    const f = r.json();
    expect(f).toMatchObject({ name: "treppe.jpg", mime: "image/jpeg", size: JPEG.length, filed: false });
    expect((await app.inject({ url: "/api/offer-photos?key=4711&scope=hl", headers: USER })).json().photos.map((x: any) => x.id)).toEqual([f.id]);
    expect((await app.inject({ url: `/api/offer-photos?ids=${f.id}`, headers: USER })).json().photos.map((x: any) => x.id)).toEqual([f.id]);
    expect((await app.inject({ url: "/api/offer-photos?ids=nope", headers: USER })).statusCode).toBe(400);
    expect((await app.inject({ url: `/api/offer-photos/${f.id}` })).statusCode).toBe(401);
    const g = await app.inject({ url: `/api/offer-photos/${f.id}`, headers: USER });
    expect(g.statusCode).toBe(200);
    expect(g.headers["content-type"]).toBe("image/jpeg");
    expect(g.headers["cache-control"]).toBe("private, no-store");
    expect(g.rawPayload.equals(JPEG)).toBe(true);
    const t = await app.inject({ url: `/api/offer-photos/${f.id}/thumb`, headers: USER });
    expect(t.rawPayload.equals(THUMB)).toBe(true);
    expect(t.headers["cache-control"]).toBe("private, no-store");
    expect((await app.inject({ method: "DELETE", url: `/api/offer-photos/${f.id}`, headers: USER })).json()).toEqual({ ok: true });
    expect((await app.inject({ url: `/api/offer-photos/${f.id}`, headers: USER })).statusCode).toBe(404);
    expect((await app.inject({ method: "DELETE", url: `/api/offer-photos/${f.id}`, headers: USER })).statusCode).toBe(404);
  });

  it("a photo without a thumbnail: the thumbnail route serves the photo", async () => {
    const f = (await upload({ thumb: undefined })).json();
    expect((await app.inject({ url: `/api/offer-photos/${f.id}/thumb`, headers: USER })).rawPayload.equals(JPEG)).toBe(true);
  });

  it("type and signature: only JPEG/PNG, the content must match; the thumbnail must be a JPEG", async () => {
    expect((await upload({ mime: "application/pdf" })).json().error.code).toBe("OFFER_PHOTO_INVALID");
    expect((await upload({ mime: "image/png" })).json().error.code).toBe("OFFER_PHOTO_INVALID");
    expect((await upload({ base64: Buffer.from("%PDF-1.4").toString("base64") })).statusCode).toBe(400);
    expect((await upload({ thumb: PNG.toString("base64") })).json().error.code).toBe("OFFER_PHOTO_INVALID");
    expect((await upload({ mime: "image/png", name: "a.png", base64: PNG.toString("base64") })).statusCode).toBe(201);
    expect((await upload({ key: "not a key" })).statusCode).toBe(400);
    expect((await upload({ scope: "bu" })).statusCode).toBe(400);
  });

  it("limits: 8 MB per photo (413), 12 per key and scope (409)", async () => {
    const r = await upload({ base64: Buffer.concat([JPEG, Buffer.alloc(8 * 1024 * 1024)]).toString("base64") });
    expect(r.statusCode).toBe(413);
    expect(r.json().error.code).toBe("OFFER_PHOTO_TOO_LARGE");
    const key = "t-" + "0".repeat(24);
    for (let i = 0; i < 12; i++) expect((await upload({ key })).statusCode).toBe(201);
    const over = await upload({ key });
    expect(over.statusCode).toBe(409);
    expect(over.json().error.code).toBe("OFFER_PHOTO_LIMIT");
    expect((await upload({ key: "4712" })).statusCode).toBe(201); // another offer
  });
});

describe("offer photos — to the Bitrix deal with the send", () => {
  it("one comment with every photo; then the photo is deleted, the thumbnail kept, it shows as filed and cannot be deleted", async () => {
    const a = (await upload()).json(), b = (await upload({ name: "podest.jpg" })).json();
    const r = await fileToDeal({ auftragId: "4711", offerNumber: "ANG2026-1208-100000", hlFotos: [{ id: a.id, name: a.name }, { id: b.id, name: b.name }] });
    expect(r.json()).toEqual({ filed: 2 });
    expect(comments).toHaveLength(1);
    expect(comments[0]).toMatchObject({ entityType: "deal", entityId: "4711", comment: "Fotos Treppe / Handlauf (Konfigurator)\nAngebot ANG2026-1208-100000" });
    expect(comments[0]!.attachments).toEqual([
      { filename: "Treppe_01_treppe.jpg", base64: JPEG.toString("base64") },
      { filename: "Treppe_02_podest.jpg", base64: JPEG.toString("base64") },
    ]);
    const stored: any = await raw(a.id);
    expect(stored.data).toBeUndefined();
    expect(Buffer.from(stored.thumb.buffer).equals(THUMB)).toBe(true);
    expect(stored.filedAt).toBeInstanceOf(Date);
    expect(stored.filedDeal).toBe("4711");
    expect((await app.inject({ url: `/api/offer-photos/${a.id}`, headers: USER })).statusCode).toBe(404);
    expect((await app.inject({ url: `/api/offer-photos/${a.id}/thumb`, headers: USER })).rawPayload.equals(THUMB)).toBe(true);
    expect((await app.inject({ url: `/api/offer-photos?ids=${a.id},${b.id}`, headers: USER })).json().photos.map((x: any) => x.filed)).toEqual([true, true]);
    const del = await app.inject({ method: "DELETE", url: `/api/offer-photos/${a.id}`, headers: USER });
    expect(del.statusCode).toBe(409);
    expect(del.json().error.code).toBe("OFFER_PHOTO_FILED");
    // a second send files nothing again
    expect((await fileToDeal({ auftragId: "4711", hlFotos: [{ id: a.id }, { id: b.id }] })).json()).toEqual({ filed: 0, skipped: "nothing-new" });
    expect(comments).toHaveLength(1);
  });

  it("only the photos the offer references, only those not filed yet", async () => {
    const a = (await upload()).json(), b = (await upload({ name: "andere.jpg" })).json();
    await fileToDeal({ auftragId: "4711", hlFotos: [{ id: a.id }] });
    expect((comments[0]!.attachments as unknown[]).length).toBe(1);
    await fileToDeal({ mail: { auftragId: "4711" }, hlFotos: [{ id: a.id }, { id: b.id }] });
    expect(comments).toHaveLength(2);
    expect((comments[1]!.attachments as { filename: string }[]).map((x) => x.filename)).toEqual(["Treppe_01_andere.jpg"]);
  });

  it("no deal (a draft „t-…“ without a deal number), no photos: nothing is filed, no error", async () => {
    const a = (await upload({ key: "t-" + "1".repeat(24) })).json();
    expect((await fileToDeal({ auftragId: "t-" + "1".repeat(24), hlFotos: [{ id: a.id }] })).json()).toEqual({ filed: 0, skipped: "no-deal" });
    expect((await fileToDeal({ hlFotos: [{ id: a.id }] })).json()).toEqual({ filed: 0, skipped: "no-deal" });
    expect((await fileToDeal({ auftragId: "4711" })).json()).toEqual({ filed: 0, skipped: "no-photos" });
    expect(comments).toHaveLength(0);
    expect(((await raw(a.id)) as any).data).toBeDefined();
  });

  it("a failed comment: 502, nothing changed — the next send files them", async () => {
    const a = (await upload()).json();
    bitrix.fails = true;
    const r = await fileToDeal({ auftragId: "4711", hlFotos: [{ id: a.id }] });
    expect(r.statusCode).toBe(502);
    expect(r.json().error).toMatchObject({ code: "OFFER_PHOTOS_FILE_FAILED", requestId: expect.any(String) });
    const kept: any = await raw(a.id);
    expect(kept.data).toBeDefined();
    expect(kept.filedAt).toBeNull();
    expect(kept.filingSince).toBeNull();
    bitrix.fails = false;
    expect((await fileToDeal({ auftragId: "4711", hlFotos: [{ id: a.id }] })).json()).toEqual({ filed: 1 });
    expect(comments).toHaveLength(1);
  });
});
