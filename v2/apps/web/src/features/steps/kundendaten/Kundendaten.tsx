// Kundendaten (ADR 026, phase 4). Rebuilt: contact, address, customer type, contact person,
// payer with the insurance details, care level and budget, second person, Wohnumfeld, funding
// and property, notes and the internal list. The stored fields are exactly today's
// (test/kundendaten.test.tsx compares with what today's UI stores for the same inputs).
// The confirmations of the Kasse and the landlord go straight to the Bitrix deal (uploads.ts).
import { useEffect, useRef, useState } from "react";
import { call } from "../../../shared/api/index.js";
import { useOfferField, useOfferStore, useOfferType } from "../../offer/index.js";
import { Button, Card, CardTitle, Check, Choices, Field, Input, Label, SelectField, TextAreaField, cn, NumberInput } from "../../../shared/ui/index.js";
import { Internal } from "../../../shared/ui/internal.js";
import { OfferChoice, OfferDate, OfferText } from "../fields.js";
import { InsuredText } from "./InsuredText.js";
import { MAIN_OPTIONS, PARTNER_ENTRIES, budgetReadout, chooseHasCareLevel, followNames, parseEuro, toggleCopay, toggleMainOption, type MainOption } from "./care.js";
import { Markup } from "../markup/Markup.js";
import { markupChanges, markupTextSection } from "../markup/rules.js";
import { Camera, CircleAlert, CircleCheck, LoaderCircle, Plus, Trash2, X } from "lucide-react";
import { EMPTY_ROW, TODOS, amountRows, storedWohnumfeld, todoCount, todosOf, usedText, type AmountRow } from "./extras.js";
import { chooseApplication, chooseLivingSituation } from "./object.js";
import { chooseInvoiceCopy, choosePayer, type Parked } from "./payer.js";
import { hasContactData, hasDeploymentData, hasInsuranceData, showLandlordAnswer, useFollowUp } from "./follow-ups.js";
import { useAutoRoute } from "../arbeitszeit/auto-route.js";
import { CallLink } from "./CallLink.js";
import { CustomerSources } from "./CustomerSources.js";
import { LeadSourceField } from "./LeadSource.js";
import { MainContactQuestionHost } from "./MainContact.js";
import { KasseNameField } from "./Kassenantrag.js";
import { useKassenantragOn } from "../../../shared/lib/feature-flags.js";
import { AhHints, AhLiving, AhPreparation, AhTwoPersons } from "./AhBlocks.js";
import { ahFollowNames } from "./ah.js";
import { ACCEPT, UPLOADS, dealNumber, failed, fileName, idle, landlordAnswer, refusal, running, showKasse, showVermieter, toBase64, uploaded, type Box, type UploadKind, type Uploads } from "./uploads.js";

const KD = "Kundendaten";

// What the customer data fills in elsewhere in the offer (as today's UI does; recorded in
// kundendaten-contact.json):
//  - the mail's recipient follows the e-mail address, unless it was changed by hand
//  - the letter's recipient takes name and address when the field is left — but only while the
//    letter's own field is still empty; a later correction is not carried over (as today)
const LETTER_FIELD: Record<string, string> = { firstName: "firstName", lastName: "lastName", street: "street", postalCode: "zipCode", city: "city" };
function toLetter(field: string) {
  return (value: string) => {
    const st = useOfferStore.getState();
    const recipient = ((st.offer as Record<string, any> | null)?.postal?.recipient ?? {}) as Record<string, unknown>;
    const target = LETTER_FIELD[field]!;
    const v = value.trim();
    if (!v || String(recipient[target] ?? "").trim()) return;
    st.patchAll({ postal: { recipient: { ...recipient, [target]: v } } });
  };
}
function setEmail(value: string) {
  const st = useOfferStore.getState();
  const o = st.offer as Record<string, any> | null;
  const followed = !o?.mail?.to || o.mail.to === String(o.Kundendaten?.email ?? "").trim();
  st.patchAll(followed ? { Kundendaten: { email: value }, mail: { to: value.trim() } } : { Kundendaten: { email: value } });
}

