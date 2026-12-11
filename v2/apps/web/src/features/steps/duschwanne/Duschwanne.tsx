// Duschwanne (Badumbau; ADR 026, phase 4): the switch, the product line, the size with the
// trays that fit it, the Slate colour, accessories and a free item. The stored fields are
// exactly today's (test/duschwanne.test.tsx compares with what today's UI stores and shows
// for the same inputs). The trays are cards with a big picture on top, "Ihre Auswahl" a hero picture above
// the name (owner 2026-11-25); the picture: rules.ts `trayImage` — Products.image, else the series picture,
// else an outline to scale. A card's picture opens large without choosing the tray; „Auswählen“ chooses (owner 2026-11-30).
import { useQuery } from "@tanstack/react-query";
import { Check as Tick, Minus, Plus, ZoomIn } from "lucide-react";
import { useEffect, useState } from "react";
import { call } from "../../../shared/api/index.js";
import { Button, Card, CardTitle, Field, Input, Lightbox, Switch, cn, IMG } from "../../../shared/ui/index.js";
import { Internal } from "../../../shared/ui/internal.js";
import { useOfferField, useOfferStore } from "../../offer/index.js";
import { arbeitenChanges } from "../arbeiten/rules.js";
import { SeriesPictures } from "./SeriesPictures.js";
import {
  ACCESSORIES, COLORS, LINE_DEFAULTED, LINE_TEXT, UNTERBAU, accessoryText, badoluxBase, changeSize, cheaper, chooseLine, colorImage, customItem, isSlate, lineOf, pickTray, priceText, searches,
  stepQty, stockText, summary, switchTray, toggleAccessory, trayExtras, trayFootprint, trayImage, trayOn, trayTitle, type Line, type Tray,
} from "./rules.js";

const DW = "duschwanne";
type Fields = Record<string, unknown>;
const offerNow = () => (useOfferStore.getState().offer ?? {}) as Record<string, any>;
const dwNow = (): Fields => offerNow().duschwanne ?? {};
/** change the tray; the work tasks that follow from it (and their time) change with it */
const write = (fields: Fields) => useOfferStore.getState().patchAll(arbeitenChanges(offerNow(), fields));
const remember = (key: string, value: unknown) => useOfferStore.getState().remember(key, value);
/** the tray picked last, with the size searched for — so a change of the size can offer it back */
interface Saved { productId: string; name: string; searchW: string; searchL: string }

