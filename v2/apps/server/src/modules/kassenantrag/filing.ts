// Kassenantrag — filing (thin I/O around the pure core): one record per deal, then the
// Antragsmappe in the deal's timeline and a task for the office. Never sends anything to the Kasse;
// never moves the deal. Each Bitrix step is non-fatal, logged, and its outcome stored.
import { Offer, SigningRequest, User } from "../../platform/models.js";
import type { DealWrites } from "../../integrations/bitrix-deal.js";
import type { PdfEngine } from "../../integrations/gotenberg.js";
import { kassenantragFacts, nextBusinessDeadline, taskDescription, taskTitle, timelineComment, type KassenantragFacts } from "./facts.js";
import { MAPPE_MARGINS, mappeHtml, type EvidencePhoto } from "./letter.js";
import { KassenantragFile, KassenantragRecord } from "./store.js";

export const KASSE_STAGE_ID = "C38:UC_ON3GS1";
/** deal fields with the magicplan link, in this order (plan §11.4) */
export const MAGICPLAN_FIELDS = ["UF_CRM_1789651509769", "UF_CRM_1781085449077"] as const;
export const TASK_RESPONSIBLE_DEFAULT = 248;
export const TASK_AUDITORS = [6, 2586];

export interface KassenantragDeps {
  bx: { get(method: string, params?: Record<string, unknown>): Promise<any> };
  deals: Pick<DealWrites, "addTimelineComment" | "addTask">;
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
  /** what person 1 typed on the signed Vollmacht / Abtretung (signedPersonFields); undefined → looked up by the offer number */
  signed?: Record<string, string> | undefined;
}
export type FileResult =
  | { ok: true; already: true }
  | { ok: true; already: false; status: "filed" | "partial"; gaps: string[]; taskId: string | null; commentId: string | null };

export class KassenantragPdfError extends Error { override name = "KassenantragPdfError"; }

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

/** the fields the insured person (person 1) typed on the signing form: the signing request's prefill
 *  (the birth date typed there is carried into it, not into the offer) and the edited fields of the
 *  SIGNED Vollmacht / Abtretung (not the `_p2` documents of person 2); a later document wins. */
const SIGNED_KEYS = ["geburtsdatum", "kk_versichertennr", "pflegegrad", "kk_pflegegradSeit", "kassenkundeName", "kk_krankenkasseAdresse"] as const;
export function signedPersonFields(sr: any): Record<string, string> {
  const out: Record<string, string> = {};
  const put = (src: any) => { for (const k of SIGNED_KEYS) { const v = String(src?.[k] ?? "").trim(); if (v) out[k] = v; } };
  put({ geburtsdatum: sr?.prefill?.geburtsdatum });
  for (const key of ["vollmacht", "abtretung", "abtretung_ah"]) {
    const doc = (sr?.documents ?? []).find((x: any) => x?.key === key && x?.status === "signed");
    if (doc) put(doc.editedFields);
  }
  return out;
}

