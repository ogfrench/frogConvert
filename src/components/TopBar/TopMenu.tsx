import { useRef, type FocusEvent, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu.tsx";

// Radix moves focus from a timer, so Enter pressed right after an arrow key
// picked the row before it. Moving at once keeps fast typing right.
function moveWithArrows(e: KeyboardEvent<HTMLElement>): void {
    e.currentTarget.removeAttribute("data-by-pointer");
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const next = at < 0 && step < 0 ? rows.length - 1 : (at + step + rows.length) % rows.length;
    e.preventDefault();
    e.stopPropagation();
    rows[next]?.focus();
}

/** One of the top bar's dropdowns. */
export function TopMenu({ id, label, trigger, children }: {
    id: string; label: string; trigger: ReactElement; children: ReactNode;
}) {
    const entered = useRef(false);
    // Radix focuses rows from script, so the browser shows the keyboard focus
    // ring even to a mouse. The menu's CSS hides it until a key is pressed.
    const byPointer = useRef(false);
    // Radix focuses the menu itself as it opens. Move on to the current choice
    // in the same event: a timer would undo an arrow key pressed right after.
    const enterOnCurrent = (e: FocusEvent<HTMLElement>) => {
        if (entered.current || e.target !== e.currentTarget) return;
        entered.current = true;
        e.currentTarget.toggleAttribute("data-by-pointer", byPointer.current);
        const current = e.currentTarget.querySelector<HTMLElement>('[role="menuitem"][aria-current="true"]');
        if (!current) return;
        e.preventDefault();
        current.focus();
    };

    return (
        <DropdownMenu modal={false} onOpenChange={() => { entered.current = false; }}>
            <DropdownMenuTrigger asChild onPointerDown={() => { byPointer.current = true; }}
                onKeyDown={() => { byPointer.current = false; }}>{trigger}</DropdownMenuTrigger>
            <DropdownMenuContent id={id} aria-label={label} aria-labelledby={undefined} align="end"
                onFocus={enterOnCurrent} onKeyDownCapture={moveWithArrows}>
                {children}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export const TopMenuItem = ({ onSelect, children }: { onSelect: () => void; children: ReactElement }) => (
    <DropdownMenuItem asChild onSelect={onSelect}>{children}</DropdownMenuItem>
);
