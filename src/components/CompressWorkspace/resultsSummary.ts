/** What the finished-batch dialog says, as plain data. No DOM here. */
import { totalSaved, type CompressOutcome, type SkipReason } from "../../core/compression/compressBatch.ts";
import { formatBytes } from "../utils/index.ts";

/** Typed against SkipReason so a new reason can't be added without copy. */
export const REASON_COPY: Record<SkipReason, string> = {
    "already-minimal": "already compressed",
    "no-gain": "no gain",
    "unsupported": "can't compress this",
    "failed": "failed",
    "cancelled": "stopped",
};

/**
 * A results list is a summary, not a manifest: 300 files is a legal batch. The
 * rows that did something come first and the rest are counted.
 */
const ROW_CAP = 8;

export interface ResultsSummary {
    headline: string;
    /** "(37% smaller)", only when something was saved. */
    percent: string | null;
    sub: string;
    rows: CompressOutcome[];
    hidden: number;
    warnings: string[];
    stubbornPdf: boolean;
}

export function summarize(results: CompressOutcome[]): ResultsSummary {
    const saved = totalSaved(results);
    const originalTotal = results.reduce((sum, r) => sum + r.originalSize, 0);
    const pct = originalTotal ? Math.round((saved / originalTotal) * 100) : 0;
    const shrunk = results.filter(r => r.shrunk).length;
    // "Already as small as they get" is only true when we actually tried, and
    // stopping early leaves files untouched by request, not by failure.
    const noneSupported = results.length > 0 && results.every(r => r.reason === "unsupported");
    const stopped = results.filter(r => r.reason === "cancelled").length;
    const many = results.length !== 1;

    const headline = saved > 0
        ? `Saved ${formatBytes(saved)}`
        // The dialog's title already says "Stopped"; this line owes the outcome.
        : stopped > 0 ? "Nothing got smaller"
            : noneSupported ? "Nothing to compress here"
                : many ? "These didn't get any smaller" : "This one didn't get any smaller";

    let sub: string;
    if (saved > 0) {
        sub = stopped > 0
            ? `${shrunk} file${shrunk === 1 ? "" : "s"} got smaller before you stopped. The rest are untouched.`
            : `${shrunk} of ${results.length} file${results.length === 1 ? "" : "s"} got smaller.`;
    } else if (stopped > 0) {
        sub = many ? "Your files are untouched." : "Your file is untouched.";
    } else if (noneSupported) {
        sub = many
            ? "These formats can't be compressed. Images, audio, video and PDFs can."
            : "That format can't be compressed. Images, audio, video and PDFs can.";
    } else {
        // Names the count, because the list below is capped.
        sub = many ? `All ${results.length} are untouched, and still yours to keep.` : "Your original is untouched, and still yours to keep.";
    }

    const ordered = [...results].sort((a, b) => Number(b.shrunk) - Number(a.shrunk));
    return {
        headline,
        // A real saving that rounds to 0% reads as a bug.
        percent: saved > 0 ? `(${pct > 0 ? `${pct}% smaller` : "under 1% smaller"})` : null,
        sub,
        rows: ordered.slice(0, ROW_CAP),
        hidden: Math.max(0, ordered.length - ROW_CAP),
        warnings: [...new Set(results.map(r => r.warning).filter(Boolean) as string[])],
        stubbornPdf: results.some(r => !r.shrunk && r.reason === "no-gain" && /\.pdf$/i.test(r.name)),
    };
}
