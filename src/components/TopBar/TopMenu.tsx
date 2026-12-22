import { useEffect, type ReactElement, type ReactNode } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";

/**
 * One of the top bar's dropdowns (shadcn's DropdownMenu primitive with the
 * app's own styles). Rendered in place, not in a portal, so the picker stays
 * one element for CSS and tests.
 */
export function TopMenu({ id, label, open, onOpenChange, trigger, children }: {
    id: string; label: string; open: boolean; onOpenChange: (open: boolean) => void;
    trigger: ReactElement; children: ReactNode;
}) {
    // Land on the current choice, not on the first row.
    useEffect(() => {
        if (!open) return;
        const timer = setTimeout(() => {
            document.querySelector<HTMLElement>(`#${id} [role="menuitem"][aria-current="true"]`)?.focus();
        });
        return () => clearTimeout(timer);
    }, [id, open]);

    return (
        <DropdownMenu.Root open={open} onOpenChange={onOpenChange} modal={false}>
            <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
            <DropdownMenu.Content id={id} aria-label={label} aria-labelledby={undefined} align="end" sideOffset={8} loop>
                {children}
            </DropdownMenu.Content>
        </DropdownMenu.Root>
    );
}

export const TopMenuItem = ({ onSelect, children }: { onSelect: () => void; children: ReactElement }) => (
    <DropdownMenu.Item asChild onSelect={onSelect}>{children}</DropdownMenu.Item>
);
