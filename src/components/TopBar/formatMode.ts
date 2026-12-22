import { ui, formatMode, isCategoryVisible, type FormatMode } from "../store/store.ts";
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
    // Show/hide category tabs with animation
    for (const tab of Array.from(ui.categoryTabs.children) as HTMLElement[]) {
        const category = tab.getAttribute("data-category") || "";
        if (category === "") continue; // Always show "Any"
        tab.classList.toggle("tab-hidden", !isCategoryVisible(category, mode));
    }
}

/** A user's pick, as opposed to applying the saved one at boot. */
export function chooseFormatMode(mode: FormatMode, onChanged: () => void): void {
    if (mode === formatMode.value) return;
    // The active category tab may not exist in the mode being moved to; leave
    // the user on a tab that shows nothing and the page looks broken.
    const activeTab = ui.categoryTabs.querySelector<HTMLElement>(".cat-tab.active");
    if (!isCategoryVisible(activeTab?.getAttribute("data-category") || "", mode)) {
        activeTab?.classList.remove("active");
        const anyTab = ui.categoryTabs.querySelector<HTMLElement>('.cat-tab[data-category=""]');
        anyTab?.classList.add("active");
        anyTab?.click();
    }
    applyMode(mode);
    onChanged();
}
