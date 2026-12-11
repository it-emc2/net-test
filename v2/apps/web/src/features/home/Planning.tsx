// „Heutige Termine Planung“ + the offer picker + „Kunde nicht erreicht“, as today's Hauptmenü, on the lean
// planning API. Starting an offer from an appointment: the customer data goes into Kundendaten, for Alltagshilfe also the Reisezone (planning-rules.ts).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Car, Coffee, House, Mail, MapPin, Phone, PhoneOff, RefreshCw, Route, TriangleAlert, X, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { CONTACT_DEALS, TODAY_KEY, call, ApiFailure, contactDealsQuery, dealCustomerQuery, todayQuery, type ContactDeal } from "../../shared/api/index.js";
import { Alert, Button, Card, CardTitle, cn } from "../../shared/ui/index.js";
import { toast } from "../../shared/ui/toaster.js";
import type { DealDraftResponse, DealRelation, HomeSearchRow } from "@oc/api-contract";
import { dealNumberTop, isNewOfferType, isSecondOfferType, type NewOfferType, type SecondOfferType } from "@oc/domain";
import {
  SWITCH_TEXT, customerName, keepSwitchPending, newCreationId, newTempKey, openSecondOffer, prefillNextOffer, readSwitchPending, relatedKey, relatedOfType,
  switchOutcomeOf, switchedPath, typeTitle, useOfferStore, variantsKey, type SecondOfferSource,
} from "../offer/index.js";
import { ahZoneMinutes, cancelled, chargeOf, clock, departure, enrichmentOf, enrichmentOfCustomer, enrichmentPatch, fullRouteHref, pause, phoneHref, prefill, routeHref, searchEntries, slotLabel, sourceIds, sourceLabel, slotNumbers, subtitle, todayModel, typeTone, type PlanningEntry, type TodayPayload } from "./planning-rules.js";
import { Modal } from "./Modal.js";
import { DealStart } from "./HomeSearch.js";
import { OPEN_TEXT, decideOpen, variantPath, type OpenVariant } from "./open-rules.js";
import { DEAL_DOCS_WAIT_MS, TEXT, autosavedButton, storedFirst, within } from "./search-rules.js";

const DEAL_URL = (id: string) => `https://emczwei.bitrix24.de/crm/deal/details/${encodeURIComponent(id)}/`;
/** Anrufen opens the customer's Bitrix contact card: a call started there goes through Bitrix telephony and is logged to the contact (U-060) */
const CONTACT_URL = (id: string) => `https://emczwei.bitrix24.de/crm/contact/details/${encodeURIComponent(id)}/`;

/** today's plan from the lean API; pushed updates (event „today“) replace it. `live`: the stream is connected. */
export function useToday() {
  const qc = useQueryClient();
  const q = useQuery({ ...todayQuery, select: (d) => d as TodayPayload });
  const [live, setLive] = useState(true);
  useEffect(() => {
    if (typeof EventSource !== "function" || navigator.onLine === false) return;
    const es = new EventSource("/api/planning/v2/today/stream");
    es.onopen = () => setLive(true);
    es.onerror = () => setLive(false);
    es.addEventListener("today", ((ev: MessageEvent) => { try { const p = JSON.parse(ev.data as string) as TodayPayload; if (p?.plan) { qc.setQueryData(TODAY_KEY, p); setLive(true); } } catch { /* not a plan */ } }) as EventListener);
    return () => es.close();
  }, [qc]);
  return { q, live };
}

