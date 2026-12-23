/** The live progress dialog of a conversion or compression, painted from `jobStore`. */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { clsx } from "clsx";
import { createStore } from "../components/lib/createStore.ts";
import { useStore } from "../components/lib/useStore.ts";
import { PopupButton, PopupFooter } from "../components/Popup/PopupViews.tsx";
import { DialogTitle } from "../components/ui/dialog.tsx";

/** "idle" is the thin ring for waits where nothing is being processed yet. */
export type ProgressPhase = "idle" | "converting";

/** The four rows of a running job. All four are always drawn, so the box keeps its height. */
export interface StatusRows {
    kind: "status";
    main: string;
    subtitle: string;
    reassurance: string;
    /** The engine's own words, or "" when it has none. */
    live: string;
    /** The elapsed suffix, or "" while the run is short. */
    clock: string;
}

/** Shown while a file that cannot be interrupted runs to its end. */
export interface FinishingNotice {
    kind: "finishing";
    main: string;
    note: string;
    live: string;
}

export type JobMessage = string | StatusRows | FinishingNotice;

export interface Job {
    title: string;
    phase: ProgressPhase;
    message: JobMessage;
    /** The Stop button; null for no footer at all. */
    stop: { label: string; enabled: boolean; onStop: () => void } | null;
}

export const jobStore = createStore<Job>({ title: "", phase: "idle", message: "", stop: null });

// Safari's blur+contrast filter doesn't sharpen gooey edges cleanly - fall back to the plain spinner.
const WORKING_SPINNER = typeof navigator !== "undefined" && navigator.vendor === "Apple Computer, Inc."
    ? "loader-spinner" : "loader-gooey";

function Spinner({ phase }: { phase: ProgressPhase }) {
    const look = phase === "idle" ? "loader-spinner" : WORKING_SPINNER;
    const first = useRef<string | null>(look);
    if (first.current !== look) first.current = null;
    return <div key={look} className={clsx(look, first.current === null && "loader-swap-in")} />;
}

const GHOST_STYLES = ["font", "lineHeight", "letterSpacing", "color", "opacity", "textAlign"] as const;

function ghostStyle(row: HTMLElement): CSSProperties | null {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches || !row.getClientRects().length) return null;
    const { left, top, width } = row.getBoundingClientRect();
    const look = getComputedStyle(row);
    return { left, top, width, ...Object.fromEntries(GHOST_STYLES.map(k => [k, look[k]])) };
}

/**
 * A heading row that crossfades when its text changes. The new text is in the
 * row at once, so the live region is never behind; the old text fades out in a
 * copy laid over it from outside the dialog, where nothing announces it.
 */
function PhaseRow({ className, text }: { className: string; text: string }) {
    const row = useRef<HTMLSpanElement>(null);
    const shown = useRef(text);
    const [swap, setSwap] = useState<{ count: number; ghost: { text: string; style: CSSProperties } | null }>({ count: 0, ghost: null });

    useLayoutEffect(() => {
        if (shown.current === text) return;
        const style = shown.current ? ghostStyle(row.current!) : null;
        const ghost = style && { text: shown.current, style };
        shown.current = text;
        setSwap(s => ({ count: s.count + 1, ghost }));
    }, [text]);

    const clear = () => setSwap(s => ({ ...s, ghost: null }));
    useEffect(() => {
        if (!swap.ghost) return;
        // In case the animation never runs, as in a background tab.
        const timer = setTimeout(clear, 500);
        return () => clearTimeout(timer);
    }, [swap.ghost]);

    return (
        <>
            {/* Two names for one animation: changing the name is what restarts it. */}
            <span ref={row} className={clsx(className, swap.count > 0 && "status-row-in")}
                data-swap={swap.count > 0 ? swap.count % 2 : undefined}>{text}</span>
            {swap.ghost && createPortal(
                <span key={swap.count} className="status-row-ghost" aria-hidden="true" style={swap.ghost.style}
                    onAnimationEnd={clear}>{swap.ghost.text}</span>, document.body)}
        </>
    );
}

/**
 * A row that comes and goes. Emptied, it keeps its last text and only turns
 * invisible, so there is something left to fade. Hidden from the live region:
 * a line that ticks would re-announce the whole dialog.
 */
function TransientRow({ className, text }: { className: string; text: string }) {
    const last = useRef(text);
    if (text) last.current = text;
    return <span className={clsx(className, "muted-text", !text && "status-row-blank")} aria-hidden="true">{last.current}</span>;
}

export function JobMessageView({ message: m }: { message: JobMessage }) {
    if (typeof m === "string") return m;
    if (m.kind === "finishing") {
        return (
            <>
                {m.main}<br />
                <span className="cancel-live-progress muted-text" aria-hidden="true">{m.live}</span>
                <span className="conversion-path">{m.note}</span>
            </>
        );
    }
    return (
        <>
            <PhaseRow className="status-main" text={m.main} /><br />
            <PhaseRow className="status-sub muted-text" text={m.subtitle} /><br />
            <span className="status-reassure">
                <span className="muted-text">{m.reassurance}</span>
                <TransientRow className="status-clock" text={m.clock} />
            </span><br />
            <TransientRow className="status-live" text={m.live} />
        </>
    );
}

export function JobDialog() {
    const { title, phase, message, stop } = useStore(jobStore);
    return (
        <>
            <DialogTitle>{title}</DialogTitle>
            <Spinner phase={phase} />
            <p className="conversion-status"><JobMessageView message={message} /></p>
            {stop && (
                <PopupFooter>
                    <PopupButton id="cancel-conversion-btn" variant="secondary" disabled={!stop.enabled} onClick={stop.onStop}>
                        {stop.label}
                    </PopupButton>
                </PopupFooter>
            )}
        </>
    );
}
