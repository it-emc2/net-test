// The three reference photos of the step (photos.ts): a compact row of thumbnails with the index's
// caption; a tap shows them large (the shared Lightbox). Nothing when the index has none of them.
import { useState } from "react";
import { Lightbox } from "../../../shared/ui/index.js";
import { PhotoThumb } from "../../../shared/ui/photo-thumb.js";
import { MANIFEST } from "../referenz/manifest.js";
import type { Manifest } from "../referenz/rules.js";
import { wvPhotos } from "./photos.js";

export function RefPhotos({ manifest = MANIFEST }: { manifest?: Manifest }) {
  const [open, setOpen] = useState<number | null>(null);
  const photos = wvPhotos(manifest);
  if (!photos.length) return null;
  return (
    <section data-testid="wv-ref-photos" aria-labelledby="wv-ref-title" className="grid gap-2">
      <h3 id="wv-ref-title" className="m-0 text-[1rem] font-semibold text-muted-foreground">Beispielfotos: Abdichtung und Ergebnis</h3>
      <div className="grid grid-cols-3 gap-2">
        {photos.map((p, i) => (
          <figure key={p.src} className="m-0 grid min-w-0 content-start gap-1">
            <PhotoThumb index={i} src={p.thumb} label={p.label} onOpen={() => setOpen(i)} className="aspect-[4/3]" />
            <figcaption data-part="caption" className="text-[0.9rem] leading-snug text-muted-foreground">{p.caption}</figcaption>
          </figure>
        ))}
      </div>
      {open != null ? <Lightbox images={photos.map((p) => ({ src: p.src, label: p.label }))} start={open} onClose={() => setOpen(null)} testId="wv-ref-lightbox" /> : null}
    </section>
  );
}
