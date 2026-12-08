// Photos of the customer's home taken in an offer (first: the stairs of a Handlauf offer, scope
// "hl"). Stored in the server's `offer_photos` (modules/offer-photos), referenced by the offer as
// `hlFotos: [{ id, name }]` (top level, a workflow key: not part of the offer's identity). On the
// send they go to the Bitrix deal; then the full photo leaves the app's database, the small
// thumbnail stays so the photo still shows when the offer is opened again.
export const OFFER_PHOTO_SCOPES = ["hl"] as const;
export type OfferPhotoScope = (typeof OFFER_PHOTO_SCOPES)[number];
export const OFFER_PHOTO_MIMES = ["image/jpeg", "image/png"] as const;
/** one photo (after the browser made it smaller, usually a few hundred KB) */
export const OFFER_PHOTO_MAX_BYTES = 8 * 1024 * 1024;
/** the thumbnail the browser makes (longest side 400 px, JPEG) */
export const OFFER_PHOTO_THUMB_MAX_BYTES = 512 * 1024;
export const OFFER_PHOTO_THUMB_SIDE = 400;
/** photos per offer key and scope */
export const OFFER_PHOTOS_PER_SCOPE = 12;
