// Read log of the accounting API (ADR 047) — the only thing this module writes.
// One row per request: who (the key's name, never the key), when, which route, which offer number
// or deal, the result code. A failed write is logged as a warning and never fails the request
// (with DB_READONLY nothing is recorded).
import mongoose, { Schema } from "mongoose";

export const AccountingRead = (mongoose.models.AccountingRead as mongoose.Model<any>) ?? mongoose.model("AccountingRead", new Schema({
  at: { type: Date, required: true },
  /** "ACCOUNTING_API_KEY" when the key was accepted, "" otherwise */
  who: { type: String, default: "" },
  method: { type: String, default: "GET" },
  /** the route pattern, e.g. /api/accounting/v1/offers/:offerNumber */
  route: { type: String, default: "" },
  offerNumber: { type: String, default: "" },
  dealId: { type: String, default: "" },
  status: { type: Number, default: 0 },
  /** "ok" or the error code */
  result: { type: String, default: "" },
}, { collection: "accounting_reads", versionKey: false }));

export interface ReadRow { who: string; method: string; route: string; offerNumber: string; dealId: string; status: number; result: string }

export async function logRead(row: ReadRow, log: { warn(o: object, m: string): void }) {
  try { await AccountingRead.create({ ...row, at: new Date() }); }
  catch (e) { log.warn({ err: (e as Error)?.message || String(e) }, "accounting read log not written"); }
}
