import { useSyncExternalStore } from "react";

const query = () => window.matchMedia("(max-width: 1100px), (max-height: 350px)");

function subscribe(onChange: () => void): () => void {
    const small = query();
    small.addEventListener("change", onChange);
    return () => small.removeEventListener("change", onChange);
}

/** Whether a floating corner widget would cover the page. Undefined in the prerendered page, which cannot know. */
export const useSmallScreen = (): boolean | undefined =>
    useSyncExternalStore(subscribe, () => query().matches, () => undefined);
