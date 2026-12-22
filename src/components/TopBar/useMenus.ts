import { useCallback, useEffect, useLayoutEffect, useState, type KeyboardEvent } from "react";

export type MenuId = "format" | "quality" | "app";

const MENUS: Record<MenuId, { picker: string; toggle: string; menu: string }> = {
    format: { picker: "format-mode-picker", toggle: "mode-toggle", menu: "format-mode-menu" },
    quality: { picker: "quality-picker", toggle: "quality-toggle", menu: "quality-menu" },
    app: { picker: "app-mode-picker", toggle: "app-mode-toggle", menu: "app-mode-menu" },
};

const items = (id: MenuId) => [...document.querySelectorAll<HTMLElement>(`#${MENUS[id].menu} [role="menuitem"]`)];

/**
 * The top bar's three dropdowns. One state holds which is open, so two can
 * never be on screen at once. Small on purpose: a headless menu library would
 * cost more than the rest of the size budget has left.
 */
export function useMenus() {
    const [open, setOpen] = useState<MenuId | null>(null);

    const close = useCallback((id: MenuId) => {
        setOpen(current => current === id ? null : current);
        document.getElementById(MENUS[id].toggle)?.focus();
    }, []);

    useLayoutEffect(() => {
        if (!open) return;
        const all = items(open);
        (all.find(i => i.getAttribute("aria-current") === "true") ?? all[0])?.focus();
    }, [open]);

    useEffect(() => {
        if (!open) return;
        const onClick = (e: MouseEvent) => {
            if ((e.target as Element).closest(`#${MENUS[open].picker}`)) return;
            setOpen(current => current === open ? null : current);
        };
        const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") close(open); };
        document.addEventListener("click", onClick);
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("click", onClick);
            document.removeEventListener("keydown", onKey);
        };
    }, [open, close]);

    const toggle = useCallback((id: MenuId) => setOpen(current => current === id ? null : id), []);

    const onMenuKeyDown = useCallback((id: MenuId) => (e: KeyboardEvent) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        e.preventDefault();
        const all = items(id);
        const at = all.indexOf(document.activeElement as HTMLElement);
        all[(at + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
    }, []);

    return { open, toggle, close, onMenuKeyDown };
}
