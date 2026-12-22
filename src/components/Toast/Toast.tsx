import "./Toast.css";
import { createPortal, flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { ToastView } from "./ToastView.tsx";
import { toastStore, toastElement, scheduleDismissal, stopDismissal, type ToastVariant } from "./toastStore.ts";

export { dismissToast } from "./toastStore.ts";

let mounted = false;

/** The toast is created on first use and stays, portalled straight into <body>. */
function ensureMounted(): void {
    if (mounted) return;
    mounted = true;
    const root = createRoot(document.createElement("div"));
    flushSync(() => root.render(createPortal(<ToastView />, document.body)));
}

export function showToast(message: string, variant: ToastVariant = "info", durationMs = variant === "error" ? 10000 : 6000): void {
    ensureMounted();
    const current = toastStore.get();
    // An informational update must not overwrite an error awaiting dismissal.
    if (current.open && current.variant === "error" && variant !== "error") return;
    stopDismissal();
    // A first toast was only just inserted; laying it out closed lets it slide in.
    void toastElement()?.offsetWidth;
    flushSync(() => toastStore.set({ message, variant, open: true }));
    scheduleDismissal(durationMs);
}
