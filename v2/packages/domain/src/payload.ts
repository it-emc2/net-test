// Lenient schema for the stored wizard payload (offers.payload, drafts.payload,
// signingrequests.payloadSnapshot). Derived from docs/rewrite/DATA-SHAPES.md:
//  - one object holds ALL sections, whatever the offer type
//  - scalars are mostly strings ("8", "on", "ja", "")
//  - fields appear/disappear over time → everything optional, unknown keys kept
// Reading must NEVER reject or rewrite an old document (ADR 002). Strict validation belongs
// to the input boundary of new writes, not to reads.
import { z } from "zod";

/** A value the legacy UI stores as string, number or boolean ("8", 8, "on", true, ""). */
export const LooseScalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);

/** Section objects: known keys may be typed later; unknown keys are always preserved. */
const Section = z.looseObject({});

export const KundendatenSchema = z.looseObject({
  salutation: LooseScalar.optional(),
  firstName: LooseScalar.optional(),
  lastName: LooseScalar.optional(),
  email: LooseScalar.optional(),
  phone: LooseScalar.optional(),
  street: LooseScalar.optional(),
  zip: LooseScalar.optional(),
  city: LooseScalar.optional(),
  payer: LooseScalar.optional(),
  date: LooseScalar.optional(),
  ansprechpartner: LooseScalar.optional(),
});

