// Handlauf, step "Handläufe": the card „Fotos“ above the configurator — photos of the stairs, taken
// with the camera or picked from the library on the iPad, as a compact grid of 96 px tiles. Rules and
// texts: fotos-rules.ts. Each photo goes up at once (smaller, with its thumbnail); a failed one stays
// as a tile with „Erneut versuchen“. Only the references are stored in the offer.
import { useQuery } from "@tanstack/react-query";
import { pathOf } from "@oc/api-contract";
import { TriangleAlert, Camera, ImageOff, LoaderCircle, RotateCcw, Trash2, X } from "lucide-react";
import { useId, useState } from "react";
import { ApiFailure, call } from "../../../shared/api/index.js";
import { toBase64 } from "../../../shared/lib/base64.js";
import { reducePhoto, thumbPhoto } from "../../../shared/lib/photo-reduce.js";
import { Alert, Card, CardTitle, Lightbox, cn } from "../../../shared/ui/index.js";
import { PhotoThumb } from "../../../shared/ui/photo-thumb.js";
import { useOfferStore } from "../../offer/index.js";
import { photoKey } from "../kundendaten/kassenantrag-rules.js";
import { FOTOS_KEY, TEXT, countText, largeOf, refsOf, room, storedRefs, type FotoRef } from "./fotos-rules.js";
import { HINT } from "./ui.js";

type Fields = Record<string, unknown>;
interface Pending { tmp: string; file: File; failed: string }
const offerNow = () => useOfferStore.getState().offer as Fields | null;
const writeRefs = (refs: readonly FotoRef[]) => useOfferStore.getState().setTop({ [FOTOS_KEY]: storedRefs(refs) });
const TILE = "relative size-[96px] shrink-0 overflow-hidden rounded-lg";
const BADGE = "absolute grid size-8 cursor-pointer place-items-center rounded-full border-0 bg-card/90 p-0 text-foreground shadow [&_svg]:size-4";
const src = (id: string) => ({ full: pathOf("offerPhoto", { id }), thumb: pathOf("offerPhotoThumb", { id }) });

