/**
 * Which dialogs are open, in stacking order, and the one React root that shows
 * them. Any code can open one; Radix supplies the focus trap, the layers and
 * the hiding of the page behind.
 */
import { useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { createStore } from "../lib/createStore.ts";
import { useStore } from "../lib/useStore.ts";
import { setScrollLock } from "../lib/scrollLock.ts";
import { Dialog, DialogContent, DialogOverlay, DialogPortal } from "../ui/dialog.tsx";
import { ErrorBoundary } from "../lib/ErrorBoundary.tsx";

export interface DialogOptions {
    view: ReactNode;
    className?: string;
    /** For a dialog whose text changes while it is open: reads each change out. */
    live?: boolean;
    /** A tap outside or Escape does not close it. */
    persistent?: boolean;
    /** Runs instead of closing, even when persistent: how Escape stops a running job. */
    onEscape?: () => void;
    onClose?: () => void;
    /** Focused as it opens; the first control otherwise. */
    initialFocus?: string;
    /** For the dialog element itself, such as drop handlers that own its whole area. */
    content?: ComponentProps<"div">;
}

interface OpenDialog extends DialogOptions {
    id: string;
    /** One per opening, so a dialog reopened while it fades out starts afresh. */
    run: number;
    opener: Element | null;
}

/** `leaving` dialogs are closed but still rendered, so Radix can play their exit. */
const store = createStore<{ stack: OpenDialog[]; leaving: OpenDialog[] }>({ stack: [], leaving: [] });
let runs = 0;
let layer: HTMLElement | null = null;

function DialogHost() {
    const { stack, leaving } = useStore(store);
    return [...leaving, ...stack].map(d => <DialogView key={`${d.id}:${d.run}`} dialog={d} open={stack.includes(d)} />);
}

function DialogView({ dialog: d, open }: { dialog: OpenDialog; open: boolean }) {
    return (
        <Dialog open={open}>
            <DialogPortal container={layer}>
                <DialogOverlay id={`${d.id}-bg`} open={open} onClick={() => dismissTopDialog("backdrop")} />
                <DialogContent {...d.content} id={d.id} open={open} className={d.className}
                    aria-live={d.live ? "polite" : undefined} aria-atomic={d.live || undefined}
                    onOpenAutoFocus={e => {
                        const target = d.initialFocus && (e.currentTarget as HTMLElement).querySelector<HTMLElement>(d.initialFocus);
                        if (!target) return;
                        e.preventDefault();
                        target.focus();
                    }}
                    // Focus goes back in closeDialog, before the exit animation.
                    // Radix calls this once the content has left the screen.
                    onCloseAutoFocus={e => { e.preventDefault(); forget(d.run); }}
                    onEscapeKeyDown={e => { e.preventDefault(); dismissTopDialog("escape"); }}
                    onInteractOutside={e => e.preventDefault()}>
                    <ErrorBoundary>{d.view}</ErrorBoundary>
                </DialogContent>
            </DialogPortal>
        </Dialog>
    );
}

/** A dialog that has finished closing is let go: its view can hold whole output files. */
function forget(run: number): void {
    const { stack, leaving } = store.get();
    const gone = leaving.find(d => d.run === run);
    if (!gone) return;
    store.set({ stack, leaving: leaving.filter(d => d !== gone) });
    // React keeps the previous snapshot until the next render, so empty the entry too.
    gone.view = null;
}

/** How many dialogs the host still holds, open or closing. */
export const heldDialogs = (): number => store.get().stack.length + store.get().leaving.length;

function commit(stack: OpenDialog[], leaving: OpenDialog[]): void {
    if (!layer) {
        layer = document.createElement("div");
        layer.id = "dialogs";
        const root = createRoot(document.createElement("div"));
        flushSync(() => root.render(<DialogHost />));
    }
    if (!layer.isConnected) document.body.appendChild(layer);
    // Synchronous, so the caller can focus or measure what it opened.
    flushSync(() => store.set({ stack, leaving }));
    setScrollLock("dialog", stack.length > 0);
}

export const isDialogOpen = (id: string): boolean => store.get().stack.some(d => d.id === id);

/** Subscribes to the answer alone: React keeps what a hook returned, and the whole state holds dialog views. */
export const useDialogOpen = (id: string): boolean => useSyncExternalStore(store.subscribe, () => isDialogOpen(id), () => false);

/** Open a dialog on top of any others. One already open changes in place and keeps its opener. */
export function openDialog(id: string, options: DialogOptions): void {
    const { stack, leaving } = store.get();
    const current = stack.find(d => d.id === id);
    commit(
        [...stack.filter(d => d !== current),
            { ...options, id, run: current?.run ?? ++runs, opener: current ? current.opener : document.activeElement }],
        leaving.filter(d => d.id !== id),
    );
}

export function closeDialog(id: string): void {
    const { stack, leaving } = store.get();
    const closing = stack.find(d => d.id === id);
    if (!closing) return;
    commit(stack.filter(d => d !== closing), [...leaving.filter(d => d.id !== id), closing]);
    closing.onClose?.();
    (closing.opener as HTMLElement | null)?.focus?.();
}

/**
 * Escape and a tap on the backdrop both ask for this, and `persistent` is where
 * they part. Escape is deliberate, so it may stop a job. A tap beside a small
 * dialog is where a thumb lands by accident, so it never does.
 */
export function dismissTopDialog(source: "escape" | "backdrop" = "escape"): void {
    const top = store.get().stack.at(-1);
    if (!top || (source === "backdrop" && top.persistent)) return;
    if (top.onEscape) top.onEscape();
    else if (!top.persistent) closeDialog(top.id);
}

/** Change how the top dialog answers Escape and outside taps while it is on screen. */
export function updateTopDialog(change: Pick<DialogOptions, "onEscape" | "persistent">): void {
    const top = store.get().stack.at(-1);
    if (top) Object.assign(top, change);
}
