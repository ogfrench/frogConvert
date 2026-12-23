/** The content of the app's shared dialogs. Popup.tsx opens them. */
import { useRef, type ComponentProps, type ReactNode } from "react";
import { Button } from "../ui/button.tsx";
import { DialogTitle } from "../ui/dialog.tsx";
import { shortenFileName } from "../utils/index.ts";
import { guardRepeat } from "./guardRepeat.ts";

/** A dialog action that ignores the second click of a double-click. */
export function PopupButton({ onClick, ...props }: Omit<ComponentProps<typeof Button>, "onClick"> & {
    onClick: () => void | Promise<unknown>;
}) {
    const action = useRef(onClick);
    action.current = onClick;
    const run = useRef<() => Promise<void>>(undefined);
    run.current ??= guardRepeat(() => action.current());
    return <Button {...props} onClick={() => { void run.current!(); }} />;
}

export const PopupFooter = ({ children }: { children: ReactNode }) => <div className="popup-actions-footer">{children}</div>;

export function AlertView({ title, message, buttonText, onDone }: {
    title: string; message: ReactNode; buttonText: string; onDone: () => void;
}) {
    return (
        <>
            <DialogTitle>{title}</DialogTitle>
            <p>{message}</p>
            <PopupFooter><PopupButton onClick={onDone}>{buttonText}</PopupButton></PopupFooter>
        </>
    );
}

export function ChoiceView({ title, body, actions }: {
    title: string; body: ReactNode;
    actions: { label: string; primary?: boolean; onClick: () => void | Promise<unknown> }[];
}) {
    return (
        <>
            <DialogTitle>{title}</DialogTitle>
            <p>{body}</p>
            <PopupFooter>
                {actions.map(a => (
                    <PopupButton key={a.label} variant={a.primary ? "default" : "secondary"} onClick={a.onClick}>{a.label}</PopupButton>
                ))}
            </PopupFooter>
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
            <DialogTitle>Multiple file types detected</DialogTitle>
            <p>Select which files to keep:</p>
            <div className="popup-actions popup-actions-stacked type-filter-scroll">
                {choices.map(c => {
                    const files = `(${c.count} file${c.count > 1 ? "s" : ""})`;
                    return (
                        <Button variant="plain" key={c.type} className={`type-filter-row${c.supported ? "" : " type-filter-row--unsupported"}`}
                            disabled={!c.supported} onClick={() => onKeep(c.type)}>
                            <span>{c.supported ? `Keep only ${c.ext} ${files}` : `${c.ext} not available ${files}`}</span>
                            {c.supported
                                ? <span className="type-filter-arrow">›</span>
                                : <span className="type-filter-tag">{c.tag}</span>}
                        </Button>
                    );
                })}
            </div>
            <PopupFooter><PopupButton variant="secondary" onClick={onBack}>Go back</PopupButton></PopupFooter>
        </>
    );
}

export function UploadSummaryView({ title, limit, rows, onDone }: {
    title: string; limit: string | null; rows: { name: string; status: string; tag: string }[]; onDone: () => void;
}) {
    return (
        <>
            <DialogTitle>{title}</DialogTitle>
            {limit && <p className="upload-summary-sub">{limit}</p>}
            <ul className="upload-summary-list">
                {rows.map((r, i) => (
                    <li key={i} className={`upload-summary-row upload-summary-row--${r.status}`}>
                        <span className="upload-summary-name truncate" title={r.name}>{shortenFileName(r.name, 36)}</span>
                        <span className="upload-summary-tag">{r.tag}</span>
                    </li>
                ))}
            </ul>
            <PopupFooter><PopupButton onClick={onDone}>Got it</PopupButton></PopupFooter>
        </>
    );
}

/** `hint` names the app that can save a legacy Office file in a format we read. */
export function UnsupportedView({ many, ext, hint, onDone }: {
    many: boolean; ext: string; hint?: { app: string; modern: string }; onDone: () => void;
}) {
    return (
        <>
            <DialogTitle>{many ? "Unsupported files" : "Unsupported file"}</DialogTitle>
            {many ? (
                <p>These formats aren't supported yet.<br /><br />Stay tuned, they might be on the way!</p>
            ) : (
                <p>
                    <b>.{ext}</b>{" isn't supported yet."}<br /><br />
                    {hint ? `Open it in ${hint.app} and save as .${hint.modern} to convert it here.` : "Stay tuned, this format might be on the way!"}
                </p>
            )}
            <PopupFooter><PopupButton onClick={onDone}>Got it</PopupButton></PopupFooter>
        </>
    );
}
