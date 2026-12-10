// Kassenantrag — filing (thin I/O around the pure core): one record per deal, then the
// Antragsmappe in the deal's timeline and a task for the office. Never sends anything to the Kasse;
// never moves the deal. Each Bitrix step is non-fatal, logged, and its outcome stored.
// „Antrag neu erstellen“ (rebuildKassenantrag, owner 2026-12-04): a further version of the Mappe for a
// deal that has one — a new timeline comment and a comment on the existing task, never a second task.
// The answers (`kassenantrag`) are taken from the deal's draft (withCurrentAnswers): they may be
// corrected after the offer was sent or signed (sends/identity.ts).
// Two insured persons (owner 2026-12-04): one letter (one PDF) per person with a Pflegegrad, both in
// the same filing — one timeline comment with both PDFs, one task, one record.
// U-172 (office request 2026-12-10): the PDFs are also uploaded to the Bitrix Drive and attached to
// the task (and to the rebuild's task comment); any Drive failure → the task / comment as before.
import { insuredPersons, type InsuredPerson } from "@oc/domain";
import { Offer, SigningRequest, User } from "../../platform/models.js";
import { draftOfNumber } from "../deal-drafts/index.js";
import type { DealWrites } from "../../integrations/bitrix-deal.js";
import { driveAttachmentIds, type DriveUploads } from "../../integrations/bitrix-drive.js";
import type { PdfEngine } from "../../integrations/gotenberg.js";
import { kassenantragFacts, type KassenantragFacts } from "./facts.js";
import { MAPPE_MARGINS, mappeHtml, type EvidencePhoto } from "./letter.js";
import { combinedGaps, gapsSentence, nextBusinessDeadline, taskDescription, taskTitle, timelineComment, whereMappe, type MappeLetter } from "./office.js";
import { KassenantragFile, KassenantragRecord } from "./store.js";

export const KASSE_STAGE_ID = "C38:UC_ON3GS1";
/** deal fields with the magicplan link, in this order (plan §11.4) */
export const MAGICPLAN_FIELDS = ["UF_CRM_1789651509769", "UF_CRM_1781085449077"] as const;
export const TASK_RESPONSIBLE_DEFAULT = 248;
export const TASK_AUDITORS = [6, 2586];

export interface KassenantragDeps {
  bx: { get(method: string, params?: Record<string, unknown>): Promise<any> };
  deals: Pick<DealWrites, "addTimelineComment" | "addTask" | "addTaskComment">;
  /** the Drive folder the Mappe PDFs are uploaded to, so the office task carries them (U-172); absent → no upload, text-only as before */
  drive?: Pick<DriveUploads, "uploadFiles"> | undefined;
  /** the offer's print data (documents: getOfferRenderData) — for the work lines as the offer prints them */
  renderData: (payload: any) => Promise<{ data: any }>;
  pdf: Pick<PdfEngine, "htmlToPdf">;
  responsibleId?: number | undefined;
  companyName: string;
  log: { info?(o: object, m: string): void; warn(o: object, m: string): void; error(o: object, m: string): void };
  now?: () => Date;
}

export interface FileRequest {
  dealId: string;
  offerNumber: string;
  payload: any;
  trigger: "signing" | "stage";
  by: string;
  /** the deal as crm.deal.get answered it, when the caller read it already (stage trigger) */
  deal?: Record<string, any> | null;
  /** what each insured person typed on the signed Vollmacht / Abtretung (signedByPerson); undefined → looked up by the offer number */
  signed?: SignedByPerson | undefined;
}
export type FileResult =
  | { ok: true; already: true }
  | { ok: true; already: false; status: "filed" | "partial"; gaps: string[]; taskId: string | null; commentId: string | null };

export class KassenantragPdfError extends Error { override name = "KassenantragPdfError"; }

