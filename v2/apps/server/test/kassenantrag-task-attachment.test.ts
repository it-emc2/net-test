// Kassenantrag — the Antragsmappe attached to the office task (U-172, office request 2026-12-10).
//  - driveUploads: the call sequence against a recording fake (folder exists / created / cached / gone)
//  - addTaskComment: UF_FORUM_MESSAGE_DOC only when files are given
//  - filing and „Antrag neu erstellen“ against the recording Bitrix stub (helpers/bitrix-stub.ts) and an
//    in-memory MongoDB: files attached, two persons → two files, every Drive failure → the task / comment
//    as before (text only). Invented data; no real Bitrix.
import { MongoMemoryServer } from "mongodb-memory-server";
import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "@oc/config";
import { connectDb, disconnectDb } from "../src/platform/db.js";
import { BitrixClient, BitrixError } from "../src/integrations/bitrix.js";
import { dealWrites } from "../src/integrations/bitrix-deal.js";
import { DRIVE_FOLDER_KASSENANTRAG, driveUploads } from "../src/integrations/bitrix-drive.js";
import { kassenantragService } from "../src/modules/kassenantrag/filing.js";
import { BitrixStub, type Handler } from "./helpers/bitrix-stub.js";

const FOLDER = DRIVE_FOLDER_KASSENANTRAG;

// ---------------- driveUploads against a recording fake ----------------
type Call = { method: string; params: Record<string, unknown> };
function fakeBx(answers: Record<string, (p: any) => unknown>) {
  const calls: Call[] = [];
  const run = async (method: string, params: Record<string, unknown> = {}) => {
    calls.push({ method, params });
    const out = answers[method]?.(params);
    if (out instanceof Error) throw out;
    if (out === undefined) throw new Error(`no answer for ${method}`);
    return out;
  };
  return { calls, bx: { get: run, post: run } };
}
const DRIVE = (o: { children?: unknown[]; storages?: unknown[] } = {}) => {
  let next = 500;
  return {
    profile: () => ({ result: { ID: "7" } }),
    "disk.storage.getlist": () => ({ result: o.storages ?? [{ ID: "40", ENTITY_TYPE: "user", ENTITY_ID: "7" }] }),
    "disk.storage.getchildren": () => ({ result: o.children ?? [] }),
    "disk.storage.addfolder": () => ({ result: { ID: 61, TYPE: "folder", NAME: FOLDER } }),
    "disk.folder.uploadfile": () => ({ result: { ID: next++ } }),
  } as Record<string, (p: any) => unknown>;
};
const A = { filename: "a.pdf", base64: "QUFB" }, B = { filename: "b.pdf", base64: "QkJC" };

