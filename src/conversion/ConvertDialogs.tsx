/** The finished and partly finished conversion dialogs. */
import { useEffect, useState, type ReactNode } from "react";
import type { Notice } from "../core/FormatHandler/FormatHandler.ts";
import { PopupButton, PopupFooter } from "../components/Popup/PopupViews.tsx";
import { DancingFrog } from "../components/Frogsworth/DancingFrog.tsx";
import { DialogTitle } from "../components/ui/dialog.tsx";
import { Button } from "../components/ui/button.tsx";
import { PrintButton, type PrintButtonProps } from "./PrintButton.tsx";

export interface NoticeCard {
    title: string | null;
    body: string;
    /** Which files of a batch it applies to, e.g. " (all 3 files)". */
    scope: string;
    action?: Notice["action"];
    /** Adds the browser print button. */
    print?: PrintButtonProps;
}

function NoticeView({ notice }: { notice: NoticeCard }) {
    const { title, body, scope, action, print } = notice;
    return (
        <div className="convert-notice">
            <div className="convert-notice-body">
                {title && <span className="convert-notice-title">{title}</span>}
                <p className="convert-notice-text">{body}{scope && <span className="muted-text">{scope}</span>}</p>
            </div>
            {action && <a className="convert-notice-link" href={action.href} target="_blank" rel="noopener">{action.label}</a>}
            {print && <PrintButton {...print} />}
        </div>
    );
}

export function ConvertResultDialog({ title, message, notices, downloadLabel, onDownload, onDone }: {
    title: string; message: ReactNode; notices: NoticeCard[]; downloadLabel: string;
    onDownload: () => Promise<unknown> | void; onDone: () => void;
}) {
    return (
        <>
            <DialogTitle>{title}</DialogTitle>
            <DancingFrog />
            <p>{message}</p>
            {notices.map(n => <NoticeView key={n.body} notice={n} />)}
            <PopupFooter>
                <PopupButton onClick={onDownload}>{downloadLabel}</PopupButton>
                <PopupButton variant="secondary" onClick={onDone}>Done</PopupButton>
            </PopupFooter>
        </>
    );
}

export function PartialDownloadDialog({ title, message, count, onDownload, onDone }: {
    title: string; message: string; count: number; onDownload: () => void; onDone: () => void;
}) {
    return (
        <>
            <DialogTitle>{title}</DialogTitle>
            <p>{message}</p>
            <PopupFooter>
                <PopupButton id="partial-download-btn" onClick={onDownload}>
                    {`Download ${count} file${count > 1 ? "s" : ""}`}
                </PopupButton>
                <PopupButton id="partial-done-btn" variant="secondary" onClick={onDone}>Done</PopupButton>
            </PopupFooter>
        </>
    );
}

const READY_POLL_MS = 200;
const LOADING_MIN_MS = 1200;

/** Convert was pressed before the engines arrived. Turns into an offer to go on once they have. */
export function EnginesLoadingDialog({ action, readyLabel, actionButton, onDismiss, onConvert }: {
    action: string; readyLabel: string; actionButton: string; onDismiss: () => void; onConvert: () => void;
}) {
    const [ready, setReady] = useState(false);
    useEffect(() => {
        const openedAt = performance.now();
        const timer = setInterval(() => {
            if (window.traversionGraph.nodeCount === 0 || performance.now() - openedAt < LOADING_MIN_MS) return;
            clearInterval(timer);
            setReady(true);
        }, READY_POLL_MS);
        return () => clearInterval(timer);
    }, []);

    if (ready) {
        return (
            <>
                <DialogTitle>{`${action} engines ready!`}</DialogTitle>
                <div className="engines-ready-icon" />
                <p>{`All ${action} engines loaded. ${readyLabel}`}</p>
                <div className="popup-actions"><Button onClick={onConvert}>{actionButton}</Button></div>
            </>
        );
    }
    return (
        <>
            <DialogTitle>Wow, you're fast! ⚡</DialogTitle>
            <div className="loader-spinner" />
            <p>{action} engines are starting up. This only happens on first load, so it'll be instant next time!</p>
            <div className="popup-actions"><Button variant="secondary" id="engines-dismiss-btn" onClick={onDismiss}>Dismiss</Button></div>
        </>
    );
}
