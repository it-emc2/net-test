// The draft of an offer on the server (ADR 007): one draft per deal — or per temporary key for an
// offer started without a deal number. Today's UI reads and writes the SAME draft, so a step
// that is not rebuilt yet can be continued there and back without losing anything.
//  - opening an offer loads its draft; none yet → a new, empty offer
//  - every change is saved AUTOSAVE_MS after the last one; `flushDraft()` saves at once
//  - every change is also kept on the device within about a second (device-copy.ts); a save that
//    got no answer is sent again until the server has it (save-retry.ts, retry-policy.ts)
//  - a draft changed elsewhere in the meantime is never overwritten (server answers 409)
import { FIRST_VARIANT_ID } from "@oc/api-contract";
import { isNewOfferType, pricingRulesOf, type NewOfferType, type Offer } from "@oc/domain";
import { useEffect, useState } from "react";
import { ApiFailure, call } from "../../../shared/api/index.js";
import { todayIso } from "../../../shared/lib/format.js";
import { usePrefs } from "../../../shared/lib/prefs.js";
import { isRetryable } from "../../../shared/offline/retry-policy.js";
import { applySnapshot, dropSnapshot, hasSnapshot, settleSnapshot, useDeviceCopy, writeSnapshot } from "./device-copy.js";
import { forgetUnanswered, hasUnanswered, ownSaveVersion, pauseRetry, rememberUnanswered, scheduleRetry, sendKey, stopRetry } from "./save-retry.js";
import { useOfferStore, type OpenVariant } from "./store.js";
import { snapshotKey, variantOfType, variantQuery } from "./variants.js";

export const AUTOSAVE_MS = 2500;
/** a save without an answer after this long counts as "no connection" (and is sent again) */
export const SAVE_TIMEOUT_MS = 30_000;

// The device copy (snapshot) of unsaved input: device-copy.ts. Sending a failed save again: save-retry.ts.
export { dropSnapshot, writeSnapshot };

export type OpenState =
  | { status: "loading" }
  | { status: "ready" }
  /** the asked variant is gone: another one was opened → the address should name it */
  | { status: "moved"; variantId: string }
  /** the draft of this deal is an offer of another type → the address should follow it
   *  (`explicit`: the address named that variant — it is of another type, nothing to say) */
  | { status: "other-type"; type: NewOfferType; explicit?: boolean }
  /** ADR 030: an address without a variant, the variant opened last is of another type, but the deal
   *  has a variant of the address's type → that one opens (the address names it) */
  | { status: "of-type"; variantId: string }
  | { status: "error"; message: string };

/** What the Hauptmenü hands to the offer it is about to start (an appointment of the planning): one
 *  shot, used only if `dealId` starts as a NEW offer (an existing draft is never overwritten). */
let pendingStart: { dealId: string; apply: () => void } | null = null;
export const prefillNextOffer = (dealId: string, apply: () => void) => { pendingStart = { dealId, apply }; };
const takePrefill = (dealId: string) => { const p = pendingStart; pendingStart = null; if (p?.dealId === dealId) p.apply(); };

/** The open offer is about to be replaced (another deal or variant by address, e.g. the browser's
 *  back button): its unsaved input is kept on the device at once and saved to ITS draft. */
function keepOpenInput(): void {
  const s = useOfferStore.getState();
  if (!s.offer || !s.dealId || s.version === s.savedVersion) return;
  writeSnapshot();
  void flushDraft();
}

/** Is this offer (and variant, if the address names one) the open one? An address without a
 *  variant keeps the variant that is open (the frame then writes it into the address). */
const isOpen = (s: ReturnType<typeof useOfferStore.getState>, dealId: string, type: NewOfferType, variant: string | undefined) =>
  s.dealId === dealId && s.offer?.activeOffer === type && (!variant || s.variantId === variant);

/** Makes the offer of `dealId` the open one: its draft (of `variant`, else of the variant the
 *  server opened last), or a new empty offer of `type`. */
