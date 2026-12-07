// Rules of the compact step list (owner-approved mock, 2026-12-04). Pure functions: no React, no DOM.
//  - One line per step. The long texts (missing fields, „nicht gewählt“) are only in aria-label / title.
//  - Counting: a step counts unless it is "off" (not chosen) or "none" (no status rule). The same rule
//    gives the progress on top and the „1 von 2“ of a group header.
//  - Groups come from STEP_GROUPS. Steps outside a group stay plain rows (no invented groups).
//  - Groups start open and the user can close them; the group of the current step is always open.
//    Why: a Badumbau list with every group open (about 17 rows) still fits the drawer on an iPad in
//    portrait (834×1194) without scrolling, and a closed group cost a tap to reach its steps.
//  - Inside a group, "off" steps are shown (greyed) and the user can hide them with one quiet row
//    „n nicht gewählt ausblenden“ (owner 2026-12-07: compact rows, but nothing collapsed by default —
//    hidden by default, the list jumped back to its long form as soon as they were shown once).
//    The current step is never hidden. "off" steps outside a group stay visible (greyed).
import { stepLabel, type StepGroup, type StepStatus } from "../steps.js";

export type StatusMap = Readonly<Record<string, StepStatus>>;

const NO_STATUS: StepStatus = { kind: "none" };
export const statusOf = (statuses: StatusMap, step: string): StepStatus => statuses[step] ?? NO_STATUS;

const counts = (status: StepStatus): boolean => status.kind !== "off" && status.kind !== "none";

/** done / counted steps; without `steps` over every status the offer has (the progress on top) */
export function countsIn(statuses: StatusMap, steps: readonly string[] = Object.keys(statuses)): { done: number; total: number } {
  const counted = steps.map((step) => statusOf(statuses, step)).filter(counts);
  const done = counted.filter((status) => status.kind === "done").length;
  return { done, total: counted.length };
}

/** what a status says in words, for screen readers and the tooltip */
export function statusWords(status: StepStatus): string {
  switch (status.kind) {
    case "warn": return status.reason;
    case "check": return `${status.open} offen`;
    case "done": return "erledigt";
    case "open": return "offen";
    case "off": return "nicht gewählt";
    default: return "";
  }
}

/** the step's full name: „Fußboden – Bitte …“, or the label alone when the status says nothing */
export function stepName(step: string, status: StepStatus): string {
  const words = statusWords(status);
  return words ? `${stepLabel(step)} – ${words}` : stepLabel(step);
}

/** the short text at the right end of the row: only the Angebotscheck's „n offen“ */
export const rowNote = (status: StepStatus): string => (status.kind === "check" ? `${status.open} offen` : "");

/** a plain step, or a group with its steps (in list order) */
export type StepBlock =
  | { kind: "step"; step: string }
  | { kind: "group"; group: StepGroup; steps: string[] };

/** the list's blocks: each group sits where its first visible step is */
export function stepBlocks(steps: readonly string[], groups: readonly StepGroup[]): StepBlock[] {
  const blocks: StepBlock[] = [];
  for (const step of steps) {
    const group = groups.find((g) => g.steps.includes(step));
    if (!group) {
      blocks.push({ kind: "step", step });
      continue;
    }
    const last = blocks[blocks.length - 1];
    if (last?.kind === "group" && last.group === group) last.steps.push(step);
    else blocks.push({ kind: "group", group, steps: [step] });
  }
  return blocks;
}

export const groupTitle = (group: StepGroup): string => (group.num ? `${group.num} · ${group.title}` : group.title);

/** „1 von 2“ for the header; empty when nothing in the group counts */
export function groupCount(statuses: StatusMap, steps: readonly string[]): string {
  const { done, total } = countsIn(statuses, steps);
  return total ? `${done} von ${total}` : "";
}

/**
 * `choice`: what the user picked for this group (undefined: never touched).
 * Groups start open (owner 2026-12-04): the whole list fits on portrait, and a closed group cost a tap
 * to reach its steps. The user can close a group; the group of the current step is always open.
 */
export function groupOpen(steps: readonly string[], current: string, choice: boolean | undefined): boolean {
  if (steps.includes(current)) return true;
  return choice !== false;
}

/** are a group's not chosen steps shown? `choice`: what the user picked (undefined: never touched) → shown */
export const offShown = (choice: boolean | undefined): boolean => choice !== false;

/** the rows of an open group, and how many "off" steps the quiet row stands for */
export function groupRows(steps: readonly string[], statuses: StatusMap, current: string, showOff: boolean): { rows: string[]; offCount: number } {
  const isOff = (step: string) => statusOf(statuses, step).kind === "off" && step !== current;
  const offCount = steps.filter(isOff).length;
  const rows = showOff ? [...steps] : steps.filter((step) => !isOff(step));
  return { rows, offCount };
}

export const offToggleLabel = (offCount: number, showOff: boolean): string =>
  `${offCount} nicht gewählt ${showOff ? "ausblenden" : "anzeigen"}`;
