import { describe, it, expect, afterEach, vi } from "vitest";
import { createElement, Fragment, useEffect } from "react";
import { showPopup, hidePopup, showAlertPopup } from "./Popup.tsx";
import { PopupButton } from "./PopupViews.tsx";

const popup = () => document.getElementById("popup")!;
const isOpen = (id: string) => !!document.getElementById(id)?.classList.contains("open");
const settle = () => new Promise(resolve => setTimeout(resolve, 10));

describe("Popup DOM components", () => {
    afterEach(() => {
        hidePopup();
        document.body.innerHTML = "";
    });

    it("showPopup renders content and shows the modal", () => {
        showPopup(createElement("h2", null, "Test Title"));
        expect(popup().innerHTML).toContain("<h2>Test Title</h2>");
        expect(isOpen("popup")).toBe(true);
        expect(isOpen("popup-bg")).toBe(true);
    });

    it("content that throws shows a reload notice and later popups still work", () => {
        const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
        showPopup(createElement(() => { throw new Error("boom"); }));
        expect(popup().textContent).toContain("Reload");
        hidePopup();
        showPopup(createElement("p", null, "Still here"));
        expect(popup().textContent).toBe("Still here");
        quiet.mockRestore();
    });

    it("hidePopup hides the modal", () => {
        showPopup(createElement("p", null, "Test"));
        hidePopup();
        expect(isOpen("popup")).toBe(false);
        expect(isOpen("popup-bg")).toBe(false);
    });

    it("PopupButton is a button with the given text, class and action", () => {
        const onClick = vi.fn();
        showPopup(createElement(PopupButton, { variant: "plain", className: "test-class", onClick }, "Click me"));
        const btn = popup().querySelector("button")!;

        expect(btn.tagName).toBe("BUTTON");
        expect(btn.textContent).toBe("Click me");
        expect(btn.className).toBe("test-class");

        btn.click();
        expect(onClick).toHaveBeenCalledOnce();
    });

    it("showAlertPopup renders title, message and button", () => {
        showAlertPopup("Alert Title", createElement(Fragment, null, "Alert message ", createElement("b", null, "bold")), "Close now");

        expect(popup().querySelector("h2")?.textContent).toBe("Alert Title");
        expect(popup().querySelector("p")?.innerHTML).toBe("Alert message <b>bold</b>");

        const btn = popup().querySelector("button") as HTMLButtonElement;
        expect(btn.textContent).toBe("Close now");
        expect(btn.className).toBe("btn-primary");

        btn.click();
        expect(isOpen("popup")).toBe(false);
    });

    it("keeps Tab and Shift+Tab inside an open popup", () => {
        const outside = document.createElement("button");
        document.body.prepend(outside);
        showPopup(createElement(Fragment, null,
            createElement(PopupButton, { onClick: () => {} }, "One"), createElement(PopupButton, { onClick: () => {} }, "Two")));
        const [first, last] = popup().querySelectorAll("button");
        const tab = (shiftKey = false) => {
            const e = new KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true });
            document.activeElement!.dispatchEvent(e);
            return e.defaultPrevented;
        };

        last.focus();
        expect(tab()).toBe(true);
        expect(document.activeElement).toBe(first);
        expect(tab(true)).toBe(true);
        expect(document.activeElement).toBe(last);
        hidePopup();
    });

    describe("content that comes and goes", () => {
        const live = { effects: 0, ticks: 0, keys: 0 };

        /** Holds everything a view can leave behind: a timer, a window listener and an effect. */
        function Busy({ name }: { name: string }) {
            useEffect(() => {
                live.effects++;
                const timer = setInterval(() => { live.ticks++; }, 1);
                const onKey = () => { live.keys++; };
                window.addEventListener("keyup", onKey);
                return () => {
                    live.effects--;
                    clearInterval(timer);
                    window.removeEventListener("keyup", onKey);
                };
            }, []);
            return createElement("p", null, name);
        }

        it("ends the old content's effects, timers and listeners on every replace and close", async () => {
            for (let round = 0; round < 3; round++) {
                for (const name of ["one", "two", "three"]) {
                    showPopup(createElement(Busy, { name }));
                    await settle();
                    expect(live.effects).toBe(1);
                    expect(popup().textContent).toBe(name);
                }
                hidePopup();
                await settle();
                expect(live.effects).toBe(0);
            }
            const { ticks, keys } = live;
            window.dispatchEvent(new KeyboardEvent("keyup"));
            await settle();
            expect(live.ticks).toBe(ticks);
            expect(live.keys).toBe(keys);
        });

        it("says once that content has gone, whether it was replaced or closed", () => {
            const gone = [vi.fn(), vi.fn()];
            showPopup(createElement("p"), { onGone: gone[0] });
            showPopup(createElement("p"), { onGone: gone[1] });
            expect(gone[0]).toHaveBeenCalledOnce();
            expect(gone[1]).not.toHaveBeenCalled();
            hidePopup();
            hidePopup();
            expect(gone[0]).toHaveBeenCalledOnce();
            expect(gone[1]).toHaveBeenCalledOnce();
        });

        it("closes for good after being shown twice", () => {
            const opener = document.createElement("button");
            document.body.prepend(opener);
            opener.focus();
            showPopup(createElement("p", null, "one"));
            showPopup(createElement("p", null, "two"));
            hidePopup();
            expect(isOpen("popup")).toBe(false);
            expect(document.documentElement.classList.contains("scroll-lock")).toBe(false);
            expect(document.activeElement).toBe(opener);
        });
    });
});
