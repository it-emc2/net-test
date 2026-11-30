// Kassenantrag — v2-only collections (the legacy schemas stay as they are, like offer_origins):
//  - kassenantrag_files: the photos of the bath, per offer key (deal number or "t-…" draft key)
//  - kassenantraege: ONE record per deal; `_id` = the deal number, so the claim is unique without
//    an index build (autoIndex is off, db.ts) — a second insert fails with a duplicate key.
// The chip lists live in the app's configuration (`appconfigs`, key KASSENANTRAG_CHIPS), outside
// CONFIG_SCHEMA (that copy must equal the legacy schema): no admin settings page lists it.
import mongoose, { Schema } from "mongoose";

const model = <T>(name: string, schema: Schema<T>) => (mongoose.models[name] as mongoose.Model<T>) ?? mongoose.model<T>(name, schema);

export const KassenantragFile = model("KassenantragFile", new Schema({
  key: { type: String, required: true },
  name: { type: String, required: true },
  mime: { type: String, required: true },
  size: { type: Number, required: true },
  data: { type: Buffer, required: true },
  by: { type: String, default: "" },
  createdAt: { type: Date, default: Date.now },
}, { collection: "kassenantrag_files", versionKey: false }));

export const KassenantragRecord = model("KassenantragRecord", new Schema({
  _id: { type: String },
  dealId: { type: String, required: true },
  offerNumber: { type: String, default: "" },
  trigger: { type: String, enum: ["signing", "stage"], required: true },
  /** running → filed (comment and task made) | partial (one of them failed) */
  status: { type: String, default: "running" },
  gaps: { type: [String], default: [] },
  taskId: { type: String, default: null },
  commentId: { type: String, default: null },
  commentError: { type: String, default: null },
  taskError: { type: String, default: null },
  createdAt: { type: Date, default: Date.now },
  /** photos removed from kassenantrag_files after the Mappe was stored in the deal */
  photosDeleted: { type: Number, default: 0 },
  finishedAt: { type: Date, default: null },
  by: { type: String, default: "" },
}, { collection: "kassenantraege", versionKey: false }));

export const CHIPS_CONFIG_KEY = "KASSENANTRAG_CHIPS";
