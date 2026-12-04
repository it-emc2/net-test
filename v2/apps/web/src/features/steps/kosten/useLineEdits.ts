// The changed positions of the open offer (edit-rules.ts): read from and written to
// `offerOverrides.lineEdits`. Writing changes the offer, so the price is asked again and the draft saved.
import { useMemo } from "react";
import { useOfferStore, useOfferType } from "../../offer/index.js";
import { useSends } from "../versand/Verlauf.js";
import { isSentNumber } from "../versand/version.js";
import { editable, keyOf, lineEditsOf, putEdit, withLineEdits, type LineEdit } from "./edit-rules.js";

type Fields = Record<string, unknown>;
const overridesNow = () => (useOfferStore.getState().offer as Fields | null)?.offerOverrides;
const store = (edits: readonly LineEdit[]) => useOfferStore.getState().setTop({ offerOverrides: withLineEdits(overridesNow(), edits) });

export function useLineEdits() {
  const type = useOfferType();
  const offer = useOfferStore((s) => s.offer) as Fields | null;
  const overrides = offer?.offerOverrides;
  const sends = useSends().sends.data;
  const edits = useMemo(() => lineEditsOf(overrides), [overrides]);
  const byKey = useMemo(() => new Map(edits.map((e) => [keyOf(e), e])), [edits]);
  return {
    /** changes are shown for this offer type */
    on: editable(type),
    /** a sent offer: shown, not changeable (a new version first) */
    locked: !!offer && isSentNumber(offer, sends),
    edits,
    byKey,
    /** store this position's change (`null`: back to the catalogue) */
    put: (key: string, edit: LineEdit | null) => store(putEdit(lineEditsOf(overridesNow()), key, edit)),
    resetAll: () => store([]),
  };
}
