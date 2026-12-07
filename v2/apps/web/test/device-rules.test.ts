// Rules of device-only work (legacy retirement A1-04, F-14…F-17): what is unsent, which revision an
// upload saves on, when a queued offer may go up, the summaries.
import { describe, expect, it } from "vitest";
import {
  baseFromServer, deviceSummary, isUnsentDraft, isUploadableQueued, isUploadableQueuedDraft, knownBase, localDocDone, NAME_TAKEN,
  queuedDraftRefusal, queuedOfferDecision, sameContent, sentMark, uploadSummary,
} from "../src/features/home/rules.js";
import { localDoc, localRec, payload, queued, queuedDraft, queuedLog, snapshot } from "./device-fixtures.js";

describe("oc-local drafts", () => {
  it("dirty or conflict is unsent; a transferred copy is not", () => {
    expect(isUnsentDraft(localRec("1"))).toBe(true);
    expect(isUnsentDraft(localRec("1", { dirty: false, conflict: true }))).toBe(true);
    expect(isUnsentDraft(localRec("1", { dirty: false }))).toBe(false);
  });
  it("the base revision is known from the device unless it is null or the temporary draft was not joined yet", () => {
    expect(knownBase(localRec("1"))).toBe(3);
    expect(knownBase(localRec("1", { baseRevision: 0 }))).toBe(0);
    expect(knownBase(localRec("1", { baseRevision: null }))).toBeNull();
    expect(knownBase(localRec("1", { adoptFrom: "t-0123456789abcdef01234567" }))).toBeNull();
  });
  it("base unknown: no server draft → 0; our own last sent state → its revision; any other → newer (never overwritten)", () => {
    const p = payload();
    expect(baseFromServer(localRec("1", { baseRevision: null }), null)).toBe(0);
    expect(baseFromServer(localRec("1", { baseRevision: null, sentMark: sentMark(JSON.stringify(p)) }), { revision: 7, payload: p })).toBe(7);
    expect(baseFromServer(localRec("1", { baseRevision: null, sentMark: sentMark(JSON.stringify(p)) }), { revision: 7, payload: payload({ x: 1 }) })).toBe("newer");
    expect(baseFromServer(localRec("1", { baseRevision: null }), { revision: 7, payload: p })).toBe("newer");
  });
  it("sentMark is deal-draft.js `mark` (length:djb2)", () => {
    expect(sentMark("")).toBe("0:5381");
    expect(sentMark("ab")).toBe("2:5863208"); // 5381·33+97 = 177670; 177670·33+98 = 5863208
  });
});

