// Kassenantrag vor Ort — the step „Antrag Pflegekasse“ (route `Kassenantrag`, right before the Angebotscheck)
// and the Kasse suggestions of Kundendaten (rules and stored fields: kassenantrag-rules.ts). The step
// exists only while the server's switch is on, for a Badumbau of a Kassenkunde who answered in
// Kundendaten „Antrag … gestellt?“ Nein and „Darf EmC2 … stellen?“ Ja (owner 2026-12-02; those two
// answers are the switch — the step has none of its own). Nothing on it is required and nothing blocks „Weiter“.
// The questions are asked together with the customer and stay visible in the Kundenmodus; the
// status line for the office is internal.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { pathOf } from "@oc/api-contract";
import {
  PFLEGEKASSEN, KASSENANTRAG_CHIP_MAX, KASSENANTRAG_EXISTING, KASSENANTRAG_HELP_FREQUENCY, KASSENANTRAG_HELPERS, KASSENANTRAG_OWNERSHIP, KASSENANTRAG_SHOWER_WHY,
  KASSENANTRAG_YES_NO, SHOWER_WHY_ENTRY, type InsuredPerson, type Pflegekasse,
} from "@oc/domain";
import { Camera, FileText, LoaderCircle, Plus, X } from "lucide-react";
import { useId, useState } from "react";
import { ApiFailure, call } from "../../../shared/api/index.js";
import { useKassenantragOn } from "../../../shared/lib/feature-flags.js";
import { Alert, Button, CHIP, CHIP_OFF, CHIP_ON, Card, CardTitle, Input, Label, cn } from "../../../shared/ui/index.js";
import { Internal } from "../../../shared/ui/internal.js";
import { flushDraft, useOfferField, useOfferStore, useOfferType, useSaveStatus } from "../../offer/index.js";
import { OfferText } from "../fields.js";
import { InsuredText } from "./InsuredText.js";
import {
  INSURED_FIELDS, KA, PHOTO_LIMIT, QUICK_PICKS, REBUILD, TEXT, addOwnPoint, asksSecondPerson, personLabel, withAnswers, rebuildDeal, rebuildDone, rebuildExplain, answersOf, asksFrequency, asksStrain, chipsOf, cmText, entryAfterCm, kasseSuggestions,
  isSelected, landlordText, missingLine, ownPoints, ownershipFromKundendaten, ownershipShown, photoKey, pickFrequency, pickHelper, pickKasse, pickOwnership, pickYesNo, showStep, showerExists,
  statusLine, statusOf, toggleExisting, toggleHard,
  type Answers, type Existing, type Frequency, type Helper, type Ownership, type YesNo,
} from "./kassenantrag-rules.js";
import { toBase64 } from "../../../shared/lib/base64.js";
import { reducePhoto } from "../../../shared/lib/photo-reduce.js";

const KD = "Kundendaten";
type Fields = Record<string, unknown>;
const offerNow = (): Fields | null => useOfferStore.getState().offer as Fields | null;
/** the answers with `changes` applied — always the whole object (other keys of it are kept). Every
 *  answer given on the step stores `on: true` (the stored shape stays that of the former card switch,
 *  which the server's Antragsmappe reads as `cardOn`). */
function setKa(changes: Partial<Answers>, person: InsuredPerson = 1) {
  const cur = (offerNow()?.[KA] ?? {}) as Fields;
  useOfferStore.getState().setTop({ [KA]: { ...withAnswers({ ...cur, ...answersOf(cur) }, changes, person), on: true } });
}
/** the current stored answers of a person (read at the moment of a tap, not the rendered ones) */
const nowOf = (person: InsuredPerson): Answers => answersOf(offerNow()?.[KA], person);
const useAnswers = (person: InsuredPerson = 1): Answers => answersOf(useOfferStore((s) => (s.offer as Fields | null)?.[KA]), person);

/** a chip that is ticked or not (a checkbox underneath) */
function ToggleChip({ checked, onChange, children, testId }: { checked: boolean; onChange: (on: boolean) => void; children: React.ReactNode; testId?: string }) {
  return (
    <label data-part="chip" data-checked={checked ? "true" : "false"} data-testid={testId}
      className={cn(CHIP, checked ? CHIP_ON : CHIP_OFF, "has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring")}>
      <input type="checkbox" className="sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {children}
    </label>
  );
}

