// The device readers against the shapes today's UI writes (fake IndexedDB, see fake-idb.ts).
import { afterEach, describe, expect, it, vi } from "vitest";
import { deviceDraft, deviceDrafts, removeDeviceDraft } from "../src/features/home/device.js";
import { localDocs, removeLocalDoc } from "../src/features/home/local-docs.js";
import { queuedSaves, removeQueuedSave } from "../src/features/home/offline-queue.js";
import { sessionSnapshots } from "../src/features/home/session-snapshots.js";
import { fakeIndexedDb } from "./fake-idb.js";
import { historyRow, localDoc, localRec, queued, queuedDraft, seed, snapshot } from "./device-fixtures.js";

afterEach(() => vi.unstubAllGlobals());

describe("device readers", () => {
  it("a tablet that never ran today's UI: every store is empty and no database is created", async () => {
    const dbs = fakeIndexedDb({});
    expect(await deviceDrafts()).toEqual([]);
    expect(await queuedSaves()).toEqual([]);
    expect(await localDocs()).toEqual([]);
    expect(await sessionSnapshots()).toEqual([]);
    expect(Object.keys(dbs)).toEqual([]);
  });
  it("no IndexedDB at all (private mode): empty, no error", async () => {
    vi.stubGlobal("indexedDB", undefined);
    expect(await deviceDrafts()).toEqual([]);
    expect(await queuedSaves()).toEqual([]);
  });
  it("oc-local: newest first; delete removes the copy and its device history only", async () => {
    const dbs = fakeIndexedDb(seed({ drafts: [localRec("70010", { localAt: 1 }), localRec("70011", { localAt: 2 })], history: [historyRow(1, "70010"), historyRow(2, "70011")] }));
    expect((await deviceDrafts()).map((r) => r.key)).toEqual(["70011", "70010"]);
    expect((await deviceDraft("70010"))?.baseRevision).toBe(3);
    await removeDeviceDraft("70010");
    expect([...dbs["oc-local"]!.drafts!.rows.keys()]).toEqual(["70011"]);
    expect([...dbs["oc-local"]!.history!.rows.keys()]).toEqual([2]);
  });
  it("queue: oldest first, all kinds; a record is deleted by id", async () => {
    const dbs = fakeIndexedDb(seed({ queue: [queued("b"), queuedDraft("a")] }));
    expect((await queuedSaves()).map((r) => `${r.id}:${r.kind}`)).toEqual(["a:draft", "b:offer"]);
    await removeQueuedSave("b");
    expect([...dbs["nt-offline-save-queue"]!.queue!.rows.keys()]).toEqual(["a"]);
  });
  it("local docs and session snapshots (key outside the record) are read as they are", async () => {
    fakeIndexedDb(seed({ docs: [localDoc()], snapshots: [["current", snapshot()], ["h:ANG2026-1203-091500", snapshot()]] }));
    expect(await localDocs()).toEqual([localDoc()]);
    await removeLocalDoc("draft:bu:Muster");
    expect(await localDocs()).toEqual([]);
    expect((await sessionSnapshots()).map((s) => s.key)).toEqual(["current", "h:ANG2026-1203-091500"]);
  });
});
