import { createStore } from "../lib/createStore.ts";
import { safeLocalStorageSet } from "../utils/index.ts";

/** Whether the dark theme is on. The `.dark` class on <html> is what styles. */
export const themeStore = createStore(false);

function applyTheme(dark: boolean, transition: boolean): void {
    const root = document.documentElement;
    if (transition) root.classList.add("theme-transition");
    root.classList.toggle("dark", dark);
    themeStore.set(dark);
    // Held rather than re-read: this fires 300ms later, by which point the
    // document it would reach for may be gone.
    if (transition) setTimeout(() => root.classList.remove("theme-transition"), 300);
}

export function initTheme(): void {
    if (typeof window === "undefined" || typeof localStorage === "undefined") return;
    const saved = localStorage.getItem("theme");
    applyTheme(saved === "dark" || (!saved && !window.matchMedia("(prefers-color-scheme: light)").matches), false);
}

export function setTheme(dark: boolean): void {
    if (dark === document.documentElement.classList.contains("dark")) return;
    applyTheme(dark, true);
    safeLocalStorageSet("theme", dark ? "dark" : "light");
}