/** „Antrag neu erstellen“ refused or failed; `code` = the API error code, `status` = the HTTP status, nothing was changed */
export class KassenantragRebuildError extends Error {
  override name = "KassenantragRebuildError";
  constructor(readonly code: string, readonly status: number, message: string) { super(message); }
}

export type RebuildResult = {
  ok: true; version: number; previousAt: Date; commentId: string | null; gaps: string[];
  /** the office task: commented, the comment failed, or the record holds no task (nothing written) */
  taskComment: "added" | "failed" | "no-task";
  /** photos named in the answers that are no longer in the app's database (they are in an earlier Mappe) */
  photosMissing: number;
  /** the Mappe that holds those photos */
  photosIn: { version: number; at: Date } | null;
};

/** a rebuild that never reported back (crash, restart) may be taken over after this */
export const REBUILD_STALE_MS = 10 * 60 * 1000;

/** TT.MM.JJJJ in Berlin */
export const dayDe = (d: Date) => new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", day: "2-digit", month: "2-digit", year: "numeric" }).format(d);

/** the timeline comment of a rebuilt Mappe: marked as a new version, then the usual comment, then where the photos are */
export function rebuildComment(base: string, a: { version: number; previousAt: Date; photosMissing: number; photosIn: { version: number; at: Date } | null }): string {
  return [
    `Antragsmappe neu erstellt (Version ${a.version}) – ersetzt die Mappe vom ${dayDe(a.previousAt)}.`,
    base,
    ...(a.photosMissing ? [photosNote(a.photosIn)] : []),
  ].join(" ");
}
export const photosNote = (at: { version: number; at: Date } | null) =>
  !at ? "Die Fotos vom Bad sind nicht mehr im Konfigurator und fehlen in dieser Fassung."
    : at.version <= 1 ? `Die Fotos vom Bad liegen der ersten Antragsmappe vom ${dayDe(at.at)} bei.`
      : `Die Fotos vom Bad liegen der Antragsmappe vom ${dayDe(at.at)} (Version ${at.version}) bei.`;
/** the comment on the office task: where the new version is (`filesAttached`: its PDF(s) are attached to the comment) */
export function rebuildTaskComment(a: { version: number; previousAt: Date; now: Date; gaps: string[]; photosMissing: number; photosIn: { version: number; at: Date } | null; filesAttached?: boolean }): string {
  return [
    `Antragsmappe neu erstellt (Version ${a.version}) am ${dayDe(a.now)}: Die neue Fassung liegt ${whereMappe(!!a.filesAttached, "diesem Kommentar")} und ersetzt die Mappe vom ${dayDe(a.previousAt)}.`,
    `Stand: ${gapsSentence(a.gaps)}`,
    ...(a.photosMissing ? [photosNote(a.photosIn)] : []),
    "Der Antrag wurde NICHT an die Kasse gesendet.",
  ].join("\n");
}

/**
 * The answers of the step „Antrag Pflegekasse“ can be corrected after the offer was sent or signed
 * (sends/identity.ts, owner 2026-12-04) — the correction lives in the deal's draft, not in the
 * stored offer or the signing request's snapshot. The Mappe takes `kassenantrag` (and only that)
 * from the newest draft of the deal that carries the same offer number; everything else stays the
 * sent offer's. No such draft (another version, a deleted variant) → the payload as it is.
 */
export async function withCurrentAnswers(dealId: string, offerNumber: string, payload: any, log?: KassenantragDeps["log"]): Promise<any> {
  try {
    const d: any = await draftOfNumber(dealId, offerNumber);
    const ka = d?.payload?.kassenantrag;
    return ka && typeof ka === "object" ? { ...(payload ?? {}), kassenantrag: ka } : payload;
  } catch (err) {
    log?.warn({ err: msg(err), dealId }, "kassenantrag: the deal's draft could not be read — answers of the stored offer used");
    return payload;
  }
}

