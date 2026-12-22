import { useState, type DragEvent, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { formatBytes, shortenFileName } from "../utils/index.ts";
import { isTouchUi } from "../../core/utils/touchUi.ts";

export interface CompressCardProps {
    files: File[];
    levelLabel: string;
    onPick: () => void;
    onDrop: (files: File[]) => void;
    onManage: () => void;
    onReplace: () => void;
    onClear: () => void;
    onChooseLevel: () => void;
    onCompress: () => void;
}

/** The same classes as the convert card, so it inherits that look. */
function UploadField({ files, onPick, onDrop, onManage, onReplace, onClear }: CompressCardProps) {
    const [dragOver, setDragOver] = useState(false);
    const hasFiles = files.length > 0;
    const total = files.reduce((sum, f) => sum + f.size, 0);
    const hidden = hasFiles ? { display: "none" } : undefined;
    const action = (run: () => void) => (e: { stopPropagation: () => void }) => { e.stopPropagation(); run(); };
    const onKeyDown = (e: KeyboardEvent) => {
        if (e.key !== " " && e.key !== "Enter") return;
        e.preventDefault();
        onPick();
    };
    const onFileDrop = (e: DragEvent) => {
        e.preventDefault();
        setDragOver(false);
        onDrop(Array.from(e.dataTransfer?.files ?? []));
    };

    return (
        <div className="convert-field">
            <span className="field-label">{hasFiles ? `${files.length} file${files.length === 1 ? "" : "s"} ready · ${formatBytes(total)}` : ""}</span>
            <div className={`upload-zone${hasFiles ? " has-file" : ""}${dragOver ? " drag-over" : ""}`} role="button" tabIndex={0}
                aria-label="Drop files to compress"
                // The action buttons sit inside the zone and must not open the picker.
                onClick={e => { if (!(e.target as HTMLElement).closest(".upload-file-actions")) onPick(); }}
                onKeyDown={onKeyDown}
                onDragOver={e => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={onFileDrop}>
                <p className="upload-text" style={hidden}>Drop your files</p>
                <p className="upload-hint" style={hidden}>{isTouchUi() ? "or tap to browse" : "or click to browse"}</p>
                <div className={`upload-file-info${hasFiles ? " visible" : ""}`} aria-live="polite" aria-atomic="true">
                    <span className="upload-file-name truncate">
                        {files.length === 1 ? shortenFileName(files[0].name, 32) : `${files.length} files selected`}
                    </span>
                    <div className="upload-file-actions">
                        <button className="upload-action-btn icon-btn floating-card-surface cw-manage" type="button"
                            title="Manage files" aria-label="Manage files" onClick={action(onManage)}>☰</button>
                        <button className="upload-action-btn icon-btn floating-card-surface cw-replace" type="button"
                            title="Replace all files" aria-label="Replace all files" onClick={action(onReplace)}>↻</button>
                        <button className="upload-action-btn icon-btn floating-card-surface cw-clear" type="button"
                            title="Clear all files" aria-label="Clear all files" onClick={action(onClear)}>×</button>
                    </div>
                </div>
            </div>
        </div>
    );
}

function CompressCard(props: CompressCardProps) {
    const count = props.files.length;
    return (
        <>
            <UploadField {...props} />
            {count > 0 && (
                <>
                    {/* A trigger only: an open dropdown used to cover the Compress button. */}
                    <div className="convert-field cw-level-field">
                        <span className="convert-to-label">Compression level</span>
                        <button className="format-selector has-value cw-level-selector" type="button"
                            aria-haspopup="dialog" aria-expanded="false" onClick={props.onChooseLevel}>
                            <span className="selector-text truncate">{props.levelLabel}</span>
                            <span className="selector-chevron" aria-hidden="true">▾</span>
                        </button>
                    </div>
                    <button className="cw-compress btn-primary" type="button" onClick={props.onCompress}>
                        Compress {count} file{count === 1 ? "" : "s"}
                    </button>
                </>
            )}
        </>
    );
}

const roots = new WeakMap<Element, Root>();

/** Synchronous, so callers can read the card straight after a change. */
export function paintCompressCard(container: Element, props: CompressCardProps): void {
    let root = roots.get(container);
    if (!root) {
        root = createRoot(container);
        roots.set(container, root);
    }
    flushSync(() => root.render(<CompressCard {...props} />));
}