describe("driveUploads", () => {
  it("folder exists: profile → the user's storage → the folder → one upload per file, in order", async () => {
    const { bx, calls } = fakeBx(DRIVE({
      // a deleted folder of the same name and a file of that name are not it
      children: [{ ID: "59", NAME: FOLDER, TYPE: "folder", DELETED_TYPE: "3" }, { ID: "58", NAME: FOLDER, TYPE: "file" }, { ID: "60", NAME: FOLDER, TYPE: "folder", DELETED_TYPE: "0" }],
      // the filter is not trusted: the user's own storage is picked from the answer
      storages: [{ ID: "39", ENTITY_TYPE: "common", ENTITY_ID: "shared_files_s1" }, { ID: "40", ENTITY_TYPE: "user", ENTITY_ID: "7" }],
    }));
    expect(await driveUploads(bx, FOLDER).uploadFiles([A, B])).toEqual(["500", "501"]);
    expect(calls).toEqual([
      { method: "profile", params: {} },
      { method: "disk.storage.getlist", params: { filter: { ENTITY_TYPE: "user", ENTITY_ID: "7" } } },
      { method: "disk.storage.getchildren", params: { id: "40", filter: { NAME: FOLDER } } },
      { method: "disk.folder.uploadfile", params: { id: "60", data: { NAME: "a.pdf" }, fileContent: ["a.pdf", "QUFB"], generateUniqueName: true } },
      { method: "disk.folder.uploadfile", params: { id: "60", data: { NAME: "b.pdf" }, fileContent: ["b.pdf", "QkJC"], generateUniqueName: true } },
    ]);
  });

  it("no folder yet: it is created in the user's storage, then used", async () => {
    const { bx, calls } = fakeBx(DRIVE());
    expect(await driveUploads(bx, FOLDER).uploadFiles([A])).toEqual(["500"]);
    expect(calls.map((c) => c.method)).toEqual(["profile", "disk.storage.getlist", "disk.storage.getchildren", "disk.storage.addfolder", "disk.folder.uploadfile"]);
    expect(calls[3]!.params).toEqual({ id: "40", data: { NAME: FOLDER } });
    expect(calls[4]!.params.id).toBe("61");
  });

  it("cached: a second upload goes straight to the folder", async () => {
    const { bx, calls } = fakeBx(DRIVE({ children: [{ ID: "60", NAME: FOLDER, TYPE: "folder" }] }));
    const drive = driveUploads(bx, FOLDER);
    await drive.uploadFiles([A]);
    calls.length = 0;
    expect(await drive.uploadFiles([B])).toEqual(["501"]);
    expect(calls.map((c) => c.method)).toEqual(["disk.folder.uploadfile"]);
  });

  it("the folder is gone: forgotten, found or created again, the upload retried once", async () => {
    const answers = DRIVE({ children: [{ ID: "60", NAME: FOLDER, TYPE: "folder" }] });
    const { bx, calls } = fakeBx(answers);
    const drive = driveUploads(bx, FOLDER);
    await drive.uploadFiles([A]);
    calls.length = 0;
    const upload = answers["disk.folder.uploadfile"]!;
    answers["disk.storage.getchildren"] = () => ({ result: [] });
    answers["disk.folder.uploadfile"] = (p) => (p.id === "60" ? new BitrixError("Could not find entity with id `60`", { kind: "refused", bitrixCode: "ERROR_NOT_FOUND" }) : upload(p));
    expect(await drive.uploadFiles([B])).toEqual(["501"]);
    expect(calls.map((c) => c.method)).toEqual(["disk.folder.uploadfile", "profile", "disk.storage.getlist", "disk.storage.getchildren", "disk.storage.addfolder", "disk.folder.uploadfile"]);
  });

  it("any other failure is thrown (the caller falls back); a failed folder lookup is not cached", async () => {
    const answers = DRIVE();
    answers.profile = () => new Error("ACCESS_DENIED");
    const { bx, calls } = fakeBx(answers);
    const drive = driveUploads(bx, FOLDER);
    await expect(drive.uploadFiles([A])).rejects.toThrow("ACCESS_DENIED");
    answers.profile = () => ({ result: { ID: "7" } });
    calls.length = 0;
    expect(await drive.uploadFiles([A])).toEqual(["500"]);
    expect(calls[0]!.method).toBe("profile");
  });
});

describe("addTaskComment", () => {
  it("with Drive files: UF_FORUM_MESSAGE_DOC with the prefix „n“; without: the call as before", async () => {
    const { bx, calls } = fakeBx({ "task.commentitem.add": () => ({ result: 1 }) });
    const deals = dealWrites(bx as any, { offerLinkBase: "x" });
    await deals.addTaskComment(9911, " Text ");
    await deals.addTaskComment("9911", "Text", ["31", "32"]);
    expect(calls.map((c) => c.params)).toEqual([
      { TASKID: 9911, FIELDS: { POST_MESSAGE: "Text" } },
      { TASKID: 9911, FIELDS: { POST_MESSAGE: "Text", UF_FORUM_MESSAGE_DOC: ["n31", "n32"] } },
    ]);
  });
});