function Contact() {
  return (
    <Card aria-labelledby="kd-contact">
      <CardTitle id="kd-contact">Kontaktdaten des Kunden</CardTitle>
      {/* U-176: „Quelle“ (read only) beside „Anrede“, in the same two columns as the fields below;
          items-start: the Anrede chips wrapping on a narrow screen never stretch the Quelle box */}
      <div className="grid items-start gap-3 sm:grid-cols-2" data-testid="kd-salutation-row">
        <OfferChoice section={KD} name="salutation" label="Anrede" options={["Frau", "Herr", "Familie"]} required />
        <LeadSourceField />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <OfferText section={KD} name="firstName" label="Vorname" required autoComplete="off" onCommit={toLetter("firstName")} />
        <OfferText section={KD} name="lastName" label="Nachname" required autoComplete="off" onCommit={toLetter("lastName")} />
      </div>
      <OfferDate section={KD} name="date" label="Datum" calendar required />
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex min-w-0 items-end gap-2">
          <OfferText className="min-w-0 flex-1" section={KD} name="phone" label="Telefonnummer" type="tel" placeholder="+49 ..." autoComplete="off" />
          <CallLink section={KD} name="phone" />
        </div>
        <OfferText section={KD} name="email" label="E-Mail" type="email" placeholder="name@example.com" autoComplete="off" onValue={setEmail} />
      </div>
      <OfferText section={KD} name="emailCc" label="E-Mail (CC)" type="email" multiple placeholder="cc@example.com" autoComplete="off" />
    </Card>
  );
}

function Address() {
  // B3: the other place of deployment is asked for after "Ja" (page-only answer; the stored field is the one text)
  const stored = useOfferStore((s) => hasDeploymentData((s.offer as Record<string, any> | null)?.Kundendaten ?? {}));
  const [asked, setAsked] = useState<"Ja" | "Nein" | "">("");
  const [show, answered] = useFollowUp(asked === "Ja", stored);
  return (
    <Card aria-labelledby="kd-address">
      <CardTitle id="kd-address">Adressdaten des Kunden</CardTitle>
      <OfferText section={KD} name="street" label="Adresse" placeholder="Straße und Hausnummer" autoComplete="off" onCommit={toLetter("street")} />
      <div className="grid gap-3 sm:grid-cols-2">
        <OfferText section={KD} name="postalCode" label="PLZ / Postleitzahl" inputMode="numeric" autoComplete="off" onCommit={toLetter("postalCode")} />
        <OfferText section={KD} name="city" label="Stadt" autoComplete="off" onCommit={toLetter("city")} />
      </div>
      <OfferText section={KD} name="state" label="Bundesland / Provinz" autoComplete="off" />
      <Choices legend="Abweichender Einsatzort vorhanden?" name="kd-deploymentAsked" options={[{ value: "Ja", label: "Ja" }, { value: "Nein", label: "Nein" }]} value={asked || (show ? "Ja" : undefined)} onChange={(v) => { answered(); setAsked(v as "Ja" | "Nein"); }} />
      {show ? <OfferText section={KD} name="deployment" label="Abweichender Einsatzort" autoComplete="off" /> : null}
      <OfferChoice section={KD} name="customerType" label="Neukunde oder Bestandskunde?" options={["Neu", "Bestandskunde"]} required />
    </Card>
  );
}

