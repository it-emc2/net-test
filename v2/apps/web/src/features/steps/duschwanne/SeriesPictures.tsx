// The two tray series, shown before any size is typed (owner 2026-11-30): one picture per line with
// its name and its height — every tray of a line has the same picture and the same height
// (rules.ts SERIES_PICTURES). To show the customer, not to choose: a tap opens the picture large;
// the line is chosen with the line buttons, the tray below once the size is typed.
import { ZoomIn } from "lucide-react";
import { useState } from "react";
import { IMG, Lightbox, cn } from "../../../shared/ui/index.js";
import { SERIES_PICTURES, seriesHeight, type Line } from "./rules.js";

export function SeriesPictures({ line }: { line: Line }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <section data-testid="dw-series" aria-label="Die beiden Duschwannen-Linien" className="grid grid-cols-2 gap-3">
      {SERIES_PICTURES.map((s, i) => (
        <figure key={s.line} data-line={s.line} data-active={s.line === line || undefined}
          className={cn("m-0 grid min-w-0 content-start gap-2 rounded-xl border-2 p-2", s.line === line ? "border-primary" : "border-border")}>
          <button type="button" aria-label={`${s.name} – vergrößern`} onClick={() => setOpen(i)}
            className="relative block min-h-12 w-full cursor-zoom-in rounded-lg border-0 bg-transparent p-0">
            <img src={s.src} alt="" loading="lazy" decoding="async" className={cn(IMG.hero, "mx-auto block w-auto max-w-full rounded-lg object-contain")} />
            <span data-part="height" className="absolute left-2 top-2 rounded-full bg-card px-2.5 py-0.5 text-[0.95rem] font-semibold text-card-foreground shadow">{seriesHeight(s.heightCm)}</span>
            <span aria-hidden className="absolute bottom-2 right-2 grid size-8 place-items-center rounded-full bg-card text-card-foreground shadow"><ZoomIn className="size-4" /></span>
          </button>
          <figcaption data-part="name" className="text-center font-semibold">{s.name}</figcaption>
        </figure>
      ))}
      {open != null ? <Lightbox images={SERIES_PICTURES.map((s) => ({ src: s.src, label: `${s.name} · ${seriesHeight(s.heightCm)}` }))} start={open} onClose={() => setOpen(null)} testId="dw-series-lightbox" /> : null}
    </section>
  );
}
