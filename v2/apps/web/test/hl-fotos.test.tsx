// Handlauf, step "Handläufe": the card „Fotos“ (owner 2026-12-08) — photos of the stairs.
//  - added photos go up at once (made smaller, with a thumbnail); the offer keeps only `hlFotos: [{ id, name }]` (top level)
//  - reopened: the tiles come from `hlFotos`; a photo in the Bitrix deal shows „im Deal“, has no bin and opens its thumbnail with the hint
//  - remove, limit of 12, a failed upload with „Erneut versuchen“
import { screen, waitFor, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import konf from "./fixtures/hl-konfigurator.json" with { type: "json" };
import { BASE, fakeServer, renderApp, type Reply } from "./helpers.js";

// jsdom draws no pictures: the reducer hands the file on, the thumbnail is a small fixed JPEG
vi.mock("../src/shared/lib/photo-reduce.js", () => ({
  reducePhoto: async (file: File) => ({ blob: file, mime: "image/jpeg", name: file.name }),
  thumbPhoto: async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xdb])], { type: "image/jpeg" }),
}));
afterEach(() => { vi.unstubAllGlobals(); });

const KEY = "t-0123456789abcdef01234567";
const id = (n: number) => String(n).padStart(24, "0");
const offer = () => useOfferStore.getState().offer as Record<string, any>;
const jpeg = (name: string) => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])], name, { type: "image/jpeg" });
const card = () => screen.getByTestId("hl-fotos");
const pick = (files: File[]) => fireEvent.change(within(card()).getByTestId("hl-foto-file"), { target: { files } });

function server(more: Record<string, Reply | ((b: unknown) => Reply)> = {}, payload?: Record<string, unknown>) {
  let n = 0;
  return fakeServer({
    ...BASE, "GET /api/products?source=flexofit&limit=500": { body: konf.products },
    "POST /api/offer-photos": (b) => { n++; return { status: 201, body: { id: id(n), name: (b as { name: string }).name, mime: "image/jpeg", size: 7, filed: false } }; },
    "DELETE /api/offer-photos/*": { body: { ok: true } },
    ...(payload ? { "GET /api/deals/*/draft": { body: { dealId: "4711", revision: 3, offerType: "hl", payload, updatedAt: "2026-12-08T10:00:00.000Z", updatedBy: "ap@example.test" } } } : {}),
    ...more,
  });
}
async function open(path = `/deal/${KEY}/hl/hlk`) {
  renderApp(path);
  return screen.findByRole("heading", { name: "Fotos", level: 2 });
}

