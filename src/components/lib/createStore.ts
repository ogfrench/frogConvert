/**
 * State that lives outside React, so engine and persistence code can read and
 * write it without a component. Components subscribe with `useStore`.
 */
export interface Store<T> {
    get(): T;
    set(next: T): void;
    subscribe(listener: () => void): () => void;
    /** What the build rendered into index.html, which hydration must see first. */
    prerendered(): T;
}

/** `prerendered` differs from `initial` only when the initial value was read from this browser's storage. */
export function createStore<T>(initial: T, prerendered: T = initial): Store<T> {
    let value = initial;
    const listeners = new Set<() => void>();
    return {
        get: () => value,
        set(next) {
            if (Object.is(next, value)) return;
            value = next;
            for (const listener of listeners) listener();
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        prerendered: () => prerendered,
    };
}