const msg = (e: unknown) => String((e as Error)?.message || e).slice(0, 300);
const isDuplicate = (e: unknown) => (e as { code?: number })?.code === 11000;

export const magicplanLinkOf = (deal: Record<string, any> | null | undefined): string => {
  for (const f of MAGICPLAN_FIELDS) {
    const v = deal?.[f];
    const s = (Array.isArray(v) ? v[0] : v) ?? "";
    if (String(s).trim()) return String(s).trim();
  }
  return "";
};

/** the rep: the offer's contact person (`emc2_contact`), else the user of `ansprechpartner` */
export async function signerOf(payload: any): Promise<string> {
  const kd = payload?.Kundendaten ?? {};
  const name = String(kd.emc2_contact ?? "").trim();
  if (name && !name.includes("@")) return name;
  const email = String(kd.ansprechpartner || name || "").trim().toLowerCase();
  if (!email) return "";
  const u: any = await User.findOne({ email }).lean().catch(() => null);
  return String(u?.name || [u?.firstName, u?.lastName].filter(Boolean).join(" ") || "").trim();
}

/** the fields an insured person typed on the signing form. Person 1: the signing request's prefill
 *  (the birth date typed there is carried into it, not into the offer) and the edited fields of the
 *  SIGNED Vollmacht / Abtretung; person 2: its own `_p2` documents only (the prefill is person 1's).
 *  A later document wins. */
const SIGNED_KEYS = ["geburtsdatum", "kk_versichertennr", "pflegegrad", "kk_pflegegradSeit", "kassenkundeName", "kk_krankenkasseAdresse"] as const;
const SIGNED_DOCS: Record<InsuredPerson, string[]> = { 1: ["vollmacht", "abtretung", "abtretung_ah"], 2: ["vollmacht_p2", "abtretung_p2"] };
export function signedPersonFields(sr: any, person: InsuredPerson = 1): Record<string, string> {
  const out: Record<string, string> = {};
  const put = (src: any) => { for (const k of SIGNED_KEYS) { const v = String(src?.[k] ?? "").trim(); if (v) out[k] = v; } };
  if (person === 1) put({ geburtsdatum: sr?.prefill?.geburtsdatum });
  for (const key of SIGNED_DOCS[person]) {
    const doc = (sr?.documents ?? []).find((x: any) => x?.key === key && x?.status === "signed");
    if (doc) put(doc.editedFields);
  }
  return out;
}
export type SignedByPerson = Record<InsuredPerson, Record<string, string>>;
export const signedByPerson = (sr: any): SignedByPerson => ({ 1: signedPersonFields(sr, 1), 2: signedPersonFields(sr, 2) });

/** the newest signing request of the offer with a signed document (stage trigger: the offer may have been signed online before) */
export async function signedFieldsOfOffer(offerNumber: string): Promise<SignedByPerson> {
  if (!offerNumber) return { 1: {}, 2: {} };
  const sr: any = await SigningRequest.findOne({ offerNumber, "documents.status": "signed" }).sort({ createdAt: -1 }).lean().catch(() => null);
  return sr ? signedByPerson(sr) : { 1: {}, 2: {} };
}

/** the PDF's file name: one letter → „Antragsmappe_<Angebot>.pdf“ as before; two → „…_Person1.pdf“ / „…_Person2.pdf“; a rebuild adds „_Version<n>“ */
export function mappeFileName(offerNumber: string, person: InsuredPerson, letters: number, version?: number): string {
  return `Antragsmappe_${offerNumber}${letters > 1 ? `_Person${person}` : ""}${version ? `_Version${version}` : ""}.pdf`;
}

