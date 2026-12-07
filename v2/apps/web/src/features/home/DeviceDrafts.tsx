// „Auf diesem Gerät gespeichert“ (U-016): work kept in this browser's storage. Drafts, offers and the
// old app's named drafts that never reached the server are uploaded from here („Hochladen“ / „Alle hochladen“, upload.ts); what
// cannot be uploaded safely is counted, so the office can check every tablet before the old UI goes.
// When nothing unsent is left, one quiet line says so.
import { isNewOfferType } from "@oc/domain";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { call } from "../../shared/api/index.js";
import { Button, Card, CardTitle } from "../../shared/ui/index.js";
import { DeviceRow } from "./DeviceRow.js";
import { deviceDrafts, removeDeviceDraft } from "./device.js";
import { localDocs } from "./local-docs.js";
import { queuedSaves } from "./offline-queue.js";
import { deviceSummary, draftState, isTempKey, isUnsentDraft, isUploadableQueued, isUploadableQueuedDraft, NEWER_ON_SERVER, shownDrafts, type DeviceDraft, type QueuedSave } from "./rules.js";
import { sessionSnapshots } from "./session-snapshots.js";
import { uploadDeviceDraft, uploadQueuedDraft, uploadQueuedOffer } from "./upload.js";
import { useDeviceUpload, type UploadJob } from "./useDeviceUpload.js";

