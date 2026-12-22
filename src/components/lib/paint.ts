import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";

const roots = new WeakMap<Element, Root>();

/**
 * Render into a container that imperative code owns. One root per element, and
 * synchronous, so the caller can read the DOM straight after.
 */
export function paint(container: Element, node: ReactNode): void {
    let root = roots.get(container);
    if (!root) {
        root = createRoot(container);
        roots.set(container, root);
    }
    flushSync(() => root.render(node));
}