/** the newest stored Badumbau offer of a Kassenkunde for the deal (stage trigger) */
export async function newestKasseBuOffer(dealId: string): Promise<{ offerNumber: string; payload: any } | null> {
  const q = { $or: [{ dealId }, { "payload.auftragId": dealId }, { "payload.postal.auftragId": dealId }, { "payload.dealId": dealId }, { "payload.Kundendaten.dealId": dealId }, { "payload.bitrixDealId": dealId }] };
  const rows: any[] = await Offer.find(q).sort({ createdAt: -1, updatedAt: -1 }).limit(50).lean();
  const isBu = (o: any) => String(o.offerType || o.payload?.activeOffer || "").toLowerCase() === "bu";
  const isKasse = (o: any) => String(o.payload?.Kundendaten?.payer || "").toLowerCase().includes("kasse");
  const hit = rows.find((o) => isBu(o) && isKasse(o));
  return hit ? { offerNumber: String(hit.offerNumber), payload: hit.payload } : null;
}

export function kassenantragService(d: KassenantragDeps) {
  const now = d.now ?? (() => new Date());

  /** the offer's work and material lines as the offer document prints them ([] when they cannot be read) */
  async function offerLines(payload: any, offerNumber: string): Promise<{ workLines: string[]; materialLines: string[] }> {
    try {
      const { data } = await d.renderData(payload);
      return {
        workLines: (data?.PrimaryServiceLines ?? []).map((l: any) => String(l?.ServiceLine ?? "")),
        materialLines: (data?.MaterialsLines ?? []).filter((l: any) => !l?.IsSub).map((l: any) => String(l?.MaterialLine ?? "")),
      };
    } catch (err) {
      d.log.warn({ err: msg(err), offerNumber }, "kassenantrag: offer lines could not be read — letter without work lines");
      return { workLines: [], materialLines: [] };
    }
  }

  /** the facts of every insured person who gets an Antrag (one per person with a Pflegegrad) */
  async function facts(payload: any, offerNumber: string, signed: SignedByPerson = { 1: {}, 2: {} }, signerName = ""): Promise<KassenantragFacts[]> {
    const lines = await offerLines(payload, offerNumber);
    return insuredPersons(payload?.Kundendaten).map((person) => kassenantragFacts({ payload, offerNumber, ...lines, person, signed: signed[person], signerName }));
  }

  async function photosOf(f: KassenantragFacts): Promise<EvidencePhoto[]> {
    if (!f.files.length) return [];
    const ids = f.files.map((x) => x.id).filter((id) => /^[0-9a-f]{24}$/i.test(id));
    const docs: any[] = await KassenantragFile.find({ _id: { $in: ids } }).lean();
    return ids.map((id) => docs.find((x) => String(x._id) === id)).filter(Boolean)
      .map((x) => ({ name: String(x.name), mime: String(x.mime), base64: Buffer.from(x.data.buffer ?? x.data).toString("base64") }));
  }

  /**
   * Every letter of the filing as a PDF. The photos are the bathroom's (shared answers): read once,
   * in each letter's Mappe. `photoIds` = the photos named in the answers, `photos` = how many were found.
   */
  async function buildMappen(payload: any, offerNumber: string, signed: SignedByPerson, magicplanLink: string, today: Date, version?: number) {
    const all = await facts(payload, offerNumber, signed, await signerOf(payload));
    const photos = await photosOf(all[0]!);
    const att = { photos: photos.length, plan: !!magicplanLink };
    const letters: MappeLetter[] = all.map((f) => ({ f, att }));
    const files: { filename: string; base64: string }[] = [];
    for (const { f } of letters) {
      const pdf = await d.pdf.htmlToPdf(mappeHtml(f, photos, { magicplanLink, companyName: d.companyName, today }), { margin: MAPPE_MARGINS });
      files.push({ filename: mappeFileName(offerNumber, f.person, letters.length, version), base64: pdf.toString("base64") });
    }
    const photoIds = all[0]!.files.map((x) => x.id).filter((id) => /^[0-9a-f]{24}$/i.test(id));
    return { letters, files, gaps: combinedGaps(all), photoIds, photosFound: photos.length };
  }

  /**
   * The Mappe PDF(s) into the Drive, for the task / task comment (office request 2026-12-10, U-172).
   * Never fatal: any failure → a warning and no files; the task is made as before, text only.
   */
  async function uploadMappen(files: { filename: string; base64: string }[], dealId: string): Promise<{ ids: string[]; error: string | null }> {
    if (!d.drive) return { ids: [], error: null };
    try {
      return { ids: await d.drive.uploadFiles(files), error: null };
    } catch (err) {
      const error = msg(err);
      d.log.warn({ err: error, dealId }, "kassenantrag: Drive upload of the Antragsmappe failed — task without attachment");
      return { ids: [], error };
    }
  }

  /**
   * A Bitrix write with the uploaded files, falling back to the same write without them when Bitrix
   * refuses it (e.g. the files are not accessible): the Drive never costs the task or the comment.
   * Only a clear refusal is retried — after a timeout the first write may exist, a second would double it.
   */
  async function withFilesOrPlain<T>(ids: string[], dealId: string, write: (ids: string[]) => Promise<T>): Promise<{ result: T; ids: string[]; error: string | null }> {
    if (!ids.length) return { result: await write([]), ids, error: null };
    try {
      return { result: await write(ids), ids, error: null };
    } catch (err) {
      if ((err as { kind?: string })?.kind !== "refused") throw err;
      const error = msg(err);
      d.log.warn({ err: error, dealId }, "kassenantrag: Bitrix refused the attached Antragsmappe — written without attachment");
      return { result: await write([]), ids: [], error };
    }
  }

  async function fileKassenantrag(r: FileRequest): Promise<FileResult> {
    try {
      await KassenantragRecord.create({ _id: r.dealId, dealId: r.dealId, offerNumber: r.offerNumber, trigger: r.trigger, status: "running", createdAt: now(), by: r.by });
    } catch (err) {
      if (isDuplicate(err)) return { ok: true, already: true };
      throw err;
    }
    let deal = r.deal;
    if (deal === undefined) {
      try { deal = (await d.bx.get("crm.deal.get", { id: Number(r.dealId) }))?.result ?? null; }
      catch (err) { d.log.warn({ err: msg(err), dealId: r.dealId }, "kassenantrag: deal read failed — magicplan link unknown"); deal = null; }
    }
    const magicplanLink = magicplanLinkOf(deal);
    let m: Awaited<ReturnType<typeof buildMappen>>;
    try {
      const signed = r.signed ?? await signedFieldsOfOffer(r.offerNumber);
      const payload = await withCurrentAnswers(r.dealId, r.offerNumber, r.payload, d.log);
      m = await buildMappen(payload, r.offerNumber, signed, magicplanLink, now());
    } catch (err) {
      // release the claim: a later trigger may try again
      await KassenantragRecord.deleteOne({ _id: r.dealId }).catch(() => {});
      d.log.error({ err: msg(err), dealId: r.dealId }, "kassenantrag: building the Antragsmappe failed — claim released");
      throw new KassenantragPdfError(msg(err));
    }
    const out = { commentId: null as string | null, taskId: null as string | null, commentError: null as string | null, taskError: null as string | null };
    try {
      const c = await d.deals.addTimelineComment({
        entityType: "deal", entityId: r.dealId, comment: timelineComment(m.letters), attachments: m.files,
      });
      out.commentId = c?.result != null ? String(c.result) : null;
    } catch (err) {
      out.commentError = msg(err);
      d.log.warn({ err: out.commentError, dealId: r.dealId }, "kassenantrag: timeline comment failed");
    }
    // the timeline comment above keeps its PDF (the photo rule below depends on it); the task gets a copy
    const up = await uploadMappen(m.files, r.dealId);
    const taskFiles = { taskFiles: [] as string[], taskFilesError: up.error };
    try {
      const t = await withFilesOrPlain(up.ids, r.dealId, (ids) => d.deals.addTask({
        TITLE: taskTitle(m.letters.map((l) => l.f)),
        DESCRIPTION: taskDescription(m.letters, { trigger: r.trigger, magicplanLink, companyName: d.companyName, filesAttached: ids.length > 0 }),
        RESPONSIBLE_ID: d.responsibleId ?? TASK_RESPONSIBLE_DEFAULT,
        AUDITORS: TASK_AUDITORS,
        UF_CRM_TASK: [`D_${r.dealId}`],
        DEADLINE: nextBusinessDeadline(now()),
        ...(ids.length ? { UF_TASK_WEBDAV_FILES: driveAttachmentIds(ids) } : {}),
      }));
      Object.assign(taskFiles, { taskFiles: t.ids, taskFilesError: t.error ?? up.error });
      const id = t.result?.result?.task?.id;
      out.taskId = id != null ? String(id) : null;
    } catch (err) {
      out.taskError = msg(err);
      d.log.warn({ err: out.taskError, dealId: r.dealId }, "kassenantrag: office task failed");
    }
    // Owner 2026-11-30: once the Antragsmappe is in the deal, its photos leave the app's database
    // (the PDF in Bitrix holds them; pictures of a customer's home are not kept in two places).
    // Only after the comment with the PDF was stored — otherwise the photos exist nowhere else.
    let photosDeleted = 0;
    if (!out.commentError) {
      const ids = m.photoIds;
      if (ids.length) {
        try { photosDeleted = (await KassenantragFile.deleteMany({ _id: { $in: ids } })).deletedCount ?? 0; }
        catch (err) { d.log.warn({ err: msg(err), dealId: r.dealId }, "kassenantrag: photos could not be deleted after filing"); }
      }
    }
    const status = out.commentError || out.taskError ? "partial" : "filed";
    await KassenantragRecord.updateOne({ _id: r.dealId }, { $set: { status, gaps: m.gaps, ...out, ...taskFiles, photosDeleted, finishedAt: now(), ...(photosDeleted ? { photosVersion: 1, photosFiledAt: now() } : {}) } })
      .catch((err) => d.log.error({ err: msg(err), dealId: r.dealId }, "kassenantrag: record update failed"));
    return { ok: true, already: false, status, gaps: m.gaps, taskId: out.taskId, commentId: out.commentId };
  }

  /** Does a Mappe exist for the deal? (the step „Antrag Pflegekasse“ shows „Antrag neu erstellen“ then) */
  async function status(dealId: string) {
    const rec: any = await KassenantragRecord.findById(dealId).lean();
    if (!rec) return { filed: false as const };
    return {
      filed: true as const, status: String(rec.status), createdAt: rec.finishedAt ?? rec.createdAt, version: Number(rec.version) || 1,
      rebuiltAt: rec.rebuiltAt ?? null, busy: rec.status === "running" || isFresh(rec.rebuildingSince),
    };
  }
  const isFresh = (since: unknown) => !!since && now().getTime() - new Date(since as Date).getTime() <= REBUILD_STALE_MS;

  /**
   * „Antrag neu erstellen“ (owner 2026-12-04): the Mappe again, from the current answers, after a
   * correction. Only when the deal has a Mappe (the first one is made by the triggers). A NEW timeline
   * comment marked as the next version; NO second task — the existing one gets a comment (no task id
   * stored → nothing, the result says so). One rebuild at a time per deal (claim on the record).
   * Anything that fails before the comment is in the deal leaves the record as it was. Never sends
   * anything to the Kasse or the customer; never moves the deal.
   */
  async function rebuildKassenantrag(r: { dealId: string; offerNumber?: string | undefined; by: string }): Promise<RebuildResult> {
    const rec: any = await KassenantragRecord.findById(r.dealId).lean();
    if (!rec) throw new KassenantragRebuildError("KASSENANTRAG_NOT_FILED", 409, "Für diesen Auftrag gibt es noch keine Antragsmappe. Die erste Mappe wird automatisch erstellt – nach der Unterschrift oder wenn der Auftrag in „[VI] Antrag an Kasse stellen“ steht.");
    const started = now();
    const claimed: any = await KassenantragRecord.findOneAndUpdate(
      { _id: r.dealId, status: { $ne: "running" }, $or: [{ rebuildingSince: null }, { rebuildingSince: { $lt: new Date(started.getTime() - REBUILD_STALE_MS) } }] },
      { $set: { rebuildingSince: started } }, { new: false },
    ).lean();
    if (!claimed) throw new KassenantragRebuildError("KASSENANTRAG_BUSY", 409, "Die Antragsmappe wird gerade erstellt. Bitte versuchen Sie es in einer Minute erneut.");
    const release = () => KassenantragRecord.updateOne({ _id: r.dealId, rebuildingSince: started }, { $set: { rebuildingSince: null } }).catch(() => {});
    try {
      const offerNumber = String(r.offerNumber || claimed.offerNumber || "").trim();
      // the offer the Mappe is built from: the stored (sent / signed) offer under that number, which
      // must belong to this deal — the Mappe's own offer, or an offer a draft of the deal carries
      const draft: any = offerNumber && offerNumber !== claimed.offerNumber ? await draftOfNumber(r.dealId, offerNumber) : null;
      const ours = offerNumber === claimed.offerNumber || !!draft;
      const stored: any = ours ? await Offer.findOne({ offerNumber }, { payload: 1, offerType: 1 }).lean() : null;
      const isBuKasse = (o: any) => String(o?.offerType || o?.payload?.activeOffer || "").toLowerCase() === "bu" && String(o?.payload?.Kundendaten?.payer || "").toLowerCase().includes("kasse");
      if (!stored?.payload || !isBuKasse(stored)) {
        throw new KassenantragRebuildError("KASSENANTRAG_NO_OFFER", 409, `Zum Angebot ${offerNumber || "(ohne Nummer)"} ist kein gespeichertes Badumbau-Angebot eines Kassenkunden in diesem Auftrag. Die Antragsmappe beruht auf dem versendeten oder unterschriebenen Angebot.`);
      }
      const version = (Number(claimed.version) || 1) + 1;
      const previousAt: Date = claimed.rebuiltAt ?? claimed.finishedAt ?? claimed.createdAt ?? started;
      let deal: any = null;
      try { deal = (await d.bx.get("crm.deal.get", { id: Number(r.dealId) }))?.result ?? null; }
      catch (err) { d.log.warn({ err: msg(err), dealId: r.dealId }, "kassenantrag: deal read failed — magicplan link unknown"); }
      const magicplanLink = magicplanLinkOf(deal);
      let m: Awaited<ReturnType<typeof buildMappen>>;
      try {
        const payload = await withCurrentAnswers(r.dealId, offerNumber, stored.payload, d.log);
        m = await buildMappen(payload, offerNumber, await signedFieldsOfOffer(offerNumber), magicplanLink, started, version);
      } catch (err) {
        d.log.error({ err: msg(err), dealId: r.dealId }, "kassenantrag: rebuilding the Antragsmappe failed — nothing changed");
        throw new KassenantragPdfError(msg(err));
      }
      const photosMissing = m.photoIds.length - m.photosFound;
      const photosIn = claimed.photosVersion ? { version: Number(claimed.photosVersion), at: claimed.photosFiledAt ?? previousAt } : claimed.photosDeleted ? { version: 1, at: claimed.finishedAt ?? claimed.createdAt } : null;
      let commentId: string | null;
      try {
        const c = await d.deals.addTimelineComment({
          entityType: "deal", entityId: r.dealId, comment: rebuildComment(timelineComment(m.letters), { version, previousAt, photosMissing, photosIn }), attachments: m.files,
        });
        commentId = c?.result != null ? String(c.result) : null;
      } catch (err) {
        d.log.warn({ err: msg(err), dealId: r.dealId }, "kassenantrag: timeline comment of the rebuilt Mappe failed — nothing changed");
        throw new KassenantragRebuildError("KASSENANTRAG_COMMENT_FAILED", 502, "Die neue Antragsmappe konnte nicht im Auftrag abgelegt werden. Es hat sich nichts geändert – bitte versuchen Sie es später erneut.");
      }
      // the photos that are in this Mappe now leave the app's database (the rule of the first filing)
      const included = m.photosFound ? m.photoIds : [];
      let photosDeleted = 0;
      if (included.length) {
        try { photosDeleted = (await KassenantragFile.deleteMany({ _id: { $in: included } })).deletedCount ?? 0; }
        catch (err) { d.log.warn({ err: msg(err), dealId: r.dealId }, "kassenantrag: photos could not be deleted after the rebuild"); }
      }
      let taskComment: RebuildResult["taskComment"] = "no-task", taskCommentError: string | null = null;
      let taskFiles: string[] = [], taskFilesError: string | null = null;
      if (claimed.taskId) {
        const up = await uploadMappen(m.files, r.dealId);
        taskFilesError = up.error;
        try {
          const c = await withFilesOrPlain(up.ids, r.dealId, (ids) => d.deals.addTaskComment(claimed.taskId,
            rebuildTaskComment({ version, previousAt, now: started, gaps: m.gaps, photosMissing, photosIn, filesAttached: ids.length > 0 }), ids));
          taskFiles = c.ids; taskFilesError = c.error ?? up.error;
          taskComment = "added";
        } catch (err) {
          taskComment = "failed"; taskCommentError = msg(err);
          d.log.warn({ err: taskCommentError, dealId: r.dealId }, "kassenantrag: comment on the office task failed");
        }
      }
      await KassenantragRecord.updateOne({ _id: r.dealId }, {
        $set: { version, rebuiltAt: started, rebuildingSince: null, gaps: m.gaps, ...(photosDeleted ? { photosVersion: version, photosFiledAt: started } : {}) },
        $push: { rebuilds: { version, at: started, by: r.by, offerNumber, commentId, taskComment, taskCommentError, taskFiles, taskFilesError, photosMissing, photosDeleted, gaps: m.gaps } },
      }).catch((err) => d.log.error({ err: msg(err), dealId: r.dealId }, "kassenantrag: record update after the rebuild failed"));
      return { ok: true, version, previousAt, commentId, gaps: m.gaps, taskComment, photosMissing, photosIn: photosMissing ? photosIn : null };
    } finally {
      await release(); // no-op after the success update (rebuildingSince is null then)
    }
  }

  /** trigger (a): a completed signing request — only Badumbau, Kassenkunde, with the Abtretung, on a deal */
  async function onSigningCompleted(sr: any): Promise<FileResult | null> {
    if (!signingQualifies(sr)) return null;
    const payload = sr.payloadSnapshot || {};
    return fileKassenantrag({
      dealId: String(sr.bitrixEntityId), offerNumber: String(sr.offerNumber || payload.offerNumber || ""), payload, trigger: "signing", signed: signedByPerson(sr),
      by: String(payload?.Kundendaten?.ansprechpartner || "signing"),
    });
  }

  return { fileKassenantrag, onSigningCompleted, facts, status, rebuildKassenantrag };
}
export type KassenantragService = ReturnType<typeof kassenantragService>;

export function signingQualifies(sr: any): boolean {
  const type = String(sr?.offerType || sr?.payloadSnapshot?.activeOffer || "").toLowerCase();
  return type === "bu" && sr?.customerType === "KASSE" && sr?.bitrixEntityType === "deal" && /^\d+$/.test(String(sr?.bitrixEntityId || "")) &&
    (sr?.documents ?? []).some((x: any) => x?.key === "abtretung");
}
