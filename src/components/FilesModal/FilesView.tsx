import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { FILES_PER_PAGE } from "../../constants/ui.ts";
import { createStore } from "../lib/createStore.ts";
import { useStore } from "../lib/useStore.ts";
import { useFileDrag } from "../lib/useFileDrag.ts";
import { useTouchUi } from "../lib/useTouchUi.ts";
import { Button } from "../ui/button.tsx";
import { DialogTitle } from "../ui/dialog.tsx";
import { shortenFileName } from "../utils/index.ts";
import { RefreshCwIcon, XIcon } from "../icons.tsx";

/** Names only: a File held by a store or by React's last render outlives "Clear all". */
export const filesStore = createStore<{ names: string[]; error: string }>({ names: [], error: "" });

interface RowsProps {
    names: string[];
    /** Index of the first row in the whole list. */
    start: number;
    onReplace: (index: number) => void;
    onRemove: (index: number) => void;
}

function Rows({ names, start, onReplace, onRemove }: RowsProps) {
    return names.map((name, offset) => (
        <div className="file-row" role="listitem" key={start + offset}>
            <span className="file-row-name truncate" title={name}>{shortenFileName(name, 28)}</span>
            <div className="file-row-actions">
                <Button variant="icon" className="file-row-btn" title="Replace this file" onClick={() => onReplace(start + offset)}><RefreshCwIcon /></Button>
                <Button variant="icon" className="file-row-btn" title="Remove this file" onClick={() => onRemove(start + offset)}><XIcon /></Button>
            </div>
        </div>
    ));
}

interface PagerProps {
    page: number;
    totalPages: number;
    onPage: (page: number) => void;
}

function Pager({ page, totalPages, onPage }: PagerProps) {
    if (totalPages <= 1) return null;
    return (
        <>
            <Button variant="plain" className="pagination-btn" disabled={page === 0} onClick={() => onPage(page - 1)}>‹</Button>
            <span className="pagination-info">Page {page + 1} of {totalPages}</span>
            <Button variant="plain" className="pagination-btn" disabled={page >= totalPages - 1} onClick={() => onPage(page + 1)}>›</Button>
        </>
    );
}

/** Holds the list at the height it opened with, so removing a file does not make the dialog jump. */
function useSteadyHeight() {
    const list = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        let frame = 0;
        const hold = () => {
            const height = list.current?.offsetHeight;
            if (height) list.current!.style.height = `${height}px`;
        };
        const remeasure = () => {
            list.current!.style.height = "";
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(hold);
        };
        hold();
        window.addEventListener("resize", remeasure);
        return () => {
            cancelAnimationFrame(frame);
            window.removeEventListener("resize", remeasure);
        };
    }, []);
    return list;
}

export interface FilesViewProps {
    /** Where the footer button goes back to, named. */
    backLabel: string;
    onReplaceAll: () => void;
    onClear: () => void;
    onReplace: (index: number) => void;
    onRemove: (index: number) => void;
    onAddMore: () => void;
    onDismissError: () => void;
    onClose: () => void;
}

export function FilesView(p: FilesViewProps) {
    const { names, error } = useStore(filesStore);
    const [wantedPage, setPage] = useState(0);
    const list = useSteadyHeight();
    const dragging = useFileDrag();
    const touch = useTouchUi();
    const totalPages = Math.max(1, Math.ceil(names.length / FILES_PER_PAGE));
    const page = Math.min(wantedPage, totalPages - 1);
    const start = page * FILES_PER_PAGE;

    // Removing a page's last file moves back a page for good, not just until one is added.
    useEffect(() => { if (page !== wantedPage) setPage(page); }, [page, wantedPage]);

    return (
        <>
            <div className="files-modal-header modal-header">
                <DialogTitle>{names.length === 0 ? "Your files" : `Your ${names.length === 1 ? "file" : "files"} (${names.length})`}</DialogTitle>
                <Button variant="close" size="lg" className="files-modal-close modal-close-btn" id="files-modal-close"
                    title="Close" aria-label="Close file manager" onClick={p.onClose}>&times;</Button>
            </div>
            <div className="files-modal-top-actions">
                <Button variant="plain" id="files-replace-all" onClick={p.onReplaceAll}>Replace all</Button>
                <Button variant="plain" id="files-remove-all" onClick={p.onClear}>Clear</Button>
            </div>
            <div ref={list} id="files-list" role="list" aria-label="Queued files">
                <Rows names={names.slice(start, start + FILES_PER_PAGE)} start={start} onReplace={p.onReplace} onRemove={p.onRemove} />
            </div>
            <div id="files-pagination" aria-label="File list pages">
                <Pager page={page} totalPages={totalPages} onPage={setPage} />
            </div>
            <div id="files-drop-more" className={dragging ? "drag-over" : undefined} role="button" tabIndex={0}
                aria-label="Drop more files or browse" onClick={p.onAddMore}
                onKeyDown={e => {
                    if (e.key !== "Enter" && e.key !== " ") return;
                    e.preventDefault();
                    p.onAddMore();
                }}>
                <p>Drop more files</p>
                <p className="upload-hint">{touch ? "or tap to browse" : "or click to browse"}</p>
            </div>
            <div id="files-modal-error" className="files-error" style={{ display: error ? "flex" : "none" }} role="alert" aria-live="assertive">
                <span id="files-modal-error-text">{error}</span>
                <Button variant="close" size="md" id="files-modal-error-close" className="files-error-close"
                    title="Dismiss" aria-label="Dismiss error" onClick={p.onDismissError}>&times;</Button>
            </div>
            <div className="files-modal-footer">
                <Button variant="secondary" className="files-modal-back" onClick={p.onClose}>{p.backLabel}</Button>
            </div>
        </>
    );
}
