// U-173: the ONE decision of the Hauptmenü for a deal that may have an offer (open-rules.ts),
// table-driven: every row of the owner's table plus several variants, sent A + type B, signed.
import type { DealVariant } from "@oc/api-contract";
import { describe, expect, it } from "vitest";
import { OPEN_TEXT, decideOpen, lastOpened, sentOnDeal, variantPath, type OpenVariant } from "../src/features/home/open-rules.js";

type V = Pick<DealVariant, "variantId" | "offerType" | "status" | "isDefault" | "updatedAt">;
const v = (variantId: string, offerType: string, status: DealVariant["status"] = "draft", isDefault = false, updatedAt = "2026-12-01T09:00:00.000Z"): V =>
  ({ variantId, offerType, status, isDefault, updatedAt });
/** the decision as a short string: kind + variant / type + source */
const short = (d: ReturnType<typeof decideOpen<OpenVariant>>): string =>
  d.kind === "new" ? "new" : d.kind === "open" ? `open ${d.variant.variantId}` : d.kind === "as-before" ? `as-before from ${d.from.variantId}` : `${d.kind} ${d.type} from ${d.from.variantId}`;

const CASES: [string, V[], string | null, string][] = [
  ["no offer on the deal, a type picked → new offer", [], "bu", "new"],
  ["no offer on the deal, „Öffnen“ without a type → new offer (as before)", [], null, "new"],
  ["an offer of the picked type → opens directly", [v("v1", "bu", "draft", true)], "bu", "open v1"],
  ["several variants of the picked type → the one opened last", [v("v1", "bu"), v("v-000000000002", "bu", "draft", true), v("v-000000000003", "bu", "draft", false, "2026-12-09T09:00:00.000Z")], "bu", "open v-000000000002"],
  ["several of the type, the one opened last is of another type → the newest of the type", [v("v1", "bu", "draft", false, "2026-12-01T09:00:00.000Z"), v("v-000000000002", "bu", "draft", false, "2026-12-05T09:00:00.000Z"), v("v-000000000003", "bwt", "draft", true)], "bu", "open v-000000000002"],
  ["the offer of the picked type is sent → opens it (locked as always), nothing new", [v("v1", "bu", "sent", true)], "bu", "open v1"],
  ["the offer of the picked type is signed → opens it, nothing new", [v("v1", "bu", "signed", true)], "bu", "open v1"],
  ["type A as a draft, type B picked, nothing sent → a new variant of B on this deal", [v("v1", "bu", "draft", true)], "bwt", "switch bwt from v1"],
  ["two drafts of A, B picked, nothing sent → new variant of B from the one opened last", [v("v1", "bu"), v("v-000000000002", "bu", "draft", true)], "ah", "switch ah from v-000000000002"],
  ["type A sent, type B picked → a new deal (confirmation)", [v("v1", "bu", "sent", true)], "bwt", "new-deal bwt from v1"],
  ["type A signed, type B picked → a new deal (confirmation)", [v("v1", "bu", "signed", true)], "hl", "new-deal hl from v1"],
  ["A draft opened last, another A variant sent, B picked → a new deal (sent counts for the deal)", [v("v1", "bu", "sent"), v("v-000000000002", "bu", "draft", true)], "bl", "new-deal bl from v-000000000002"],
  ["A signed, its sister not chosen, B picked → a new deal", [v("v1", "bu", "signed"), v("v-000000000002", "bu", "not-chosen", true)], "bwt", "new-deal bwt from v-000000000002"],
  ["mixed deal (A sent, B draft), B picked → opens the B variant", [v("v1", "bu", "sent"), v("v-000000000002", "bwt", "draft", true)], "bwt", "open v-000000000002"],
  ["„Öffnen“ without a type → the variant opened last", [v("v1", "bu", "sent"), v("v-000000000002", "bwt", "draft", true)], null, "open v-000000000002"],
  ["„Öffnen“ without a type, none marked → the first", [v("v1", "bu"), v("v-000000000002", "bwt")], null, "open v1"],
  ["Winterdienst picked on a Badumbau deal (cannot be a further offer) → as before", [v("v1", "bu", "draft", true)], "wd", "as-before from v1"],
  ["Hausmeister-Service picked on a sent Badumbau deal → as before", [v("v1", "bu", "sent", true)], "hms", "as-before from v1"],
];

describe("decideOpen", () => {
  it.each(CASES)("%s", (_name, variants, type, want) => {
    expect(short(decideOpen(variants, type))).toBe(want);
  });
});

describe("helpers", () => {
  it("sent on the deal: sent, signed or not chosen count; drafts only do not", () => {
    expect(sentOnDeal([])).toBe(false);
    expect(sentOnDeal([v("v1", "bu"), v("v2", "bu")])).toBe(false);
    expect(sentOnDeal([v("v1", "bu"), v("v2", "bu", "sent")])).toBe(true);
    expect(sentOnDeal([v("v1", "bu", "signed")])).toBe(true);
    expect(sentOnDeal([v("v1", "bu", "not-chosen")])).toBe(true);
  });
  it("the variant opened last, else the first; none → undefined", () => {
    expect(lastOpened([v("v1", "bu"), v("v2", "bu", "draft", true)])?.variantId).toBe("v2");
    expect(lastOpened([v("v1", "bu"), v("v2", "bu")])?.variantId).toBe("v1");
    expect(lastOpened([])).toBeUndefined();
  });
  it("the address of a variant keeps a step its type has", () => {
    expect(variantPath("70001", { variantId: "v-0000000000a1", offerType: "bu" })).toBe("/deal/70001/bu?variante=v-0000000000a1");
    expect(variantPath("70001", { variantId: "v1", offerType: "bu" }, "Kundendaten")).toBe("/deal/70001/bu/Kundendaten?variante=v1");
    expect(variantPath("70001", { variantId: "v1", offerType: "bu" }, "KeinSchritt")).toBe("/deal/70001/bu?variante=v1");
  });
  it("the lead of the confirmation", () => {
    expect(OPEN_TEXT.newDealLead("70001", "Alltagshilfe")).toBe("Zu Auftrag 70001 wurde bereits ein Angebot versendet. Für das Angebot Alltagshilfe wird deshalb ein neuer Auftrag angelegt.");
  });
});
