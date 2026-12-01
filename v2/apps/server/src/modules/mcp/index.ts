// MCP endpoint for the OC skill (Bitrix task 44726): Claude Desktop / Claude Code call POST /mcp
// with the user's own token (`Authorization: Bearer …`). Stateless Streamable HTTP, JSON answers
// only (no SSE). Every tool replays an existing API route with the caller's headers, so login,
// validation, revisions and pricing stay exactly what the OC does. Deliberately no send tool:
// the offer is checked and sent in the OC.
// ponytail: hand-rolled JSON-RPC (initialize, tools/list, tools/call, ping); switch to
// @modelcontextprotocol/sdk if we need resources, prompts or streaming.
import type { FastifyInstance, FastifyRequest } from "fastify";

const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required });
const str = (description: string) => ({ type: "string", description });

type Call = (method: string, url: string, body?: unknown) => Promise<{ status: number; json: any }>;
type Tool = { description: string; inputSchema: object; run: (a: any, call: Call) => Promise<unknown> };

const q = (v: unknown) => encodeURIComponent(String(v ?? ""));
const variant = (a: any) => (a.variantId ? `?variant=${q(a.variantId)}` : "");
const ok = (r: { status: number; json: any }) => {
  if (r.status >= 400) throw new Error(r.json?.error?.message || `HTTP ${r.status}`);
  return r.json;
};

export const TOOLS: Record<string, Tool> = {
  find_deals: {
    description: "Angebote/Aufträge suchen (Kundenname, Deal-Nr., Angebotsnummer, Ort). Liefert Deal-Nr., Kunde, Angebotsart, Status.",
    inputSchema: obj({ query: str("Suchbegriff") }, ["query"]),
    run: async (a, call) => ok(await call("GET", `/api/offers/v2/search?q=${q(a.query)}&limit=20`)),
  },
  get_deal: {
    description: "Bitrix-Deal mit Kontakt (Name, Adresse, Telefon) und Phase.",
    inputSchema: obj({ dealId: str("Bitrix-Deal-Nr.") }, ["dealId"]),
    run: async (a, call) => ok(await call("GET", `/api/bitrix/deal/${q(a.dealId)}`)),
  },
  get_offer: {
    description: "Vollständiger Angebotsentwurf eines Deals (alle Felder) mit berechnetem Preis (Positionen, Rabatte, Zuschüsse, Gesamt) und Revision.",
    inputSchema: obj({ dealId: str("Bitrix-Deal-Nr."), variantId: str("optional: Variante") }, ["dealId"]),
    run: async (a, call) => {
      const draft = ok(await call("GET", `/api/deals/${q(a.dealId)}/draft${variant(a)}`));
      const price = ok(await call("POST", "/api/price", draft.payload));
      return { ...draft, price };
    },
  },
  update_offer: {
    description: "Felder im Angebotsentwurf ändern. `changes` wird auf oberster Ebene in den Entwurf übernommen (ein Abschnitt wird ganz ersetzt, daher vorher get_offer lesen). Speichert als neue Revision und gibt den neuen Preis zurück. Versendet nichts.",
    inputSchema: obj({
      dealId: str("Bitrix-Deal-Nr."), variantId: str("optional: Variante"),
      changes: { type: "object", description: "Felder des Entwurfs, die gesetzt werden" },
    }, ["dealId", "changes"]),
    run: async (a, call) => {
      if (!a.changes || typeof a.changes !== "object" || Array.isArray(a.changes)) throw new Error("changes muss ein Objekt sein");
      const draft = ok(await call("GET", `/api/deals/${q(a.dealId)}/draft${variant(a)}`));
      const payload = { ...draft.payload, ...a.changes };
      const saved = ok(await call("PUT", `/api/deals/${q(a.dealId)}/draft${variant(a)}`, { offerType: draft.offerType, payload, baseRevision: draft.revision }));
      const price = ok(await call("POST", "/api/price", payload));
      return { ...saved, price };
    },
  },
  search_products: {
    description: "Produkte im OC-Katalog suchen (Artikelnummer oder Name).",
    inputSchema: obj({ query: str("Artikelnummer oder Name"), source: str("optional: Quelle/Lieferant") }),
    run: async (a, call) => ok(await call("GET", `/api/products?q=${q(a.query)}${a.source ? `&source=${q(a.source)}` : ""}&limit=50`)),
  },
  get_sends: {
    description: "Versandverlauf eines Deals (verschickte Angebote, Kanal, Status).",
    inputSchema: obj({ dealId: str("Bitrix-Deal-Nr.") }, ["dealId"]),
    run: async (a, call) => ok(await call("GET", `/api/deals/${q(a.dealId)}/sends`)),
  },
};

export async function registerMcp(app: FastifyInstance) {
  app.get("/mcp", async (_req, reply) => reply.status(405).header("allow", "POST").send());
  app.post("/mcp", async (req: FastifyRequest, reply) => {
    const m = (req.body ?? {}) as { id?: unknown; method?: string; params?: any };
    if (m.id === undefined) return reply.status(202).send(); // notification
    const answer = (result: unknown) => ({ jsonrpc: "2.0", id: m.id, result });
    const error = (code: number, message: string) => ({ jsonrpc: "2.0", id: m.id, error: { code, message } });

    if (m.method === "initialize") {
      const asked = m.params?.protocolVersion;
      return answer({
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: { name: "emc2-oc", version: "1" },
      });
    }
    if (m.method === "ping") return answer({});
    if (m.method === "tools/list") {
      return answer({ tools: Object.entries(TOOLS).map(([name, t]) => ({ name, description: t.description, inputSchema: t.inputSchema })) });
    }
    if (m.method === "tools/call") {
      const tool = TOOLS[m.params?.name];
      if (!tool) return error(-32602, `Unbekanntes Tool: ${m.params?.name}`);
      const headers = { authorization: req.headers.authorization ?? "", cookie: req.headers.cookie ?? "", "x-request-id": req.id };
      const call: Call = async (method, url, body) => {
        const r = await app.inject({ method: method as any, url, headers, payload: body as any });
        return { status: r.statusCode, json: r.body ? JSON.parse(r.body) : null };
      };
      try {
        const out = await tool.run(m.params?.arguments ?? {}, call);
        return answer({ content: [{ type: "text", text: JSON.stringify(out) }] });
      } catch (err) {
        return answer({ content: [{ type: "text", text: (err as Error).message }], isError: true });
      }
    }
    return error(-32601, `Unbekannte Methode: ${m.method}`);
  });
}
