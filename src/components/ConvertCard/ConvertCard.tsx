import "./ConvertCard.css";
import { useEffect, type ReactNode } from "react";
import { clsx } from "clsx";
import { COMPRESS_THESE_EVENT } from "../../constants/ui.ts";
import { AI_FLATTENING_NOTICE } from "../../core/ghostscript/postscriptInput.ts";
import { useDialogOpen } from "../Dialog/dialogs.tsx";
import { openFilesModal } from "../FilesModal/FilesModal.tsx";
import { FORMAT_DIALOG, closeFormatModal, openFormatModal } from "../FormatModal/FormatModal.ts";
import { OfficeNoticeView } from "../FormatModal/OfficeNoticeView.tsx";
import { useFileDrag } from "../lib/useFileDrag.ts";
import { useStore } from "../lib/useStore.ts";
import { currentFiles } from "../store/store.ts";
import { Button } from "../ui/button.tsx";
import { UploadAction, UploadField } from "../UploadZone/UploadField.tsx";
import { clearFiles, isDragRejected, listenForDroppedFiles, openFilePicker } from "../UploadZone/UploadZone.ts";
import { convertView, type ConvertView } from "./convertView.ts";

const ZONE_IDS = { zone: "upload-zone", label: "upload-label", text: "upload-text", hint: "upload-hint" };

/** Takes the files along: an empty Compress card reads as the button having done nothing. */
function openCompress() {
    closeFormatModal();
    window.dispatchEvent(new CustomEvent(COMPRESS_THESE_EVENT, { detail: { files: currentFiles.value.slice() } }));
}

const HINTS: Record<NonNullable<ConvertView["hint"]>, ReactNode> = {
    "same-format": "Same format in and out, so there's nothing to convert. You'll get your file back unchanged.",
    "same-format-compressible": (
        <>
            {"Same format in and out, so there's nothing to convert. Want it smaller? "}
            <Button variant="plain" className="convert-hint-action" onClick={openCompress}>Open Compress</Button>
        </>
    ),
    illustrator: AI_FLATTENING_NOTICE,
};

/** The converter: files in, a format to turn them into, and the button that does it. */
export function ConvertCard({ hidden, onConvert }: { hidden?: boolean; onConvert: () => void }) {
    const { label, fileName, formatLabel, formatChosen, button, hint } = useStore(convertView);
    const picking = useDialogOpen(FORMAT_DIALOG);
    const drag = useFileDrag(isDragRejected);
    useEffect(listenForDroppedFiles, []);

    return (
        <main id="convert-card" className="card-base entrance d5" aria-label="File converter" style={hidden ? { display: "none" } : undefined}>
            <UploadField id="from-field" label={label} ids={ZONE_IDS} fileName={fileName} drag={drag} onOpen={openFilePicker} actions={
                <>
                    <UploadAction id="expand-files-btn" label="Manage files" onClick={() => openFilesModal()}>☰</UploadAction>
                    <UploadAction id="replace-file-btn" label="Replace all files" onClick={openFilePicker}>↻</UploadAction>
                    <UploadAction id="remove-file-btn" label="Clear all files" onClick={clearFiles}>×</UploadAction>
                </>
            } />

            <div id="convert-arrow-wrap" aria-hidden="true"><span id="convert-arrow">↓</span></div>

            <div className="convert-field" id="to-field">
                <span id="format-selector-label" className="convert-to-label">Convert to</span>
                <Button variant="plain" id="format-selector" className={clsx("format-selector", formatChosen && "has-value")}
                    aria-labelledby="format-selector-label format-selector-text" aria-haspopup="dialog" aria-expanded={picking}
                    onClick={openFormatModal}>
                    <span className={clsx("selector-text truncate", !formatChosen && "placeholder")} id="format-selector-text">{formatLabel}</span>
                    <span className="selector-chevron" aria-hidden="true">▾</span>
                </Button>
            </div>

            <OfficeNoticeView onConvert={onConvert} />

            {/* Still pressable when not ready: pressing it says what is missing. */}
            <Button id="convert-button" className={clsx(!button.ready && "disabled", button.waiting && "is-waiting")}
                aria-disabled={!button.ready} onClick={onConvert}>{button.text}</Button>
            <span className="convert-hint" role="status" aria-live="polite" hidden={!hint}>{hint && HINTS[hint]}</span>
        </main>
    );
}
