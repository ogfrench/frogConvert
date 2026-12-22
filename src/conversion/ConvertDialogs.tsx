/** The finished and partly finished conversion dialogs. */
import type { Notice } from "../core/FormatHandler/FormatHandler.ts";
import { PopupButton } from "../components/Popup/PopupViews.tsx";
import { attachDancingFrog } from "../components/Frogsworth/DancingFrog.ts";

export interface NoticeCard {
    title: string | null;
    body: string;
    /** Which files of a batch it applies to, e.g. " (all 3 files)". */
    scope: string;
    action?: Notice["action"];
    /** Adds the browser print button; it is built outside React. */
    print?: () => HTMLElement;
}

function NoticeView({ notice }: { notice: NoticeCard }) {
    const { title, body, scope, action, print } = notice;
    return (
        <div className="convert-notice" ref={card => {
            if (card && print && !card.querySelector("button")) card.appendChild(print());
        }}>
            <div className="convert-notice-body">
                {title && <span className="convert-notice-title">{title}</span>}
                <p className="convert-notice-text">{body}{scope && <span className="muted-text">{scope}</span>}</p>
            </div>
            {action && <a className="convert-notice-link" href={action.href} target="_blank" rel="noopener">{action.label}</a>}
        </div>
    );
}

/** `messageHtml` comes from `conversionResultText`, which escapes names. */
export function ConvertResultDialog({ title, messageHtml, notices, downloadLabel, onDownload, onDone }: {
    title: string; messageHtml: string; notices: NoticeCard[]; downloadLabel: string;
    onDownload: () => Promise<unknown> | void; onDone: () => void;
}) {
    return (
        <>
            <h2>{title}</h2>
            <div className="dancing-frog" ref={attachDancingFrog} />
            <p dangerouslySetInnerHTML={{ __html: messageHtml }} />
            {notices.map(n => <NoticeView key={n.body} notice={n} />)}
            <div className="popup-actions-footer">
                <PopupButton className="btn-primary" onClick={onDownload}>{downloadLabel}</PopupButton>
                <PopupButton className="btn-secondary" onClick={onDone}>Done</PopupButton>
            </div>
        </>
    );
}

export function PartialDownloadDialog({ title, message, count, onDownload, onDone }: {
    title: string; message: string; count: number; onDownload: () => void; onDone: () => void;
}) {
    return (
        <>
            <h2>{title}</h2>
            <p>{message}</p>
            <div className="popup-actions-footer">
                <PopupButton id="partial-download-btn" className="btn-primary" onClick={onDownload}>
                    {`Download ${count} file${count > 1 ? "s" : ""}`}
                </PopupButton>
                <PopupButton id="partial-done-btn" className="btn-secondary" onClick={onDone}>Done</PopupButton>
            </div>
        </>
    );
}