/** chips (several) with „+ Eigener Punkt“: an own point is selected at once and stays as a chip.
 *  `read` gives the CURRENT stored list (not the rendered one), `write` stores the new list;
 *  `onOwnPoint` gets a typed text that is not one of the chips (the shared list for „Was fällt schwer?“). */
function ChipsWithOwnPoint({ id, testId, legend, chips, selected, read, write, onOwnPoint, children }: {
  id: string; testId: string; legend: string; chips: readonly string[]; selected: readonly string[];
  read: () => string[]; write: (list: string[]) => void; onOwnPoint?: (text: string) => void; children?: React.ReactNode;
}) {
  const own = ownPoints(selected, chips);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const add = () => {
    const r = addOwnPoint(read(), chips, text);
    setText(""); setTyping(false);
    write(r.hard);
    if (r.text) onOwnPoint?.(r.text);
  };
  return (
    <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0" data-testid={testId}>
      <legend className="mb-2 p-0 font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {[...chips, ...own].map((c) => <ToggleChip key={c} checked={isSelected(selected, c)} onChange={(on) => write(toggleHard(read(), c, on))}>{c}</ToggleChip>)}
        {!typing ? <Button variant="outline" className="rounded-full" onClick={() => setTyping(true)}>{TEXT.ownPoint}</Button> : null}
      </div>
      {typing ? (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <div className="grid gap-1.5">
            <Label htmlFor={id}>{TEXT.ownPointLabel}</Label>
            <Input id={id} autoFocus autoComplete="off" maxLength={KASSENANTRAG_CHIP_MAX} value={text} onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } else if (e.key === "Escape") { setText(""); setTyping(false); } }} />
          </div>
          <Button onClick={add} disabled={!text.trim()}><Plus aria-hidden />{TEXT.ownPointAdd}</Button>
        </div>
      ) : null}
      {children}
    </fieldset>
  );
}

function Hard({ a, person }: { a: Answers; person: InsuredPerson }) {
  const q = useQuery({ queryKey: ["kassenantrag", "chips"], staleTime: 5 * 60_000, retry: false, queryFn: ({ signal }) => call("kassenantragChips", { signal }) });
  return (
    <ChipsWithOwnPoint key={person} id="ka-own" testId="ka-hard" legend={TEXT.hard} chips={chipsOf(q.data?.chips)} selected={a.hard}
      read={() => nowOf(person).hard} write={(hard) => setKa({ hard }, person)}
      // the shared list: an admin confirms it first (best effort — a failure changes nothing here)
      onOwnPoint={(text) => void call("kassenantragProposeChip", { body: { text } }).catch(() => undefined)} />
  );
}

/** „Warum reicht die vorhandene Dusche nicht aus?“ — only while a shower is ticked as existing; own points stay in this offer */
function ShowerWhy({ a }: { a: Answers }) {
  const high = isSelected(a.showerWhy, SHOWER_WHY_ENTRY);
  return (
    <ChipsWithOwnPoint id="ka-shower-own" testId="ka-shower-why" legend={TEXT.showerWhy} chips={KASSENANTRAG_SHOWER_WHY} selected={a.showerWhy}
      read={() => answersOf(offerNow()?.[KA]).showerWhy} write={(showerWhy) => setKa({ showerWhy })}>
      {high ? (
        <div className="grid gap-1.5">
          <Label htmlFor="ka-shower-entry">{TEXT.showerEntryLabel} <span className="font-normal text-muted-foreground">({TEXT.optional})</span></Label>
          <div className="flex items-center gap-2">
            <Input id="ka-shower-entry" className="w-32" inputMode="decimal" autoComplete="off" value={a.showerEntryCm}
              onChange={(e) => setKa({ showerEntryCm: e.target.value.replace(/[^\d.,]/g, "") })} />
            <span aria-hidden>cm</span>
          </div>
        </div>
      ) : null}
    </ChipsWithOwnPoint>
  );
}

/** one of a few answers as pressed chips; tapping the chosen one again clears it (a radio cannot) */
function PickOne<V extends string>({ testId, legend, options, value, onPick, wide, children }: {
  testId: string; legend: string; options: readonly { value: V; label: string }[]; value: string; onPick: (v: V) => void; wide?: boolean; children?: React.ReactNode;
}) {
  return (
    <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0" data-testid={testId}>
      <legend className="mb-2 p-0 font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={value === o.value} data-part="chip"
            className={cn(CHIP, wide && "min-w-16 justify-center", value === o.value ? CHIP_ON : CHIP_OFF, "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring")}
            onClick={() => onPick(o.value)}>{o.label}</button>
        ))}
      </div>
      {children}
    </fieldset>
  );
}

