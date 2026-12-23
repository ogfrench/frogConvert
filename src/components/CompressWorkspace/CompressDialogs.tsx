/** The level chooser and the finished-batch dialog. */
import type { CompressOutcome } from "../../core/compression/compressBatch.ts";
import { PopupButton, PopupFooter } from "../Popup/PopupViews.tsx";
import { DancingFrog } from "../Frogsworth/DancingFrog.tsx";
import { Button } from "../ui/button.tsx";
import { DialogTitle } from "../ui/dialog.tsx";
import { CompressResults } from "./CompressResults.tsx";

export function LevelDialog({ levels, current, onPick }: {
    levels: readonly { value: string; label: string; blurb: string }[]; current: string; onPick: (value: string) => void;
}) {
    return (
        <div className="cw-level-dialog">
            <DialogTitle>Compression level</DialogTitle>
            <div className="cw-level-list" role="radiogroup" aria-label="Compression level">
                {levels.map(level => (
                    <Button variant="plain" key={level.value} className="cw-level-option" role="radio"
                        // Where a keyboard user already is.
                        autoFocus={level.value === current}
                        aria-checked={level.value === current} data-level={level.value} onClick={() => onPick(level.value)}>
                        <span>{level.label}</span>
                        <span className="cw-level-blurb">{level.blurb}</span>
                    </Button>
                ))}
            </div>
        </div>
    );
}

/** Only a batch that got something smaller was "compressed". */
function dialogTitle(results: CompressOutcome[]): string {
    const many = results.length > 1;
    if (results.some(r => r.reason === "cancelled")) return "Stopped";
    if (results.some(r => r.shrunk)) return many ? "Files compressed! \u{1F389}" : "File compressed! \u{1F389}";
    if (results.every(r => r.reason === "failed")) return many ? "Couldn't compress these files" : "Couldn't compress this file";
    return "Nothing got smaller";
}

export function ResultsDialog({ results, downloadable, onDownload, onDone }: {
    results: CompressOutcome[]; downloadable: number; onDownload: () => Promise<unknown> | void; onDone: () => void;
}) {
    const title = dialogTitle(results);
    return (
        <>
            <DialogTitle>{title}</DialogTitle>
            <DancingFrog />
            <div><CompressResults results={results} /></div>
            <PopupFooter>
                {downloadable > 0 && (
                    <PopupButton onClick={onDownload}>
                        {downloadable === 1 ? "Download" : `Download ${downloadable} files (.zip)`}
                    </PopupButton>
                )}
                <PopupButton variant="secondary" onClick={onDone}>Done</PopupButton>
            </PopupFooter>
        </>
    );
}
