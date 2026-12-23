import { useState } from "react";
import { formatBytes, shortenFileName } from "../utils/index.ts";
import { Button } from "../ui/button.tsx";
import { UploadAction, UploadField } from "../UploadZone/UploadField.tsx";

export interface CompressCardProps {
    /** Name and size only, so no render can keep a cleared File alive. */
    files: { name: string; size: number }[];
    levelLabel: string;
    onPick: () => void;
    onDrop: (files: File[]) => void;
    onManage: () => void;
    onReplace: () => void;
    onClear: () => void;
    onChooseLevel: () => void;
    onCompress: () => void;
}

/** The convert card's drop zone, so it inherits that look. */
function CompressField({ files, onPick, onDrop, onManage, onReplace, onClear }: CompressCardProps) {
    const [dragOver, setDragOver] = useState(false);
    const count = files.length;
    const total = files.reduce((sum, f) => sum + f.size, 0);
    return (
        <UploadField label={count ? `${count} file${count === 1 ? "" : "s"} ready · ${formatBytes(total)}` : ""}
            fileName={count === 0 ? "" : count === 1 ? shortenFileName(files[0].name, 32) : `${count} files selected`}
            aria-label="Drop files to compress" drag={dragOver && "over"} onOpen={onPick}
            onDragOver={e => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={e => {
                e.preventDefault();
                setDragOver(false);
                onDrop(Array.from(e.dataTransfer?.files ?? []));
            }}
            actions={
                <>
                    <UploadAction className="cw-manage" label="Manage files" onClick={onManage}>☰</UploadAction>
                    <UploadAction className="cw-replace" label="Replace all files" onClick={onReplace}>↻</UploadAction>
                    <UploadAction className="cw-clear" label="Clear all files" onClick={onClear}>×</UploadAction>
                </>
            } />
    );
}

export function CompressCard(props: CompressCardProps) {
    const count = props.files.length;
    return (
        <>
            <CompressField {...props} />
            {count > 0 && (
                <>
                    {/* A trigger only: an open dropdown used to cover the Compress button. */}
                    <div className="convert-field cw-level-field">
                        <span className="convert-to-label">Compression level</span>
                        <Button variant="plain" className="format-selector has-value cw-level-selector"
                            aria-haspopup="dialog" onClick={props.onChooseLevel}>
                            <span className="selector-text truncate">{props.levelLabel}</span>
                            <span className="selector-chevron" aria-hidden="true">▾</span>
                        </Button>
                    </div>
                    <Button className="cw-compress" onClick={props.onCompress}>
                        Compress {count} file{count === 1 ? "" : "s"}
                    </Button>
                </>
            )}
        </>
    );
}
