// Kassenantrag vor Ort — the step „Antrag Pflegekasse“ (route `Kassenantrag`, right before the Angebotscheck)
// and the Kasse suggestions of Kundendaten (rules and stored fields: kassenantrag-rules.ts). The step
// exists only while the server's switch is on, for a Badumbau of a Kassenkunde who answered in
// Kundendaten „Antrag … gestellt?“ Nein and „Darf EmC2 … stellen?“ Ja (owner 2026-12-02; those two
// answers are the switch — the step has none of its own). Nothing on it is required and nothing blocks „Weiter“.
// The questions are asked together with the customer and stay visible in the Kundenmodus; the
// status line for the office is internal.
import { useQuery } from "@tanstack/react-query";
import { pathOf } from "@oc/api-contract";
import { PFLEGEKASSEN, KASSENANTRAG_CHIP_MAX, KASSENANTRAG_CONSENT_DRAFT, KASSENANTRAG_EXISTING, KASSENANTRAG_HELPERS, type Pflegekasse } from "@oc/domain";
import { Camera, LoaderCircle, Plus, X } from "lucide-react";
import { useId, useState } from "react";
import { ApiFailure, call } from "../../../shared/api/index.js";
import { useKassenantragOn } from "../../../shared/lib/feature-flags.js";
import { Alert, Button, CHIP, CHIP_OFF, CHIP_ON, Card, CardTitle, Check, Input, Label, cn } from "../../../shared/ui/index.js";
import { Internal } from "../../../shared/ui/internal.js";
import { useOfferField, useOfferStore, useOfferType } from "../../offer/index.js";
import { OfferText } from "../fields.js";
import { InsuredText } from "./InsuredText.js";
import {
  KA, PHOTO_LIMIT, QUICK_PICKS, TEXT, addOwnPoint, answersOf, chipsOf, cmText, entryAfterCm, kasseSuggestions, missingLine,
  isSelected, ownPoints, photoKey, pickHelper, pickKasse, showStep, statusLine, statusOf, toggleExisting, toggleHard, type Answers, type Existing, type Helper,
} from "./kassenantrag-rules.js";
import { reducePhoto } from "./photo-reduce.js";
import { toBase64 } from "./uploads.js";

const KD = "Kundendaten";
type Fields = Record<string, unknown>;
const offerNow = (): Fields | null => useOfferStore.getState().offer as Fields | null;
/** the answers with `changes` applied — always the whole object (other keys of it are kept). Every
 *  answer given on the step stores `on: true` (the stored shape stays that of the former card switch,
 *  which the server's Antragsmappe reads as `cardOn`). */
function setKa(changes: Partial<Answers>) {
  const cur = (offerNow()?.[KA] ?? {}) as Fields;
  useOfferStore.getState().setTop({ [KA]: { ...cur, ...answersOf(cur), ...changes, on: true } });
}
const useAnswers = (): Answers => answersOf(useOfferStore((s) => (s.offer as Fields | null)?.[KA]));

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

function Hard({ a }: { a: Answers }) {
  const q = useQuery({ queryKey: ["kassenantrag", "chips"], staleTime: 5 * 60_000, retry: false, queryFn: ({ signal }) => call("kassenantragChips", { signal }) });
  const chips = chipsOf(q.data?.chips);
  const own = ownPoints(a.hard, chips);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState("");
  const add = () => {
    const r = addOwnPoint(answersOf(offerNow()?.[KA]).hard, chips, text);
    setText(""); setTyping(false);
    setKa({ hard: r.hard });
    // the shared list: an admin confirms it first (best effort — a failure changes nothing here)
    if (r.text) void call("kassenantragProposeChip", { body: { text: r.text } }).catch(() => undefined);
  };
  const set = (t: string, on: boolean) => setKa({ hard: toggleHard(answersOf(offerNow()?.[KA]).hard, t, on) });
  return (
    <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0" data-testid="ka-hard">
      <legend className="mb-2 p-0 font-semibold">{TEXT.hard}</legend>
      <div className="flex flex-wrap gap-2">
        {[...chips, ...own].map((c) => <ToggleChip key={c} checked={isSelected(a.hard, c)} onChange={(on) => set(c, on)}>{c}</ToggleChip>)}
        {!typing ? <Button variant="outline" className="rounded-full" onClick={() => setTyping(true)}>{TEXT.ownPoint}</Button> : null}
      </div>
      {typing ? (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2">
          <div className="grid gap-1.5">
            <Label htmlFor="ka-own">{TEXT.ownPointLabel}</Label>
            <Input id="ka-own" autoFocus autoComplete="off" maxLength={KASSENANTRAG_CHIP_MAX} value={text} onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } else if (e.key === "Escape") { setText(""); setTyping(false); } }} />
          </div>
          <Button onClick={add} disabled={!text.trim()}><Plus aria-hidden />{TEXT.ownPointAdd}</Button>
        </div>
      ) : null}
    </fieldset>
  );
}

