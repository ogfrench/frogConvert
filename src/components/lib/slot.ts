import type { ReactNode } from "react";
import { flushSync } from "react-dom";
import { createStore, type Store } from "./createStore.ts";

/**
 * A place in the page that a lazily loaded workspace fills. The page renders
 * whatever is set, so the workspace needs no React root of its own.
 */
export type Slot = Store<ReactNode>;

export const createSlot = (): Slot => createStore<ReactNode>(null);

/** Synchronous, so the caller can read or focus what it rendered. */
export const fillSlot = (slot: Slot, node: ReactNode): void => flushSync(() => slot.set(node));