// ---------------- filing and rebuild against the recording stub ----------------
let mongod: MongoMemoryServer, stub: BitrixStub;
const NOW = new Date("2026-12-04T10:00:00Z");
const PDF = Buffer.from("%PDF-1.4\n% Antragsmappe stub\n%%EOF\n");
const state = { driveFails: false, taskRefusesFiles: false, nextFile: 31 };
const H: Record<string, Handler> = {
  "crm.deal.get": (p) => ({ result: { ID: p.get("id"), UF_CRM_1781085449077: "https://plan.example/p/1" } }),
  "crm.timeline.comment.add": () => ({ result: 777 }),
  "tasks.task.add": (p) => (state.taskRefusesFiles && p.has("fields[UF_TASK_WEBDAV_FILES][0]")
    ? { __status: 400, body: { error: "ERROR_CORE", error_description: "File not found" } } : { result: { task: { id: "9911" } } }),
  "task.commentitem.add": () => ({ result: 555 }),
  profile: () => (state.driveFails ? { __status: 401, body: { error: "insufficient_scope", error_description: "The request requires higher privileges" } } : { result: { ID: "1" } }),
  "disk.storage.getlist": () => ({ result: [{ ID: "11", ENTITY_TYPE: "user", ENTITY_ID: "1" }] }),
  "disk.storage.getchildren": () => ({ result: [{ ID: "21", NAME: FOLDER, TYPE: "folder" }] }),
  "disk.folder.uploadfile": () => ({ result: { ID: state.nextFile++ } }),
};
const NR = "ANG2026-1204-110000";
const PAYLOAD = () => ({
  activeOffer: "bu", auftragId: "4711",
  Kundendaten: {
    salutation: "Frau", firstName: "Erika", lastName: "Muster", street: "Musterweg 1", postalCode: "95028", city: "Hof", payer: "Kassenkunde",
    kassenkundeName: "BARMER", kk_geburtsdatum: "1940-02-03", kk_versichertennr: "A123456789", pflegegrad: "3", wohnsituation: "Eigentum", emc2_contact: "Test Berater",
  },
  duschwanne: { chosenTrayProductId: "DW011", traySize: "80 x 170 x 2.6 cm", workTasks: ["remove_tub", "install_tray"] },
  kassenantrag: { on: true, hard: ["In die Wanne einsteigen"], entryBeforeCm: "55", helper: "pflegedienst", helpFrequency: "taeglich", existing: ["nichts"] },
});
const COUPLE = () => {
  const p: any = PAYLOAD();
  Object.assign(p.Kundendaten, { twoPersons: "8360", partnerSalutation: "Herr", partnerFirstName: "Max", partnerLastName: "Muster", partnerPflegegrad: "2", partnerKassenkundeName: "AOK PLUS", partnerKvnr: "B987654321", partnerGeburtsdatum: "1938-05-06" });
  return p;
};
const db = () => mongoose.connection.db!;
const calls = () => stub.take("v2");
const paramsOf = (method: string) => new URLSearchParams(calls().filter((c) => c.method === method).at(-1)!.params);

/** a fresh service (and Drive cache) per test, wired as compose.ts wires it */
const service = () => {
  const bx = new BitrixClient({ baseUrl: stub.base("v2"), minGapMs: 0, retries: 0, retryDelayMs: 1, logFailure: async () => {} });
  return kassenantragService({
    bx, deals: dealWrites(bx, { offerLinkBase: "x" }), drive: driveUploads(bx, FOLDER), companyName: "EmC2",
    renderData: async () => ({ data: {} }), pdf: { htmlToPdf: async () => PDF }, log: { warn: () => {}, error: () => {} }, now: () => NOW,
  });
};
const file = (s: ReturnType<typeof service>, payload: any) => s.fileKassenantrag({ dealId: "4711", offerNumber: NR, payload, trigger: "signing", by: "ap@example.test" });
const record = () => db().collection("kassenantraege").findOne({ _id: "4711" as any }) as Promise<any>;

