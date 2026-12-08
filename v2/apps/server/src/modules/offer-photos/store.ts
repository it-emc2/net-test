// Offer photos — a v2-only collection (the legacy schemas stay as they are, like kassenantrag_files):
//  - offer_photos: one document per photo — the photo (`data`) and the browser's thumbnail (`thumb`),
//    per offer key (deal number or "t-…" draft key) and scope ("hl": the stairs of a Handlauf offer)
//  - after the photo went to the Bitrix deal (`filedAt`), `data` is removed; `thumb` stays so the
//    offer still shows the photo when it is opened again (Bitrix files cannot be read back)
import mongoose, { Schema } from "mongoose";

const model = <T>(name: string, schema: Schema<T>) => (mongoose.models[name] as mongoose.Model<T>) ?? mongoose.model<T>(name, schema);

export const OfferPhoto = model("OfferPhoto", new Schema({
  key: { type: String, required: true },
  scope: { type: String, required: true },
  name: { type: String, required: true },
  mime: { type: String, required: true },
  size: { type: Number, required: true },
  /** the photo; absent once it is in the Bitrix deal */
  data: { type: Buffer, default: undefined },
  /** JPEG, longest side 400 px; absent when the browser could not make one */
  thumb: { type: Buffer, default: undefined },
  by: { type: String, default: "" },
  createdAt: { type: Date, default: Date.now },
  /** a running filing (the claim: set atomically, so two sends do not file a photo twice) */
  filingSince: { type: Date, default: null },
  filedAt: { type: Date, default: null },
  /** the deal the photo was filed in */
  filedDeal: { type: String, default: null },
}, { collection: "offer_photos", versionKey: false }));
