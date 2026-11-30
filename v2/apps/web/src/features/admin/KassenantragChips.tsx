// Admin page „Kassenantrag – Auswahl ‚Was fällt schwer?‘“ (rules: kassenantrag-chips.ts). Only while
// the server's switch KASSENANTRAG is on — otherwise a short note, and nothing is loaded.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Plus, Trash2, X } from "lucide-react";
import { useState } from "react";
import { ApiFailure, call } from "../../shared/api/index.js";
import { useKassenantragOn } from "../../shared/lib/feature-flags.js";
import { Alert, Button, Field } from "../../shared/ui/index.js";
import { addChip, confirmChip, discardChip, removeChip, type ChipLists } from "./kassenantrag-chips.js";
import { KASSENANTRAG_CHIP_MAX } from "@oc/domain";

export const CHIPS_KEY = ["admin", "kassenantrag-chips"] as const;
export const TITLE = "Kassenantrag – Auswahl „Was fällt schwer?“";
const failText = (e: unknown) => (e instanceof ApiFailure ? e.message : "Fehler beim Laden.");

function Lists() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: CHIPS_KEY, queryFn: ({ signal }) => call("adminKassenantragChips", { signal }), retry: false, staleTime: 0 });
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const lists: ChipLists = q.data ?? { confirmed: [], proposed: [] };
  const save = async (next: ChipLists | null, done: string) => {
    if (!next) return;
    setBusy(true); setMsg(null);
    try {
      const saved = await call("adminKassenantragChipsSave", { body: next });
      qc.setQueryData(CHIPS_KEY, saved);
      setMsg({ ok: true, text: done });
      return true;
    } catch (e) {
      setMsg({ ok: false, text: failText(e) });
      void q.refetch();
      return false;
    } finally { setBusy(false); }
  };
  const add = async () => { if (await save(addChip(lists, text), "Eintrag hinzugefügt.")) setText(""); };
  if (q.isPending) return <p className="m-0">Lade …</p>;
  if (q.error) return <Alert kind="error">{failText(q.error)}</Alert>;
  return (
    <>
      {msg ? <Alert kind={msg.ok ? "info" : "error"}>{msg.text}</Alert> : null}
      <section className="grid gap-3" aria-labelledby="ka-proposed">
        <h3 id="ka-proposed" className="m-0 text-[1.1rem]">Vorschläge aus dem Außendienst ({lists.proposed.length})</h3>
        {lists.proposed.length ? (
          <ul className="m-0 grid list-none gap-2 p-0" data-testid="ka-proposed-list">
            {lists.proposed.map((p) => (
              <li key={p} className="flex flex-wrap items-center gap-2 rounded-lg border-2 border-border bg-card px-3 py-2">
                <span className="min-w-0 flex-1 break-words">{p}</span>
                <Button disabled={busy} aria-label={`„${p}“ übernehmen`} onClick={() => void save(confirmChip(lists, p), `„${p}“ übernommen.`)}><Check aria-hidden />Übernehmen</Button>
                <Button variant="outline" disabled={busy} aria-label={`„${p}“ verwerfen`} onClick={() => void save(discardChip(lists, p), `„${p}“ verworfen.`)}><X aria-hidden />Verwerfen</Button>
              </li>
            ))}
          </ul>
        ) : <p className="m-0 text-muted-foreground">Keine Vorschläge.</p>}
      </section>
      <section className="grid gap-3" aria-labelledby="ka-confirmed">
        <h3 id="ka-confirmed" className="m-0 text-[1.1rem]">Auswahl für alle ({lists.confirmed.length})</h3>
        {lists.confirmed.length ? (
          <ul className="m-0 grid list-none gap-2 p-0" data-testid="ka-confirmed-list">
            {lists.confirmed.map((c) => (
              <li key={c} className="flex items-center gap-2 rounded-lg border-2 border-border bg-card px-3 py-1">
                <span className="min-w-0 flex-1 break-words">{c}</span>
                <Button variant="ghost" size="icon" disabled={busy} aria-label={`„${c}“ entfernen`} onClick={() => void save(removeChip(lists, c), `„${c}“ entfernt.`)}><Trash2 aria-hidden /></Button>
              </li>
            ))}
          </ul>
        ) : <p className="m-0 text-muted-foreground">Keine Einträge – im Außendienst erscheint dann keine Auswahl.</p>}
        <form className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <Field id="ka-new-chip" label="Neuer Eintrag" value={text} maxLength={KASSENANTRAG_CHIP_MAX} autoComplete="off" onChange={(e) => setText(e.target.value)} />
          <Button type="submit" disabled={busy || !addChip(lists, text)}><Plus aria-hidden />Hinzufügen</Button>
        </form>
      </section>
    </>
  );
}

export function KassenantragChipsPage() {
  const on = useKassenantragOn();
  return (
    <section className="grid gap-4" data-testid="admin-kassenantrag">
      <h2 className="m-0 text-[1.3rem]">{TITLE}</h2>
      {on ? (
        <>
          <p className="m-0 text-muted-foreground">Diese Auswahl sehen alle im Außendienst auf der Karte „Antrag an die Pflegekasse vorbereiten“. Eigene Punkte aus dem Außendienst erscheinen erst nach „Übernehmen“ für alle.</p>
          <Lists />
        </>
      ) : <Alert>Der Kassenantrag ist auf diesem Server ausgeschaltet.</Alert>}
    </section>
  );
}