const ATTACHED_ONE = "Unterlagen für den Antrag auf Zuschuss (§ 40 Abs. 4 SGB XI). Die Antragsmappe (Situationsbeschreibung + Nachweisblatt) liegt dieser Aufgabe als PDF bei und zusätzlich in der Zeitleiste des Auftrags.";
const TODAY_ONE = "Unterlagen für den Antrag auf Zuschuss (§ 40 Abs. 4 SGB XI). Die Antragsmappe (Situationsbeschreibung + Nachweisblatt) liegt als PDF in der Zeitleiste des Auftrags.";

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await connectDb(loadConfig({ NODE_ENV: "test", LOG_LEVEL: "silent", MONGODB_URI: mongod.getUri(), MONGODB_DB: "t" }), { info: () => {} });
  stub = new BitrixStub(H);
  await stub.start();
}, 120000);
afterAll(async () => { await stub?.stop(); await disconnectDb(); await mongod?.stop(); });
beforeEach(async () => {
  Object.assign(state, { driveFails: false, taskRefusesFiles: false, nextFile: 31 });
  calls();
  for (const c of ["kassenantraege", "offers", "deal_drafts"]) await db().collection(c).deleteMany({});
});

describe("filing: the office task carries the Antragsmappe", () => {
  it("comment with the PDF as before, then the upload, then the task with UF_TASK_WEBDAV_FILES and the new sentence; record says so", async () => {
    const s = service();
    expect(await file(s, PAYLOAD())).toMatchObject({ status: "filed", taskId: "9911", commentId: "777" });
    const c = calls();
    expect(c.map((x) => x.method)).toEqual(["crm.deal.get", "crm.timeline.comment.add", "profile", "disk.storage.getlist", "disk.storage.getchildren", "disk.folder.uploadfile", "tasks.task.add"]);
    expect(new URLSearchParams(c[1]!.params).get("fields[FILES][0][0]")).toBe(`Antragsmappe_${NR}.pdf`); // the timeline keeps its PDF
    const up = new URLSearchParams(c[5]!.params);
    expect([up.get("id"), up.get("data[NAME]"), up.get("fileContent[0]"), up.get("fileContent[1]"), up.get("generateUniqueName")])
      .toEqual(["21", `Antragsmappe_${NR}.pdf`, `Antragsmappe_${NR}.pdf`, PDF.toString("base64"), "true"]);
    const task = new URLSearchParams(c[6]!.params);
    expect(task.get("fields[UF_TASK_WEBDAV_FILES][0]")).toBe("n31");
    expect(task.get("fields[UF_TASK_WEBDAV_FILES][1]")).toBeNull();
    const desc = task.get("fields[DESCRIPTION]")!;
    expect(desc.split("\n")[0]).toBe(ATTACHED_ONE);
    expect(desc).toContain("Anlagen für die Kasse: ");
    expect(await record()).toMatchObject({ status: "filed", taskFiles: ["31"], taskFilesError: null });
  });

  it("two insured persons: two PDFs uploaded, both attached to the ONE task", async () => {
    await file(service(), COUPLE());
    const c = calls();
    const uploads = c.filter((x) => x.method === "disk.folder.uploadfile").map((x) => new URLSearchParams(x.params).get("data[NAME]"));
    expect(uploads).toEqual([`Antragsmappe_${NR}_Person1.pdf`, `Antragsmappe_${NR}_Person2.pdf`]);
    expect(c.filter((x) => x.method === "tasks.task.add")).toHaveLength(1);
    const task = new URLSearchParams(c.find((x) => x.method === "tasks.task.add")!.params);
    expect([task.get("fields[UF_TASK_WEBDAV_FILES][0]"), task.get("fields[UF_TASK_WEBDAV_FILES][1]")]).toEqual(["n31", "n32"]);
    expect(task.get("fields[DESCRIPTION]")!.split("\n")[0]).toBe(
      "Unterlagen für 2 Anträge auf Zuschuss (§ 40 Abs. 4 SGB XI), je versicherter Person einer. Die Antragsmappen (je Situationsbeschreibung bzw. Situationsbeschreibung + Nachweisblatt) liegen dieser Aufgabe als PDF bei und zusätzlich in der Zeitleiste des Auftrags.");
    expect((await record()).taskFiles).toEqual(["31", "32"]);
  });

  it("the upload fails: the task is still made, without attachment and with today's text; the reason is stored", async () => {
    state.driveFails = true;
    expect(await file(service(), PAYLOAD())).toMatchObject({ status: "filed", taskId: "9911" });
    const c = calls();
    expect(c.map((x) => x.method)).toEqual(["crm.deal.get", "crm.timeline.comment.add", "profile", "tasks.task.add"]);
    const task = new URLSearchParams(c[3]!.params);
    expect(task.get("fields[UF_TASK_WEBDAV_FILES][0]")).toBeNull();
    expect(task.get("fields[DESCRIPTION]")!.split("\n")[0]).toBe(TODAY_ONE);
    expect(await record()).toMatchObject({ status: "filed", taskFiles: [], taskFilesError: "The request requires higher privileges" });
  });

  it("Bitrix refuses the task with the files: made again without them, today's text", async () => {
    state.taskRefusesFiles = true;
    expect(await file(service(), PAYLOAD())).toMatchObject({ status: "filed", taskId: "9911" });
    const tasks = calls().filter((x) => x.method === "tasks.task.add").map((x) => new URLSearchParams(x.params));
    expect(tasks).toHaveLength(2);
    expect(tasks[1]!.get("fields[UF_TASK_WEBDAV_FILES][0]")).toBeNull();
    expect(tasks[1]!.get("fields[DESCRIPTION]")!.split("\n")[0]).toBe(TODAY_ONE);
    expect(await record()).toMatchObject({ taskFiles: [], taskFilesError: "File not found" });
  });
});