export const WizardPayloadSchema = z.looseObject({
  activeOffer: z.union([z.string(), z.null()]).optional(),
  currentOfferKey: z.union([z.string(), z.null()]).optional(),
  offerType: z.union([z.string(), z.null()]).optional(),
  offerNumber: z.union([z.string(), z.null()]).optional(),
  auftragId: LooseScalar.optional(),
  Kundendaten: KundendatenSchema.optional(),
  Arbeitszeit: Section.optional(),
  duschwanne: Section.optional(),
  wandverkleidung: Section.optional(),
  duschabtrennung: z.looseObject({
    /** v2 only (owner 2026-11-30): the Einbauskizze of the first complete VIGOUR enclosure — made by the app
     *  (apps/web …/duschabtrennung/einbauskizze-rules.ts), confirmed by the rep. `text` is the generated sentence;
     *  the offer document prints it under the Duschabtrennung („Einbau: …“). `fp`: the articles and the tray
     *  it was made for — another fingerprint drops the picks and the confirmation. No price input. */
    einbauskizze: z.looseObject({
      v: z.number().optional(),
      /** nische | eck | eck-kurz | eckeinstieg | u | walkin */
      kind: z.string().optional(),
      /** the configurator's 4_AufbauDuschabtrennung */
      aufbau: z.string().optional(),
      /** links | rechts, as seen from the bathroom (back wall on top); null: symmetric */
      side: z.union([z.string(), z.null()]).optional(),
      /** rueckwand | seite: where the tray's long side lies; null: square tray */
      trayLongOn: z.union([z.string(), z.null()]).optional(),
      confirmed: z.boolean().optional(),
      text: z.string().optional(),
      fp: z.string().optional(),
      /** v2 only (owner 2026-12-01): the plain data the drawing is made from (einbauskizze.ts EinbauSheetData:
       *  type, Aufbau label, tray, parts with name and size) — the server draws the sheet for the Handwerker
       *  from it without the VIGOUR catalogue. Records stored before it have none: no sheet for them. */
      sheet: z.looseObject({
        type: z.looseObject({ kind: z.string(), door: z.string(), corner: z.boolean().optional(), sideWall: z.boolean().optional() }).optional(),
        label: z.string().optional(),
        tray: z.looseObject({ a: z.number(), b: z.number() }).optional(),
        parts: z.array(z.looseObject({ key: z.string(), name: z.string(), size: z.string(), mm: z.union([z.number(), z.null()]) })).optional(),
      }).optional(),
    }).optional(),
  }).optional(),
  optional: Section.optional(),
  rabatt: Section.optional(),
  bwt: Section.optional(),
  hl: Section.optional(),
  bl: Section.optional(),
  ah: Section.optional(),
  hms: Section.optional(),
  wd: Section.optional(),
  Finanzierung: Section.optional(),
  offerOverrides: Section.optional(),
  pricingRules: Section.optional(),
  materials: z.union([z.array(z.unknown()), z.string()]).optional(),
  /** v2 only, Kundendaten (owner 2026-11-27): „Nicht ändern“ to the question about the deal's main
   *  contact, for this Bitrix contact and this typed name — page memory only: read by no document,
   *  no price, not copied into another offer (customer-copy.ts takes Kundendaten only) */
  mainContactKept: z.looseObject({ contactId: LooseScalar.optional(), firstName: LooseScalar.optional(), lastName: LooseScalar.optional() }).optional(),
  /** v2 only, Kundendaten card „Antrag an die Pflegekasse vorbereiten“ (KASSENANTRAG-PLAN §15, Badumbau
   *  of a Kassenkunde): read ONLY by the Antragsmappe and the office task (server modules/kassenantrag) —
   *  by no document, no price, no customer record, not copied into another offer (customer-copy.ts
   *  takes Kundendaten only). Every answer may be missing. */
  kassenantrag: z.looseObject({
    on: z.boolean().optional(),
    /** „Was fällt schwer?“: the chip TEXTS (confirmed chips and own points alike) */
    hard: z.array(z.string()).optional(),
    /** Einstieg heute in cm, as typed ("55", "52,5", "") */
    entryBeforeCm: LooseScalar.optional(),
    consent: z.boolean().optional(),
    /** photos of the bath today (collection kassenantrag_files) */
    files: z.array(z.looseObject({ id: z.string(), name: z.string().optional() })).optional(),
    /** „Wer hilft heute beim Waschen?“: "" | niemand | angehoerige | pflegedienst (KASSENANTRAG_HELPERS) */
    helper: z.string().optional(),
    /** „Was ist schon vorhanden?“: ebenerdige-dusche | dusche | haltegriffe | wannenlift | nichts (KASSENANTRAG_EXISTING) */
    existing: z.array(z.string()).optional(),
    /** „Warum reicht die vorhandene Dusche nicht aus?“: chip TEXTS (KASSENANTRAG_SHOWER_WHY) and own points; asked only while a shower is ticked as existing */
    showerWhy: z.array(z.string()).optional(),
    /** the existing shower's entry height in cm, as typed (asked with „Einstieg zu hoch“) */
    showerEntryCm: LooseScalar.optional(),
    /** „Ist die Pflege im Bad für die helfende Person körperlich belastend?“: "" | ja | nein (asked while helper is angehoerige / pflegedienst) */
    carerStrained: z.string().optional(),
    /** „Wurde eine Höherstufung des Pflegegrads beantragt?“: "" | ja | nein */
    upgradePending: z.string().optional(),
    /** „Wie oft wird geholfen?“: "" | taeglich | mehrmals-woche | gelegentlich (KASSENANTRAG_HELP_FREQUENCY; asked while helper is angehoerige / pflegedienst) */
    helpFrequency: z.string().optional(),
    /** „Eigentum oder Miete?“: "" | eigentum | miete (KASSENANTRAG_OWNERSHIP); "" → Kundendaten `wohnsituation` counts */
    ownership: z.string().optional(),
    /** person 2's care answers (two insured persons, owner 2026-12-04): the same keys as person 1's
     *  care answers above (KASSENANTRAG_CARE_KEYS); person 1's stay the flat keys */
    p2: z.looseObject({
      hard: z.array(z.string()).optional(),
      helper: z.string().optional(),
      helpFrequency: z.string().optional(),
      carerStrained: z.string().optional(),
      upgradePending: z.string().optional(),
    }).optional(),
  }).optional(),
  /** v2 only, step „Handläufe“: photos of the stairs (collection offer_photos, scope "hl") — references
   *  only, the photos themselves stay out of the offer. A workflow key (sends/identity.ts): read by no
   *  document, no price; copied with a variant (the photos belong to the deal). */
  hlFotos: z.array(z.looseObject({ id: z.string(), name: z.string().optional() })).optional(),
});
export type KassenantragAnswers = NonNullable<WizardPayload["kassenantrag"]>;

export type WizardPayload = z.infer<typeof WizardPayloadSchema>;

/** Parse for reading: returns the SAME data (unknown keys kept) or a typed error — never throws. */
export function readPayload(raw: unknown) {
  return WizardPayloadSchema.safeParse(raw);
}

/** Legacy string booleans the UI stores. */
export function looseBool(v: unknown): boolean {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  return typeof v === "string" && /^(on|ja|true|yes|1)$/i.test(v.trim());
}

/** Legacy numeric strings ("8", "12,5", ""). Empty/invalid → 0, matching `Number(x) || 0`. */
export function looseNumber(v: unknown): number {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (typeof v !== "string") return 0;
  const n = Number(v.trim().replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}