/** the value once it has stood still for a moment — typing a size must not search per keystroke */
function useSettled<T>(value: T, ms = 160): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => { const t = setTimeout(() => setSettled(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return settled;
}

function useTrays(query: string | undefined) {
  return useQuery({
    queryKey: ["trays", query], enabled: !!query, staleTime: 5 * 60_000, retry: false,
    queryFn: ({ signal }) => call("traySuggest", { query: query!, signal }).then((r) => r.results as Tray[]),
  });
}

/** A neutral outline in the tray's width : length ratio (long side across) — when there is no picture. */
function TrayOutline({ size }: { size: { w: number; l: number } | null }) {
  const ratio = size ? Math.min(size.w, size.l) / Math.max(size.w, size.l) : 1;
  const rw = Math.min(88, 52 / ratio), rh = Math.max(8, rw * ratio); // fits a 88 × 52 box, long side across
  return (
    <svg viewBox="0 0 100 60" aria-hidden className="size-full text-muted-foreground">
      <rect x={(100 - rw) / 2} y={(60 - rh) / 2} width={rw} height={rh} rx={2} fill="currentColor" fillOpacity={0.12} stroke="currentColor" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
/** The picture of a tray, the whole tray visible on the photo plate: `card` in a tray card (IMG.product),
 *  `hero` in „Ihre Auswahl“ (IMG.hero). A missing file falls back to the outline (no broken-image icon).
 *  `on`: the chosen card — a filled tick badge in the picture's corner (the look of shared/ui/swatch.tsx).
 *  `onZoom`: a real picture is a button of its own that shows it large — WITHOUT choosing the tray (owner
 *  2026-11-30: show the customer the tray before adding it). The outline is no button. */
function TrayPicture({ src, size, big, on, onZoom, name }: { src: string | null; size: { w: number; l: number } | null; big?: boolean; on?: boolean; onZoom?: () => void; name?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const show = src && failed !== src ? src : null;
  const img = show ? <img src={show} alt="" loading="lazy" decoding="async" className={cn(big ? IMG.hero : IMG.product, "mx-auto block w-auto max-w-full rounded-lg object-contain")} onError={() => setFailed(show)} /> : null;
  return (
    <span data-part="picture" data-src={show ?? ""} className="relative block w-full">
      {img && onZoom ? (
        <button type="button" data-part="zoom" aria-label={`Bild vergrößern: ${name ?? "Duschwanne"}`} onClick={onZoom}
          className="relative block w-full cursor-zoom-in rounded-lg border-0 bg-transparent p-0">
          {img}
          <span aria-hidden className="absolute bottom-1.5 right-1.5 grid size-8 place-items-center rounded-full bg-card/90 text-foreground shadow ring-1 ring-border"><ZoomIn className="size-5" /></span>
        </button>
      ) : img ?? <span className={cn("grid w-full place-items-center rounded-lg bg-muted", big ? "h-52 p-4" : "h-32 p-3")}><TrayOutline size={size} /></span>}
      {on ? (
        <span aria-hidden data-part="check" className="absolute right-1.5 top-1.5 grid size-8 place-items-center rounded-full bg-primary text-primary-foreground shadow-md ring-2 ring-card">
          <Tick className="size-5" strokeWidth={3} />
        </span>
      ) : null}
    </span>
  );
}

/** the grid of tray cards: 3 across on the tablet, 2 on a wide phone, 1 on a narrow one */
const TRAY_GRID = "grid min-w-0 grid-cols-1 gap-3 min-[480px]:grid-cols-2 sm:grid-cols-3";

function TrayCard({ tray, line, best, selected, pinned, onPick }: { tray: Tray; line: Line; best: boolean; selected: boolean; pinned?: boolean; onPick: () => void }) {
  const title = trayTitle(tray, line);
  const stock = stockText(tray);
  const extras = trayExtras(tray, title);
  const src = trayImage(tray, tray.productId, line);
  const [zoom, setZoom] = useState(false);
  const picture = <TrayPicture src={src} size={trayFootprint(tray)} on={selected} onZoom={src ? () => setZoom(true) : undefined} name={title} />;
  // a tray with a picture: the picture (large view) above the label (the choice), side by side in one card;
  // a tray without one: the outline is part of the label and chooses, as before
  return (
    <div data-testid="tray-card" data-id={tray.productId} data-selected={selected} data-pinned={!!pinned} title={tray.name ?? ""}
      className={cn("relative flex min-w-0 flex-col gap-2 rounded-xl border-2 p-1.5 pb-3 text-foreground transition-colors has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring",
        selected ? "border-primary bg-primary/10 ring-1 ring-primary dark:bg-primary/25" : "border-border bg-card hover:border-input")}>
      {src ? picture : null}
      <label className="flex min-w-0 flex-1 cursor-pointer flex-col gap-2">
        <input type="radio" name="traySuggestion" className="sr-only" value={tray.productId} checked={selected} onChange={onPick} />
        {src ? null : picture}
        <span className="grid min-w-0 gap-1 px-1.5 hyphens-auto [overflow-wrap:break-word]">
          <span data-part="title" className={cn("leading-snug", selected ? "font-bold" : "font-semibold")}>{title}</span>
          <span data-part="sub" className="flex flex-wrap gap-x-2 text-[0.9rem] leading-snug text-muted-foreground">
            {best ? <span className="w-full font-semibold text-foreground">Beste Übereinstimmung</span> : null}
            {stock ? <span className={cn(stock.kind === "in" && "text-success", stock.kind === "out" && "text-destructive")} title={tray.stockText ?? ""}>{stock.text}</span> : null}
            {extras ? <span>{extras}</span> : null}
            <span>{line === "standard" ? "Badolux" : "Hassmann"}</span>
          </span>
        </span>
        <span className="mt-auto grid gap-2">
          <Internal><span data-part="price" className="px-1.5 text-lg font-bold">{priceText(tray)}</span></Internal>
          {/* the choice, visible as such: the label around it is the radio button's */}
          <span aria-hidden data-part="choose" className={cn("mx-1.5 flex min-h-12 items-center justify-center gap-1.5 rounded-lg border-2 px-3 font-semibold",
            selected ? "border-primary bg-primary text-primary-foreground" : "border-input bg-card text-[var(--primary-text)]")}>
            {selected ? <><Tick className="size-5" strokeWidth={3} />Ausgewählt</> : "Auswählen"}
          </span>
        </span>
      </label>
      {zoom && src ? <Lightbox images={[{ src, label: title }]} start={0} onClose={() => setZoom(false)} testId="tray-lightbox" /> : null}
    </div>
  );
}

/** The size and the trays that fit it. */
function Search({ line }: { line: Line }) {
  const w = useOfferField<string>(DW, "tray_w_cm") ?? "";
  const l = useOfferField<string>(DW, "tray_l_cm") ?? "";
  const chosen = String(useOfferField(DW, "chosenTrayProductId") ?? "");
  const remembered = useOfferStore((s) => s.scratch.traySaved as Saved | undefined);
  const typed = searches(w, l);
  const key = useSettled(typed?.premium ?? "");
  const q = typed && key === typed.premium ? typed : null; // null while the size is still being typed
  const premium = useTrays(q?.premium), standard = useTrays(q?.standard);
  const loading = !!typed && (!q || premium.isPending || standard.isPending);
  const lists = { premium: premium.data ?? [], standard: standard.data ?? [] };
  const other: Line = line === "standard" ? "premium" : "standard";
  const active = lists[line], rest = lists[other];
  // an offer opened with a tray has no "picked last" yet: the stored tray stands in
  const saved: Saved | null = remembered ?? (chosen ? { productId: chosen, name: "", searchW: w, searchL: l } : null);
  const inActive = saved ? active.find((p) => p.productId === saved.productId) : undefined;
  const pinned = saved && !inActive ? rest.find((p) => p.productId === saved.productId) : undefined;
  const dropped = !!q && !loading && !!remembered && !chosen && !inActive && !pinned ? remembered : null;

  // the tray picked last fits the size again (or its line was switched to) → it is picked again
  const again = !loading && !!remembered && inActive && chosen !== inActive.productId ? inActive : undefined;
  useEffect(() => { if (again) write(pickTray(again)); }, [again]);

  const setSize = (nw: string, nl: string) => { if (!nw.trim() && !nl.trim()) remember("traySaved", undefined); write(changeSize(nw, nl)); };
  const pick = (p: Tray) => { remember("traySaved", { productId: p.productId, name: p.name ?? "", searchW: w, searchL: l } satisfies Saved); write(pickTray(p)); };
  const toLine = (to: Line, keep: boolean) => { if (!keep) remember("traySaved", undefined); write(chooseLine(to, keep)); };
  const offer = line === "premium" ? cheaper(active.find((p) => p.productId === chosen), lists.standard) : null;
  const nothingAnywhere = !!q && !loading && !active.length && !rest.length;
  useEffect(() => { remember("trayNoMatch", nothingAnywhere); }, [nothingAnywhere]);

  return (
    <>
      <SeriesPictures line={line} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Breite in cm" id="dw-width" type="number" inputMode="numeric" min={20} step={1} placeholder="z. B. 90" value={w} onChange={(e) => setSize(e.target.value, l)} />
        <Field label="Tiefe in cm" id="dw-length" type="number" inputMode="numeric" min={2} step={1} placeholder="z. B. 120" value={l} onChange={(e) => setSize(w, e.target.value)} />
      </div>
      {!typed ? null : loading ? <p className="m-0 text-muted-foreground">Suche…</p> : (
        <div className="grid gap-2" data-testid="tray-results">
          {pinned ? (
            <div className="grid gap-2 rounded-lg border-2 border-dashed border-border p-3">
              <p className="m-0 font-semibold" data-testid="tray-note">⚑ Gespeicherte Auswahl aus der Linie {LINE_TEXT[other].name}</p>
              <div className={TRAY_GRID}><TrayCard tray={pinned} line={other} best={false} selected pinned onPick={() => {}} /></div>
              <p className="m-0 text-[0.95rem]" data-testid="tray-note">Linie und Preis bleiben unverändert, wie gespeichert. Ein Wechsel tauscht auch Ablaufgarnitur und Kleinmaterial und ändert damit den Angebotspreis.</p>
              <div><Button variant="secondary" onClick={() => toLine(other, true)}>Auf {LINE_TEXT[other].name} umstellen</Button></div>
            </div>
          ) : null}
          {dropped ? (
            <div className="grid gap-2 rounded-lg border-2 border-destructive p-3" data-testid="tray-note">
              <p className="m-0"><strong>Bisherige Auswahl entfernt: {dropped.name || dropped.productId}</strong> Sie passt nicht mehr zu den eingegebenen Maßen{dropped.searchW || dropped.searchL ? ` (gesucht war ${dropped.searchW || "?"} × ${dropped.searchL || "?"} cm)` : ""}. Bitte unten neu wählen.</p>
              {dropped.searchW || dropped.searchL ? <div><Button variant="secondary" onClick={() => write(changeSize(dropped.searchW, dropped.searchL))}>Vorherige Maße zurück</Button></div> : null}
            </div>
          ) : null}
          <p className="m-0 text-sm font-bold uppercase tracking-wide text-muted-foreground" id="dw-tray-heading" data-testid="tray-heading">{pinned ? `Weitere ${LINE_TEXT[line].name}-Duschwannen` : `${LINE_TEXT[line].name}-Duschwannen`}</p>
          {active.length ? (
            <div className={TRAY_GRID} role="radiogroup" aria-labelledby="dw-tray-heading">
              {active.slice(0, 3).map((p, i) => <TrayCard key={p.productId} tray={p} line={line} best={i === 0} selected={p.productId === chosen} onPick={() => pick(p)} />)}
            </div>
          ) : null}
          {!active.length && pinned && !dropped ? <p className="m-0 text-muted-foreground">Keine passenden Vorschläge gefunden.</p> : null}
          {!pinned && !dropped && !active.length ? (
            <div className="grid gap-2 rounded-lg border-2 border-border p-3" data-testid="tray-note">
              {rest.length ? (
                <>
                  <p className="m-0"><strong>Keine {LINE_TEXT[line].name}-Duschwanne in dieser Größe.</strong> In der Linie {LINE_TEXT[other].name} gibt es {rest.length} passende Treffer<Internal>{cheapestHint(rest)}</Internal>.</p>
                  <div><Button variant="secondary" onClick={() => toLine(other, false)}>Zu {LINE_TEXT[other].name} wechseln</Button></div>
                </>
              ) : <p className="m-0"><strong>Keine passende Duschwanne gefunden.</strong> Weder Badolux noch Hassmann liefert für diese Maße ein Produkt — bitte unten als freien Posten erfassen.</p>}
            </div>
          ) : null}
        </div>
      )}
      {offer ? (
        <div className="grid gap-2 rounded-lg border-2 border-primary p-3" data-testid="tray-cheaper">
          <p className="m-0"><strong>{offer.text}</strong> {offer.detail}</p>
          <div><Button variant="secondary" onClick={() => { remember("traySaved", { productId: offer.tray.productId, name: offer.tray.name ?? "", searchW: w, searchL: l } satisfies Saved); write({ ...chooseLine("standard", true), ...pickTray(offer.tray) }); }}>Auf Badolux wechseln</Button></div>
        </div>
      ) : null}
      <Chosen line={line} tray={[...active, ...rest].find((p) => p.productId === chosen)} />
    </>
  );
}
const cheapestHint = (list: readonly Tray[]) => { const c = Math.min(...list.map((p) => Number(p.price)).filter(Number.isFinite)); return Number.isFinite(c) ? ` ab ${c.toFixed(2).replace(".", ",")} €` : ""; };

/** The Slate colour (only for Slate trays) and "Ihre Auswahl". */
function Chosen({ line, tray }: { line: Line; tray: Tray | undefined }) {
  const dw = useOfferStore((s) => (s.offer as Record<string, any> | null)?.duschwanne as Fields | undefined) ?? {};
  const chosen = String(dw.chosenTrayProductId ?? "");
  const color = String(dw.trayColor ?? "Weiss");
  const sum = summary(dw, tray, line);
  return (
    <>
      {isSlate(chosen) ? (
        <fieldset className="m-0 grid min-w-0 gap-1.5 border-0 p-0">
          <legend className="mb-1.5 p-0 font-semibold">Farbe der Duschwanne Slate</legend>
          <div className="flex flex-wrap gap-2">
            {COLORS.map((c) => (
              <label key={c.value} className="grid w-24 cursor-pointer justify-items-center gap-1 rounded-lg border-2 border-input bg-card p-2 text-center has-[:checked]:border-primary has-[:checked]:bg-accent-weak has-[:checked]:font-bold">
                <input type="radio" name="trayColor" className="sr-only" value={c.value} checked={color === c.value} onChange={() => write({ trayColor: c.value })} />
                <img src={colorImage(c.value)} alt="" className={cn(IMG.swatch, "rounded-full object-cover")} loading="lazy" />
                {c.label}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      {sum ? (
        <div className="grid gap-2 rounded-lg border-2 border-border p-3" data-testid="tray-summary">
          <p className="m-0 text-sm font-bold uppercase tracking-wide text-muted-foreground">Ihre Auswahl</p>
          <TrayPicture src={trayImage(tray, chosen, line, color)} size={trayFootprint(tray, dw.traySize)} big />
          <div className="grid min-w-0 gap-0.5">
            <p className="m-0 text-lg leading-snug"><strong>{sum.title}</strong></p>
            <p className="m-0 text-muted-foreground">{sum.sub}{sum.price ? <Internal>{` · ${sum.price}`}</Internal> : null}</p>
          </div>
          {sum.items.length ? <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0">{sum.items.map((i) => <li key={i}>{i}</li>)}</ul> : null}
        </div>
      ) : null}
    </>
  );
}

function Accessories({ line }: { line: Line }) {
  const dw = useOfferStore((s) => (s.offer as Record<string, any> | null)?.duschwanne as Fields | undefined) ?? {};
  const qty = String(dw.stelzlagerQty ?? "8");
  const base = badoluxBase(dw);
  return (
    <fieldset className="m-0 grid min-w-0 gap-2 border-0 p-0">
      <legend className="mb-1.5 p-0 font-semibold">Zubehör</legend>
      {ACCESSORIES.map((a) => {
        // Badolux tray: no Stelzlager to choose — the Unterbau it always comes with, read-only
        if (a.name === "stelzlager" && base) {
          return (
            <div key="unterbau" data-testid="acc-unterbau" className="flex min-h-12 items-center gap-3 rounded-lg border-2 border-primary bg-card px-4 py-2">
              <Tick aria-hidden className="size-5 shrink-0 text-primary" strokeWidth={3} />
              <span className="grid"><span data-part="caption" className="font-bold">{UNTERBAU.caption}</span><small data-part="small" className="text-muted-foreground">{UNTERBAU.small}</small></span>
            </div>
          );
        }
        const on = !!dw[a.name];
        const text = accessoryText(a, line);
        return (
          <div key={a.name} data-testid={`acc-${a.name}`} className="grid gap-2 rounded-lg border-2 border-input bg-card px-4 py-2 has-[:checked]:border-primary">
            <label className="flex min-h-12 cursor-pointer items-center gap-3">
              <input type="checkbox" className="size-5 shrink-0 accent-[var(--primary)]" checked={on} onChange={(e) => write(toggleAccessory(a.name, a.value, e.target.checked))} />
              <img src={a.img} alt="" className={cn(IMG.row, "rounded object-cover")} loading="lazy" />
              <span className="grid"><span data-part="caption" className={cn(on && "font-bold")}>{text.caption}</span><small data-part="small" className="text-muted-foreground">{text.small}</small></span>
            </label>
            {a.name === "stelzlager" && on ? (
              <div className="flex items-center gap-2" data-testid="stelzlager-qty">
                <Button variant="outline" size="icon" aria-label="Weniger" onClick={() => write(stepQty(qty, -1))}><Minus aria-hidden /></Button>
                <div className="w-20"><Input type="number" inputMode="numeric" min={1} max={99} aria-label="Anzahl Stelzlager" value={qty} onChange={(e) => write({ stelzlagerQty: e.target.value })} /></div>
                <Button variant="outline" size="icon" aria-label="Mehr" onClick={() => write(stepQty(qty, 1))}><Plus aria-hidden /></Button>
              </div>
            ) : null}
          </div>
        );
      })}
    </fieldset>
  );
}

/** A tray that is not in the search (special shape): name and price by hand. */
function FreeItem() {
  const dw = useOfferStore((s) => (s.offer as Record<string, any> | null)?.duschwanne as Fields | undefined) ?? {};
  const urgent = !!useOfferStore((s) => s.scratch.trayNoMatch);
  const set = (field: string, value: string) => write(customItem(dwNow(), { [field]: value }));
  const text = (k: string) => String(dw[k] ?? "");
  return (
    <details className={cn("rounded-lg border-2 bg-card", urgent ? "border-destructive" : "border-border")} open={urgent || undefined} data-testid="tray-custom">
      <summary className="flex min-h-12 cursor-pointer items-center px-4 font-semibold">{urgent ? "Sonderform / Maßanfertigung — freien Posten erfassen" : "Duschwanne nicht gefunden? Freien Posten anlegen"}</summary>
      <div className="grid gap-3 p-3 pt-0">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Bezeichnung" id="dw-custom-name" placeholder="z. B. Duschwanne geschwungen 100x100" autoComplete="off" value={text("dwCustomName")} onChange={(e) => set("dwCustomName", e.target.value)} />
          <Field label="Preis" id="dw-custom-price" inputMode="decimal" placeholder="z. B. 799,00" autoComplete="off" value={text("dwCustomPrice")} onChange={(e) => set("dwCustomPrice", e.target.value)} />
          <Field label="Menge" id="dw-custom-qty" type="number" inputMode="numeric" min={1} step={1} value={text("dwCustomQty")} onChange={(e) => set("dwCustomQty", e.target.value)} />
          <Field label="ID" id="dw-custom-id" placeholder="z. B. DW-CUS-001" autoComplete="off" value={text("dwCustomId")} onChange={(e) => set("dwCustomId", e.target.value)} />
        </div>
        <p className="m-0 text-[0.9rem] text-muted-foreground">Falls die passende Duschwanne oben nicht gefunden wird: hier Bezeichnung und Preis manuell eintragen. Erscheint in Kosten &amp; Angebot unter „Duschwanne".</p>
      </div>
    </details>
  );
}

export function Duschwanne() {
  const dw = useOfferStore((s) => (s.offer as Record<string, any> | null)?.duschwanne as Fields | undefined) ?? {};
  const on = trayOn(dw);
  const line = lineOf(dw);
  const toggle = (next: boolean) => {
    const st = useOfferStore.getState();
    const r = switchTray(dwNow(), next, (st.scratch.trayParked as Fields | undefined) ?? null);
    st.remember("trayParked", r.parked);
    // a NEW offer: the first time the tray is switched on, Badolux is preselected (never on an opened offer, never again)
    const first = next && !st.scratch[LINE_DEFAULTED];
    if (next) st.remember(LINE_DEFAULTED, true);
    write(first && lineOf(dwNow()) === "premium" ? { ...r.changes, ...chooseLine("standard") } : r.changes);
  };
  return (
    <Card aria-labelledby="dw-title">
      <CardTitle id="dw-title">Duschwanne</CardTitle>
      <div className="flex items-center gap-3">
        <Switch id="dw-on" checked={on} onChange={toggle} label="Duschwanne" />
        <label htmlFor="dw-on" className="grid cursor-pointer"><strong>Duschwanne</strong><small className="text-muted-foreground">Wanne, Zubehör und Kleinmaterial im Angebot. Aus: nichts berechnet, die Auswahl bleibt erhalten.</small></label>
      </div>
      {on ? (
        <>
          <div className="grid gap-3 rounded-lg border-2 border-border p-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="grid"><strong>Produktlinie</strong><small className="text-muted-foreground" data-testid="tier-line">Nur Produkte von {LINE_TEXT[line].brand}</small></div>
              <div className="flex gap-2" role="group" aria-label="Produktlinie wählen">
                {(["standard", "premium"] as const).map((t) => (
                  <button key={t} type="button" aria-pressed={line === t} onClick={() => { if (line !== t) { remember("traySaved", undefined); write(chooseLine(t)); } }}
                    className={cn("grid min-h-12 cursor-pointer rounded-lg border-2 px-4 py-1 text-left", line === t ? "border-primary bg-accent-weak" : "border-input bg-card")}>
                    <strong>{LINE_TEXT[t].name}</strong><span className="text-[0.85rem] text-muted-foreground">{LINE_TEXT[t].sub}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-3">
              <label htmlFor="dw-hint" className="grid cursor-pointer"><strong>Hinweis Zusatzkosten</strong><small className="text-muted-foreground">Ebenerdige Montage — Hinweis im Angebot einblenden</small></label>
              <Switch id="dw-hint" checked={!!dw.ebenerdigeMontage} onChange={(v) => write({ ebenerdigeMontage: v })} label="Hinweis zu möglichen Zusatzkosten einblenden" />
            </div>
          </div>
          <Search line={line} />
          <Accessories line={line} />
          <FreeItem />
        </>
      ) : null}
    </Card>
  );
}
