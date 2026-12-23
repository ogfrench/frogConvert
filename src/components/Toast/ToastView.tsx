import { useStore } from "../lib/useStore.ts";
import { AlertTriangleIcon, CircleAlertIcon, InfoIcon, XIcon } from "../icons.tsx";
import { Button } from "../ui/button.tsx";
import { toastStore, dismissToast, attachToast, type ToastVariant } from "./toastStore.ts";

const ICONS: Record<ToastVariant, typeof XIcon> = {
    info: InfoIcon,
    warn: AlertTriangleIcon,
    error: CircleAlertIcon,
};

export function ToastView() {
    const { message, variant, open } = useStore(toastStore);
    const Icon = ICONS[variant];
    const urgent = variant === "error";

    return (
        // The body click is a pointer shortcut; the Dismiss button is the announced path.
        <div
            ref={attachToast}
            className={`toast variant-${variant}${open ? " open" : ""}`}
            role={urgent ? "alert" : "status"}
            aria-live={urgent ? "assertive" : "polite"}
            onClick={dismissToast}
        >
            <span className="toast-icon" aria-hidden="true"><Icon /></span>
            <span className="toast-text">{message}</span>
            <Button variant="plain" className="toast-dismiss" aria-label="Dismiss"
                onClick={(e) => { e.stopPropagation(); dismissToast(); }}><XIcon /></Button>
        </div>
    );
}