describe("„Antrag neu erstellen“: the task comment carries the new version", () => {
  const storeOffer = (payload: any) => db().collection("offers").insertOne({ offerNumber: NR, offerType: "bu", payload: { ...payload, offerNumber: NR }, createdAt: NOW, updatedAt: NOW });

  it("the new PDF(s) are uploaded and attached to the comment (UF_FORUM_MESSAGE_DOC); the folder is cached from the filing", async () => {
    const s = service();
    await storeOffer(COUPLE());
    await file(s, COUPLE());
    calls();
    expect(await s.rebuildKassenantrag({ dealId: "4711", by: "ap@example.test" })).toMatchObject({ version: 2, taskComment: "added" });
    const c = calls();
    expect(c.map((x) => x.method)).toEqual(["crm.deal.get", "crm.timeline.comment.add", "disk.folder.uploadfile", "disk.folder.uploadfile", "task.commentitem.add"]);
    const tc = new URLSearchParams(c[4]!.params);
    expect([tc.get("FIELDS[UF_FORUM_MESSAGE_DOC][0]"), tc.get("FIELDS[UF_FORUM_MESSAGE_DOC][1]")]).toEqual(["n33", "n34"]);
    expect(tc.get("FIELDS[POST_MESSAGE]")!.split("\n")[0]).toBe(
      "Antragsmappe neu erstellt (Version 2) am 04.12.2026: Die neue Fassung liegt diesem Kommentar als PDF bei und zusätzlich in der Zeitleiste des Auftrags und ersetzt die Mappe vom 04.12.2026.");
    expect((await record()).rebuilds[0]).toMatchObject({ taskComment: "added", taskFiles: ["33", "34"], taskFilesError: null });
  });

  it("the upload fails: the comment as today, text only", async () => {
    const s = service();
    await storeOffer(PAYLOAD());
    await file(s, PAYLOAD());
    state.driveFails = true;
    const fresh = service(); // no cached folder: the lookup itself fails
    calls();
    expect(await fresh.rebuildKassenantrag({ dealId: "4711", by: "ap@example.test" })).toMatchObject({ version: 2, taskComment: "added" });
    const tc = paramsOf("task.commentitem.add");
    expect(tc.get("FIELDS[UF_FORUM_MESSAGE_DOC][0]")).toBeNull();
    expect(tc.get("FIELDS[POST_MESSAGE]")!.split("\n")[0]).toBe(
      "Antragsmappe neu erstellt (Version 2) am 04.12.2026: Die neue Fassung liegt als PDF in der Zeitleiste des Auftrags und ersetzt die Mappe vom 04.12.2026.");
    expect((await record()).rebuilds[0]).toMatchObject({ taskFiles: [], taskFilesError: "The request requires higher privileges" });
  });
});
