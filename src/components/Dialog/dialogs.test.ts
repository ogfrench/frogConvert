/**
 * Unit tests for dialogs.tsx - the stack of open dialogs.
 * Run with: bun run test src/components/Dialog/dialogs.test.ts
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement } from "react";
import { closeDialog, dismissTopDialog, heldDialogs, isDialogOpen, openDialog, updateTopDialog, type DialogOptions } from "./dialogs.tsx";

const open = (id: string, options: Partial<DialogOptions> = {}) =>
    openDialog(id, { view: createElement("button", null, `in ${id}`), ...options });
const el = (id: string) => document.getElementById(id);
const looksOpen = (id: string) => !!el(id)?.classList.contains("open");
const tapBackdrop = (id: string) => el(`${id}-bg`)!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
const press = (key: string) => document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));

beforeEach(() => { document.body.innerHTML = ""; });

afterEach(() => {
    for (const id of ["m", "m1", "m2"]) closeDialog(id);
    document.body.innerHTML = "";
});

// ---------------------------------------------------------------------------
// open / close
// ---------------------------------------------------------------------------

describe("openDialog", () => {
    it("adds 'open' class to modal and bg", () => {
        open("m");
        expect(looksOpen("m")).toBe(true);
        expect(looksOpen("m-bg")).toBe(true);
    });

    it("removes aria-hidden from modal", () => {
        open("m");
        expect(el("m")!.hasAttribute("aria-hidden")).toBe(false);
    });
});

describe("closeDialog", () => {
    it("removes 'open' class from modal and bg", () => {
        open("m");
        closeDialog("m");
        expect(looksOpen("m")).toBe(false);
        expect(looksOpen("m-bg")).toBe(false);
    });

    it("takes the modal out of the accessibility tree on close", () => {
        open("m");
        closeDialog("m");
        expect(el("m")).toBeNull();
    });

    it("calls the onClose callback", () => {
        const onClose = vi.fn();
        open("m", { onClose });
        closeDialog("m");
        expect(onClose).toHaveBeenCalledOnce();
    });

    it("is a no-op for an unregistered modal", () => {
        // close without ever opening - should not throw
        expect(() => closeDialog("m")).not.toThrow();
    });
});

// ---------------------------------------------------------------------------
// isOpen
// ---------------------------------------------------------------------------

describe("isDialogOpen", () => {
    it("returns false before open", () => {
        expect(isDialogOpen("m")).toBe(false);
    });

    it("returns true after open", () => {
        open("m");
        expect(isDialogOpen("m")).toBe(true);
    });

    it("returns false after close", () => {
        open("m");
        closeDialog("m");
        expect(isDialogOpen("m")).toBe(false);
    });
});

// ---------------------------------------------------------------------------
// closeTop
// ---------------------------------------------------------------------------

describe("dismissTopDialog", () => {
    it("is a no-op when stack is empty", () => {
        expect(() => dismissTopDialog()).not.toThrow();
    });

    it("closes the top modal", () => {
        open("m");
        dismissTopDialog();
        expect(isDialogOpen("m")).toBe(false);
    });

    it("does NOT close a persistent modal", () => {
        open("m", { persistent: true });
        dismissTopDialog();
        expect(isDialogOpen("m")).toBe(true); // still open
    });

    it("calls onEscape instead of closing when onEscape is set", () => {
        const onEscape = vi.fn();
        open("m", { onEscape });
        dismissTopDialog();
        expect(onEscape).toHaveBeenCalledOnce();
        // Modal stays open because onEscape handled it
        expect(isDialogOpen("m")).toBe(true);
    });

    it("closes the most recently opened modal in a stack", () => {
        open("m1");
        open("m2");
        dismissTopDialog();
        expect(isDialogOpen("m2")).toBe(false);
        expect(isDialogOpen("m1")).toBe(true); // m1 still open
    });
});

// ---------------------------------------------------------------------------
// updateTop
// ---------------------------------------------------------------------------

describe("updateTopDialog", () => {
    it("is a no-op when stack is empty", () => {
        expect(() => updateTopDialog({ persistent: true })).not.toThrow();
    });

    it("updates persistent flag on the top modal", () => {
        open("m");
        updateTopDialog({ persistent: true });
        // closeTop should now be a no-op because persistent
        dismissTopDialog();
        expect(isDialogOpen("m")).toBe(true);
    });

    it("updates onEscape on the top modal", () => {
        open("m");
        const onEscape = vi.fn();
        updateTopDialog({ onEscape });
        dismissTopDialog();
        expect(onEscape).toHaveBeenCalledOnce();
    });

    it("clears onEscape when set to undefined", () => {
        const onEscape = vi.fn();
        open("m", { onEscape });
        updateTopDialog({ onEscape: undefined });
        dismissTopDialog();
        // onEscape cleared → modal should close normally
        expect(onEscape).not.toHaveBeenCalled();
        expect(isDialogOpen("m")).toBe(false);
    });
});

// ---------------------------------------------------------------------------
// replaceTop
// ---------------------------------------------------------------------------

describe("openDialog on one already open", () => {
    it("opens the modal if it is not already in the stack", () => {
        open("m");
        expect(isDialogOpen("m")).toBe(true);
    });

    it("updates the callbacks when the modal is already open", () => {
        const firstClose = vi.fn();
        const secondClose = vi.fn();
        open("m", { onClose: firstClose });
        open("m", { onClose: secondClose });
        closeDialog("m");
        expect(firstClose).not.toHaveBeenCalled();
        expect(secondClose).toHaveBeenCalledOnce();
    });

    it("moves an existing non-top modal to the top of the stack", () => {
        open("m1");
        open("m2");
        // Replace m1 (bottom) - should move it to top
        open("m1");
        // Now closeTop closes m1
        dismissTopDialog();
        expect(isDialogOpen("m1")).toBe(false);
        expect(isDialogOpen("m2")).toBe(true);
    });

    it("does not duplicate the entry when called on an already-open modal", () => {
        open("m");
        open("m");
        expect(document.querySelectorAll("#m")).toHaveLength(1);
        closeDialog("m");
        expect(isDialogOpen("m")).toBe(false);
        expect(document.documentElement.classList.contains("scroll-lock")).toBe(false);
    });
});

// ---------------------------------------------------------------------------
// Escape key global listener
// ---------------------------------------------------------------------------

describe("Escape key listener", () => {
    it("closes the top modal when Escape is pressed", () => {
        open("m");

        press("Escape");

        expect(isDialogOpen("m")).toBe(false);
    });

    it("calls onEscape instead of closing when onEscape is set and Escape is pressed", () => {
        const onEscape = vi.fn();
        open("m", { onEscape });

        press("Escape");

        expect(onEscape).toHaveBeenCalledOnce();
        expect(isDialogOpen("m")).toBe(true);
    });

    it("does not close a persistent modal on Escape", () => {
        open("m", { persistent: true });

        press("Escape");

        expect(isDialogOpen("m")).toBe(true);
    });

    it("ignores non-Escape keydown events", () => {
        open("m");

        press("Enter");

        expect(isDialogOpen("m")).toBe(true);
    });
});

// ---------------------------------------------------------------------------
// backdrop dismissal
// ---------------------------------------------------------------------------

describe("backdrop dismissal", () => {
    it("closes when the backdrop itself is clicked", () => {
        // Escape alone is a keyboard affordance, so on a phone it is no
        // affordance at all. The compress level dialog had no close button
        // either, which left picking an option as the only way out.
        open("m");
        expect(looksOpen("m")).toBe(true);

        tapBackdrop("m");
        expect(looksOpen("m")).toBe(false);
    });

    it("ignores clicks on modal content that bubble through the backdrop", () => {
        open("m");
        el("m")!.querySelector("button")!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        expect(looksOpen("m")).toBe(true);
    });

    it("leaves a persistent modal open", () => {
        open("m", { persistent: true });
        tapBackdrop("m");
        expect(looksOpen("m")).toBe(true);
    });

    it("defers to onEscape so backdrop and Escape cannot drift apart", () => {
        const onEscape = vi.fn();
        open("m", { onEscape });

        tapBackdrop("m");
        expect(onEscape).toHaveBeenCalledTimes(1);
        // The handler owns the decision; the modal is not torn down behind it.
        expect(looksOpen("m")).toBe(true);
    });

    it("does not cancel a job in flight when the backdrop is tapped", () => {
        // The shape every progress modal uses: persistent, with `onEscape`
        // wired to the cancel. Routing the backdrop to `onEscape` as well made
        // a stray tap beside the dialog abandon a running merge or a long
        // convert - the largest target on a phone, silently destroying work.
        const cancel = vi.fn();
        open("m", { persistent: true, onEscape: cancel });

        tapBackdrop("m");
        expect(cancel).not.toHaveBeenCalled();
        expect(looksOpen("m")).toBe(true);
    });

    it("still lets Escape cancel that same job", () => {
        // Escape has to keep winning over `persistent`, or the key does
        // nothing and the only way to stop is the button.
        const cancel = vi.fn();
        open("m", { persistent: true, onEscape: cancel });

        press("Escape");
        expect(cancel).toHaveBeenCalledTimes(1);
    });

    it("honours a persistent flag set after the modal opened", () => {
        // `updateTop` flips this while the modal is on screen - the cancel
        // button arrives after the progress popup has already opened - so the
        // check has to read the live entry, not the opening call.
        const cancel = vi.fn();
        open("m");
        updateTopDialog({ onEscape: cancel, persistent: true });

        tapBackdrop("m");
        expect(cancel).not.toHaveBeenCalled();
        expect(looksOpen("m")).toBe(true);
    });

    it("stops listening once closed, so a shared backdrop cannot close a stale modal", () => {
        open("m");
        closeDialog("m");

        const onClose = vi.fn();
        open("m2", { onClose });
        expect(el("m-bg")).toBeNull();
        tapBackdrop("m2");
        // Exactly one close, from the modal that is actually open.
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(looksOpen("m2")).toBe(false);
    });
});

describe("closed dialogs", () => {
    const settle = () => new Promise(resolve => setTimeout(resolve, 20));
    const big = (name: string) => createElement("p", { "data-bytes": new Uint8Array(1 << 20).length }, name);

    it("are dropped once they have left, so their content can be collected", async () => {
        await settle();
        const before = heldDialogs();
        openDialog("retain-a", { view: big("a") });
        openDialog("retain-b", { view: big("b") });
        closeDialog("retain-b");
        closeDialog("retain-a");
        await settle();
        expect(heldDialogs()).toBe(before);
    });

    it("do not take a newer opening of the same dialog with them", async () => {
        await settle();
        const before = heldDialogs();
        openDialog("retain-a", { view: big("first") });
        closeDialog("retain-a");
        openDialog("retain-a", { view: big("second") });
        await settle();
        expect(heldDialogs()).toBe(before + 1);
        expect(document.getElementById("retain-a")?.textContent).toBe("second");
        closeDialog("retain-a");
        await settle();
    });
});
