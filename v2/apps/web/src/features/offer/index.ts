// The offer being edited: store, draft, price, step lists and the frame around the steps.
export { NewOffer, OfferShell } from "./OfferShell.js";
export { SaveState } from "./SaveState.js";
export { AUTOSAVE_MS, flushDraft, flushNow, newTempKey, prefillNextOffer, reloadDraft, retryNow, useSaveStatus, writeSnapshot, type SaveStatus } from "./model/draft.js";
export { useOfferField, useOfferStore, useOfferType, type OfferState } from "./model/store.js";
export { usePrice } from "./model/usePrice.js";
export { BUILT_STEPS, OFFER_TITLES, STEPS, askBeforeLeaving, checkStep, firstStep, flowSteps, isConditionalStep, isReferenzStep, isStepOf, kassenantragStepShown, visibleSteps, setStepCheck, setStepLeave, setStepStatuses, stepLabel, stepStatuses, type StepLeave, type StepContext, type StepProblem, type StepStatus } from "./steps.js";
export { CreateVariantButton, openVariantPanel } from "./VariantSwitch.js";
export { variantQuery } from "./model/variants.js";
export { useVariants, variantsKey } from "./model/useVariants.js";
export { TEXT as VARIANT_TEXT, sendVariantOf, variantOfSend, variantOfType, variantSearch } from "./model/variants.js";
export { SecondOfferButton, SecondOfferHost, openSecondOffer, relatedKey, useRelated, type SecondOfferSource, type SecondOfferStart } from "./SecondOffer.js";
export { SWITCH_TEXT, keepSwitchPending, readSwitchPending, switchOutcomeOf, switchedPath } from "./model/type-switch.js";
export { newCreationId, customerName, relatedOfType, typeTitle } from "./model/second-offer.js";
export { AH_CONFIG_DEFAULT, ahConfigOf, ahTotalsOf, getAhConfig, useAhConfig, useAhPrice, type AhConfig } from "./model/ah-price.js";