export function useOpenOffer(dealId: string, type: NewOfferType, variant?: string): OpenState {
  const open = useOfferStore((s) => isOpen(s, dealId, type, variant));
  const want = `${dealId}|${type}|${variant ?? ""}`;
  const [state, setState] = useState<OpenState & { for?: string }>({ status: "loading" });
  useEffect(() => {
    if (isOpen(useOfferStore.getState(), dealId, type, variant)) { setState({ status: "ready", for: want }); return; }
    keepOpenInput();
    const ctl = new AbortController();
    const say = (s: OpenState) => { if (!ctl.signal.aborted) setState({ ...s, for: want }); };
    setState({ status: "loading", for: want });
    const get = (asked: string | undefined) => call("dealDraft", { params: { dealId }, signal: ctl.signal, ...(asked ? { query: `variant=${encodeURIComponent(asked)}` } : {}) });
    const loaded = (d: Awaited<ReturnType<typeof get>>, asked: string | undefined) => {
      if (!isNewOfferType(d.offerType)) return say({ status: "error", message: "Dieser Entwurf hat eine Angebotsart, die hier nicht bearbeitet werden kann." });
      if (d.offerType !== type) {
        const other = d.offerType;
        if (asked) return say({ status: "other-type", type: other, explicit: true });
        // the variants of a deal may differ in type (ADR 030): a variant of the asked type opens instead
        call("dealVariants", { params: { dealId }, signal: ctl.signal }).then((r) => {
          const v = variantOfType(r.variants, type);
          say(v ? { status: "of-type", variantId: v.variantId } : { status: "other-type", type: other });
        }, (err: unknown) => { if ((err as Error)?.name !== "AbortError") say({ status: "other-type", type: other }); });
        return;
      }
      pendingStart = null; // an existing draft is never overwritten by an appointment
      const v: OpenVariant = { id: d.variantId ?? asked ?? FIRST_VARIANT_ID, name: d.variantName, known: !!(d.variantId || asked) };
      if (!applySnapshot(dealId, v, type, d.revision)) useOfferStore.getState().load(d.payload as unknown as Offer, dealId, d.revision, v);
      useOfferStore.getState().setRelated(d.related ?? []); // ADR 027 B: the header marks related offers without another request
      if (variant && v.id !== variant) return say({ status: "moved", variantId: v.id });
      say({ status: "ready" });
    };
    const fresh = () => { // no draft yet
      // a new offer carries a snapshot of the business settings, as today; without the
      // settings (offline) it starts without one and is priced with the defaults
      call("publicConfig", { signal: ctl.signal }).then(pricingRulesOf, () => undefined).then((pricingRules) => {
        if (ctl.signal.aborted) return;
        const v: OpenVariant = { id: FIRST_VARIANT_ID, known: false };
        if (applySnapshot(dealId, v, type, 0)) return say(variant && variant !== FIRST_VARIANT_ID ? { status: "moved", variantId: FIRST_VARIANT_ID } : { status: "ready" });
        useOfferStore.getState().start(type, { date: todayIso(), ...(pricingRules ? { pricingRules } : {}) }, dealId, v);
        takePrefill(dealId);
        say(variant && variant !== FIRST_VARIANT_ID ? { status: "moved", variantId: FIRST_VARIANT_ID } : { status: "ready" });
      });
    };
    const failed = (err: unknown) => {
      if ((err as Error)?.name === "AbortError") return;
      if (err instanceof ApiFailure && err.status === 404) return fresh();
      say({ status: "error", message: err instanceof ApiFailure ? err.message : "Der Entwurf konnte nicht geladen werden." });
    };
    get(variant).then((d) => loaded(d, variant), (err: unknown) => {
      // the asked variant is gone (deleted, an old link) or the deal has no draft yet: the server's default
      if (variant && err instanceof ApiFailure && err.status === 404) get(undefined).then((d) => loaded(d, undefined), failed);
      else failed(err);
    });
    return () => ctl.abort();
  }, [dealId, type, variant, want]);
  if (open && (state.for !== want || state.status === "loading")) return { status: "ready" };
  return state.for === want ? state : { status: "loading" };
}

/** `failed` with `unsent`: no answer (no connection, timeout, server error) — the input is kept
 *  (`onDevice`: the device copy is written) and, with `auto`, sent again by itself. */
