// A photo of the customer's home is made smaller in the browser before it goes up (Kassenantrag:
// the bath; Handlauf: the stairs): the longest side at most 1600 px, JPEG at quality 0.8 — a tablet
// photo of 4–6 MB becomes a few hundred KB. When the browser cannot do that (no canvas, a format it
// cannot draw), the original is sent if it is a JPEG or PNG within the server's limit; otherwise the
// caller says why in German. `thumbPhoto` makes the small preview the Handlauf photos keep after the
// photo went to the Bitrix deal (longest side 400 px, JPEG 0.7). A module of its own, so the tests
// can replace it (jsdom draws no pictures).

export const MAX_SIDE = 1600;
export const QUALITY = 0.8;
export const THUMB_SIDE = 400;
export const THUMB_QUALITY = 0.7;
/** both photo stores of the server take 8 MB (@oc/domain KASSENANTRAG_FILE_MAX_BYTES, OFFER_PHOTO_MAX_BYTES) */
export const PHOTO_MAX_BYTES = 8 * 1024 * 1024;
export interface Reduced { blob: Blob; mime: "image/jpeg" | "image/png"; name: string }

/** the size to draw: the longest side at most `max`, never enlarged */
export function fitSize(w: number, h: number, max = MAX_SIDE): { w: number; h: number } {
  const scale = Math.min(1, max / Math.max(w, h, 1));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}
/** the uploaded name: the original's with „.jpg“ (a photo taken on the spot may come without one) */
export const jpegName = (name: string, fallback = "bad-heute"): string => `${(name || fallback).replace(/\.[^./\\]*$/, "") || fallback}.jpg`;

/** the original as it is, when the server takes it (JPEG / PNG, ≤ 8 MB) — else null */
export function asIs(file: File, fallback = "bad-heute"): Reduced | null {
  const mime = file.type === "image/jpeg" || file.type === "image/png" ? file.type : null;
  return mime && file.size > 0 && file.size <= PHOTO_MAX_BYTES ? { blob: file, mime, name: file.name || (mime === "image/png" ? `${fallback}.png` : `${fallback}.jpg`) } : null;
}

const decode = (file: Blob): Promise<{ img: CanvasImageSource; w: number; h: number; done: () => void }> => {
  if (typeof createImageBitmap === "function") return createImageBitmap(file).then((b) => ({ img: b, w: b.width, h: b.height, done: () => b.close() }));
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    const timer = setTimeout(() => { URL.revokeObjectURL(url); reject(new Error("timeout")); }, 15_000);
    img.onload = () => { clearTimeout(timer); resolve({ img, w: img.naturalWidth, h: img.naturalHeight, done: () => URL.revokeObjectURL(url) }); };
    img.onerror = () => { clearTimeout(timer); URL.revokeObjectURL(url); reject(new Error("decode")); };
    img.src = url;
  });
};

/** the picture drawn again as a JPEG, the longest side at most `max` (throws when the browser cannot) */
async function redraw(file: Blob, max: number, quality: number): Promise<Blob> {
  const { img, w, h, done } = await decode(file);
  try {
    const size = fitSize(w, h, max);
    const canvas = document.createElement("canvas");
    canvas.width = size.w; canvas.height = size.h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no canvas");
    ctx.drawImage(img, 0, 0, size.w, size.h);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob || !blob.size) throw new Error("no blob");
    return blob;
  } finally { done(); }
}

/** the reduced photo, else the original when allowed — null when neither is possible.
 *  `fallback`: the name of a photo that came without one („bad-heute“, „treppe“) */
export async function reducePhoto(file: File, fallback = "bad-heute"): Promise<Reduced | null> {
  try {
    return { blob: await redraw(file, MAX_SIDE, QUALITY), mime: "image/jpeg", name: jpegName(file.name, fallback) };
  } catch {
    return asIs(file, fallback);
  }
}

/** the small preview (JPEG) — null when the browser cannot draw the picture (the photo then goes up without one) */
export async function thumbPhoto(file: Blob): Promise<Blob | null> {
  try { return await redraw(file, THUMB_SIDE, THUMB_QUALITY); } catch { return null; }
}