const TYPE_DE: Record<string, string> = { bu: "Badumbau", bwt: "Badewannentür", hl: "Handlauf", bl: "Badelift", ah: "Alltagshilfe", hms: "HMS", wd: "WD" };
const when = (t?: number | string) => (t ? new Date(t).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
const NOTHING_UNSENT = "Auf diesem Gerät liegt nichts Ungesendetes.";

async function legacy() {
  const [queue, docs, snapshots] = await Promise.all([queuedSaves(), localDocs(), sessionSnapshots()]);
  return { queue, docs, snapshots };
}

export function DeviceDrafts() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [confirm, setConfirm] = useState("");
  const up = useDeviceUpload();
  const q = useQuery({ queryKey: ["device-drafts"], queryFn: deviceDrafts, staleTime: 0, gcTime: 0 });
  const old = useQuery({ queryKey: ["device-legacy"], queryFn: legacy, staleTime: 0, gcTime: 0 });
  const shown = shownDrafts(q.data ?? []);
  // ADR 027 A: a deal with several variants — the device copy is of the variant today's UI edits
  // (the one opened last), and the line names it
  const deals = [...new Set(shown.filter((r) => !isTempKey(r.key)).map((r) => r.key))];
  const lists = useQueries({ queries: deals.map((d) => ({ queryKey: ["variants", d], staleTime: 30_000, retry: false, queryFn: ({ signal }: { signal: AbortSignal }) => call("dealVariants", { params: { dealId: d }, signal }) })) });
  const variantName = (key: string) => {
    const l = lists[deals.indexOf(key)]?.data;
    return l && l.variants.length > 1 ? (l.variants.find((v) => v.isDefault) ?? l.variants[0])?.name ?? "" : "";
  };
  if (!q.data || !old.data) return null; // never confirm „nothing unsent“ before all stores were read

  const { queue, docs, snapshots } = old.data;
  const sum = deviceSummary(q.data, queue, docs, snapshots);
  const draftLabel = (r: DeviceDraft) => {
    const variant = variantName(r.key);
    return `${TYPE_DE[r.offerType ?? ""] ?? r.offerType} · ${r.title || "ohne Namen"} · ${isTempKey(r.key) ? "ohne Deal-Nummer" : `Deal ${r.key}`}${variant ? ` · Variante „${variant}“` : ""} · ${when(r.localAt)}`;
  };
  // „Öffnen“ stays in this app (/app/deal/<key>/<type>, the frame picks the first step); a copy without a known offer type has nothing to open
  const draftJob = (r: DeviceDraft): UploadJob => ({ id: `d:${r.key}`, label: draftLabel(r), open: isNewOfferType(r.offerType) ? `/deal/${r.key}/${r.offerType}` : "", run: () => uploadDeviceDraft(r) });
  const offerJob = (o: QueuedSave): UploadJob => ({ id: `q:${o.id}`, label: `Angebot ${o.body?.offerNumber} (bisherige App) · ${when(o.createdAt)}`, open: "", run: () => uploadQueuedOffer(o) });
  const namedJob = (o: QueuedSave): UploadJob => ({ id: `q:${o.id}`, label: `Entwurf „${o.body?.name}“ (bisherige App) · ${TYPE_DE[o.body?.offerType ?? ""] ?? o.body?.offerType} · ${when(o.createdAt)}`, open: "", run: () => uploadQueuedDraft(o) });
  // the old app's queued saves that can go up, in the order they were saved
  const oldApp = queue.flatMap((o) => (isUploadableQueued(o) ? [offerJob(o)] : isUploadableQueuedDraft(o) ? [namedJob(o)] : []));
  // all of them, also beyond the 8 lines shown
  const jobs = [...q.data.filter((r) => r.dirty && !r.conflict).map(draftJob), ...oldApp]
    .filter((j) => up.states[j.id]?.status !== "kept");

  const counts = [
    sum.queuedOther ? `${sum.queuedOther} weitere ungesendete Speicherungen der bisherigen App auf diesem Gerät (nicht hochladbar) – bitte im Büro melden.` : "",
    sum.orphanDocs ? `${sum.orphanDocs} Entwürfe der bisherigen App nur auf diesem Gerät – bitte im Büro melden.` : "",
    sum.snapshots ? `${sum.snapshots} Sicherungsstände der bisherigen App (Wiederherstellung) auf diesem Gerät.` : "",
  ].filter(Boolean);

  if (!shown.length && !oldApp.length && !counts.length && !up.done.length && !up.summary) {
    return <p data-testid="device-empty" className="m-0 text-muted-foreground">{NOTHING_UNSENT}</p>;
  }
  const del = async (r: DeviceDraft) => {
    if (r.dirty && confirm !== r.key) { setConfirm(r.key); return; } // unsent: ask once, in the page
    await removeDeviceDraft(r.key).catch(() => undefined);
    setConfirm("");
    await qc.invalidateQueries({ queryKey: ["device-drafts"] });
  };
  const unsent = sum.unsentDrafts + sum.queuedOffers + sum.queuedDrafts;
  return (
    <Card data-testid="device-drafts">
      <CardTitle>Auf diesem Gerät gespeichert</CardTitle>
      <p className="m-0 text-muted-foreground" data-testid="device-status">
        {sum.nothingUnsent ? NOTHING_UNSENT
          : unsent ? `${unsent} ${unsent === 1 ? "Stand liegt" : "Stände liegen"} nur auf diesem Gerät. Bitte hochladen, solange Internet da ist.`
          : "Auf diesem Gerät liegt noch Ungesendetes der bisherigen App."}
      </p>
      {jobs.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => void up.uploadAll(jobs)} disabled={up.running}>{up.running ? "Wird übertragen …" : "Alle hochladen"}</Button>
        </div>
      ) : null}
      {up.summary ? <p role="status" className="m-0 font-semibold" data-testid="device-summary">{up.summary}</p> : null}
      <ul className="m-0 grid list-none gap-2 p-0">
        {shown.map((r) => {
          const label = draftLabel(r);
          const job = draftJob(r);
          const unsentHere = isUnsentDraft(r);
          return (
            <DeviceRow key={r.key} label={label} state={draftState(r)} upload={r.conflict ? { status: "kept", message: NEWER_ON_SERVER, label, open: "" } : up.states[job.id]}
              busyAll={up.running} onUpload={r.dirty && !r.conflict ? () => void up.upload(job) : undefined}>
              {unsentHere || !job.open ? null : <Button onClick={() => nav(job.open)}>Öffnen</Button>}
              <Button variant="secondary" aria-label={`Vom Gerät löschen: ${label}`} onClick={() => void del(r)}>
                {confirm === r.key ? "Wirklich löschen (nicht übertragen)" : "✕"}
              </Button>
            </DeviceRow>
          );
        })}
        {oldApp.map((job) => (
          <DeviceRow key={job.id} label={job.label} state="● nicht übertragen" upload={up.states[job.id]} busyAll={up.running} onUpload={() => void up.upload(job)} />
        ))}
        {up.done.map((d) => (
          <li key={d.id} data-testid="device-uploaded" className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
            <span className="min-w-60 flex-1">{d.label}</span>
            <strong>✓ übertragen</strong>
            {d.open ? <Button onClick={() => nav(d.open)}>Öffnen</Button> : null}
          </li>
        ))}
      </ul>
      {counts.map((c) => <p key={c} className="m-0" data-testid="device-legacy-count">{c}</p>)}
    </Card>
  );
}
