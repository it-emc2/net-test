// The photo of the bath (Kassenantrag card) is made smaller in the browser before it goes up: the
// longest side at most 1600 px, JPEG at quality 0.8 — a tablet photo of 4–6 MB becomes a few
// hundred KB. When the browser cannot do that (no canvas, a format it cannot draw), the original is
// sent if it is a JPEG or PNG within the server's limit; otherwise the caller says why in German.
// A module of its own, so the tests can replace it (jsdom draws no pictures).
import { KASSENANTRAG_FILE_MAX_BYTES } from "@oc/domain";

export const MAX_SIDE = 1600;
export const QUALITY = 0.8;
export interface Reduced { blob: Blob; mime: "image/jpeg" | "image/png"; name: string }

/** the size to draw: the longest side at most `max`, never enlarged */
export function fitSize(w: number, h: number, max = MAX_SIDE): { w: number; h: number } {
  const scale = Math.min(1, max / Math.max(w, h, 1));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)) };
}
/** the uploaded name: the original's with „.jpg“ (a photo taken on the spot may come without one) */
export const jpegName = (name: string): string => `${(name || "bad-heute").replace(/\.[^./\\]*$/, "") || "bad-heute"}.jpg`;

/** the original as it is, when the server takes it (JPEG / PNG, ≤ 8 MB) — else null */
export function asIs(file: File): Reduced | null {
  const mime = file.type === "image/jpeg" || file.type === "image/png" ? file.type : null;
  return mime && file.size > 0 && file.size <= KASSENANTRAG_FILE_MAX_BYTES ? { blob: file, mime, name: file.name || (mime === "image/png" ? "bad-heute.png" : "bad-heute.jpg") } : null;
}

const decode = (file: File): Promise<{ img: CanvasImageSource; w: number; h: number; done: () => void }> => {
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

/** the reduced photo, else the original when allowed — null when neither is possible */
export async function reducePhoto(file: File): Promise<Reduced | null> {
  try {
    const { img, w, h, done } = await decode(file);
    try {
      const size = fitSize(w, h);
      const canvas = document.createElement("canvas");
      canvas.width = size.w; canvas.height = size.h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("no canvas");
      ctx.drawImage(img, 0, 0, size.w, size.h);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
      if (!blob || !blob.size) throw new Error("no blob");
      return { blob, mime: "image/jpeg", name: jpegName(file.name) };
    } finally { done(); }
  } catch {
    return asIs(file);
  }
}
