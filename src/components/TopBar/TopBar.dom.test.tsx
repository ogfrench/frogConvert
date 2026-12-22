import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { formatMode, ui } from "../store/store.ts";
import { TopBar } from "./TopBar.tsx";
import { FORMAT_MODE_LABELS, applyMode } from "./formatMode.ts";

/**
 * The format filter decides how much of the app's format list a user can even
 * see, and it used to be a three-state cycle behind a single button: the
 * options were invisible, you could not jump to one, and going back a step
 * meant pressing twice. These tests pin the dropdown that replaced it, and the
 * other two menus that share its rules.
 */

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
const onModeChanged = vi.fn();
const onPickAppMode = vi.fn();

beforeEach(() => {
    document.body.innerHTML = `<header id="top-bar"></header>
        <div id="category-tabs"><button class="cat-tab active" data-category=""></button></div>`;
    ui.categoryTabs = document.getElementById("category-tabs") as HTMLElement;
    formatMode.value = "core";
    onModeChanged.mockClear();
    onPickAppMode.mockClear();
    root = createRoot(document.getElementById("top-bar")!);
    act(() => root.render(<TopBar onPickAppMode={onPickAppMode} onFormatModeChanged={onModeChanged} />));
});

afterEach(() => act(() => root.unmount()));

const byId = (id: string) => document.getElementById(id)!;
const menu = () => byId("format-mode-menu");
const toggle = () => byId("mode-toggle") as HTMLButtonElement;
const rows = () => [...document.querySelectorAll<HTMLElement>("#format-mode-menu .quality-item")];
// Waits a tick: focus returns to the trigger after the menu unmounts.
const click = (el: HTMLElement) => act(async () => {
    el.click();
    await new Promise(r => setTimeout(r));
});
// The menu triggers open on pointer down, as native menus do.
const pointer = (el: HTMLElement) => act(async () => {
    el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, cancelable: true, button: 0 }));
    await new Promise(r => setTimeout(r));
});
// Rows exist only while their menu is open.
const hidden = (id: string) => !document.getElementById(id);
const press = (el: Element | Document, key: string) => act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 0));
});

describe("format filter dropdown", () => {
    it("starts closed and opens on click", async () => {
        expect(hidden("format-mode-menu")).toBe(true);
        expect(toggle().getAttribute("aria-expanded")).toBe("false");
        await pointer(toggle());
        expect(hidden("format-mode-menu")).toBe(false);
        expect(toggle().getAttribute("aria-expanded")).toBe("true");
    });

    it("marks the active mode rather than leaving it to be guessed", async () => {
        await pointer(toggle());
        const current = rows().filter(r => r.getAttribute("aria-current") === "true");
        expect(current).toHaveLength(1);
        expect(current[0].dataset.value).toBe("core");
    });

    it("applies a pick, closes, and moves the mark", async () => {
        await pointer(toggle());
        await click(rows().find(r => r.dataset.value === "all")!);
        expect(formatMode.value).toBe("all");
        expect(hidden("format-mode-menu")).toBe(true);
        expect(byId("mode-toggle-text").textContent).toBe("All Formats");
        await pointer(toggle());
        expect(rows().filter(r => r.getAttribute("aria-current") === "true")[0].dataset.value).toBe("all");
        expect(onModeChanged).toHaveBeenCalled();
    });

    it("does not repaint the format list when the pick is the current mode", async () => {
        await pointer(toggle());
        await click(rows().find(r => r.dataset.value === "core")!);
        expect(onModeChanged).not.toHaveBeenCalled();
        expect(hidden("format-mode-menu")).toBe(true);
    });

    it("closes on Escape and hands focus back to the trigger", async () => {
        await pointer(toggle());
        await press(document, "Escape");
        expect(hidden("format-mode-menu")).toBe(true);
        expect(document.activeElement).toBe(toggle());
    });

    it("closes on a click outside the picker", async () => {
        await pointer(toggle());
        await pointer(document.body);
        expect(hidden("format-mode-menu")).toBe(true);
    });

    it("keeps the button label, title and aria-label saying the same thing", async () => {
        for (const mode of ["core", "plus", "all"] as const) {
            act(() => applyMode(mode));
            const label = FORMAT_MODE_LABELS[mode];
            expect(byId("mode-toggle-text").textContent).toBe(label);
            expect(toggle().getAttribute("aria-label")).toContain(label);
            expect(toggle().title).toContain(label);
        }
    });
});

describe("top bar menus together", () => {
    it("never shows two menus at once", async () => {
        await pointer(toggle());
        await pointer(byId("quality-toggle"));
        expect(hidden("format-mode-menu")).toBe(true);
        expect(hidden("quality-menu")).toBe(false);
        await pointer(byId("app-mode-toggle"));
        expect(hidden("quality-menu")).toBe(true);
        expect(hidden("app-mode-menu")).toBe(false);
    });

    it("moves through a menu with the arrow keys, wrapping", async () => {
        await pointer(byId("app-mode-toggle"));
        const focused = () => (document.activeElement as HTMLElement).dataset.value;
        expect(focused()).toBe("converter");
        await press(document.activeElement!, "ArrowUp");
        expect(focused()).toBe("compress");
        await press(document.activeElement!, "ArrowDown");
        expect(focused()).toBe("converter");
    });

    it("reports a workspace pick and closes", async () => {
        await pointer(byId("app-mode-toggle"));
        await click(document.querySelector<HTMLElement>('#app-mode-menu [data-value="compress"]')!);
        expect(onPickAppMode).toHaveBeenCalledWith("compress");
        expect(hidden("app-mode-menu")).toBe(true);
        expect(document.activeElement).toBe(byId("app-mode-toggle"));
    });
});
