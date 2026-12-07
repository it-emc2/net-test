// „Payload kopieren“ (admins only, header user menu): the open offer as pretty-printed JSON on the
// clipboard — the one developer tool of today's UI the owner keeps (A2-21).

export type CopyOutcome = { ok: true } | { ok: false; reason: string };

/** copies `payload` (2-space JSON); never throws — a failure comes back with its reason */
export async function copyPayload(payload: unknown, clipboard: Pick<Clipboard, "writeText"> | undefined = globalThis.navigator?.clipboard): Promise<CopyOutcome> {
  if (payload == null) return { ok: false, reason: "Es ist kein Angebot geöffnet." };
  if (!clipboard?.writeText) return { ok: false, reason: "Die Zwischenablage ist in diesem Browser nicht verfügbar." };
  try {
    await clipboard.writeText(JSON.stringify(payload, null, 2));
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err instanceof Error && err.message ? err.message : "Der Browser hat den Zugriff auf die Zwischenablage verweigert." };
  }
}