/** Starts a new offer of `type` from an appointment (the picker's answer). */
export function useStartFromAppointment() {
  const nav = useNavigate();
  const qc = useQueryClient();
  return (e: PlanningEntry, type: string) => {
    const { kunde, auftragId } = prefill(e);
    const key = e.importDealId ? String(e.importDealId) : newTempKey();
    // the Bitrix contact: Anrede + empty fields, in the background (the offer opens without waiting)
    const contact = (async () => {
      // the deal: ONE Bitrix request on the server, and Kundendaten gets the same answer without asking again
      const deal = e.importDealId ? await qc.fetchQuery(dealCustomerQuery(String(e.importDealId))).then((r) => r.customer, () => null) : null;
      if (deal) return enrichmentOfCustomer(deal);
      const c = e.contactId ? await call("bitrixContact", { params: { id: String(e.contactId) } }).then((r) => r.result ?? null, () => null) : null;
      return c ? enrichmentOf(c) : null;
    })();
    // an appointment without deal: the contact's deals (today's fetchAndSetDeal) — one becomes the
    // offer's deal number, several wait in Kundendaten's pick list „Deal:“
    const contactId = !e.importDealId && e.contactId ? String(e.contactId) : "";
    const deals = contactId ? qc.fetchQuery(contactDealsQuery(contactId)).catch(() => [] as ContactDeal[]) : null;
    prefillNextOffer(key, () => {
      const st = useOfferStore.getState(), o = st.offer as Record<string, any>;
      st.patch("Kundendaten", kunde as never);
      st.setTop({ auftragId: auftragId || undefined, mail: { ...(o.mail ?? {}), auftragId }, postal: { ...(o.postal ?? {}), auftragId } });
      // Alltagshilfe: the planner's Reisezone, as if its button had been tapped (the steps chunk is loading for this offer anyway)
      const zoneMin = type === "ah" ? ahZoneMinutes(e.zone) : null;
      if (zoneMin) void import("../steps/index.js").then((m) => m.preselectAhZone(key, zoneMin));
      void contact.then((f) => {
        const now = useOfferStore.getState();
        if (!f || now.dealId !== key) return; // the offer was left meanwhile
        const patch = enrichmentPatch(f, (now.offer as Record<string, any>).Kundendaten ?? {});
        if (Object.keys(patch).length) now.patch("Kundendaten", patch as never);
      });
      void deals?.then((list) => {
        const now = useOfferStore.getState();
        if (now.dealId !== key || !now.offer) return; // the offer was left meanwhile
        if (list.length === 1) now.setTop(dealNumberTop(now.offer as Record<string, any>, list[0]!.id));
        else if (list.length > 1) now.remember(CONTACT_DEALS, { contactId, deals: list });
      });
    });
    nav(`/deal/${key}/${type}`);
  };
}

// today's order of the picker (PLANNING_OFFER_TYPES)
const TYPES: [string, string][] = [["bu", "Badumbau"], ["bwt", "Badewannentür"], ["bl", "Badelift"], ["hl", "Handlauf"], ["ah", "Alltagshilfe"], ["wd", "Winterdienst"], ["hms", "Hausmeister-Service"]];

export { Modal };

/** what the picker shows when the deal already has an offer of ANOTHER type (ADR 027 B: no silent redirect) */
interface Choice { type: NewOfferType; dealId: string; existing: NewOfferType; variantId?: string | undefined; customer: string; related: readonly DealRelation[]; same?: { dealId: string } | undefined }

/** the stored drafts/offers shown before the deal opens (U-063) */
interface Stored { type: string; rows: HomeSearchRow[]; draft: DealDraftResponse | null }
/** „Welche Angebotsart möchten Sie öffnen?“ — also what a tap in the week calendar opens.
 *  U-173 (replaces the overview of U-073): a deal with variants follows ONE decision (open-rules.ts) —
 *  a variant of the picked type opens directly; another type on a deal where nothing was sent becomes
 *  a new variant of this deal („Angebotsart wechseln“, no question); where something was sent or
 *  signed, the confirmation of „Weiteres Angebot — als neuer Deal“. The wanted type under another
 *  Auftrag of this customer (owner 2026-12-08) is still offered first.
 *  U-063: otherwise a deal with stored drafts/offers lists them first (before a new empty offer, and
 *  also when the deal has an autosaved draft); without any, or when a lookup fails or is slow, as before. */
