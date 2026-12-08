// „Handlauf-Zeichnung“ (ADR 045) — one PDF of the drawings of an offer, drawn from the offer in the
// request body (the send's optional Bitrix job and the planner's „Zeichnung als PDF“ post the offer
// as it is; nothing is stored). Logged-in users only (the app's session guard).
//   POST /api/handlauf-plan/pdf    the PDF (HTML → PDF engine); 204 when no configuration has a drawing
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { ERROR_CODES } from "@oc/api-contract";
import { SHEET_MARGINS, drawnOf, sheetHtml } from "./sheet.js";

export interface HandlaufPlanDeps {
  pdf: { htmlToPdf(html: string, opts?: { margin?: Record<string, string> }): Promise<Buffer> };
  now?: () => Date;
}

const fail = (req: FastifyRequest, reply: FastifyReply, status: number, code: string, message: string) =>
  reply.status(status).send({ error: { code, message, requestId: req.id } });

/** the file name: the offer number made safe */
export const pdfName = (offerNumber: string) => `Handlauf-Zeichnung_${(offerNumber || "Angebot").replace(/[^A-Za-z0-9_-]+/g, "_")}.pdf`;

export async function registerHandlaufPlanRoutes(app: FastifyInstance, d: HandlaufPlanDeps) {
  const now = d.now ?? (() => new Date());
  app.post("/api/handlauf-plan/pdf", { bodyLimit: 25 * 1024 * 1024 }, async (req, reply) => {
    const offer = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, any>;
    const drawn = drawnOf(offer);
    if (!drawn.length) return reply.status(204).send();
    const offerNumber = String(offer.offerNumber ?? "").trim().slice(0, 40);
    let pdf: Buffer;
    try { pdf = await d.pdf.htmlToPdf(sheetHtml(drawn, { offerNumber, today: now() }), { margin: SHEET_MARGINS }); }
    catch (err) {
      req.log.error({ err }, "handlauf-plan: PDF engine failed");
      return fail(req, reply, 502, ERROR_CODES.HANDLAUF_PLAN_PDF_FAILED, "Die Handlauf-Zeichnung konnte nicht als PDF erstellt werden. Bitte versuchen Sie es später erneut.");
    }
    return reply.header("Content-Type", "application/pdf").header("Cache-Control", "private, no-store")
      .header("Content-Disposition", `inline; filename="${pdfName(offerNumber)}"`).send(pdf);
  });
}