/** Ja / Nein; tapping the chosen one again clears it */
function YesNoQuestion({ testId, legend, value, onPick }: { testId: string; legend: string; value: YesNo; onPick: (v: YesNo) => void }) {
  return <PickOne testId={testId} legend={legend} options={KASSENANTRAG_YES_NO} value={value} onPick={onPick} wide />;
}

/** „Eigentum oder Miete?“ — Kundendaten's answer is the default; the landlord's consent is shown from Kundendaten, not asked again */
function Ownership({ a }: { a: Answers }) {
  const kd = (useOfferStore((s) => (s.offer as Fields | null)?.[KD]) ?? {}) as Fields;
  const shown = ownershipShown(a, kd);
  return (
    <PickOne testId="ka-ownership" legend={TEXT.ownership} options={KASSENANTRAG_OWNERSHIP} value={shown}
      onPick={(v) => setKa({ ownership: pickOwnership(answersOf(offerNow()?.[KA]).ownership, v as Ownership) })}>
      {ownershipFromKundendaten(a, kd) ? <p className="m-0 text-[0.95rem] text-muted-foreground" data-part="default">{TEXT.ownershipDefault}</p> : null}
      {shown === "miete" ? <p className="m-0" data-part="landlord">{TEXT.landlord} <strong>{landlordText(kd)}</strong></p> : null}
    </PickOne>
  );
}

/** the care questions of one person: who helps, how often, strain, upgrade */
function Care({ a, person }: { a: Answers; person: InsuredPerson }) {
  return (
    <>
      <PickOne testId="ka-helper" legend={TEXT.helper} options={KASSENANTRAG_HELPERS} value={a.helper}
        onPick={(v) => setKa({ helper: pickHelper(nowOf(person).helper, v as Helper) }, person)} />
      {asksFrequency(a) ? <PickOne testId="ka-frequency" legend={TEXT.helpFrequency} options={KASSENANTRAG_HELP_FREQUENCY} value={a.helpFrequency}
        onPick={(v) => setKa({ helpFrequency: pickFrequency(nowOf(person).helpFrequency, v as Frequency) }, person)} /> : null}
      {asksStrain(a) ? <YesNoQuestion testId="ka-strain" legend={TEXT.carerStrained} value={a.carerStrained}
        onPick={(v) => setKa({ carerStrained: pickYesNo(nowOf(person).carerStrained, v) }, person)} /> : null}
      <YesNoQuestion testId="ka-upgrade" legend={TEXT.upgradePending} value={a.upgradePending}
        onPick={(v) => setKa({ upgradePending: pickYesNo(nowOf(person).upgradePending, v) }, person)} />
    </>
  );
}

/** the bathroom: what exists, and why an existing shower is not enough (asked once, also for two persons) */
function Existing({ a }: { a: Answers }) {
  return (
    <>
      <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0" data-testid="ka-existing">
        <legend className="mb-2 p-0 font-semibold">{TEXT.existing}</legend>
        <div className="flex flex-wrap gap-2">
          {KASSENANTRAG_EXISTING.map((e) => (
            <ToggleChip key={e.value} checked={a.existing.includes(e.value)} onChange={(on) => setKa({ existing: toggleExisting(answersOf(offerNow()?.[KA]).existing, e.value as Existing, on) })}>{e.label}</ToggleChip>
          ))}
        </div>
      </fieldset>
      {showerExists(a) ? <ShowerWhy a={a} /> : null}
    </>
  );
}

function Entry({ a }: { a: Answers }) {
  const after = entryAfterCm(useOfferStore((s) => (s.offer as Fields | null)?.duschwanne));
  return (
    <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0" data-testid="ka-entry">
      <legend className="mb-2 p-0 font-semibold">{TEXT.entry}</legend>
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid w-32 gap-1.5">
          <Label htmlFor="ka-entry" className="sr-only">{TEXT.entryLabel}</Label>
          <div className="flex items-center gap-2">
            <Input id="ka-entry" aria-label={TEXT.entryLabel} inputMode="decimal" autoComplete="off" value={a.entryBeforeCm}
              onChange={(e) => setKa({ entryBeforeCm: e.target.value.replace(/[^\d.,]/g, "") })} />
            <span aria-hidden>cm</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {QUICK_PICKS.map((v) => (
            <button key={v} type="button" aria-pressed={a.entryBeforeCm === v} aria-label={`${v} cm`}
              className={cn(CHIP, "min-w-12 justify-center", a.entryBeforeCm === v ? CHIP_ON : CHIP_OFF, "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring")}
              onClick={() => setKa({ entryBeforeCm: v })}>{v}</button>
          ))}
        </div>
        <p className="m-0 flex min-h-12 items-center gap-2" data-testid="ka-after">
          <span className="text-muted-foreground">{TEXT.after}</span>
          {after === null ? <span className="text-muted-foreground">{TEXT.afterMissing}</span> : <strong>{cmText(after)}</strong>}
        </p>
      </div>
      {after !== null ? <p className="m-0 text-[0.95rem] text-muted-foreground">{TEXT.afterHint}</p> : null}
    </fieldset>
  );
}