export function Fotos() {
  const refs = refsOf(useOfferStore((s) => s.offer) as Fields | null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [msg, setMsg] = useState("");
  const [large, setLarge] = useState<number | null>(null);
  const id = useId();
  const ids = refs.map((r) => r.id).join(",");
  const q = useQuery({ queryKey: ["offer-photos", ids], enabled: !!ids, retry: false, staleTime: 30_000, queryFn: ({ signal }) => call("offerPhotos", { query: `ids=${ids}`, signal }) });
  const known = new Map((q.data?.photos ?? []).map((p) => [p.id, p]));
  const filed = (fid: string) => known.get(fid)?.filed === true;
  const gone = (fid: string) => q.isSuccess && !known.has(fid);
  const free = room(refs.length, pending.length);

  const upload = async (p: Pending) => {
    const fail = (text: string) => setPending((l) => l.map((x) => (x.tmp === p.tmp ? { ...x, failed: text } : x)));
    setPending((l) => l.map((x) => (x.tmp === p.tmp ? { ...x, failed: "" } : x)));
    const st = useOfferStore.getState(), opened = st.dealId, key = photoKey(st.offer as Fields | null, st.dealId);
    if (!key) return fail(TEXT.noKey);
    try {
      const photo = await reducePhoto(p.file, "treppe");
      if (!photo) return fail(TEXT.reduceFailed);
      const thumb = await thumbPhoto(photo.blob);
      const f = await call("offerPhotoUpload", { body: { key, scope: "hl", name: photo.name, mime: photo.mime, base64: await toBase64(photo.blob), ...(thumb ? { thumb: await toBase64(thumb) } : {}) } });
      if (useOfferStore.getState().dealId !== opened) return; // another offer was opened meanwhile
      writeRefs([...refsOf(offerNow()), { id: f.id, name: f.name }]);
      setPending((l) => l.filter((x) => x.tmp !== p.tmp));
    } catch (e) {
      fail(e instanceof ApiFailure ? e.message : TEXT.uploadFailed);
    }
  };
  const add = (files: File[]) => {
    setMsg("");
    const taken = files.slice(0, free);
    if (files.length > taken.length) setMsg(TEXT.full);
    const added = taken.map((file) => ({ tmp: crypto.randomUUID(), file, failed: "" }));
    setPending((l) => [...l, ...added]);
    for (const p of added) void upload(p);
  };
  const remove = async (r: FotoRef) => {
    setMsg("");
    try { await call("offerPhotoDelete", { params: { id: r.id } }); }
    catch (e) {
      if (!(e instanceof ApiFailure && e.status === 404)) { // gone already → out of the list too
        setMsg(e instanceof ApiFailure ? `${TEXT.removeFailed} ${e.message}` : TEXT.removeFailed);
        if (e instanceof ApiFailure && e.status === 409) void q.refetch();
        return;
      }
    }
    writeRefs(refsOf(offerNow()).filter((x) => x.id !== r.id));
  };
  const shown = refs.filter((r) => !gone(r.id));
  const images = shown.map((r, i) => largeOf(r, filed(r.id), src(r.id), i + 1));

  return (
    <Card aria-labelledby="hl-fotos-title" data-testid="hl-fotos">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <CardTitle id="hl-fotos-title">{TEXT.title}</CardTitle>
        <span className="text-[0.9rem] text-muted-foreground" data-part="count">{countText(refs.length)}</span>
      </div>
      <p className={HINT} data-part="hint">{TEXT.hint}</p>
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0" aria-label="Fotos der Treppe">
        {refs.map((r, i) => (
          <li key={r.id} className={TILE} data-testid="hl-foto" data-filed={filed(r.id) ? "true" : "false"}>
            {gone(r.id) ? (
              <span className="grid size-full place-items-center gap-1 bg-muted p-1 text-center text-[0.8rem] text-muted-foreground" data-part="gone"><ImageOff aria-hidden className="size-5" />{TEXT.gone}</span>
            ) : (
              <PhotoThumb src={src(r.id).thumb} label={r.name || `Foto ${i + 1}`} className="aspect-auto size-full" onOpen={() => setLarge(shown.findIndex((x) => x.id === r.id))} />
            )}
            {filed(r.id) ? <span className="pointer-events-none absolute bottom-1 left-1 rounded-full bg-card/90 px-2 text-[0.8rem] font-semibold text-foreground" data-part="filed">{TEXT.filedMark}</span> : null}
            {!filed(r.id) ? <button type="button" className={cn(BADGE, "right-1 top-1")} aria-label={`${r.name || `Foto ${i + 1}`} entfernen`} onClick={() => void remove(r)}><Trash2 aria-hidden /></button> : null}
          </li>
        ))}
        {pending.map((p) => (
          <li key={p.tmp} className={cn(TILE, "grid place-items-center border-2 border-border bg-muted p-1 text-center text-[0.8rem]")} data-testid="hl-foto-pending" data-state={p.failed ? "failed" : "busy"}>
            {p.failed ? (
              <>
                <span className="grid justify-items-center gap-0.5 text-destructive" title={p.failed}><TriangleAlert aria-hidden className="size-5" />{TEXT.failed}</span>
                <button type="button" className={cn(BADGE, "bottom-1 left-1")} aria-label={`${p.file.name}: ${TEXT.retry}`} onClick={() => void upload(p)}><RotateCcw aria-hidden /></button>
                <button type="button" className={cn(BADGE, "bottom-1 right-1")} aria-label={`${p.file.name}: ${TEXT.discard}`} onClick={() => setPending((l) => l.filter((x) => x.tmp !== p.tmp))}><X aria-hidden /></button>
              </>
            ) : <span className="grid justify-items-center gap-0.5 text-muted-foreground" role="status"><LoaderCircle aria-hidden className="size-5 animate-spin" />{TEXT.busy}</span>}
          </li>
        ))}
        {free > 0 ? (
          <li className={TILE}>
            <label htmlFor={`${id}-file`} className="grid size-full cursor-pointer place-items-center content-center gap-1 rounded-lg border-2 border-dashed border-control bg-card text-[0.85rem] font-semibold text-foreground">
              <Camera aria-hidden className="size-6" />{TEXT.addShort}
            </label>
            {/* no `capture`: on the iPad the camera AND the library are offered */}
            <input id={`${id}-file`} data-testid="hl-foto-file" type="file" accept="image/*" multiple hidden aria-label={TEXT.add}
              onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (files.length) add(files); }} />
          </li>
        ) : null}
      </ul>
      {pending.find((p) => p.failed) ? <p className="m-0 text-[0.9rem] text-destructive" role="alert">{pending.find((p) => p.failed)!.failed}</p> : null}
      {msg ? <Alert kind="error" className="my-0">{msg}</Alert> : null}
      {large != null && images[large] ? <Lightbox images={images} start={large} onClose={() => setLarge(null)} testId="hl-foto-large" /> : null}
    </Card>
  );
}