function ContactPerson() {
  const stored = useOfferStore((s) => hasContactData((s.offer as Record<string, any> | null)?.Kundendaten ?? {}));
  const [has, answered] = useFollowUp(useOfferField<string>(KD, "hasContactPerson") === "Ja", stored); // B3: never hide entries
  return (
    <Card aria-labelledby="kd-cp">
      <CardTitle id="kd-cp">Ansprechpartner</CardTitle>
      <OfferChoice
        section={KD} name="hasContactPerson" label="Ansprechpartner vorhanden?" options={["Ja", "Nein"]} required
        // as today: switching back to "Nein" empties the name; the other entries are kept
        onChoose={(v) => { answered(); useOfferStore.getState().patch(KD as never, (v === "Nein" ? { hasContactPerson: v, cp_name: "" } : { hasContactPerson: v }) as never); }}
      />
      {has ? (
        <>
          <OfferChoice section={KD} name="cp_salutation" label="Anrede des Ansprechpartners" options={["Frau", "Herr"]} />
          <div className="grid gap-3 sm:grid-cols-2">
            <OfferText section={KD} name="cp_name" label="Abweichender Ansprechpartner" placeholder="Name des Ansprechpartners" autoComplete="off" />
            <OfferText section={KD} name="cp_phone" label="Telefonnummer des Ansprechpartners" type="tel" placeholder="+49 ..." autoComplete="off" />
          </div>
          <OfferText section={KD} name="cp_email" label="E-Mail des Ansprechpartners (CC)" type="email" placeholder="name@example.com" autoComplete="off" />
          <OfferText section={KD} name="cp_street" label="Adresse des Ansprechpartners" placeholder="Straße und Hausnummer" autoComplete="off" />
          <div className="grid gap-3 sm:grid-cols-2">
            <OfferText section={KD} name="cp_postalCode" label="PLZ des Ansprechpartners" inputMode="numeric" autoComplete="off" />
            <OfferText section={KD} name="cp_city" label="Stadt des Ansprechpartners" autoComplete="off" />
          </div>
          <OfferText section={KD} name="cp_state" label="Bundesland des Ansprechpartners" autoComplete="off" />
        </>
      ) : null}
    </Card>
  );
}

