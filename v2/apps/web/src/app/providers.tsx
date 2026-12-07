import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { markSignedOut } from "../features/auth/index.js";
import { flushNow, retryNow, writeSnapshot } from "../features/offer/index.js";
import { onSessionLost } from "../shared/api/index.js";

export const newQueryClient = () => new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } });

export function Providers({ children, client }: { children: ReactNode; client?: QueryClient }) {
  const [qc] = useState(() => client ?? newQueryClient());
  useEffect(() => { // the page goes away within the autosave delay: keep what was typed; back online / back in view: send what is waiting
    const shown = () => { if (document.visibilityState === "hidden") flushNow(); else retryNow(); };
    window.addEventListener("pagehide", flushNow);
    window.addEventListener("online", retryNow);
    document.addEventListener("visibilitychange", shown);
    return () => { window.removeEventListener("pagehide", flushNow); window.removeEventListener("online", retryNow); document.removeEventListener("visibilitychange", shown); };
  }, []);
  // the session ended while working (a call answered 401): what was typed goes to the device first,
  // then the login form takes the page's place — after the login the offer is open again with it
  useEffect(() => onSessionLost(() => { writeSnapshot(); markSignedOut(qc); }), [qc]);
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}
