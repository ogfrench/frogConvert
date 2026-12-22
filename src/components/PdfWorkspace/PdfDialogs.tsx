/** The PDF editor's export and result dialogs. */
import { useState, type ReactNode } from "react";
import { Icons } from "../icons.ts";
import { createStore } from "../lib/createStore.ts";
import { useStore } from "../lib/useStore.ts";
import { PopupButton, PopupFooter } from "../Popup/PopupViews.tsx";
import { DancingFrog } from "../Frogsworth/DancingFrog.tsx";
import { shortenFileName } from "../utils/index.ts";
import { Button } from "../ui/button.tsx";
import { DialogTitle } from "../ui/dialog.tsx";

interface PdfJob {
    title: string;
    text: string;
    onStop: () => void;
    /** Set while the optional compression after an edit is running. */
    onSkipCompression?: () => void;
}

export const pdfJob = createStore<PdfJob>({ title: "", text: "", onStop: () => { } });

function SkipCompressionButton({ onSkip }: { onSkip: () => void }) {
    const [skipped, setSkipped] = useState(false);
    return (
        <Button variant="secondary" disabled={skipped} onClick={() => { setSkipped(true); onSkip(); }}>
            {skipped ? "Finishing up..." : "Skip compression"}
        </Button>
    );
}

/** A running PDF edit, painted from `pdfJob`. */
export function PdfJobDialog() {
    const { title, text, onStop, onSkipCompression } = useStore(pdfJob);
    return (
        <div className="ws-processing">
            <DialogTitle>{title}</DialogTitle>
            <div className="ws-spinner" />
            <p>{text}</p>
            {/* "Stop", not "Cancel": the app's word for abandoning work already running. */}
            <PopupFooter><PopupButton variant="secondary" onClick={onStop}>Stop</PopupButton></PopupFooter>
            {onSkipCompression && <PopupFooter><SkipCompressionButton onSkip={onSkipCompression} /></PopupFooter>}
        </div>
    );
}

/** What a finished job has to offer: one named file, a batch, or its own sentence. */
export type Ready = { name: string } | { count: number; what?: string } | { text: string };

export function ReadyText({ ready, stopped, note }: { ready: Ready; stopped?: boolean; note?: string }) {
    if ("text" in ready) return <>{ready.text}{note}</>;
    if ("name" in ready) {
        return <><b>{shortenFileName(ready.name, 32)}</b>{stopped ? " was finished before you stopped, and is ready to download." : " is ready to download."}{note}</>;
    }
    return stopped
        ? <><b>{ready.count}</b> files were finished before you stopped, and are ready to download.</>
        : <>Your <b>{ready.count}</b> {ready.what} are zipped up and ready to download.{note}</>;
}

function Choices({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
    return (
        <div className="popup-choices">
            <Button variant="close" size="lg" className="modal-close-btn" aria-label="Close"
                dangerouslySetInnerHTML={{ __html: Icons.x() }} onClick={onClose} />
            <DialogTitle asChild><p className="ws-sidebar-count">{title}</p></DialogTitle>
            {children}
        </div>
    );
}

export interface ExportSplitProps {
    title: string;
    combinedLabel: string;
    splitLabel: string;
    primary: "combined" | "split";
    splitDisabled?: { reason: string };
    onCombined: () => void;
    onSplit: () => void;
    onClose: () => void;
}

export function ExportSplitDialog(p: ExportSplitProps) {
    const tone = (mine: "combined" | "split") => (p.primary === mine ? "btn-primary" : "ws-btn");
    const pick = (run: () => void) => () => { p.onClose(); run(); };
    const off = !!p.splitDisabled;
    return (
        <Choices title={p.title} onClose={p.onClose}>
            <Button variant="plain" className={`${tone("combined")} ws-action-btn ws-action-full`} onClick={pick(p.onCombined)}>{p.combinedLabel}</Button>
            <Button variant="plain" className={`${tone("split")} ws-action-btn ws-action-full${off ? " disabled" : ""}`}
                aria-disabled={off || undefined} onClick={off ? undefined : pick(p.onSplit)}>{p.splitLabel}</Button>
            {p.splitDisabled && <p className="ws-sidebar-hint">{p.splitDisabled.reason}</p>}
        </Choices>
    );
}

export function ExtractDialog({ count, onExtract, onClose }: {
    count: number; onExtract: (asOne: boolean) => void; onClose: () => void;
}) {
    const pick = (asOne: boolean) => () => { onClose(); onExtract(asOne); };
    return (
        <Choices title={`Extract ${count} page${count !== 1 ? "s" : ""} as`} onClose={onClose}>
            <Button variant="plain" className="btn-primary ws-action-btn ws-action-full" onClick={pick(true)}>Combined PDF</Button>
            <Button variant="plain" className="ws-btn ws-action-btn ws-action-full" onClick={pick(false)}>One file per page</Button>
        </Choices>
    );
}

/** A finished (or partly finished) job. */
export function PdfResultDialog({ title, frog, message, downloadLabel, onDownload, onDone }: {
    title: string; frog?: boolean; message: ReactNode; downloadLabel: string;
    onDownload: () => Promise<unknown> | void; onDone: () => void;
}) {
    return (
        <>
            <DialogTitle>{title}</DialogTitle>
            {frog && <DancingFrog />}
            <p>{message}</p>
            <PopupFooter>
                <PopupButton onClick={onDownload}>{downloadLabel}</PopupButton>
                <PopupButton variant="secondary" onClick={onDone}>Done</PopupButton>
            </PopupFooter>
        </>
    );
}
