/** The content of the app's shared dialogs. Popup.ts opens them. */
import { useRef, type ReactNode } from "react";
import { shortenFileName } from "../utils/index.ts";
import { guardRepeat } from "./guardRepeat.ts";

export function PopupButton({ id, className, onClick, children }: {
    id?: string; className: string; onClick: () => void | Promise<unknown>; children: ReactNode;
}) {
    const action = useRef(onClick);
    action.current = onClick;
    const run = useRef<() => Promise<void>>(undefined);
    run.current ??= guardRepeat(() => action.current());
    return <button id={id} className={className} onClick={() => { void run.current!(); }}>{children}</button>;
}

const Footer = ({ children }: { children: ReactNode }) => <div className="popup-actions-footer">{children}</div>;

/** `messageHtml` is trusted markup: callers escape anything user-supplied. */
export function AlertView({ title, messageHtml, buttonText, onDone }: {
    title: string; messageHtml: string; buttonText: string; onDone: () => void;
}) {
    return (
        <>
            <h2>{title}</h2>
            <p dangerouslySetInnerHTML={{ __html: messageHtml }} />
            <Footer><PopupButton className="btn-primary" onClick={onDone}>{buttonText}</PopupButton></Footer>
        </>
    );
}

export function ChoiceView({ title, body, actions }: {
    title: string; body: ReactNode;
    actions: { label: string; primary?: boolean; onClick: () => void | Promise<unknown> }[];
}) {
    return (
        <>
            <h2>{title}</h2>
            <p>{body}</p>
            <Footer>
                {actions.map(a => (
                    <PopupButton key={a.label} className={a.primary ? "btn-primary" : "btn-secondary"} onClick={a.onClick}>{a.label}</PopupButton>
                ))}
            </Footer>
        </>
    );
}

export interface TypeChoice {
    type: string;
    ext: string;
    count: number;
    supported: boolean;
    /** Shown on an unsupported row, e.g. "Save as .DOCX". */
    tag: string;
}

export function TypeFilterView({ choices, onKeep, onBack }: {
    choices: TypeChoice[]; onKeep: (type: string) => void; onBack: () => void;
}) {
    return (
        <>
            <h2>Multiple file types detected</h2>
            <p>Select which files to keep:</p>
            <div className="popup-actions popup-actions-stacked type-filter-scroll">
                {choices.map(c => {
                    const files = `(${c.count} file${c.count > 1 ? "s" : ""})`;
                    return (
                        <button key={c.type} className={`type-filter-row${c.supported ? "" : " type-filter-row--unsupported"}`}
                            disabled={!c.supported} onClick={() => onKeep(c.type)}>
                            <span>{c.supported ? `Keep only ${c.ext} ${files}` : `${c.ext} not available ${files}`}</span>
                            {c.supported
                                ? <span className="type-filter-arrow">›</span>
                                : <span className="type-filter-tag">{c.tag}</span>}
                        </button>
                    );
                })}
            </div>
            <Footer><PopupButton className="btn-secondary" onClick={onBack}>Go back</PopupButton></Footer>
        </>
    );
}

export function UploadSummaryView({ title, limit, rows, onDone }: {
    title: string; limit: string | null; rows: { name: string; status: string; tag: string }[]; onDone: () => void;
}) {
    return (
        <>
            <h2>{title}</h2>
            {limit && <p className="upload-summary-sub">{limit}</p>}
            <ul className="upload-summary-list">
                {rows.map((r, i) => (
                    <li key={i} className={`upload-summary-row upload-summary-row--${r.status}`}>
                        <span className="upload-summary-name truncate" title={r.name}>{shortenFileName(r.name, 36)}</span>
                        <span className="upload-summary-tag">{r.tag}</span>
                    </li>
                ))}
            </ul>
            <Footer><PopupButton className="btn-primary" onClick={onDone}>Got it</PopupButton></Footer>
        </>
    );
}

/** `hint` names the app that can save a legacy Office file in a format we read. */
export function UnsupportedView({ many, ext, hint, onDone }: {
    many: boolean; ext: string; hint?: { app: string; modern: string }; onDone: () => void;
}) {
    return (
        <>
            <h2>{many ? "Unsupported files" : "Unsupported file"}</h2>
            {many ? (
                <p>These formats aren't supported yet.<br /><br />Stay tuned, they might be on the way!</p>
            ) : (
                <p>
                    <b>.{ext}</b>{" isn't supported yet."}<br /><br />
                    {hint ? `Open it in ${hint.app} and save as .${hint.modern} to convert it here.` : "Stay tuned, this format might be on the way!"}
                </p>
            )}
            <Footer><PopupButton className="btn-primary" onClick={onDone}>Got it</PopupButton></Footer>
        </>
    );
}
