// Handlauf, step "Handläufe": the working configurations and how a change is written.
// The configurations live in the page memory (`scratch.hlWork`) as today's page keeps them in memory;
// what is stored is rebuilt from them on every change (rules.ts `configFields`). A configuration with
// a drawing (plan/) gets its plan-owned quantities derived again whenever it changes.
import { useQuery } from "@tanstack/react-query";
import { call } from "../../../shared/api/index.js";
import { useOfferStore } from "../../offer/index.js";
import { EMPTY_CATALOG, catalogOf, type Catalog, type Product } from "./catalog.js";
import { applyPlan } from "./plan/parts.js";
import { configFields, normTab, workOf, type Config, type Work } from "./rules.js";
import { hlNow, writeHl } from "./store.js";

/** the Flexofit products (the configurator's model), loaded once */
export function useCatalog(): { cat: Catalog; loading: boolean } {
  const q = useQuery({ queryKey: ["products", "flexofit"], staleTime: 10 * 60_000, retry: false, queryFn: ({ signal }) => call("products", { query: "source=flexofit&limit=500", signal }) });
  return { cat: q.data ? catalogOf(q.data as Product[]) : EMPTY_CATALOG, loading: q.isPending };
}
export function useWork(): Work {
  const w = useOfferStore((s) => s.scratch.hlWork as Work | undefined);
  return w ?? workOf(hlNow());
}
/** a change of the configurations: remembered for the page, the stored fields rebuilt */
export function change(cat: Catalog, fn: (w: Work) => Work, syncArea = false) {
  const s = useOfferStore.getState(), w0 = (s.scratch.hlWork as Work | undefined) ?? workOf(hlNow());
  const before = new Map(w0.configs.map((c) => [c.id, c]));
  const w = fn(w0);
  // only a configuration that changed is derived again (switching tabs writes nothing)
  const configs = w.configs.map((c) => (c.id === w.activeId ? normTab(before.get(c.id) === c ? c : applyPlan(c, cat), cat) : c));
  s.remember("hlWork", { ...w, configs });
  writeHl(configFields(hlNow(), configs, cat, syncArea));
}
/** a change of the active configuration */
export const onActive = (cat: Catalog, fn: (c: Config) => Config, syncArea = false) => change(cat, (w) => ({ ...w, configs: w.configs.map((c) => (c.id === w.activeId ? fn(c) : c)) }), syncArea);
