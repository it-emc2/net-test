// The routes only the old UI calls (docs/rewrite/LEGACY-RETIREMENT.md, B2), as Fastify knows them
// (`request.routeOptions.url`). Grouped rows are expanded; B2-07 (move-zuteilen) and POST /api/drafts
// are left out — the React app uses them. B2-23/B2-24 are two coarse buckets, not route patterns.

export interface LegacyRoute { id: string; method: string; route: string }

/** B2-23: the catch-all served today's index.html or one of its static files (web module signals it) */
export const OLD_UI_BUCKET: LegacyRoute = { id: "B2-23", method: "GET", route: "old UI page or static file" };
/** B2-24: the add-on scripts injected into today's index.html */
export const ADDONS_BUCKET: LegacyRoute = { id: "B2-24", method: "GET", route: "/v2/addons/*" };
export const ADDONS_PREFIX = "/v2/addons/";

const r = (id: string, method: string, route: string): LegacyRoute => ({ id, method, route });

/** every listed route; each one exists in v2 (test/legacy-calls.test.ts checks it) */
export const LEGACY_ROUTES: readonly LegacyRoute[] = [
  r("B2-01", "POST", "/api/submissions"),
  r("B2-02", "POST", "/api/customers"),
  r("B2-03", "GET", "/api/drafts/search"),
  r("B2-03", "POST", "/api/drafts/recompute"),
  r("B2-04", "GET", "/api/offers/search-all"),
  r("B2-05", "POST", "/api/offers/:offerNumber/recompute"),
  r("B2-06", "POST", "/api/bitrix/timeline/comment"),
  r("B2-08", "GET", "/api/bitrix/kundendaten"),
  r("B2-08", "POST", "/api/calendar/today"),
  r("B2-09", "GET", "/api/bitrix/calendar/week"),
  r("B2-10", "GET", "/api/magic/health"),
  r("B2-10", "GET", "/api/magic/products"),
  r("B2-10", "POST", "/api/magic/search"),
  r("B2-11", "POST", "/api/hl/parse-flexofit-offer"),
  r("B2-12", "POST", "/kalkulation/preview"),
  r("B2-12", "POST", "/kalkulation/debug"),
  r("B2-13", "POST", "/material-overview"),
  r("B2-13", "POST", "/material-overview/pdf"),
  r("B2-13", "POST", "/docx-template/material-overview"),
  r("B2-14", "POST", "/arbeitsbericht/docx"),
  r("B2-14", "POST", "/arbeitsbericht/pdf"),
  r("B2-14", "POST", "/api/arbeitsbericht/docx"),
  r("B2-14", "POST", "/api/arbeitsbericht/pdf"),
  r("B2-15", "POST", "/pdf"),
  r("B2-16", "POST", "/api/email/product-image-list"),
  r("B2-16", "POST", "/api/email/preview-product-image-pdf"),
  r("B2-17", "GET", "/api/email/smtp-test"),
  r("B2-18", "GET", "/api/products/sla"),
  r("B2-19", "GET", "/api/planning/stream"),
  r("B2-20", "GET", "/api/routing/health"),
  r("B2-21", "GET", "/logic/pricing-core.js"),
  r("B2-21", "GET", "/logic/tray-search-core.js"),
  r("B2-21", "GET", "/logic/aufschlag-rules.js"),
  r("B2-22", "GET", "/login"),
  r("B2-22", "POST", "/admin/api/login"),
  r("B2-25", "GET", "/api/signing/:token/documents/:key/pdf"),
];

/** everything the admin view lists: the routes and both buckets */
export const ALL_ENTRIES: readonly LegacyRoute[] = [...LEGACY_ROUTES, OLD_UI_BUCKET, ADDONS_BUCKET];

/** "METHOD pattern" → entry, for the O(1) lookup in the response hook */
export const BY_KEY: ReadonlyMap<string, LegacyRoute> = new Map(LEGACY_ROUTES.map((e) => [`${e.method} ${e.route}`, e]));
