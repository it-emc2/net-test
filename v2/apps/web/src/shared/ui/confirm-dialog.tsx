// Our own small question dialog (U-174) instead of the browser's window.confirm, which Safari on the
// iPad shows as a system box with the page's address in it. Title, text, two clear buttons; the focus
// stays inside (Tab / Shift+Tab go round), starts on „Abbrechen“; Escape and a tap outside cancel.
import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { Button } from "./button.js";

export function ConfirmDialog({ title, children, confirmLabel, cancelLabel = "Abbrechen", onConfirm, onCancel, testId = "confirm-dialog" }: {
  title: string; children?: ReactNode; confirmLabel: string; cancelLabel?: string;
  onConfirm: () => void; onCancel: () => void; testId?: string;
}) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => { cancel.current?.focus(); }, []);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onCancel(); return; }
    if (e.key !== "Tab") return;
    const all = [...(box.current?.querySelectorAll<HTMLElement>("button:not([disabled]), [href], input, [tabindex]:not([tabindex='-1'])") ?? [])];
    if (!all.length) return;
    const first = all[0]!, last = all[all.length - 1]!;
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" data-testid={testId}>
      <div aria-hidden className="absolute inset-0 bg-black/50" onClick={onCancel} />
      <div
        ref={box} role="alertdialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={children ? `${id}-text` : undefined} onKeyDown={onKey}
        className="relative grid w-full max-w-md gap-3 rounded-xl border border-border bg-card p-5 text-card-foreground shadow-xl"
      >
        <h2 id={`${id}-title`} className="m-0 text-lg font-bold">{title}</h2>
        {children ? <div id={`${id}-text`} className="whitespace-pre-line">{children}</div> : null}
        <div className="mt-1 flex flex-wrap justify-end gap-2">
          <Button ref={cancel} variant="outline" onClick={onCancel}>{cancelLabel}</Button>
          <Button onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </div>
  );
}
