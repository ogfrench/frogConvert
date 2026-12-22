import { useRef, type FocusEvent, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";

// Radix moves focus from a timer, so Enter pressed right after an arrow key
// picked the row before it. Moving at once keeps fast typing right.
function moveWithArrows(e: KeyboardEvent<HTMLElement>): void {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const next = at < 0 && step < 0 ? rows.length - 1 : (at + step + rows.length) % rows.length;
    e.preventDefault();
    e.stopPropagation();
    rows[next]?.focus();
}

/**
 * One of the top bar's dropdowns (shadcn's DropdownMenu primitive with the
 * app's own styles). Rendered in place, not in a portal, so the picker stays
 * one element for CSS and tests.
 */
export function TopMenu({ id, label, open, onOpenChange, trigger, children }: {
    id: string; label: string; open: boolean; onOpenChange: (open: boolean) => void;
    trigger: ReactElement; children: ReactNode;
}) {
    const entered = useRef(false);
    if (!open) entered.current = false;
    // Radix focuses the menu itself as it opens. Move on to the current choice
    // in the same event: a timer would undo an arrow key pressed right after.
    const enterOnCurrent = (e: FocusEvent<HTMLElement>) => {
        if (entered.current || e.target !== e.currentTarget) return;
        entered.current = true;
        const current = e.currentTarget.querySelector<HTMLElement>('[role="menuitem"][aria-current="true"]');
        if (!current) return;
        e.preventDefault();
        current.focus();
    };

    return (
        <DropdownMenu.Root open={open} onOpenChange={onOpenChange} modal={false}>
            <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
            <DropdownMenu.Content id={id} aria-label={label} aria-labelledby={undefined} align="end" sideOffset={8} loop
                onFocus={enterOnCurrent} onKeyDownCapture={moveWithArrows}>
                {children}
            </DropdownMenu.Content>
        </DropdownMenu.Root>
    );
}

export const TopMenuItem = ({ onSelect, children }: { onSelect: () => void; children: ReactElement }) => (
    <DropdownMenu.Item asChild onSelect={onSelect}>{children}</DropdownMenu.Item>
);