/** The insurance details of a Kassenkunde — on the page after "Kunde hat Pflegegrad?" = Ja (B3), see follow-ups.ts. */
function InsuranceFields({ type }: { type: string | null }) {
  // Kassenantrag (switch on, Badumbau): the Kasse is suggested from the Pflegekassen list while typing
  const picker = useKassenantragOn() && type === "bu";
  return (
    <>
      {/* birth date and insurance number are not asked for a Badumbau (as today) */}
      {type !== "bu" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <InsuredText section={KD} name="kk_geburtsdatum" label="Geburtsdatum" kind="birth" />
          <InsuredText section={KD} name="kk_versichertennr" label="Versicherungsnummer" placeholder="z. B. A123456789" autoComplete="off" />
        </div>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        {picker ? <KasseNameField /> : <OfferText section={KD} name="kassenkundeName" label="Name der Krankenkasse" placeholder="z. B. AOK Nord" autoComplete="off" />}
        <OfferText section={KD} name="kk_krankenkasseAdresse" label="Adresse der Krankenkasse" placeholder="Straße, PLZ Ort" autoComplete="off" />
      </div>
      <InsuredText section={KD} name="kk_pflegegradSeit" label="Pflegegrad seit" kind="month" />
    </>
  );
}

function Payer() {
  const type = useOfferType();
  const payer = useOfferField<string>(KD, "payer");
  const copy = useOfferField<string>(KD, "kk_rechnungskopie");
  const pickPayer = (v: string) => {
    const st = useOfferStore.getState();
    if (!st.offer) return;
    const r = choosePayer(st.offer, v as "Selbstzahler" | "Kassenkunde", (st.scratch.payerParked as Parked | undefined) ?? null);
    // the markup depends on the payer: another minimum (the reason is stored only under it), and
    // an empty markup becomes 50 % once the payer is chosen (as today)
    const o = st.offer as Record<string, any>;
    const section = markupTextSection(o.activeOffer);
    const m: Record<string, Record<string, unknown>> = section
      ? markupChanges(o.activeOffer, String(o[section]?.sonderaufschlagValue ?? "").trim() ? String(o[section].sonderaufschlagValue) : "50", v, st.scratch.markupReason ?? o.Kundendaten?.aufschlagBegruendung)
      : {};
    if (o.Kundendaten?.aufschlagBegruendung && st.scratch.markupReason === undefined) st.remember("markupReason", o.Kundendaten.aufschlagBegruendung);
    const merged: Record<string, Record<string, unknown>> = { ...r.changes };
    for (const [sec, fields] of Object.entries(m)) merged[sec] = { ...(merged[sec] ?? {}), ...fields };
    st.patchAll(merged);
    st.remember("payerParked", r.parked);
  };
  const pickCopy = (v: string) => {
    const st = useOfferStore.getState();
    const kd = (st.offer as Record<string, any> | null)?.Kundendaten ?? {};
    if (kd.kk_rechnungskopie_art) st.remember("invoiceCopyKind", kd.kk_rechnungskopie_art);
    st.patch(KD as never, chooseInvoiceCopy(v as "ja" | "nein", kd.kk_rechnungskopie_art ?? st.scratch.invoiceCopyKind) as never);
  };
  return (
    <Card aria-labelledby="kd-payer">
      <CardTitle id="kd-payer">Kostenträger</CardTitle>
      <OfferChoice section={KD} name="payer" label="Ist der Kunde Selbstzahler oder Kassenkunde?" options={["Selbstzahler", "Kassenkunde"]} onChoose={pickPayer} />
      {payer === "Kassenkunde" ? (
        <>
          <OfferChoice section={KD} name="kk_rechnungskopie" label="Kassen-Rechnungskopie gewünscht?" options={[{ value: "ja", label: "Ja" }, { value: "nein", label: "Nein" }]} onChoose={pickCopy} />
          {copy === "ja" ? (
            <OfferChoice section={KD} name="kk_rechnungskopie_art" label="Rechnungskopie per Post oder per E-Mail?" options={[{ value: "post", label: "Per Post" }, { value: "email", label: "Per E-Mail" }]} />
          ) : null}
        </>
      ) : null}
    </Card>
  );
}

const kdNow = (): Record<string, unknown> => (useOfferStore.getState().offer as Record<string, any> | null)?.Kundendaten ?? {};
const setKd = (fields: Record<string, unknown>) => useOfferStore.getState().patch(KD as never, fields as never);

function CareLevel() {
  const type = useOfferType();
  const payer = useOfferField<string>(KD, "payer");
  const has = useOfferField<string>(KD, "hasPflegegrad");
  const level = useOfferField<string>(KD, "pflegegrad");
  const budgetMax = !!useOfferField(KD, "budgetMax");
  const twoPersons = !!useOfferField(KD, "twoPersons");
  const premium = !!useOfferField(KD, "premium");
  const copay = !!useOfferField(KD, "budgetCopay");
  const copayAmount = useOfferField<number>(KD, "copayAmount") ?? 0;
  const stored = useOfferStore((s) => hasInsuranceData((s.offer as Record<string, any> | null)?.Kundendaten ?? {}));
  const [insurance, answered] = useFollowUp(has === "Ja", stored); // B3: never hide entries
  if (payer !== "Kassenkunde") return null; // not asked for a Selbstzahler (as today)
  const ticked = { budgetMax, twoPersons, premium };
  const pickMain = (m: MainOption, on: boolean) => {
    const st = useOfferStore.getState();
    const kd = kdNow();
    if (m === "twoPersons" && !on) st.remember("partner", Object.fromEntries(PARTNER_ENTRIES.filter((f) => f in kd && kd[f] !== "").map((f) => [f, kd[f]])));
    setKd(toggleMainOption(kd, m, on, m === "twoPersons" && on ? ((st.scratch.partner as Record<string, unknown> | undefined) ?? {}) : {}));
  };
  const anyMain = budgetMax || twoPersons || premium;
  // "beantragt" is offered for Badumbau and Alltagshilfe only; the budget options not for Alltagshilfe
  const levels = ["1", "2", "3", "4", "5", ...(type === "bu" || type === "ah" ? ["beantragt"] : [])];
  const showBudget = has === "Ja" && !!level && type !== "ah";
  // Alltagshilfe has no Wohnumfeld part: as today, answering here drops its stored default
  const notForAh = type === "ah" ? { wohnumfeldDone: undefined } : {};
  return (
    <Card aria-labelledby="kd-care">
      <CardTitle id="kd-care">Pflegegrad und Budget</CardTitle>
      <OfferChoice section={KD} name="hasPflegegrad" label="Kunde hat Pflegegrad?" options={["Ja", "Nein"]} required onChoose={(v) => { answered(); setKd({ ...chooseHasCareLevel(kdNow(), v as "Ja" | "Nein"), ...notForAh }); }} />
      {has === "Ja" ? <OfferChoice section={KD} name="pflegegrad" label="Welchen Pflegegrad?" options={levels} required onChoose={(v) => setKd({ pflegegrad: v, ...notForAh })} /> : null}
      {insurance ? <InsuranceFields type={type} /> : null}
      {showBudget ? (
        <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0">
          <legend className="mb-1.5 p-0 font-semibold">Budget</legend>
          {(Object.keys(MAIN_OPTIONS) as MainOption[]).map((m) => (
            <Check key={m} id={`kd-${m}`} checked={ticked[m]} onChange={(on) => pickMain(m, on)}>{MAIN_OPTIONS[m].label}</Check>
          ))}
          <Check id="kd-budgetCopay" checked={copay} disabled={!anyMain} onChange={(on) => setKd(toggleCopay(kdNow(), on))}>Mögliche Zuzahlung durch Kunden</Check>
          {copay ? (
            <Field
              label="Zuzahlung in €" id="kd-copayAmount" type="number" inputMode="numeric" min={0} step={1} placeholder="0"
              value={copayAmount ? String(copayAmount) : ""} onChange={(e) => setKd({ copayAmount: parseEuro(e.target.value) })}
            />
          ) : null}
          <p className="m-0" aria-live="polite">Anrechenbares Budget <strong>{budgetReadout({ budgetMax, twoPersons, copayAmount })}</strong></p>
        </fieldset>
      ) : null}
    </Card>
  );
}

/** The second person of a two-person offer. On the page while "2 Personen" is ticked — and, as
 *  today, also while its entries are still stored after another budget option replaced it. */
function SecondPerson() {
  const payer = useOfferField<string>(KD, "payer");
  const two = !!useOfferField(KD, "twoPersons");
  const kept = useOfferField(KD, "partnerFirstName") !== undefined;
  const salutation = useOfferField<string>(KD, "partnerSalutation") ?? "";
  if (payer !== "Kassenkunde" || !(two || kept)) return null;
  return (
    <Card aria-labelledby="kd-partner">
      <CardTitle id="kd-partner">Zweite Person</CardTitle>
      <SelectField label="Anrede Partner" id="kd-partnerSalutation" value={salutation} onChange={(v) => setKd({ partnerSalutation: v })} options={[{ value: "", label: "Bitte wählen" }, { value: "Herr", label: "Herr" }, { value: "Frau", label: "Frau" }]} />
      <div className="grid gap-3 sm:grid-cols-2">
        <OfferText section={KD} name="partnerFirstName" label="Vorname Partner" autoComplete="off" />
        <OfferText section={KD} name="partnerLastName" label="Nachname Partner" autoComplete="off" />
      </div>
      <OfferChoice section={KD} name="partnerPflegegrad" label="Pflegegrad Partner" options={["1", "2", "3", "4", "5"]} />
      <div className="grid gap-3 sm:grid-cols-2">
        <InsuredText section={KD} name="partnerGeburtsdatum" label="Geburtsdatum Partner" kind="birth" />
        <InsuredText section={KD} name="partnerKvnr" label="KVNR Partner" autoComplete="off" />
        <OfferText section={KD} name="partnerKassenkundeName" label="Name der Krankenkasse Partner" placeholder="z. B. AOK Nord" autoComplete="off" />
        <InsuredText section={KD} name="partnerPflegegradSeit" label="Pflegegrad seit (Partner)" kind="month" />
      </div>
      <OfferText section={KD} name="partnerKrankenkasseAdresse" label="Adresse der Krankenkasse (Partner)" autoComplete="off" />
    </Card>
  );
}

/** One upload box: a chosen photo or file goes to the Bitrix deal at once. It never stops the
 *  step — whatever happens is said in the box. `onDone` runs after a file went up. */
async function sendUpload(kind: UploadKind, file: File, onDone?: () => void) {
  const opened = useOfferStore.getState().dealId;
  const memory = () => ((useOfferStore.getState().scratch.uploads as Uploads | undefined) ?? {});
  // the offer that was open when the file was chosen may be closed by the time the answer comes
  const show = (box: Box, done?: string[]) => {
    const st = useOfferStore.getState();
    if (st.dealId !== opened) return false;
    st.remember("uploads", { ...memory(), [kind]: { done: done ?? memory()[kind]?.done ?? [], box } });
    return true;
  };
  const deal = dealNumber(useOfferStore.getState().offer as Record<string, unknown> | null, opened);
  const no = refusal(deal, file.size);
  if (no) { show(no); return; }
  show(running(file.name));
  try {
    const answer = await call("dealUpload", { params: { id: deal, type: kind }, body: { filename: fileName(kind, file.name), base64: await toBase64(file) } });
    if (show(uploaded([...(memory()[kind]?.done ?? []), file.name], answer.kept !== false), [...(memory()[kind]?.done ?? []), file.name])) onDone?.();
  } catch (err) {
    show(failed((err as Error)?.message || String(err)));
  }
}
function DealUpload({ kind, onDone }: { kind: UploadKind; onDone?: () => void }) {
  const box = useOfferStore((s) => (s.scratch.uploads as Uploads | undefined)?.[kind]?.box) ?? idle(kind);
  const id = `kd-upload-${kind}`, busy = box.state === "busy";
  const Icon = busy ? LoaderCircle : box.state === "ok" ? CircleCheck : box.state === "err" ? CircleAlert : Camera;
  return (
    <div className="grid gap-1.5" data-testid={id}>
      <span className="font-semibold" id={`${id}-label`} data-part="label">{UPLOADS[kind].label}</span>
      <label
        htmlFor={`${id}-file`} data-state={box.state} aria-busy={busy} data-part="box"
        className={cn(
          "flex min-h-[120px] w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-5 text-center",
          busy && "pointer-events-none opacity-75", box.state === "ok" ? "border-[#1e8449] bg-[#eaf7ef] text-[#1e8449]" : box.state === "err" ? "border-[#c0392b] bg-[#fdecea] text-[#c0392b]" : "border-input bg-card",
        )}
      >
        <span className="flex items-center gap-2 font-semibold"><Icon aria-hidden className={cn("size-6 shrink-0", busy && "animate-spin")} /><span data-part="title">{box.title}</span></span>
        <span className="break-words text-[0.9rem] opacity-80" data-part="hint">{box.hint}</span>
      </label>
      <input
        id={`${id}-file`} type="file" accept={ACCEPT} hidden disabled={busy} aria-labelledby={`${id}-label`} data-testid={`${id}-file`}
        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void sendUpload(kind, file, onDone); }}
      />
      <span className="sr-only" aria-live="polite">{box.state ? `${box.title} ${box.hint}` : ""}</span>
    </div>
  );
}

