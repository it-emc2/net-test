// Handlauf-Planer (ADR 045) · the pure part of the planner, shared by the web step (apps/web
// features/steps/hl/plan) and the server's „Handlauf-Zeichnung“ PDF (modules/handlauf-plan):
// the model of a plan, the assumptions it derives parts by, the geometry of both drawings and the
// drawings as an SVG string. Imported as `@oc/domain/handlauf-plan` (its names are too general for
// the package's root).
export * from "./decimal.js";
export * from "./assumptions.js";
export * from "./model.js";
export * from "./geometry.js";
export * from "./end-geometry.js";
export * from "./top-geometry.js";
export * from "./colors.js";
export * from "./svg-string.js";
