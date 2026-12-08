// Handlauf-Planer · the fixed colours of both drawings (the approved mock's metal look). The page
// (web plan/svg.tsx) and the paper version (svg-string.ts) take them from here, so they cannot drift.
export const METAL = { dark: "#59646e", rail: "#c3ccd4", stem: "#65727e", bracket: "#1D9E75", post: "#185FA5", joint: "#534AB7", free: "#8a929b", end: "#3c454d", edge: "#6d7680", wall: "#7d868f", tread: "#5f6973", body: "#aab3bc" } as const;

/** the gradients' stops (post: a lit metal tube, ros: a rosette, step: the stairs' fill) */
export const GRADIENT = {
  post: [["0", "#55626e"], [".42", "#e6ecf1"], ["1", "#65727e"]],
  ros: [["0", "#ffffff"], ["1", "#7b8791"]],
} as const;

/** the page's light theme text colours (web styles.css --foreground / --muted-foreground) */
export const PAPER_TEXT = { strong: "#1f2937", muted: "#5b6472" } as const;
