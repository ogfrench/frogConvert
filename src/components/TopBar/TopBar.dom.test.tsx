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
const click = (el: HTMLElement) => act(() => el.click());
const press = (el: Element | Document, key: string) =>
    act(() => { el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })); });

describe("format filter dropdown", () => {
    it("starts closed and opens on click", () => {
        expect(menu().hidden).toBe(true);
        expect(toggle().getAttribute("aria-expanded")).toBe("false");
        click(toggle());
        expect(menu().hidden).toBe(false);
        expect(toggle().getAttribute("aria-expanded")).toBe("true");
    });

    it("marks the active mode rather than leaving it to be guessed", () => {
        const current = rows().filter(r => r.getAttribute("aria-current") === "true");
        expect(current).toHaveLength(1);
        expect(current[0].dataset.value).toBe("core");
    });

    it("applies a pick, closes, and moves the mark", () => {
        click(toggle());
        click(rows().find(r => r.dataset.value === "all")!);
        expect(formatMode.value).toBe("all");
        expect(menu().hidden).toBe(true);
        expect(byId("mode-toggle-text").textContent).toBe("All Formats");
        expect(rows().filter(r => r.getAttribute("aria-current") === "true")[0].dataset.value).toBe("all");
        expect(onModeChanged).toHaveBeenCalled();
    });

    it("does not repaint the format list when the pick is the current mode", () => {
        click(toggle());
        click(rows().find(r => r.dataset.value === "core")!);
        expect(onModeChanged).not.toHaveBeenCalled();
        expect(menu().hidden).toBe(true);
    });

    it("closes on Escape and hands focus back to the trigger", () => {
        click(toggle());
        press(document, "Escape");
        expect(menu().hidden).toBe(true);
        expect(document.activeElement).toBe(toggle());
    });

    it("closes on a click outside the picker", () => {
        click(toggle());
        click(document.body);
        expect(menu().hidden).toBe(true);
    });

    it("keeps the button label, title and aria-label saying the same thing", () => {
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
    it("never shows two menus at once", () => {
        click(toggle());
        click(byId("quality-toggle"));
        expect(menu().hidden).toBe(true);
        expect(byId("quality-menu").hidden).toBe(false);
        click(byId("app-mode-toggle"));
        expect(byId("quality-menu").hidden).toBe(true);
        expect(byId("app-mode-menu").hidden).toBe(false);
    });

    it("moves through a menu with the arrow keys, wrapping", () => {
        click(byId("app-mode-toggle"));
        const focused = () => (document.activeElement as HTMLElement).dataset.value;
        expect(focused()).toBe("converter");
        press(document.activeElement!, "ArrowUp");
        expect(focused()).toBe("compress");
        press(document.activeElement!, "ArrowDown");
        expect(focused()).toBe("converter");
    });

    it("reports a workspace pick and closes", () => {
        click(byId("app-mode-toggle"));
        click(document.querySelector<HTMLElement>('#app-mode-menu [data-value="compress"]')!);
        expect(onPickAppMode).toHaveBeenCalledWith("compress");
        expect(byId("app-mode-menu").hidden).toBe(true);
        expect(document.activeElement).toBe(byId("app-mode-toggle"));
    });
});