function HelperAndExisting({ a }: { a: Answers }) {
  return (
    <>
      <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0" data-testid="ka-helper">
        <legend className="mb-2 p-0 font-semibold">{TEXT.helper}</legend>
        <div className="flex flex-wrap gap-2">
          {KASSENANTRAG_HELPERS.map((h) => (
            // one of three; tapping the chosen one again clears it (a radio cannot)
            <button key={h.value} type="button" aria-pressed={a.helper === h.value} data-part="chip"
              className={cn(CHIP, a.helper === h.value ? CHIP_ON : CHIP_OFF, "focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-ring")}
              onClick={() => setKa({ helper: pickHelper(answersOf(offerNow()?.[KA]).helper, h.value as Helper) })}>{h.label}</button>
          ))}
        </div>
      </fieldset>
      <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0" data-testid="ka-existing">
        <legend className="mb-2 p-0 font-semibold">{TEXT.existing}</legend>
        <div className="flex flex-wrap gap-2">
          {KASSENANTRAG_EXISTING.map((e) => (
            <ToggleChip key={e.value} checked={a.existing.includes(e.value)} onChange={(on) => setKa({ existing: toggleExisting(answersOf(offerNow()?.[KA]).existing, e.value as Existing, on) })}>{e.label}</ToggleChip>
          ))}
        </div>
      </fieldset>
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

function StatusLine({ a }: { a: Answers }) {
  const kd = useOfferStore((s) => (s.offer as Fields | null)?.[KD]) as Fields | undefined;
  const s = statusOf(a, kd ?? {});
  return (
    <div className="grid gap-1 rounded-lg bg-muted px-4 py-3 text-[0.95rem]" data-testid="ka-status" aria-live="polite">
      <p className="m-0"><strong>{statusLine(s)}</strong>{s.missing.length ? <> · {missingLine(s)}</> : null}</p>
      {!s.consent ? <p className="m-0">{TEXT.noConsent}</p> : null}
    </div>
  );
}

/** the step „Antrag Pflegekasse“: the questions at once (no switch of its own) */
export function KassenantragStep() {
  const flag = useKassenantragOn();
  const type = useOfferType();
  const kd = useOfferStore((s) => (s.offer as Fields | null)?.[KD]);
  const a = useAnswers();
  if (!showStep(flag, type, kd)) return null; // the frame sends the address on to the first step
  return (
    <Card aria-labelledby="ka-title" data-testid="kassenantrag">
      <div className="grid gap-1">
        <CardTitle id="ka-title" className="m-0">{TEXT.title}</CardTitle>
        <p className="m-0 text-muted-foreground">{TEXT.hint}</p>
      </div>
      <Hard a={a} />
      <HelperAndExisting a={a} />
      <Entry a={a} />
      <Photos a={a} />
      <fieldset className="m-0 grid min-w-0 gap-3 border-0 p-0" data-testid="ka-person">
        <legend className="mb-2 p-0 font-semibold">{TEXT.person}</legend>
        {/* the Kundendaten fields the other offer types ask (documents and the Antragsmappe read them) */}
        <div className="grid gap-3 sm:grid-cols-2">
          <InsuredText section={KD} name="kk_versichertennr" label={TEXT.insuranceNumber} placeholder="z. B. A123456789" autoComplete="off" />
          <InsuredText section={KD} name="kk_geburtsdatum" label={TEXT.birthDate} type="date" />
        </div>
      </fieldset>
      <Check id="ka-consent" checked={a.consent} onChange={(consent) => setKa({ consent })}>{KASSENANTRAG_CONSENT_DRAFT}</Check>
      <Internal><StatusLine a={a} /></Internal>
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
