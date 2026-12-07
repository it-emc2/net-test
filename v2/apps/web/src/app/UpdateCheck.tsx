// The check for a new version (rules: shared/lib/update-check.ts), wired in the app shell — features
// register no window listeners (ADR 026). The build id of the first answer is the one the user menu
// shows (same query, no second request). Asked again when the page comes back into view and daily
// at 19:30. Reloads by itself only on an untouched page (typing counts until the page is reloaded,
// as today); otherwise the notice „Neue Version verfügbar“ (the app's toaster, loaded only then)
// with „Jetzt aktualisieren“, which first saves the open offer and reloads only when nothing is
// left unsaved.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { call } from "../shared/api/index.js";
import { decideUpdate, startDailyCheck, type PageState } from "../shared/lib/update-check.js";
import { reloadApp } from "../shared/lib/reload.js";
import { flushDraft, useOfferStore, useSaveStatus } from "../features/offer/index.js";

export const versionQuery = { queryKey: ["version"], queryFn: () => call("version"), staleTime: Infinity, retry: false } as const;

const NOTICE_ID = "app-update";
const DIALOG = "dialog[open], [role='dialog'], [role='alertdialog']";
function dialogOpen(): boolean {
  if (document.querySelector(DIALOG)) return true;
  try { return !!document.querySelector(":popover-open"); } catch { return false; } // older engines: no popover selector
}
const unsaved = () => { const s = useOfferStore.getState(); return !!s.offer && s.version !== s.savedVersion; };

/** „Jetzt aktualisieren“: the open offer is saved first; still unsaved → say so, no reload */
async function updateNow(): Promise<void> {
  await flushDraft().catch(() => undefined);
  if (!unsaved()) { await reloadApp(); return; }
  const { toast } = await import("../shared/ui/toaster.js");
  toast.error("Ihre Änderungen sind noch nicht gespeichert. Bitte prüfen Sie die Verbindung und versuchen Sie es erneut.");
}

async function showNotice(): Promise<void> {
  const { toast } = await import("../shared/ui/toaster.js");
  toast.info("Neue Version verfügbar", { id: NOTICE_ID, duration: Infinity, action: { label: "Jetzt aktualisieren", onClick: () => { void updateNow(); } } });
}

export function UpdateCheck() {
  const first = useQuery(versionQuery);
  const save = useSaveStatus();
  const known = useRef<string | null>(null);
  const typed = useRef(false);
  const saveState = useRef(save.state);
  saveState.current = save.state;
  if (known.current === null && first.data?.buildId) known.current = first.data.buildId;

  useEffect(() => {
    let stopped = false, reloading = false;
    const check = async () => {
      if (reloading) return;
      const latest = await call("version").then((r) => r.buildId, () => null);
      if (stopped) return;
      const page: PageState = { typed: typed.current, unsaved: unsaved(), saveState: saveState.current, dialogOpen: dialogOpen() };
      const d = decideUpdate(known.current, latest, page);
      if (d.action === "baseline") known.current = d.buildId;
      else if (d.action === "reload") { reloading = true; void reloadApp(); }
      else if (d.action === "notice") void showNotice(); // one notice (same id); closed, it comes back at the next check, as today
    };
    // the app's own (synthetic) events do not count as typing, as today
    const edited = (e: Event) => { if (e.isTrusted) typed.current = true; };
    const shown = () => { if (document.visibilityState === "visible") void check(); };
    document.addEventListener("input", edited, true);
    document.addEventListener("change", edited, true);
    document.addEventListener("visibilitychange", shown);
    const stopDaily = startDailyCheck(() => { void check(); });
    return () => {
      stopped = true; stopDaily();
      document.removeEventListener("input", edited, true);
      document.removeEventListener("change", edited, true);
      document.removeEventListener("visibilitychange", shown);
    };
  }, []);
  return null;
}