export function OfferPicker({ entry, onClose }: { entry: PlanningEntry; onClose: () => void }) {
  const start = useStartFromAppointment();
  const qc = useQueryClient();
  const nav = useNavigate();
  const deal = entry.importDealId ? String(entry.importDealId) : "";
  // asked when the picker opens, so a tap does not wait for it: the deal's draft (its type), its related deals and its stored drafts/offers
  const draftQuery = { queryKey: ["picker-draft", deal], queryFn: () => call("dealDraft", { params: { dealId: deal } }), staleTime: 30_000, retry: false } as const;
  const relatedQuery = { queryKey: relatedKey(deal), queryFn: () => call("dealRelated", { params: { dealId: deal } }), staleTime: 5_000, retry: false } as const;
  const docsQuery = { queryKey: ["picker-docs", deal], queryFn: () => call("homeByDeal", { params: { dealId: deal } }).then((r) => r.rows), staleTime: 30_000, retry: false } as const;
  // the same list as the offer's variant panel (shared cache)
  const variantsQuery = { queryKey: variantsKey(deal), queryFn: () => call("dealVariants", { params: { dealId: deal } }), staleTime: 5_000, retry: false } as const;
  useQuery({ ...draftQuery, enabled: !!deal });
  useQuery({ ...relatedQuery, enabled: !!deal });
  useQuery({ ...docsQuery, enabled: !!deal });
  useQuery({ ...variantsQuery, enabled: !!deal });
  const [choice, setChoice] = useState<Choice | null>(null);
  const [stored, setStored] = useState<Stored | null>(null);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState(""); // a refusal of „Angebotsart wechseln“
  /** today's way on: start the offer, or the choice of ADR 027 B when the deal's draft is of another type */
  const proceed = async (t: NewOfferType, d: DealDraftResponse | null) => {
    // no draft yet, or it cannot be asked (offline): as before — the offer frame opens the deal's own offer and says so
    if (!d || d.offerType === t || !isNewOfferType(d.offerType)) { start(entry, t); onClose(); return; }
    setBusy(t);
    const rel = await qc.fetchQuery(relatedQuery).then((r) => r.related, () => d.related ?? []);
    const same = relatedOfType(rel.map((r) => ({ ...r, createdAt: String(r.createdAt) })), t);
    setBusy("");
    setChoice({ type: t, dealId: deal, existing: d.offerType, variantId: d.variantId, customer: customerName((d.payload as Record<string, any>).Kundendaten), related: d.related ?? [], same: same ? { dealId: same.dealId } : undefined });
  };
  /** the source of a new variant / a new deal: the variant opened last, with the customer of the deal's draft */
  const sourceOf = (from: OpenVariant, d: DealDraftResponse): SecondOfferSource => ({
    dealId: deal, type: (isNewOfferType(from.offerType) ? from.offerType : d.offerType) as NewOfferType, variantId: from.variantId,
    customer: customerName((d.payload as Record<string, any>).Kundendaten), inOffer: false, related: d.related ?? [],
  });
  /** U-173: a new variant of type `t` on this deal („Angebotsart wechseln“, ADR 030) without a question; exactly once by its creation id */
  const switchHere = async (source: SecondOfferSource, t: SecondOfferType) => {
    // a switch of this deal whose answer was lost on this device: the dialog continues it with the same id
    if (readSwitchPending(deal)) { setBusy(""); onClose(); openSecondOffer(source, t); return; }
    const creationId = newCreationId();
    try {
      const r = await call("switchOfferType", { params: { dealId: deal }, body: { offerType: t, creationId, ...(source.variantId ? { variantId: source.variantId } : {}) } });
      void qc.invalidateQueries({ queryKey: variantsKey(deal) });
      nav(switchedPath(r)); onClose();
      toast.success(SWITCH_TEXT.switched(r.variantName));
    } catch (err) {
      const o = switchOutcomeOf(err);
      setBusy("");
      if (o.kind === "final") { setNote(o.message); return; }
      // the outcome is unknown: kept on the device; the dialog offers „Erneut versuchen“ with the same id
      keepSwitchPending({ creationId, dealId: deal, offerType: t, message: o.message });
      onClose(); openSecondOffer(source, t);
    }
  };
  const pickType = async (t: string) => {
    if (busy) return;
    if (!deal || !isNewOfferType(t)) { start(entry, t); onClose(); return; }
    setBusy(t);
    const docs = qc.fetchQuery(docsQuery);
    docs.catch(() => {}); // a failing lookup only means: as before
    const vars = qc.fetchQuery(variantsQuery).then((r) => r.variants);
    vars.catch(() => {});
    setNote("");
    const d = await qc.fetchQuery(draftQuery).catch(() => null);
    const [rows, list] = await Promise.all([within(docs, DEAL_DOCS_WAIT_MS), d ? within(vars, DEAL_DOCS_WAIT_MS) : Promise.resolve(null)]);
    // U-173: the deal's variants known → one decision, no overview
    const o = d && list?.length ? decideOpen(list, t) : null;
    if (o?.kind === "open") { nav(variantPath(deal, o.variant)); onClose(); return; }
    if (d && (o?.kind === "switch" || o?.kind === "new-deal")) {
      const rel = await qc.fetchQuery(relatedQuery).then((r) => r.related, () => d.related ?? []);
      const same = relatedOfType(rel.map((r) => ({ ...r, createdAt: String(r.createdAt) })), t);
      if (same) { setBusy(""); setChoice({ type: t, dealId: deal, existing: d.offerType as NewOfferType, variantId: d.variantId, customer: "", related: [], same: { dealId: same.dealId } }); return; }
      const source = sourceOf(o.from, d);
      if (o.kind === "new-deal") { setBusy(""); onClose(); openSecondOffer(source, o.type, { way: "new-deal", lead: OPEN_TEXT.newDealLead(deal, typeTitle(o.type)) }); return; }
      await switchHere(source, o.type);
      return;
    }
    if (rows && storedFirst(rows, String((d?.payload as Record<string, unknown> | undefined)?.offerNumber ?? ""))) { setBusy(""); setStored({ type: t, rows, draft: d }); return; }
    setBusy("");
    await proceed(t, d);
  };
  if (stored && !choice) {
    const t = stored.type as NewOfferType, d = stored.draft;
    const other = !!d && isNewOfferType(d.offerType) && d.offerType !== t;
    const info = d ? { offerType: d.offerType, updatedAt: String(d.updatedAt), revision: d.revision, title: typeTitle(d.offerType) } : null;
    return (
      <Modal title={TEXT.storedTitle} onClose={onClose} wide>
        <DealStart dealId={deal} rows={stored.rows} draft={info}
          continueLabel={other ? `Weiter mit ${typeTitle(t)}` : info ? autosavedButton(info) : `Neues leeres Angebot beginnen (${typeTitle(t)})`}
          onContinue={() => void proceed(t, d)} onBack={() => setStored(null)} />
      </Modal>
    );
  }
  if (choice) {
    const has = typeTitle(choice.existing), want = typeTitle(choice.type);
    // the wanted offer exists under another Auftrag of this customer (owner 2026-12-08): only that one is offered
    if (choice.same) {
      const same = choice.same;
      return (
        <Modal title={`Gespeichertes Angebot ${want} öffnen`} onClose={onClose}>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3" data-testid="picker-choice">
            <p className="m-0" data-testid="picker-same">Das Angebot {want} dieses Kunden ist unter einer eigenen Auftragsnummer gespeichert: Auftrag {same.dealId}. Unter Auftrag {choice.dealId} liegt das Angebot {has}.</p>
            <Button size="lg" className="h-auto min-h-14 whitespace-normal" data-action="open-same" onClick={() => { nav(`/deal/${same.dealId}/${choice.type}`); onClose(); }}>Angebot {want} öffnen (Auftrag {same.dealId})</Button>
          </div>
        </Modal>
      );
    }
    return (
      <Modal title="Angebot öffnen oder weiteres anlegen?" onClose={onClose}>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3" data-testid="picker-choice">
          <p className="m-0">Zu Auftrag {choice.dealId} gibt es bereits ein Angebot {has}.</p>
          <Button size="lg" className="h-auto min-h-14 whitespace-normal" data-action="open-existing" onClick={() => { nav(`/deal/${choice.dealId}/${choice.existing}`); onClose(); }}>Bestehendes Angebot ({has}) öffnen</Button>
          {/* Winterdienst / Hausmeister-Service cannot be a „Weiteres Angebot“ (SECOND_OFFER_TYPES) */}
          {isSecondOfferType(choice.type) ? <Button size="lg" variant="outline" className="h-auto min-h-14 whitespace-normal" data-action="second-offer"
            onClick={() => { if (isSecondOfferType(choice.type)) openSecondOffer({ dealId: choice.dealId, type: choice.existing, variantId: choice.variantId, customer: choice.customer, inOffer: false, related: choice.related }, choice.type); onClose(); }}>
            Weiteres Angebot ({want}) für diesen Kunden anlegen
          </Button> : null}
          <Button variant="ghost" className="justify-self-start" onClick={() => setChoice(null)}>Zurück</Button>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title="Welche Angebotsart möchten Sie öffnen?" onClose={onClose} wide>
      <p className="m-0 text-muted-foreground">{entry.name || "Unbekannt"} · {entry.address || "Ort unbekannt"}</p>
      {note ? <div data-testid="picker-note"><Alert kind="error" className="my-0">{note}</Alert></div> : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {TYPES.map(([t, title]) => <Button key={t} variant="outline" size="lg" className="h-auto min-h-20 flex-col" data-offer-key={t} disabled={!!busy} onClick={() => void pickType(t)}>{busy === t ? "Einen Moment …" : title}</Button>)}
      </div>
    </Modal>
  );
}

const REASONS = ["Kunde nicht erreichbar", "Kunde war nicht zu Hause", "Termin vom Kunden abgesagt", "Kunde wünscht neuen Termin", "Falsche / ungültige Kontaktdaten", "Sonstiges"];
function NoContact({ dealId, onClose, onMoved }: { dealId: string; onClose: () => void; onMoved: () => void }) {
  const [picked, setPicked] = useState<string[]>([REASONS[0]!]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    const reasons = picked.length ? picked : [REASONS[0]!], n = note.trim();
    const comment = reasons.length === 1 ? `📵 Termin nicht zustande gekommen – ${reasons[0]}${n ? `\n${n}` : ""}` : `📵 Termin nicht zustande gekommen:\n${reasons.map((r) => `• ${r}`).join("\n")}${n ? `\n${n}` : ""}`;
    setBusy(true);
    try {
      const r = await call("moveBesichtigung", { params: { id: dealId }, body: { comment, reason: reasons.join(", ") + (n ? ` – ${n}` : "") } });
      onMoved(); onClose();
      if (r.commentFailed) toast.error("Deal verschoben — Kommentar konnte nicht gespeichert werden.");
      else if (r.plannerSynced === false) toast.error("Deal verschoben — Routenplaner nicht aktualisiert, bitte Innendienst informieren.");
      else toast.success("Deal auf „Besichtigungstermin vereinbaren“ verschoben.");
    } catch (e) { setBusy(false); toast.error(`Fehler: ${e instanceof ApiFailure ? e.message : "Verschieben fehlgeschlagen."}`); }
  };
  return (
    <Modal title="Kunde nicht erreicht" onClose={onClose}>
      <p className="m-0 text-muted-foreground">Der Deal wird zurück auf „Besichtigungstermin vereinbaren“ verschoben und der Grund als Kommentar hinterlegt.</p>
      <fieldset className="m-0 grid gap-2 border-0 p-0"><legend className="mb-1 font-semibold">Grund</legend>
        {REASONS.map((r) => (
          <label key={r} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border-2 border-input px-3 has-[:checked]:border-primary has-[:checked]:bg-accent-weak">
            <input type="checkbox" className="size-5 accent-[var(--primary)]" checked={picked.includes(r)} onChange={(e) => setPicked(e.target.checked ? [...picked, r] : picked.filter((x) => x !== r))} />{r}
          </label>
        ))}
      </fieldset>
      <label className="grid gap-1.5 font-semibold">Kommentar (optional)
        <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Zusätzliche Anmerkung …" className="rounded-lg border-2 border-input bg-card p-3 text-base font-normal" />
      </label>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>Abbrechen</Button>
        <Button disabled={busy} onClick={() => void submit()}>{busy ? "Verschiebe…" : "Verschieben & kommentieren"}</Button>
      </div>
    </Modal>
  );
}

const TONE: Record<string, string> = { bu: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200", bwt: "bg-cyan-100 text-cyan-900 dark:bg-cyan-950 dark:text-cyan-200", hl: "bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200", ah: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200", hms: "bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200", manual: "bg-muted text-foreground" };
export const Chip = ({ children, tone = "manual", className }: { children: ReactNode; tone?: string; className?: string }) => <span className={cn("inline-flex min-h-7 items-center rounded-full px-3 text-[0.95rem] font-semibold", TONE[tone], className)}>{children}</span>;

const Row = ({ children, className, ...p }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) => <div {...p} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-4 py-2.5", className)}>{children}</div>;
const kmOf = (km?: number) => (km != null && km > 0 ? ` · ${Math.round(km)} km` : "");

/** „Slot n“ of an appointment: large, bold, inverted — readable at arm's length in the car */
function SlotBadge({ slot }: { slot: number | undefined }) {
  if (slot === undefined) return null; // cancelled: no slot
  return (
    <span data-testid="slot" className="rounded-md bg-foreground px-2 py-0.5 text-lg font-bold leading-tight text-background">
      {slotLabel(slot)}
    </span>
  );
}

/** address note + customer note: muted, two lines, the whole text on tap (and as tooltip) */
function Notes({ e }: { e: PlanningEntry }) {
  const [open, setOpen] = useState(false);
  const text = [e.adresshinweise, e.hinweise].filter(Boolean).join("\n");
  if (!text) return null;
  return (
    <button type="button" title={text} aria-expanded={open} data-testid="notes" onClick={(ev) => { ev.stopPropagation(); setOpen(!open); }}
      className="flex min-h-11 cursor-pointer items-start gap-2 rounded-lg bg-muted px-3 py-2 text-left text-muted-foreground">
      <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" /><span className={cn("whitespace-pre-line", !open && "line-clamp-2")}>{text}</span>
    </button>
  );
}

/** U-176: the Bitrix „Quelle“ of the day's appointments, ONE ask for all of them, after the list is
 *  shown; a failure or a slow answer only means no line (no retry, no error) */
function useLeadSources(entries: readonly PlanningEntry[]) {
  const ids = useMemo(() => sourceIds(entries), [entries]);
  const q = useQuery({
    queryKey: ["lead-sources", ids.deals.join(","), ids.contacts.join(",")],
    queryFn: ({ signal }) => call("leadSources", { query: new URLSearchParams({ deals: ids.deals.join(","), contacts: ids.contacts.join(",") }).toString(), signal }),
    enabled: ids.deals.length + ids.contacts.length > 0,
    staleTime: 10 * 60_000, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  return q.data;
}

/** „Quelle: …“ under the subtitle: muted like it, one line, the whole text as tooltip */
function Source({ label }: { label: string }) {
  if (!label) return null;
  return <div data-testid="appt-source" title={`Quelle: ${label}`} className="truncate text-muted-foreground">Quelle: {label}</div>;
}

export function PlanningToday({ onPick }: { onPick: (e: PlanningEntry) => void }) {
  const { q, live } = useToday();
  const [search, setSearch] = useState("");
  const [active, setActive] = useState<string | null>(null);
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const [noShow, setNoShow] = useState<string | null>(null);
  const { plan, entries, dateLabel, home } = useMemo(() => todayModel(q.data), [q.data]);
  const shown = useMemo(() => searchEntries(entries, search), [entries, search]);
  // numbered on the whole day, so the search never changes a slot
  const slots = useMemo(() => slotNumbers(entries), [entries]);
  const sources = useLeadSources(entries);
  const mark = (id: string) => setDone((d) => new Set(d).add(id));
  // a saved draft or offer of the deal hides „Termin hat nicht statt gefunden.“ (own database, once per deal)
  const checked = useRef(new Set<string>());
  useEffect(() => {
    for (const e of entries) {
      const id = String(e.importDealId ?? "");
      if (!id || checked.current.has(id)) continue;
      checked.current.add(id);
      void call("offersByDeal", { params: { dealId: id } }).then((l) => { if (l.length) mark(id); }, () => undefined);
    }
  }, [entries]);
  const first = shown[0], last = [...shown].reverse().find((e) => !cancelled(e)); // the day ends with the last appointment that takes place
  const route = fullRouteHref(entries, home?.address ?? ""), p = pause(plan?.pause, shown);
  const open = (e: PlanningEntry) => { void call("logAction", { body: { event: "termin_opened", dealId: e.importDealId || "" } }).catch(() => undefined); setActive(e.entryId); onPick(e); };
  const updated = plan?.generatedAt ? new Date(plan.generatedAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) : "";
  const meta = q.isPending ? "Lade Termine…" : q.isError ? "Planungsdaten konnten nicht geladen werden" : `${entries.length} Termin(e) für ${dateLabel}${updated ? ` · aktualisiert ${updated}` : ""}`;
  const asked = async (e: PlanningEntry) => {
    const id = String(e.importDealId);
    const saved = await call("offersByDeal", { params: { dealId: id } }).then((l) => l.length > 0, () => false);
    if (saved) mark(id); else setNoShow(id);
  };
  const charge = chargeOf(plan?.charge), dep = departure(plan?.departure), homeName = home?.name || "Firma";
  const lastEnd = last && last.manualStartMinutes != null && last.duration ? last.manualStartMinutes + last.duration : null;
  const retMin = last?.driveAfter?.min;
  return (
    <Card data-testid="home-appointments" aria-labelledby="planning-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <CardTitle id="planning-title">Heutige Termine Planung</CardTitle>
          <p className="m-0 flex items-center gap-2" aria-live="polite" data-testid="planning-meta">
            <span aria-hidden className={cn("size-3 rounded-full", q.isError ? "bg-destructive" : q.isPending ? "bg-muted-foreground" : live ? "bg-step-done" : "bg-amber-500")} />{meta}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <input type="text" aria-label="Termine suchen" placeholder="Name, Ort, Telefon, E-Mail…" autoComplete="off" data-lpignore="true" data-1p-ignore="true" value={search} onChange={(e) => setSearch(e.target.value)} className="h-12 w-64 rounded-lg border-2 border-input bg-card pl-3 pr-12 text-base" />
            {search ? <button type="button" aria-label="Suche löschen" onClick={() => setSearch("")} className="absolute right-0.5 top-0.5 grid size-11 place-items-center"><X aria-hidden className="size-5" /></button> : null}
          </div>
          {route ? <Button asChild variant="secondary"><a href={route} target="_blank" rel="noopener" title="Alle heutigen Termine + Rückfahrt zur Firma als eine Route öffnen"><Route aria-hidden />Route (Google)</a></Button>
            : <Button variant="secondary" disabled aria-disabled><Route aria-hidden />Route (Google)</Button>}
          <Button variant="secondary" disabled={q.isFetching} onClick={() => void q.refetch()}><RefreshCw aria-hidden className={q.isFetching ? "animate-spin" : ""} />{q.isFetching ? "Lädt…" : "Aktualisieren"}</Button>
        </div>
      </div>
      <div className="grid gap-2" aria-live="polite">
        {q.isPending ? <p className="m-0">Lade Termine…</p> : q.isError ? (
          <div role="alert" className="flex items-start gap-3 rounded-lg border-2 border-destructive p-4">
            <TriangleAlert aria-hidden className="size-6 shrink-0 text-destructive" />
            <div className="grid gap-2"><strong>Planungstermine konnten nicht geladen werden</strong>
              <p className="m-0">{q.error instanceof ApiFailure && q.error.status !== 0 ? q.error.message : "Die Verbindung zum Server ist fehlgeschlagen."}</p>
              <div><Button variant="secondary" onClick={() => void q.refetch()}><RefreshCw aria-hidden />Erneut versuchen</Button></div>
            </div>
          </div>
        ) : !shown.length ? <p className="m-0">Keine Planungstermine für heute gefunden</p> : <>
          {first ? (
            <Row data-testid="departure" className="bg-accent-weak text-foreground">
              <Car aria-hidden className="size-6 shrink-0 text-primary" />
              {dep ? <>
                <strong className="text-lg">Abfahrt {dep}</strong>
                <span className="text-foreground/80">ab {homeName}{first.driveBefore?.min != null ? ` · ${first.driveBefore.min} Min` : ""}{kmOf(first.driveBefore?.km)} bis zum 1. Termin</span>
              </> : <span className="text-muted-foreground">Abfahrt: Fahrzeit unbekannt</span>}
              {route ? <Button asChild variant="secondary" className="ml-auto"><a href={route} target="_blank" rel="noopener"><Route aria-hidden />Route</a></Button> : null}
            </Row>
          ) : null}
          {shown.map((e, i) => {
            const off = cancelled(e), deal = e.importDealId ? String(e.importDealId) : "", tel = phoneHref(e.phone);
            const travel = e.driveAfter?.min ?? 0, s = e.manualStartMinutes, d = e.duration ?? 0;
            const hasStart = s != null && s >= 0, hasDur = d > 0;
            return (
              <div key={e.entryId} className="grid gap-2">
                <article data-testid="appointment" data-id={e.entryId} className={cn("grid cursor-pointer grid-cols-[140px_1fr] gap-[14px] rounded-lg border-2 border-border p-4", active === e.entryId && "border-primary", off && "cursor-default opacity-70")} onClick={() => { if (!off) open(e); }}>
                  <div data-testid="appt-left" className="flex flex-col items-start gap-1.5 border-r border-border pr-3.5 text-[13px] text-muted-foreground">
                    <SlotBadge slot={slots.get(e.entryId)} />
                    <span className="text-[1.4rem] font-medium tabular-nums leading-tight text-foreground">{hasStart ? clock(s) : "–"}</span>
                    <span className="whitespace-nowrap">{hasStart && hasDur ? `bis ${clock(s + d)} · ${d} Min` : hasDur ? `${d} Min` : "Dauer offen"}</span>
                    {e.taetigkeitenBadge ? <Chip tone={typeTone(e.taetigkeitenBadge)} className="self-start font-semibold">{String(e.taetigkeitenBadge).toUpperCase()}</Chip> : null}
                    {deal ? <button type="button" aria-label={`Deal ${deal} in Bitrix öffnen`} className="-my-1.5 flex min-h-11 cursor-pointer items-center self-start" onClick={(ev) => { ev.stopPropagation(); window.open(DEAL_URL(deal), "_blank", "noopener"); }}><span className="inline-flex min-h-7 items-center rounded-full border-2 border-border px-3 text-[0.95rem] font-semibold text-foreground">#{deal}</span></button> : null}
                  </div>
                  <div className="grid min-w-0 content-start gap-1.5">
                    <div className={cn("text-[1.05rem] font-medium", off ? "text-muted-foreground line-through" : "text-foreground")}>{e.name || "Unbekannt"}</div>
                    <div className="text-muted-foreground">{subtitle(e)}</div>
                    <Source label={sourceLabel(e, sources)} />
                    <span className="flex items-center gap-2"><MapPin aria-hidden className="size-5 shrink-0" />{e.address || "Ort unbekannt"}</span>
                    <span className="flex items-center gap-2"><Phone aria-hidden className="size-5 shrink-0" />{e.phone || "Keine Telefonnummer"}</span>
                    <span className={cn("flex items-center gap-2", !e.email && "text-muted-foreground")}><Mail aria-hidden className="size-5 shrink-0" />{e.email || "Keine E-Mail"}</span>
                    <Notes e={e} />
                    {e.tightBy || e.stageAlert ? <p data-testid="warning" className="m-0 flex items-start gap-2 rounded-lg bg-amber-100 p-2 text-amber-950 dark:bg-amber-950 dark:text-amber-100"><TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0" />{[e.tightBy ? `Knapp geplant: ${e.tightBy} Min zu wenig Zeit` : "", e.stageAlert].filter(Boolean).join(" · ")}</p> : null}
                    <div className="flex flex-wrap gap-2 pt-1.5">
                      <Button disabled={off} onClick={(ev) => { ev.stopPropagation(); open(e); }}>{off ? <><Ban aria-hidden />Nicht verfügbar</> : "In Konfigurator öffnen"}</Button>
                      {e.contactId ? <Button asChild variant="secondary"><a href={CONTACT_URL(String(e.contactId))} target="_blank" rel="noopener" aria-label={`Kunde in Bitrix anrufen: ${e.name || e.phone || ""}`} onClick={(ev) => ev.stopPropagation()}><Phone aria-hidden />Anrufen</a></Button>
                        : tel ? <Button asChild variant="secondary"><a href={`tel:${tel}`} aria-label={`Kunde anrufen: ${e.phone}`} onClick={(ev) => ev.stopPropagation()}><Phone aria-hidden />Anrufen</a></Button> : null}
                      {e.address ? <Button asChild variant="secondary"><a href={routeHref(e.address)} target="_blank" rel="noopener" aria-label={`Route zu ${e.address}`} onClick={(ev) => ev.stopPropagation()}>Route</a></Button> : null}
                      {!off && deal && !done.has(deal) ? <Button variant="outline" onClick={(ev) => { ev.stopPropagation(); void asked(e); }}><PhoneOff aria-hidden />Termin hat nicht statt gefunden.</Button> : null}
                    </div>
                  </div>
                </article>
                {i < shown.length - 1 && travel > 0 ? (
                  <Row data-testid="travel" className="border border-dashed border-border text-muted-foreground"><Car aria-hidden className="size-5" /><span className="font-medium text-foreground">{travel} Min Fahrt / Puffer{kmOf(e.driveAfter?.km)}</span>{s != null && d > 0 ? <span>Ankunft ca. {clock(s + d + travel)}</span> : null}</Row>
                ) : null}
                {p && p.index === i ? (
                  <Row data-testid="pause" className="bg-amber-100 py-3.5 text-amber-950 dark:bg-amber-950 dark:text-amber-100">
                    <Coffee aria-hidden className="size-6" /><span className="text-base font-medium">{p.text}</span><span>{p.min} Min</span>
                    {charge?.atPause ? <span className="flex items-center gap-1.5" data-testid="charge"><Zap aria-hidden className="size-4" />Laden: {charge.name}{charge.power ? `, ${charge.power}` : ""}{charge.route ? <a className="ml-1 inline-flex min-h-11 items-center underline" href={charge.route} target="_blank" rel="noopener" onClick={(ev) => ev.stopPropagation()}>Route</a> : null}</span> : null}
                  </Row>
                ) : null}
              </div>
            );
          })}
          {charge && !charge.atPause ? <p data-testid="charge-route" className="m-0 flex items-center gap-2 px-4 text-muted-foreground"><Zap aria-hidden className="size-4" />Laden unterwegs: {charge.name}{charge.power ? `, ${charge.power}` : ""}{charge.route ? <a className="inline-flex min-h-11 items-center text-primary underline" href={charge.route} target="_blank" rel="noopener">Route</a> : null}</p> : null}
          {plan?.returnAt ? (
            <Row data-testid="return" className="bg-green-100 text-green-950 dark:bg-green-950 dark:text-green-100"><House aria-hidden className="size-5" /><span className="font-medium">Rückfahrt{lastEnd != null ? ` ab ${clock(lastEnd)}` : ""} · Ankunft ca. {departure(plan.returnAt)}</span><span>nach {homeName}{retMin != null ? ` · ${retMin} Min` : ""}{kmOf(last?.driveAfter?.km)}</span></Row>
          ) : null}
        </>}
      </div>
      {noShow ? <NoContact dealId={noShow} onClose={() => setNoShow(null)} onMoved={() => mark(noShow)} /> : null}
    </Card>
  );
}
