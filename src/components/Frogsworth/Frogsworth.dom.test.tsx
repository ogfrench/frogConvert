/**
 * DOM tests for Frogsworth slot placement logic.
 * Verifies that the widget is placed in #frogsworth-slot on mobile/small screens
 * and outside it on desktop, and that it responds to matchMedia changes.
 */

import { describe, it, expect, afterEach, vi } from "vitest";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { Frogsworth } from "./Frogsworth.tsx";

// Returns a mock MediaQueryList and the list of registered change listeners
function mockMatchMedia(matches: boolean) {
    const listeners: ((e: { matches: boolean }) => void)[] = [];
    const mql = {
        matches,
        addEventListener: vi.fn((_type: string, cb: any) => listeners.push(cb)),
        removeEventListener: vi.fn(),
    };
    (window as any).matchMedia = vi.fn().mockReturnValue(mql);
    return { mql, listeners };
}

describe("FrogsworthWidget - slot placement", () => {
    let root: Root;
    const slot = () => document.getElementById("frogsworth-slot")!;
    const mount = () => {
        root = createRoot(document.body.appendChild(document.createElement("div")));
        flushSync(() => root.render(<Frogsworth getContext={() => ({ from: null, to: null })} />));
    };

    afterEach(() => {
        // The widget arms a 15s idle timer and three window listeners, which
        // only its unmount stops.
        flushSync(() => root.unmount());
        document.body.innerHTML = "";
        vi.restoreAllMocks();
    });

    it("places widget inside #frogsworth-slot when matchMedia matches (mobile)", () => {
        mockMatchMedia(true);
        mount();
        expect(slot().querySelector(".frogsworth-widget")).not.toBeNull();
    });

    it("places widget in document.body when matchMedia does not match (desktop)", () => {
        mockMatchMedia(false);
        mount();
        expect(slot().querySelector(".frogsworth-widget")).toBeNull();
        expect(document.body.querySelector(".frogsworth-widget")).not.toBeNull();
    });

    it("shows exactly one widget, whichever place it is in", () => {
        for (const matches of [true, false]) {
            mockMatchMedia(matches);
            mount();
            expect(document.querySelectorAll(".frogsworth-widget")).toHaveLength(1);
            if (matches) flushSync(() => root.unmount());
        }
    });

    it("answers a click, then stops every timer and listener when it goes", () => {
        vi.useFakeTimers();
        mockMatchMedia(false);
        const removed = vi.spyOn(window, "removeEventListener");
        mount();
        const widget = document.querySelector<HTMLElement>(".frogsworth-widget")!;
        flushSync(() => widget.click());
        expect(widget.dataset.state).toBe("thinking");
        flushSync(() => { vi.advanceTimersByTime(900); });
        expect(widget.querySelector(".frogsworth-bubble")!.textContent).toMatch(/^> ./);
        flushSync(() => root.unmount());
        expect(vi.getTimerCount()).toBe(0);
        expect(removed.mock.calls.map(c => c[0])).toEqual(expect.arrayContaining(["dragenter", "dragleave", "drop"]));
        vi.useRealTimers();
    });

    it("reads a quip out only when it was asked for", () => {
        vi.useFakeTimers();
        mockMatchMedia(false);
        mount();
        const bubble = () => document.querySelector(".frogsworth-bubble")!;
        flushSync(() => { vi.advanceTimersByTime(16_000); });
        expect(bubble().getAttribute("aria-live")).toBe("off");
        flushSync(() => { vi.advanceTimersByTime(10_000); });
        flushSync(() => document.querySelector<HTMLElement>(".frogsworth-widget")!.click());
        expect(bubble().getAttribute("aria-live")).toBe("polite");
        flushSync(() => root.unmount());
        vi.useRealTimers();
    });

    it("moves widget into slot when matchMedia changes to mobile", () => {
        const { mql, listeners } = mockMatchMedia(false);
        mount();
        expect(slot().querySelector(".frogsworth-widget")).toBeNull();

        mql.matches = true;
        flushSync(() => listeners.forEach(cb => cb({ matches: true })));
        expect(slot().querySelector(".frogsworth-widget")).not.toBeNull();
    });

    it("moves widget back to document.body when matchMedia changes to desktop", () => {
        const { mql, listeners } = mockMatchMedia(true);
        mount();
        expect(slot().querySelector(".frogsworth-widget")).not.toBeNull();

        mql.matches = false;
        flushSync(() => listeners.forEach(cb => cb({ matches: false })));
        expect(slot().querySelector(".frogsworth-widget")).toBeNull();
        expect(document.body.querySelector(".frogsworth-widget")).not.toBeNull();
    });
});
