// Einbauskizze — the sheet for the Handwerker (U-112), drawn from the SAVED deal draft only: the
// server reads `duschabtrennung.einbauskizze` (sentence, side, lie, drawing data), checks it
// (@oc/domain einbauSheetOf) and draws it itself — no VIGOUR catalogue, no markup from the browser.
// Logged-in users only (the app's session guard; no `public` flag). `?variant=` as on every draft route.
//   GET /api/deals/:dealId/einbauskizze.pdf    the one-page PDF (HTML → PDF engine)
//   GET /api/deals/:dealId/einbauskizze.html   the same page as HTML — to check it where no PDF engine runs
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { ERROR_CODES, isDraftKey, isVariantId } from "@oc/api-contract";
import { einbauSheetOf } from "@oc/domain";
import { getDealDraft } from "../deal-drafts/index.js";
import { SHEET_MARGINS, sheetHtml } from "./sheet.js";

export interface EinbauskizzeDeps {
  pdf: { htmlToPdf(html: string, opts?: { margin?: Record<string, string> }): Promise<Buffer> };
  now?: () => Date;
}

const fail = (req: FastifyRequest, reply: FastifyReply, status: number, code: string, message: string) =>
  reply.status(status).send({ error: { code, message, requestId: req.id } });

export async function registerEinbauskizzeRoutes(app: FastifyInstance, d: EinbauskizzeDeps) {
  const now = d.now ?? (() => new Date());

  /** the page for a request, or an error answer already sent (null) */
  async function pageOf(req: FastifyRequest, reply: FastifyReply): Promise<{ html: string; name: string } | null> {
    const dealId = String((req.params as { dealId?: string }).dealId ?? "");
    const v = (req.query as { variant?: unknown } | undefined)?.variant;
    if (!isDraftKey(dealId)) { fail(req, reply, 400, "BAD_DEAL_ID", "Ungültige Deal-Nummer"); return null; }
    if (v !== undefined && v !== "" && !isVariantId(v)) { fail(req, reply, 400, "BAD_REQUEST", "Ungültige Varianten-Kennung"); return null; }
    const draft: any = await getDealDraft(dealId, v ? String(v) : undefined);
    if (!draft) { fail(req, reply, 404, "NO_DRAFT", "Für diesen Auftrag gibt es keinen gespeicherten Entwurf"); return null; }
    const payload = (draft.payload ?? {}) as Record<string, any>;
    const sheet = einbauSheetOf(payload?.duschabtrennung?.einbauskizze);
    if (!sheet) {
      fail(req, reply, 404, ERROR_CODES.EINBAUSKIZZE_NONE, "Für dieses Angebot gibt es noch keine Einbauskizze. Bitte wählen Sie im Schritt Duschabtrennung das Bild, das zum Bad passt.");
      return null;
    }
    const deal = /^\d+$/.test(dealId) ? dealId : String(payload.auftragId ?? "").trim().replace(/[^\d]/g, "");
    const offerNumber = String(payload.offerNumber ?? "").trim().slice(0, 40);
    return { html: sheetHtml(sheet, { dealId: deal, offerNumber, today: now() }), name: `Einbauskizze_${deal || "Entwurf"}.pdf` };
  }

  app.get("/api/deals/:dealId/einbauskizze.html", async (req, reply) => {
    const page = await pageOf(req, reply);
    if (!page) return reply;
    return reply.header("Content-Type", "text/html; charset=utf-8").header("Cache-Control", "private, no-store").send(page.html);
  });

  app.get("/api/deals/:dealId/einbauskizze.pdf", async (req, reply) => {
    const page = await pageOf(req, reply);
    if (!page) return reply;
    let pdf: Buffer;
    try { pdf = await d.pdf.htmlToPdf(page.html, { margin: SHEET_MARGINS }); }
    catch (err) {
      req.log.error({ err }, "einbauskizze: PDF engine failed");
      return fail(req, reply, 502, ERROR_CODES.EINBAUSKIZZE_PDF_FAILED, "Die Einbauskizze konnte nicht als PDF erstellt werden. Bitte versuchen Sie es später erneut.");
    }
    return reply.header("Content-Type", "application/pdf").header("Cache-Control", "private, no-store")
      .header("Content-Disposition", `inline; filename="${page.name}"`).send(pdf);
  });
}
