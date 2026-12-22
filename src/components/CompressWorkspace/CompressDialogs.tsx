/** The level chooser and the finished-batch dialog. */
import type { CompressOutcome } from "../../core/compression/compressBatch.ts";
import { PopupButton } from "../Popup/PopupViews.tsx";
import { attachDancingFrog } from "../Frogsworth/DancingFrog.ts";
import { CompressResults } from "./CompressResults.tsx";

export function LevelDialog({ levels, current, onPick }: {
    levels: readonly { value: string; label: string; blurb: string }[]; current: string; onPick: (value: string) => void;
}) {
    return (
        <div className="cw-level-dialog">
            <h2>Compression level</h2>
            <div className="cw-level-list" role="radiogroup" aria-label="Compression level">
                {levels.map(level => (
                    <button key={level.value} type="button" className="cw-level-option" role="radio"
                        aria-checked={level.value === current} data-level={level.value} onClick={() => onPick(level.value)}>
                        <span>{level.label}</span>
                        <span className="cw-level-blurb">{level.blurb}</span>
                    </button>
                ))}
            </div>
        </div>
    );
}

export function ResultsDialog({ results, downloadable, onDownload, onDone }: {
    results: CompressOutcome[]; downloadable: number; onDownload: () => Promise<unknown> | void; onDone: () => void;
}) {
    const title = results.some(r => r.reason === "cancelled")
        ? "Stopped"
        : results.length > 1 ? "Files compressed! \u{1F389}" : "File compressed! \u{1F389}";
    return (
        <>
            <h2>{title}</h2>
            <div className="dancing-frog" ref={attachDancingFrog} />
            <div><CompressResults results={results} /></div>
            <div className="popup-actions-footer">
                {downloadable > 0 && (
                    <PopupButton className="btn-primary" onClick={onDownload}>
                        {downloadable === 1 ? "Download" : `Download ${downloadable} files (.zip)`}
                    </PopupButton>
                )}
                <PopupButton className="btn-secondary" onClick={onDone}>Done</PopupButton>
            </div>
        </>
    );
}
