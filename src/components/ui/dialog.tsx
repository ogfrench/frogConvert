/** shadcn's Dialog on Radix, wearing the app's modal styles. */
import type { ComponentProps } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { clsx } from "clsx";

export const Dialog = DialogPrimitive.Root;
export const DialogPortal = DialogPrimitive.Portal;

/**
 * A plain element, not Radix's Overlay: that one brings a second scroll lock,
 * which pads <body> and shifts a page that already reserves its scrollbar gutter.
 */
export function DialogOverlay({ open, className, ...props }: ComponentProps<"div"> & { open: boolean }) {
    return <div data-slot="dialog-overlay" data-state={open ? "open" : "closed"} aria-hidden="true"
        className={clsx("modal-overlay", open && "open", className)} {...props} />;
}

export function DialogContent({ open, className, ...props }: ComponentProps<typeof DialogPrimitive.Content> & { open: boolean }) {
    return <DialogPrimitive.Content data-slot="dialog-content" aria-modal="true" aria-describedby={undefined}
        className={clsx("card-base modal-container", open && "open", className)} {...props} />;
}

export function DialogTitle(props: ComponentProps<typeof DialogPrimitive.Title>) {
    return <DialogPrimitive.Title data-slot="dialog-title" {...props} />;
}
