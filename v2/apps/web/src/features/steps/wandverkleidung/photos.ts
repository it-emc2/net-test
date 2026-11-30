// Three reference photos in the step Wandverkleidung (Badumbau; owner 2026-11-30): how the wall is sealed
// behind the panels and how it looks finished — from the reference-picture index (features/steps/referenz),
// project 05 (Wanne → Dusche): Vorher 4 „Abdichtung Ablauf“, Vorher 5 „Abdichtung Wand“, Nachher 2 „Ansicht B“.
// Display only: nothing is stored, nothing reaches a document. A photo gone from the index is left out.
import { pickPhotos, type Manifest, type Picked, type PhotoRef } from "../referenz/rules.js";

export const WV_PHOTOS: readonly PhotoRef[] = [
  { projekt: "05", kind: "vorher", pos: 4 },
  { projekt: "05", kind: "vorher", pos: 5 },
  { projekt: "05", kind: "nachher", pos: 2 },
];
/** the photos the step shows: Badumbau only */
export const wvPhotos = (m: Manifest, type = "bu"): Picked[] => (type === "bu" ? pickPhotos(m, type, WV_PHOTOS) : []);