/** Funding (application to the Pflegekasse), living situation, landlord, parking and notes. */
function Property() {
  const type = useOfferType();
  const payer = useOfferField<string>(KD, "payer");
  const application = useOfferField<string>(KD, "pflegekasseAntrag");
  const living = useOfferField<string>(KD, "wohnsituation");
  const needed = useOfferField<string>(KD, "vermieterGenehmigungErforderlich");
  const notes = useOfferField<string>(KD, "notes") ?? "";
  const kd = { wohnsituation: living, vermieterGenehmigungErforderlich: needed, vermieterGenehmigung: useOfferField<string>(KD, "vermieterGenehmigung") }; // B3: what the landlord's questions depend on
  // a landlord's confirmation that went up answers "liegt vor" with Ja (stored for a rented home only)
  const confirmed = () => useOfferStore.getState().scratch.landlordConfirmed === true;
  const landlordDone = () => { useOfferStore.getState().remember("landlordConfirmed", true); const a = landlordAnswer(kdNow().wohnsituation, true); if (a.vermieterGenehmigung) setKd(a); };
  const notAh = type !== "ah"; // Alltagshilfe asks only about parking and notes here
  const JA_NEIN = ["Ja", "Nein"];
  return (
    <Card aria-labelledby="kd-property">
      <CardTitle id="kd-property">Förderung und Objekt</CardTitle>
      {notAh && payer === "Kassenkunde" ? (
        <>
          <OfferChoice section={KD} name="pflegekasseAntrag" label="Antrag auf Zuschuss bei Pflegekasse gestellt?" options={JA_NEIN} onChoose={(v) => setKd(chooseApplication(v))} />
          {application === "Ja" ? <OfferChoice section={KD} name="pflegekasseGenehmigung" label="Genehmigung von Pflegekasse ist vorhanden?" options={JA_NEIN} /> : null}
          {application === "Nein" ? <OfferChoice section={KD} name="pflegekasseEmc2Antrag" label="Darf EmC2 für Sie diesen Antrag stellen?" options={JA_NEIN} /> : null}
        </>
      ) : null}
      {notAh ? <OfferChoice section={KD} name="wohnsituation" label="Angabe zur Wohnsituation" options={["Eigentum", "Miete"]} onChoose={(v) => setKd({ ...chooseLivingSituation(v), ...landlordAnswer(v, confirmed()) })} /> : null}
      {(type === "bu" || type === "bwt" || type === "hl") ? <OfferChoice section={KD} name="vermieterGenehmigungErforderlich" label="Genehmigung des Vermieters erforderlich?" options={JA_NEIN} required /> : null}
      {showVermieter(type, needed) ? <DealUpload kind="vermieter" onDone={landlordDone} /> : null}
      {notAh && showLandlordAnswer(kd) ? (
        <OfferChoice
          section={KD} name="vermieterGenehmigung" label="Genehmigung des Vermieters liegt vor?" options={["Ja", "Nein", "Noch ausstehend"]}
          // an answer given by hand counts from now on, not the upload before it
          onChoose={(v) => { useOfferStore.getState().remember("landlordConfirmed", false); setKd({ vermieterGenehmigung: v }); }}
        />
      ) : null}
      <OfferChoice section={KD} name="parkenMoeglich" label="Parken vor dem Objekt möglich?" options={JA_NEIN} />
      <OfferText section={KD} name="parkDetails" label="Weitere Angaben zur Parksituation" placeholder="z. B. Hinterhof, Halteverbot, Fußweg zum Objekt" autoComplete="off" />
      <TextAreaField label="Notizen" id="kd-notes" value={notes} onChange={(v) => setKd({ notes: v })} placeholder="Freie Notizen …" />
    </Card>
  );
}

