import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { updateScrollLock } from "../store/store.ts";

function focusable(): HTMLElement[] {
    return [...document.querySelectorAll<HTMLElement>(
        '#top-controls-menu :is(button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"]))',
    )].filter(el => !el.hasAttribute("disabled") && el.offsetParent !== null);
}

/** The hamburger sheet: Escape and outside clicks close it, Tab stays inside. */
export function useMobileMenu() {
    const [open, setOpen] = useState(false);
    const openedFrom = useRef<HTMLElement | null>(null);

    // The scroll lock is read off the `.menu-open` class, so it has to be in
    // the DOM first.
    useLayoutEffect(() => {
        updateScrollLock();
        if (!open) {
            openedFrom.current?.focus();
            openedFrom.current = null;
            return;
        }
        openedFrom.current = document.activeElement as HTMLElement | null;
        requestAnimationFrame(() => focusable()[0]?.focus());
    }, [open]);

    useEffect(() => {
        if (!open) return;
        const onClick = (e: MouseEvent) => {
            const controls = document.getElementById("top-controls");
            if (controls && !e.composedPath().includes(controls)) setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.preventDefault();
                setOpen(false);
                return;
            }
            if (e.key !== "Tab") return;
            const all = focusable();
            if (!all.length) return;
            const edge = e.shiftKey ? all[0] : all[all.length - 1];
            if (document.activeElement !== edge) return;
            e.preventDefault();
            (e.shiftKey ? all[all.length - 1] : all[0]).focus();
        };
        document.addEventListener("click", onClick);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("click", onClick);
            document.removeEventListener("keydown", onKey);
        };
    }, [open]);

    return { open, toggle: () => setOpen(o => !o) };
}