function Photos({ a }: { a: Answers }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const id = useId();
  const [gone, setGone] = useState<string[]>([]);
  const full = a.files.length >= PHOTO_LIMIT;
  const add = async (file: File) => {
    const st = useOfferStore.getState(), opened = st.dealId;
    const key = photoKey(st.offer as Fields | null, st.dealId);
    if (!key) { setMsg(TEXT.noKey); return; }
    setMsg(""); setBusy(true);
    try {
      const photo = await reducePhoto(file);
      if (!photo) { setMsg(TEXT.reduceFailed); return; }
      const f = await call("kassenantragFileUpload", { body: { key, name: photo.name, mime: photo.mime, base64: await toBase64(photo.blob) } });
      if (useOfferStore.getState().dealId !== opened) return; // another offer was opened meanwhile
      setKa({ files: [...answersOf(offerNow()?.[KA]).files, { id: f.id, name: f.name }] });
    } catch (e) {
      setMsg(e instanceof ApiFailure ? e.message : "Das Foto konnte nicht hochgeladen werden.");
    } finally { setBusy(false); }
  };
  const remove = async (fid: string) => {
    setMsg("");
    try { await call("kassenantragFileDelete", { params: { id: fid } }); }
    catch (e) { if (!(e instanceof ApiFailure && e.status === 404)) { setMsg(e instanceof ApiFailure ? `${TEXT.removeFailed} ${e.message}` : TEXT.removeFailed); return; } } // gone already → out of the offer too
    setKa({ files: answersOf(offerNow()?.[KA]).files.filter((f) => f.id !== fid) });
  };
  return (
    <div className="grid gap-2" data-testid="ka-photos">
      <span className="font-semibold" id={`${id}-label`}>{TEXT.photo} <span className="font-normal text-muted-foreground">({TEXT.photoOptional})</span></span>
      {a.files.length ? (
        <ul className="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-4" aria-label="Fotos vom Bad">
          {a.files.map((f, i) => (
            <li key={f.id} className="relative aspect-[3/4] overflow-hidden rounded-lg border border-border bg-muted" data-testid="ka-photo">
              {/* a photo of the bath, not a product picture: it fills its box (like the before/after photos) */}
              {/* after the package is filed the photo is only in the Antragsmappe (the server deletes its copy): say so instead of a broken picture */}
              {gone.includes(f.id)
                ? <span className="grid size-full place-items-center p-2 text-center text-[0.9rem] text-muted-foreground" data-part="filed">Foto liegt in der Antragsmappe</span>
                : <img src={pathOf("kassenantragFile", { id: f.id })} alt={`Foto ${i + 1}: ${f.name}`} loading="lazy" decoding="async" className="size-full object-cover" onError={() => setGone((g) => (g.includes(f.id) ? g : [...g, f.id]))} />}
              <Button variant="secondary" size="icon" className="absolute right-1 top-1" aria-label={`Foto ${i + 1} entfernen`} onClick={() => void remove(f.id)}><X aria-hidden /></Button>
            </li>
          ))}
        </ul>
      ) : null}
      {full ? <p className="m-0 text-muted-foreground">{TEXT.photoFull}</p> : (
        <label htmlFor={`${id}-file`} aria-busy={busy}
          className={cn("flex min-h-12 w-fit cursor-pointer items-center gap-2 rounded-lg border-2 border-dashed border-input bg-card px-4 py-2 font-semibold", busy && "pointer-events-none opacity-75")}>
          {busy ? <LoaderCircle aria-hidden className="size-5 animate-spin" /> : <Camera aria-hidden className="size-5" />}
          {busy ? TEXT.photoBusy : TEXT.photoAdd}
        </label>
      )}
      <input id={`${id}-file`} data-testid="ka-photo-file" type="file" accept="image/*" capture="environment" hidden disabled={busy || full} aria-labelledby={`${id}-label`}
        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void add(file); }} />
      <span className="sr-only" aria-live="polite">{busy ? TEXT.photoBusy : ""}</span>
      {msg ? <Alert kind="error" className="my-0">{msg}</Alert> : null}
    </div>
  );
}

