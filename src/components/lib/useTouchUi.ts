import { useSyncExternalStore } from "react";
import { isTouchUi } from "../../core/utils/touchUi.ts";

const never = () => () => { };

/** False in the prerendered page, which cannot know the device. */
export const useTouchUi = (): boolean => useSyncExternalStore(never, isTouchUi, () => false);
