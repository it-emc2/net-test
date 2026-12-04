// „Auf diesem Gerät gespeichert“: device-only work goes to the server from the React Hauptmenü
// (legacy retirement A1-04, F-14…F-17). Fake IndexedDB in the shapes today's UI writes, fake server.
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { newQueryClient, Providers } from "../src/app/providers.js";
import { DeviceDrafts } from "../src/features/home/DeviceDrafts.js";
import { fakeIndexedDb } from "./fake-idb.js";
import { historyRow, localDoc, localRec, queued, queuedDraft, seed, snapshot } from "./device-fixtures.js";
import { fakeServer, NO_DRAFT, type Reply } from "./helpers.js";

afterEach(() => vi.unstubAllGlobals());

const ONE_VARIANT = { body: { dealId: "70010", defaultVariantId: "v1", variants: [] } };
const conflict: Reply = { status: 409, body: { error: { code: "REVISION_CONFLICT", message: "Konflikt", requestId: "t" }, currentRevision: 5 } };

function show() {
  const router = createMemoryRouter([{ path: "/", element: <DeviceDrafts /> }, { path: "/deal/:id/:type", element: <p>Angebot offen</p> }], { initialEntries: ["/"] });
  render(<Providers client={newQueryClient()}><RouterProvider router={router} /></Providers>);
  return router;
}
const rows = () => screen.queryAllByTestId("device-draft");

