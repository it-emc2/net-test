// Handlauf: the two small pictures lucide does not have — stairs going up and down (same stroke
// style as the lucide icons, so they sit in a chip next to them).
const BASE = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

/** stairs rising to the right („auf“) */
export const StairsUp = () => <svg {...BASE}><path d="M3 20h5v-5h5v-5h5V5h3" /></svg>;

/** stairs falling to the right („ab“) */
export const StairsDown = () => <svg {...BASE}><path d="M3 5h3v5h5v5h5v5h5" /></svg>;