describe("queued saves of the old app", () => {
  it("only offers to /api/offers with number and payload are uploadable as offers", () => {
    expect(isUploadableQueued(queued("a"))).toBe(true);
    expect(isUploadableQueued(queuedDraft("b"))).toBe(false);
    expect(isUploadableQueued({ id: "c", kind: "log" })).toBe(false);
  });
  it("a named draft is uploadable with name, type, payload and clientSaveId to /api/drafts; anything else is counted", () => {
    const d = queuedDraft("b");
    expect(isUploadableQueuedDraft(d)).toBe(true);
    expect(isUploadableQueuedDraft({ ...d, body: { ...d.body, extra: 1 } })).toBe(true); // other fields pass through
    expect(isUploadableQueuedDraft({ ...d, body: { ...d.body, name: "  " } })).toBe(false);
    expect(isUploadableQueuedDraft({ ...d, body: { ...d.body, offerType: "" } })).toBe(false);
    expect(isUploadableQueuedDraft({ ...d, body: { ...d.body, payload: undefined } })).toBe(false);
    expect(isUploadableQueuedDraft({ ...d, body: { ...d.body, clientSaveId: undefined } })).toBe(false); // a replay could not be recognised
    expect(isUploadableQueuedDraft({ ...d, url: "/api/offers" })).toBe(false);
    expect(isUploadableQueuedDraft(queued("a"))).toBe(false);
    expect(isUploadableQueuedDraft(queuedLog("c"))).toBe(false);
  });
  it("a named draft refused: 409 DUPLICATE (another draft of that name) → kept; any other 409 → kept with its words; else failed", () => {
    expect(queuedDraftRefusal(409, "DUPLICATE", "x")).toEqual({ status: "kept", message: NAME_TAKEN });
    expect(queuedDraftRefusal(409, "OTHER", "Konflikt")).toEqual({ status: "kept", message: "Konflikt" });
    expect(queuedDraftRefusal(400, "BAD_REQUEST", "Name darf nicht leer sein")).toEqual({ status: "failed", message: "Name darf nicht leer sein" });
    expect(queuedDraftRefusal(0, "OFFLINE", "Keine Verbindung zum Server.")).toEqual({ status: "failed", message: "Keine Verbindung zum Server." });
  });
  it("the readable copy goes only when no queued record of its key is left", () => {
    expect(localDocDone("draft:bu:Muster", [queued("a")])).toBe(true);
    expect(localDocDone("draft:bu:Muster", [queuedDraft("b")])).toBe(false);
    expect(localDocDone(undefined, [])).toBe(false);
  });
  it("no stored offer → upload; same content → already there; stored later than the device save → newer; earlier → upload", () => {
    const q = queued("a");
    expect(queuedOfferDecision(q, null)).toBe("upload");
    const reordered = Object.fromEntries(Object.entries(q.body.payload).reverse());
    expect(queuedOfferDecision(q, { payload: reordered, updatedAt: "2026-12-04T00:00:00Z" })).toBe("already");
    expect(queuedOfferDecision(q, { payload: payload({ changed: 1 }), updatedAt: "2026-12-03T10:00:00Z" })).toBe("newer");
    expect(queuedOfferDecision(q, { payload: payload({ changed: 1 }), updatedAt: "2026-12-03T08:00:00Z" })).toBe("upload");
    expect(queuedOfferDecision(q, { payload: payload({ changed: 1 }) })).toBe("newer"); // order unknown: kept
  });
  it("sameContent ignores key order only", () => {
    expect(sameContent({ a: 1, b: [{ c: 1, d: 2 }] }, { b: [{ d: 2, c: 1 }], a: 1 })).toBe(true);
    expect(sameContent({ a: 1 }, { a: 2 })).toBe(false);
  });
});

describe("summaries", () => {
  it("„Alle hochladen“ sums up done, kept and failed", () => {
    expect(uploadSummary([{ status: "done" }, { status: "done" }])).toBe("2 von 2 übertragen.");
    expect(uploadSummary([{ status: "done" }, { status: "kept", message: "" }, { status: "failed", message: "" }]))
      .toBe("1 von 3 übertragen · 1 bleiben auf dem Gerät (auf dem Server liegt schon ein anderer Stand – bitte im Büro melden) · 1 fehlgeschlagen – bitte erneut versuchen.");
  });
  it("nothing unsent only when no unsent draft, no queued save and no local doc is left; snapshots are counted, not unsent", () => {
    expect(deviceSummary([], [], [], []).nothingUnsent).toBe(true);
    const s = { key: "current", ...snapshot() };
    expect(deviceSummary([localRec("1", { dirty: false })], [], [], [s])).toMatchObject({ nothingUnsent: true, snapshots: 1 });
    expect(deviceSummary([localRec("1")], [], [], []).nothingUnsent).toBe(false);
    expect(deviceSummary([], [queuedDraft("b")], [], [])).toMatchObject({ nothingUnsent: false, queuedDrafts: 1, queuedOther: 0, queuedOffers: 0 });
    expect(deviceSummary([], [queuedLog("c"), queuedDraft("d", { body: {} })], [], [])).toMatchObject({ queuedDrafts: 0, queuedOther: 2 });
    expect(deviceSummary([], [], [localDoc()], [])).toMatchObject({ nothingUnsent: false, orphanDocs: 1 });
    // a copy of a queued record is that record's (shown or counted there), not counted twice
    expect(deviceSummary([], [queuedDraft("b")], [localDoc(), localDoc("draft:bu:Alt")], [])).toMatchObject({ orphanDocs: 1 });
  });
});
