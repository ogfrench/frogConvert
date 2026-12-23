import "./UploadZone.css";
import type { ComponentProps, KeyboardEvent, ReactNode } from "react";
import { clsx } from "clsx";
import { DEFAULT_UPLOAD_TEXT } from "../../constants/ui.ts";
import { useTouchUi } from "../lib/useTouchUi.ts";
import { Button } from "../ui/button.tsx";

const inActions = (target: EventTarget) => !!(target as HTMLElement).closest(".upload-file-actions");

/** A drop zone that turns into the chosen file's name and what can be done with it. */
export function UploadField({ id, label, ids, fileName, drag, actions, onOpen, ...zone }: {
    id?: string;
    /** The line above the zone. */
    label: string;
    /** Set where the zone is named by its own text. */
    ids?: { zone: string; label: string; text: string; hint: string };
    /** Empty while nothing is chosen. */
    fileName: string;
    drag: false | "over" | "reject";
    actions: ReactNode;
    onOpen: () => void;
} & Omit<ComponentProps<"div">, "id" | "children" | "onClick" | "onKeyDown">) {
    const touch = useTouchUi();
    const hidden = fileName ? { display: "none" } : undefined;
    const onKeyDown = (e: KeyboardEvent) => {
        if ((e.key !== "Enter" && e.key !== " ") || inActions(e.target)) return;
        e.preventDefault();
        onOpen();
    };
    return (
        <div className="convert-field" id={id}>
            <span id={ids?.label} className="field-label">{label}</span>
            {/* With a file chosen it holds buttons, so it stops being one; they are the keyboard's way in. */}
            <div {...zone} id={ids?.zone} role={fileName ? "group" : "button"} tabIndex={fileName ? undefined : 0}
                className={clsx("upload-zone", fileName && "has-file", drag === "over" && "drag-over", drag === "reject" && "drag-reject")}
                aria-labelledby={ids && `${ids.label} ${ids.text} ${ids.hint}`}
                onClick={e => { if (!inActions(e.target)) onOpen(); }} onKeyDown={onKeyDown}>
                <p className="upload-text" id={ids?.text} style={hidden}>{DEFAULT_UPLOAD_TEXT}</p>
                <p className="upload-hint" id={ids?.hint} style={hidden}>{touch ? "or tap to browse" : "or click to browse"}</p>
                <div className={clsx("upload-file-info", fileName && "visible")} aria-live="polite" aria-atomic="true">
                    <span className="upload-file-name truncate">{fileName}</span>
                    <div className="upload-file-actions">{actions}</div>
                </div>
            </div>
        </div>
    );
}

export function UploadAction({ label, className, ...props }: Omit<ComponentProps<typeof Button>, "variant"> & { label: string }) {
    return <Button variant="icon" className={clsx("upload-action-btn floating-card-surface", className)} title={label} aria-label={label} {...props} />;
}
