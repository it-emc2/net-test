// Upload state of „Auf diesem Gerät gespeichert“: per item busy / done / kept / failed, one at a time
// or all in a row („Alle hochladen“ goes on after a failure and sums up).
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { uploadSummary, type UploadOutcome } from "./rules.js";

export interface UploadJob {
  id: string;
  label: string;
  /** where the uploaded work opens in this app ("" = nothing to open) */
  open: string;
  run: () => Promise<UploadOutcome>;
}
export type ItemState = { status: "busy" } | (UploadOutcome & { label: string; open: string });

export const DEVICE_KEYS = [["device-drafts"], ["device-legacy"]] as const;

export function useDeviceUpload() {
  const qc = useQueryClient();
  const [states, setStates] = useState<Record<string, ItemState>>({});
  const [summary, setSummary] = useState("");
  const [running, setRunning] = useState(false);

  const runOne = async (job: UploadJob): Promise<UploadOutcome> => {
    setStates((s) => ({ ...s, [job.id]: { status: "busy" } }));
    const out = await job.run().catch((): UploadOutcome => ({ status: "failed", message: "Übertragen hat nicht geklappt." }));
    setStates((s) => ({ ...s, [job.id]: { ...out, label: job.label, open: job.open } }));
    return out;
  };
  const refresh = () => Promise.all(DEVICE_KEYS.map((queryKey) => qc.invalidateQueries({ queryKey: [...queryKey] })));

  const upload = async (job: UploadJob) => {
    setSummary("");
    setRunning(true);
    try { await runOne(job); } finally { setRunning(false); await refresh(); }
  };
  const uploadAll = async (jobs: UploadJob[]) => {
    setRunning(true);
    const outcomes: UploadOutcome[] = [];
    try { for (const job of jobs) outcomes.push(await runOne(job)); } finally {
      setSummary(uploadSummary(outcomes));
      setRunning(false);
      await refresh();
    }
  };
  /** uploaded in this visit — the copies are gone from the device, the line stays to open them */
  const done = Object.entries(states).flatMap(([id, s]) => (s.status === "done" ? [{ id, label: s.label, open: s.open }] : []));
  return { states, summary, running, upload, uploadAll, done };
}
