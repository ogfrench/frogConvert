import { useEffect, useState } from "react";

const carriesFiles = (e: DragEvent) => (e.dataTransfer?.types ?? []).includes("Files");

/**
 * Whether files are being dragged over the window. `isRejected` is asked once
 * as they enter, and its answer is held for that drag.
 */
export function useFileDrag(isRejected?: (e: DragEvent) => boolean): false | "over" | "reject" {
    const [drag, setDrag] = useState<false | "over" | "reject">(false);
    useEffect(() => {
        // Entering a child fires before leaving its parent, so count both.
        let depth = 0;
        const enter = (e: DragEvent) => {
            if (carriesFiles(e) && ++depth === 1) setDrag(isRejected?.(e) ? "reject" : "over");
        };
        const leave = (e: DragEvent) => {
            if (!carriesFiles(e)) return;
            depth = Math.max(0, depth - 1);
            if (depth === 0) setDrag(false);
        };
        const drop = () => {
            depth = 0;
            setDrag(false);
        };
        window.addEventListener("dragenter", enter);
        window.addEventListener("dragleave", leave);
        // Captured, because a drop zone may stop the event from travelling up.
        window.addEventListener("drop", drop, true);
        return () => {
            window.removeEventListener("dragenter", enter);
            window.removeEventListener("dragleave", leave);
            window.removeEventListener("drop", drop, true);
        };
    }, [isRejected]);
    return drag;
}
