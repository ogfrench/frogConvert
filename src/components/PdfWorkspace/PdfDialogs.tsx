/** The PDF editor's export and result dialogs. */
import type { ReactNode } from "react";
import { Icons } from "../icons.ts";
import { PopupButton } from "../Popup/PopupViews.tsx";
import { attachDancingFrog } from "../Frogsworth/DancingFrog.ts";

function Choices({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
    return (
        <div className="popup-choices">
            <button className="close-btn close-btn-lg modal-close-btn" aria-label="Close"
                dangerouslySetInnerHTML={{ __html: Icons.x() }} onClick={onClose} />
            <p className="ws-sidebar-count">{title}</p>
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
            <button className={`${tone("combined")} ws-action-btn ws-action-full`} onClick={pick(p.onCombined)}>{p.combinedLabel}</button>
            <button className={`${tone("split")} ws-action-btn ws-action-full${off ? " disabled" : ""}`}
                aria-disabled={off || undefined} onClick={off ? undefined : pick(p.onSplit)}>{p.splitLabel}</button>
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
            <button className="btn-primary ws-action-btn ws-action-full" onClick={pick(true)}>Combined PDF</button>
            <button className="ws-btn ws-action-btn ws-action-full" onClick={pick(false)}>One file per page</button>
        </Choices>
    );
}

/** A finished (or partly finished) job. `messageHtml` is escaped by the caller. */
export function PdfResultDialog({ title, frog, messageHtml, downloadLabel, onDownload, onDone }: {
    title: string; frog?: boolean; messageHtml: string; downloadLabel: string;
    onDownload: () => Promise<unknown> | void; onDone: () => void;
}) {
    return (
        <>
            <h2>{title}</h2>
            {frog && <div className="dancing-frog" ref={attachDancingFrog} />}
            <p dangerouslySetInnerHTML={{ __html: messageHtml }} />
            <div className="popup-actions-footer">
                <PopupButton className="btn-primary" onClick={onDownload}>{downloadLabel}</PopupButton>
                <PopupButton className="btn-secondary" onClick={onDone}>Done</PopupButton>
            </div>
        </>
    );
}
