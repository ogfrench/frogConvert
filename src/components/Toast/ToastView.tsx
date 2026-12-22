import { useStore } from "../lib/useStore.ts";
import { Icons } from "../icons.ts";
import { toastStore, dismissToast, attachToast, type ToastVariant } from "./toastStore.ts";

const ICONS: Record<ToastVariant, () => string> = {
    info: Icons.info,
    warn: Icons.alertTriangle,
    error: Icons.circleAlert,
};

export function ToastView() {
    const { message, variant, open } = useStore(toastStore);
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
            <span className="toast-icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[variant]() }} />
            <span className="toast-text">{message}</span>
            <button
                type="button"
                className="toast-dismiss"
                aria-label="Dismiss"
                onClick={(e) => { e.stopPropagation(); dismissToast(); }}
                dangerouslySetInnerHTML={{ __html: Icons.x() }}
            />
        </div>
    );
}
