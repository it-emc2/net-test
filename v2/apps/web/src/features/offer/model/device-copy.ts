// The device copy of the open offer's unsaved input (owner 2026-12-04, "save safety net").
// localStorage, synchronous: a crash, an empty battery or a page discarded by iPadOS may come
// without any event, and a request or IndexedDB write may not finish while the page goes away.
//  - written DEVICE_COPY_MS after the last change, at the latest DEVICE_COPY_MAX_MS after the
//    first one not yet on the device (typing without a pause), and at once on page hide / leaving
//  - nothing written when nothing changed since the last write; a full or blocked storage is
//    ignored (the server draft and the open page remain)
//  - `revision` = the server revision the input is based on. On the next opening the copy is used
//    only if the server is still at that revision (a newer draft from elsewhere wins, see `applySnapshot`)
//  - dropped once the server has exactly this input; re-based when the server got an older part of it
// One per deal and variant (variants.ts snapshotKey: the first variant keeps today's key).
import type { NewOfferType, Offer } from "@oc/domain";
import { useEffect, useRef } from "react";
import { useOfferStore, type OpenVariant } from "./store.js";
import { snapshotKey } from "./variants.js";

export const DEVICE_COPY_MS = 300;
export const DEVICE_COPY_MAX_MS = 1000;

/** `opening` / `version`: which state of which opening it holds (absent in copies written before 2026-12-04) */
interface Snapshot { at: number; revision: number; offerType: string; payload: unknown; opening?: number; version?: number }

/** what was written last — the same state is not written again */
let written: { key: string; opening: number; version: number; revision: number } | null = null;

/** Writes the open offer's unsaved input to the device. True: it is there (now or already). */
export function writeSnapshot(): boolean {
  const { offer, dealId, variantId, version, savedVersion, revision, opening } = useOfferStore.getState();
  if (!offer || !dealId || version === savedVersion) return false;
  const key = snapshotKey(dealId, variantId);
  const w = written;
  if (w && w.key === key && w.opening === opening && w.version === version && w.revision === revision) return true;
  try {
    localStorage.setItem(key, JSON.stringify({ at: Date.now(), revision, offerType: offer.activeOffer, payload: offer, opening, version } satisfies Snapshot));
    written = { key, opening, version, revision };
    return true;
  } catch { return false; } // full / private mode: the server draft remains
}
const readSnapshot = (key: string): Snapshot | null => { try { return JSON.parse(localStorage.getItem(key) ?? "null"); } catch { return null; } };
export const hasSnapshot = (key: string): boolean => { try { return localStorage.getItem(key) !== null; } catch { return false; } };
export const dropSnapshot = (key: string) => {
  if (written?.key === key) written = null;
  try { localStorage.removeItem(key); } catch { /* ignore */ }
};

/** A snapshot based on the server revision that is still current holds newer input → open it as
 *  unsaved changes (uploaded by autosave / "Speichern"). A snapshot of an older revision never wins. */
export function applySnapshot(dealId: string, variant: OpenVariant, type: NewOfferType, serverRevision: number): boolean {
  const key = snapshotKey(dealId, variant.id);
  const snap = readSnapshot(key);
  if (!snap) return false;
  if (snap.revision !== serverRevision || snap.offerType !== type || !snap.payload) { dropSnapshot(key); return false; }
  useOfferStore.getState().load(snap.payload as Offer, dealId, serverRevision, variant);
  useOfferStore.setState({ version: 1 }); // dirty: savedVersion stays 0
  return true;
}

/** A save of an offer that is no longer open has landed (`sentVersion` of `opening`, on
 *  `baseRevision`, now `revision`). A copy holding more (typed after that send) is re-based on the
 *  new revision: the server's newer state is this device's own save, so the copy still applies on
 *  the next opening. A copy holding no more is left alone — the next opening drops it (older revision). */
export function settleSnapshot(key: string, opening: number, sentVersion: number, baseRevision: number, revision: number): void {
  const snap = readSnapshot(key);
  if (!snap || snap.opening !== opening || snap.version === undefined) return; // another opening's copy: unchanged
  if (snap.version <= sentVersion || snap.revision !== baseRevision) return;
  try { localStorage.setItem(key, JSON.stringify({ ...snap, revision })); } catch { /* the copy stays on the old base */ }
  if (written?.key === key) written = null;
}

/** Keeps the open offer's input on the device while it is typed (see the head of this file). */
export function useDeviceCopy(): void {
  const version = useOfferStore((s) => s.version);
  const dirty = useOfferStore((s) => s.version !== s.savedVersion);
  const since = useRef(0); // when the first change not yet on the device was made
  useEffect(() => {
    if (!dirty) { since.current = 0; return; }
    const now = Date.now();
    if (!since.current) since.current = now;
    const t = setTimeout(() => { since.current = 0; writeSnapshot(); }, Math.max(0, Math.min(DEVICE_COPY_MS, since.current + DEVICE_COPY_MAX_MS - now)));
    return () => clearTimeout(t);
  }, [version, dirty]);
}
