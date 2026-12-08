// Offer photos → the Bitrix deal. Called right after a successful send (web Senden.tsx / Post.tsx,
// versand/handlauf-send.ts) with the offer as it went out; a failure never undoes the send:
//  - which photos: the offer's references (`hlFotos`), only those not filed yet that still hold the photo
//  - which deal: the offer's deal number (`auftragId`, else `mail.auftragId`); none (a draft "t-…"
//    without a deal) → nothing is filed, no error
//  - ONE timeline comment „Fotos Treppe / Handlauf (Konfigurator)“ with every photo attached; Bitrix
//    only, never to the customer
//  - after the comment succeeded: `filedAt`, the full photo is deleted, the thumbnail stays. A failed
//    comment changes nothing (the next send tries again)
//  - a claim (`filingSince`, 10 minutes) keeps two sends at the same time from filing a photo twice
import mongoose from "mongoose";
import type { DealWrites } from "../../integrations/bitrix-deal.js";
import { OfferPhoto } from "./store.js";

export const PHOTOS_COMMENT = "Fotos Treppe / Handlauf (Konfigurator)";
const CLAIM_MS = 10 * 60_000;

export class OfferPhotosFileError extends Error {}

export interface FilingDeps { deals: Pick<DealWrites, "addTimelineComment">; now?: () => Date }
type Fields = Record<string, any>;
const str = (v: unknown) => (v == null ? "" : String(v).trim());

/** the deal number of an offer ("" = none) */
export function dealOf(offer: Fields): string {
  const d = str(offer?.auftragId) || str(offer?.mail?.auftragId);
  return /^\d{1,12}$/.test(d) ? d : "";
}
/** the photo ids the offer references (valid ids only, each once) */
export function photoIdsOf(offer: Fields): string[] {
  const list = Array.isArray(offer?.hlFotos) ? offer.hlFotos : [];
  return [...new Set(list.map((f: any) => str(f?.id)).filter((id: string) => /^[0-9a-f]{24}$/i.test(id) && mongoose.isValidObjectId(id)))] as string[];
}
/** the name in the deal: numbered, so two „IMG_0001.jpg“ stay apart */
export const filedName = (i: number, name: string) => `Treppe_${String(i + 1).padStart(2, "0")}_${name.replace(/[^\w.\-äöüÄÖÜß ]+/g, "_")}`;

export async function filePhotosToDeal(offer: Fields, d: FilingDeps): Promise<{ filed: number; skipped?: string }> {
  const now = d.now ?? (() => new Date());
  const dealId = dealOf(offer), ids = photoIdsOf(offer);
  if (!ids.length) return { filed: 0, skipped: "no-photos" };
  if (!dealId) return { filed: 0, skipped: "no-deal" };
  const stamp = now();
  await OfferPhoto.updateMany(
    { _id: { $in: ids }, filedAt: null, data: { $exists: true }, $or: [{ filingSince: null }, { filingSince: { $lt: new Date(stamp.getTime() - CLAIM_MS) } }] },
    { $set: { filingSince: stamp } },
  );
  const docs: any[] = await OfferPhoto.find({ _id: { $in: ids }, filingSince: stamp }).sort({ createdAt: 1 }).lean();
  if (!docs.length) return { filed: 0, skipped: "nothing-new" };
  const mine = { _id: { $in: docs.map((x) => x._id) }, filingSince: stamp };
  try {
    await d.deals.addTimelineComment({
      entityType: "deal", entityId: dealId,
      comment: `${PHOTOS_COMMENT}${offer?.offerNumber ? `\nAngebot ${str(offer.offerNumber)}` : ""}`,
      attachments: docs.map((x, i) => ({ filename: filedName(i, x.name), base64: Buffer.from(x.data.buffer ?? x.data).toString("base64") })),
    });
  } catch (err) {
    await OfferPhoto.updateMany(mine, { $set: { filingSince: null } }).catch(() => {});
    throw new OfferPhotosFileError((err as Error)?.message || String(err));
  }
  await OfferPhoto.updateMany(mine, { $set: { filedAt: now(), filedDeal: dealId, filingSince: null }, $unset: { data: 1 } });
  return { filed: docs.length };
}
