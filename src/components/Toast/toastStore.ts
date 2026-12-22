import { flushSync } from "react-dom";
import { createStore } from "../lib/createStore.ts";

export type ToastVariant = "info" | "warn" | "error";

export interface ToastState {
    message: string;
    variant: ToastVariant;
    open: boolean;
}

export const toastStore = createStore<ToastState>({ message: "", variant: "info", open: false });

let node: HTMLElement | null = null;
let hideTimer: ReturnType<typeof setTimeout> | null = null;
let hideAt = 0;
let remainingMs = 0;
let hovering = false;

/** Close any visible toast, e.g. when a modal now says the same thing in place. */
export function dismissToast(): void {
    stopTimer();
    remainingMs = 0;
    const state = toastStore.get();
    // Synchronous, as callers expect a dismissed toast to be gone on return.
    if (state.open) flushSync(() => toastStore.set({ ...state, open: false }));
}

function stopTimer(): void {
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = null;
}

export function scheduleDismissal(ms: number): void {
    stopTimer();
    remainingMs = ms;
    if (ms <= 0 || hovering || node?.contains(document.activeElement)) return;
    hideAt = Date.now() + ms;
    hideTimer = setTimeout(dismissToast, ms);
}

export function stopDismissal(): void {
    stopTimer();
}

function pauseDismissal(): void {
    if (!hideTimer) return;
    remainingMs = Math.max(1, hideAt - Date.now());
    stopTimer();
}

function resumeDismissal(): void {
    if (toastStore.get().open && remainingMs > 0 && !hideTimer
        && !hovering && !node?.contains(document.activeElement)) {
        scheduleDismissal(remainingMs);
    }
}

/**
 * Ref for the toast element. Native listeners rather than React's: the timer
 * has to pause on `mouseenter` and on focus moving into the toast, and stop
 * pausing only when focus has left it altogether.
 */
export function attachToast(element: HTMLElement | null): (() => void) | undefined {
    node = element;
    if (!element) return undefined;
    const enter = () => { hovering = true; pauseDismissal(); };
    const leave = () => { hovering = false; resumeDismissal(); };
    const focusOut = (event: FocusEvent) => {
        if (!element.contains(event.relatedTarget as Node | null)) resumeDismissal();
    };
    element.addEventListener("mouseenter", enter);
    element.addEventListener("mouseleave", leave);
    element.addEventListener("focusin", pauseDismissal);
    element.addEventListener("focusout", focusOut);
    return () => {
        element.removeEventListener("mouseenter", enter);
        element.removeEventListener("mouseleave", leave);
        element.removeEventListener("focusin", pauseDismissal);
        element.removeEventListener("focusout", focusOut);
        node = null;
    };
}

/** The element on screen, for the reflow that lets a new toast animate in. */
export function toastElement(): HTMLElement | null {
    return node;
}