/** Wohnumfeld: were measures paid by the Pflegekasse before, and how much of the subsidy is used.
 *  Asked for a Kassenkunde, not for Alltagshilfe (as today). */
function Wohnumfeld() {
  const type = useOfferType();
  const payer = useOfferField<string>(KD, "payer");
  const done = useOfferField<string>(KD, "wohnumfeldDone");
  const stored = useOfferField(KD, "wohnumfeld");
  const remembered = useOfferStore((s) => s.scratch.wohnumfeldRows);
  if (!showKasse(type, payer)) return null;
  const rows = amountRows({ wohnumfeld: stored }, remembered);
  const write = (next: AmountRow[], answer = done) => {
    const st = useOfferStore.getState();
    st.remember("wohnumfeldRows", next);
    st.patch(KD as never, { wohnumfeldDone: answer, wohnumfeld: storedWohnumfeld(answer, next) } as never);
  };
  const edit = (i: number, change: Partial<AmountRow>) => write(rows.map((r, j) => (j === i ? { ...r, ...change } : r)));
  return (
    <Card aria-labelledby="kd-wohnumfeld">
      <CardTitle id="kd-wohnumfeld">Wohnumfeld</CardTitle>
      <OfferChoice section={KD} name="wohnumfeldDone" label="Wurden Wohnumfeldverbessernde Maßnahmen schon mal durchgeführt?" options={["Ja", "Nein", "Unbekannt"]} required onChoose={(v) => write(rows, v)} />
      {done === "Ja" ? (
        <fieldset className="m-0 grid min-w-0 gap-3 border-0 p-0">
          <legend className="mb-1.5 p-0 font-semibold">Bereits verbrauchte Beträge</legend>
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-end gap-2">
              <div className="grid gap-1.5">
                <Label htmlFor={`kd-we-amount-${i}`}>Betrag in €</Label>
                <NumberInput id={`kd-we-amount-${i}`} aria-label={`Betrag ${i + 1}`} decimals placeholder="0" value={r.amount} onValue={(v) => edit(i, { amount: v })} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor={`kd-we-text-${i}`}>Wofür</Label>
                <Input id={`kd-we-text-${i}`} aria-label={`Wofür ${i + 1}`} placeholder="z. B. Treppenlift 2023" autoComplete="off" value={r.fuerWas} onChange={(e) => edit(i, { fuerWas: e.target.value })} />
              </div>
              {/* as today: the last row stays */}
              <Button variant="ghost" size="icon" aria-label={`Betrag ${i + 1} entfernen`} disabled={rows.length < 2} onClick={() => write(rows.filter((_, j) => j !== i))}><X aria-hidden /></Button>
            </div>
          ))}
          <div><Button variant="outline" onClick={() => write([...rows, EMPTY_ROW])}><Plus aria-hidden />Weiterer Eintrag</Button></div>
          <p className="m-0" aria-live="polite" data-testid="we-used">Bereits verbraucht <strong>{usedText(rows)}</strong></p>
        </fieldset>
      ) : null}
      <DealUpload kind="kasse" />
    </Card>
  );
}

