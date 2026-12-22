const holders = new Set<string>();

/** Stops the page behind a dialog, menu sheet or tray from scrolling while any of them is open. */
export function setScrollLock(holder: string, locked: boolean): void {
    if (locked) holders.add(holder);
    else holders.delete(holder);
    if (typeof document === "undefined") return;
    document.documentElement.classList.toggle("scroll-lock", holders.size > 0);
}
