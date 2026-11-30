// Step navigation chrome: the drawer (< lg) and the pinned sidebar (≥ lg). The burger in the header
// and the frame of the offer share this; the sidebar choice is remembered per device.
import { useEffect, useState } from "react";
import { create } from "zustand";

const KEY = "oc.sidebar";
const read = () => { try { return localStorage.getItem(KEY) !== "0"; } catch { return true; } };

interface NavState { drawer: boolean; sidebar: boolean; setDrawer: (open: boolean) => void; toggleSidebar: () => void }
export const useNav = create<NavState>((set, get) => ({
  drawer: false,
  sidebar: read(),
  setDrawer: (drawer) => set({ drawer }),
  toggleSidebar: () => {
    const sidebar = !get().sidebar;
    try { localStorage.setItem(KEY, sidebar ? "1" : "0"); } catch { /* not remembered */ }
    set({ sidebar });
  },
}));

/** does the screen match this media query? (false without matchMedia: tests, server) */
const mediaOf = (query: string) => (typeof matchMedia === "function" ? matchMedia(query) : undefined);
function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => mediaOf(query)?.matches ?? false);
  useEffect(() => {
    const m = mediaOf(query);
    if (!m?.addEventListener) return;
    const change = () => setOn(m.matches);
    change();
    m.addEventListener("change", change);
    return () => m.removeEventListener("change", change);
  }, [query]);
  return on;
}

/** is the screen wide enough (lg, 1024 px) for the pinned sidebar? */
export const useWide = (): boolean => useMedia("(min-width: 1024px)");

/** Gesamt in the header (owner 2026-11-30): a mouse (`pointer: fine`, a PC — never the iPad) and
 *  room beside the title, the variant switch, the saving state and the user button. Below 1280 px
 *  the header has no room for the Kassenkunde's Gesamt | Eigenanteil block, so the total stays where
 *  it is today (step bar / sidebar). The CSS class and the JS query are the same condition: the
 *  places that hide the total there (`MONEY_IN_HEADER_HIDES`) and the header block that shows it
 *  (`useMoneyInHeader`) always agree, so the amount is never shown twice nor missing. */
export const MONEY_IN_HEADER_QUERY = "(pointer: fine) and (min-width: 1280px)";
export const MONEY_IN_HEADER_HIDES = "[@media(pointer:fine)_and_(min-width:1280px)]:hidden";
export const useMoneyInHeader = (): boolean => useMedia(MONEY_IN_HEADER_QUERY);
