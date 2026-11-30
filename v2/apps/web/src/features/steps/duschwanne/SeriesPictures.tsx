// The chosen line's tray, shown before any size is typed (owner 2026-11-30): its one picture with
// its name and its height — every tray of a line has the same picture and the same height
// (rules.ts SERIES_PICTURES). Badolux shows the Riviera tray, Hassmann the Slate tray; switching the
// line switches the picture. To show the customer, not to choose: a tap opens the picture large.
import { ZoomIn } from "lucide-react";
import { useState } from "react";
import { IMG, Lightbox, cn } from "../../../shared/ui/index.js";
import { SERIES_PICTURES, seriesHeight, type Line } from "./rules.js";

export function SeriesPictures({ line }: { line: Line }) {
  const [open, setOpen] = useState(false);
  const s = SERIES_PICTURES.find((x) => x.line === line);
  if (!s) return null;
  return (
    <figure data-testid="dw-series" data-line={s.line} className="m-0 grid min-w-0 content-start gap-2 rounded-xl border-2 border-border p-2">
      <button type="button" aria-label={`${s.name} – vergrößern`} onClick={() => setOpen(true)}
        className="relative block min-h-12 w-full cursor-zoom-in rounded-lg border-0 bg-transparent p-0">
        <img src={s.src} alt="" loading="lazy" decoding="async" className={cn(IMG.hero, "mx-auto block w-auto max-w-full rounded-lg object-contain")} />
        <span data-part="height" className="absolute left-2 top-2 rounded-full bg-card px-2.5 py-0.5 text-[0.95rem] font-semibold text-card-foreground shadow">{seriesHeight(s.heightCm)}</span>
        <span aria-hidden className="absolute bottom-2 right-2 grid size-8 place-items-center rounded-full bg-card text-card-foreground shadow"><ZoomIn className="size-4" /></span>
      </button>
      <figcaption data-part="name" className="text-center font-semibold">{s.name}</figcaption>
      {open ? <Lightbox images={[{ src: s.src, label: `${s.name} · ${seriesHeight(s.heightCm)}` }]} start={0} onClose={() => setOpen(false)} testId="dw-series-lightbox" /> : null}
    </figure>
  );
}
