import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { RefreshCwIcon, XIcon } from "./rowIcons.tsx";
import { shortenFileName } from "../utils/index.ts";

interface RowsProps {
    files: File[];
    /** Index of the first row in the whole list. */
    start: number;
    onReplace: (index: number) => void;
    onRemove: (index: number) => void;
}

function Rows({ files, start, onReplace, onRemove }: RowsProps) {
    return files.map((file, offset) => (
        <div className="file-row" key={start + offset}>
            <span className="file-row-name truncate" title={file.name}>{shortenFileName(file.name, 28)}</span>
            <div className="file-row-actions">
                <button className="file-row-btn icon-btn" title="Replace this file" onClick={() => onReplace(start + offset)}><RefreshCwIcon /></button>
                <button className="file-row-btn icon-btn" title="Remove this file" onClick={() => onRemove(start + offset)}><XIcon /></button>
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
            <button className="pagination-btn" disabled={page === 0} onClick={() => onPage(page - 1)}>‹</button>
            <span className="pagination-info">Page {page + 1} of {totalPages}</span>
            <button className="pagination-btn" disabled={page >= totalPages - 1} onClick={() => onPage(page + 1)}>›</button>
        </>
    );
}

const roots = new WeakMap<Element, Root>();

function paint(container: Element, node: React.ReactNode): void {
    let root = roots.get(container);
    if (!root) {
        root = createRoot(container);
        roots.set(container, root);
    }
    flushSync(() => root.render(node));
}

export function paintFilesList(list: Element, pagination: Element, props: RowsProps & PagerProps): void {
    paint(list, <Rows files={props.files} start={props.start} onReplace={props.onReplace} onRemove={props.onRemove} />);
    paint(pagination, <Pager page={props.page} totalPages={props.totalPages} onPage={props.onPage} />);
}
