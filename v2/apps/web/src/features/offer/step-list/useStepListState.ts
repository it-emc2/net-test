// What the user opened or closed in the step list. UI state only, never stored.
// It lives in the offer frame (not in the list), because the drawer unmounts its list when it closes
// and the PC column and the drawer show the same list. A new offer starts fresh.
import { useCallback, useState } from "react";
import { offShown } from "./step-list-rules.js";

type Flags = Readonly<Record<string, boolean>>;
interface State { offerKey: string; groupChoice: Flags; offShown: Flags }

export interface StepListUi {
  /** the user's pick per group title (undefined: never touched) */
  groupChoice: Flags;
  /** per group title: the user's pick for its not chosen steps (undefined: never touched; step-list-rules `offShown`) */
  offShown: Flags;
  setGroupOpen: (title: string, open: boolean) => void;
  toggleOff: (title: string) => void;
}

const fresh = (offerKey: string): State => ({ offerKey, groupChoice: {}, offShown: {} });

export function useStepListState(offerKey: string): StepListUi {
  const [state, setState] = useState<State>(() => fresh(offerKey));
  // another offer opened in the same frame: forget the old picks
  const current = state.offerKey === offerKey ? state : fresh(offerKey);
  const own = useCallback((prev: State) => (prev.offerKey === offerKey ? prev : fresh(offerKey)), [offerKey]);

  const setGroupOpen = useCallback((title: string, open: boolean) => {
    setState((prev) => {
      const base = own(prev);
      return { ...base, groupChoice: { ...base.groupChoice, [title]: open } };
    });
  }, [own]);

  const toggleOff = useCallback((title: string) => {
    setState((prev) => {
      const base = own(prev);
      return { ...base, offShown: { ...base.offShown, [title]: !offShown(base.offShown[title]) } };
    });
  }, [own]);

  return { groupChoice: current.groupChoice, offShown: current.offShown, setGroupOpen, toggleOff };
}
