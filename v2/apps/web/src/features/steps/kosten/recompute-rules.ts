// „Preis neu berechnen“ on Kosten — what the page says about the price. Today's UI: script.js
// bindRecomputePrice (re-prices with `forceRecompute`) and the summary's stale badge.
//  - an answer with `_stale` (auto-recompute switched off in the admin settings, priced input
//    changed since the stored price): a calm hint until the price is computed again
//  - the forced answer with `_locked`: the offer's price is pinned (sent, or saved and unchanged —
//    the server decides, sends/pinned-price.ts) and stays; said in the words of today's server
//  - otherwise: the price is today's
import type { Price } from "./rules.js";

export const STALE_HINT = "Preis evtl. veraltet — bitte neu berechnen.";
const TEXT = { done: "Preis neu berechnet.", locked: "Angebot ist gesperrt — Preis kann nicht neu berechnet werden." } as const;

/** Does the shown price carry the server's "may be outdated" flag? */
export const isStale = (price: Price | null): boolean => price?._stale === true;

/** What the button says after the forced answer arrived. */
export const recomputeOutcome = (answer: Price): { kind: "done" | "locked"; text: string } =>
  answer._locked === true ? { kind: "locked", text: TEXT.locked } : { kind: "done", text: TEXT.done };
