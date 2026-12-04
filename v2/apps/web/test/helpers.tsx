import { fireEvent, render } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { vi } from "vitest";
import { newQueryClient, Providers } from "../src/app/providers.js";
import { routes } from "../src/app/router.js";

export type Reply = { status?: number; body: unknown };
/** A fake server: `handlers["POST /api/price"]` answers that call; every call is recorded. */
export function fakeServer(handlers: Record<string, Reply | ((body: unknown) => Reply)>) {
  const calls: { key: string; body: unknown; signal: AbortSignal | undefined }[] = [];
  const impl = vi.fn(async (url: string, init: RequestInit = {}) => {
    const key = `${init.method ?? "GET"} ${url}`;
    const body = typeof init.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ key, body, signal: init.signal ?? undefined });
    // "*" in a handler key stands for one path segment (e.g. a generated draft key)
    const pattern = key in handlers ? key : Object.keys(handlers).find((k) => (k.includes("*") && new RegExp("^" + k.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]+") + "$").test(key)));
    const h = pattern ? handlers[pattern] : undefined;
    if (!h) return new Response(JSON.stringify({ error: { code: "NOT_FOUND", message: `kein Handler: ${key}`, requestId: "t" } }), { status: 404 });
    const r = typeof h === "function" ? h(body) : h;
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { "content-type": "application/json" } });
  });
  vi.stubGlobal("fetch", impl);
  return { calls, count: (key: string) => calls.filter((c) => c.key === key).length };
}

export const USER = { email: "ap@example.test", name: "AP", role: "user" };
export const NO_DRAFT: Reply = { status: 404, body: { error: { code: "NO_DRAFT", message: "Für diesen Auftrag gibt es noch keinen Entwurf", requestId: "t" }, revision: 0 } };
/** logged in, no draft anywhere, a fixed price, saving works */
export const BASE = {
  "GET /api/auth/me": { body: { user: USER } },
  "GET /api/deals/*/draft": NO_DRAFT,
  "POST /api/price": { body: { total: 10, selfPayAmount: 0 } },
} satisfies Record<string, Reply>;

export function renderApp(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<Providers client={newQueryClient()}><RouterProvider router={router} /></Providers>);
  return router;
}

/** Versand (U-024): the Dokumentenstudio and "Angebot anpassen" sit in "Mehr Optionen", closed by default — open it */
/** the compact step list hides „nicht gewählt“ steps (and groups the user closed): this opens all of them in `nav` */
export function showAllSteps(nav: HTMLElement) {
  for (let closed = nav.querySelector<HTMLElement>('button[aria-expanded="false"]'); closed; closed = nav.querySelector<HTMLElement>('button[aria-expanded="false"]')) {
    fireEvent.click(closed);
  }
}

export function openMore() {
  const b = document.getElementById("zf-more-trigger");
  if (b && b.getAttribute("aria-expanded") !== "true") fireEvent.click(b);
}

/** New Badumbau offers open the Wandverkleidung in the winwall simple view (main 64a75e08). The
 *  recordings of the classic editor switched to it with "Alter Konfigurator" right after the
 *  switch was turned on and left that (`wvUi: ""`) out of what they stored — the replays do the same. */
export async function toClassic(user: { click: (el: Element) => Promise<void> }) {
  const { screen } = await import("@testing-library/react");
  const b = screen.queryByRole("button", { name: "Alter Konfigurator (Wandplan, Zeilen)" });
  if (b) await user.click(b);
}
/** VIGOUR and Badolux open in their simple view (owner 2026-11-25, "same as winwall"); the recordings
 *  of their row editor (wall plan, rows) open it with "Alter Konfigurator" — remembered while the offer
 *  is open, nothing stored. Call after a change of the line. */
export async function toRowEditor(user: { click: (el: Element) => Promise<void> }) {
  const { screen, within } = await import("@testing-library/react");
  const view = screen.queryByTestId("vgs") ?? screen.queryByTestId("bxs");
  if (view) await user.click(within(view).getByRole("button", { name: "Alter Konfigurator (Wandplan, Zeilen)" }));
}
export const withoutClassic = <T extends Record<string, unknown>>(diff: T): T => { const { wvUi, ...rest } = diff; return (wvUi === "" ? rest : diff) as T; };
