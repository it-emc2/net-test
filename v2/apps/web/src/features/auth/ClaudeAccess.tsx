// Claude-Zugang (task 44726): the user's own key for the OC skill in Claude Desktop / Claude Code.
// Creating needs the password again; the key is shown ONCE (only its hash is stored), with the
// ready command to paste. Renewing replaces the old key, revoking ends it at once.
import { useQueryClient, useQuery, useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { call } from "../../shared/api/index.js";
import { Button, Input } from "../../shared/ui/index.js";

export function ClaudeAccess() {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: ["mcp-key"], queryFn: () => call("mcpKey"), retry: false });
  const [asking, setAsking] = useState(false);
  const [password, setPassword] = useState("");
  const [key, setKey] = useState("");
  const create = useMutation({
    mutationFn: () => call("createMcpKey", { body: { password } }),
    onSuccess: (r) => { setKey(r.key); setAsking(false); setPassword(""); void qc.invalidateQueries({ queryKey: ["mcp-key"] }); },
  });
  const revoke = useMutation({
    mutationFn: () => call("revokeMcpKey"),
    onSuccess: () => { setKey(""); void qc.invalidateQueries({ queryKey: ["mcp-key"] }); },
  });
  const active = status.data?.active;
  const since = status.data?.createdAt ? new Date(status.data.createdAt).toLocaleDateString("de-DE") : "";
  const command = `claude mcp add --transport http emc2-oc ${window.location.origin}/mcp --header "Authorization: Bearer ${key}"`;

  return (
    <div className="px-2.5 py-1">
      <p className="m-0 mb-1 text-[0.85rem] text-muted-foreground">
        {active ? `Schlüssel aktiv seit ${since}` : "Kein Schlüssel"}
      </p>
      {key ? (
        <div className="grid gap-1">
          <p className="m-0 text-[0.85rem] font-semibold">Nur jetzt sichtbar – in Claude Code einfügen:</p>
          <textarea readOnly value={command} aria-label="Befehl für Claude Code" className="h-28 w-full rounded-lg border-2 border-input bg-card p-2 font-mono text-[0.75rem]" onFocus={(e) => e.currentTarget.select()} />
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={() => void navigator.clipboard?.writeText(command)}>Kopieren</Button>
            <Button type="button" variant="secondary" onClick={() => setKey("")}>Fertig</Button>
          </div>
        </div>
      ) : asking ? (
        <form className="grid gap-1" onSubmit={(e) => { e.preventDefault(); create.mutate(); }}>
          <Input type="password" autoComplete="current-password" aria-label="Passwort" placeholder="Passwort" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={create.isError || undefined} />
          {create.isError ? <p className="m-0 text-[0.85rem] text-destructive">Passwort falsch</p> : null}
          <Button type="submit" disabled={!password || create.isPending}>{active ? "Neu erzeugen" : "Erzeugen"}</Button>
        </form>
      ) : (
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={() => setAsking(true)}>{active ? "Neu erzeugen" : "Schlüssel erzeugen"}</Button>
          {active ? <Button type="button" variant="secondary" disabled={revoke.isPending} onClick={() => revoke.mutate()}>Widerrufen</Button> : null}
        </div>
      )}
    </div>
  );
}