/** the newest signing request of the offer with a signed document (stage trigger: the offer may have been signed online before) */
export async function signedFieldsOfOffer(offerNumber: string): Promise<Record<string, string>> {
  if (!offerNumber) return {};
  const sr: any = await SigningRequest.findOne({ offerNumber, "documents.status": "signed" }).sort({ createdAt: -1 }).lean().catch(() => null);
  return sr ? signedPersonFields(sr) : {};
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

  async function facts(payload: any, offerNumber: string, signed?: Record<string, string>): Promise<KassenantragFacts> {
    let workLines: string[] = [], materialLines: string[] = [];
    try {
      const { data } = await d.renderData(payload);
      workLines = (data?.PrimaryServiceLines ?? []).map((l: any) => String(l?.ServiceLine ?? ""));
      materialLines = (data?.MaterialsLines ?? []).filter((l: any) => !l?.IsSub).map((l: any) => String(l?.MaterialLine ?? ""));
    } catch (err) {
      d.log.warn({ err: msg(err), offerNumber }, "kassenantrag: offer lines could not be read — letter without work lines");
    }
    return kassenantragFacts({ payload, offerNumber, workLines, materialLines, signed });
  }

  async function photosOf(f: KassenantragFacts): Promise<EvidencePhoto[]> {
    if (!f.files.length) return [];
    const ids = f.files.map((x) => x.id).filter((id) => /^[0-9a-f]{24}$/i.test(id));
    const docs: any[] = await KassenantragFile.find({ _id: { $in: ids } }).lean();
    return ids.map((id) => docs.find((x) => String(x._id) === id)).filter(Boolean)
      .map((x) => ({ name: String(x.name), mime: String(x.mime), base64: Buffer.from(x.data.buffer ?? x.data).toString("base64") }));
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
    let f: KassenantragFacts, pdf: Buffer, signerName: string;
    try {
      const signed = r.signed ?? await signedFieldsOfOffer(r.offerNumber);
      f = await facts(r.payload, r.offerNumber, signed);
      signerName = await signerOf(r.payload);
      const html = mappeHtml(f, await photosOf(f), { magicplanLink, signerName, companyName: d.companyName, today: now() });
      pdf = await d.pdf.htmlToPdf(html, { margin: MAPPE_MARGINS });
    } catch (err) {
      // release the claim: a later trigger may try again
      await KassenantragRecord.deleteOne({ _id: r.dealId }).catch(() => {});
      d.log.error({ err: msg(err), dealId: r.dealId }, "kassenantrag: building the Antragsmappe failed — claim released");
      throw new KassenantragPdfError(msg(err));
    }
    const out = { commentId: null as string | null, taskId: null as string | null, commentError: null as string | null, taskError: null as string | null };
    try {
      const c = await d.deals.addTimelineComment({
        entityType: "deal", entityId: r.dealId, comment: timelineComment(f),
        attachments: [{ filename: `Antragsmappe_${r.offerNumber}.pdf`, base64: pdf.toString("base64") }],
      });
      out.commentId = c?.result != null ? String(c.result) : null;
    } catch (err) {
      out.commentError = msg(err);
      d.log.warn({ err: out.commentError, dealId: r.dealId }, "kassenantrag: timeline comment failed");
    }
    try {
      const t = await d.deals.addTask({
        TITLE: taskTitle(f),
        DESCRIPTION: taskDescription(f, { trigger: r.trigger, magicplanLink, signerName, companyName: d.companyName }),
        RESPONSIBLE_ID: d.responsibleId ?? TASK_RESPONSIBLE_DEFAULT,
        AUDITORS: TASK_AUDITORS,
        UF_CRM_TASK: [`D_${r.dealId}`],
        DEADLINE: nextBusinessDeadline(now()),
      });
      const id = t?.result?.task?.id;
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
      const ids = f.files.map((x) => x.id).filter((id) => /^[0-9a-f]{24}$/i.test(id));
      if (ids.length) {
        try { photosDeleted = (await KassenantragFile.deleteMany({ _id: { $in: ids } })).deletedCount ?? 0; }
        catch (err) { d.log.warn({ err: msg(err), dealId: r.dealId }, "kassenantrag: photos could not be deleted after filing"); }
      }
    }
    const status = out.commentError || out.taskError ? "partial" : "filed";
    await KassenantragRecord.updateOne({ _id: r.dealId }, { $set: { status, gaps: f.gaps, ...out, photosDeleted, finishedAt: now() } })
      .catch((err) => d.log.error({ err: msg(err), dealId: r.dealId }, "kassenantrag: record update failed"));
    return { ok: true, already: false, status, gaps: f.gaps, taskId: out.taskId, commentId: out.commentId };
  }

  /** trigger (a): a completed signing request — only Badumbau, Kassenkunde, with the Abtretung, on a deal */
  async function onSigningCompleted(sr: any): Promise<FileResult | null> {
    if (!signingQualifies(sr)) return null;
    const payload = sr.payloadSnapshot || {};
    return fileKassenantrag({
      dealId: String(sr.bitrixEntityId), offerNumber: String(sr.offerNumber || payload.offerNumber || ""), payload, trigger: "signing", signed: signedPersonFields(sr),
      by: String(payload?.Kundendaten?.ansprechpartner || "signing"),
    });
  }

  return { fileKassenantrag, onSigningCompleted, facts };
}
export type KassenantragService = ReturnType<typeof kassenantragService>;

export function signingQualifies(sr: any): boolean {
  const type = String(sr?.offerType || sr?.payloadSnapshot?.activeOffer || "").toLowerCase();
  return type === "bu" && sr?.customerType === "KASSE" && sr?.bitrixEntityType === "deal" && /^\d+$/.test(String(sr?.bitrixEntityId || "")) &&
    (sr?.documents ?? []).some((x: any) => x?.key === "abtretung");
}