export type SaveStatus =
  | { state: "idle" } | { state: "saving" } | { state: "saved"; at: Date } | { state: "conflict" }
  | { state: "failed"; message: string; unsent?: { auto: boolean; onDevice: boolean } };

let inFlight: Promise<SaveStatus> | null = null;
let last: SaveStatus = { state: "idle" };
const listeners = new Set<(s: SaveStatus) => void>();
const tell = (s: SaveStatus) => { last = s; listeners.forEach((l) => l(s)); return s; };

/** How saving stands — for any place that only shows it (header, sidebar). */
export function useSaveStatus(): SaveStatus {
  const [status, setStatus] = useState<SaveStatus>(last);
  useEffect(() => { setStatus(last); listeners.add(setStatus); return () => { listeners.delete(setStatus); }; }, []);
  return status;
}

const NO_ANSWER = "Der Server hat nicht rechtzeitig geantwortet.";

/** Saves the open offer now if it has unsaved changes. One save at a time; resolves with the outcome. */
export function flushDraft(): Promise<SaveStatus> {
  if (inFlight) return inFlight.then(() => flushDraft());
  const s = useOfferStore.getState(), { offer, dealId, variantId, version, savedVersion, revision, opening } = s;
  if (!offer || !dealId || version === savedVersion) return Promise.resolve({ state: "idle" });
  pauseRetry(); // this is the try
  tell({ state: "saving" });
  const query = variantQuery(s), key = snapshotKey(dealId, variantId), sent = sendKey(dealId, variantId, opening, revision);
  const stillOpen = () => { const now = useOfferStore.getState(); return now.dealId === dealId && now.variantId === variantId; };
  /** the server has `version` as `newRevision` (answered now, or found after a lost answer) */
  const landed = (sentVersion: number, newRevision: number): SaveStatus => {
    stopRetry(); forgetUnanswered();
    // only if the same offer is still open (the user may have gone to the Hauptmenü or another variant meanwhile)
    if (stillOpen()) {
      useOfferStore.getState().saved(sentVersion, newRevision);
      if (useOfferStore.getState().version === sentVersion) dropSnapshot(key); // nothing newer typed meanwhile
      else writeSnapshot(); // the newer input, now based on the new revision
    } else settleSnapshot(key, opening, sentVersion, revision, newRevision);
    return tell({ state: "saved", at: new Date() });
  };
  const ctl = new AbortController(), timeout = setTimeout(() => ctl.abort(), SAVE_TIMEOUT_MS);
  inFlight = call("saveDealDraft", { params: { dealId }, ...(query ? { query } : {}), body: { offerType: offer.activeOffer, payload: offer, baseRevision: revision }, signal: ctl.signal })
    .then((r) => landed(version, r.revision))
    .catch(async (err: unknown): Promise<SaveStatus> => {
      const status = err instanceof ApiFailure ? err.status : 0; // no ApiFailure: aborted by the timeout
      if (status === 409) {
        // sent again after a lost answer: is the server's newer draft this device's own save?
        if (hasUnanswered(sent)) {
          const d = await call("dealDraft", { params: { dealId }, ...(query ? { query } : {}) }).catch(() => null);
          const own = d ? ownSaveVersion(sent, d.payload) : null;
          if (d && own !== null) {
            const r = landed(own, d.revision);
            if (stillOpen() && useOfferStore.getState().version !== own && usePrefs.getState().autosave) setTimeout(() => { void flushDraft(); }, 0); // what was typed after that send
            return r;
          }
        }
        stopRetry(); forgetUnanswered();
        return tell({ state: "conflict" });
      }
      // the session ended: no error here — the app shell has kept the input on the device and shows
      // the login form in place (shared/api onSessionLost); the open offer is saved after the login
      if (status === 401) { stopRetry(); return tell({ state: "idle" }); }
      const message = err instanceof ApiFailure ? err.message : NO_ANSWER;
      if (!isRetryable(status)) { stopRetry(); return tell({ state: "failed", message }); }
      rememberUnanswered(sent, version, offer);
      const open = stillOpen();
      const onDevice = open ? writeSnapshot() : hasSnapshot(key);
      const auto = open && usePrefs.getState().autosave; // autosave off: the user sends it with "Speichern"
      if (auto) scheduleRetry(retryNow); else stopRetry();
      return tell({ state: "failed", message, unsent: { auto, onDevice } });
    })
    .finally(() => { clearTimeout(timeout); inFlight = null; });
  return inFlight;
}

