import { useEffect, useState, type ReactNode } from "react";
import { clsx } from "clsx";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { setScrollLock } from "../lib/scrollLock.ts";
import { useStore } from "../lib/useStore.ts";
import { appModeStore } from "../shell/appMode.ts";
import { Button } from "../ui/button.tsx";
import { Dialog } from "../ui/dialog.tsx";

/** The hamburger and the sheet of settings it opens, which replace the bar's menus on a narrow screen. */
export function PhoneMenu({ className, children }: { className?: string; children: ReactNode }) {
    const [open, setOpen] = useState(false);
    // Picking a tool is what the menu was opened for.
    const mode = useStore(appModeStore);
    useEffect(() => setOpen(false), [mode]);
    useEffect(() => {
        if (!open) return;
        setScrollLock("menu", true);
        // A wider window has the bar's own menus and hides this one.
        const wide = matchMedia("(min-width: 801px)");
        const onWide = () => { if (wide.matches) setOpen(false); };
        wide.addEventListener("change", onWide);
        return () => {
            setScrollLock("menu", false);
            wide.removeEventListener("change", onWide);
        };
    }, [open]);
    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogPrimitive.Trigger asChild>
                <Button variant="plain" id="hamburger-btn" title="Toggle menu" aria-label="Toggle menu" aria-controls="top-controls-menu">
                    <span aria-hidden="true" />
                    <span aria-hidden="true" />
                    <span aria-hidden="true" />
                </Button>
            </DialogPrimitive.Trigger>
            {/* In place, not in a portal: it hangs from the bar and shares its stacking. */}
            <DialogPrimitive.Content id="top-controls-menu" className={clsx(className)} aria-modal="true" aria-label="Settings menu"
                aria-labelledby={undefined} aria-describedby={undefined}>{children}</DialogPrimitive.Content>
        </Dialog>
    );
}
