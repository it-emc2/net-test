// One line of „Auf diesem Gerät gespeichert“: what it is, its state, and its buttons.
import type { ReactNode } from "react";
import { Button } from "../../shared/ui/index.js";
import type { ItemState } from "./useDeviceUpload.js";

export function DeviceRow({ label, state, upload, busyAll, onUpload, children }: {
  label: string;
  /** the state word of the device copy (e.g. „● wartet auf Internet“) */
  state: string;
  upload?: ItemState;
  busyAll?: boolean;
  /** missing = nothing to upload (already on the server, or not uploadable) */
  onUpload?: () => void;
  /** further buttons (Öffnen, ✕) */
  children?: ReactNode;
}) {
  const busy = upload?.status === "busy";
  const problem = upload && (upload.status === "kept" || upload.status === "failed") ? upload : null;
  return (
    <li data-testid="device-draft" className="grid gap-1 border-t border-border pt-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-60 flex-1">{label}</span>
        <strong>{state}</strong>
        {onUpload && problem?.status !== "kept" ? (
          <Button onClick={onUpload} disabled={busy || busyAll}>{busy ? "Wird übertragen …" : problem ? "Erneut versuchen" : "Hochladen"}</Button>
        ) : null}
        {children}
      </div>
      {problem ? <p role="status" className="m-0 font-semibold text-destructive">{problem.message}</p> : null}
    </li>
  );
}
