// „An Planung übergeben“: button → confirmation → move to „Zuteilen“ → success or a retryable error.
// When it is offered and the texts: handover-rules.ts.
import { useQuery } from "@tanstack/react-query";
import { CalendarCheck, CircleCheck, LoaderCircle } from "lucide-react";
import { useRef, useState } from "react";
import { call, todayQuery } from "../../../shared/api/index.js";
import { Button } from "../../../shared/ui/index.js";
import { useOfferStore } from "../../offer/index.js";
import { TEXT, dealOf, handOverView } from "./handover-rules.js";
import { sendStatus } from "./rules.js";
import { Modal } from "./Senden.js";

/** deals handed over while the app is open: the success stays, the button does not come back */
const handedOver = new Set<string>();

type Phase = "idle" | "ask" | "busy" | "error";

export function HandOver() {
  const offer = (useOfferStore((s) => s.offer) ?? {}) as Record<string, unknown>;
  const deal = dealOf(offer);
  const today = useQuery({ ...todayQuery, enabled: !!deal });
  const [phase, setPhase] = useState<Phase>("idle");
  const lock = useRef(false);
  const view = handOverView({ deal, today: today.data, sent: sendStatus(offer).sent, handedOver: handedOver.has(deal) });

  const run = async () => {
    if (lock.current) return; // a second tap while the first one runs
    lock.current = true;
    setPhase("busy");
    try {
      await call("moveZuteilen", { params: { id: deal }, body: {} });
      handedOver.add(deal);
      setPhase("idle"); // the view turns to the success
    } catch { setPhase("error"); }
    finally { lock.current = false; }
  };

  if (view === "hidden") return null;
  if (view === "done") {
    return (
      <p role="status" data-testid="zf-handover" data-state="done" className="m-0 flex items-center gap-2 rounded-lg border border-[#bfe3cf] bg-[#e8f5ee] px-3 py-3 font-semibold text-[#1e8449]">
        <CircleCheck aria-hidden className="size-5 shrink-0" />{TEXT.done(deal)}
      </p>
    );
  }
  const busy = phase === "busy";
  return (
    <section className="grid gap-2" data-testid="zf-handover" data-state={phase} aria-label={TEXT.action}>
      <Button variant="outline" className="w-fit" title={TEXT.hint} disabled={busy} aria-busy={busy}
        onClick={() => (phase === "error" ? void run() : setPhase("ask"))}>
        {busy ? <LoaderCircle aria-hidden className="animate-spin" /> : <CalendarCheck aria-hidden />}
        {busy ? TEXT.busy : phase === "error" ? TEXT.retry : TEXT.action}
      </Button>
      {phase === "error" ? <p role="alert" className="m-0 font-semibold text-destructive">{TEXT.failed}</p> : null}
      {phase === "ask" ? (
        <Modal id="zf-handover-ask" labelledBy="zf-handover-title" onCancel={() => setPhase("idle")}>
          <h3 id="zf-handover-title" className="m-0 text-lg font-semibold">{TEXT.title}</h3>
          <p className="m-0">{TEXT.question(deal)}</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => setPhase("idle")}>{TEXT.cancel}</Button>
            <Button onClick={() => void run()}>{TEXT.confirm}</Button>
          </div>
        </Modal>
      ) : null}
    </section>
  );
}

/** tests: forget the hand-overs of this session */
export const resetHandOvers = () => handedOver.clear();