/** The internal list: notes for the office only — never in the offer, PDF, e-mail or Bitrix. */
function InternalList() {
  const stored = useOfferField(KD, TODOS);
  const older = useOfferField(KD, "internalTodos");
  const items = todosOf({ [TODOS]: stored, internalTodos: older });
  const write = (next: string[]) => setKd({ [TODOS]: next.length ? next : undefined, internalTodos: undefined });
  return (
    <Card aria-labelledby="kd-todos">
      <CardTitle id="kd-todos" className="flex flex-wrap items-center gap-2">
        Interne Liste
        <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm font-semibold text-muted-foreground">nur intern</span>
        {items.length ? <span className="text-base font-normal text-muted-foreground" data-testid="todo-count">{todoCount(items.length)}</span> : null}
      </CardTitle>
      <p className="m-0 text-muted-foreground">Nicht sichtbar für den Kunden – erscheint nicht im Angebot, PDF, E-Mail oder Bitrix. Wird mit dem Entwurf und beim Kunden gespeichert.</p>
      {items.length ? items.map((text, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <Input aria-label={`Interner Eintrag ${i + 1}`} placeholder="Interner Eintrag …" autoComplete="off" value={text} onChange={(e) => write(items.map((t, j) => (j === i ? e.target.value : t)))} />
          <Button variant="ghost" size="icon" aria-label={`Internen Eintrag ${i + 1} entfernen`} onClick={() => write(items.filter((_, j) => j !== i))}><Trash2 aria-hidden /></Button>
        </div>
      )) : <p className="m-0">Noch keine Einträge.</p>}
      <div><Button variant="outline" onClick={() => write([...items, ""])}><Plus aria-hidden />Eintrag hinzufügen</Button></div>
    </Card>
  );
}

