import { selectCategoryTab, selectedCategory } from "../CategoryTabs/categoryTabs.ts";
import { formatMode, isCategoryVisible, type FormatMode } from "../store/store.ts";
import { safeLocalStorageSet } from "../utils/index.ts";

/** Single source for the labels, so the button, the menu and the aria text
 *  cannot drift apart. */
export const FORMAT_MODE_LABELS: Record<FormatMode, string> = {
    core: "Core Formats",
    plus: "Core+ Formats",
    all: "All Formats",
};

export function applyMode(mode: FormatMode): void {
    formatMode.value = mode;
    safeLocalStorageSet("formatMode", mode);
}

/** A user's pick, as opposed to applying the saved one at boot. */
export function chooseFormatMode(mode: FormatMode, onChanged: () => void): void {
    if (mode === formatMode.value) return;
    // The active category tab may not exist in the mode being moved to; leave
    // the user on a tab that shows nothing and the page looks broken.
    if (!isCategoryVisible(selectedCategory(), mode)) selectCategoryTab("");
    applyMode(mode);
    onChanged();
}
