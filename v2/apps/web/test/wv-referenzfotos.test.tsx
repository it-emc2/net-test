// Wandverkleidung (Badumbau): three reference photos under the switch while it is on — project 05,
// Vorher 4 and 5, Nachher 2 — with the index's caption; a tap shows them large. Nothing is stored;
// a photo the index does not have is left out (owner 2026-11-30). Rules: wandverkleidung/photos.ts,
// referenz/rules.ts `pickPhotos`.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { useOfferStore } from "../src/features/offer/index.js";
import { MANIFEST } from "../src/features/steps/referenz/manifest.js";
import { pickPhotos, type Manifest } from "../src/features/steps/referenz/rules.js";
import { WV_PHOTOS, wvPhotos } from "../src/features/steps/wandverkleidung/photos.js";
import arbeiten from "./fixtures/arbeiten.json" with { type: "json" };
import { BASE, fakeServer, renderApp } from "./helpers.js";

const KEY = "t-0123456789abcdef01234567";
const offer = () => useOfferStore.getState().offer as Record<string, any>;
const R = "/assets/referenz/bu";

describe("the three photos — rules", () => {
  it("project 05: Vorher 4 and 5, Nachher 2 — thumbnail, full photo, caption from the index", () => {
    expect(wvPhotos(MANIFEST)).toEqual([
      { thumb: `${R}/vorher/thumbs/05_Umbau-Wanne-zu-Dusche_Schritt4_Abdichtung-Ablauf.jpg`, src: `${R}/vorher/05_Umbau-Wanne-zu-Dusche_Schritt4_Abdichtung-Ablauf.jpg`, caption: "4. Abdichtung Ablauf", label: "Projekt 05 · Wanne → Dusche · 4. Abdichtung Ablauf" },
      { thumb: `${R}/vorher/thumbs/05_Umbau-Wanne-zu-Dusche_Schritt5_Abdichtung-Wand.jpg`, src: `${R}/vorher/05_Umbau-Wanne-zu-Dusche_Schritt5_Abdichtung-Wand.jpg`, caption: "5. Abdichtung Wand", label: "Projekt 05 · Wanne → Dusche · 5. Abdichtung Wand" },
      { thumb: `${R}/nachher/thumbs/05_Umbau-Wanne-zu-Dusche_b.jpg`, src: `${R}/nachher/05_Umbau-Wanne-zu-Dusche_b.jpg`, caption: "Ansicht B", label: "Projekt 05 · Wanne → Dusche · Ansicht B" },
    ]);
  });

  it("a photo the index does not have is left out; no index, no photos; other offer types none", () => {
    const fewer = structuredClone(MANIFEST) as Manifest;
    fewer.bu!.vorher!.find((p) => p.projekt === "05")!.bilder.splice(4); // picture 5 gone
    expect(wvPhotos(fewer).map((p) => p.caption)).toEqual(["4. Abdichtung Ablauf", "Ansicht B"]);
    expect(wvPhotos({})).toEqual([]);
    expect(pickPhotos(MANIFEST, "bu", [{ projekt: "99", kind: "vorher", pos: 1 }, { projekt: "05", kind: "nachher", pos: 9 }])).toEqual([]);
    expect(wvPhotos(MANIFEST, "bwt")).toEqual([]);
    expect(WV_PHOTOS).toHaveLength(3);
  });
});

describe("the three photos — in the step", () => {
  it("only while Wandverkleidung is on: three thumbnails with captions; a tap shows the full photo; nothing stored", async () => {
    fakeServer({ ...BASE, "GET /admin/api/config/public": { body: arbeiten.config } });
    renderApp(`/deal/${KEY}/bu/Wandverkleidung`);
    await screen.findByRole("heading", { name: "Wandverkleidung" });
    expect(screen.queryByTestId("wv-ref-photos")).toBeNull();
    const user = userEvent.setup();
    await user.click(screen.getByRole("switch", { name: "Wandverkleidung" }));
    const block = await screen.findByTestId("wv-ref-photos");
    const before = structuredClone(offer());
    expect(Array.from(block.querySelectorAll('[data-part="caption"]')).map((c) => c.textContent)).toEqual(["4. Abdichtung Ablauf", "5. Abdichtung Wand", "Ansicht B"]);
    expect(Array.from(block.querySelectorAll("img")).map((i) => i.getAttribute("src"))).toEqual(wvPhotos(MANIFEST).map((p) => p.thumb));
    await user.click(within(block).getByRole("button", { name: "Projekt 05 · Wanne → Dusche · Ansicht B – vergrößern" }));
    const box = screen.getByTestId("wv-ref-lightbox");
    expect(box.querySelector("img")?.getAttribute("src")).toBe(`${R}/nachher/05_Umbau-Wanne-zu-Dusche_b.jpg`);
    await user.click(within(box).getByRole("button", { name: "Schließen" }));
    await waitFor(() => expect(screen.queryByTestId("wv-ref-lightbox")).toBeNull());
    expect(offer()).toEqual(before);
    await user.click(screen.getByRole("switch", { name: "Wandverkleidung" }));
    expect(screen.queryByTestId("wv-ref-photos")).toBeNull();
  });
});