describe("device upload", () => {
  it("upload succeeds → saved on the device's base revision, copy and history deleted, the offer opens in React", async () => {
    const dbs = fakeIndexedDb(seed({ drafts: [localRec("70010")], history: [historyRow(1, "70010")] }));
    const srv = fakeServer({ "GET /api/deals/70010/variants": ONE_VARIANT, "PUT /api/deals/70010/draft": { body: { dealId: "70010", revision: 4, changed: true } } });
    const router = show();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Hochladen" }));
    await waitFor(() => expect(rows()).toHaveLength(0));
    expect(srv.calls.find((c) => c.key === "PUT /api/deals/70010/draft")?.body).toEqual({ offerType: "bu", payload: localRec("70010").payload, baseRevision: 3 });
    expect(dbs["oc-local"]!.drafts!.rows.size).toBe(0);
    expect(dbs["oc-local"]!.history!.rows.size).toBe(0);
    expect(screen.getByTestId("device-status")).toHaveTextContent("Auf diesem Gerät liegt nichts Ungesendetes.");
    expect(document.querySelectorAll("a")).toHaveLength(0); // no link (to the old UI or elsewhere) in the section
    await user.click(within(screen.getByTestId("device-uploaded")).getByRole("button", { name: "Öffnen" }));
    expect(router.state.location.pathname).toBe("/deal/70010/bu");
  });

  it("server newer (409) → nothing overwritten, item stays with the message, copy kept", async () => {
    const dbs = fakeIndexedDb(seed({ drafts: [localRec("70010")] }));
    fakeServer({ "GET /api/deals/70010/variants": ONE_VARIANT, "PUT /api/deals/70010/draft": conflict });
    show();
    await userEvent.setup().click(await screen.findByRole("button", { name: "Hochladen" }));
    expect(await screen.findByText(/Auf dem Server liegt ein neuerer Stand/)).toBeInTheDocument();
    expect(rows()).toHaveLength(1);
    expect(dbs["oc-local"]!.drafts!.rows.size).toBe(1);
    expect(screen.queryByRole("button", { name: "Hochladen" })).toBeNull();
  });

  it("base unknown and a foreign server draft → not even tried to save", async () => {
    fakeIndexedDb(seed({ drafts: [localRec("70010", { baseRevision: null })] }));
    const srv = fakeServer({ "GET /api/deals/70010/variants": ONE_VARIANT, "GET /api/deals/70010/draft": { body: { dealId: "70010", offerType: "bu", payload: { other: 1 }, revision: 9, updatedAt: "2026-12-04T08:00:00Z" } } });
    show();
    await userEvent.setup().click(await screen.findByRole("button", { name: "Hochladen" }));
    expect(await screen.findByText(/Auf dem Server liegt ein neuerer Stand/)).toBeInTheDocument();
    expect(srv.count("PUT /api/deals/70010/draft")).toBe(0);
  });

  it("base unknown, no server draft → saved as the first version (base 0)", async () => {
    fakeIndexedDb(seed({ drafts: [localRec("70010", { baseRevision: null })] }));
    const srv = fakeServer({ "GET /api/deals/70010/variants": ONE_VARIANT, "GET /api/deals/70010/draft": NO_DRAFT, "PUT /api/deals/70010/draft": { body: { dealId: "70010", revision: 1, changed: true } } });
    show();
    await userEvent.setup().click(await screen.findByRole("button", { name: "Hochladen" }));
    await waitFor(() => expect(rows()).toHaveLength(0));
    expect((srv.calls.find((c) => c.key === "PUT /api/deals/70010/draft")?.body as { baseRevision: number }).baseRevision).toBe(0);
  });

  it("network failure → item stays with the error, „Erneut versuchen“ works", async () => {
    const dbs = fakeIndexedDb(seed({ drafts: [localRec("70010")] }));
    let up = false;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
      if (url.includes("/variants")) return new Response(JSON.stringify(ONE_VARIANT.body), { status: 200 });
      if (init.method === "PUT" && !up) throw new TypeError("Failed to fetch");
      return new Response(JSON.stringify({ dealId: "70010", revision: 4, changed: true }), { status: 200 });
    }));
    show();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Hochladen" }));
    expect(await screen.findByText("Keine Verbindung zum Server.")).toBeInTheDocument();
    expect(dbs["oc-local"]!.drafts!.rows.size).toBe(1);
    up = true;
    await user.click(screen.getByRole("button", { name: "Erneut versuchen" }));
    await waitFor(() => expect(rows()).toHaveLength(0));
    expect(dbs["oc-local"]!.drafts!.rows.size).toBe(0);
  });

  it("„Alle hochladen“ goes on after a failure and sums up; queued offers of the old app go up too", async () => {
    const dbs = fakeIndexedDb(seed({ drafts: [localRec("70010"), localRec("70011", { localAt: 2 })], queue: [queued("q1")] }));
    const srv = fakeServer({
      "GET /api/deals/*/variants": ONE_VARIANT,
      "PUT /api/deals/70011/draft": { status: 500, body: { error: { code: "INTERNAL", message: "Serverfehler", requestId: "t" } } },
      "PUT /api/deals/70010/draft": { body: { dealId: "70010", revision: 4, changed: true } },
      "GET /api/offers/ANG2026-1203-091500": { status: 404, body: { error: { code: "NOT_FOUND", message: "Angebot nicht gefunden", requestId: "t" } } },
      "POST /api/offers": { body: { ok: true } },
    });
    show();
    await userEvent.setup().click(await screen.findByRole("button", { name: "Alle hochladen" }));
    expect(await screen.findByTestId("device-summary")).toHaveTextContent("2 von 3 übertragen · 1 fehlgeschlagen – bitte erneut versuchen.");
    expect(srv.calls.find((c) => c.key === "POST /api/offers")?.body).toEqual(queued("q1").body);
    expect(dbs["nt-offline-save-queue"]!.queue!.rows.size).toBe(0);
    expect([...dbs["oc-local"]!.drafts!.rows.keys()]).toEqual(["70011"]);
    expect(screen.getByText("Serverfehler")).toBeInTheDocument();
  });

  it("not uploadable stores are counted, deleted nothing, no confirmation line", async () => {
    const dbs = fakeIndexedDb(seed({ queue: [queuedDraft("a")], docs: [localDoc()], snapshots: [["current", snapshot()]] }));
    fakeServer({});
    show();
    const counts = await screen.findAllByTestId("device-legacy-count");
    expect(counts.map((c) => c.textContent)).toEqual([
      "1 ungesendete Speicherungen der bisherigen App (Entwürfe mit Namen) auf diesem Gerät – bitte im Büro melden.",
      "1 Entwürfe der bisherigen App nur auf diesem Gerät – bitte im Büro melden.",
      "1 Sicherungsstände der bisherigen App (Wiederherstellung) auf diesem Gerät.",
    ]);
    expect(screen.getByTestId("device-status")).toHaveTextContent("Auf diesem Gerät liegt noch Ungesendetes der bisherigen App.");
    expect(dbs["nt-offline-save-queue"]!.queue!.rows.size + dbs["nt-local-docs"]!.docs!.rows.size).toBe(2);
  });

  it("empty device → one quiet confirmation line", async () => {
    fakeIndexedDb({});
    fakeServer({});
    show();
    expect(await screen.findByTestId("device-empty")).toHaveTextContent("Auf diesem Gerät liegt nichts Ungesendetes.");
    expect(screen.queryByTestId("device-drafts")).toBeNull();
  });
});