describe("Handlauf „Fotos“", () => {
  it("sits above „Handläufe“ with the hint, an add tile (camera and library) and the count", async () => {
    server();
    await open();
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings.indexOf("Fotos")).toBeLessThan(headings.indexOf("Handläufe"));
    expect(within(card()).getByText("Fotos der Treppe — werden beim Versand im Bitrix-Deal abgelegt.")).toBeTruthy();
    expect(within(card()).getByText("0 von 12")).toBeTruthy();
    const input = within(card()).getByTestId("hl-foto-file") as HTMLInputElement;
    expect(input.accept).toBe("image/*");
    expect(input.multiple).toBe(true);
    expect(input.hasAttribute("capture")).toBe(false);
    expect(offer().hlFotos).toBeUndefined();
  });

  it("adding photos: each goes up with its thumbnail; the offer keeps only the references, top level", async () => {
    const s = server();
    await open();
    pick([jpeg("treppe.jpg"), jpeg("podest.jpg")]);
    await waitFor(() => expect(offer().hlFotos).toHaveLength(2));
    const posts = s.calls.filter((c) => c.key === "POST /api/offer-photos").map((c) => c.body as Record<string, string>);
    expect(posts.map((b) => [b.key, b.scope, b.mime])).toEqual([[KEY, "hl", "image/jpeg"], [KEY, "hl", "image/jpeg"]]);
    expect(posts.every((b) => b.base64 && b.thumb === "/9j/2w==")).toBe(true);
    expect(offer().hlFotos).toEqual([{ id: id(1), name: "treppe.jpg" }, { id: id(2), name: "podest.jpg" }]);
    expect(offer().hl?.hlFotos).toBeUndefined();
    expect(within(card()).getByText("2 von 12")).toBeTruthy();
    expect(within(card()).getAllByTestId("hl-foto")).toHaveLength(2);
  });

  it("reopened: the tiles from `hlFotos`; one in the Bitrix deal shows „im Deal“, no bin, and opens its thumbnail with the hint", async () => {
    server({ [`GET /api/offer-photos?ids=${id(1)},${id(2)}`]: { body: { photos: [
      { id: id(1), name: "treppe.jpg", mime: "image/jpeg", size: 7, filed: true }, { id: id(2), name: "podest.jpg", mime: "image/jpeg", size: 7, filed: false },
    ] } } }, { activeOffer: "hl", auftragId: "4711", hlFotos: [{ id: id(1), name: "treppe.jpg" }, { id: id(2), name: "podest.jpg" }] });
    await open("/deal/4711/hl/hlk");
    await waitFor(() => expect(within(card()).getByText("im Deal")).toBeTruthy());
    const [filed, open2] = within(card()).getAllByTestId("hl-foto");
    expect(filed!.dataset.filed).toBe("true");
    expect(within(filed!).queryByRole("button", { name: /entfernen/ })).toBeNull();
    expect(within(open2!).getByRole("button", { name: "podest.jpg entfernen" })).toBeTruthy();
    expect((within(filed!).getByRole("img") as HTMLImageElement).getAttribute("src")).toBe(`/api/offer-photos/${id(1)}/thumb`);
    await userEvent.click(within(filed!).getByRole("button", { name: "treppe.jpg – vergrößern" }));
    const box = screen.getByTestId("hl-foto-large");
    expect(within(box).getByText(/treppe\.jpg – Original liegt im Bitrix-Deal/)).toBeTruthy();
    expect((within(box).getByRole("img") as HTMLImageElement).getAttribute("src")).toBe(`/api/offer-photos/${id(1)}/thumb`);
    await userEvent.click(within(box).getByRole("button", { name: "Schließen" }));
    await userEvent.click(within(open2!).getByRole("button", { name: "podest.jpg – vergrößern" }));
    expect((within(screen.getByTestId("hl-foto-large")).getByRole("img") as HTMLImageElement).getAttribute("src")).toBe(`/api/offer-photos/${id(2)}`);
  });

  it("remove: deleted on the server and out of the offer (the last one: no key left)", async () => {
    const s = server();
    await open();
    pick([jpeg("treppe.jpg")]);
    await waitFor(() => expect(offer().hlFotos).toHaveLength(1));
    await userEvent.click(within(card()).getByRole("button", { name: "treppe.jpg entfernen" }));
    await waitFor(() => expect(offer().hlFotos).toBeUndefined());
    expect(s.count(`DELETE /api/offer-photos/${id(1)}`)).toBe(1);
  });

  it("limit: at most 12 — more are not taken, it says so; the add tile goes at 12", async () => {
    const refs = Array.from({ length: 11 }, (_, i) => ({ id: id(100 + i), name: `f${i}.jpg` }));
    const s = server({ "GET /api/offer-photos?ids=*": { body: { photos: refs.map((r) => ({ ...r, mime: "image/jpeg", size: 7, filed: false })) } } }, { activeOffer: "hl", auftragId: "4711", hlFotos: refs });
    await open("/deal/4711/hl/hlk");
    await waitFor(() => expect(within(card()).getByText("11 von 12")).toBeTruthy());
    pick([jpeg("a.jpg"), jpeg("b.jpg"), jpeg("c.jpg")]);
    await waitFor(() => expect(offer().hlFotos).toHaveLength(12));
    expect(s.count("POST /api/offer-photos")).toBe(1);
    expect(within(card()).getByText(/Höchstens 12 Fotos je Angebot/)).toBeTruthy();
    expect(within(card()).queryByTestId("hl-foto-file")).toBeNull();
  });

  it("a failed upload stays as a tile with „Erneut versuchen“; the retry stores it", async () => {
    let fail = true, n = 0;
    server({ "POST /api/offer-photos": (b) => (fail
      ? { status: 500, body: { error: { code: "X", message: "Server nicht erreichbar", requestId: "t" } } }
      : { status: 201, body: { id: id(++n), name: (b as { name: string }).name, mime: "image/jpeg", size: 7, filed: false } }) });
    await open();
    pick([jpeg("treppe.jpg")]);
    const tile = await within(card()).findByTestId("hl-foto-pending");
    await waitFor(() => expect(tile.dataset.state).toBe("failed"));
    expect(within(card()).getByText("Server nicht erreichbar")).toBeTruthy();
    expect(offer().hlFotos).toBeUndefined();
    fail = false;
    await userEvent.click(within(tile).getByRole("button", { name: "treppe.jpg: Erneut versuchen" }));
    await waitFor(() => expect(offer().hlFotos).toEqual([{ id: id(1), name: "treppe.jpg" }]));
    expect(within(card()).queryByTestId("hl-foto-pending")).toBeNull();
  });
});
