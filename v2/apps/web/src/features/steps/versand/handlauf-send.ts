// What the Handlauf step adds to a send (ADR 045 follow-up, owner 2026-12-08):
//  - the planner's drawing as one PDF "Handlauf-Zeichnung" — made when any rail of the offer has a
//    plan; it goes to the customer as an extra mail attachment (on by default, removable like the
//    enclosed documents) and is filed with the send in the deal; switched off it is still filed
//  - the photos of the stairs (`hlFotos`) — filed to the deal as their own timeline comment after
//    the mail went out; never blocks or fails the send
// Pure rules; Senden.tsx and Post.tsx do the calls.
import { planOf } from "@oc/domain/handlauf-plan";
import { safeNumber, type Job } from "./send-rules.js";

type Fields = Record<string, unknown>;
const obj = (v: unknown): Fields => (v && typeof v === "object" && !Array.isArray(v) ? (v as Fields) : {});

/** the id of the drawing in the mail's attachment list (and in `mailRemoved` when taken out) */
export const DRAWING_ID = "handlauf-zeichnung";
export const DRAWING_PATH = "/api/handlauf-plan/pdf";
export const drawingName = (offerNumber: string): string => `Handlauf-Zeichnung_${safeNumber(offerNumber)}.pdf`;

/** any Handlauf configuration with a drawn plan */
export function hasDrawing(offer: Fields): boolean {
  const state = obj(obj(offer.hl).hlConfigurator).state;
  return Array.isArray(state) && state.some((s) => !!planOf(obj(s).plan));
}
/** the drawing as a job of the send: optional (a failed drawing never stops the send) and `mail` (may go to the customer) */
export function drawingJob(offer: Fields, offerNumber: string): (Job & { mail: true })[] {
  return hasDrawing(offer) ? [{ path: DRAWING_PATH, name: drawingName(offerNumber), label: "Handlauf-Zeichnung (PDF)", optional: true, named: true, mail: true }] : [];
}
/** the drawing goes to the customer unless it was taken out of the mail's list */
export const drawingToCustomer = (offer: Fields, removed: readonly string[] = []): boolean => hasDrawing(offer) && !removed.includes(DRAWING_ID);

/** the stored photos of the stairs */
export const photoCount = (offer: Fields): number => (Array.isArray(offer.hlFotos) ? offer.hlFotos.filter((p) => typeof obj(p).id === "string").length : 0);
export const PHOTOS_FILE_FAILED = "Die Fotos der Treppe konnten nicht im Bitrix-Deal abgelegt werden. Das Angebot wurde trotzdem gesendet.";
