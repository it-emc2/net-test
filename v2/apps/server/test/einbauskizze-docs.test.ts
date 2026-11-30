// Einbauskizze (owner 2026-11-30) — the offer document: when the offer holds the sentence the app made
// (`duschabtrennung.einbauskizze.text`), one line closes the Duschabtrennung section:
// „Einbau: <text> (Blick aus dem Bad auf die Dusche, Rückwand oben)“. Without the sentence the document
// is exactly what it was. Real fixture: the recorded case offers-bu-KK-d43bbe (VIGOUR shower screen).
import { readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import Fastify, { type FastifyInstance } from "fastify";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BusinessConfig } from "../src/platform/business-config.js";
import { registerDocuments } from "../src/modules/documents/routes.js";
import { vigorPriceFetcher } from "../src/integrations/vigor.js";
// @ts-expect-error plain .mjs harness from the legacy golden suite
import { normaliseDocx } from "../../../../tests/golden/docs-harness.mjs";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const G = ROOT + "tests/golden/fixtures/";
const json = (p: string) => JSON.parse(readFileSync(G + p, "utf8"));
const CASE = (json("pricing/cases.json") as any[]).find((c) => c.id === "offers-bu-KK-d43bbe");
const TEXT = "Lange Seite (100 cm) an der Rückwand · Wand links · Einstieg an der Ecke vorn rechts";
const LINE = `Einbau: ${TEXT} (Blick aus dem Bad auf die Dusche, Rückwand oben)`;
const withSkizze = (e: Record<string, unknown>) => { const p = structuredClone(CASE.payload); p.duschabtrennung = { ...p.duschabtrennung, einbauskizze: e }; return p; };

let mongod: MongoMemoryServer;
let app: FastifyInstance;
let signing: Awaited<ReturnType<typeof registerDocuments>>["signingRenderer"];

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  await mongoose.connect(uri, { dbName: "KonfiguratorDB" });
  const client = mongoose.connection.getClient();
  await client.db("KonfiguratorDB").collection("Products").insertMany(json("docs/products.json"));
  await client.db("vigor").collection("products").insertMany(json("docs/vigor-products.json"));
  const config = json("pricing/config.json");
  const businessConfig = new BusinessConfig(async () => Object.entries(config).map(([key, value]) => ({ key, value })) as any);
  await businessConfig.init({ info() {}, warn() {}, error() {} } as any);
  app = Fastify({ bodyLimit: 25 * 1024 * 1024 });
  const quiet = () => {};
  ({ signingRenderer: signing } = await registerDocuments(app, {
    businessConfig, fetchVigourNetPrices: vigorPriceFetcher(uri), vigorUri: uri, root: ROOT,
    log: { debug: quiet, warn: quiet, error: quiet },
    pdf: { docxToPdf: async () => Buffer.from("%PDF-test"), htmlToPdf: async () => Buffer.from("%PDF-test") },
  }));
  await app.ready();
}, 120000);

afterAll(async () => {
  await app?.close();
  await mongoose.disconnect();
  await mongod?.stop();
  rmSync(ROOT + "out-Materialuebersicht.docx", { force: true });
  rmSync(ROOT + "out-Angebot.docx", { force: true });
});

const docx = async (payload: unknown) => {
  const res = await app.inject({ method: "POST", url: "/docx-template", payload: structuredClone(payload) as any });
  expect(res.statusCode, res.body.slice(0, 300)).toBe(200);
  return normaliseDocx(res.rawPayload)["word/document.xml"].paragraphs as string[];
};

describe("offer document: the Einbauskizze line", () => {
  it("closes the Duschabtrennung section; every other paragraph as without it", async () => {
    const before = await docx(CASE.payload);
    const after = await docx(withSkizze({ v: 1, kind: "eckeinstieg", side: "links", trayLongOn: "rueckwand", confirmed: false, text: TEXT, fp: "x" }));
    const at = after.indexOf(LINE);
    expect(at).toBeGreaterThan(after.indexOf("DUSCHABTRENNUNG"));
    expect(after[at + 1]).toBe(before[at]); // the next section (or the totals) follows directly
    expect(after.filter((_, i) => i !== at)).toEqual(before);
  }, 60000);

  it("without a sentence (nothing picked yet) the document is unchanged", async () => {
    expect(await docx(withSkizze({ v: 1, kind: "eckeinstieg", side: null, trayLongOn: null, confirmed: false, fp: "x" }))).toEqual(await docx(CASE.payload));
  }, 60000);

  it("signing page: the same line", async () => {
    const { data } = (await signing.renderData(withSkizze({ v: 1, text: TEXT }))) as any;
    expect((data.MaterialsLines as any[]).map((r) => r.MaterialLine)).toContain(LINE);
  }, 60000);
});