/** Sends a save that got no answer again, now — if it is waiting for that and saving is
 *  automatic. Called by the retry timer and by the app shell (back online, page visible again). */
export function retryNow(): void {
  if (last.state !== "failed" || !last.unsent?.auto || !usePrefs.getState().autosave) return;
  void flushDraft();
}

/** The newer state of the deal's draft replaces what is open here (after a save was refused
 *  because the draft was changed elsewhere). What was typed on this device since is given up.
 *  False: it could not be loaded — nothing changed. */
export async function reloadDraft(): Promise<boolean> {
  const s = useOfferStore.getState(), { offer, dealId, variantId, variantName, variantKnown } = s;
  if (!offer || !dealId) return false;
  try {
    const query = variantQuery(s);
    const d = await call("dealDraft", { params: { dealId }, ...(query ? { query } : {}) });
    if (useOfferStore.getState().dealId !== dealId || useOfferStore.getState().variantId !== variantId || d.offerType !== offer.activeOffer) return false;
    dropSnapshot(snapshotKey(dealId, variantId));
    useOfferStore.getState().load(d.payload as unknown as Offer, dealId, d.revision, { id: d.variantId ?? variantId ?? FIRST_VARIANT_ID, name: d.variantName ?? variantName, known: variantKnown || !!d.variantId });
    useOfferStore.getState().setRelated(d.related ?? []);
    stopRetry(); forgetUnanswered();
    tell({ state: "idle" });
    return true;
  } catch { return false; }
}

/** Saves the open offer by itself after each change — unless the user switched that off
 *  ("Automatisch speichern" in the user menu; then they save with the "Speichern" button). */
export function useAutosave(): void {
  const version = useOfferStore((s) => s.version);
  const dirty = useOfferStore((s) => s.version !== s.savedVersion);
  const dealId = useOfferStore((s) => s.dealId);
  const auto = usePrefs((p) => p.autosave);
  const variantId = useOfferStore((s) => s.variantId);
  useEffect(() => { stopRetry(); tell({ state: "idle" }); }, [dealId, variantId]); // another offer or variant: its own saving state
  useDeviceCopy(); // what is typed is on the device within about a second
  useEffect(() => {
    if (!dirty || !auto) return;
    const t = setTimeout(() => { void flushDraft(); }, AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [version, dirty, auto]);
  useEffect(() => () => { writeSnapshot(); }, []); // leaving the offer in-app: nothing may be lost (Hauptmenü also saves at once)
}

/** The page goes away (reload, close, tab discarded): keep the input at once. Called by the app
 *  shell on pagehide / visibilitychange→hidden (features register no window listeners, ADR 026). */
export function flushNow(): void {
  writeSnapshot();
  if (usePrefs.getState().autosave) void flushDraft();
}
/** A new temporary key for an offer started without a deal number ("t-" + 24 hex, unguessable). */
export function newTempKey(): string {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return "t-" + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

/** The same offer and step in today's UI (it runs at "/" and opens the draft from the address). */
export const legacyAddress = (dealId: string, step: string): string =>
  `/?${/^t-/.test(dealId) ? "entwurf" : "deal"}=${encodeURIComponent(dealId)}#${step}`;

/**
 * Continue this offer in today's UI: save what is unsaved, tell today's UI which offer type and
 * step are open (it keeps that in the tab's session storage under "konfigurator_state_v1" and
 * otherwise starts at its Hauptmenü), then go there — its draft add-on fills the form from the
 * same draft. Returns false when saving failed (the user stays here and sees why).
 */
export async function openInLegacy(dealId: string, type: NewOfferType, step: string): Promise<boolean> {
  const s = await flushDraft();
  if (s.state === "conflict" || s.state === "failed") return false;
  try { sessionStorage.setItem("konfigurator_state_v1", JSON.stringify({ offerType: type, step })); } catch { /* private mode: today's UI opens its Hauptmenü */ }
  window.location.assign(legacyAddress(dealId, step));
  return true;
}
