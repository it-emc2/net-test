// Which offer numbers an offer replaces / is replaced by. A link is given only where the app
// RECORDED it: send records that name their variant (`variantId`, sends since ADR 027 A) — all
// numbers sent for the same deal and variant, ordered by their first send — plus the variant's
// current number (a newer version not sent yet). Send records without a variant (before ADR 027 A)
// or an offer without a deal give no links: then `replaces` is empty, `replaced_by` null and
// `notes` says why. Numbers are never linked by content, customer or date guesses.
import { listVariants } from "../deal-drafts/index.js";
import { OfferSend } from "../sends/index.js";

const str = (v: unknown) => String(v ?? "").trim();

export interface Lineage { variantId: string | null; variantName: string | null; replaces: string[]; replacedBy: string | null; newer: string[]; notes: string[] }

export async function lineageOf(offerNumber: string, dealId: string, variantId: string): Promise<Lineage> {
  const none = (note: string): Lineage => ({ variantId: variantId || null, variantName: null, replaces: [], replacedBy: null, newer: [], notes: [note] });
  if (!dealId) return none("no deal recorded for this offer: other versions cannot be linked");
  if (!variantId) return none("the send record names no variant (sent before variants existed): other versions cannot be linked reliably");
  const rows: any[] = await OfferSend.find({ dealId, variantId, status: "done" }, { offerNumber: 1, startedAt: 1 }).sort({ startedAt: 1 }).lean();
  const firstSeen = new Map<string, number>();
  for (const r of rows) if (str(r.offerNumber) && !firstSeen.has(str(r.offerNumber))) firstSeen.set(str(r.offerNumber), +new Date(r.startedAt));
  let variantName: string | null = null;
  const notes: string[] = [];
  try {
    const v = (await listVariants(dealId)).variants.find((x) => x.variantId === variantId);
    if (v) {
      variantName = v.name;
      // the variant's current number, not sent yet: the newest version
      if (str(v.offerNumber) && !firstSeen.has(str(v.offerNumber))) firstSeen.set(str(v.offerNumber), Number.POSITIVE_INFINITY);
    } else notes.push("the variant is no longer in the deal's drafts; links come from send records only");
  } catch { notes.push("the deal's drafts could not be read; links come from send records only"); }
  const ordered = [...firstSeen.entries()].sort((a, b) => a[1] - b[1]).map(([n]) => n);
  const i = ordered.indexOf(offerNumber);
  if (i < 0) return { variantId, variantName, replaces: [], replacedBy: null, newer: [], notes: [...notes, "this number is not among the variant's recorded numbers"] };
  return { variantId, variantName, replaces: ordered.slice(0, i).reverse(), replacedBy: ordered[i + 1] ?? null, newer: ordered.slice(i + 1), notes };
}
