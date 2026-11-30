// A photo as a tappable thumbnail that opens the large view (the shared Lightbox): the reference
// photos of finished jobs (Referenzbilder) and the few shown inside a step (Wandverkleidung).
// The thumbnail file is loaded lazily; the caller passes the full photo to the Lightbox.
import { cn } from "../lib/cn.js";

/** `num`: the work step on the photo („3“ of „3. Unterbau“); `className`: the box's aspect ratio (default 3 : 4, portrait) */
export function PhotoThumb({ src, label, num, onOpen, index, className }: { src: string; label: string; num?: string | null; onOpen: () => void; index?: number; className?: string }) {
  return (
    <button type="button" data-photo={index} aria-label={`${label} – vergrößern`} onClick={onOpen}
      className={cn("relative block aspect-[3/4] w-full cursor-zoom-in overflow-hidden rounded-lg border-0 bg-muted p-0", className)}>
      <img src={src} alt={label} loading="lazy" decoding="async" className="size-full object-cover" />
      {num ? <span aria-hidden className="absolute left-2 top-2 grid h-8 min-w-8 place-items-center rounded-full bg-black/60 px-2 text-[0.95rem] font-bold text-white">{num}</span> : null}
    </button>
  );
}
