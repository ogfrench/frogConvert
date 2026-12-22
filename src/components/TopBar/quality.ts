/**
 * The compression setting: one control, three backing values.
 *
 * Every mode compresses something, so the control is present in all three, but
 * the three mean different things and each carries its own default. The PDF
 * editor defaults to Original quality because merging and watermarking are
 * edits, not exports. Sharing one value across surfaces was tried and reverted:
 * changing it in one place silently moved the others.
 */
import {
    convertQuality, setConvertQuality, CONVERT_QUALITY_CHOICES, type ConvertQuality,
    compressLevel, setCompressLevel, COMPRESS_LEVEL_CHOICES, type CompressLevel,
    pdfQuality, setPdfQuality, PDF_QUALITY_CHOICES, type PdfQuality,
    type Box,
} from "../store/store.ts";
import type { AppMode } from "../../router.ts";
import { preloadGhostscript } from "../../tools/ghostscriptPreload.ts";

interface QualityBinding {
    choices: ReadonlyArray<{ value: string; label: string; blurb: string }>;
    store: Box<string>;
    set: (value: string) => void;
    /** Names what the level applies to, since the control appears in three places. */
    title: string;
    /** Where the level does and does not bite, shown in the tooltip. */
    hint?: string;
}

export const QUALITY_BINDINGS: Record<AppMode, QualityBinding> = {
    converter: {
        choices: CONVERT_QUALITY_CHOICES,
        store: convertQuality as Box<string>,
        set: v => setConvertQuality(v as ConvertQuality),
        title: "Conversion compression",
        hint: "Applies to images, audio, video and PDFs. Other target formats are converted without compression.",
    },
    compress: {
        choices: COMPRESS_LEVEL_CHOICES,
        store: compressLevel as Box<string>,
        set: v => setCompressLevel(v as CompressLevel),
        title: "Compression level",
        hint: "Applies to images, audio, video and PDFs. Anything else is reported as it is, untouched.",
    },
    "pdf-editor": {
        choices: PDF_QUALITY_CHOICES,
        store: pdfQuality as Box<string>,
        set: v => setPdfQuality(v as PdfQuality),
        title: "PDF compression",
    },
};

export function chooseQuality(mode: AppMode, next: string): void {
    QUALITY_BINDINGS[mode].set(next);
    // The Compress card renders its own copy of this setting.
    if (mode === "compress") window.dispatchEvent(new CustomEvent("frog:compress-level"));
    // Ghostscript is now on the critical path of the next save: start the 16 MB
    // fetch while the user is still picking pages.
    if (mode === "pdf-editor" && next !== "lossless") preloadGhostscript();
}
