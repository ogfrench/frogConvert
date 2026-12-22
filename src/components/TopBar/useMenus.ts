import { useCallback, useState } from "react";

export type MenuId = "format" | "quality" | "app";

/** Which of the top bar's dropdowns is open: one state, so never two. */
export function useMenus() {
    const [open, setOpen] = useState<MenuId | null>(null);
    const setMenu = useCallback((id: MenuId) => (next: boolean) => {
        setOpen(current => next ? id : current === id ? null : current);
    }, []);
    return { open, setMenu };
}
