/**
 * Reordering cards by dragging. Sortable moves the card in the page while it is
 * held; on release it is put back, and React paints the new order from state.
 */
import Sortable from "sortablejs";

let autoScrollFrame = 0;
let pointerY = 0;
const trackPointer = (e: PointerEvent) => { pointerY = e.clientY; };

/** Scrolls the page while a card is held near the top or bottom of its grid. */
function startAutoScroll(area: HTMLElement): void {
    pointerY = 0;
    document.addEventListener("pointermove", trackPointer, { passive: true });
    document.addEventListener("pointerup", stopAutoScroll, { once: true, capture: true });
    const SENSITIVITY = 200;
    const SPEED = 16;
    const tick = () => {
        const rect = area.getBoundingClientRect();
        const distTop = pointerY - Math.max(rect.top, 0);
        const distBot = Math.min(rect.bottom, window.innerHeight) - pointerY;
        if (distTop < SENSITIVITY && distTop >= 0) window.scrollBy(0, -SPEED * (1 - distTop / SENSITIVITY));
        if (distBot < SENSITIVITY && distBot >= 0) window.scrollBy(0, SPEED * (1 - distBot / SENSITIVITY));
        autoScrollFrame = requestAnimationFrame(tick);
    };
    autoScrollFrame = requestAnimationFrame(tick);
}

function stopAutoScroll(): void {
    cancelAnimationFrame(autoScrollFrame);
    document.removeEventListener("pointermove", trackPointer);
    document.removeEventListener("pointerup", stopAutoScroll, { capture: true });
}

/** Undo Sortable's DOM move, so React finds the page as it left it. */
function revertDrag(evt: Sortable.SortableEvent): void {
    if (evt.oldIndex == null) return;
    evt.item.remove();
    evt.from.insertBefore(evt.item, evt.from.children[evt.oldIndex] ?? null);
}

/** Says how many cards travel with the one under the pointer. */
function badgeGhost(count: number): void {
    requestAnimationFrame(() => {
        const badge = document.createElement("span");
        badge.className = "ws-ghost-count";
        badge.textContent = String(count);
        document.querySelector(".sortable-fallback")?.appendChild(badge);
    });
}

export interface GridDrag {
    /** What can be picked up, and which of its buttons cannot start a drag. */
    draggable: string;
    filter: string;
    /** A card's id, for reading the order the drop left behind. */
    idOf: (card: HTMLElement) => number;
    /** Called as a card is picked up; returns the ids of every card that travels with it, itself included. */
    onStart: (id: number) => number[];
    /** Called on release with the new order of ids, and whether the held card itself moved. */
    onEnd: (order: number[], moved: boolean) => void;
}

/** Makes `grid` sortable until the returned function is called. */
export function attachGridDrag(grid: HTMLElement, { draggable, filter, idOf, onStart, onEnd }: GridDrag): () => void {
    let travelling: number[] = [];
    const sortable = new Sortable(grid, {
        animation: 200, delay: 150, delayOnTouchOnly: true,
        forceFallback: true,
        fallbackOnBody: true,
        scroll: false,
        ghostClass: "ws-ghost",
        draggable, filter,
        preventOnFilter: true,
        onStart: (evt) => {
            startAutoScroll(grid.parentElement!);
            travelling = onStart(idOf(evt.item));
            // Selecting the card repainted it, which drops the class Sortable just gave it.
            evt.item.classList.add("ws-ghost");
            if (travelling.length > 1) badgeGhost(travelling.length);
        },
        onEnd: (evt) => {
            stopAutoScroll();
            const dragged = idOf(evt.item);
            const order = [...grid.querySelectorAll<HTMLElement>(draggable)].map(idOf);
            revertDrag(evt);
            // Every card that travelled lands where the held one was dropped, in its old order.
            const others = new Set(travelling.filter(id => id !== dragged));
            onEnd(order.filter(id => !others.has(id)).flatMap(id => id === dragged ? travelling : [id]), evt.oldIndex !== evt.newIndex);
        },
    });
    return () => {
        stopAutoScroll();
        sortable.destroy();
    };
}