function StatusLine({ a, second }: { a: Answers; second: Answers | null }) {
  const kd = useOfferStore((s) => (s.offer as Fields | null)?.[KD]) as Fields | undefined;
  const s = statusOf(a, kd ?? {}, second);
  return (
    <div className="grid gap-1 rounded-lg bg-muted px-4 py-3 text-[0.95rem]" data-testid="ka-status" aria-live="polite">
      <p className="m-0"><strong>{statusLine(s)}</strong>{s.missing.length ? <> · {missingLine(s)}</> : null}</p>
    </div>
  );
}

/** „Antrag neu erstellen“: only when the deal has a Mappe already (kassenantrag-rules.ts) */
function Rebuild() {
  const dealId = rebuildDeal(useOfferStore((s) => s.dealId));
  const qc = useQueryClient();
  const key = ["kassenantrag", "status", dealId];
  const q = useQuery({ queryKey: key, enabled: !!dealId, staleTime: 30_000, retry: false, queryFn: ({ signal }) => call("kassenantragStatus", { params: { dealId: dealId! }, signal }) });
  const saving = useSaveStatus().state === "saving";
  const [running, setRunning] = useState(false);
  const [msg, setMsg] = useState<{ kind: "success" | "warning" | "error"; text: string } | null>(null);
  const s = q.data;
  if (!dealId || !s || !s.filed) return null;
  const run = async () => {
    setMsg(null); setRunning(true);
    try {
      const saved = await flushDraft(); // the server builds from the saved answers
      if (saved.state === "conflict" || saved.state === "failed") { setMsg({ kind: "error", text: saved.state === "conflict" ? REBUILD.saveConflict : REBUILD.saveFailed }); return; }
      const offerNumber = String((offerNow()?.offerNumber as string | undefined) ?? "").trim();
      const r = await call("kassenantragRebuild", { params: { dealId }, body: offerNumber ? { offerNumber } : {} });
      setMsg(rebuildDone(r));
      void qc.invalidateQueries({ queryKey: key });
    } catch (e) {
      setMsg({ kind: "error", text: e instanceof ApiFailure ? e.message : REBUILD.failed });
    } finally { setRunning(false); }
  };
  const blocked = running || saving || s.busy;
  return (
    <section className="grid gap-2 rounded-lg border-2 border-border px-4 py-3" aria-labelledby="ka-rebuild-title" data-testid="ka-rebuild">
      <h3 id="ka-rebuild-title" className="m-0 flex items-center gap-2 text-base font-semibold"><FileText aria-hidden className="size-5" />{REBUILD.title}</h3>
      <p className="m-0" data-part="explain">{rebuildExplain(s)}</p>
      {s.busy && !running ? <p className="m-0 text-muted-foreground" data-part="running">{REBUILD.running}</p> : null}
      <Button className="w-fit" variant="outline" disabled={blocked} aria-busy={running} onClick={() => void run()}>
        {running ? <LoaderCircle aria-hidden className="size-5 animate-spin" /> : null}{running ? REBUILD.busy : REBUILD.action}
      </Button>
      {msg ? <Alert kind={msg.kind === "error" ? "error" : "info"} className="my-0"><span data-part="result" data-kind={msg.kind}>{msg.text}</span></Alert> : null}
    </section>
  );
}

/** „Person 1 / Person 2“: whose care questions are shown (two insured persons, owner 2026-12-04) */
function PersonSwitch({ kd, person, onPick }: { kd: Fields; person: InsuredPerson; onPick: (p: InsuredPerson) => void }) {
  return (
    <PickOne testId="ka-person-switch" legend={TEXT.personSwitch} value={String(person)}
      options={([1, 2] as const).map((p) => ({ value: String(p) as "1" | "2", label: personLabel(kd, p) }))}
      onPick={(v) => onPick(Number(v) as InsuredPerson)}>
      <p className="m-0 text-[0.95rem] text-muted-foreground">{TEXT.personSwitchHint}</p>
    </PickOne>
  );
}

