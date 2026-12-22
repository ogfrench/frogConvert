import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import type { FormatListModel, FormatRow } from "./formatList.ts";

const HEADER_CLASS = {
    plain: "format-group-header",
    unavailable: "format-group-header format-group-header-unavailable",
    divider: "format-group-header format-unavailable-header",
};

function Row({ row }: { row: FormatRow }) {
    if (row.kind === "header") return <div className={HEADER_CLASS[row.variant ?? "plain"]}>{row.text}</div>;
    if (row.kind === "empty") return <div className="format-empty-state">{row.text}</div>;
    return (
        <button className={row.unavailable ? "format-option unavailable" : "format-option"}
            data-index={row.index} aria-disabled={row.unavailable || undefined}>
            {row.text}
            {row.tier && <span className="format-tier-tag">{row.tier}</span>}
        </button>
    );
}

function FormatList({ model }: { model: FormatListModel }) {
    if (model.state === "loading") {
        return (
            <div className="format-loading">
                <div className="loader-spinner" />
                <p>Loading formats…</p>
                <p className="format-loading-hint">This may take a moment on first load</p>
            </div>
        );
    }
    return (
        <>
            {model.rows.map(row => <Row key={row.key} row={row} />)}
            {model.loadingMore && (
                <div className="format-loading-more"><span className="format-loading-dot" />Loading more formats…</div>
            )}
        </>
    );
}

const roots = new WeakMap<Element, Root>();

/** Synchronous, so a caller can focus or measure an option straight away. */
export function paintFormatList(container: Element, model: FormatListModel): void {
    let root = roots.get(container);
    if (!root) {
        root = createRoot(container);
        roots.set(container, root);
    }
    flushSync(() => root.render(<FormatList model={model} />));
}
