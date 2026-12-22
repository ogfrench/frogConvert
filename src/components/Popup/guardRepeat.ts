const REPEAT_CLICK_MS = 700;

/**
 * A double-click ran a popup action twice: two copies of a download, a batch
 * zipped twice at once. Ignored while the action runs and for a moment after;
 * a deliberate second press a second later still works.
 */
export function guardRepeat(onClick: () => void | Promise<unknown>): () => Promise<void> {
    let running = false;
    let doneAt = -Infinity;
    return async () => {
        if (running || performance.now() - doneAt < REPEAT_CLICK_MS) return;
        running = true;
        try {
            await onClick();
        } finally {
            running = false;
            doneAt = performance.now();
        }
    };
}
