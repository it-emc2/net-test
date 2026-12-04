// A new version on the server (today: script.js startUpdateChecker). GET /api/version answers the
// build id of the running server. The first answer is the version this page runs (the app has no
// build id of its own); a later, different answer means a new deploy:
//  - the page is untouched → reload by itself (today: no trusted input/change since load)
//  - otherwise → the notice „Neue Version verfügbar“ with „Jetzt aktualisieren“
// Asked when the app starts, when the page comes back into view and every day at 19:30.
// Stricter than today, on purpose (an offer must never be lost): no reload either while the open
// offer has unsaved or unsent changes, while saving runs or failed, or while a dialog is open.
// When in doubt: the notice. Pure rules here; the wiring is in the app shell (app/UpdateCheck.tsx).

/** what holds a reload back */
export interface PageState {
  /** a trusted input/change since the page was loaded (today's `__userEdited`) */
  typed: boolean;
  /** the open offer has changes the server does not have yet (store version ≠ saved version) */
  unsaved: boolean;
  /** how saving stands (features/offer SaveStatus.state) */
  saveState: string;
  /** a dialog or popover is open */
  dialogOpen: boolean;
}

export type UpdateDecision =
  | { action: "baseline"; buildId: string } // first answer: the version this page runs
  | { action: "none" }
  | { action: "reload" }
  | { action: "notice" };

/** may the page reload by itself without anyone losing anything? */
export const untouched = (p: PageState): boolean =>
  !p.typed && !p.unsaved && !p.dialogOpen && (p.saveState === "idle" || p.saveState === "saved");

/** `known`: the build id this page runs (null: not known yet); `latest`: what the server answered now */
export function decideUpdate(known: string | null, latest: string | null | undefined, page: PageState): UpdateDecision {
  if (!latest) return { action: "none" };
  if (known === null) return { action: "baseline", buildId: latest };
  if (latest === known) return { action: "none" };
  return untouched(page) ? { action: "reload" } : { action: "notice" };
}

/** the next daily check: today 19:30 if still ahead, else tomorrow 19:30 */
export function nextDailyCheck(now: Date): Date {
  const next = new Date(now);
  next.setHours(19, 30, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  return next;
}

/** runs `check` every day at 19:30 (local time) until the returned stop is called */
export function startDailyCheck(check: () => void, now: () => Date = () => new Date()): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const plan = () => {
    const at = now();
    timer = setTimeout(() => { check(); plan(); }, nextDailyCheck(at).getTime() - at.getTime());
  };
  plan();
  return () => clearTimeout(timer);
}
