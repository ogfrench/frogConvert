import { useEffect, useRef, type KeyboardEvent } from "react";
import { createStore } from "../lib/createStore.ts";
import { useStore } from "../lib/useStore.ts";
import { Button } from "../ui/button.tsx";
import { DialogTitle } from "../ui/dialog.tsx";
import { Input } from "../ui/input.tsx";
import type { FormatListModel, FormatRow } from "./formatList.ts";

const SEARCH_DELAY_MS = 80;

export const formatListStore = createStore<FormatListModel>({ state: "loading" });

const HEADER_CLASS = {
    plain: "format-group-header",
    unavailable: "format-group-header format-group-header-unavailable",
    divider: "format-group-header format-unavailable-header",
};

function Row({ row, onPick }: { row: FormatRow; onPick: (index: number) => void }) {
    if (row.kind === "header") return <div className={HEADER_CLASS[row.variant ?? "plain"]}>{row.text}</div>;
    if (row.kind === "empty") return <div className="format-empty-state">{row.text}</div>;
    return (
        <Button variant="plain" className={row.unavailable ? "format-option unavailable" : "format-option"}
            data-index={row.index} aria-disabled={row.unavailable || undefined}
            onClick={row.unavailable ? undefined : () => onPick(row.index)}>
            {row.text}
            {row.tier && <span className="format-tier-tag">{row.tier}</span>}
        </Button>
    );
}

export function FormatList({ onPick }: { onPick: (index: number) => void }) {
    const model = useStore(formatListStore);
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
            {model.rows.map(row => <Row key={row.key} row={row} onPick={onPick} />)}
            {model.loadingMore && (
                <div className="format-loading-more"><span className="format-loading-dot" />Loading more formats…</div>
            )}
        </>
    );
}

/** The list can hold about 70 options, too many to Tab through. */
export function FormatPicker({ title, onSearch, onPick, onClose }: {
    title: string; onSearch: (query: string) => void; onPick: (index: number) => void; onClose: () => void;
}) {
    const search = useRef<HTMLInputElement>(null);
    const list = useRef<HTMLDivElement>(null);
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    useEffect(() => () => clearTimeout(timer.current), []);

    const options = () => [...list.current!.querySelectorAll<HTMLElement>(".format-option")];
    const move = (e: KeyboardEvent, to: HTMLElement | null | undefined) => {
        if (!to) return;
        e.preventDefault();
        to.focus();
    };
    const onListKey = (e: KeyboardEvent) => {
        const all = options();
        const at = all.indexOf(document.activeElement as HTMLElement);
        if (e.key === "ArrowDown") move(e, all[Math.min(all.length - 1, at + 1)]);
        // Up from the first option goes back to the search field.
        else if (e.key === "ArrowUp") move(e, at > 0 ? all[at - 1] : search.current);
        else if (e.key === "Home") move(e, all[0]);
        else if (e.key === "End") move(e, all.at(-1));
    };

    return (
        <>
            <div className="format-modal-header modal-header">
                <DialogTitle>{title}</DialogTitle>
                <Button variant="close" size="lg" className="format-modal-close modal-close-btn" id="format-modal-close"
                    title="Close" aria-label="Close format picker" onClick={onClose}>&times;</Button>
            </div>
            <Input ref={search} id="format-search" name="format-search" className="format-search"
                placeholder="Search formats..." aria-label="Search output formats"
                onInput={e => {
                    const query = e.currentTarget.value;
                    clearTimeout(timer.current);
                    timer.current = setTimeout(() => onSearch(query), SEARCH_DELAY_MS);
                }}
                onKeyDown={e => { if (e.key === "ArrowDown") move(e, options()[0]); }} />
            <div ref={list} className="format-options" id="format-options" role="group" aria-label={title} onKeyDown={onListKey}>
                <FormatList onPick={onPick} />
            </div>
        </>
    );
}
