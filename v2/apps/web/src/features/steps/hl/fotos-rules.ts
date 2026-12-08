// Handlauf, step "Handläufe": the card „Fotos“ — photos of the stairs (owner 2026-12-08). Pure.
//  - the photos live in the server's `offer_photos` (scope "hl", key = the offer's deal number or
//    "t-…" draft key, exactly as the Kassenantrag photos: kassenantrag-rules.ts photoKey); the offer
//    keeps only references, top level `hlFotos: [{ id, name }]` — not under `hl`, so they belong to
//    the offer (deal / draft) and not to one Handlauf tab; a new variant copies them (the same photos)
//  - the browser makes each photo smaller and a 400 px thumbnail (shared/lib/photo-reduce.ts)
//  - at most 12 per offer; picking more takes the first ones and says so
//  - on the send they go to the Bitrix deal (versand/send-rules.ts bitrixJobs); then the server keeps
//    only the thumbnail: the tile shows „im Deal“, tapping shows the thumbnail with „Original liegt im
//    Bitrix-Deal“. A filed photo cannot be removed (it is in the deal; the server refuses with 409)
//  - a reference whose photo is gone (removed in another variant) shows „nicht mehr vorhanden“ and
//    can be taken out of the list
import { OFFER_PHOTOS_PER_SCOPE } from "@oc/domain";

type Fields = Record<string, unknown>;
export const FOTOS_KEY = "hlFotos";
export const FOTO_LIMIT = OFFER_PHOTOS_PER_SCOPE;
export interface FotoRef { id: string; name: string }

/** the offer's references (malformed entries left out) */
export function refsOf(offer: Fields | null | undefined): FotoRef[] {
  const list = offer?.[FOTOS_KEY];
  return (Array.isArray(list) ? list : []).flatMap((f) => (f && typeof f === "object" && typeof (f as Fields).id === "string" ? [{ id: String((f as Fields).id), name: String((f as Fields).name ?? "") }] : []));
}
/** the stored value after a change: no photos → no key */
export const storedRefs = (refs: readonly FotoRef[]): FotoRef[] | undefined => (refs.length ? refs.map((r) => ({ id: r.id, name: r.name })) : undefined);
/** how many more photos may be added */
export const room = (stored: number, pending: number): number => Math.max(0, FOTO_LIMIT - stored - pending);
export const countText = (n: number): string => `${n} von ${FOTO_LIMIT}`;

/** the large view: an unfiled photo full size, a filed one its thumbnail with the hint */
export function largeOf(r: FotoRef, filed: boolean, src: { full: string; thumb: string }, n: number): { src: string; label: string } {
  const name = r.name || `Foto ${n}`;
  return filed ? { src: src.thumb, label: `${name} – ${TEXT.filedHint}` } : { src: src.full, label: name };
}

export const TEXT = {
  title: "Fotos",
  hint: "Fotos der Treppe — werden beim Versand im Bitrix-Deal abgelegt.",
  add: "Foto hinzufügen",
  addShort: "Foto",
  busy: "Wird hochgeladen …",
  failed: "Fehlgeschlagen",
  retry: "Erneut versuchen",
  discard: "Verwerfen",
  filedMark: "im Deal",
  filedHint: "Original liegt im Bitrix-Deal",
  gone: "Foto nicht mehr vorhanden",
  full: `Höchstens ${OFFER_PHOTOS_PER_SCOPE} Fotos je Angebot — weitere wurden nicht übernommen.`,
  noKey: "Das Angebot ist noch nicht gespeichert — bitte kurz warten und das Foto erneut wählen.",
  reduceFailed: "Dieses Bild kann nicht verwendet werden (nur Fotos, JPEG oder PNG, höchstens 8 MB).",
  uploadFailed: "Das Foto konnte nicht hochgeladen werden.",
  removeFailed: "Das Foto konnte nicht entfernt werden.",
} as const;