/** Versichertennummer and Geburtsdatum of the chosen person (the Kundendaten fields the documents read) */
function PersonFields({ person }: { person: InsuredPerson }) {
  const f = INSURED_FIELDS[person];
  return (
    <fieldset className="m-0 grid min-w-0 gap-3 border-0 p-0" data-testid="ka-person">
      <legend className="mb-2 p-0 font-semibold">{TEXT.person}</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <InsuredText key={f.kvnr} section={KD} name={f.kvnr} label={TEXT.insuranceNumber} placeholder="z. B. A123456789" autoComplete="off" />
        <InsuredText key={f.birth} section={KD} name={f.birth} label={TEXT.birthDate} kind="birth" />
      </div>
    </fieldset>
  );
}

/** the step „Antrag Pflegekasse“: the questions at once (no switch of its own). Two insured persons:
 *  the care questions and the person's fields per person (switch), the bathroom questions once. */
export function KassenantragStep() {
  const flag = useKassenantragOn();
  const type = useOfferType();
  const kd = (useOfferStore((s) => (s.offer as Fields | null)?.[KD]) ?? {}) as Fields;
  const two = asksSecondPerson(kd);
  const [picked, setPicked] = useState<InsuredPerson>(1);
  const person: InsuredPerson = two ? picked : 1;
  const a = useAnswers(1);
  const shown = useAnswers(person);
  const second = useAnswers(2);
  if (!showStep(flag, type, kd)) return null; // the frame sends the address on to the first step
  return (
    <Card aria-labelledby="ka-title" data-testid="kassenantrag">
      <div className="grid gap-1">
        <CardTitle id="ka-title" className="m-0">{TEXT.title}</CardTitle>
        <p className="m-0 text-muted-foreground">{TEXT.hint}</p>
      </div>
      {two ? <PersonSwitch kd={kd} person={person} onPick={setPicked} /> : null}
      <Hard a={shown} person={person} />
      <Care a={shown} person={person} />
      <PersonFields person={person} />
      <Existing a={a} />
      <Entry a={a} />
      <Ownership a={a} />
      <Photos a={a} />
      <Internal><StatusLine a={a} second={two ? second : null} /></Internal>
      <Internal><Rebuild /></Internal>
    </Card>
  );
}

/** „Name der Krankenkasse“ of the main person: free text, with suggestions from the Pflegekassen
 *  list while typing (Badumbau, switch on). A picked one may fill the empty address (pickKasse). */
export function KasseNameField() {
  const value = useOfferField<string>(KD, "kassenkundeName") ?? "";
  const q = useQuery({ queryKey: ["kassenantrag", "kassen"], staleTime: 60 * 60_000, retry: false, queryFn: ({ signal }) => call("pflegekassen", { signal }) });
  const list: readonly Pflegekasse[] = q.data?.kassen?.length ? q.data.kassen : PFLEGEKASSEN;
  const [open, setOpen] = useState(false);
  const found = open ? kasseSuggestions(value, list) : [];
  const set = (fields: Fields) => useOfferStore.getState().patch(KD as never, fields as never);
  const pick = (k: Pflegekasse) => {
    const kd = ((offerNow()?.[KD] ?? {}) as Fields);
    set(pickKasse(k, kd.kk_krankenkasseAdresse));
    setOpen(false);
  };
  const id = `${KD}-kassenkundeName`;
  return (
    <div className="relative grid gap-1.5" data-testid="ka-kasse"
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false); }}>
      <Label htmlFor={id}>Name der Krankenkasse</Label>
      <Input id={id} name="kassenkundeName" placeholder="z. B. AOK Nord" autoComplete="off" value={value}
        role="combobox" aria-expanded={found.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list"
        onChange={(e) => { set({ kassenkundeName: e.target.value }); setOpen(true); }}
        onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }} />
      {found.length ? (
        <ul id={`${id}-list`} role="listbox" aria-label="Vorschläge aus der Kassenliste" className="m-0 grid list-none gap-0 rounded-lg border-2 border-border bg-card p-1 shadow">
          {found.map((k) => (
            <li key={k.id} role="option" aria-selected={false}>
              <button type="button" className="flex min-h-12 w-full items-center rounded-md px-3 text-left hover:bg-muted focus-visible:outline-3 focus-visible:outline-ring"
                onMouseDown={(e) => e.preventDefault()} onClick={() => pick(k)}>{k.name}</button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