/** While two persons are chosen, the name and greeting of both follow the entered names (unless they were changed by hand). */
function useTwoPersonsTexts(type: string | null) {
  const kd = useOfferStore((s) => (s.offer as Record<string, any> | null)?.Kundendaten as Record<string, unknown> | undefined);
  const before = useRef(kd);
  useEffect(() => {
    const was = before.current;
    before.current = kd;
    if (!kd || !was || was === kd) return;
    // Alltagshilfe has its own two persons (`ahZweiPersonen` / `p2*`, ah.ts); the others `twoPersons` / `partner*`
    const fix = type === "ah" ? ahFollowNames(was, kd) : followNames(was, kd);
    if (Object.keys(fix).length) setKd(fix);
  }, [kd, type]);
}

export function Kundendaten() {
  const type = useOfferType(); // Badelift, Winterdienst and Hausmeister-Service have no Aufschlag / Rabatt step: their markup is entered here (as today)
  useTwoPersonsTexts(type);
  useAutoRoute(); // the way to the customer is worked out as soon as the address is known (U-011 B4)
  const ah = type === "ah"; // the Alltagshilfe-only blocks (U-052) in today's order on the page
  return (
    <>
      {ah ? <Internal><AhPreparation /></Internal> : null}
      <CustomerSources />
      <Contact />
      <Address />
      <ContactPerson />
      <Payer />
      {markupTextSection(type) === "Kundendaten" ? <Markup /> : null}
      <CareLevel />
      {ah ? <AhTwoPersons /> : <SecondPerson />}
      {/* Kassenantrag vor Ort: its own step „Antrag Pflegekasse“ after this one (owner 2026-12-02) */}
      {ah ? <AhHints /> : null}
      <Wohnumfeld />
      <Property />
      <Internal><InternalList /></Internal>
      {ah ? <AhLiving /> : null}
      {/* asked when the step is left: is the deal's Bitrix contact the customer? (main-contact.ts) */}
      <MainContactQuestionHost />
    </>
  );
}
